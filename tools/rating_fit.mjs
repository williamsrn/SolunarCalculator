// Rating fit: recomputes every day's rating from a simulation dump under other settings,
// in seconds instead of hours, and compares the band counts with the targets.
// The dump comes from: node tools/rating_sim.mjs --label <name> --dump (see
// docs/plans/RATING_CALIBRATION_SIM.md).
//
//   node tools/rating_fit.mjs <run label> [settings.json]   one setting set, full table
//   node tools/rating_fit.mjs <run label> --grid            search; prints the best few
//   node tools/rating_fit.mjs <run label> --calibrate [settings.json]
//        fits a piecewise curve (knots) to the targets from the pooled days of every species
//
// The math here mirrors js/scoring.js (timing shares, combine, finalScore, season factor).
// Check: with the code's settings (CODE below) it must reproduce the run's results.csv;
// the script prints that check first. Keep the two in step when scoring.js changes.
// What it can't change (fixed in the dump): major/minor weights, dawn weight, the factor
// values other than the season activity.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = join(ROOT, 'build', 'sim', 'runs');
const TARGET = { d10: [1, 3], d95: [3, 6], d9: [8, 12], d8: [15, 25], one: [5, 10] };
const BANDS = [['d10', s => s >= 9.95], ['d95', s => s >= 9.5 && s < 9.95], ['d9', s => s >= 9 && s < 9.5], ['d8', s => s >= 8 && s < 9],
    ['zero', s => s === 0], ['half', s => s > 0 && s < 1.5], ['one', s => s >= 1.5 && s < 2.5]];
const PERFECT_TIMING = 10, PERFECT_SCORE = 7.75; // the user's anchor: perfect timing, ordinary weather
const BEST_SEASON_ACTIVITY = 1.25, BEST_SEASON_TARGET = 8.4; // ...with the best season too: about 8.4

// species.ratingStretch from data/species.json; a settings file can override it with
// { "stretch": { "<species id>": k } }
const STRETCH_FROM = 7;
const speciesJson = JSON.parse(readFileSync(join(ROOT, 'data', 'species.json'), 'utf8'));
const SPECIES_STRETCH = Object.fromEntries((Array.isArray(speciesJson) ? speciesJson : speciesJson.species || Object.values(speciesJson))
    .filter(x => x && x.id && x.ratingStretch != null).map(x => [x.id, x.ratingStretch]));
const stretchOf = (cfg, id) => (cfg.stretch && cfg.stretch[id] != null ? cfg.stretch[id] : SPECIES_STRETCH[id] ?? 1);

// The settings in js/scoring.js today (update with the code)
const CODE = {
    shares: { twilight: 0.40, period: 0.25, phase: 0.35 },
    // How a species with lunar.sensitivity < 1 uses the moon-phase share it doesn't need:
    // 'redistribute' (give it to twilight and periods) or 'fill' (the phase part counts
    // sensitivity x phase + (1 - sensitivity) x phaseNeutral: the moon neither helps nor hurts)
    timingMode: 'redistribute', phaseNeutral: 0.35,
    boostWeights: [1, 0.9, 0.8, 0.7], seasonBoostShare: 0.2, seasonLowShare: 0.6,
    envMin: 0.4, envMax: 1.6,
    curve: { knots: [[3.005, 1], [3.529, 1.5], [4.081, 2.5], [8.845, 8], [9.67, 9], [10.281, 9.5], [10.976, 9.95], [11.276, 10]] },
    freeAnchor: true, // --calibrate: perfect timing in ordinary weather goes where the targets put it (~9.1)
};

const [label, second] = process.argv.slice(2);
if (!label) { console.error('Usage: node tools/rating_fit.mjs <run label> [settings.json | --grid]'); process.exit(1); }
const dumpPath = join(RUNS, label, 'dump.jsonl.gz');
if (!existsSync(dumpPath)) { console.error(`No dump in build/sim/runs/${label}/ (run rating_sim.mjs with --dump).`); process.exit(1); }

