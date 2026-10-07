// Rating calibration s    imulation: scores every day of some years on a list of lakes with
    // the app's own code (the working tree) and archive weather, and counts how often each
    // rating band comes up. Every run is saved under its own label and never overwritten, so
    // any run can be compared with any earlier one. How to run it, what to save and what to
    // report: docs/plans/RATING_CALIBRATION_SIM.md.
    //
    //   node tools/rating_sim.mjs --label <name> [lakes.json] [--years 2022-2024]
    //        [--baseline <earlier label>] [--git <commit>] [--only <lake name part>] [--dump] [--jobs N]
    //
    //   --label     required; output goes to build/sim/runs/<label>/ (refused if it exists)
    //   --baseline  compare with an earlier run's saved results (no re-scoring)
    //   --git       also score with js/scoring.js + js/species.js from that commit (slower)
    //   --dump      also write dump.jsonl.gz: every period's solunar inputs and factors, for
    //               tools/rating_fit.mjs to try other rating settings in seconds
    //   --jobs      lakes scored at once, each in its own worker thread (default: CPU threads - 2);
    //               the output is the same as one at a time, in the lake list's order
    //
    // lakes.json (default tools/rating_sim_lakes.json): [{ "name", "lat", "lon",
    //   "species": [app ids] (optional), "maxDepthFt", "clarityFt", "tsi" (optional overrides) }]
    // The pin must be on the lake: depth, area, clarity and TSI come from the lake tiles, species
    // from the lake's fish surveys when it has any (else DEFAULT_SPECIES).
    //
    // Caches in build/sim/ (git-ignored): Astronomy Engine and tz-lookup (the page's CDN files)
    // and each lake's Open-Meteo archive weather (wx_*.json). Keep them: Open-Meteo has a daily
    // request limit, and with the cache a rerun makes no requests. Also each lake's sun and moon
    // days (solunar/*.json.gz, Solunar.computeDay, the slowest step), keyed by a hash of
    // js/solunar.js, js/timezone.js and Astronomy Engine, so an edit there makes a fresh cache;
    // these can be deleted any time (unlike wx_*.json).
    import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, createWriteStream } from 'node:fs';
    import { join, dirname, relative } from 'node:path';
    import { fileURLToPath } from 'node:url';
    import { execSync } from 'node:child_process';
    import { createGzip, gzipSync, gunzipSync } from 'node:zlib';
    import { createHash } from 'node:crypto';
    import { availableParallelism } from 'node:os';
    import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
    import vm from 'node:vm';
    
    const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
    const OUT = join(ROOT, 'build', 'sim');
    const RUNS = join(OUT, 'runs');
    const VENDOR = {
        'astronomy.browser.min.js': 'https://cdn.jsdelivr.net/npm/astronomy-engine@2.1.19/astronomy.browser.min.js',
        'tz.js': 'https://cdn.jsdelivr.net/npm/@photostructure/tz-lookup@11.7.0/tz.js',
    };
    const DEFAULT_SPECIES = ['muskellunge', 'walleye', 'largemouth-bass', 'smallmouth-bass', 'black-crappie', 'bluegill',
        'northern-pike', 'channel-catfish', 'yellow-perch'];
    const MODULES = ['timezone', 'solunar', 'weather', 'lake', 'species', 'turnover', 'watertemp', 'scoring', 'lakedb', 'fishdb'];
    const BANDS = [['d10', s => s >= 9.95], ['d95', s => s >= 9.5 && s < 9.95], ['d9', s => s >= 9 && s < 9.5], ['d8', s => s >= 8 && s < 9],
        ['zero', s => s === 0], ['half', s => s > 0 && s < 1.5], ['one', s => s >= 1.5 && s < 2.5]];
    // Targets agreed with the user (open-water days per year, one lake, one species)
    const TARGETS = { d10: '1-3', d95: '3-6', d9: '8-12', d8: '15-25', half: 'a few (more than 10s)', one: '~5-10' };
    const H = 3600e3;
    const ICE_WATER_F = 34; // estimated surface at or below this: ice season, counted apart from the bands
    
    // --- arguments (a worker gets them from the main thread) ---
    let label, baseline, gitCommit, only, dump, YEARS, lakesFile, jobs, RUN;
    if (isMainThread) {
        const args = process.argv.slice(2);
        const opt = name => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
        const flag = name => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
        label = opt('--label');
        baseline = opt('--baseline');
        gitCommit = opt('--git');
        only = opt('--only');
        dump = flag('--dump');
        jobs = Number(opt('--jobs')) || Math.max(1, availableParallelism() - 2);
        const [y0, y1] = (opt('--years') || '2022-2024').split('-').map(Number);
        YEARS = Array.from({ length: (y1 || y0) - y0 + 1 }, (_, i) => y0 + i);
        lakesFile = args[0] || join(ROOT, 'tools', 'rating_sim_lakes.json');
        if (!label || !/^[\w.-]+$/.test(label)) {
            console.error('Give the run a name: --label <name> (letters, digits, . _ -). See docs/plans/RATING_CALIBRATION_SIM.md.');
            process.exit(1);
        }
        RUN = join(RUNS, label);
        if (existsSync(RUN)) {
            console.error(`build/sim/runs/${label} already exists. Runs are never overwritten: pick a new label.`);
            process.exit(1);
        }
        if (baseline && !existsSync(join(RUNS, baseline, 'results.csv'))) {
            console.error(`No saved run "${baseline}" (build/sim/runs/${baseline}/results.csv).`);
            process.exit(1);
        }
        mkdirSync(RUN, { recursive: true });
    } else {
        ({ label, gitCommit, dump, YEARS } = workerData);
    }
    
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
    
    // The app's modules in one VM context, like the page's <script> tags. commit: take
    // scoring.js and species.js from that git commit instead of the working tree.
    async function makeApp(commit = null) {
        const ctx = vm.createContext({ console, Intl, Date, Math, JSON, setTimeout, clearTimeout, TextDecoder, fetch: repoFetch });
        ctx.window = ctx; ctx.self = ctx;
        vm.runInContext(await vendor('astronomy.browser.min.js'), ctx);
        vm.runInContext(await vendor('tz.js'), ctx);
        for (const name of MODULES) {
            const fromGit = commit && (name === 'scoring' || name === 'species');
            const code = fromGit ? execSync(`git show ${commit}:js/${name}.js`, { cwd: ROOT, encoding: 'utf8' })
                : readFileSync(join(ROOT, 'js', `${name}.js`), 'utf8');
            vm.runInContext(code, ctx, { filename: `${commit || 'tree'}/${name}.js` });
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
    function readCsv(path) {
        const lines = readFileSync(path, 'utf8').trim().split('\n');
        const head = lines[0].split(',');
        return lines.slice(1).map(line => {
            const cells = [];
            let cell = '', quoted = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') { if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; continue; }
                if (ch === ',' && !quoted) { cells.push(cell); cell = ''; continue; }
                cell += ch;
            }
            cells.push(cell);
            return Object.fromEntries(head.map((k, i) => [k, cells[i] === '' ? null : isNaN(cells[i]) ? cells[i] : Number(cells[i])]));
        });
    }
    const gitText = cmd => { try { return execSync(cmd, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; } };
    
    // Each lake's Solunar.computeDay results by date. Cached on disk under a hash of the code
    // that makes them; always passed through JSON (dates revived) so a cached and a fresh run
    // score exactly the same.
    const ISO_DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
    let solunarHash = null;
    async function solunarDays(app, spec, tz) {
        solunarHash ??= createHash('sha1').update(['solunar', 'timezone'].map(f => readFileSync(join(ROOT, 'js', `${f}.js`), 'utf8')).join('\n')
            + await vendor('astronomy.browser.min.js')).digest('hex').slice(0, 10);
        const dir = join(OUT, 'solunar');
        const path = join(dir, `${keyOf(spec.name)}_${spec.lat}_${spec.lon}_${YEARS[0]}-${YEARS[YEARS.length - 1]}_${solunarHash}.json.gz`);
        let json;
        if (existsSync(path)) json = gunzipSync(readFileSync(path)).toString('utf8');
        else {
            const days = {};
            for (const year of YEARS) {
                for (let t = Date.UTC(year, 0, 1); t <= Date.UTC(year, 11, 31); t += 24 * H) {
                    const dateStr = new Date(t).toISOString().slice(0, 10);
                    days[dateStr] = app.Solunar.computeDay(spec.lat, spec.lon, app.TimeZone.dayBounds(dateStr, tz));
                }
            }
            json = JSON.stringify(days);
            mkdirSync(dir, { recursive: true });
            writeFileSync(path, gzipSync(json));
        }
        return JSON.parse(json, (k, v) => (typeof v === 'string' && ISO_DATE.test(v) ? new Date(v) : v));
    }
    
    // Remembers a (Date => number) function's answers: every species asks for the same times
    function remember(fn) {
        const seen = new Map();
        return x => {
            const k = x.getTime();
            let v = seen.get(k);
            if (v === undefined) { v = fn(x); seen.set(k, v); }
            return v;
        };
    }
    
    async function makeVersions() {
        const versions = { [label]: await makeApp() };
        if (gitCommit) versions[`git-${gitCommit}`] = await makeApp(gitCommit);
        return versions;
    }
    
    // --- one lake: scores every day for every species and version ---
    async function runLake(versions, spec) {
        const A = versions[label]; // the unchanged shared modules come from here too
        const results = [], topDays = [], lakesUsed = [], problems = [], dumpLines = [];
        const out = () => ({ results, topDays, lakesUsed, problems, dumpLines });
        const t0 = Date.now();
        const lake = await findLake(A, spec.lat, spec.lon);
        if (!lake) { problems.push(`${spec.name}: no lake outline at or near ${spec.lat}, ${spec.lon}; move the pin onto open water`); return out(); }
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
        catch (e) { problems.push(`${spec.name}: ${e.message}`); return out(); }
        const solunar = await solunarDays(A, spec, tz);
        const sunAltitude = remember(x => A.Solunar.sunHeight(spec.lat, spec.lon, x));
        const moonLight = A.Solunar.moonLight ? remember(x => A.Solunar.moonLight(spec.lat, spec.lon, x)) : null;
    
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
    
        // Per day: solunar (once, shared by every version and species), weather slice, water estimate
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
                const est = idx >= 0 ? A.WaterTemp.estimate(airMeans.slice(Math.max(0, idx - 200), idx + 1), { maxDepthFt, endDate: day.noon, lat: spec.lat }) : null;
                days.push({ year, dateStr, day, solunar: solunar[dateStr],
                    weather: { source: 'archive', hours: hours.slice(first, last) }, est });
            }
        }
        lakesUsed.push({ lake: spec.name, state: lake.state || '', lagosId: lake.id, maxDepthFt: maxDepthFt && Math.round(maxDepthFt),
            clarityFt: clarityFt && +clarityFt.toFixed(1), tsi: tsi && +tsi.toFixed(1), species: species.join(' ') });
    
        for (const [version, app] of Object.entries(versions)) {
            const trophic = tsi != null ? app.Lake.trophicInfo(tsi) : null;
            for (const id of species) {
                const sp = app.Species.get(id);
                const counts = Object.fromEntries(BANDS.map(([k]) => [k, 0]));
                const scored = [], dumpDays = [];
                let sum = 0, openDays = 0, iceDays = 0, iceSum = 0;
                for (const d of days) {
                    const surfaceF = d.est ? d.est.surfaceF : null;
                    // Season from the date, as in the app without logged readings (a one-week
                    // trend would flip it to "cooling" in a spring cold snap)
                    const layers = app.Turnover.assess({ lat: spec.lat, date: d.day.noon, surfaceF, trend: null,
                        maxDepthFt, areaHa: lake.areaHa, lengthM: lake.lengthM, trophic, profile: null,
                        turnoverOverrideF: null, thermoclineOverrideFt: null });
                    const seasonPhase = app.Species.phaseFor(sp, surfaceF, layers.season, layers.phase === 'turnover', d.est && d.est.seasonPeakF,
                        { date: d.day.noon, lat: spec.lat });
                    const r = app.Scoring.scoreDay({ species: sp, solunar: d.solunar, day: d.day, tz, weather: d.weather,
                        waterTempF: surfaceF, oxygen: null, seasonPhase, turnover: app.Turnover.factor(layers, sp, trophic),
                        sunAltitude, moonLight, clarityFt,
                        coolRefuge: app.Turnover.coolRefuge ? app.Turnover.coolRefuge(layers, trophic) : false,
                        lakeAreaHa: lake.areaHa });
                    const ice = surfaceF != null && surfaceF <= ICE_WATER_F;
                    if (dump && version === label) {
                        // [date, water °F, phase, ice, candidates]: each candidate (period, dawn, dusk) is
                        // [twilight 0-1, period 0-1, moon phase 0-1, [[type, mult, activity]...]]; a type
                        // ending in "!" is a hard stop
                        const candidates = [...Object.values(r.periods), ...(r.twilights || [])];
                        dumpDays.push([d.dateStr, surfaceF == null ? null : +surfaceF.toFixed(1), seasonPhase ? seasonPhase.name : null, ice ? 1 : 0,
                            candidates.map(c => [+c.parts.twilight.toFixed(4), +c.parts.period.toFixed(4), +c.parts.phase.toFixed(4),
                                c.factors.map(f => [f.kind === 'veto' ? `${f.type}!` : f.type, +f.mult.toFixed(4), f.activity ?? null])])]);
                    }
                    if (ice) { iceDays++; iceSum += r.score; continue; }
                    sum += r.score; openDays++;
                    for (const [k, test] of BANDS) if (test(r.score)) counts[k]++;
                    if (version === label) scored.push({ d, r, surfaceF, phase: seasonPhase && seasonPhase.name });
                }
                if (dumpDays.length) {
                    dumpLines.push(JSON.stringify({ lake: spec.name, lagosId: lake.id, lat: spec.lat, maxDepthFt, clarityFt, tsi,
                        species: id, lunarSensitivity: sp.lunar.sensitivity, years: YEARS, days: dumpDays }));
                }
                const perYear = k => +(counts[k] / YEARS.length).toFixed(1);
                results.push({ lake: spec.name, lagosId: lake.id, state: lake.state || '', lat: spec.lat, lon: spec.lon,
                    maxDepthFt: maxDepthFt && Math.round(maxDepthFt), clarityFt: clarityFt && +clarityFt.toFixed(1), tsi: tsi && +tsi.toFixed(1),
                    species: id, version, years: YEARS.join('+'),
                    openDaysPerYear: Math.round(openDays / YEARS.length), meanScore: +(sum / Math.max(openDays, 1)).toFixed(2),
                    ...Object.fromEntries(BANDS.map(([k]) => [k, perYear(k)])),
                    eightPlus: +(perYear('d10') + perYear('d95') + perYear('d9') + perYear('d8')).toFixed(1),
                    iceDaysPerYear: Math.round(iceDays / YEARS.length), iceMean: iceDays ? +(iceSum / iceDays).toFixed(2) : null });
                for (const x of scored.sort((a, b) => b.r.score - a.r.score).slice(0, 3)) {
                    topDays.push({ lake: spec.name, species: id, date: x.d.dateStr, score: x.r.score.toFixed(2), period: x.r.best && x.r.best.name,
                        solunar: x.r.best && x.r.best.solunar.toFixed(2), conditions: x.r.best && x.r.best.env.toFixed(2),
                        waterF: x.surfaceF && Math.round(x.surfaceF), phase: x.phase,
                        factors: x.r.best ? x.r.best.factors.filter(f => Math.abs(f.mult - 1) >= 0.005).map(f => `${f.text} x${f.mult.toFixed(2)}`).join('; ') : '' });
                }
            }
        }
        return { ...out(), log: `${spec.name}: ${lake.name || 'unnamed'} (LAGOS ${lake.id}), ${species.length} species, ${((Date.now() - t0) / 1000).toFixed(0)} s` };
    }
    
    // --- worker thread: scores the lakes the main thread sends, one at a time ---
    async function worker() {
        const versions = await makeVersions();
        parentPort.on('message', async spec => {
            let res;
            try { res = await runLake(versions, spec); }
            catch (e) { res = { results: [], topDays: [], lakesUsed: [], dumpLines: [], problems: [`${spec.name}: ${e.stack || e.message}`] }; }
            parentPort.postMessage(res);
        });
    }
    
    // --- main thread: hands lakes to the workers, then writes the results in lake order ---
    async function main() {
    await vendor('astronomy.browser.min.js'); // fetched once here, not by every worker
    await vendor('tz.js');
    const lakes = JSON.parse(readFileSync(lakesFile, 'utf8')).filter(l => !only || l.name.toLowerCase().includes(only.toLowerCase()));
    const done = new Array(lakes.length);
    const dumpStream = dump ? createGzip() : null;
    const dumpFile = dump ? createWriteStream(join(RUN, 'dump.jsonl.gz')) : null;
    if (dumpStream) dumpStream.pipe(dumpFile);
    let nextLake = 0, nextDump = 0, finished = 0;
    const flushDump = () => { // dump lines in lake order, as each run of finished lakes completes
        for (; nextDump < lakes.length && done[nextDump]; nextDump++) {
            for (const line of done[nextDump].dumpLines) dumpStream.write(line + '\n');
            done[nextDump].dumpLines = null;
        }
    };
    const started = Date.now();
    console.log(`${lakes.length} lakes, ${Math.min(jobs, lakes.length)} at a time`);
    await Promise.all(Array.from({ length: Math.min(jobs, lakes.length) }, () => new Promise((resolve, reject) => {
        const w = new Worker(fileURLToPath(import.meta.url), { workerData: { label, gitCommit, dump, YEARS } });
        let current = -1;
        const send = () => {
            if (nextLake >= lakes.length) { w.terminate().then(resolve); return; }
            current = nextLake++;
            w.postMessage(lakes[current]);
        };
        w.on('message', res => {
            done[current] = res;
            finished++;
            if (res.log) console.log(`[${finished}/${lakes.length}] ${res.log}`);
            if (dumpStream) flushDump();
            send();
        });
        w.on('error', reject);
        send();
    })));
    if (dumpStream) { dumpStream.end(); await new Promise(r => dumpFile.on('finish', r)); }
    const results = done.flatMap(d => d.results), topDays = done.flatMap(d => d.topDays);
    const lakesUsed = done.flatMap(d => d.lakesUsed), problems = done.flatMap(d => d.problems);
    
    // --- output ---
    const writeCsv = (file, rows) => {
        if (!rows.length) return;
        const cols = Object.keys(rows[0]);
        writeFileSync(join(RUN, file), [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n') + '\n');
    };
    writeCsv('results.csv', results);
    writeCsv('top_days.csv', topDays);
    writeCsv('lakes_used.csv', lakesUsed);
    
    // Comparison rows: this run, any --git version, and the baseline's saved rows for the same lakes
    const ranLakes = new Set(results.map(r => r.lake));
    const compare = baseline ? readCsv(join(RUNS, baseline, 'results.csv')).filter(r => ranLakes.has(r.lake)).map(r => ({ ...r, version: baseline })) : [];
    const all = [...compare, ...results];
    const order = [...(baseline ? [baseline] : []), ...(gitCommit ? [`git-${gitCommit}`] : []), label];
    
    const avg = (rows, k) => {
        const v = rows.filter(r => r[k] != null);
        return v.length ? (v.reduce((s, r) => s + r[k], 0) / v.length).toFixed(1) : '';
    };
    const cols = ['openDaysPerYear', 'meanScore', 'd10', 'd95', 'd9', 'd8', 'eightPlus', 'half', 'one', 'zero', 'iceDaysPerYear', 'iceMean'];
    const head = '| Species | Lakes | Version | Open days | Mean | 10 | 9.5–9.9 | 9–9.5 | 8–9 | 8+ | ½★ | 1★ | 0★ | Ice days | Ice mean |\n' +
        '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
    const commit = gitText('git rev-parse --short HEAD');
    const dirty = gitText('git status --porcelain -- js data') !== '';
    let md = `# Rating simulation: ${label}\n\n` +
        `- Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, code at commit ${commit}${dirty ? ' plus uncommitted changes in js/ or data/' : ''}\n` +
        `- Lakes: ${relative(ROOT, lakesFile)} (${ranLakes.size} ran${problems.length ? `, ${problems.length} problems` : ''}); years ${YEARS.join(', ')}\n` +
        `- Compared with: ${[baseline && `saved run ${baseline}`, gitCommit && `git ${gitCommit}`].filter(Boolean).join(', ') || 'nothing'}\n\n` +
        `Average open-water days per year per lake; ice days (estimated surface at or below ${ICE_WATER_F}°F) are counted apart. ` +
        `Targets: 10 ${TARGETS.d10}, 9.5–9.9 ${TARGETS.d95}, 9–9.5 ${TARGETS.d9}, 8–9 ${TARGETS.d8}, ½★ ${TARGETS.half}, 1★ ${TARGETS.one}.\n\n` +
        `## By species (all lakes)\n\n${head}\n`;
    for (const id of [...new Set(results.map(r => r.species))]) {
        for (const v of order) {
            const rows = all.filter(r => r.species === id && r.version === v);
            if (rows.length) md += `| ${id} | ${rows.length} | ${v} | ${cols.map(c => avg(rows, c)).join(' | ')} |\n`;
        }
    }
    md += `\n## By lake and species\n\n${head.replace('| Lakes ', '| Lake ')}\n`;
    for (const r of results.filter(x => x.version === label)) {
        for (const v of order) {
            const row = all.find(x => x.lake === r.lake && x.species === r.species && x.version === v);
            if (row) md += `| ${r.species} | ${r.lake} | ${v} | ${cols.map(c => row[c] ?? '').join(' | ')} |\n`;
        }
    }
    if (problems.length) md += `\n## Problems\n\n${problems.map(p => `- ${p}`).join('\n')}\n`;
    writeFileSync(join(RUN, 'summary.md'), md);
    
    // Constants at the top of scoring.js and watertemp.js, so each run records its settings
    const constants = file => (readFileSync(join(ROOT, 'js', file), 'utf8').match(/^ {4}const [A-Z_]+ = [^;]+;/gm) || []).map(s => s.trim());
    const runInfo = { label, finished: new Date().toISOString(), minutes: +((Date.now() - started) / 60000).toFixed(1), commit, uncommittedChanges: dirty,
        lakesFile: relative(ROOT, lakesFile), lakesRan: ranLakes.size, years: YEARS, jobs, baseline, git: gitCommit, dump,
        problems, constants: { scoring: constants('scoring.js'), watertemp: constants('watertemp.js') } };
    writeFileSync(join(RUN, 'run.json'), JSON.stringify(runInfo, null, 2) + '\n');
    
    // One line per run in build/sim/RUNS.md
    const runsLog = join(OUT, 'RUNS.md');
    if (!existsSync(runsLog)) writeFileSync(runsLog, '# Simulation runs\n\n| Label | Finished (UTC) | Commit | Lakes | Years | Baseline | Muskie 8+/9+/10 | Walleye 8+/9+/10 | Largemouth 8+/9+/10 |\n|---|---|---|---|---|---|---|---|---|\n');
    const headline = id => {
        const rows = results.filter(r => r.species === id && r.version === label);
        if (!rows.length) return '';
        const nine = rows.reduce((s, r) => s + r.d10 + r.d95 + r.d9, 0) / rows.length;
        return `${avg(rows, 'eightPlus')}/${nine.toFixed(1)}/${avg(rows, 'd10')}`;
    };
    appendFileSync(runsLog, `| ${label} | ${runInfo.finished.slice(0, 16).replace('T', ' ')} | ${commit}${dirty ? '+' : ''} | ${ranLakes.size} | ${YEARS[0]}-${YEARS[YEARS.length - 1]} | ${baseline || ''} | ${headline('muskellunge')} | ${headline('walleye')} | ${headline('largemouth-bass')} |\n`);
    
    console.log(`\nSaved build/sim/runs/${label}/ (summary.md, results.csv, top_days.csv, lakes_used.csv, run.json${dump ? ', dump.jsonl.gz' : ''}); logged in build/sim/RUNS.md` +
        `${problems.length ? `\nProblems:\n  ${problems.join('\n  ')}` : ''}`);
}

if (isMainThread) await main();
else await worker();
