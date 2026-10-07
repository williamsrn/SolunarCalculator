import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Turnover, Lake } = load('lake', 'turnover');

const noon = iso => new Date(`${iso}T12:00:00Z`);
// Geneva Lake, WI: 135 ft deep, 5,417 acres, TSI 38
const GENEVA = { lat: 42.58, maxDepthFt: 135, areaHa: 2192, trophic: { tsi: 38.3, dystrophic: false } };
const geneva = (date, surfaceF, extra = {}) => Turnover.assess({ ...GENEVA, date: noon(date), surfaceF, ...extra });

test('season: warming in spring and summer, cooling from August through January', () => {
    assert.equal(Turnover.seasonFromDate(noon('2026-04-20'), 43), 'warming');
    assert.equal(Turnover.seasonFromDate(noon('2026-07-20'), 43), 'warming');
    assert.equal(Turnover.seasonFromDate(noon('2026-08-05'), 43), 'cooling');
    assert.equal(Turnover.seasonFromDate(noon('2026-08-05'), 30), 'warming'); // cooling starts Aug 15 in the south
    assert.equal(Turnover.seasonFromDate(noon('2026-01-20'), 43), 'cooling');
    assert.equal(Turnover.seasonFromDate(noon('2026-01-20'), 27), 'warming'); // Florida: warming from January
    assert.equal(Turnover.seasonFromDate(noon('2026-10-15'), -35), 'warming'); // southern hemisphere spring
});

test('Geneva stratifies and turns over in the low to mid 50s', () => {
    const a = geneva('2026-10-20', 54);
    assert.equal(a.stratification.cls, 'stratified');
    assert.ok(a.turnoverTempF >= 51 && a.turnoverTempF <= 54, `turnover ${a.turnoverTempF}`);
    assert.equal(a.phase, 'turnover');
});

test('fall phases follow the surface temperature', () => {
    assert.equal(geneva('2026-09-20', 70).phase, 'stratified');
    assert.equal(geneva('2026-09-20', 62).phase, 'pre');
    assert.equal(geneva('2026-11-20', 44).phase, 'post');
});

test('spring turnover after ice-out in northern lakes', () => {
    assert.equal(geneva('2026-04-10', 42).phase, 'spring');
    assert.equal(geneva('2026-06-10', 68).phase, 'stratified');
});

test('a shallow lake mixes all summer', () => {
    const a = Turnover.assess({ lat: 42.9, date: noon('2026-07-15'), surfaceF: 78, maxDepthFt: 7, areaHa: 4200 });
    assert.equal(a.stratification.cls, 'mixed');
    assert.equal(a.phase, 'mixed');
    assert.equal(a.thermoclineFt, null);
});

test('a depth reading with surface and bottom alike means turning over', () => {
    const profile = Turnover.profileSummary([{ depthFt: 0, tempF: 52 }, { depthFt: 40, tempF: 51 }, { depthFt: 80, tempF: 50 }]);
    assert.equal(profile.mixed, true);
    assert.equal(geneva('2026-10-25', 52, { profile }).phase, 'turnover');
});

test('profileSummary finds the thermocline at the steepest drop', () => {
    const p = Turnover.profileSummary([
        { depthFt: 0, tempF: 76 }, { depthFt: 15, tempF: 75 }, { depthFt: 25, tempF: 72 },
        { depthFt: 30, tempF: 62 }, { depthFt: 40, tempF: 52 }, { depthFt: 60, tempF: 48 },
    ]);
    assert.equal(p.mixed, false);
    assert.equal(p.thermoclineFt, 27.5);
});

test('thermocline month factor: shallow in early summer, deepest in fall', () => {
    const f = iso => Turnover.thermoclineMonthFactor(noon(iso), 43);
    assert.ok(f('2026-06-15') < f('2026-07-15'));
    assert.ok(f('2026-07-15') < f('2026-08-15'));
    assert.equal(f('2026-08-15'), 1);
    assert.ok(f('2026-09-30') > 1);
    assert.equal(f('2026-04-01'), f('2026-05-01')); // clamped before stratification sets in
});

test('thermocline estimate deepens through the season', () => {
    const est = iso => Turnover.estimateThermoclineFt({ ...GENEVA, date: noon(iso) });
    const aug = est('2026-08-15');
    assert.ok(aug >= 28 && aug <= 36, `August ${aug} ft`); // ~32 ft late summer
    assert.ok(est('2026-06-15') < aug && est('2026-09-25') > aug);
    // Capped by the lake's depth
    assert.ok(Turnover.estimateThermoclineFt({ ...GENEVA, maxDepthFt: 30, date: noon('2026-08-15') }) <= 15);
});

test('no estimated thermocline while the lake is mixed, but an entered one is kept', () => {
    assert.equal(geneva('2026-10-20', 54).thermoclineFt, null);
    assert.equal(geneva('2026-04-10', 42).thermoclineFt, null);
    assert.equal(geneva('2026-10-20', 54, { thermoclineOverrideFt: 45 }).thermoclineFt, 45);
    assert.ok(geneva('2026-07-20', 76).thermoclineFt > 0);
});

test('turnover factor is harsher in fertile lakes and positive for trout', () => {
    const a = geneva('2026-10-20', 54);
    const full = { turnover: { effect: 'full' } };
    const clear = Turnover.factor(a, full, Lake.trophicInfo(35));
    const green = Turnover.factor(a, full, Lake.trophicInfo(60));
    assert.ok(green.mult < clear.mult && clear.mult < 1);
    assert.ok(Turnover.factor(a, { turnover: { effect: 'positive' } }, Lake.trophicInfo(38)).mult > 1);
    assert.equal(Turnover.factor(a, { turnover: { effect: 'none' } }, Lake.trophicInfo(38)).mult, 1);
});

test('Florida turns to warming in December', () => {
    const noon = d => new Date(`${d}T18:00:00Z`);
    assert.equal(Turnover.seasonFromDate(noon('2026-12-10'), 27), 'warming');
    assert.equal(Turnover.seasonFromDate(noon('2026-12-10'), 33), 'cooling');
});

test('deep northern lakes turn over colder; very deep lakes keep a cool refuge', () => {
    const at = (lat, maxDepthFt) => Turnover.assess({ lat, date: new Date('2026-10-15T17:00Z'), surfaceF: 55, maxDepthFt, areaHa: 500, lengthM: 3000, trophic: null, profile: null });
    assert.ok(at(46, 117).turnoverTempF < 49 && at(46, 117).turnoverTempF > 45);
    assert.ok(at(43, 83).turnoverTempF > 51);
    const summer = Turnover.assess({ lat: 36, date: new Date('2026-07-15T17:00Z'), surfaceF: 84, maxDepthFt: 500, areaHa: 60000, lengthM: 80000, trophic: null, profile: null });
    assert.equal(Turnover.coolRefuge(summer, Lake.trophicInfo(62)), true); // fertile surface, but 500 ft deep
});
