// Place search and reverse lookup via OpenStreetMap Nominatim, plus the Overpass API
// to find which lake a point is in. Nominatim's usage policy allows at most one
// request per second.
const Geocode = (() => {
    const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
    const MIN_INTERVAL_MS = 1100;
    const WATER_CATEGORIES = new Set(['water', 'waterway']);
    const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
    // Overpass is often overloaded; give up quickly and fall back to Nominatim's guess
    const OVERPASS_TIMEOUT_MS = 5000;

    let nextSlot = 0;

    async function request(path, params) {
        const wait = nextSlot - Date.now();
        nextSlot = Math.max(nextSlot, Date.now()) + MIN_INTERVAL_MS;
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));

        const res = await fetch(`${NOMINATIM_URL}/${path}?${new URLSearchParams({ format: 'jsonv2', ...params })}`);
        if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
        return res.json();
    }

    function regionOf(result) {
        const address = result.address || {};
        return address.state || address.province || address.region || address.country || '';
    }

    function toPlace(result) {
        return {
            name: result.name || result.display_name.split(',')[0],
            region: regionOf(result),
            lat: Number(result.lat),
            lon: Number(result.lon),
            displayName: result.display_name,
            isWater: WATER_CATEGORIES.has(result.category),
        };
    }

    // Lake names that differ from the lake data (data/lake_names.json, keyed by LAGOS id)
    let namesPromise = null;
    function lakeNames() {
        if (!namesPromise) {
            namesPromise = fetch('data/lake_names.json')
                .then(res => (res.ok ? res.json() : {}))
                .catch(e => {
                    console.warn('Lake names unavailable', e);
                    return {};
                });
        }
        return namesPromise;
    }

    // The name to show for a LAGOS lake, and a note about it ('' when none)
    async function lakeLabel(lake) {
        const entry = (await lakeNames())[lake.id];
        return { name: (entry && entry.name) || lake.name, note: (entry && entry.note) || '' };
    }

    const words = text => ` ${String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

    // Lakes from lake_names.json whose name or other names are in the query. withState: the
    // query also names the lake's state, so it's surely the one meant.
    async function nameMatches(query) {
        const q = words(query);
        const matches = [];
        for (const [id, entry] of Object.entries(await lakeNames())) {
            if (id.startsWith('_') || entry.lat == null) continue;
            const names = [entry.name, ...(entry.aka || [])];
            if (!names.some(n => q.includes(words(n)))) continue;
            const withState = [entry.state, entry.stateAbbr].some(s => s && q.includes(words(s)));
            matches.push({
                withState,
                place: {
                    name: entry.name, region: entry.state || '', lat: entry.lat, lon: entry.lon,
                    displayName: `${entry.name}, ${entry.state} (lake)`, isWater: true,
                },
            });
        }
        return matches;
    }

    async function search(query) {
        // A lake people call by another name (e.g. "Lake Geneva, WI" for Geneva Lake) comes
        // first; with its state named, it's the only result
        const matches = await nameMatches(query);
        if (matches.some(m => m.withState)) return matches.filter(m => m.withState).map(m => m.place);
        const results = await request('search', { q: query, limit: 5, addressdetails: 1 });
        return [...matches.map(m => m.place), ...results.map(toPlace)];
    }

    // Name of the lake/reservoir polygon containing the point, via the Overpass API.
    // (Nominatim's reverse lookup favors nearby rivers over a big lake around the point.)
    async function waterBodyAt(lat, lon) {
        const query = `[out:json][timeout:5];is_in(${lat.toFixed(6)},${lon.toFixed(6)})->.a;area.a[natural=water][name];out tags;`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
        try {
            const res = await fetch(OVERPASS_URL, { method: 'POST', body: new URLSearchParams({ data: query }), signal: controller.signal });
            if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
            const areas = (await res.json()).elements || [];
            // Prefer a lake/reservoir over e.g. a named river polygon passing through it
            const best = areas.find(a => ['lake', 'reservoir', 'pond'].includes(a.tags.water)) || areas[0];
            return best ? best.tags.name : null;
        } finally {
            clearTimeout(timer);
        }
    }

    // Names a coordinate, preferring the water body it is on
    async function reverse(lat, lon) {
        const coords = { lat: lat.toFixed(6), lon: lon.toFixed(6), zoom: 14, addressdetails: 1 };
        let lakeName = null;
        try {
            lakeName = await waterBodyAt(lat, lon);
        } catch (e) {
            console.warn('Overpass lookup failed', e);
        }

        if (!lakeName) {
            // Not inside a mapped lake: the "natural" layer finds the nearest natural
            // feature, so only trust it when that is water (e.g. a river).
            const natural = await request('reverse', { ...coords, layer: 'natural' });
            if (natural && !natural.error && natural.name && WATER_CATEGORIES.has(natural.category)) {
                return toPlace(natural);
            }
        }
        const place = await request('reverse', coords);
        if (!place || place.error) return lakeName ? { name: lakeName, region: '', lat, lon, isWater: true } : null;
        return lakeName ? { ...toPlace(place), name: lakeName, isWater: true } : toPlace(place);
    }

    return { search, reverse, lakeLabel };
})();
