// Rating calibration simulation: scores every day of some years on a list of lakes with
// the app's own code and archive weather, under the OLD rating (commit f6710b2, v1.11)
// and the NEW one (the working tree), and counts how often each rating band comes up.
// Handoff and targets: docs/plans/RATING_CALIBRATION_SIM.md.
//
//   node tools/rating_sim.mjs [lakes.json] [--years 2022-2024] [--only <lake name substring>]
//
// lakes.json (default tools/rating_sim_lakes.json): [{ "name", "lat", "lon",
//   "species": [app ids] (optional), "maxDepthFt", "clarityFt", "tsi" (optional overrides) }]
// The pin must be on the lake: depth, area, clarity (Secchi) and TSI come from the lake
// tiles (data/lakes), species from the lake's fish surveys (data/fish) when it has any.
//
// Needs internet the first time: Astronomy Engine and tz-lookup (the same CDN files the
// page loads) and Open-Meteo archive weather, all cached in build/sim/ (git-ignored).
// Writes build/sim/results.csv, build/sim/summary.md and build/sim/top_days.csv.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'build', 'sim');
const OLD_COMMIT = 'f6710b2'; // v1.11: the rating before the calibration work
const VENDOR = {
    'astronomy.browser.min.js': 'https://cdn.jsdelivr.net/npm/astronomy-engine@2.1.19/astronomy.browser.min.js',
    'tz.js': 'https://cdn.jsdelivr.net/npm/@photostructure/tz-lookup@11.7.0/tz.js',
};
const DEFAULT_SPECIES = ['muskellunge', 'walleye', 'largemouth-bass', 'smallmouth-bass', 'black-crappie', 'bluegill',
    'northern-pike', 'channel-catfish', 'yellow-perch'];
const MODULES = ['timezone', 'solunar', 'weather', 'lake', 'species', 'turnover', 'watertemp', 'scoring', 'lakedb', 'fishdb'];
const BANDS = [['d10', s => s >= 9.95], ['d95', s => s >= 9.5 && s < 9.95], ['d9', s => s >= 9 && s < 9.5], ['d8', s => s >= 8 && s < 9],
    ['zero', s => s === 0], ['half', s => s > 0 && s < 1.5], ['one', s => s >= 1.5 && s < 2.5]];
// Targets agreed with the user (days per year, one lake, a species' whole year)
const TARGETS = { d10: '1-3', d95: '3-6', d9: '8-12', d8: '15-25', half: 'a few (more than 10s)', one: '~5-10' };
const H = 3600e3;
const ICE_WATER_F = 34; // estimated surface at or below this: ice season, counted apart from the bands

// --- arguments ---
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const [y0, y1] = (opt('--years') || '2022-2024').split('-').map(Number);
const only = opt('--only');
const YEARS = Array.from({ length: (y1 || y0) - y0 + 1 }, (_, i) => y0 + i);
const lakesFile = args[0] || join(ROOT, 'tools', 'rating_sim_lakes.json');
mkdirSync(OUT, { recursive: true });

// --- setup ---
async function vendor(file) {
    const path = join(OUT, file);
    if (!existsSync(path)) {
        const res = await fetch(VENDOR[file]);
        if (!res.ok) throw new Error(`${VENDOR[file]}: HTTP ${res.status}`);
        writeFileSync(path, await res.text());
    }
    return readFileSync(path, 'utf8');
}

