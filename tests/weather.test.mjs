import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Weather } = load('weather');

test('fetchRange categorizes forecast, outlook and past days', async () => {
    const today = '2026-10-10';
    // Range spanning past (-4d), forecast (+5d), and outlook (+20d)
    const start = '2026-10-06';
    const end = '2026-10-30';

    // Mock global fetch to return minimal stub
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        return {
            ok: true,
            status: 200,
            json: async () => ({
                elevation: 260,
                hourly: {
                    time: [1791590400], // timestamp in range
                    temperature_2m: [65],
                    precipitation_probability: [10],
                    precipitation: [0],
                    cloud_cover: [20],
                    pressure_msl: [1013],
                    wind_speed_10m: [8],
                    wind_direction_10m: [180],
                    wind_gusts_10m: [12],
                },
            }),
        };
    };

    try {
        const result = await Weather.fetchRange(42.565, -88.505, start, end, today);
        assert.ok(result.days, 'result should have days mapping');
        assert.equal(result.days['2026-10-06'], 'past', '4 days ago should be past');
        assert.equal(result.days['2026-10-10'], 'forecast', 'today should be forecast');
        assert.equal(result.days['2026-10-15'], 'forecast', '5 days ahead should be forecast');
        assert.equal(result.days['2026-10-26'], 'outlook', '16 days ahead should be outlook');
        assert.equal(result.days['2026-10-30'], 'outlook', '20 days ahead should be outlook');
    } finally {
        globalThis.fetch = origFetch;
    }
});

test('fetchRange makes zero network requests when entire range is in outlook', async () => {
    const today = '2026-10-10';
    const start = '2027-06-01';
    const end = '2027-06-07';

    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => {
        fetchCalled = true;
        throw new Error('fetch should not be called for outlook dates');
    };

    try {
        const result = await Weather.fetchRange(42.565, -88.505, start, end, today);
        assert.equal(fetchCalled, false, 'no fetch calls made');
        assert.equal(result.hours.length, 0, 'no hours returned');
        assert.equal(result.days['2027-06-01'], 'outlook');
        assert.equal(result.days['2027-06-07'], 'outlook');
    } finally {
        globalThis.fetch = origFetch;
    }
});
