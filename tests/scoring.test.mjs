import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Scoring, Species, TimeZone } = load('timezone', 'weather', 'lake', 'species', 'turnover', 'scoring');

const TZ = 'America/Chicago';
const general = Species.get('general'); // built-in profile, no species.json needed

// A synthetic day: no Astronomy Engine needed. Period centers sit on the half hour so
// the hourly sample lands exactly on them.
function makeDay(dateStr, phase = { daysFromNew: 0, daysFromFull: 14.8 }) {
    const day = TimeZone.dayBounds(dateStr, TZ);
    const at = (h, m) => new Date(day.start.getTime() + (h * 60 + m) * 60000);
    const win = (center, half) => ({ center, start: new Date(center - half * 60000), end: new Date(+center + half * 60000) });
    const periods = {
        zenith: { name: 'Zenith', major: true, window: win(at(6, 30), 60) },
        nadir: { name: 'Nadir', major: true, window: win(at(18, 30), 60) },
        moonrise: { name: 'Moonrise', major: false, window: win(at(12, 30), 30) },
        moonset: { name: 'Moonset', major: false, window: null },
    };
    const solunar = { periods, sunrise: at(6, 15), sunset: at(19, 45), phase };
    return { species: general, solunar, day, tz: TZ, weather: null, waterTempF: null, oxygen: null, seasonPhase: null, turnover: null };
}

test('one score per clock hour, including clock-change days', () => {
    assert.equal(Scoring.scoreHours(makeDay('2026-07-15')).hours.length, 24);
    assert.equal(Scoring.scoreHours(makeDay('2026-03-08')).hours.length, 23); // spring forward
    assert.equal(Scoring.scoreHours(makeDay('2026-11-01')).hours.length, 25); // fall back
});

test('the hour holding a period center scores the same as the period', () => {
    const input = makeDay('2026-07-15');
    const rating = Scoring.scoreDay(input);
    const { hours } = Scoring.scoreHours(input);
    for (const key of ['zenith', 'nadir', 'moonrise']) {
        const period = rating.periods[key];
        const hour = hours.find(h => h.time.getTime() === period.center.getTime());
        assert.ok(hour, `no hour sampled at ${key}`);
        assert.ok(Math.abs(hour.score - period.score) < 1e-9, `${key}: hour ${hour.score} vs period ${period.score}`);
    }
});

test('hours far from any period or twilight score lowest', () => {
    const { hours } = Scoring.scoreHours(makeDay('2026-07-15'));
    const at = h => hours[h];
    assert.ok(at(3).score < at(6).score, 'small hours vs dawn major');
    assert.ok(at(15).score < at(12).score, 'afternoon vs minor period');
    assert.ok(at(9).score < at(6).score);
    assert.equal(at(6).source, 'Dawn'); // a period on sunrise: twilight is the bigger part
});

test('dawn and dusk count even without a solunar period', () => {
    const input = makeDay('2026-07-15');
    input.solunar.periods.nadir.window = null; // no evening period
    const { hours } = Scoring.scoreHours(input);
    assert.ok(hours[19].score > hours[15].score, 'dusk vs mid-afternoon');
    assert.equal(hours[19].source, 'Dusk');
});

test('a new or full moon lifts the whole day, not just the periods', () => {
    const newMoon = Scoring.scoreHours(makeDay('2026-07-15')).hours;
    const quarter = Scoring.scoreHours(makeDay('2026-07-15', { daysFromNew: 7.4, daysFromFull: -7.4 })).hours;
    assert.ok(newMoon[6].solunar > quarter[6].solunar);
    assert.ok(newMoon[3].solunar > quarter[3].solunar);
});

test('minor periods outweigh majors when the species says so', () => {
    const input = makeDay('2026-07-15');
    input.species = { ...general, lunar: { ...general.lunar, majorWeight: 0.8, minorWeight: 1 } };
    const { periods } = Scoring.scoreDay(input);
    // moonrise (minor) at 12:30 vs a major moved to 15:30, both far from sunrise/sunset
    input.solunar.periods.zenith.window = { center: new Date(+periods.moonrise.center + 3 * 3600e3), start: new Date(+periods.moonrise.center + 2 * 3600e3), end: new Date(+periods.moonrise.center + 4 * 3600e3) };
    const r = Scoring.scoreDay(input);
    assert.ok(r.periods.moonrise.solunar > r.periods.zenith.solunar);
});

