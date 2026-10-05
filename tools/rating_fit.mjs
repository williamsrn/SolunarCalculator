// Rating fit: recomputes every day's rating from a simulation dump under other settings,
// in seconds instead of hours, and compares the band counts with the targets.
// The dump comes from: node tools/rating_sim.mjs --label <name> --dump (see
// docs/plans/RATING_CALIBRATION_SIM.md).
//
//   node tools/rating_fit.mjs <run label> [settings.json]   one setting set, full table
//   node tools/rating_fit.mjs <run label> --grid            search; prints the best few
//
// The math here mirrors js/scoring.js (solunar score, combine, finalScore, season factor).
// Check: with the code's settings (CODE below) it must reproduce the run's results.csv;
// the script prints that check first. Keep the two in step when scoring.js changes.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = join(ROOT, 'build', 'sim', 'runs');
const TARGET = { d10: [1, 3], d95: [3, 6], d9: [8, 12], d8: [15, 25], one: [5, 10] };
const BANDS = [['d10', s => s >= 9.95], ['d95', s => s >= 9.5 && s < 9.95], ['d9', s => s >= 9 && s < 9.5], ['d8', s => s >= 8 && s < 9],
    ['zero', s => s === 0], ['half', s => s > 0 && s < 1.5], ['one', s => s >= 1.5 && s < 2.5]];

// The settings in js/scoring.js today (update with the code)
const CODE = {
    lunar: 'squeeze',          // 'squeeze': solunar pulled toward NEUTRAL by lunar sensitivity (current code)
                               // 'phase': sensitivity scales only the moon-phase share; every species keeps the full range
    phaseShare: 0.45, neutral: 5.5, periodSpan: 9,
    boostWeights: [1, 0.8, 0.65, 0.5], seasonBoostShare: 0.7, seasonLowShare: 1,
    envMin: 0.4, envMax: 1.6,
    curve: { start: 5, scale: 14, ceiling: 14.17 },
};

const [label, second] = process.argv.slice(2);
if (!label) { console.error('Usage: node tools/rating_fit.mjs <run label> [settings.json | --grid]'); process.exit(1); }
const dumpPath = join(RUNS, label, 'dump.jsonl.gz');
if (!existsSync(dumpPath)) { console.error(`No dump in build/sim/runs/${label}/ (run rating_sim.mjs with --dump).`); process.exit(1); }

// --- load the dump into flat arrays ---
const TYPES = [];
const typeId = t => { let i = TYPES.indexOf(t); if (i < 0) { i = TYPES.length; TYPES.push(t); } return i; };
const series = []; // { lake, species, sens, years, days: [{ ice, periods: [{ phase, period, veto, f: [[type, mult, activity]] }] }] }
for (const line of gunzipSync(readFileSync(dumpPath)).toString('utf8').split('\n')) {
    if (!line) continue;
    const s = JSON.parse(line);
    series.push({
        lake: s.lake, species: s.species, sens: s.lunarSensitivity, years: s.years.length,
        days: s.days.map(([, , , ice, periods]) => ({
            ice: !!ice,
            periods: periods.map(([phase, period, f]) => ({
                phase, period, veto: f.some(x => x[0].endsWith('!')),
                f: f.filter(x => !x[0].endsWith('!')).map(([t, m, a]) => [typeId(t), m, a]),
            })),
        })),
    });
}
const SEASON = TYPES.indexOf('season');

// --- the rating math (mirrors js/scoring.js) ---
function solunar(p, sens, cfg) {
    if (cfg.lunar === 'phase') {
        const share = cfg.phaseShare * sens;
        return 1 + cfg.periodSpan * (share * p.phase + (1 - share) * p.period);
    }
    const raw = 1 + cfg.periodSpan * (cfg.phaseShare * p.phase + (1 - cfg.phaseShare) * p.period);
    return cfg.neutral + sens * (raw - cfg.neutral);
}

