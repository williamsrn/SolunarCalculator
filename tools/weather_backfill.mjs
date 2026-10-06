// Weather backfill: Open-Meteo archive weather for 2000-2020, 2021 Jan-Jun and 2025 for every lake,
// downloaded slowly so the free API's limits are never hit. See docs/plans/WEATHER_BACKFILL.md.
//
//   node tools/weather_backfill.mjs            # work until the budget or a limit stops it, then exit
//   node tools/weather_backfill.mjs --sanity   # only the Geneva Lake comparison against the existing cache
//   node tools/weather_backfill.mjs --status   # print progress, make no requests
//
// Meant to be run repeatedly (an hourly scheduled task): every run resumes from the files on disk,
// and the state file remembers recent calls and any "blocked until" time, so an early run does nothing.
// Output (git-ignored): build/sim/wx_archive/<lake key>/<start>_<end>.json, STATE.json, LOG.md.
// If something needs the user (sanity test off, repeated errors) it writes build/sim/wx_archive/HALT.txt
// and does nothing more until that file is deleted.
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, renameSync, statfsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIM = join(ROOT, 'build', 'sim');
const OUT = join(SIM, 'wx_archive');
const STATE_PATH = join(OUT, 'STATE.json');
const LOG_PATH = join(OUT, 'LOG.md');
const HALT_PATH = join(OUT, 'HALT.txt');

const DAILY_BUDGET = 4000;      // estimated calls in any rolling 24 h (limit 10,000); 8,000 hit the daily limit at ~5,400, so the estimate is low
const HOURLY_BUDGET = 2500;     // estimated calls in any rolling hour (limit 5,000)
const GAP_MS = 12000;           // between requests (at least 10 s)
const HOURLY_WAIT_MS = 65 * 60000;
const DAILY_WAIT_MS = 25 * 3600000;
const OTHER_WAIT_MS = 5 * 60000;
const VARS = ['temperature_2m', 'precipitation', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];
const SANITY_TOLERANCE = { temperature_2m: 0.2, precipitation: 0.01, cloud_cover: 2, pressure_msl: 0.5, wind_speed_10m: 0.5, wind_direction_10m: 5, wind_gusts_10m: 0.5 };

const RANGES = [];
for (let y = 2000; y <= 2020; y++) RANGES.push([`${y}-01-01`, `${y}-12-31`]);
RANGES.push(['2021-01-01', '2021-06-30'], ['2025-01-03', '2025-12-31']);

const keyOf = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
const estCalls = (a, b) => days(a, b) / 14 * VARS.length / 10;
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19) + 'Z';

function loadLakes() {
    const all = JSON.parse(readFileSync(join(ROOT, 'tools', 'rating_sim_lakes_all.json'), 'utf8'));
    const fit = JSON.parse(readFileSync(join(ROOT, 'tools', 'rating_sim_lakes_fit.json'), 'utf8'));
    const byName = new Map(all.map(l => [l.name, l]));
    const first = fit.map(l => byName.get(l.name) || l);
    const seen = new Set(first.map(l => l.name));
    return [...first, ...all.filter(l => !seen.has(l.name))].map(l => ({ name: l.name, lat: l.lat, lon: l.lon, key: keyOf(l.name) }));
}

function loadState() {
    try { return JSON.parse(readFileSync(STATE_PATH, 'utf8')); } catch { return { calls: [], blockedUntil: 0, sanity: null }; }
}
function saveState(s) { writeFileSync(STATE_PATH, JSON.stringify(s)); }
function callsSince(s, ms) { const t = Date.now() - ms; return s.calls.filter(c => c.t >= t).reduce((a, c) => a + c.cost, 0); }
function log(s, lake, range, result) {
    appendFileSync(LOG_PATH, `${stamp()} | ${lake} | ${range} | ${result} | est. calls last 24h: ${callsSince(s, 86400000).toFixed(0)}\n`);
}
function halt(s, why) {
    writeFileSync(HALT_PATH, `${stamp()}\n${why}\nDelete this file to let the backfill continue.\n`);
    log(s, '-', '-', `HALT: ${why}`);
    console.error('HALT: ' + why);
    process.exit(2);
}

class LimitError extends Error { constructor(kind, reason) { super(reason); this.kind = kind; } }

