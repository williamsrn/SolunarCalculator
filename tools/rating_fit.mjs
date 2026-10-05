// Rating fit: recomputes every day's rating from a simulation dump under other settings,
// in seconds instead of hours, and compares the band counts with the targets.
// The dump comes from: node tools/rating_sim.mjs --label <name> --dump (see
// docs/plans/RATING_CALIBRATION_SIM.md).
//
//   node tools/rating_fit.mjs <run label> [settings.json]   one setting set, full table
//   node tools/rating_fit.mjs <run label> --grid            search; prints the best few
//
// The math here mirrors js/scoring.js (timing shares, combine, finalScore, season factor).
// Check: with the code's settings (CODE below) it must reproduce the run's results.csv;
// the script prints that check first. Keep the two in step when scoring.js changes.
// What it can't change (fixed in the dump): major/minor weights, dawn weight, the factor
// values other than the season activity.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = join(ROOT, 'build', 'sim', 'runs');
const TARGET = { d10: [1, 3], d95: [3, 6], d9: [8, 12], d8: [15, 25], one: [5, 10] };
const BANDS = [['d10', s => s >= 9.95], ['d95', s => s >= 9.5 && s < 9.95], ['d9', s => s >= 9 && s < 9.5], ['d8', s => s >= 8 && s < 9],
    ['zero', s => s === 0], ['half', s => s > 0 && s < 1.5], ['one', s => s >= 1.5 && s < 2.5]];
const PERFECT_TIMING = 10, PERFECT_SCORE = 7.75; // the user's anchor: perfect timing, ordinary weather
const BEST_SEASON_ACTIVITY = 1.25, BEST_SEASON_TARGET = 8.4; // ...with the best season too: about 8.4

// The settings in js/scoring.js today (update with the code)
const CODE = {
    shares: { twilight: 0.40, period: 0.25, phase: 0.35 },
    boostWeights: [1, 0.8, 0.65, 0.5], seasonBoostShare: 0.7, seasonLowShare: 1,
    envMin: 0.4, envMax: 1.6,
    curve: { start: 5, scale: 14, ceiling: 14.17 },
};

const [label, second] = process.argv.slice(2);
if (!label) { console.error('Usage: node tools/rating_fit.mjs <run label> [settings.json | --grid]'); process.exit(1); }
const dumpPath = join(RUNS, label, 'dump.jsonl.gz');
if (!existsSync(dumpPath)) { console.error(`No dump in build/sim/runs/${label}/ (run rating_sim.mjs with --dump).`); process.exit(1); }

// --- load the dump ---
const TYPES = [];
const typeId = t => { let i = TYPES.indexOf(t); if (i < 0) { i = TYPES.length; TYPES.push(t); } return i; };
const series = []; // { lake, species, sens, years, days: [{ ice, cands: [{ tw, pe, ph, veto, f: [[type, mult, activity]] }] }] }
for (const line of gunzipSync(readFileSync(dumpPath)).toString('utf8').split('\n')) {
    if (!line) continue;
    const s = JSON.parse(line);
    series.push({
        lake: s.lake, species: s.species, sens: s.lunarSensitivity, years: s.years.length,
        days: s.days.map(([, , , ice, cands]) => ({
            ice: !!ice,
            cands: cands.map(([tw, pe, ph, f]) => ({
                tw, pe, ph, veto: f.some(x => x[0].endsWith('!')),
                f: f.filter(x => !x[0].endsWith('!')).map(([t, m, a]) => [typeId(t), m, a]),
            })),
        })),
    });
}
const SEASON = TYPES.indexOf('season');

// --- the rating math (mirrors js/scoring.js) ---
function sharesFor(sens, shares) {
    const phase = shares.phase * sens;
    const spare = shares.phase - phase;
    const rest = shares.twilight + shares.period;
    return { twilight: shares.twilight + spare * shares.twilight / rest, period: shares.period + spare * shares.period / rest, phase };
}