function env(p, cfg) {
    let mult = 1;
    const boosts = [];
    for (const [t, m, a] of p.f) {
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
        const counts = Object.fromEntries(BANDS.map(([k]) => [k, 0]));
        for (const d of s.days) {
            if (d.ice) continue;
            let best = 1;
            let any = false;
            for (const p of d.periods) {
                const score = p.veto ? 0 : finalScore(solunar(p, s.sens, cfg) * env(p, cfg), cfg.curve);
                best = any ? Math.max(best, score) : score;
                any = true;
            }
            const score = any ? best : 1;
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

// Curve through two anchors: raw `perfect` -> 7.75 and raw `top` -> 9.97, bending from `start`
function curveFromAnchors(start, perfect, top) {
    const y1 = 7.75 - start, y2 = 9.97 - start, x1 = perfect - start, x2 = top - start;
    if (x1 <= 0 || x2 <= x1 || y2 / y1 >= x2 / x1) return null; // would need an upward-bending curve
    let lo = 0.01, hi = 1000;
    const ratio = k => (1 - Math.exp(-x2 / k)) / (1 - Math.exp(-x1 / k));
    for (let i = 0; i < 80; i++) { const k = (lo + hi) / 2; if (ratio(k) > y2 / y1) hi = k; else lo = k; }
    const scale = (lo + hi) / 2;
    return { start, scale: +scale.toFixed(3), ceiling: +(start + y1 / (1 - Math.exp(-x1 / scale))).toFixed(3) };
}

function table(bySpecies) {
    const f = v => v.toFixed(1).padStart(6);
    let out = `${'species'.padEnd(18)}${'lakes'.padStart(6)}${['10', '9.5', '9', '8', '8+', '½★', '1★', '0★'].map(h => h.padStart(6)).join('')}\n`;
    for (const [id, r] of Object.entries(bySpecies).sort((a, b) => b[1].lakes - a[1].lakes)) {
        out += `${id.padEnd(18)}${String(r.lakes).padStart(6)}${f(r.d10)}${f(r.d95)}${f(r.d9)}${f(r.d8)}${f(r.d10 + r.d95 + r.d9 + r.d8)}${f(r.half)}${f(r.one)}${f(r.zero)}\n`;
    }
    return out + `targets: 10 1-3, 9.5 3-6, 9 8-12, 8 15-25, 1★ 5-10\n`;
}

// --- check against the run's own results ---
const csv = readFileSync(join(RUNS, label, 'results.csv'), 'utf8').trim().split('\n');
const head = csv[0].split(',');
const col = name => head.indexOf(name);
const mine = evaluate(CODE);
let worst = 0;
const runRows = csv.slice(1).map(l => l.split(',')).filter(c => c[col('version')] === label);
const avgRun = (id, k) => { const r = runRows.filter(c => c[col('species')] === id); return r.reduce((s, c) => s + Number(c[col(k)]), 0) / r.length; };
for (const id of Object.keys(mine)) for (const k of ['d10', 'd95', 'd9', 'd8', 'one']) worst = Math.max(worst, Math.abs(avgRun(id, k) - mine[id][k]));
console.log(`Check: the code's settings reproduce ${label}'s results within ${worst.toFixed(2)} days/year ${worst < 0.15 ? '(ok)' : '(MISMATCH: rating_fit.mjs and js/scoring.js differ)'}\n`);

// --- one setting set, or a search ---
if (second !== '--grid') {
    const cfg = second ? { ...CODE, ...JSON.parse(readFileSync(second, 'utf8')) } : CODE;
    if (cfg.anchors) cfg.curve = curveFromAnchors(cfg.anchors.start, cfg.anchors.perfect, cfg.anchors.top) || cfg.curve;
    const r = evaluate(cfg);
    console.log(JSON.stringify(cfg));
    console.log(table(r) + `loss ${loss(r).toFixed(3)}`);
} else {
    const results = [];
    for (const lunar of ['squeeze', 'phase'])
    for (const start of [5, 6, 7])
    for (const perfect of [8.5, 9, 9.5])
    for (const top of [12.5, 13.5, 14.5])
    for (const w of [[1, 0.8, 0.65, 0.5], [1, 0.9, 0.8, 0.7], [1, 1, 1, 1]])
    for (const seasonBoostShare of [0.5, 0.7, 1])
    for (const seasonLowShare of [0.6, 0.8, 1]) {
        const curve = curveFromAnchors(start, perfect, top);
        if (!curve) continue;
        const cfg = { ...CODE, lunar, boostWeights: w, seasonBoostShare, seasonLowShare, curve, anchors: { start, perfect, top } };
        const r = evaluate(cfg);
        results.push({ cfg, r, l: loss(r) });
    }
    results.sort((a, b) => a.l - b.l);
    for (const x of results.slice(0, 5)) {
        console.log(`loss ${x.l.toFixed(3)}  ${JSON.stringify({ lunar: x.cfg.lunar, anchors: x.cfg.anchors, curve: x.cfg.curve, boostWeights: x.cfg.boostWeights, seasonBoostShare: x.cfg.seasonBoostShare, seasonLowShare: x.cfg.seasonLowShare })}`);
        console.log(table(x.r));
    }
    console.log(`${results.length} setting sets tried`);
}
