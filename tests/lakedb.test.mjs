import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { LakeDB } = load('lakedb');

const ACRES_PER_HA = 2.471;

test('decodes a tile and finds a lake with data by a pin on it', async () => {
    const match = await LakeDB.lakeAt(42.567, -88.504);
    assert.ok(match, 'a pin on Geneva Lake finds a lake');
    const { lake, onShore } = match;
    assert.equal(lake.id, 4394);
    assert.equal(lake.name, 'Lake Geneva');
    assert.equal(onShore, false);
    assert.equal(lake.state, 'WI');
    assert.equal(lake.stateName, 'Wisconsin');
    assert.equal(lake.county, 'Walworth');
    assert.ok(Math.abs(lake.tsi - 38.3) < 0.1);
    assert.ok(Math.abs(lake.maxDepthM * 3.281 - 135) < 1);
    assert.ok(Math.abs(lake.areaHa * ACRES_PER_HA - 5417) < 2);
    assert.ok(lake.rings.length >= 1 && lake.rings[0].length > 100, 'outline decoded');
});

test('finds a small named lake that has only a name and outline', async () => {
    // Silver Lake, Walworth Co., WI: 86 acres, no depth or water quality data
    const match = await LakeDB.lakeAt(42.7264, -88.5708);
    assert.ok(match, 'a pin on Silver Lake finds a lake');
    const { lake } = match;
    assert.equal(lake.id, 5358);
    assert.equal(lake.name, 'Silver Lake');
    assert.equal(lake.county, 'Walworth');
    assert.equal(lake.maxDepthM, null);
    assert.equal(lake.tsi, null);
    assert.equal(lake.secchiM, null);
    assert.equal(lake.yearFirst, null);
    assert.equal(lake.nSecchi, 0);
    assert.ok(Math.abs(lake.areaHa * ACRES_PER_HA - 86) < 1);
    assert.ok(lake.rings.length >= 1);
});

test('a lake under 10 acres with fish surveys is included and matches its fish data', async () => {
    // Hart Lake, St. Louis Co., MN: 9.5 acres, in MidFish
    const { FishDB } = load('fishdb');
    const match = await LakeDB.lakeAt(47.0726, -91.8755);
    assert.ok(match, 'a pin on Hart Lake finds a lake');
    assert.equal(match.lake.id, 114105);
    assert.equal(match.lake.name, 'Hart Lake');
    assert.ok(await FishDB.forLake(match.lake), 'its fish surveys are found');
});

test('a named lake under 10 acres is left out', async () => {
    // Lake Como, Hennepin Co., MN (7.7 acres, LAGOS id 24348)
    assert.equal(await LakeDB.lakeAt(44.90445, -93.54149), null);
});

test('a pin just off the shoreline still counts as the lake', async () => {
    // About 40 m north of Silver Lake's northern tip (outline's highest point)
    const { lake } = await LakeDB.lakeAt(42.7264, -88.5708);
    const top = lake.rings[0].reduce((a, b) => (b[0] > a[0] ? b : a));
    const match = await LakeDB.lakeAt(top[0] + 0.00036, top[1]);
    assert.ok(match && match.lake.id === 5358 && match.onShore);
    assert.ok(match.distanceM > 20 && match.distanceM < 60);
});