function env(c, cfg) {
    let mult = 1;
    const boosts = [];
    for (const [t, m, a] of c.f) {
        let v = m;
        if (t === SEASON && a != null) v = a > 1 ? 1 + (a - 1) * cfg.seasonBoostShare : 1 - (1 - a) * cfg.seasonLowShare;
        if (v > 1) boosts.push(Math.log(v)); else mult *= v;
    }
    boosts.sort((x, y) => y - x);
    const w = cfg.boostWeights;
    boosts.forEach((b, i) => { mult *= Math.exp(b * w[Math.min(i, w.length - 1)]); });
    return Math.min(Math.max(mult, cfg.envMin), cfg.envMax);
}

function finalScore(raw, c) {
    const bent = raw <= c.start ? raw : c.start + (c.ceiling - c.start) * (1 - Math.exp(-(raw - c.start) / c.scale));
    return Math.min(Math.max(bent, 1), 10);
}

// Per species: average open-water days per year per lake in each band
function evaluate(cfg) {
    const bySpecies = {};
    for (const s of series) {
        const w = sharesFor(s.sens, cfg.shares);
        const counts = Object.fromEntries(BANDS.map(([k]) => [k, 0]));
        for (const d of s.days) {
            if (d.ice) continue;
            let score = d.cands.length ? -1 : 1;
            for (const c of d.cands) {
                const timing = 1 + 9 * (w.twilight * c.tw + w.period * c.pe + w.phase * c.ph);
                score = Math.max(score, c.veto ? 0 : finalScore(timing * env(c, cfg), cfg.curve));
            }
            for (const [k, test] of BANDS) if (test(score)) counts[k]++;
        }
        const row = (bySpecies[s.species] ??= { lakes: 0, ...Object.fromEntries(BANDS.map(([k]) => [k, 0])) });
        row.lakes++;
        for (const [k] of BANDS) row[k] += counts[k] / s.years;
    }
    for (const row of Object.values(bySpecies)) for (const [k] of BANDS) row[k] /= row.lakes;
    return bySpecies;
}

// How far from the targets: squared distance outside each band's range, relative to its middle,
// averaged over species weighted by how many lakes have them
function loss(bySpecies) {
    let total = 0, weight = 0;
    for (const row of Object.values(bySpecies)) {
        let l = 0;
        for (const [k, [lo, hi]] of Object.entries(TARGET)) {
            const v = row[k], mid = (lo + hi) / 2;
            const off = v < lo ? lo - v : v > hi ? v - hi : 0;
            l += (off / mid) ** 2;
        }
        total += l * row.lakes; weight += row.lakes;
    }
    return total / weight;
}

// Curve through the user's anchor (timing 10, ordinary weather -> 7.75) and raw `top` -> 9.97
function curveFromAnchors(start, top) {
    const y1 = PERFECT_SCORE - start, y2 = 9.97 - start, x1 = PERFECT_TIMING - start, x2 = top - start;
    if (x1 <= 0 || x2 <= x1 || y2 / y1 >= x2 / x1) return null; // would need an upward-bending curve
    let lo = 0.01, hi = 1000;
    const ratio = k => (1 - Math.exp(-x2 / k)) / (1 - Math.exp(-x1 / k));
    for (let i = 0; i < 80; i++) { const k = (lo + hi) / 2; if (ratio(k) > y2 / y1) hi = k; else lo = k; }
    const scale = (lo + hi) / 2;
    return { start, scale: +scale.toFixed(3), ceiling: +(start + y1 / (1 - Math.exp(-x1 / scale))).toFixed(3) };
}

const anchors = cfg => {
    const season = 1 + (BEST_SEASON_ACTIVITY - 1) * cfg.seasonBoostShare;
    return `perfect timing, ordinary weather ${finalScore(PERFECT_TIMING, cfg.curve).toFixed(2)} (want ${PERFECT_SCORE}); ` +
        `with the best season (activity ${BEST_SEASON_ACTIVITY}) ${finalScore(PERFECT_TIMING * season, cfg.curve).toFixed(2)} (want ~${BEST_SEASON_TARGET})`;
};