async function repoFetch(url) {
    try {
        const bytes = readFileSync(join(ROOT, String(url)));
        return { ok: true, status: 200, json: async () => JSON.parse(bytes.toString('utf8')),
            arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    } catch (e) {
        return { ok: false, status: 404, json: async () => { throw e; }, arrayBuffer: async () => { throw e; } };
    }
}

// One VM context per rating version, loaded like the page's <script> tags
async function makeApp(version) {
    const ctx = vm.createContext({ console, Intl, Date, Math, JSON, setTimeout, clearTimeout, TextDecoder, fetch: repoFetch });
    ctx.window = ctx; ctx.self = ctx;
    vm.runInContext(await vendor('astronomy.browser.min.js'), ctx);
    vm.runInContext(await vendor('tz.js'), ctx);
    for (const name of MODULES) {
        const old = version === 'old' && (name === 'scoring' || name === 'species');
        const code = old ? execSync(`git show ${OLD_COMMIT}:js/${name}.js`, { cwd: ROOT, encoding: 'utf8' })
            : readFileSync(join(ROOT, 'js', `${name}.js`), 'utf8');
        vm.runInContext(code, ctx, { filename: `${version}/${name}.js` });
    }
    const app = new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : vm.runInContext(String(key), ctx)) }); // not a promise
    await app.Species.load();
    return app;
}

