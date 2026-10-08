// Lake stratification and turnover. Pure functions: no DOM access.
//
// 1. Does the lake stratify? Lathrop-Lillie ratio from max depth and area (used by
//    Wisconsin DNR), max-depth rules of thumb, or a prior from the trophic state.
// 2. Which half of the year: water warming (spring/summer) or cooling (fall), from the
//    date and latitude, or from the spot's own temperature log when it shows a trend.
// 3. Fall turnover temperature: ~53°F at 43°N, +0.5°F per degree south (-0.5 north),
//    -1°F for very deep lakes, +1°F for shallower stratified lakes (calibrated to
//    Geneva/Delavan, WI turning in the low-mid 50s, and the research ranges). A depth
//    reading (surface vs bottom) or the user's own value overrides it.
// 4. Phase label and a rating multiplier scaled by trophic state, blended by how
//    likely the lake is to stratify at all.
const Turnover = (() => {
    const FT_PER_M = 3.28084;
    const LL_STRATIFIED = 3.8;            // Lathrop-Lillie ratio: above = stratifies
    const LL_INTERMITTENT = 3.0;
    const TURNOVER_BASE_F = 53;           // at 43°N
    const TURNOVER_BASE_LAT = 43;
    const WINDOW_F = 3;                   // "turnover likely" = turnover temp ± this
    const PRE_TURNOVER_F = 12;            // cooling and within this above: pre-turnover feed
    // Striper "breakout" after turnover: full until the surface is this far below the
    // turnover temperature, gone by the second (a few weeks of fall cooling), so it doesn't
    // last all winter in southern lakes that never get cold
    const BREAKOUT_FULL_F = 6, BREAKOUT_END_F = 12;
    const MIXED_PROFILE_F = 3;            // surface and bottom within this = mixed
    const SPRING_TURNOVER_MAX_F = 46;
    const ICE_LAT = 40;                   // lakes this far north usually freeze

    // Rating multiplier while turnover is likely, along the TSI scale
    const TURNOVER_BY_TSI = [[35, 0.85], [45, 0.75], [55, 0.65], [70, 0.55]];
    const DYSTROPHIC_TURNOVER = 0.75;
    // Chance a lake stratifies when its depth is unknown, along the TSI scale (heuristic)
    const STRATIFY_PRIOR_BY_TSI = [[35, 0.75], [45, 0.6], [55, 0.45], [70, 0.25]];
    const PROBABILITY = { stratified: 0.95, intermittent: 0.6, mixed: 0.05 };

    // The thermocline forms shallow in late spring and sinks through summer and fall until
    // turnover. Multiplier on the late-summer estimate by day of year (northern hemisphere;
    // ~0.6× in June to ~1.2× in September, from the turnover research)
    const THERMOCLINE_BY_DAY = [[121, 0.5], [166, 0.65], [196, 0.85], [227, 1.0], [258, 1.15], [288, 1.3]];

    // How each species reacts to turnover (species.json "turnover.effect")
    const EFFECTS = { full: 1, twoThirds: 2 / 3, half: 0.5, none: 0 };

    function stratification({ maxDepthFt, areaHa, trophic }) {
        if (maxDepthFt != null && areaHa != null && areaHa >= 4) {
            const zm = maxDepthFt / FT_PER_M;
            const ll = (zm - 0.1) / Math.log10(areaHa);
            const cls = zm < 3 ? 'mixed' : ll > LL_STRATIFIED ? 'stratified' : ll > LL_INTERMITTENT ? 'intermittent' : 'mixed';
            return { cls, probability: PROBABILITY[cls], basis: `max depth ${Math.round(maxDepthFt)} ft and ${Math.round(areaHa * 2.47105).toLocaleString()} acres` };
        }
        if (maxDepthFt != null) {
            const cls = maxDepthFt >= 30 ? 'stratified' : maxDepthFt >= 16 ? 'intermittent' : 'mixed';
            return { cls, probability: PROBABILITY[cls], basis: `max depth ${Math.round(maxDepthFt)} ft` };
        }
        const p = trophic ? (trophic.dystrophic ? 0.55 : Lake.interpolate(STRATIFY_PRIOR_BY_TSI, trophic.tsi, 1)) : 0.5;
        return { cls: 'unknown', probability: p, basis: trophic ? 'from its trophic state' : 'no trophic data either' };
    }

    function dayOfYear(date) {
        return Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + 1;
    }

    // Day of year, shifted 6 months in the southern hemisphere so seasons line up
    function seasonalDay(date, lat) {
        const doy = dayOfYear(date);
        return lat < 0 ? ((doy + 182) % 365) || 365 : doy;
    }

    // 'cooling' from about Aug 1 (Aug 15 in the south) through January (through December
    // below DEEP_SOUTH_LAT, where the spring warm-up and bass pre-spawn start in January)
    const DEEP_SOUTH_LAT = 32;
    const FLORIDA_LAT = 29, FLORIDA_WARMING_DOY = 335; // Dec 1
    function seasonFromDate(date, lat) {
        const doy = seasonalDay(date, lat);
        const coolingStart = Math.abs(lat) < 36 ? 227 : 213;
        const coolingThroughJanuary = Math.abs(lat) >= DEEP_SOUTH_LAT;
        // Florida (below FLORIDA_LAT): warming from December, when the bass spawn starts
        if (Math.abs(lat) < FLORIDA_LAT && doy >= FLORIDA_WARMING_DOY) return 'warming';
        return doy >= coolingStart || (coolingThroughJanuary && doy <= 31) ? 'cooling' : 'warming';
    }

    // Deep lakes hold their summer layers longer and turn over later and colder (Trout and
    // Sparkling lakes, 46°N, 65-115 ft: early November at 44-48°F); shallow lakes mix in
    // September (57-68°F). max depth ft -> °F added to the latitude base (research-muskie-fall.md).
    // The deep-lake drop is full from DEEP_FULL_LAT north; at 43°N (Mendota, Geneva fit the
    // base already) only DEEP_SOUTH_SHARE of it applies.
    const TURNOVER_BY_DEPTH = [[20, 6], [40, 1], [65, -1], [100, -4]];
    const DEEP_FULL_LAT = 46, DEEP_SOUTH_SHARE = 0.25;
    function turnoverTempF(lat, maxDepthFt, stratifies) {
        let t = TURNOVER_BASE_F + 0.5 * (TURNOVER_BASE_LAT - Math.abs(lat));
        if (maxDepthFt != null && (stratifies || maxDepthFt >= 40)) {
            let adj = Lake.interpolate(TURNOVER_BY_DEPTH, maxDepthFt, 1);
            if (adj < 0) {
                const north = Math.min(Math.max((Math.abs(lat) - TURNOVER_BASE_LAT) / (DEEP_FULL_LAT - TURNOVER_BASE_LAT), 0), 1);
                adj *= DEEP_SOUTH_SHARE + (1 - DEEP_SOUTH_SHARE) * north;
            }
            t += adj;
        }
        return Math.min(64, Math.max(43, t));
    }

    // Thermocline from a depth reading: the steepest drop of at least 2°F per 3 ft
    function profileSummary(profile) {
        const pts = (profile || []).filter(p => Number.isFinite(p.depthFt) && Number.isFinite(p.tempF))
            .sort((a, b) => a.depthFt - b.depthFt);
        if (pts.length < 2) return null;
        let best = null;
        for (let i = 1; i < pts.length; i++) {
            const dz = pts[i].depthFt - pts[i - 1].depthFt;
            if (dz <= 0) continue;
            const rate = (pts[i - 1].tempF - pts[i].tempF) / dz;
            if (rate >= 2 / 3 && (!best || rate > best.rate)) best = { rate, depthFt: (pts[i].depthFt + pts[i - 1].depthFt) / 2 };
        }
        const top = pts[0], bottom = pts[pts.length - 1];
        return {
            surfaceF: top.tempF, bottomF: bottom.tempF, bottomDepthFt: bottom.depthFt,
            mixed: Math.abs(top.tempF - bottom.tempF) <= MIXED_PROFILE_F,
            thermoclineFt: best ? best.depthFt : null,
        };
    }

    function thermoclineMonthFactor(date, lat) {
        return Lake.interpolate(THERMOCLINE_BY_DAY, seasonalDay(date, lat), 1);
    }

    // Thermocline depth (ft): Hanna (1990) late-summer depth h = 0.569·L^0.336 with L ≈ √area
    // in metres (the full length overstates wind fetch on long, narrow lakes), scaled for the
    // time of year, capped at half the max depth (more in fall as it sinks); brown water
    // makes it shallower.
    function estimateThermoclineFt({ lengthM, areaHa, maxDepthFt, trophic, date, lat }) {
        const L = areaHa ? Math.sqrt(areaHa * 10000) : lengthM;
        if (!L) return null;
        const month = date ? thermoclineMonthFactor(date, lat) : 1;
        let h = 0.569 * Math.pow(L, 0.336) * FT_PER_M * month;
        if (maxDepthFt != null) h = Math.min(h, maxDepthFt * 0.5 * Math.max(1, month));
        if (trophic && trophic.dystrophic) h *= 0.7;
        return Math.round(h);
    }

    /**
     * input: { lat, date, surfaceF, trend ('warming'|'cooling'|null), maxDepthFt, areaHa,
     *          lengthM, trophic {tsi, dystrophic} | null, profile (summary) | null,
     *          turnoverOverrideF, thermoclineOverrideFt }
     */
    function assess(input) {
        const strat = stratification(input);
        const stratifies = strat.cls === 'stratified' || strat.cls === 'intermittent' || strat.cls === 'unknown';
        const season = input.trend || seasonFromDate(input.date, input.lat);
        const turnF = input.turnoverOverrideF || turnoverTempF(input.lat, input.maxDepthFt, strat.cls !== 'mixed');
        const thermoclineFt = input.thermoclineOverrideFt
            || (input.profile && input.profile.thermoclineFt)
            || (strat.cls === 'mixed' ? null : estimateThermoclineFt(input));
        const thermoclineSource = input.thermoclineOverrideFt ? 'entered'
            : input.profile && input.profile.thermoclineFt ? 'depth reading' : thermoclineFt ? 'estimate' : null;
        const iceLake = Math.abs(input.lat) >= ICE_LAT;
        const surface = input.surfaceF;

        const base = {
            lat: input.lat, maxDepthFt: input.maxDepthFt, stratification: strat, season, turnoverTempF: turnF, window: [turnF - WINDOW_F, turnF + WINDOW_F],
            thermoclineFt, thermoclineSource, measured: !!input.profile,
        };

        if (strat.cls === 'mixed') {
            return { ...base, phase: 'mixed', label: 'Mixes all summer (shallow or wind-swept)', multiplier: 1, probability: strat.probability };
        }
        if (surface == null && !input.profile) {
            return { ...base, phase: 'unknown', label: 'Enter the surface water temperature to check turnover', multiplier: 1, probability: strat.probability };
        }

        // A depth reading answers "is it mixed?" directly
        let phase;
        const p = input.profile;
        const s = surface != null ? surface : p.surfaceF;
        if (p && season === 'cooling') {
            phase = p.mixed ? (s >= turnF - 2 * WINDOW_F ? 'turnover' : 'post') : (s > turnF + PRE_TURNOVER_F ? 'stratified' : 'pre');
        } else if (p && season === 'warming') {
            phase = p.mixed ? (iceLake && s <= SPRING_TURNOVER_MAX_F ? 'spring' : 'mixed-spring') : 'stratified';
        } else if (season === 'cooling') {
            phase = s > turnF + PRE_TURNOVER_F ? 'stratified'
                : s > turnF + WINDOW_F ? 'pre'
                : s >= turnF - WINDOW_F ? 'turnover' : 'post';
        } else {
            phase = iceLake && s <= SPRING_TURNOVER_MAX_F ? 'spring' : 'stratified';
        }

        const probability = p ? 1 : strat.probability;
        const labels = {
            stratified: 'Stratified (thermocline in place)',
            pre: 'Cooling toward turnover',
            turnover: p ? 'Turning over (surface and bottom nearly the same)' : 'Turnover likely',
            post: 'Turned over (mixed, settling into the fall pattern)',
            spring: 'Spring turnover',
            'mixed-spring': 'Mixed (spring)',
        };
        // No estimated thermocline while the lake is mixed (spring, turnover and after)
        const noLayers = ['spring', 'mixed-spring', 'turnover', 'post'].includes(phase);
        if (noLayers && base.thermoclineSource === 'estimate') {
            base.thermoclineFt = null;
            base.thermoclineSource = null;
        }
        return { ...base, phase, label: labels[phase], probability, surfaceF: s };
    }

    // A stratified lake that isn't too fertile keeps cool water with oxygen below the
    // thermocline, so fish can escape a too-warm surface (fertile lakes lose that oxygen)
    const REFUGE_MAX_TSI = 55;
    // Very deep lakes (REFUGE_DEEP_FT) keep oxygen at depth even when the surface is fertile
    // (big reservoirs such as Lake Mead)
    const REFUGE_DEEP_FT = 150;
    function coolRefuge(assessment, trophic) {
        if (!assessment || !['stratified', 'pre'].includes(assessment.phase)) return false;
        if (assessment.maxDepthFt != null && assessment.maxDepthFt >= REFUGE_DEEP_FT) return true;
        return !trophic || trophic.dystrophic || trophic.tsi < REFUGE_MAX_TSI;
    }

    // Rating multiplier for the phase, adjusted for the species and trophic state
    function factor(assessment, species, trophic) {
        const { phase, probability, surfaceF, turnoverTempF: turnF } = assessment;
        const effect = (species.turnover && species.turnover.effect) || 'full';
        const tsi = trophic ? trophic.tsi : 45;
        const turnoverPenalty = trophic && trophic.dystrophic ? DYSTROPHIC_TURNOVER : Lake.interpolate(TURNOVER_BY_TSI, tsi, 1);

        let mult = 1, text = null;
        if (phase === 'turnover') {
            if (effect === 'positive') {
                mult = 1.08; text = 'Fall turnover: fish move shallow to spawn';
            } else if (effect === 'scatterThenBreakout') {
                mult = 0.85; text = 'Turnover: fish scattered for a while, then a strong "breakout" bite';
            } else {
                mult = 1 - (1 - turnoverPenalty) * (EFFECTS[effect] ?? 1);
                text = 'Turnover likely: fish scattered, bite off for 1–2 weeks';
            }
        } else if (phase === 'pre') {
            mult = Math.abs(assessment.lat) >= 40 ? 1.08 : 1;
            text = mult > 1 ? 'Cooling toward turnover: fall feeding' : 'Cooling toward turnover';
        } else if (phase === 'post') {
            if (effect === 'scatterThenBreakout') {
                const below = surfaceF != null && turnF != null ? turnF - surfaceF : 0;
                const share = Math.min(1, Math.max(0, (BREAKOUT_END_F - below) / (BREAKOUT_END_F - BREAKOUT_FULL_F)));
                mult = 1 + 0.15 * share;
                text = share > 0 ? 'After turnover: breakout bite' : null;
            } else if (effect === 'positive') {
                // Trout already got their fall boost spawning at turnover; post-spawn feeding is
                // in the species' post-spawn phase
                mult = 1; text = null;
            } else if (surfaceF != null && surfaceF >= turnF - 2 * WINDOW_F) { mult = 0.95; text = 'Just turned over: fish still settling'; }
            else {
                mult = surfaceF != null && surfaceF < 43 ? 1.03 : 1.10;
                text = 'After turnover: fish settled into the fall pattern';
            }
        } else if (phase === 'spring') {
            mult = tsi >= 50 ? 0.90 : 0.95;
            text = 'Spring turnover: brief mixing after ice-out';
        }
        if (!text) return null;
        // Blend toward no effect when it's uncertain the lake stratifies at all
        const blended = 1 + (mult - 1) * probability;
        const suffix = probability < 0.9 ? ' (if the lake stratifies)' : '';
        return { mult: blended, text: text + suffix, kind: blended > 1.005 ? 'up' : blended < 0.995 ? 'down' : 'info' };
    }

    return { assess, factor, coolRefuge, profileSummary, seasonFromDate, estimateThermoclineFt, thermoclineMonthFactor };
})();
