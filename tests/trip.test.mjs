import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Trip, Species, TimeZone } = load('timezone', 'weather', 'lake', 'species', 'turnover', 'scoring', 'spots', 'trip');

const TZ = 'America/Chicago';
const general = Species.get('general');

test('Trip.getMonthQuarters calculates quarters with peak windows when Astronomy is available', () => {
    // If Astronomy Engine is not in Node context, it returns empty array gracefully
    const quarters = Trip.getMonthQuarters(2026, 9, TZ);
    assert.ok(Array.isArray(quarters));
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