async function archiveWeather(key, lat, lon) {
    const path = join(OUT, `wx_${key}_${YEARS[0]}-${YEARS[YEARS.length - 1]}.json`);
    if (!existsSync(path)) {
        const params = new URLSearchParams({
            latitude: lat.toFixed(4), longitude: lon.toFixed(4),
            hourly: 'temperature_2m,precipitation,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
            timezone: 'GMT', timeformat: 'unixtime', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
            start_date: `${YEARS[0] - 1}-07-01`, end_date: `${YEARS[YEARS.length - 1] + 1}-01-02`,
        });
        const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`);
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(`weather for ${key}: ${data.reason || res.status}`);
        writeFileSync(path, JSON.stringify(data.hourly));
    }
    const h = JSON.parse(readFileSync(path, 'utf8'));
    return h.time.map((t, i) => ({
        time: new Date(t * 1000), temp: h.temperature_2m[i], precipProb: null, precip: h.precipitation[i], cloud: h.cloud_cover[i],
        pressure: h.pressure_msl[i] == null ? null : h.pressure_msl[i] * 0.02953,
        wind: h.wind_speed_10m[i], windDir: h.wind_direction_10m[i], gust: h.wind_gusts_10m[i],
    }));
}

// The pin, or a point up to ~1 mile around it, inside a lake outline
async function findLake(app, lat, lon) {
    for (const r of [0, 0.004, 0.008, 0.015]) {
        for (const [dy, dx] of r ? [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]] : [[0, 0]]) {
            const hit = await app.LakeDB.lakeAt(lat + dy, lon + dx);
            if (hit && !hit.onShore) return hit.lake;
        }
    }
    return null;
}

const csvCell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const keyOf = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// --- run ---
const versions = { old: await makeApp('old'), new: await makeApp('new') };
const A = versions.new; // shared, unchanged modules
const lakes = JSON.parse(readFileSync(lakesFile, 'utf8')).filter(l => !only || l.name.toLowerCase().includes(only.toLowerCase()));
const results = [], topDays = [], problems = [];

for (const spec of lakes) {
    const t0 = Date.now();
    const lake = await findLake(A, spec.lat, spec.lon);
    if (!lake) { problems.push(`${spec.name}: no lake outline at or near ${spec.lat}, ${spec.lon}; move the pin onto open water`); continue; }
    const tz = A.TimeZone.lookup(spec.lat, spec.lon);
    const maxDepthFt = spec.maxDepthFt ?? (Number.isFinite(lake.maxDepthM) ? lake.maxDepthM * 3.281 : null);
    const clarityFt = spec.clarityFt ?? (Number.isFinite(lake.secchiM) ? lake.secchiM * 3.281 : null);
    const tsi = spec.tsi ?? (Number.isFinite(lake.tsi) ? lake.tsi : null);
    const fish = await A.FishDB.forLake(lake);
    let species = spec.species || DEFAULT_SPECIES;
    if (!spec.species && fish) {
        species = DEFAULT_SPECIES.filter(id => A.FishDB.forSpecies(fish.index, fish.lake, id).length);
        if (!species.length) species = DEFAULT_SPECIES;
    }
    let hours;
    try { hours = await archiveWeather(keyOf(spec.name), spec.lat, spec.lon); }
    catch (e) { problems.push(`${spec.name}: ${e.message}`); continue; }

    // Daily mean air temperature by local date, for the water temperature estimate
    const dailyAir = new Map();
    for (const h of hours) {
        const p = A.TimeZone.zonedParts(h.time, tz);
        const d = A.TimeZone.isoDate(p.year, p.month, p.day);
        if (!dailyAir.has(d)) dailyAir.set(d, []);
        dailyAir.get(d).push(h.temp);
    }
    const airDates = [...dailyAir.keys()].sort();
    const airMeans = airDates.map(d => dailyAir.get(d).reduce((s, v) => s + v, 0) / dailyAir.get(d).length);

    // Per day: solunar (once, shared by both versions and all species), weather slice, water estimate
    const days = [];
    let first = 0;
    for (const year of YEARS) {
        for (let t = Date.UTC(year, 0, 1); t <= Date.UTC(year, 11, 31); t += 24 * H) {
            const dateStr = new Date(t).toISOString().slice(0, 10);
            const day = A.TimeZone.dayBounds(dateStr, tz);
            while (first < hours.length && hours[first].time < day.start.getTime() - 30 * H) first++;
            let last = first;
            while (last < hours.length && hours[last].time <= day.end.getTime() + 30 * H) last++;
            const idx = airDates.indexOf(dateStr);
            const est = idx >= 0 ? A.WaterTemp.estimate(airMeans.slice(Math.max(0, idx - 200), idx + 1), { maxDepthFt }) : null;
            days.push({ year, dateStr, day, solunar: A.Solunar.computeDay(spec.lat, spec.lon, day),
                weather: { source: 'archive', hours: hours.slice(first, last) }, est });
        }
    }

    for (const [version, app] of Object.entries(versions)) {
        const trophic = tsi != null ? app.Lake.trophicInfo(tsi) : null;
        for (const id of species) {
            const sp = app.Species.get(id);
            const counts = Object.fromEntries(BANDS.map(([k]) => [k, 0]));
            const scored = [];
            let sum = 0, openDays = 0, iceDays = 0, iceSum = 0;
            for (const d of days) {
                const surfaceF = d.est ? d.est.surfaceF : null;
                // Season from the date, as in the app without logged readings (a one-week
                // trend would flip it to "cooling" in a spring cold snap)
                const layers = app.Turnover.assess({ lat: spec.lat, date: d.day.noon, surfaceF, trend: null,
                    maxDepthFt, areaHa: lake.areaHa, lengthM: lake.lengthM, trophic, profile: null,
                    turnoverOverrideF: null, thermoclineOverrideFt: null });
                const seasonPhase = app.Species.phaseFor(sp, surfaceF, layers.season, layers.phase === 'turnover', d.est && d.est.seasonPeakF);
                const r = app.Scoring.scoreDay({ species: sp, solunar: d.solunar, day: d.day, tz, weather: d.weather,
                    waterTempF: surfaceF, oxygen: null, seasonPhase, turnover: app.Turnover.factor(layers, sp, trophic),
                    sunAltitude: x => app.Solunar.sunHeight(spec.lat, spec.lon, x), clarityFt });
                if (surfaceF != null && surfaceF <= ICE_WATER_F) { iceDays++; iceSum += r.score; continue; }
                sum += r.score; openDays++;
                for (const [k, test] of BANDS) if (test(r.score)) counts[k]++;
                if (version === 'new') scored.push({ d, r, surfaceF, phase: seasonPhase && seasonPhase.name });
            }
            const perYear = k => +(counts[k] / YEARS.length).toFixed(1);
            results.push({ lake: spec.name, lagosId: lake.id, state: lake.state || '', lat: spec.lat, lon: spec.lon,
                maxDepthFt: maxDepthFt && Math.round(maxDepthFt), clarityFt: clarityFt && +clarityFt.toFixed(1), tsi: tsi && +tsi.toFixed(1),
                species: id, version, years: YEARS.join('+'),
                openDaysPerYear: Math.round(openDays / YEARS.length), meanScore: +(sum / Math.max(openDays, 1)).toFixed(2),
                iceDaysPerYear: Math.round(iceDays / YEARS.length), iceMean: iceDays ? +(iceSum / iceDays).toFixed(2) : null,
                ...Object.fromEntries(BANDS.map(([k]) => [k, perYear(k)])),
                eightPlus: +(perYear('d10') + perYear('d95') + perYear('d9') + perYear('d8')).toFixed(1) });
            for (const x of scored.sort((a, b) => b.r.score - a.r.score).slice(0, 3)) {
                topDays.push({ lake: spec.name, species: id, date: x.d.dateStr, score: x.r.score.toFixed(2), period: x.r.best && x.r.best.name,
                    solunar: x.r.best && x.r.best.solunar.toFixed(2), conditions: x.r.best && x.r.best.env.toFixed(2),
                    waterF: x.surfaceF && Math.round(x.surfaceF), phase: x.phase,
                    factors: x.r.best ? x.r.best.factors.filter(f => Math.abs(f.mult - 1) >= 0.005).map(f => `${f.text} x${f.mult.toFixed(2)}`).join('; ') : '' });
            }
        }
    }
    console.log(`${spec.name}: ${lake.name || 'unnamed'} (LAGOS ${lake.id}), ${species.length} species, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

// --- output ---
const writeCsv = (file, rows) => {
    if (!rows.length) return;
    const cols = Object.keys(rows[0]);
    writeFileSync(join(OUT, file), [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n') + '\n');
};
writeCsv('results.csv', results);
writeCsv('top_days.csv', topDays);

const avg = (rows, k) => {
    const v = rows.filter(r => r[k] != null);
    return v.length ? (v.reduce((s, r) => s + r[k], 0) / v.length).toFixed(1) : '';
};
const cols = ['openDaysPerYear', 'meanScore', 'd10', 'd95', 'd9', 'd8', 'eightPlus', 'half', 'one', 'zero', 'iceDaysPerYear', 'iceMean'];
const head = '| Species | Lakes | Version | Open days | Mean | 10 | 9.5–9.9 | 9–9.5 | 8–9 | 8+ | ½★ | 1★ | 0★ | Ice days | Ice mean |\n' +
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
let md = `# Rating simulation ${YEARS.join(', ')}\n\nAverage open-water days per year per lake; ice days (estimated surface at or ` +
    `below ${ICE_WATER_F}°F) are counted apart. OLD = commit ${OLD_COMMIT}, NEW = working tree. ` +
    `Targets: 10 ${TARGETS.d10}, 9.5–9.9 ${TARGETS.d95}, 9–9.5 ${TARGETS.d9}, 8–9 ${TARGETS.d8}, ½★ ${TARGETS.half}, 1★ ${TARGETS.one}.\n\n## By species (all lakes)\n\n${head}\n`;
for (const id of [...new Set(results.map(r => r.species))]) {
    for (const v of ['old', 'new']) {
        const rows = results.filter(r => r.species === id && r.version === v);
        md += `| ${id} | ${rows.length} | ${v} | ${cols.map(c => avg(rows, c)).join(' | ')} |\n`;
    }
}
md += `\n## By lake and species\n\n${head.replace('| Lakes ', '| Lake ')}\n`;
for (const r of results) md += `| ${r.species} | ${r.lake} | ${r.version} | ${cols.map(c => r[c]).join(' | ')} |\n`;
if (problems.length) md += `\n## Problems\n\n${problems.map(p => `- ${p}`).join('\n')}\n`;
writeFileSync(join(OUT, 'summary.md'), md);
console.log(`\nWrote build/sim/results.csv, summary.md, top_days.csv${problems.length ? `\nProblems:\n  ${problems.join('\n  ')}` : ''}`);
