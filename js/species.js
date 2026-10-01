// Species profiles from data/species.json (see data/README.md for the fields).
const Species = (() => {
    const DATA_URL = 'data/species.json';
    const SECTIONS = ['lunar', 'pressure', 'wind', 'light', 'waterTempF', 'oxygen'];

    // Used when species.json can't be loaded, and to fill any setting the file's
    // defaults leave out
    const BUILT_IN_DEFAULTS = {
        lunar: { sensitivity: 0.7, newMoonWeight: 1.0, fullMoonWeight: 0.75, majorWeight: 0.8, minorWeight: 1.0, fullMoonNightFeeding: 0.3 },
        pressure: { sensitivity: 0.6 },
        wind: { idealMinMph: 3, idealMaxMph: 15, maxMph: 25 },
        light: { lowLightPreference: 0.4 },
        waterTempF: { optimalMin: 60, optimalMax: 78, lethalMax: 90 },
        oxygen: { minMgL: 4.0 },
    };
    const GENERAL = { id: 'general', name: 'General (all species)', group: 'General', notes: 'Built-in settings.' };

    // [section, field, min, max]; null bounds are unchecked
    const RULES = [
        ['lunar', 'sensitivity', 0, 1], ['lunar', 'newMoonWeight', 0, 1], ['lunar', 'fullMoonWeight', 0, 1],
        ['lunar', 'majorWeight', 0, 1], ['lunar', 'minorWeight', 0, 1], ['lunar', 'fullMoonNightFeeding', 0, 1],
        ['pressure', 'sensitivity', 0, 1],
        ['wind', 'idealMinMph', 0, 60], ['wind', 'idealMaxMph', 0, 60], ['wind', 'maxMph', 0, 80],
        ['light', 'lowLightPreference', -1, 1],
        ['waterTempF', 'optimalMin', 32, 110], ['waterTempF', 'optimalMax', 32, 110],
        ['oxygen', 'minMgL', 0, 15],
    ];

    let defaults = BUILT_IN_DEFAULTS;
    let profiles = [resolve(GENERAL)];

    function resolve(entry) {
        const profile = { ...entry };
        for (const section of SECTIONS) profile[section] = { ...defaults[section], ...(entry[section] || {}) };
        return profile;
    }

    function mergeDefaults(fileDefaults = {}) {
        const merged = {};
        for (const section of SECTIONS) merged[section] = { ...BUILT_IN_DEFAULTS[section], ...(fileDefaults[section] || {}) };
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

    function get(id) {
        return profiles.find(p => p.id === id) || profiles[0];
    }

    return { load, list, get };
})();