// --- load the dump ---
const TYPES = [];
const typeId = t => { let i = TYPES.indexOf(t); if (i < 0) { i = TYPES.length; TYPES.push(t); } return i; };
const series = []; // { lake, species, sens, years, days: [{ ice, cands: [{ tw, pe, ph, veto, f: [[type, mult, activity]] }] }] }
for await (const line of createInterface({ input: createReadStream(dumpPath).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue;
    const s = JSON.parse(line);
    series.push({
        lake: s.lake, species: s.species, sens: s.lunarSensitivity, years: s.years.length,
        days: s.days.map(([date, , phase, ice, cands]) => ({
            month: Number(date.slice(5, 7)), phase,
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
function timingOf(c, sens, cfg, species) {
    if (cfg.sensitivity && species && cfg.sensitivity[species] != null) sens = cfg.sensitivity[species];
    const sh = cfg.shares;
    if (cfg.timingMode === 'fill') {
        const phase = sens * c.ph + (1 - sens) * cfg.phaseNeutral;
        return 1 + 9 * (sh.twilight * c.tw + sh.period * c.pe + sh.phase * phase);
    }
    const w = sharesFor(sens, sh);
    return 1 + 9 * (w.twilight * c.tw + w.period * c.pe + w.phase * c.ph);
}

function sharesFor(sens, shares) {
    const phase = shares.phase * sens;
    const spare = shares.phase - phase;
    const rest = shares.twilight + shares.period;
    return { twilight: shares.twilight + spare * shares.twilight / rest, period: shares.period + spare * shares.period / rest, phase };
}

// Optional what-ifs on top of the dumped factors (settings.json):
//   activity: { species: { phase name: value } }   replaces that phase's activity
//   wind: { ideal: 1.05, calmPenalty: [species] }   in-range bonus, calm neutral except listed,
//                                                   the ramp above the range starts at the bonus
//   noMoonlight: [species]                          moonlight factor off (fullMoonNightFeeding 0)
const WIND = () => TYPES.indexOf('wind'), MOONLIGHT = () => TYPES.indexOf('moonlight');
function env(c, cfg, species, phase) {
    let mult = 1;
    const boosts = [];
    const actOverride = cfg.activity && cfg.activity[species] && phase != null ? cfg.activity[species][phase] : undefined;
    for (const [t, m, a0] of c.f) {
        let v = m;
        const a = t === SEASON && a0 != null && actOverride != null ? actOverride : a0;
        if (t === SEASON && a != null) v = a > 1 ? 1 + (a - 1) * cfg.seasonBoostShare : 1 - (1 - a) * cfg.seasonLowShare;
        if (cfg.wind && t === WIND()) {
            const ideal = cfg.wind.ideal, calmPenalty = (cfg.wind.calmPenalty || []).includes(species);
            if (Math.abs(m - 1.15) < 0.001) v = ideal;                     // in the ideal range
            else if (Math.abs(m - 0.95) < 0.001) v = calmPenalty ? 0.95 : 1; // calmer than ideal
            else if (m >= 0.8 && m < 1) v = ideal - (1 - m) / 0.2 * (ideal - 0.8); // the ramp, no cliff
        }
        if (cfg.noMoonlight && t === MOONLIGHT() && cfg.noMoonlight.includes(species)) v = 1;
        if (v > 1) boosts.push(Math.log(v)); else mult *= v;
    }
    boosts.sort((x, y) => y - x);
    const w = cfg.boostWeights;
    boosts.forEach((b, i) => { mult *= Math.exp(b * w[Math.min(i, w.length - 1)]); });
    return Math.min(Math.max(mult, cfg.envMin), cfg.envMax);
}

function finalScore(raw, c, stretch = 1) {
    if (stretch !== 1 && raw > STRETCH_FROM) raw = STRETCH_FROM + (raw - STRETCH_FROM) * stretch; // as js/scoring.js
    if (c.knots) { // piecewise linear through [raw, score] points; identity below the first
        const k = c.knots;
        if (raw <= k[0][0]) return 1;
        for (let i = 1; i < k.length; i++) {
            if (raw <= k[i][0]) return Math.min(Math.max(k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (raw - k[i - 1][0]) / (k[i][0] - k[i - 1][0]), 1), 10);
        }
        return 10;
    }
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
            let score = d.cands.length ? -1 : 1;
            for (const c of d.cands) {
                const timing = timingOf(c, s.sens, cfg, s.species);
                score = Math.max(score, c.veto ? 0 : finalScore(timing * env(c, cfg, s.species, d.phase), cfg.curve, stretchOf(cfg, s.species)));
            }
            for (const [k, test] of BANDS) if (test(score)) counts[k]++;
            if (score >= 8 && d.month === 10) counts.oct8 = (counts.oct8 || 0) + 1;
        }
        const row = (bySpecies[s.species] ??= { lakes: 0, oct8: 0, ...Object.fromEntries(BANDS.map(([k]) => [k, 0])) });
        row.lakes++;
        row.oct8 += (counts.oct8 || 0) / s.years;
        for (const [k] of BANDS) row[k] += counts[k] / s.years;
    }
    for (const row of Object.values(bySpecies)) { for (const [k] of BANDS) row[k] /= row.lakes; row.oct8 /= row.lakes; }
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
    let out = `${'species'.padEnd(18)}${'lakes'.padStart(6)}${['10', '9.5', '9', '8', '8+', '½★', '1★', '0★', 'Oct%'].map(h => h.padStart(6)).join('')}\n`;
    for (const [id, r] of Object.entries(bySpecies).sort((a, b) => b[1].lakes - a[1].lakes)) {
        const eight = r.d10 + r.d95 + r.d9 + r.d8;
        out += `${id.padEnd(18)}${String(r.lakes).padStart(6)}${f(r.d10)}${f(r.d95)}${f(r.d9)}${f(r.d8)}${f(eight)}${f(r.half)}${f(r.one)}${f(r.zero)}`
            + `${String(Math.round(100 * r.oct8 / Math.max(eight, 0.01))).padStart(6)}\n`; // share of the 8+ days in October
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
console.log(`Check: the code's settings reproduce ${label}'s results within ${worst.toFixed(2)} days/year ${worst < 0.15 ? '(ok)' : '(MISMATCH: fine if js/scoring.js changed since this run; for a run made with the current code it means rating_fit.mjs and js/scoring.js differ)'}\n`);

// Day-best raw (timing x conditions) of every open-water day, pooled; -1 for a hard stop
function pooledRaws(cfg) {
    const raws = [];
    let lakeYears = 0;
    for (const s of series) {
        lakeYears += s.years;
        for (const d of s.days) {
            if (d.ice || !d.cands.length) continue;
            let best = -1;
            for (const c of d.cands) if (!c.veto) best = Math.max(best, timingOf(c, s.sens, cfg, s.species) * env(c, cfg, s.species, d.phase));
            raws.push(best);
        }
    }
    return { raws: raws.filter(v => v >= 0).sort((a, b) => a - b), lakeYears };
}

// Knots so that, pooled over every lake and species, the bands get the target middles:
// from the top 2 / 6.5 / 16.5 / 36.5 days a year (10, 9.5, 9, 8), from the bottom 3 / 10.5
// (½★, 1★); timing 10 in ordinary weather keeps the user's 7.75
function calibrate(cfg) {
    const { raws, lakeYears } = pooledRaws(cfg);
    const top = d => raws[Math.max(0, raws.length - Math.round(d * lakeYears))];
    const bottom = d => raws[Math.min(raws.length - 1, Math.round(d * lakeYears))];
    const r10 = top(2), r95 = top(6.5), r9 = top(16.5);
    // freeAnchor: let the 8+ threshold fall below perfect timing (the 7.75 anchor then moves)
    const r8 = cfg.freeAnchor ? top(36.5) : Math.max(top(36.5), PERFECT_TIMING + 0.05);
    const anchor = cfg.freeAnchor ? [] : [[PERFECT_TIMING, PERFECT_SCORE]];
    let knots = [[bottom(0.5), 1], [bottom(3), 1.5], [bottom(10.5), 2.5], ...anchor, [r8, 8], [r9, 9], [r95, 9.5], [r10, 9.95], [r10 + 0.3, 10]];
    if (cfg.anchorScore > 8 && cfg.anchorScore < 9) { // a middle anchor: perfect timing in ordinary weather -> anchorScore
        const a8 = Math.min(top(36.5), PERFECT_TIMING - 0.1);
        const a9 = Math.max(r9, PERFECT_TIMING + 0.3), a95 = Math.max(r95, a9 + 0.3), a10 = Math.max(r10, a95 + 0.3);
        knots = [[bottom(0.5), 1], [bottom(3), 1.5], [bottom(10.5), 2.5], [a8, 8], [PERFECT_TIMING, cfg.anchorScore], [a9, 9], [a95, 9.5], [a10, 9.95], [a10 + 0.3, 10]];
    }
    for (let i = 1; i < knots.length; i++) if (knots[i][0] <= knots[i - 1][0]) knots[i][0] = knots[i - 1][0] + 0.01;
    return knots.map(([r, v]) => [+r.toFixed(3), v]);
}

// --- one setting set, or a search ---
if (second === '--calibrate') {
    const extra = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], 'utf8')) : {};
    for (const mode of ['redistribute', 'fill']) {
        const cfg = { ...CODE, ...extra, timingMode: extra.timingMode || mode };
        cfg.curve = { knots: calibrate(cfg) };
        const r = evaluate(cfg);
        console.log(`timingMode ${cfg.timingMode}: knots ${JSON.stringify(cfg.curve.knots)}`);
        console.log(table(r) + `${anchors(cfg)}
loss ${loss(r).toFixed(3)}
`);
        if (extra.timingMode) break;
    }
} else if (second !== '--grid') {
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
