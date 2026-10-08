import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const app = load('weather');
const { Weather } = app;

// A stub fetch inside the scripts' context (they don't see globalThis.fetch); records the URLs
function stubFetch() {
    const urls = [];
    app.fetch = async url => {
        urls.push(String(url));
        return {
            ok: true,
            status: 200,
            json: async () => ({
                elevation: 260,
                hourly: {
                    time: [1791590400],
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
    return urls;
}

test('fetchRange marks past, forecast and outlook days with one archive and one forecast request', async () => {
    const urls = stubFetch();
    // Today Oct 10: Oct 6 is past (archive), Oct 8 to Oct 25 forecast, Oct 26 on outlook
    const result = await Weather.fetchRange(42.565, -88.505, '2026-10-06', '2026-10-30', '2026-10-10');
    assert.equal(result.days['2026-10-06'], 'past');
    assert.equal(result.days['2026-10-10'], 'forecast');
    assert.equal(result.days['2026-10-15'], 'forecast');
    assert.equal(result.days['2026-10-25'], 'forecast', '15 days ahead is the last forecast day');
    assert.equal(result.days['2026-10-26'], 'outlook');
    assert.equal(result.days['2026-10-30'], 'outlook');
    assert.equal(urls.length, 2, 'one archive request and one forecast request for the whole range');
    assert.equal(urls.filter(u => u.includes('archive-api')).length, 1);
    assert.equal(urls.filter(u => u.includes('api.open-meteo.com/v1/forecast')).length, 1);
});

test('fetchRange makes no requests when the whole range is on outlook', async () => {
    const urls = stubFetch();
    const result = await Weather.fetchRange(42.565, -88.505, '2027-06-01', '2027-06-07', '2026-10-10');
    assert.equal(urls.length, 0);
    assert.equal(result.hours.length, 0);
    assert.equal(result.days['2027-06-01'], 'outlook');
    assert.equal(result.days['2027-06-07'], 'outlook');
});
