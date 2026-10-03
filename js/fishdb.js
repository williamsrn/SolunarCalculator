// Per-lake fish survey summaries from MidFish, built by tools/build_fish.py (record
// format documented there), plus the wording the app shows for them. No DOM access.
const FishDB = (() => {
    const BASE_URL = 'data/fish/';
    const EDGE = 1e-4;           // lake centers are 32-bit floats: near a tile edge, try the neighbor too
    const HIGH_PCT = 75, LOW_PCT = 25;
    const GROUP_ORDER = ['game', 'pan', 'rough', 'forage', 'other'];
    const GROUP_LABELS = { game: 'Game fish', pan: 'Pan fish', rough: 'Rough fish', forage: 'Forage', other: 'Other species' };
    const STATE_NAMES = { MN: 'Minnesota', WI: 'Wisconsin', MI: 'Michigan', IA: 'Iowa', IL: 'Illinois', IN: 'Indiana', SD: 'South Dakota' };
    const STATE_IDS = { MN: 'DOW', WI: 'WBIC', MI: 'lake id', IA: 'lake id', IL: 'lake id', IN: 'lake id', SD: 'lake id' };

    let indexPromise = null;
    const tiles = new Map(); // key -> Promise<{ lakes }>

    function loadIndex() {
        if (!indexPromise) {
            indexPromise = fetch(`${BASE_URL}index.json`).then(res => {
                if (!res.ok) throw new Error(`Fish index HTTP ${res.status}`);
                return res.json();
            });
            indexPromise.catch(() => { indexPromise = null; });
        }
        return indexPromise;
    }

    function loadTile(key) {
        if (!tiles.has(key)) {
            const p = fetch(`${BASE_URL}${key}.json`).then(res => {
                if (!res.ok) throw new Error(`Fish tile ${key} HTTP ${res.status}`);
                return res.json();
            });
            p.catch(() => tiles.delete(key));
            tiles.set(key, p);
        }
        return tiles.get(key);
    }

    function cellKeys(lat, lon, deg) {
        const cells = v => {
            const base = Math.floor(v / deg) * deg, frac = v / deg - Math.floor(v / deg);
            return frac < EDGE ? [base, base - deg] : frac > 1 - EDGE ? [base, base + deg] : [base];
        };
        return cells(lat).flatMap(a => cells(lon).map(b => `${a}_${b}`));
    }

    /** Fish summary for a LAGOS lake ({ id, lat, lon }): { index, lake } or null. */
    async function forLake(lagosLake) {
        const index = await loadIndex();
        const available = new Set(index.tiles);
        for (const key of cellKeys(lagosLake.lat, lagosLake.lon, index.tileDegrees)) {
            if (!available.has(key)) continue;
            const tile = await loadTile(key);
            const lake = tile.lakes[String(lagosLake.id)];
            if (lake) return { index, lake };
        }
        return null;
    }

    // --- Wording ---
    const num = v => (v >= 100 ? Math.round(v).toLocaleString() : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3).replace(/0+$/, ''));
    const years = y => (y[0] === y[1] ? `${y[0]}` : `${y[0]}–${y[1]}`);

    /** { label, kind, text } for a catch-rate percentile, or null. */
    function abundance(pct) {
        if (pct == null) return null;
        if (pct >= HIGH_PCT) return { label: 'High', kind: 'up', text: `higher than ${pct}% of lakes` };
        if (pct <= LOW_PCT) return { label: 'Low', kind: 'down', text: `lower than ${100 - pct}% of lakes` };
        return { label: 'Typical', kind: 'info', text: `about average (${pct}th percentile)` };
    }

    function gearText(index, c) {
        const gear = index.gears[c.g] || c.g.replace(/_/g, ' ');
        return c.t ? `${gear}, surveys aimed at this species` : gear;
    }

    /** Lines describing one species in one lake ({ code, info, sp }); empty when nothing to say. */
    function describe(index, entry, state) {
        const { info, sp } = entry;
        const lines = [];
        const c = sp.c;
        if (c) {
            if (c.v === 0) {
                lines.push({ text: `None caught in ${gearText(index, c)} surveys, ${years(c.y)}`, kind: 'down' });
            } else {
                const a = abundance(c.p);
                const compare = a ? ` · ${a.label}: ${a.text} in ${STATE_NAMES[state] || state} with ${info.name.toLowerCase()}` : '';
                lines.push({ text: `Catch rate ${num(c.v)} per ${c.u} (${gearText(index, c)}, ${years(c.y)})${compare}`, kind: a ? a.kind : 'info' });
            }
        }
        const s = sp.s;
        if (s) {
            const parts = [`${s.n.toLocaleString()} measured ${years(s.y)}`];
            if (s.med != null) parts.push(`typical ${s.med} in`);
            parts.push(`biggest ${s.max} in`);
            lines.push({ text: `Size: ${parts.join(' · ')}`, kind: 'info' });
            if (s.q && info.psd && s.ns >= 10) {
                const [stock, ...cuts] = info.psd;
                const shares = cuts.map((len, i) => `${s.q[i]}% over ${len} in`).join(', ');
                lines.push({ text: `Of fish over ${stock} in: ${shares}`, kind: 'info' });
            }
            if (s.mx && s.mx[0] > s.max) lines.push({ text: `Biggest in any survey: ${s.mx[0]} in (${s.mx[1]})`, kind: 'info' });
        }
        lines.push({ text: `Caught in ${sp.ny} survey year${sp.ny === 1 ? '' : 's'}, ${years(sp.y)} (${sp.n.toLocaleString()} fish)`, kind: 'info' });
        return lines;
    }

    /** The lake's species as [{ code, info, sp }], grouped in display order. */
    function grouped(index, lake) {
        const groups = Object.fromEntries(GROUP_ORDER.map(g => [g, []]));
        for (const [code, sp] of Object.entries(lake.sp)) {
            const info = index.species[code] || { name: code, group: 'other' };
            (groups[info.group] || groups.other).push({ code, info, sp });
        }
        for (const list of Object.values(groups)) list.sort((a, b) => b.sp.n - a.sp.n);
        return GROUP_ORDER.filter(g => groups[g].length).map(g => ({ group: g, label: GROUP_LABELS[g], species: groups[g] }));
    }

    /** Entries for an app species id (e.g. muskellunge -> muskie and tiger muskie). */
    function forSpecies(index, lake, appId) {
        return Object.entries(lake.sp)
            .filter(([code]) => index.species[code] && index.species[code].app === appId)
            .map(([code, sp]) => ({ code, info: index.species[code], sp }))
            .sort((a, b) => b.sp.n - a.sp.n);
    }

    /** Link to the state agency's page for the lake, if the state has one. */
    function agencyLink(src) {
        const [state, id] = src;
        if (state === 'MN') return { url: `https://www.dnr.state.mn.us/lakefind/lake.html?id=${id.padStart(8, '0')}`, label: 'MN DNR LakeFinder' };
        if (state === 'WI') return { url: `https://apps.dnr.wi.gov/lakes/lakepages/LakeDetail.aspx?wbic=${id}`, label: 'WI DNR lake page' };
        return null;
    }

    function sourceText(src) {
        const [state, id] = src;
        return `${STATE_NAMES[state] || state} ${STATE_IDS[state] || 'lake id'} ${state === 'MN' ? id.padStart(8, '0') : id}`;
    }

    return { forLake, loadIndex, abundance, describe, grouped, forSpecies, agencyLink, sourceText, years };
})();