test('dusk can be the best time of the day with no period near it', () => {
    const input = makeDay('2026-07-15');
    input.solunar.periods.nadir.window = null;
    input.solunar.periods.zenith.window = null;
    const r = Scoring.scoreDay(input);
    assert.equal(r.best.name, 'Dusk');
});

test('moonlight counts only while the moon is up, and can hurt', () => {
    const input = makeDay('2026-07-15', { daysFromNew: 14.8, daysFromFull: 0, illumination: 100 });
    input.species = { ...general, lunar: { ...general.lunar, fullMoonNightFeeding: 0.8 } };
    input.sunAltitude = () => -30; // dark all day, to test night hours
    input.moonLight = () => 1;
    const up = Scoring.scoreHours(input).hours[2].factors.find(f => f.type === 'moonlight');
    assert.ok(up && up.mult > 1);
    input.moonLight = () => 0;
    assert.ok(!Scoring.scoreHours(input).hours[2].factors.some(f => f.type === 'moonlight'));
    input.moonLight = () => 1;
    input.species = { ...general, lunar: { ...general.lunar, fullMoonNightFeeding: -0.4 } };
    assert.ok(Scoring.scoreHours(input).hours[2].factors.find(f => f.type === 'moonlight').mult < 1);
});

test('lunar sensitivity scales only the moon phase: every species can reach the top', () => {
    const input = makeDay('2026-07-15');
    input.solunar.periods.nadir.window = { center: input.solunar.sunset, start: new Date(+input.solunar.sunset - 3600e3), end: new Date(+input.solunar.sunset + 3600e3) };
    input.species = { ...general, lunar: { ...general.lunar, sensitivity: 1, majorWeight: 1, newMoonWeight: 1 } };
    const full = Scoring.scoreDay(input).periods.nadir.solunar;
    input.species = { ...general, lunar: { ...general.lunar, sensitivity: 0.2, majorWeight: 1, newMoonWeight: 1 } };
    const low = Scoring.scoreDay(input).periods.nadir.solunar;
    assert.ok(Math.abs(full - 10) < 1e-9 && Math.abs(low - 10) < 1e-9, `${full} ${low}`);
});

test('best hours cover the top periods', () => {
    const { best } = Scoring.scoreHours(makeDay('2026-07-15'));
    assert.ok(best.length >= 1 && best.length <= 3);
    const covers = (t) => best.some(r => t >= r.start && t < r.end);
    const input = makeDay('2026-07-15');
    assert.ok(covers(input.solunar.periods.zenith.window.center) || covers(input.solunar.periods.nadir.window.center));
});

test('lethal water rules out every hour', () => {
    const input = makeDay('2026-07-15');
    input.waterTempF = 95;
    input.seasonPhase = { name: 'Summer', activity: 1 };
    const { hours, best } = Scoring.scoreHours(input);
    assert.ok(hours.every(h => h.vetoed && h.score === 0)); // 0 = no stars
    assert.equal(best.length, 0);
});

test('stars out of 5: each point of the score is half a star', () => {
    assert.equal(Scoring.starsFor(0), 0); // hard stop: no stars
    assert.equal(Scoring.starsFor(1), 0.5);
    assert.equal(Scoring.starsFor(2), 1);
    assert.equal(Scoring.starsFor(5), 2.5);
    assert.equal(Scoring.starsFor(6.4), 3);
    assert.equal(Scoring.starsFor(9), 4.5);
    assert.equal(Scoring.starsFor(10), 5);
});

// Clear, calm-enough weather every hour, for light-factor checks
function clearWeather(day) {
    const hours = [];
    for (let t = day.start.getTime() - 6 * 3600e3; t < day.end.getTime() + 6 * 3600e3; t += 3600e3) {
        hours.push({ time: new Date(t), cloud: 0, wind: 8, windDir: 180, precip: 0, pressure: 30.0 });
    }
    return { hours };
}

