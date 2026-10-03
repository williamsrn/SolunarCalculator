import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Lake } = load('lake');

test('interpolate is linear between rows and clamped at the ends', () => {
    const table = [[30, 1.0], [40, 0.5], [60, 0.0]];
    assert.equal(Lake.interpolate(table, 20, 1), 1.0);
    assert.equal(Lake.interpolate(table, 35, 1), 0.75);
    assert.equal(Lake.interpolate(table, 50, 1), 0.25);
    assert.equal(Lake.interpolate(table, 99, 1), 0.0);
});

test('trophic classes follow the Carlson TSI boundaries', () => {
    assert.equal(Lake.trophicInfo(30).key, 'oligotrophic');
    assert.equal(Lake.trophicInfo(45).key, 'mesotrophic');
    assert.equal(Lake.trophicInfo(60).key, 'eutrophic');
    assert.equal(Lake.trophicInfo(75).key, 'hypereutrophic');
    assert.equal(Lake.trophicInfo(45, true).key, 'dystrophic');
});

test('trophic text says "near" the next class within 3 points of a boundary', () => {
    assert.equal(Lake.trophicInfo(38.3).text, 'Oligotrophic, near mesotrophic'); // Geneva Lake
    assert.equal(Lake.trophicInfo(52.1).text, 'Eutrophic, near mesotrophic');   // Delavan Lake
    assert.equal(Lake.trophicInfo(45).text, 'Mesotrophic');
    assert.equal(Lake.trophicInfo(45, true).text, Lake.trophicInfo(45, true).label);
});

test('manual trophic choices map to TSI values in order', () => {
    const t = Lake.MANUAL_TSI;
    assert.ok(t.oligotrophic < t['oligo-meso'] && t['oligo-meso'] < t.mesotrophic);
    assert.ok(t.mesotrophic < t['meso-eu'] && t['meso-eu'] < t.eutrophic && t.eutrophic < t.hypereutrophic);
});
