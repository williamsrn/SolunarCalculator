import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const app = load('spots');
const { Spots } = app;

beforeEach(() => app.localStorage.clear());

function spotWithLog(log) {
    const spot = Spots.add({ name: 'Test', lat: 42.6, lon: -88.5 });
    for (const r of log) Spots.addReading(spot.id, r);
    return Spots.get(spot.id);
}

test('readings are kept in date order', () => {
    const spot = spotWithLog([{ date: '2026-09-20', surfaceF: 66 }, { date: '2026-09-10', surfaceF: 70 }]);
    assert.deepEqual(spot.log.map(r => r.date), ['2026-09-10', '2026-09-20']);
});

test('latestReading: most recent on or before the date, within the limit', () => {
    const spot = spotWithLog([
        { date: '2026-09-10', surfaceF: 70 },
        { date: '2026-09-20', surfaceF: 66, profile: [{ depthFt: 0, tempF: 66 }] },
        { date: '2026-09-25', surfaceF: 64 },
    ]);
    assert.equal(Spots.latestReading(spot, '2026-09-26', 2).surfaceF, 64);
    assert.equal(Spots.latestReading(spot, '2026-09-26', 2).ageDays, 1);
    assert.equal(Spots.latestReading(spot, '2026-09-30', 2), null); // too old
    assert.equal(Spots.latestReading(spot, '2026-09-22', 10).surfaceF, 66); // ignores later readings
    assert.equal(Spots.latestReading(spot, '2026-09-26', 10, r => r.profile).date, '2026-09-20');
});

test('trend: two or more surface readings 2°F apart within two weeks', () => {
    assert.equal(Spots.trend(spotWithLog([{ date: '2026-09-10', surfaceF: 70 }, { date: '2026-09-20', surfaceF: 66 }]), '2026-09-21'), 'cooling');
    assert.equal(Spots.trend(spotWithLog([{ date: '2026-05-01', surfaceF: 52 }, { date: '2026-05-08', surfaceF: 58 }]), '2026-05-08'), 'warming');
    assert.equal(Spots.trend(spotWithLog([{ date: '2026-09-10', surfaceF: 70 }, { date: '2026-09-20', surfaceF: 69 }]), '2026-09-21'), null);
    assert.equal(Spots.trend(spotWithLog([{ date: '2026-09-20', surfaceF: 66 }]), '2026-09-21'), null);
});
