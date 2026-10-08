import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const app = load('timezone', 'weather', 'lake', 'species', 'turnover', 'scoring', 'spots', 'trip');
const { Trip, Species } = app;

const TZ = 'America/Chicago';
const general = Species.get('general');

test("Trip.getMonthQuarters puts each moon quarter on the lake's local date", () => {
    // Astronomy Engine isn't available in Node: a stand-in with known quarter times
    const events = [
        { quarter: 1, date: new Date('2026-10-18T16:12:00Z') },
        { quarter: 2, date: new Date('2026-10-26T04:12:00Z') }, // 11:12 PM Oct 25 in Chicago
        { quarter: 3, date: new Date('2026-11-01T12:00:00Z') },
    ].map(e => ({ quarter: e.quarter, time: { date: e.date } }));
    app.Astronomy = {
        SearchMoonQuarter: () => events[0],
        NextMoonQuarter: q => events[events.indexOf(q) + 1] || null,
        Illumination: () => ({ phase_fraction: 1 }),
    };
    try {
        const full = Trip.getMonthQuarters(2026, 9, TZ).find(q => q.quarter === 2);
        assert.equal(full.date, '2026-10-25', 'the UTC date would be Oct 26');
        assert.equal(full.peakStart, '2026-10-23');
        assert.equal(full.peakEnd, '2026-10-27');
    } finally {
        app.Astronomy = undefined;
    }
});

test("Trip.evaluateDay hands the page's rating the day's own water temp (else the setup bar's) and its weather", () => {
    const lat = 42.565, lon = -88.505;
    const calls = [];
    app.Solunar = { computeDay: () => ({ phase: { name: 'Full Moon', illumination: 100 }, periods: {} }) };
    Trip.init({}, {
        rateDay: (date, opts) => {
            calls.push({ date, ...opts });
            return { layers: null, surfaceF: opts.waterF, season: 'cooling', seasonPhase: null, rating: { score: 5 }, hourly: { hours: [], best: [] } };
        },
    });
    const forecast = { source: 'forecast', hours: [] };
    const base = { lat, lon, tz: TZ, species: general, baseWaterTempF: 60, weather: forecast };
    try {
        Trip.saveWaterOverride(lat, lon, '2026-10-20', 55);
        const own = Trip.evaluateDay({ ...base, dateStr: '2026-10-20', weatherSource: 'forecast' });
        assert.equal(calls[0].waterF, 55, "the day's own temp wins");
        assert.equal(own.hasWaterOverride, true);
        assert.equal(calls[0].weather, forecast);

        Trip.evaluateDay({ ...base, dateStr: '2026-10-21', weatherSource: 'outlook' });
        assert.equal(calls[1].waterF, 60, "no own temp: the setup bar's");
        assert.equal(calls[1].weather, null, 'an outlook day is rated without weather');

        Trip.saveWeatherOverride(lat, lon, '2026-10-21', { sky: 'overcast', fromHour: 14 });
        const adjusted = Trip.evaluateDay({ ...base, dateStr: '2026-10-21', weatherSource: 'outlook' });
        assert.ok(calls[2].weather && calls[2].weather.override, "an outlook day with the angler's weather uses it");
        assert.equal(adjusted.hasWeatherOverride, true);
    } finally {
        Trip.saveWaterOverride(lat, lon, '2026-10-20', null);
        Trip.saveWeatherOverride(lat, lon, '2026-10-21', null);
        app.Solunar = undefined;
    }
});

test('Trip water and weather overrides persist to storage', () => {
    const lat = 42.565;
    const lon = -88.505;
    const date = '2026-10-15';

    assert.equal(Trip.loadWaterOverride(lat, lon, date), null);
    Trip.saveWaterOverride(lat, lon, date, 62.5);
    assert.equal(Trip.loadWaterOverride(lat, lon, date), 62.5);
    Trip.saveWaterOverride(lat, lon, date, null);
    assert.equal(Trip.loadWaterOverride(lat, lon, date), null);

    assert.equal(Trip.loadWeatherOverride(lat, lon, date), null);
    Trip.saveWeatherOverride(lat, lon, date, { sky: 'clear', windMph: 10 });
    const saved = Trip.loadWeatherOverride(lat, lon, date);
    assert.ok(saved);
    assert.equal(saved.sky, 'clear');
    assert.equal(saved.windMph, 10);
    Trip.saveWeatherOverride(lat, lon, date, null);
    assert.equal(Trip.loadWeatherOverride(lat, lon, date), null);
});

test('Trip saved trips persist to storage, update, and delete cleanly', () => {
    const initial = Trip.getSavedTrips();
    assert.ok(Array.isArray(initial));

    const trip1 = Trip.saveTrip({
        name: 'Vermilion Muskie Hunt',
        startDate: '2026-10-22',
        endDate: '2026-10-27',
        lat: 47.88,
        lon: -92.35,
        lakeName: 'Lake Vermilion',
        speciesId: 'muskellunge',
        speciesName: 'Muskellunge',
    });

    assert.ok(trip1);
    assert.ok(trip1.id);
    assert.equal(trip1.name, 'Vermilion Muskie Hunt');

    let allTrips = Trip.getSavedTrips();
    const found = allTrips.find(t => t.id === trip1.id);
    assert.ok(found);
    assert.equal(found.startDate, '2026-10-22');
    assert.equal(found.endDate, '2026-10-27');

    // Update existing trip
    Trip.saveTrip({
        ...trip1,
        endDate: '2026-10-28',
    });
    allTrips = Trip.getSavedTrips();
    const updated = allTrips.find(t => t.id === trip1.id);
    assert.equal(updated.endDate, '2026-10-28');

    // Delete trip
    Trip.deleteTrip(trip1.id);
    allTrips = Trip.getSavedTrips();
    assert.equal(allTrips.find(t => t.id === trip1.id), undefined);
});

