// Species profiles from data/species.json (see data/README.md for the fields).
const Species = (() => {
    const DATA_URL = 'data/species.json';
    const SECTIONS = ['lunar', 'pressure', 'wind', 'light', 'waterTempF', 'oxygen', 'turnover'];
    const DIRECTIONS = ['warming', 'cooling', 'any'];
    const TURNOVER_EFFECTS = ['full', 'twoThirds', 'half', 'none', 'positive', 'scatterThenBreakout'];
    const PASSED_MARGIN_F = 1;  // water this far above a spring phase's band this season: that phase is over
    // South of SPAWN_GATE_LAT a winter warm spell can put the water in the spawn band weeks early;
    // no spawn phase before SPAWN_NOT_BEFORE (or the species' spawnNotBefore, 'MM-DD'). Below
    // FLORIDA_LAT there's no gate (Florida bass hatch from December).
    const SPAWN_GATE_LAT = 37, FLORIDA_LAT = 29, SPAWN_NOT_BEFORE = '02-15';

    // Used when species.json can't be loaded, and to fill any setting the file's
    // defaults leave out
    const BUILT_IN_DEFAULTS = {
        lunar: { sensitivity: 0.7, newMoonWeight: 1.0, fullMoonWeight: 0.75, majorWeight: 0.9, minorWeight: 1.0, fullMoonNightFeeding: 0.3, riseSetOffsetMin: 0 },
        pressure: { sensitivity: 0.6 },
        wind: { idealMinMph: 3, idealMaxMph: 15, maxMph: 25, calmPenalty: false },
        light: { lowLightPreference: 0.4, night: 1.0 },
        waterTempF: { optimalMin: 60, optimalMax: 78, lethalMax: 90 },
        oxygen: { minMgL: 4.0 },
        turnover: { effect: 'full' },
        phases: [],
        conditions: {},
    };
    const GENERAL = { id: 'general', name: 'General (all species)', group: 'General', notes: 'Built-in settings.' };

    // [section, field, min, max]; null bounds are unchecked
    const RULES = [
        ['lunar', 'sensitivity', 0, 1], ['lunar', 'newMoonWeight', 0, 1], ['lunar', 'fullMoonWeight', 0, 1],
        ['lunar', 'majorWeight', 0, 1], ['lunar', 'minorWeight', 0, 1], ['lunar', 'fullMoonNightFeeding', -1, 1],
        ['lunar', 'riseSetOffsetMin', 0, 120],
        ['pressure', 'sensitivity', 0, 1],
        ['wind', 'idealMinMph', 0, 60], ['wind', 'idealMaxMph', 0, 60], ['wind', 'maxMph', 0, 80],
        ['light', 'lowLightPreference', -1, 1], ['light', 'night', 0.4, 1.5],
        ['waterTempF', 'optimalMin', 32, 110], ['waterTempF', 'optimalMax', 32, 110],
        ['oxygen', 'minMgL', 0, 15],
    ];

    let defaults = BUILT_IN_DEFAULTS;
    let profiles = [resolve(GENERAL)];

    function resolve(entry) {
        const profile = { ...entry };
        for (const section of SECTIONS) profile[section] = { ...defaults[section], ...(entry[section] || {}) };
        profile.phases = entry.phases || defaults.phases || [];
        profile.conditions = { ...(defaults.conditions || {}), ...(entry.conditions || {}) };
        return profile;
    }

    function mergeDefaults(fileDefaults = {}) {
        const merged = {};
        for (const section of SECTIONS) merged[section] = { ...BUILT_IN_DEFAULTS[section], ...(fileDefaults[section] || {}) };
        merged.phases = fileDefaults.phases || [];
        merged.conditions = fileDefaults.conditions || {};
        return merged;
    }

    // Returns human-readable problems; profiles with problems are still loaded
    function validate(list) {
        const problems = [];
        const ids = new Set();
        list.forEach((p, i) => {
            const label = p.name || p.id || `entry ${i + 1}`;
            if (!p.id) problems.push(`${label}: missing "id"`);
            else if (ids.has(p.id)) problems.push(`${label}: duplicate id "${p.id}"`);
            ids.add(p.id);
            if (!p.name) problems.push(`${label}: missing "name"`);

            for (const [section, field, min, max] of RULES) {
                const value = p[section][field];
                if (typeof value !== 'number' || !Number.isFinite(value)) {
                    problems.push(`${label}: ${section}.${field} must be a number`);
                } else if ((min != null && value < min) || (max != null && value > max)) {
                    problems.push(`${label}: ${section}.${field} = ${value} is outside ${min} to ${max}`);
                }
            }
            if (!TURNOVER_EFFECTS.includes(p.turnover.effect)) {
                problems.push(`${label}: turnover.effect must be one of ${TURNOVER_EFFECTS.join(', ')}`);
            }
            if (p.ratingStretch != null && (typeof p.ratingStretch !== 'number' || p.ratingStretch < 0.8 || p.ratingStretch > 1.3)) {
                problems.push(`${label}: ratingStretch must be a number from 0.8 to 1.3`);
            }
            (p.phases || []).forEach((ph, j) => {
                const at = `${label}: phase ${j + 1}${ph.name ? ` (${ph.name})` : ''}`;
                if (!ph.name) problems.push(`${at}: missing "name"`);
                if (typeof ph.activity !== 'number' || ph.activity < 0 || ph.activity > 2) problems.push(`${at}: activity must be a number from 0 to 2`);
                if (ph.night != null && (typeof ph.night !== 'number' || ph.night < 0.4 || ph.night > 1.5)) problems.push(`${at}: night must be a number from 0.4 to 1.5`);
                if (ph.turnover) return; // chosen by the turnover model, not by temperature
                if (typeof ph.tempMinF !== 'number' || typeof ph.tempMaxF !== 'number' || ph.tempMinF > ph.tempMaxF) {
                    problems.push(`${at}: tempMinF and tempMaxF must be numbers with min <= max`);
                }
                if (!DIRECTIONS.includes(ph.direction)) problems.push(`${at}: direction must be warming, cooling or any`);
            });
            const { wind, waterTempF } = p;
            if (wind.idealMinMph > wind.idealMaxMph) problems.push(`${label}: wind.idealMinMph is above idealMaxMph`);
            if (wind.idealMaxMph > wind.maxMph) problems.push(`${label}: wind.idealMaxMph is above maxMph`);
            if (waterTempF.optimalMin > waterTempF.optimalMax) problems.push(`${label}: waterTempF.optimalMin is above optimalMax`);
            if (waterTempF.lethalMax != null && waterTempF.lethalMax <= waterTempF.optimalMax) {
                problems.push(`${label}: waterTempF.lethalMax must be above optimalMax`);
            }
        });
        return problems;
    }

    // Loads species.json. Resolves to { problems } and throws if the file can't be read
    // (the built-in General profile stays available either way).
    async function load() {
        const res = await fetch(DATA_URL, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`${DATA_URL}: HTTP ${res.status}`);
        let data;
        try {
            data = await res.json();
        } catch (e) {
            throw new Error(`${DATA_URL} is not valid JSON (${e.message})`);
        }
        if (!Array.isArray(data.species) || !data.species.length) throw new Error(`${DATA_URL} has no "species" list`);

        defaults = mergeDefaults(data.defaults);
        const loaded = data.species.map(resolve);
        const problems = validate(loaded);
        profiles = loaded;
        return { problems };
    }

    function list() {
        return profiles;
    }

    /**
     * The species' seasonal phase for a surface temperature. season is 'warming' or
     * 'cooling'; turningOver selects the phase marked "turnover". Phases tied to the
     * season win over "any" ones where bands overlap; outside every band, the nearest.
     * seasonPeakF (optional, the warmest the water has been this spring/summer): spring
     * phases only move forward, so a warming phase whose band the water has already
     * passed is over (a cool July day at 70°F is not the spawn again).
     * where (optional, { date, lat }): the southern spawn date gate (SPAWN_GATE_LAT).
     */
    function phaseFor(profile, tempF, season, turningOver = false, seasonPeakF = null, where = null) {
        const phases = profile.phases || [];
        if (!phases.length || tempF == null) return null;
        if (turningOver) {
            const turnover = phases.find(p => p.turnover);
            if (turnover) return turnover;
        }
        let candidates = phases.filter(p => !p.turnover && (p.direction === 'any' || p.direction === season));
        if (season === 'warming' && where && where.date && where.lat != null) {
            const lat = Math.abs(where.lat);
            const md = where.date.toISOString().slice(5, 10); // month-day (UTC noon is the same day)
            if (lat < SPAWN_GATE_LAT && lat >= FLORIDA_LAT && md < (profile.spawnNotBefore || SPAWN_NOT_BEFORE)) {
                const early = candidates.filter(p => !/^spawn/i.test(p.name));
                if (early.length) candidates = early;
            }
        }
        if (season === 'warming' && seasonPeakF != null) {
            const peak = Math.max(seasonPeakF, tempF);
            const current = candidates.filter(p => p.direction !== 'warming' || peak <= p.tempMaxF + PASSED_MARGIN_F);
            if (current.length) candidates = current;
        }
        // tempMaxFSouth: the band's top south of SPAWN_GATE_LAT (southern walleye spawn warmer)
        const south = where && where.lat != null && Math.abs(where.lat) < SPAWN_GATE_LAT;
        const top = p => (south && p.tempMaxFSouth != null ? p.tempMaxFSouth : p.tempMaxF);
        const inside = candidates.filter(p => tempF >= p.tempMinF && tempF <= top(p));
        if (inside.length) return inside.find(p => p.direction === season) || inside[0];
        let best = null, bestGap = Infinity;
        for (const p of candidates) {
            const gap = tempF < p.tempMinF ? p.tempMinF - tempF : tempF - top(p);
            if (gap < bestGap) { best = p; bestGap = gap; }
        }
        return best;
    }

    function get(id) {
        return profiles.find(p => p.id === id) || profiles[0];
    }

    return { load, list, get, phaseFor };
})();