test('sun strength grows with the sun\'s height', () => {
    assert.equal(Scoring.sunStrength(0), 0);
    assert.equal(Scoring.sunStrength(-5), 0);
    assert.ok(Scoring.sunStrength(10) < 0.3);
    assert.equal(Scoring.sunStrength(50), 1);
    assert.equal(Scoring.sunStrength(70), 1);
});

test('bright high sun hurts a low-light species more than bright low sun', () => {
    const input = makeDay('2026-07-15');
    input.weather = clearWeather(input.day);
    input.species = { ...general, light: { ...general.light, lowLightPreference: 1 } };
    // Sun 10° up at 07:30, 60° at 13:30
    input.sunAltitude = date => (TimeZone.hourOf(date, TZ) < 10 ? 10 : 60);
    const { hours } = Scoring.scoreHours(input);
    const light = h => hours[h].factors.find(f => f.text.startsWith('Bright'));
    assert.match(light(13).text, /sun high at 60°/);
    assert.match(light(7).text, /sun low at 10°/);
    assert.ok(light(13).mult < light(7).mult);
    assert.ok(light(7).mult > 0.95, 'low morning sun costs little (dawn already counts in the solunar score)');
    // Without the sun's height, only cloud counts (same as before)
    delete input.sunAltitude;
    const flat = Scoring.scoreHours(input).hours;
    assert.equal(flat[13].factors.find(f => f.text.startsWith('Bright')).mult, flat[7].factors.find(f => f.text.startsWith('Bright')).mult);
});

