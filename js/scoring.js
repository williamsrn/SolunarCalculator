// Day rating: scores each solunar period, dawn and dusk (and each clock hour, for the
// chart) for a species, from the moon, sun, weather and water. Pure functions: no DOM access.
// Plain-language explanation with a worked example: docs/HOW_THE_RATING_WORKS.md.
//
//   score = top-compressed (solunar timing score x conditions), 1-10; 0 for a hard stop
//   day rating = the best of the periods, dawn and dusk;  stars = score / 2 (half stars)
//
// How an instant is scored (scoreAt; periods, dawn/dusk and chart hours all use it):
//   1. Solunar timing score, 1-10, from three parts (each 0-1), weighted by TIMING_SHARES:
//      - sunrise/sunset: closeness to either (dusk counts a little more than dawn); the
//        strongest timing effect in catch data, the same for every species
//      - solunar period: inside a major (moon overhead/underfoot) or minor (moonrise/set)
//        window, times the species' major/minor weight (minors slightly ahead)
//      - moon phase: closeness to new/full moon, by the species' new/full weights; only
//        this part is scaled by lunar.sensitivity, and the share a species doesn't use
//        goes to the other two parts, so every species can reach the full range
//   2. Conditions (conditionsAt), each a multiplier: pressure trend, wind, light (cloud x
//      sun height, daytime), night bite and moonlight (full darkness only), heavy rain,
//      seasonal phase activity, release warning, spawning moon, turnover, oxygen.
//      Penalties multiply in full; boosts are tempered by rank (BOOST_WEIGHTS); capped.
//   3. Rating curve (finalScore, CURVE_KNOTS): fitted so the bands come up about as often as
//      agreed (9s take good weather on a good day, a 10 nearly everything; ½ star rare).
//   4. Hard stops (kind 'veto'): lethal water with no cool deep water, or oxygen far below
//      the species' minimum, make the score 0 (no stars).
// Species settings come from data/species.json; the tuning constants below decide
// how those settings turn into points. Calibration: docs/plans/RATING_CALIBRATION_SIM.md.
const Scoring = (() => {
    // --- Solunar timing score ---
    // Shares of the three timing parts (sum 1) for a species with lunar.sensitivity 1
    const TIMING_SHARES = { twilight: 0.40, period: 0.25, phase: 0.35 };
    const PHASE_DAYS = 5;           // new/full moon influence fades to nothing this many days away
    const ALIGN_FULL_MIN = 30;      // within this many minutes of sunrise/sunset: full twilight credit
    const ALIGN_ZERO_MIN = 120;     // ...fading to none at this many minutes
    const DAWN_WEIGHT = 0.9;        // dawn's credit relative to dusk (dusk is usually the better bite)
    const MS_PER_HOUR = 60 * 60 * 1000;
    const HOUR_FADE_MIN = 60;       // a period's pull fades to nothing this far past its window

    // --- Conditions ---
    const ENV_MIN = 0.4;
    const ENV_MAX = 1.6;
    // Boosts overlap (an early-fall night bite is one feed, not two), so they are tempered:
    // the biggest counts in full, the next ones less (weights by rank). Penalties count in full.
    const BOOST_WEIGHTS = [1, 0.9, 0.8, 0.7];
    const SEASON_BOOST_SHARE = 0.2; // share of a phase's activity boost (above 1) used
    const SEASON_LOW_SHARE = 0.6;   // share of a phase's activity drop (below 1) used (cold water still has a bite)
    const REFUGE_MULT = 0.75;       // lethal surface water, but the lake has cool deep water: fish hold deep
    // Rating curve: solunar × conditions (raw) -> score, straight lines between these
    // [raw, score] points (1 below the first, 10 above the last). Fitted with
    // tools/rating_fit.mjs --calibrate (draft5-all dump: ~178 lakes, 2022-2024) so that, over
    // all lakes and species, the bands come up about as often as the targets. With honest
    // "ordinary" conditions (no near-constant wind bonus), perfect timing in ordinary weather
    // comes out about 9.3, as the targets imply (the user's call).
    const CURVE_KNOTS = [[3.005, 1], [3.529, 1.5], [4.081, 2.5], [8.845, 8], [9.67, 9],
        [10.281, 9.5], [10.976, 9.95], [11.276, 10]];
    const PRESSURE_STEADY = 0.02;   // inHg change in 3 hrs below this counts as steady
    const PRESSURE_FULL = 0.06;     // inHg change in 3 hrs that gives the full effect
    const PRESSURE_FALL_BONUS = 0.25;
    const PRESSURE_RISE_PENALTY = 0.3;
    const PRESSURE_HIGH_INHG = 30.2; // high, steady pressure (bluebird post-front days)
    const PRESSURE_HIGH_PENALTY = 0.15;
    // Wind (research-wind.md): a small in-range bonus (no study supports more; a typical hour is
    // in range), calm neutral unless the species has wind.calmPenalty, a ramp down from the
    // bonus above the range (no cliff), and no effect under the ice
    const WIND_IDEAL = 1.05, WIND_CALM = 0.95, WIND_STRONG_MIN = 0.8, WIND_TOO_ROUGH = 0.7;
    // Too rough is mostly about the boat: waves grow with fetch, so cap the species' maxMph by
    // lake area (acres -> mph), 5 mph lower in cold water (safety)
    const WIND_LAKE_CAP = [[250, 29], [2500, 25], [25000, 21], [60000, 18]];
    const WIND_COLD_WATER_F = 60, WIND_COLD_CAP_DROP = 5;
    const WIND_SPAWN_HI_DROP = 4;   // nesting fish want shelter: ideal top this much lower, no bonus
    const ACRES_PER_HA = 2.471;
    const LIGHT_EFFECT = 0.2;       // overcast vs bright, scaled by lowLightPreference
    const SUN_FULL_ALT = 50;        // sun this high (degrees) or higher counts as full midday glare
    const SUN_LOW_ALT = 20, SUN_HIGH_ALT = 40; // wording: "low sun" / "high sun"
    const HEAVY_RAIN_IN_HR = 0.25, HEAVY_RAIN = 0.85;
    const MOONLIGHT_EFFECT = 0.3;   // moon up, full and high, clear sky and water, x lunar.fullMoonNightFeeding (-1 to 1)
    // Night bonus (a species' night value above 1) is scaled by conditions:
    const NIGHT_CLARITY = [[3, 0.25], [6, 0.6], [10, 1]]; // clarity ft -> share of the bonus (clear lakes: all)
    const NIGHT_CLARITY_UNKNOWN = 0.75;
    const NIGHT_DAY_CLOUD = [[30, 1], [80, 0.5]];         // daytime cloud % -> share (after a sunny day: all)
    const NIGHT_DAY_UNKNOWN = 0.85;
    // How dark it is (0-1) by the sun's height: civil twilight (to -6°) up to 5%, nautical
    // (to -12°) 50%, astronomical (to -18°) 100%. Most of the darkening happens in nautical
    // twilight; by its end the sky is darker than a quarter moon. Scales the night factor
    // and moonlight; the night factor also hands off with the dawn/dusk timing credit.
    const DARKNESS_BY_SUN_ALT = [[-18, 1], [-12, 0.5], [-6, 0.05], [0, 0]];
    const STRETCH_FROM = 7;         // raw: species.ratingStretch spreads the scale above this (a "good" day)
    const NIGHT_PRIME_FULL = 0.5;   // night value 1 + this: the night bite counts as much as dusk
    const NIGHT_FALLBACK_MIN = 45;  // without sun heights: dark this long after sunset / before sunrise
    const TEMP_OPTIMAL = 1.1, TEMP_AT_LETHAL = 0.4, TEMP_COLD_FLOOR = 0.5, TEMP_COLD_SPAN_F = 25;
    const OXYGEN_MARGIN = 1.5;      // mg/L above the species minimum before oxygen is no concern
    const OXYGEN_NEAR_MIN = 0.85, OXYGEN_BELOW_MIN = 0.6, OXYGEN_VETO_FRACTION = 0.75;

    const LABELS = [[8.5, 'EXCELLENT'], [6.5, 'VERY GOOD'], [5, 'GOOD'], [3, 'FAIR'], [0, 'POOR']];
    const GOOD_SCORE = 5;

    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    const fmt = (v, digits = 2) => v.toFixed(digits);
    const kindOf = mult => (mult > 1.005 ? 'up' : mult < 0.995 ? 'down' : 'info');
    const factor = (mult, text) => ({ mult, text, kind: kindOf(mult) });

    // Multiply the factors: penalties in full, boosts tempered by rank (BOOST_WEIGHTS)
    function combine(factors) {
        let mult = 1;
        const boosts = [];
        for (const f of factors) {
            if (f.mult > 1) boosts.push(Math.log(f.mult));
            else mult *= f.mult;
        }
        boosts.sort((a, b) => b - a);
        boosts.forEach((b, i) => { mult *= Math.exp(b * BOOST_WEIGHTS[Math.min(i, BOOST_WEIGHTS.length - 1)]); });
        return mult;
    }

    // Solunar score × conditions -> the 1-10 score along CURVE_KNOTS
    // stretch (species.ratingStretch, default 1): spreads raw values above STRETCH_FROM, so a
    // species that responds weakly to the weather the app models can still reach a 10 on its
    // best days; days below STRETCH_FROM are unchanged
    function finalScore(raw, stretch = 1) {
        if (stretch !== 1 && raw > STRETCH_FROM) raw = STRETCH_FROM + (raw - STRETCH_FROM) * stretch;
        const k = CURVE_KNOTS;
        if (raw <= k[0][0]) return 1;
        for (let i = 1; i < k.length; i++) {
            if (raw <= k[i][0]) {
                const [x0, y0] = k[i - 1], [x1, y1] = k[i];
                return clamp(y0 + (y1 - y0) * (raw - x0) / (x1 - x0), 1, 10);
            }
        }
        return 10;
    }

    // 1 at the new/full moon, easing to 0 at PHASE_DAYS
    function phaseCurve(days) {
        const d = Math.abs(days);
        return d >= PHASE_DAYS ? 0 : (1 + Math.cos(Math.PI * d / PHASE_DAYS)) / 2;
    }

    function daysText(days, event) {
        const d = Math.round(Math.abs(days));
        if (d === 0) return `${event} today`;
        const unit = d === 1 ? 'day' : 'days';
        return days < 0 ? `${event} in ${d} ${unit}` : `${event} ${d} ${unit} ago`;
    }

    function phaseFactor(species, phase) {
        const newPart = species.lunar.newMoonWeight * phaseCurve(phase.daysFromNew);
        const fullPart = species.lunar.fullMoonWeight * phaseCurve(phase.daysFromFull);
        const value = Math.max(newPart, fullPart);
        let note;
        if (value < 0.1) note = { text: 'Quarter moon: solunar periods are weaker', kind: 'down' };
        else if (newPart >= fullPart) note = { text: daysText(phase.daysFromNew, 'New moon'), kind: 'up' };
        else note = { text: daysText(phase.daysFromFull, 'Full moon'), kind: 'up' };
        return { value, note };
    }

    // Twilight credit at an instant: 1 within ALIGN_FULL_MIN of sunset (DAWN_WEIGHT at
    // sunrise), fading to 0 at ALIGN_ZERO_MIN. label: 'sunrise' | 'sunset' | null
    function twilightAt(ctx, time) {
        let best = { value: 0, label: null };
        for (const event of ctx.sunEvents) {
            const minutes = Math.abs(time - event.time) / 60000;
            const closeness = minutes <= ALIGN_FULL_MIN ? 1
                : minutes >= ALIGN_ZERO_MIN ? 0
                : 1 - (minutes - ALIGN_FULL_MIN) / (ALIGN_ZERO_MIN - ALIGN_FULL_MIN);
            const value = closeness * (event.label === 'sunrise' ? DAWN_WEIGHT : 1);
            if (value > best.value) best = { value, label: event.label };
        }
        return best;
    }

    // --- Condition factors (each returns { mult, text, kind } or null) ---
    function pressureFactor(species, weather, at) {
        const sensitivity = species.pressure.sensitivity;
        const trend = Weather.pressureTrend(weather, at);
        if (!trend || sensitivity === 0) return null;

        const strength = Math.min(Math.abs(trend.change) / PRESSURE_FULL, 1);
        const change = `${trend.change > 0 ? '+' : '−'}${fmt(Math.abs(trend.change))} in 3 hrs`;
        if (trend.change <= -PRESSURE_STEADY) {
            return factor(1 + PRESSURE_FALL_BONUS * sensitivity * strength, `Pressure falling (${change}): feeding before a front`);
        }
        if (trend.change >= PRESSURE_STEADY) {
            return factor(1 - PRESSURE_RISE_PENALTY * sensitivity * strength, `Pressure rising (${change}): fish slow down after a front`);
        }
        if (trend.pressure >= PRESSURE_HIGH_INHG) {
            return factor(1 - PRESSURE_HIGH_PENALTY * sensitivity, `High, steady pressure (${fmt(trend.pressure)} inHg): fish hold tight to cover`);
        }
        return factor(1, `Pressure steady (${fmt(trend.pressure)} inHg)`);
    }

    function windFactor(species, hour, { seasonPhase = null, isDay = true, lakeAreaHa = null, waterTempF = null } = {}) {
        let { idealMinMph: lo, idealMaxMph: hi, maxMph: max, calmPenalty } = species.wind;
        if (hour.wind == null) return null; // no wind for this hour (e.g. the angler's weather on a day with no forecast)
        if (seasonPhase && /under ice|ice \//i.test(seasonPhase.name)) return null; // wind can't reach fish under the ice
        if (lakeAreaHa != null) {
            const cap = lerp(WIND_LAKE_CAP, lakeAreaHa * ACRES_PER_HA) - (waterTempF != null && waterTempF < WIND_COLD_WATER_F ? WIND_COLD_CAP_DROP : 0);
            max = Math.min(max, cap);
            hi = Math.min(hi, max - 3);
        }
        const spawning = seasonPhase && /^spawn/i.test(seasonPhase.name);
        if (spawning) hi = Math.max(lo, hi - WIND_SPAWN_HI_DROP);
        // The chop's light effect is a daytime thing; at night and during the spawn, in range is neutral
        const inRange = isDay && !spawning ? WIND_IDEAL : 1;
        const mph = Math.round(hour.wind);
        if (mph < lo) {
            return calmPenalty ? factor(WIND_CALM, `Wind ${mph} mph: calmer than ideal (${lo}–${hi} mph)`)
                : factor(1, `Wind ${mph} mph: calm (fine for ${species.name})`);
        }
        if (mph <= hi) return factor(inRange, `Wind ${mph} mph: in the ideal ${lo}–${hi} mph range`);
        if (mph <= max) {
            const mult = inRange - (inRange - WIND_STRONG_MIN) * (mph - hi) / Math.max(max - hi, 1);
            return factor(mult, `Wind ${mph} mph: stronger than ideal (${lo}–${hi} mph)`);
        }
        return factor(WIND_TOO_ROUGH, `Wind ${mph} mph: too rough (over ${max} mph)`);
    }

    // How strong the sunlight is from the sun's height: 0 at the horizon, 1 from SUN_FULL_ALT up
    function sunStrength(altitude) {
        const rad = Math.PI / 180;
        return clamp(Math.sin(altitude * rad) / Math.sin(SUN_FULL_ALT * rad), 0, 1);
    }

    // Brightness = clear sky x sun height: bright sun at 1 PM hurts low-light species more
    // than bright sun at 8 AM; overcast helps them all day. Without the sun's height
    // (altitude null) only cloud counts.
    function lightFactor(species, hour, altitude) {
        const preference = species.light.lowLightPreference;
        if (!preference || hour.cloud == null) return null;
        const cloud = hour.cloud / 100;
        const strength = altitude == null ? 1 : sunStrength(altitude);
        // Overcast helps and bright sun hurts in proportion to the sun's height; a low sun is
        // neutral here because dawn and dusk already count in the solunar score
        const mult = 1 + LIGHT_EFFECT * preference * strength * (2 * cloud - 1);
        if (cloud >= 0.7) return factor(mult, `Overcast (${hour.cloud}% cloud)`);
        const sky = cloud <= 0.3 ? 'Bright, clear sky' : 'Partly cloudy';
        let sun = '';
        if (altitude != null) {
            const a = Math.round(altitude);
            sun = altitude < SUN_LOW_ALT ? `, sun low at ${a}°` : altitude >= SUN_HIGH_ALT ? `, sun high at ${a}°` : `, sun at ${a}°`;
        }
        return factor(mult, `${sky} (${hour.cloud}% cloud)${sun}`);
    }

    // Darkness at this instant, 0-1 (see DARKNESS_BY_SUN_ALT)
    function darkness(ctx, time) {
        if (ctx.sunAltitude) return lerp(DARKNESS_BY_SUN_ALT, ctx.sunAltitude(time));
        if (!ctx.sunrise || !ctx.sunset) return 0;
        const margin = NIGHT_FALLBACK_MIN * 60000;
        return time < ctx.sunrise.getTime() - margin || time > ctx.sunset.getTime() + margin ? 1 : 0;
    }

    // Linear interpolation in [[x, y], ...], clamped at the ends
    function lerp(table, x) {
        if (x <= table[0][0]) return table[0][1];
        for (let i = 1; i < table.length; i++) {
            const [x0, y0] = table[i - 1], [x1, y1] = table[i];
            if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
        }
        return table[table.length - 1][1];
    }

    // Average cloud cover over the daylight before a night hour: the same day's daylight
    // for evening hours, the previous day's for hours before sunrise. Null without data.
    function daylightCloud(ctx, time) {
        if (!ctx.weather || !ctx.sunrise || !ctx.sunset) return null;
        const shift = time < ctx.sunrise ? 24 * MS_PER_HOUR : 0;
        const from = ctx.sunrise.getTime() - shift, to = ctx.sunset.getTime() - shift;
        const clouds = ctx.weather.hours
            .filter(h => h.time >= from && h.time <= to && h.cloud != null)
            .map(h => h.cloud);
        return clouds.length >= 3 ? clouds.reduce((a, b) => a + b, 0) / clouds.length : null;
    }

    // After dark: species and seasons with a better (or weaker) night bite. The phase's
    // "night" value wins over the species' light.night; 1 = no difference.
    const nightValue = ctx => (ctx.seasonPhase && ctx.seasonPhase.night != null ? ctx.seasonPhase.night : ctx.species.light.night);

    // A night BITE (value above 1) is prime time, like dawn and dusk: it counts in the
    // timing's dawn/dusk part (whichever is higher, so the two hand off and never add up),
    // with strength (n - 1) / NIGHT_PRIME_FULL (1.25: half a dusk; 1.5+: a full one) x the
    // darkness. It's scaled down in stained water and after an overcast day: the strong
    // night bites anglers describe are on clear lakes after bright days, when fish held
    // back in daylight. 0 for daytime feeders.
    function nightPrime(ctx, time, dark) {
        const n = nightValue(ctx);
        if (n == null || n <= 1 || dark <= 0) return 0;
        const { clarity, day } = nightConditions(ctx, time);
        return dark * Math.min(1, (n - 1) / NIGHT_PRIME_FULL) * clarity * day;
    }

    function nightConditions(ctx, time) {
        // Species that feed by smell and touch (catfish, bullheads, burbot) set
        // light.nightNeedsClearWater: false: stained water doesn't weaken their night bite
        const clarityFt = ctx.species.light.nightNeedsClearWater === false ? null : ctx.clarityFt;
        const clarity = ctx.species.light.nightNeedsClearWater === false ? 1
            : clarityFt != null ? lerp(NIGHT_CLARITY, clarityFt) : NIGHT_CLARITY_UNKNOWN;
        const cloud = daylightCloud(ctx, time);
        const day = cloud != null ? lerp(NIGHT_DAY_CLOUD, cloud) : NIGHT_DAY_UNKNOWN;
        const why = [];
        if (clarityFt != null) {
            const ft = Math.round(clarityFt);
            why.push(ft >= 10 ? `clear water (${ft} ft)` : ft >= 5 ? `moderately clear water (${ft} ft)` : `stained water (${ft} ft): weaker night bite`);
        }
        if (cloud != null) {
            why.push(cloud <= 30 ? 'after a sunny day' : cloud >= 80 ? 'after an overcast day: weaker night bite' : 'after a partly cloudy day');
        }
        return { clarity, day, why };
    }

    // The night line under the rating. A night PENALTY (daytime feeders, value below 1) is a
    // multiplier counted by `share` = darkness x (1 - the dawn/dusk credit), so it phases in
    // as the dusk credit fades and out as the dawn credit builds. A night BITE is in the
    // timing (nightPrime): shown as information (x1) when it's what the timing credits.
    // nearDawn: within the dawn credit's reach before sunrise (for the wording).
    function nightFactor(ctx, time, share, nearDawn, prime) {
        const { species, seasonPhase } = ctx;
        const n = nightValue(ctx);
        if (n == null || Math.abs(n - 1) < 0.005) return null;
        const when = seasonPhase && seasonPhase.night != null ? ` (${seasonPhase.name.toLowerCase()})` : '';
        const beforeDawn = nearDawn && ctx.sunrise && time < ctx.sunrise;
        const lead = beforeDawn ? 'Before first light' : 'Night';
        const dark = beforeDawn ? 'in the dark' : 'after dark';
        if (n < 1) {
            const mult = 1 + (n - 1) * share;
            return Math.abs(mult - 1) < 0.005 ? null : factor(mult, `${lead}: ${species.name} feed little ${dark}${when}`);
        }
        if (!prime) return null;
        const { why } = nightConditions(ctx, time);
        return factor(1, `${lead}: ${species.name} feed well ${dark}${when}${why.length ? `; ${why.join(', ')}` : ''} (prime time, counted in the timing)`);
    }

    // Heavy rain slows the bite. Thunderstorms don't count against it (the bite before and
    // during a storm can be very good); they get a safety warning instead (app.js)
    function rainFactor(hour) {
        if (hour.storm || hour.precip == null || hour.precip < HEAVY_RAIN_IN_HR) return null;
        return factor(HEAVY_RAIN, `Heavy rain (${fmt(hour.precip)} in/hr)`);
    }

    // Moonlight in full darkness, only while the moon is up: its light (phase brightness x
    // height, from ctx.moonLight) x the clear sky that hour x water clarity. The sign and
    // size come from lunar.fullMoonNightFeeding: positive for night hunters that see well by
    // moonlight (muskie, walleye, bass), negative where bright nights put fish off (trout,
    // catfish), 0 for daytime feeders. No next-day penalty: catch data don't support one.
    function moonlightFactor(ctx, time, hour, dark) {
        const { species, phase } = ctx;
        const feeding = species.lunar.fullMoonNightFeeding;
        if (!feeding) return null;
        const light = ctx.moonLight ? ctx.moonLight(time) : phaseCurve(phase.daysFromFull);
        const clearness = hour && hour.cloud != null ? 1 - hour.cloud / 100 : 0.7;
        const clarity = ctx.clarityFt != null ? lerp(NIGHT_CLARITY, ctx.clarityFt) : NIGHT_CLARITY_UNKNOWN;
        // dark: the moon only shows once the sky is darker than it (nautical twilight on)
        const effect = MOONLIGHT_EFFECT * feeding * light * clearness * clarity * dark;
        if (Math.abs(effect) < 0.02) return null;
        return effect > 0
            ? factor(1 + effect, `Bright moonlight (moon up, ${phase.illumination}% lit): good night bite`)
            : factor(1 + effect, `Bright moonlight (moon up, ${phase.illumination}% lit): ${species.name} hold back on bright nights`);
    }

    // Surface at or above the lethal limit: a hard stop, unless the lake has cool deep water
    // to retreat to (Turnover.coolRefuge), where the fish hold deep and bite poorly
    function lethalWater(species, t, lethal, coolRefuge) {
        if (coolRefuge) return factor(REFUGE_MULT, `Surface ${t}°F is too warm (${lethal}°F limit): ${species.name} hold deep, below the thermocline`);
        return { mult: 0, text: `Water ${t}°F is at or above the ${lethal}°F limit: fish are stressed, not feeding`, kind: 'veto' };
    }

    function temperatureFactor(species, tempF, coolRefuge) {
        const { optimalMin, optimalMax, lethalMax } = species.waterTempF;
        const t = Math.round(tempF);
        if (lethalMax != null && tempF >= lethalMax) return lethalWater(species, t, lethalMax, coolRefuge);
        if (tempF >= optimalMin && tempF <= optimalMax) {
            return factor(TEMP_OPTIMAL, `Water ${t}°F: in the ideal ${optimalMin}–${optimalMax}°F range`);
        }
        if (tempF > optimalMax) {
            const span = lethalMax != null ? lethalMax - optimalMax : 30;
            const mult = clamp(1 - (1 - TEMP_AT_LETHAL) * (tempF - optimalMax) / span, TEMP_AT_LETHAL, 1);
            return factor(mult, `Water ${t}°F: warmer than ideal (${optimalMin}–${optimalMax}°F)`);
        }
        const mult = Math.max(TEMP_COLD_FLOOR, 1 - (1 - TEMP_COLD_FLOOR) * (optimalMin - tempF) / TEMP_COLD_SPAN_F);
        return factor(mult, `Water ${t}°F: colder than ideal (${optimalMin}–${optimalMax}°F)`);
    }

    // With seasonal phases, the phase's activity replaces the optimal-range rule;
    // lethal water is still a hard stop
    function seasonalFactor(species, seasonPhase, tempF, coolRefuge) {
        const t = Math.round(tempF);
        const lethal = species.waterTempF.lethalMax;
        if (!species.deepWater && lethal != null && tempF >= lethal) return lethalWater(species, t, lethal, coolRefuge);
        const a = seasonPhase.activity;
        const mult = a > 1 ? 1 + (a - 1) * SEASON_BOOST_SHARE : 1 - (1 - a) * SEASON_LOW_SHARE;
        return { ...factor(mult, `${seasonPhase.name} (${t}°F water)`), activity: a };
    }

    function releaseWarning(species, tempF) {
        if (!species.releaseWarningF || tempF < species.releaseWarningF) return null;
        return { mult: 1, text: `Water ${Math.round(tempF)}°F: caught-and-released fish often die this warm; consider another species`, kind: 'down' };
    }

    // Bluegill/redear bed around the full moon once water is in the spawn band
    function spawnMoonFactor(species, seasonPhase, phase) {
        const bonus = species.spawnMoonBonus;
        if (!bonus || !seasonPhase || seasonPhase.name !== bonus.phase) return null;
        const near = d => d >= -bonus.daysBefore && d <= bonus.daysAfter; // negative d = moon ahead
        if (near(phase.daysFromFull)) return factor(bonus.bonus, 'Full-moon spawning timing: beds peak around now');
        if (bonus.newMoonBonus && near(phase.daysFromNew)) return factor(bonus.newMoonBonus, 'New-moon spawning timing: a second, smaller peak of bedding');
        return null;
    }

    function oxygenFactor(species, mgL, source) {
        const min = species.oxygen.minMgL;
        const text = `Oxygen ${fmt(mgL, 1)} mg/L (${source})`;
        if (mgL < min * OXYGEN_VETO_FRACTION) {
            return { mult: 0, text: `${text}: far below the ${min} mg/L this species needs`, kind: 'veto' };
        }
        if (mgL < min) return factor(OXYGEN_BELOW_MIN, `${text}: below the ${min} mg/L this species needs`);
        if (mgL < min + OXYGEN_MARGIN) return factor(OXYGEN_NEAR_MIN, `${text}: close to the ${min} mg/L minimum`);
        return factor(1, `${text}: plenty`);
    }

    // --- Scoring ---
    // The species' solunar windows: with lunar.riseSetOffsetMin, moonrise windows sit that
    // much before moonrise and moonset windows after moonset (muskie: Bucher's "right before
    // moon rise and just after moon set"). Periods without a window that day are left out.
    function speciesPeriods(species, periods) {
        const shift = (species.lunar.riseSetOffsetMin || 0) * 60000;
        const out = {};
        for (const [key, p] of Object.entries(periods)) {
            if (!p.window) continue;
            const by = key === 'moonrise' ? -shift : key === 'moonset' ? shift : 0;
            const w = p.window;
            out[key] = by ? { ...p, window: { center: new Date(+w.center + by), start: new Date(+w.start + by), end: new Date(+w.end + by) } } : p;
        }
        return out;
    }

    // How strongly a period covers an instant: 1 inside its window, fading to 0
    // HOUR_FADE_MIN minutes past either edge
    function periodReach(window, time) {
        const pastEdge = (Math.abs(time - window.center) - (window.end - window.center)) / 60000;
        return pastEdge <= 0 ? 1 : Math.max(0, 1 - pastEdge / HOUR_FADE_MIN);
    }

    // The strongest period at an instant: reach × the species' major/minor weight
    function periodAt(ctx, time) {
        const { majorWeight, minorWeight } = ctx.species.lunar;
        let best = { value: 0, period: null, reach: 0 };
        for (const period of Object.values(ctx.periods)) {
            const reach = periodReach(period.window, time);
            const value = reach * (period.major ? majorWeight : minorWeight);
            if (value > best.value) best = { value, period, reach };
        }
        return best;
    }

    // The timing shares for a species: lunar.sensitivity scales only the moon-phase share;
    // what it doesn't use goes to twilight and periods in proportion
    function sharesFor(species) {
        const phase = TIMING_SHARES.phase * species.lunar.sensitivity;
        const spare = TIMING_SHARES.phase - phase;
        const rest = TIMING_SHARES.twilight + TIMING_SHARES.period;
        return {
            twilight: TIMING_SHARES.twilight + spare * TIMING_SHARES.twilight / rest,
            period: TIMING_SHARES.period + spare * TIMING_SHARES.period / rest,
            phase,
        };
    }

    // Solunar timing score (1-10) and conditions at one instant, and the resulting score.
    // parts: the three timing parts, 0-1 (kept for the calibration tools)
    function scoreAt(ctx, time) {
        // The dawn/dusk part: sunrise or sunset, or the night bite for night feeders
        const sun = twilightAt(ctx, time);
        const prime = nightPrime(ctx, time, darkness(ctx, time));
        const twilight = prime > sun.value ? { value: prime, label: 'night' } : sun;
        const period = periodAt(ctx, time);
        const parts = { twilight: twilight.value, period: period.value, phase: ctx.phaseValue };
        const w = ctx.shares;
        const solunar = 1 + 9 * (w.twilight * parts.twilight + w.period * parts.period + w.phase * parts.phase);
        const { factors, env, vetoed } = conditionsAt(ctx, time);
        const score = vetoed ? 0 : finalScore(solunar * env, ctx.species.ratingStretch ?? 1);
        return { twilight, period, parts, solunar, factors, env, vetoed, score };
    }

    function scorePeriod(ctx, key, period) {
        const center = period.window.center;
        const s = scoreAt(ctx, center);
        const notes = [];
        if (s.twilight.label === 'night') notes.push({ text: `${period.name} falls in the night bite`, kind: 'up' });
        else if (s.twilight.value >= 0.89) notes.push({ text: `${period.name} lines up with ${s.twilight.label}`, kind: 'up' });
        else if (s.twilight.value > 0) notes.push({ text: `${period.name} is near ${s.twilight.label}`, kind: 'up' });
        const offset = ctx.species.lunar.riseSetOffsetMin;
        if (offset && (key === 'moonrise' || key === 'moonset')) {
            notes.push({ text: `${ctx.species.name}: window set ${offset} min ${key === 'moonrise' ? 'before moonrise' : 'after moonset'}`, kind: 'info' });
        }
        return { key, name: period.name, center, score: s.score, solunar: s.solunar, env: s.env, vetoed: s.vetoed,
            notes, factors: s.factors, parts: s.parts };
    }

    // Dawn or dusk as a candidate for the day's best time, with or without a period there
    function scoreTwilight(ctx, event) {
        const s = scoreAt(ctx, event.time);
        const name = event.label === 'sunrise' ? 'Dawn' : 'Dusk';
        const notes = [{ text: `${name}: the hours around sunrise and sunset are the strongest daily bite`, kind: 'up' }];
        if (s.period.period) notes.push({ text: `${s.period.period.name} period ${s.period.reach >= 1 ? 'at' : 'near'} ${event.label}`, kind: 'up' });
        return { key: event.label, name, center: event.time, score: s.score, solunar: s.solunar, env: s.env, vetoed: s.vetoed,
            notes, factors: s.factors, parts: s.parts };
    }

    // Weather and water factors at one instant, combined and capped
    function conditionsAt(ctx, time) {
        const { species } = ctx;
        const isDay = ctx.sunrise && ctx.sunset ? time >= ctx.sunrise && time < ctx.sunset : true;
        const factors = [];
        // type: what the factor is (for the calibration tools); kept out of the wording
        const add = (f, type) => { if (f) factors.push({ ...f, type }); };
        const hour = ctx.weather ? Weather.hourAt(ctx.weather, time) : null;
        if (hour) {
            add(pressureFactor(species, ctx.weather, time), 'pressure');
            add(windFactor(species, hour, { seasonPhase: ctx.seasonPhase, isDay, lakeAreaHa: ctx.lakeAreaHa, waterTempF: ctx.waterTempF }), 'wind');
            if (isDay) add(lightFactor(species, hour, ctx.sunAltitude ? ctx.sunAltitude(time) : null), 'light');
            add(rainFactor(hour), 'rain');
        }
        const dark = darkness(ctx, time);
        if (dark > 0) {
            const tw = twilightAt(ctx, time);
            const credit = tw.label === 'sunrise' ? tw.value / DAWN_WEIGHT : tw.value;
            const prime = nightPrime(ctx, time, dark);
            add(nightFactor(ctx, time, dark * (1 - credit), tw.label === 'sunrise' && credit > 0, prime >= 0.05 && prime > tw.value), 'night');
            add(moonlightFactor(ctx, time, hour, dark), 'moonlight');
        }

        if (ctx.waterTempF != null && ctx.seasonPhase) {
            add(seasonalFactor(species, ctx.seasonPhase, ctx.waterTempF, ctx.coolRefuge), 'season');
            add(releaseWarning(species, ctx.waterTempF), 'release');
        }
        add(spawnMoonFactor(species, ctx.seasonPhase, ctx.phase), 'spawnMoon');
        add(ctx.turnover, 'turnover');

        if (species.deepWater) {
            if (ctx.oxygen) {
                factors.push({ mult: 1, text: 'Lives deep in summer, so surface oxygen is ignored', kind: 'info' });
            }
        } else {
            if (ctx.waterTempF != null && !ctx.seasonPhase) add(temperatureFactor(species, ctx.waterTempF, ctx.coolRefuge), 'temperature');
            if (ctx.oxygen) {
                const mgL = ctx.oxygen.measured != null
                    ? ctx.oxygen.measured
                    : ctx.oxygen.estimate.atHour(TimeZone.hourOf(time, ctx.tz));
                add(oxygenFactor(species, mgL, ctx.oxygen.measured != null ? 'measured' : 'estimated'), 'oxygen');
            }
        }

        const vetoed = factors.some(f => f.kind === 'veto');
        const env = clamp(combine(factors), ENV_MIN, ENV_MAX);
        return { factors, env, vetoed };
    }

    // Score for one clock hour, sampled at its middle (the same math as the periods)
    function scoreHour(ctx, start) {
        const time = new Date(start.getTime() + MS_PER_HOUR / 2);
        const isDay = ctx.sunrise && ctx.sunset ? time >= ctx.sunrise && time < ctx.sunset : true;
        const s = scoreAt(ctx, time);
        const w = ctx.shares;
        let source = null;
        if (s.period.period && w.period * s.period.value >= w.twilight * s.twilight.value) {
            source = s.period.reach === 1 ? `${s.period.period.name} period` : `Near ${s.period.period.name.toLowerCase()} period`;
        } else if (s.twilight.label === 'night') {
            source = 'Night bite';
        } else if (s.twilight.label === 'sunrise') {
            const end = start.getTime() + MS_PER_HOUR;
            source = ctx.sunrise && end <= ctx.sunrise.getTime() ? 'Before dawn' : 'Dawn';
        } else if (s.twilight.label) {
            source = ctx.sunset && start.getTime() >= ctx.sunset.getTime() ? 'After dusk' : 'Dusk';
        }
        return {
            start, end: new Date(start.getTime() + MS_PER_HOUR), time, isDay,
            score: s.score, label: labelFor(s.score), solunar: s.solunar, env: s.env, vetoed: s.vetoed, source, factors: s.factors,
        };
    }

    function labelFor(score) {
        return LABELS.find(([min]) => score >= min)[1];
    }

    // Stars out of 5 in half steps: each point is half a star (1 = ½ star, 5 = 2½, 10 = 5)
    function starsFor(score) {
        return Math.round(score) / 2;
    }

    /**
     * input: { species, solunar (Solunar.computeDay result), day, tz, weather,
     *          waterTempF, oxygen: { measured } | { estimate } | null,
     *          seasonPhase (species phase for the water temperature) | null,
     *          turnover (Turnover.factor result) | null,
     *          sunAltitude (date => degrees) | null: the sun's height, for the light factor,
     *          moonLight (date => 0-1) | null: moonlight with the moon up (Solunar.moonLight),
     *          clarityFt (lake water clarity, Secchi depth in ft) | null: scales the night bonus and moonlight,
     *          coolRefuge (Turnover.coolRefuge): cool deep water, so lethal surface water isn't a hard stop,
     *          lakeAreaHa | null: caps the usable wind on big water }
     */
    function buildContext(input) {
        const { species, solunar, weather } = input;
        const { value: phaseValue, note: phaseNote } = phaseFactor(species, solunar.phase);
        const sunEvents = [
            { label: 'sunrise', time: solunar.sunrise },
            { label: 'sunset', time: solunar.sunset },
        ].filter(e => e.time);

        return {
            ...input,
            phase: solunar.phase,
            phaseValue,
            phaseNote,
            sunEvents,
            sunrise: solunar.sunrise,
            sunset: solunar.sunset,
            periods: speciesPeriods(species, solunar.periods),
            shares: sharesFor(species),
            weather: weather && weather.hours ? weather : null,
        };
    }

    /**
     * The day's rating: { score, label, stars, best, periods: { key: scored period },
     * twilights: [dawn, dusk], general: [notes] }. best is the top period, dawn or dusk.
     */
    function scoreDay(input) {
        const ctx = buildContext(input);
        const { species, phaseNote } = ctx;

        const periods = {};
        for (const [key, period] of Object.entries(ctx.periods)) periods[key] = scorePeriod(ctx, key, period);
        const twilights = ctx.sunEvents.map(e => scoreTwilight(ctx, e));
        const best = [...Object.values(periods), ...twilights].sort((a, b) => b.score - a.score)[0] || null;
        const score = best ? best.score : 1;

        const general = [phaseNote];
        if (species.lunar.sensitivity < 0.5) {
            general.push({ text: `The moon phase matters less for ${species.name}; sunrise, sunset and conditions count more`, kind: 'info' });
        }
        if (!ctx.weather) general.push({ text: 'No weather for this date, so the rating leaves it out', kind: 'info' });

        return { score, label: labelFor(score), stars: starsFor(score), best, periods, twilights, general };
    }

    /**
     * Hour-by-hour scores for the calendar day (23 or 25 hours on clock-change days).
     * Same input as scoreDay (documented above buildContext). Returns { hours: [{ start, end, time, isDay, score, label,
     * source, factors, ... }], best: up to 3 stretches of top hours [{ start, end, peak }] }.
     */
    function scoreHours(input) {
        const ctx = buildContext(input);
        const hours = [];
        for (let t = input.day.start.getTime(); t < input.day.end.getTime(); t += MS_PER_HOUR) {
            hours.push(scoreHour(ctx, new Date(t)));
        }
        return { hours, best: bestStretches(hours) };
    }

    // Runs of hours within 10% of the day's top hour (and at least GOOD), in time order
    function bestStretches(hours) {
        const top = Math.max(...hours.map(h => h.score));
        const cutoff = Math.max(top * 0.9, GOOD_SCORE);
        const runs = [];
        let run = null;
        for (const h of hours) {
            if (h.score >= cutoff && !h.vetoed) {
                if (!run) runs.push(run = { start: h.start, end: h.end, peak: h.score });
                else { run.end = h.end; run.peak = Math.max(run.peak, h.score); }
            } else run = null;
        }
        return runs.sort((a, b) => b.peak - a.peak).slice(0, 3).sort((a, b) => a.start - b.start);
    }

    return { scoreDay, scoreHours, labelFor, starsFor, sunStrength };
})();
