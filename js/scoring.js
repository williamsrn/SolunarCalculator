// Day rating: scores each solunar period (and each clock hour, for the chart) for a
// species, from the moon, sun, weather and water. Pure functions: no DOM access.
// Plain-language explanation with a worked example: docs/HOW_THE_RATING_WORKS.md.
//
//   period score = solunar score (1-10) × conditions (capped ×0.4 to ×1.6), kept 1-10
//   day rating   = the best period's score;  stars = score ÷ 2 (half stars, out of 5)
//
// How a period is scored (scorePeriod; scoreHour does the same for an hour):
//   1. Solunar score: 45% moon phase (phaseFactor: closeness to new/full moon) + 55% the
//      period (major/minor weight × how well it lines up with sunrise/sunset), then
//      pulled toward 5.5 for species the moon matters less to (lunar.sensitivity).
//   2. Conditions (conditionsAt), each a multiplier: pressure trend, wind, light (cloud ×
//      sun height, daytime), night bite (full darkness only, scaled by clarity and the
//      day's sun),
//      heavy rain, moonlit night, seasonal phase activity, release warning, spawning
//      moon, turnover, oxygen. Multiplied together and capped.
//   3. Hard stops (kind 'veto'): water at or above the species' lethal temperature, or
//      oxygen far below its minimum, make the score 1.
// Species settings come from data/species.json; the tuning constants below decide
// how those settings turn into points.
const Scoring = (() => {
    // --- Solunar score ---
    const PHASE_DAYS = 5;           // new/full moon influence fades to nothing this many days away
    const PHASE_SHARE = 0.45;       // share of the solunar score from moon phase; the rest is the period itself
    const PERIOD_BASE = 0.35;       // value of a period that doesn't line up with sunrise/sunset (of 1)
    const ALIGN_FULL_MIN = 30;      // period center within this many minutes of sunrise/sunset: full credit
    const ALIGN_ZERO_MIN = 120;     // ...fading to no credit at this many minutes
    const NEUTRAL_SCORE = 5.5;      // low lunar sensitivity pulls the solunar score toward this

    // --- Hour-by-hour chart ---
    const MS_PER_HOUR = 60 * 60 * 1000;
    const HOUR_FADE_MIN = 60;       // a period's pull fades to nothing this far past its window
    const TWILIGHT_VALUE = 0.3;     // dawn/dusk without a solunar period (a period is up to 1)
    const TWILIGHT_PHASE = 0.5;     // how much of the moon-phase boost dawn/dusk alone gets

    // --- Conditions ---
    const ENV_MIN = 0.4;
    const ENV_MAX = 1.6;
    // Boosts overlap (an early-fall night bite is one feed, not two), so they are tempered:
    // the biggest counts in full, the next ones less (weights by rank). Penalties count in full.
    const BOOST_WEIGHTS = [1, 0.8, 0.65, 0.5];
    const SEASON_BOOST_SHARE = 0.7; // share of a phase's activity boost (above 1) used
    const SEASON_LOW_SHARE = 1;     // share of a phase's activity drop (below 1) used (cold water still has a bite)
    const REFUGE_MULT = 0.75;       // lethal surface water, but the lake has cool deep water: fish hold deep
    // Top compression: solunar × conditions up to SOFT_START is the score; above it each point
    // counts for less: f(x) = START + (CEILING - START)(1 - e^(-(x - START) / SCALE)).
    // Anchors: a perfect period (solunar 10) in ordinary conditions -> 7.75; with the best
    // season too -> about 8.3; the most conditions allow (10 × 1.6) -> 10.
    const SOFT_START = 5, SOFT_SCALE = 14, SOFT_CEILING = 14.17;
    const PRESSURE_STEADY = 0.02;   // inHg change in 3 hrs below this counts as steady
    const PRESSURE_FULL = 0.06;     // inHg change in 3 hrs that gives the full effect
    const PRESSURE_FALL_BONUS = 0.25;
    const PRESSURE_RISE_PENALTY = 0.3;
    const PRESSURE_HIGH_INHG = 30.2; // high, steady pressure (bluebird post-front days)
    const PRESSURE_HIGH_PENALTY = 0.15;
    const WIND_IDEAL = 1.15, WIND_CALM = 0.95, WIND_STRONG_MIN = 0.8, WIND_TOO_ROUGH = 0.7;
    const LIGHT_EFFECT = 0.2;       // overcast vs bright, scaled by lowLightPreference
    const SUN_FULL_ALT = 50;        // sun this high (degrees) or higher counts as full midday glare
    const SUN_LOW_ALT = 20, SUN_HIGH_ALT = 40; // wording: "low sun" / "high sun"
    const HEAVY_RAIN_IN_HR = 0.25, HEAVY_RAIN = 0.85;
    const FULL_MOON_NIGHT_EFFECT = 0.3;
    // Night bonus (a species' night value above 1) is scaled by conditions:
    const NIGHT_CLARITY = [[3, 0.25], [6, 0.6], [10, 1]]; // clarity ft -> share of the bonus (clear lakes: all)
    const NIGHT_CLARITY_UNKNOWN = 0.75;
    const NIGHT_DAY_CLOUD = [[30, 1], [80, 0.5]];         // daytime cloud % -> share (after a sunny day: all)
    const NIGHT_DAY_UNKNOWN = 0.85;
    // "Night" for the night rule means full darkness: the sun more than 6° below the horizon
    // (after civil twilight). Dawn and dusk have their own boost (period alignment, twilight).
    const NIGHT_SUN_ALT = -6;
    const NIGHT_FALLBACK_MIN = 45;  // without sun heights: this long after sunset / before sunrise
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

    // Solunar score × conditions -> the 1-10 score (top compression above SOFT_START)
    function finalScore(raw) {
        const bent = raw <= SOFT_START ? raw
            : SOFT_START + (SOFT_CEILING - SOFT_START) * (1 - Math.exp(-(raw - SOFT_START) / SOFT_SCALE));
        return clamp(bent, 1, 10);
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

    // How close the period center is to sunrise/sunset: 1 = right on it, 0 = 2+ hours off
    function alignment(center, sunEvents) {
        let best = { closeness: 0, label: null };
        for (const event of sunEvents) {
            const minutes = Math.abs(center - event.time) / 60000;
            const closeness = minutes <= ALIGN_FULL_MIN ? 1
                : minutes >= ALIGN_ZERO_MIN ? 0
                : 1 - (minutes - ALIGN_FULL_MIN) / (ALIGN_ZERO_MIN - ALIGN_FULL_MIN);
            if (closeness > best.closeness) best = { closeness, label: event.label };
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

    function windFactor(species, hour) {
        const { idealMinMph: lo, idealMaxMph: hi, maxMph: max } = species.wind;
        const mph = Math.round(hour.wind);
        if (mph < lo) return factor(WIND_CALM, `Wind ${mph} mph: calmer than ideal (${lo}–${hi} mph)`);
        if (mph <= hi) return factor(WIND_IDEAL, `Wind ${mph} mph: in the ideal ${lo}–${hi} mph range`);
        if (mph <= max) {
            const mult = 1 - (1 - WIND_STRONG_MIN) * (mph - hi) / Math.max(max - hi, 1);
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

    // Full darkness at this instant (see NIGHT_SUN_ALT)
    function isDark(ctx, time) {
        if (ctx.sunAltitude) return ctx.sunAltitude(time) < NIGHT_SUN_ALT;
        if (!ctx.sunrise || !ctx.sunset) return false;
        const margin = NIGHT_FALLBACK_MIN * 60000;
        return time < ctx.sunrise.getTime() - margin || time > ctx.sunset.getTime() + margin;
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
    // A night BONUS (value above 1) is scaled down in stained water and after an overcast
    // day: the strong night bites anglers describe are on clear lakes after bright days,
    // when fish held back in daylight. A night PENALTY (daytime feeders) is not scaled.
    function nightFactor(ctx, time) {
        const { species, seasonPhase } = ctx;
        const n = seasonPhase && seasonPhase.night != null ? seasonPhase.night : species.light.night;
        if (n == null || Math.abs(n - 1) < 0.005) return null;
        const when = seasonPhase && seasonPhase.night != null ? ` (${seasonPhase.name.toLowerCase()})` : '';
        if (n < 1) return factor(n, `Night: ${species.name} feed little after dark${when}`);

        const clarityFt = ctx.clarityFt;
        const clarity = clarityFt != null ? lerp(NIGHT_CLARITY, clarityFt) : NIGHT_CLARITY_UNKNOWN;
        const cloud = daylightCloud(ctx, time);
        const day = cloud != null ? lerp(NIGHT_DAY_CLOUD, cloud) : NIGHT_DAY_UNKNOWN;
        const mult = 1 + (n - 1) * clarity * day;
        const why = [];
        if (clarityFt != null) {
            const ft = Math.round(clarityFt);
            why.push(ft >= 10 ? `clear water (${ft} ft)` : ft >= 5 ? `moderately clear water (${ft} ft)` : `stained water (${ft} ft): weaker night bite`);
        }
        if (cloud != null) {
            why.push(cloud <= 30 ? 'after a sunny day' : cloud >= 80 ? 'after an overcast day: weaker night bite' : 'after a partly cloudy day');
        }
        return factor(mult, `Night: ${species.name} feed well after dark${when}${why.length ? `; ${why.join(', ')}` : ''}`);
    }

    function rainFactor(hour) {
        if (hour.precip == null || hour.precip < HEAVY_RAIN_IN_HR) return null;
        return factor(HEAVY_RAIN, `Heavy rain (${fmt(hour.precip)} in/hr)`);
    }

    // Night feeders gorge under a bright full moon and are sluggish the next day
    function fullMoonFactor(species, phase, isDay, clearness) {
        const effect = FULL_MOON_NIGHT_EFFECT * species.lunar.fullMoonNightFeeding * phaseCurve(phase.daysFromFull) * clearness;
        if (effect < 0.02) return null;
        return isDay
            ? factor(1 - effect, 'Bright full-moon night: fish fed overnight and are slower by day')
            : factor(1 + effect, 'Bright full-moon night: prime night bite');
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
        const d = phase.daysFromFull; // negative = full moon ahead
        if (d < -bonus.daysBefore || d > bonus.daysAfter) return null;
        return factor(bonus.bonus, 'Full-moon spawning timing: beds peak around now');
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
    function scorePeriod(ctx, key, period) {
        const { species, phaseValue, sunEvents, sunrise, sunset } = ctx;
        const center = period.window.center;
        const isDay = sunrise && sunset ? center >= sunrise && center < sunset : true;
        const notes = [];

        // Solunar score: phase + the period, boosted near sunrise/sunset
        const align = alignment(center, sunEvents);
        const typeWeight = period.major ? species.lunar.majorWeight : species.lunar.minorWeight;
        const periodValue = typeWeight * (PERIOD_BASE + (1 - PERIOD_BASE) * align.closeness);
        const raw = 1 + 9 * (PHASE_SHARE * phaseValue + (1 - PHASE_SHARE) * periodValue);
        const solunar = NEUTRAL_SCORE + species.lunar.sensitivity * (raw - NEUTRAL_SCORE);
        if (align.closeness >= 0.99) notes.push({ text: `${period.name} lines up with ${align.label}`, kind: 'up' });
        else if (align.closeness > 0) notes.push({ text: `${period.name} is near ${align.label}`, kind: 'up' });

        const { factors, env, vetoed } = conditionsAt(ctx, center, isDay);
        const score = vetoed ? 0 : finalScore(solunar * env);
        // parts: the solunar inputs (moon phase 0-1, period value 0-1), for the calibration tools
        return { key, name: period.name, center, score, solunar, env, vetoed, notes, factors, parts: { phase: phaseValue, period: periodValue } };
    }

    // Weather and water factors at one instant, combined and capped
    function conditionsAt(ctx, time, isDay) {
        const { species } = ctx;
        const factors = [];
        // type: what the factor is (for the calibration tools); kept out of the wording
        const add = (f, type) => { if (f) factors.push({ ...f, type }); };
        const hour = ctx.weather ? Weather.hourAt(ctx.weather, time) : null;
        if (hour) {
            add(pressureFactor(species, ctx.weather, time), 'pressure');
            add(windFactor(species, hour), 'wind');
            if (isDay) add(lightFactor(species, hour, ctx.sunAltitude ? ctx.sunAltitude(time) : null), 'light');
            add(rainFactor(hour), 'rain');
        }
        const skyHour = isDay ? ctx.nightSky : hour; // the night before matters for daytime periods
        const clearness = skyHour && skyHour.cloud != null ? 1 - skyHour.cloud / 100 : 0.7;
        add(fullMoonFactor(species, ctx.phase, isDay, clearness), 'fullMoon');
        if (isDark(ctx, time)) add(nightFactor(ctx, time), 'night');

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

    // How strongly a period covers an instant: 1 inside its window, fading to 0
    // HOUR_FADE_MIN minutes past either edge
    function periodReach(window, time) {
        const pastEdge = (Math.abs(time - window.center) - (window.end - window.center)) / 60000;
        return pastEdge <= 0 ? 1 : Math.max(0, 1 - pastEdge / HOUR_FADE_MIN);
    }

    // Score for one clock hour, sampled at its middle. Inside a solunar period it matches
    // scorePeriod; between periods only dawn/dusk adds anything, and the moon-phase boost
    // scales with how close a period (or twilight) is.
    function scoreHour(ctx, start) {
        const { species } = ctx;
        const time = new Date(start.getTime() + MS_PER_HOUR / 2);
        const isDay = ctx.sunrise && ctx.sunset ? time >= ctx.sunrise && time < ctx.sunset : true;

        let periodValue = 0, presence = 0, source = null;
        for (const period of Object.values(ctx.solunar.periods)) {
            if (!period.window) continue;
            const reach = periodReach(period.window, time);
            if (!reach) continue;
            const typeWeight = period.major ? species.lunar.majorWeight : species.lunar.minorWeight;
            const align = alignment(period.window.center, ctx.sunEvents);
            const value = reach * typeWeight * (PERIOD_BASE + (1 - PERIOD_BASE) * align.closeness);
            if (value > periodValue) {
                periodValue = value;
                source = reach === 1 ? `${period.name} period` : `Near ${period.name.toLowerCase()} period`;
            }
            presence = Math.max(presence, reach);
        }
        const twilight = alignment(time, ctx.sunEvents);
        if (TWILIGHT_VALUE * twilight.closeness > periodValue) {
            periodValue = TWILIGHT_VALUE * twilight.closeness;
            source = twilight.label === 'sunrise' ? 'Dawn' : 'Dusk';
        }
        presence = Math.max(presence, TWILIGHT_PHASE * twilight.closeness);

        const raw = 1 + 9 * (PHASE_SHARE * ctx.phaseValue * presence + (1 - PHASE_SHARE) * periodValue);
        const solunar = NEUTRAL_SCORE + species.lunar.sensitivity * (raw - NEUTRAL_SCORE);
        const { factors, env, vetoed } = conditionsAt(ctx, time, isDay);
        const score = vetoed ? 0 : finalScore(solunar * env);
        return {
            start, end: new Date(start.getTime() + MS_PER_HOUR), time, isDay,
            score, label: labelFor(score), solunar, env, vetoed, source, factors,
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
     *          clarityFt (lake water clarity, Secchi depth in ft) | null: scales the night bonus,
     *          coolRefuge (Turnover.coolRefuge): cool deep water, so lethal surface water isn't a hard stop }
     */
    function buildContext(input) {
        const { species, solunar, day, weather } = input;
        const { value: phaseValue, note: phaseNote } = phaseFactor(species, solunar.phase);
        const sunEvents = [
            { label: 'sunrise', time: solunar.sunrise },
            { label: 'sunset', time: solunar.sunset },
        ].filter(e => e.time);

        return {
            ...input,
            phase: solunar.phase,
            phaseValue,
            sunEvents,
            sunrise: solunar.sunrise,
            sunset: solunar.sunset,
            weather: weather && weather.hours ? weather : null,
            // Cloud cover in the small hours, for the full-moon night effect on daytime periods
            nightSky: weather && weather.hours ? Weather.hourAt(weather, new Date(day.start.getTime() + MS_PER_HOUR)) : null,
            phaseNote,
        };
    }

    function scoreDay(input) {
        const ctx = buildContext(input);
        const { species, solunar, phaseNote } = ctx;

        const periods = {};
        for (const [key, period] of Object.entries(solunar.periods)) {
            if (period.window) periods[key] = scorePeriod(ctx, key, period);
        }
        const ranked = Object.values(periods).sort((a, b) => b.score - a.score);
        const best = ranked[0] || null;
        const score = best ? best.score : 1;

        const general = [phaseNote];
        if (species.lunar.sensitivity < 0.5) {
            general.push({ text: `The moon matters less for ${species.name}; conditions count more`, kind: 'info' });
        }
        if (!ctx.weather) general.push({ text: 'No weather for this date, so the rating leaves it out', kind: 'info' });

        return { score, label: labelFor(score), stars: starsFor(score), best, periods, general };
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