test('night feeders score higher after dark (night bite in the timing); daytime feeders lower', () => {
    const base = makeDay('2026-07-15');
    const night = h => Scoring.scoreHours(base).hours[h];
    const withNight = n => ({ ...base, species: { ...general, light: { ...general.light, night: n } } });
    // A night bite raises the timing; a night penalty lowers the conditions (env)
    assert.ok(Scoring.scoreHours(withNight(1.4)).hours[2].solunar > night(2).solunar);
    assert.equal(Scoring.scoreHours(withNight(1.4)).hours[2].env, night(2).env, 'not also a multiplier');
    assert.ok(Scoring.scoreHours(withNight(0.5)).hours[2].env < night(2).env);
    assert.equal(Scoring.scoreHours(withNight(1.4)).hours[12].score, night(12).score, 'daytime unchanged');
    // A phase value wins over the species value
    const phased = { ...withNight(1.4), waterTempF: 70, seasonPhase: { name: 'Summer', activity: 1, night: 0.6 } };
    assert.ok(Scoring.scoreHours(phased).hours[2].factors.some(f => /little after dark \(summer\)/.test(f.text)));
});
test('the night bite is full on clear lakes after a sunny day, smaller in stained water or after an overcast day', () => {
    const run = (clarityFt, cloud, n = 1.5) => {
        const input = makeDay('2026-07-15');
        input.species = { ...general, name: 'Test fish', light: { ...general.light, night: n } };
        input.clarityFt = clarityFt;
        if (cloud != null) {
            input.weather = clearWeather(input.day);
            input.weather.hours.forEach(h => { h.cloud = cloud; });
        }
        return Scoring.scoreHours(input).hours[22];
    };
    const full = run(16, 10);
    assert.ok(full.factors.some(f => /^Night: Test fish feed well after dark; clear water \(16 ft\), after a sunny day \(prime time/.test(f.text)));
    assert.ok(run(4, 10).solunar < full.solunar, 'stained water: weaker');
    assert.ok(run(16, 95).solunar < full.solunar, 'after an overcast day: weaker');
    assert.ok(run(16, 10, 1.25).solunar < full.solunar, '1.25 counts half as much as 1.5');
    // Smell and touch feeders: stained water doesn't weaken it
    const catfish = clarityFt => {
        const input = makeDay('2026-07-15');
        input.species = { ...general, light: { ...general.light, night: 1.5, nightNeedsClearWater: false } };
        input.clarityFt = clarityFt;
        return Scoring.scoreHours(input).hours[22].solunar;
    };
    assert.equal(catfish(3), catfish(16));
    // Night value 1.5 on a clear lake after a sunny day, in full darkness = a full dusk credit
    const dusk = makeDay('2026-07-15');
    dusk.species = { ...general, light: { ...general.light, night: 1.5 } };
    dusk.clarityFt = 16; dusk.weather = clearWeather(dusk.day); dusk.weather.hours.forEach(h => { h.cloud = 10; });
    const plain = { ...dusk, species: { ...general, light: { ...general.light, night: 1 } } };
    const gain = Scoring.scoreHours(dusk).hours[22].solunar - Scoring.scoreHours(plain).hours[22].solunar;
    assert.ok(gain >= 9 * 0.4 - 1e-9, `the night bite counts like a full dusk (+${gain.toFixed(2)})`);
    // Daytime feeders are not scaled
    const input = makeDay('2026-07-15');
    input.species = { ...general, light: { ...general.light, night: 0.5 } };
    input.clarityFt = 4;
    assert.equal(Scoring.scoreHours(input).hours[22].factors.find(f => f.text.startsWith('Night')).mult, 0.5);
});
test('the night rule phases in with darkness: not in civil twilight', () => {
    const input = makeDay('2026-07-15');
    input.species = { ...general, light: { ...general.light, night: 0.5 } };
    const night = h => Scoring.scoreHours(input).hours[h].factors.some(f => /^(Night|Before first light)/.test(f.text));
    // Sunrise 06:15, sunset 19:45 in makeDay; hours are sampled at :30
    assert.equal(night(5), false, '05:30 is 45 min before sunrise: dawn');
    assert.equal(night(20), false, '20:30 is 45 min after sunset: dusk');
    assert.equal(night(2), true);
    // With sun heights: dark only below -6°
    input.sunAltitude = date => (TimeZone.hourOf(date, TZ) < 6 ? -4 : 10);
    assert.equal(night(5), false, 'sun 4° below the horizon is civil twilight');
    input.sunAltitude = () => -12;
    assert.equal(night(5), true);
});

test('the night bite hands off with the dawn and dusk credit; pre-dawn hours say so', () => {
    const input = makeDay('2026-07-15');
    input.species = { ...general, name: 'Test fish', light: { ...general.light, night: 1.4 } };
    input.sunAltitude = () => -20; // full darkness through the night
    const hours = Scoring.scoreHours(input).hours;
    // Sunrise 06:15: 02:30 is the night bite; 05:30 (45 min before) is dawn: the higher one
    // counts, never both
    assert.ok(hours[2].factors.some(f => /prime time/.test(f.text)));
    assert.equal(hours[5].source, 'Before dawn');
    assert.ok(!hours[5].factors.some(f => f.type === 'night'), 'dawn credit wins, no night line');
    assert.ok(hours[4].factors.some(f => /^Before first light: Test fish feed well in the dark/.test(f.text)));
    assert.equal(hours[6].source, 'Dawn', 'the hour with sunrise in it');
    assert.equal(Scoring.scoreHours(input).hours[20].source, 'After dusk');
});
test('lethal surface water is not a hard stop when the lake has cool deep water', () => {
    const input = makeDay('2026-07-15');
    input.waterTempF = 95;
    input.seasonPhase = { name: 'Summer', activity: 1 };
    input.coolRefuge = true;
    const { hours } = Scoring.scoreHours(input);
    assert.ok(hours.every(h => !h.vetoed && h.score >= 1));
    assert.ok(hours[12].factors.some(f => /hold deep/.test(f.text)));
});

test("the angler's weather replaces the forecast from the chosen hour", () => {
    const { Weather } = load('timezone', 'weather');
    const input = makeDay('2026-07-15');
    const forecast = clearWeather(input.day);
    const from = new Date(input.day.start.getTime() + 14 * 3600e3);
    const w = Weather.withOverride(forecast, { fromMs: +from, sky: 'overcast', rain: 'storm', windMph: 12 }, input.day);
    const morning = Weather.hourAt(w, new Date(input.day.start.getTime() + 9 * 3600e3));
    const afternoon = Weather.hourAt(w, new Date(input.day.start.getTime() + 16 * 3600e3));
    assert.equal(morning.cloud, 0);
    assert.equal(afternoon.cloud, 90);
    assert.equal(afternoon.wind, 12);
    assert.ok(Weather.hasStorm(w, input.day));
    assert.equal(Weather.withOverride(forecast, null, input.day), forecast);
});

test("with no forecast, the angler's weather alone is rated", () => {
    const { Weather } = load('timezone', 'weather');
    const input = makeDay('2026-07-15');
    input.weather = Weather.withOverride({ source: null }, { sky: 'overcast', windMph: 10 }, input.day);
    const { hours } = Scoring.scoreHours(input);
    assert.ok(hours[12].factors.some(f => f.type === 'wind'));
    assert.ok(!hours[12].factors.some(f => f.type === 'pressure'));
});

test('a thunderstorm is a warning, not a lower score', () => {
    const { Weather } = load('timezone', 'weather');
    const input = makeDay('2026-07-15');
    input.weather = Weather.withOverride(clearWeather(input.day), { rain: 'storm' }, input.day);
    assert.ok(!Scoring.scoreHours(input).hours[12].factors.some(f => f.type === 'rain'));
    input.weather = Weather.withOverride(clearWeather(input.day), { rain: 'heavy' }, input.day);
    assert.ok(Scoring.scoreHours(input).hours[12].factors.some(f => f.type === 'rain'));
});

test('wind: calm is neutral unless the species has calmPenalty; nothing under the ice', () => {
    const input = makeDay('2026-07-15');
    input.weather = clearWeather(input.day); // 8 mph
    const wind = (sp, phase) => {
        const i = { ...input, species: sp, waterTempF: phase ? 34 : null, seasonPhase: phase || null };
        return Scoring.scoreHours(i).hours[12].factors.find(f => f.type === 'wind');
    };
    const calmNeutral = { ...general, wind: { idealMinMph: 10, idealMaxMph: 20, maxMph: 30, calmPenalty: false } };
    const calmPenalty = { ...general, wind: { idealMinMph: 10, idealMaxMph: 20, maxMph: 30, calmPenalty: true } };
    assert.equal(wind(calmNeutral).mult, 1);
    assert.equal(wind(calmPenalty).mult, 0.95);
    assert.equal(wind(general).mult, 1.05); // 8 mph is in the default 3-15 range
    assert.equal(wind(general, { name: 'Under ice / winter', activity: 0.7 }), undefined);
});

test('wind: big lakes get rough sooner; no in-range bonus at night or during the spawn', () => {
    const input = makeDay('2026-07-15');
    const windy = mph => { const w = clearWeather(input.day); w.hours.forEach(h => { h.wind = mph; }); return w; };
    const at = (opts, hour = 12) => Scoring.scoreHours({ ...input, weather: windy(opts.mph), ...opts.extra }).hours[hour].factors.find(f => f.type === 'wind');
    const small = at({ mph: 20, extra: { lakeAreaHa: 50 } });
    const huge = at({ mph: 20, extra: { lakeAreaHa: 60000 } });
    assert.ok(huge.mult < small.mult, `${huge.mult} vs ${small.mult}`);
    assert.equal(at({ mph: 8 }, 2).mult, 1);   // 2 AM: no daylight chop bonus
    assert.equal(at({ mph: 8 }).mult, 1.05);
    assert.equal(at({ mph: 8, extra: { waterTempF: 64, seasonPhase: { name: 'Spawn', activity: 1 } } }).mult, 1);
});

test('ratingStretch lifts only the good days', () => {
    const plain = makeDay('2026-07-15');
    const stretched = { ...plain, species: { ...plain.species, ratingStretch: 1.1 } };
    const a = Scoring.scoreHours(plain).hours, b = Scoring.scoreHours(stretched).hours;
    let lifted = 0;
    for (let h = 0; h < 24; h++) {
        const raw = a[h].solunar * a[h].env;
        if (raw > 7.01) lifted++;
        if (raw > 7.01) assert.ok(b[h].score > a[h].score, `hour ${h} (raw ${raw.toFixed(2)}) goes up`);
        else assert.equal(b[h].score, a[h].score, `hour ${h} (raw ${raw.toFixed(2)}) unchanged`);
    }
    assert.ok(lifted > 0, 'some hours are above a good day');
});
