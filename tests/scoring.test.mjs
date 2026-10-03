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
    assert.equal(at(6).source, 'Zenith period');
});

test('dawn and dusk count even without a solunar period', () => {
    const input = makeDay('2026-07-15');
    input.solunar.periods.nadir.window = null; // no evening period
    const { hours } = Scoring.scoreHours(input);
    assert.ok(hours[19].score > hours[15].score, 'dusk vs mid-afternoon');
    assert.equal(hours[19].source, 'Dusk');
});

test('a stronger moon phase lifts period hours more than off-period hours', () => {
    const newMoon = Scoring.scoreHours(makeDay('2026-07-15')).hours;
    const quarter = Scoring.scoreHours(makeDay('2026-07-15', { daysFromNew: 7.4, daysFromFull: -7.4 })).hours;
    const lift = h => newMoon[h].score - quarter[h].score;
    assert.ok(lift(6) > lift(3));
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
    assert.ok(hours.every(h => h.vetoed && h.score === 1));
    assert.equal(best.length, 0);
});

test('stars out of 5: each point of the score is half a star', () => {
    assert.equal(Scoring.starsFor(1), 0.5);
    assert.equal(Scoring.starsFor(2), 1);
    assert.equal(Scoring.starsFor(5), 2.5);
    assert.equal(Scoring.starsFor(6.4), 3);
    assert.equal(Scoring.starsFor(9), 4.5);
    assert.equal(Scoring.starsFor(10), 5);
});