function table(bySpecies) {
    const f = v => v.toFixed(1).padStart(6);
    let out = `${'species'.padEnd(18)}${'lakes'.padStart(6)}${['10', '9.5', '9', '8', '8+', '½★', '1★', '0★'].map(h => h.padStart(6)).join('')}\n`;
    for (const [id, r] of Object.entries(bySpecies).sort((a, b) => b[1].lakes - a[1].lakes)) {
        out += `${id.padEnd(18)}${String(r.lakes).padStart(6)}${f(r.d10)}${f(r.d95)}${f(r.d9)}${f(r.d8)}${f(r.d10 + r.d95 + r.d9 + r.d8)}${f(r.half)}${f(r.one)}${f(r.zero)}\n`;
    }
    return out + 'targets: 10 1-3, 9.5 3-6, 9 8-12, 8 15-25, 1★ 5-10\n';
}

// --- check against the run's own results ---
const csv = readFileSync(join(RUNS, label, 'results.csv'), 'utf8').trim().split('\n');
const head = csv[0].split(',');
const col = name => head.indexOf(name);
const runRows = csv.slice(1).map(l => l.split(',')).filter(c => c[col('version')] === label);
const avgRun = (id, k) => { const r = runRows.filter(c => c[col('species')] === id); return r.reduce((s, c) => s + Number(c[col(k)]), 0) / r.length; };
const mine = evaluate(CODE);
let worst = 0;
for (const id of Object.keys(mine)) for (const k of ['d10', 'd95', 'd9', 'd8', 'one']) worst = Math.max(worst, Math.abs(avgRun(id, k) - mine[id][k]));
console.log(`Check: the code's settings reproduce ${label}'s results within ${worst.toFixed(2)} days/year ${worst < 0.15 ? '(ok)' : '(MISMATCH: rating_fit.mjs and js/scoring.js differ)'}\n`);

// --- one setting set, or a search ---
if (second !== '--grid') {
    const cfg = second ? { ...CODE, ...JSON.parse(readFileSync(second, 'utf8')) } : CODE;
    if (cfg.anchors) cfg.curve = curveFromAnchors(cfg.anchors.start, cfg.anchors.top) || cfg.curve;
    const r = evaluate(cfg);
    console.log(JSON.stringify(cfg));
    console.log(table(r) + `${anchors(cfg)}\nloss ${loss(r).toFixed(3)}`);
} else {
    // Stacked boosts stay tempered (the user's call): no [1, 1, 1, 1]
    const results = [];
    for (const shares of [{ twilight: 0.40, period: 0.25, phase: 0.35 }, { twilight: 0.45, period: 0.25, phase: 0.30 }, { twilight: 0.35, period: 0.30, phase: 0.35 }])
    for (const start of [5, 6, 7])
    for (const top of [13, 14.5, 16])
    for (const boostWeights of [[1, 0.8, 0.65, 0.5], [1, 0.85, 0.7, 0.6], [1, 0.9, 0.8, 0.7]])
    for (const seasonBoostShare of [0.4, 0.55, 0.7])
    for (const seasonLowShare of [0.6, 0.8, 1]) {
        const curve = curveFromAnchors(start, top);
        if (!curve) continue;
        const cfg = { ...CODE, shares, boostWeights, seasonBoostShare, seasonLowShare, curve, anchors: { start, top } };
        const r = evaluate(cfg);
        results.push({ cfg, r, l: loss(r) });
    }
    results.sort((a, b) => a.l - b.l);
    for (const x of results.slice(0, 5)) {
        const { shares, anchors: a, curve, boostWeights, seasonBoostShare, seasonLowShare } = x.cfg;
        console.log(`loss ${x.l.toFixed(3)}  ${JSON.stringify({ shares, anchors: a, curve, boostWeights, seasonBoostShare, seasonLowShare })}`);
        console.log(`  ${anchors(x.cfg)}`);
        console.log(table(x.r));
    }
    console.log(`${results.length} setting sets tried`);
}