async function fetchHourly(lake, start, end) {
    const params = new URLSearchParams({
        latitude: lake.lat.toFixed(4), longitude: lake.lon.toFixed(4),
        hourly: VARS.join(','),
        timezone: 'GMT', timeformat: 'unixtime', temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch',
        start_date: start, end_date: end,
    });
    let res, data;
    try {
        res = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`, { signal: AbortSignal.timeout(120000) });
        data = await res.json();
    } catch (e) { throw new Error(`network/parse: ${e.message}`); }
    if (!res.ok || data.error) {
        const reason = String(data && data.reason || res.status);
        if (/hourly api request limit/i.test(reason)) throw new LimitError('hourly', reason);
        if (/daily api request limit/i.test(reason)) throw new LimitError('daily', reason);
        if (/minutely api request limit/i.test(reason)) throw new LimitError('minutely', reason);
        if (/limit exceeded/i.test(reason)) throw new LimitError('other-limit', reason);
        throw new Error(`HTTP ${res.status}: ${reason}`);
    }
    return data.hourly;
}

// Returns a list of problems (empty if fine) and the null counts
function check(h, start, end) {
    const problems = [];
    const n = days(start, end) * 24;
    if (!h || !Array.isArray(h.time)) return { problems: ['no hourly.time'], nulls: {} };
    if (h.time.length !== n) problems.push(`time has ${h.time.length}, expected ${n}`);
    if (h.time[0] !== Date.parse(`${start}T00:00:00Z`) / 1000) problems.push('first time is not the start date 00:00 UTC');
    if (h.time[h.time.length - 1] !== Date.parse(`${end}T23:00:00Z`) / 1000) problems.push('last time is not the end date 23:00 UTC');
    for (let i = 1; i < h.time.length; i++) if (h.time[i] - h.time[i - 1] !== 3600) { problems.push(`time step at index ${i}`); break; }
    const nulls = {};
    for (const v of VARS) {
        if (!Array.isArray(h[v]) || h[v].length !== h.time.length) { problems.push(`${v} length differs from time`); continue; }
        nulls[v] = h[v].reduce((a, x) => a + (x == null ? 1 : 0), 0);
    }
    return { problems, nulls };
}

async function sanityTest(state) {
    const lake = loadLakes()[0];
    if (lake.key !== 'geneva_lake_wi') throw new Error('first lake is not Geneva Lake WI');
    const h = await fetchHourly(lake, '2022-01-01', '2022-01-14');
    state.calls.push({ t: Date.now(), cost: estCalls('2022-01-01', '2022-01-14') });
    const old = JSON.parse(readFileSync(join(SIM, 'wx_geneva_lake_wi_2022-2024.json'), 'utf8'));
    const idx = new Map(old.time.map((t, i) => [t, i]));
    const maxDiff = {}; let matched = 0, bad = false;
    for (let i = 0; i < h.time.length; i++) {
        const j = idx.get(h.time[i]);
        if (j === undefined) continue;
        matched++;
        for (const v of VARS) {
            const a = h[v][i], b = old[v][j];
            if (a == null || b == null) { if ((a == null) !== (b == null)) maxDiff[v] = Infinity; continue; }
            maxDiff[v] = Math.max(maxDiff[v] || 0, Math.abs(a - b));
        }
    }
    for (const v of VARS) if ((maxDiff[v] || 0) > SANITY_TOLERANCE[v]) bad = true;
    state.sanity = { when: stamp(), matched, maxDiff, ok: !bad && matched === h.time.length };
    saveState(state);
    log(state, 'Geneva Lake WI', '2022-01-01_2022-01-14 (sanity, not saved)', `matched ${matched}/${h.time.length}; max diff ${JSON.stringify(maxDiff)}`);
    console.log('Sanity test:', JSON.stringify(state.sanity, null, 1));
    return state.sanity.ok;
}

function progress(lakes) {
    let complete = 0, partial = [], none = 0;
    for (const l of lakes) {
        let n = 0;
        const dir = join(OUT, l.key);
        if (existsSync(dir)) n = readdirSync(dir).filter(f => f.endsWith('.json') && statSync(join(dir, f)).size > 0).length;
        if (n === RANGES.length) complete++; else if (n) partial.push(`${l.name} (${n}/${RANGES.length})`); else none++;
    }
    return { complete, partial, none };
}

async function main() {
    mkdirSync(OUT, { recursive: true });
    const lakes = loadLakes();
    const state = loadState();
    const arg = process.argv[2];

    if (arg === '--status') {
        const p = progress(lakes);
        console.log(`complete ${p.complete}/${lakes.length}, partial ${p.partial.length}, not started ${p.none}`);
        if (p.partial.length) console.log('partial:', p.partial.join(', '));
        console.log(`est. calls last 24h ${callsSince(state, 86400000).toFixed(0)}, last hour ${callsSince(state, 3600000).toFixed(0)}`);
        if (state.blockedUntil > Date.now()) console.log('blocked until', new Date(state.blockedUntil).toISOString());
        console.log('sanity:', JSON.stringify(state.sanity));
        if (existsSync(HALT_PATH)) console.log('HALT:', readFileSync(HALT_PATH, 'utf8'));
        return;
    }
    if (existsSync(HALT_PATH)) { console.log('HALT file present; not running.\n' + readFileSync(HALT_PATH, 'utf8')); process.exit(2); }
    if (state.blockedUntil > Date.now()) { console.log('Blocked until', new Date(state.blockedUntil).toISOString()); return; }
    state.calls = state.calls.filter(c => c.t >= Date.now() - 2 * 86400000);

    const free = statfsSync(OUT);
    if (free.bavail * free.bsize < 3e9) halt(state, 'less than 3 GB free disk space');

    if (arg === '--sanity' || !state.sanity) {
        try { await sanityTest(state); }
        catch (e) {
            if (e instanceof LimitError) { state.blockedUntil = Date.now() + (e.kind === 'daily' ? DAILY_WAIT_MS : HOURLY_WAIT_MS); saveState(state); log(state, '-', 'sanity', e.message); console.log('Limit:', e.message); return; }
            halt(state, `sanity test failed: ${e.message}`);
        }
        if (arg === '--sanity') return;
        await sleep(GAP_MS);
    }
    if (!state.sanity.ok) halt(state, `sanity test shows differences from the existing cache: ${JSON.stringify(state.sanity.maxDiff)}. The archive may have changed. Check before mixing old and new years.`);

    for (const lake of lakes) {
        const dir = join(OUT, lake.key);
        let wasMissing = false;
        for (const [start, end] of RANGES) {
            const path = join(dir, `${start}_${end}.json`);
            if (existsSync(path) && statSync(path).size > 0) continue;
            wasMissing = true;
            const cost = estCalls(start, end);
            if (callsSince(state, 86400000) + cost > DAILY_BUDGET || callsSince(state, 3600000) + cost > HOURLY_BUDGET) {
                // Hourly budget frees up on its own; the next scheduled run picks it up either way
                console.log('Budget reached; stopping. Est. calls last 24h:', callsSince(state, 86400000).toFixed(0));
                return;
            }
            let h;
            for (let attempt = 0; ; attempt++) {
                try {
                    h = await fetchHourly(lake, start, end);
                    state.calls.push({ t: Date.now(), cost });
                    break;
                } catch (e) {
                    state.calls.push({ t: Date.now(), cost });   // count it, to be safe
                    if (e instanceof LimitError) {
                        const wait = e.kind === 'daily' ? DAILY_WAIT_MS : e.kind === 'minutely' ? OTHER_WAIT_MS : HOURLY_WAIT_MS;
                        state.blockedUntil = Date.now() + wait;
                        saveState(state);
                        log(state, lake.name, `${start}_${end}`, `LIMIT (${e.kind}): ${e.message}`);
                        console.log(`Limit (${e.kind}): ${e.message}. Blocked until ${new Date(state.blockedUntil).toISOString()}`);
                        return;
                    }
                    log(state, lake.name, `${start}_${end}`, `error: ${e.message}${attempt ? ' (second failure)' : ' (retry in 5 min)'}`);
                    if (attempt) { saveState(state); halt(state, `${lake.name} ${start}_${end}: ${e.message}`); }
                    saveState(state);
                    await sleep(OTHER_WAIT_MS);
                }
            }
            const { problems, nulls } = check(h, start, end);
            if (problems.length) { saveState(state); halt(state, `${lake.name} ${start}_${end}: bad reply: ${problems.join('; ')}`); }
            mkdirSync(dir, { recursive: true });
            writeFileSync(path + '.tmp', JSON.stringify(h));
            renameSync(path + '.tmp', path);
            const total = days(start, end) * 24;
            const heavy = Object.entries(nulls).filter(([, c]) => c / total > 0.01).map(([v, c]) => `${v} ${c}/${total}`);
            log(state, lake.name, `${start}_${end}`, heavy.length ? `ok, MANY NULLS: ${heavy.join(', ')}` : 'ok');
            saveState(state);
            await sleep(GAP_MS);
        }
        const n = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json') && statSync(join(dir, f)).size > 0).length : 0;
        if (wasMissing && n === RANGES.length) log(state, lake.name, 'all', `complete (${RANGES.length} files)`);
    }
    console.log('All lakes complete.');
    log(state, '-', '-', 'ALL 155 LAKES COMPLETE');
}

main().catch(e => { console.error(e); process.exit(1); });
