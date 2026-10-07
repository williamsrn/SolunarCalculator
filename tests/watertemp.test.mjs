import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { WaterTemp } = load('watertemp');
const days = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('too few days of air temperatures: no estimate', () => {
    assert.equal(WaterTemp.estimate(days(10, () => 60)), null);
});

test('steady weather: the surface settles near the air, a little warmer in summer', () => {
    const summer = WaterTemp.estimate(days(90, () => 72));
    assert.ok(summer.surfaceF > 72 && summer.surfaceF < 79, `${summer.surfaceF}`);
    const cold = WaterTemp.estimate(days(90, () => 10));
    assert.equal(cold.surfaceF, 33); // ice
});

test('trend and season peak', () => {
    const warming = WaterTemp.estimate(days(60, i => 40 + i * 0.5));
    assert.equal(warming.trend, 'warming');
    const cooling = WaterTemp.estimate(days(120, i => (i < 60 ? 40 + i * 0.6 : 76 - (i - 60) * 0.6)));
    assert.equal(cooling.trend, 'cooling');
    assert.ok(cooling.seasonPeakF > cooling.surfaceF + 5);
});

test('deep lakes lag more than shallow ones', () => {
    const warmUp = days(40, i => (i < 20 ? 50 : 70));
    const shallow = WaterTemp.estimate(warmUp, { maxDepthFt: 10 });
    const deep = WaterTemp.estimate(warmUp, { maxDepthFt: 120 });
    assert.ok(shallow.surfaceF > deep.surfaceF);
});

test('hot climates: the surface stays below the air (evaporation, mixing)', () => {
    const desert = WaterTemp.estimate(days(90, () => 96));
    assert.ok(desert.surfaceF < 92 && desert.surfaceF > 84, `${desert.surfaceF}`);
});

test('the summer sun bonus fades after midsummer', () => {
    const air = days(120, () => 68);
    const july = WaterTemp.estimate(air, { endDate: new Date('2026-07-01T17:00Z'), lat: 45 });
    const sept = WaterTemp.estimate(air, { endDate: new Date('2026-09-25T17:00Z'), lat: 45 });
    assert.ok(july.surfaceF - sept.surfaceF > 2, `${july.surfaceF} vs ${sept.surfaceF}`);
});
