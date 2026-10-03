import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { FishDB } = load('fishdb');

// LAGOS lake ids and centers (from the LOCUS module)
const GENEVA = { id: 4394, lat: 42.58, lon: -88.51 };
const VERMILION = { id: 2554, lat: 47.85, lon: -92.37 };

test('finds a lake\'s fish summary from its LAGOS id and center', async () => {
    const geneva = await FishDB.forLake(GENEVA);
    assert.ok(geneva, 'Geneva Lake has fish data');
    assert.ok(geneva.lake.sp.walleye && geneva.lake.sp.muskellunge);
    assert.ok(geneva.lake.f.includes('cisco'));
    assert.deepEqual(geneva.lake.src[0].slice(0, 2), ['WI', '758300']);
    assert.equal(await FishDB.forLake({ id: 999999999, lat: 42.58, lon: -88.51 }), null);
    assert.equal(await FishDB.forLake({ id: 1, lat: 45.6, lon: -69.7 }), null); // Maine: no MidFish data
});

test('abundance labels from the state percentile', () => {
    assert.equal(FishDB.abundance(96).label, 'High');
    assert.equal(FishDB.abundance(50).label, 'Typical');
    assert.equal(FishDB.abundance(10).label, 'Low');
    assert.equal(FishDB.abundance(undefined), null);
});

test('target species entries include the tiger muskie with muskie', async () => {
    const { index, lake } = await FishDB.forLake(VERMILION);
    const muskie = FishDB.forSpecies(index, lake, 'muskellunge');
    assert.ok(muskie.length >= 1);
    assert.ok(muskie.every(e => index.species[e.code].app === 'muskellunge'));
    const lines = FishDB.describe(index, muskie[0], 'MN').map(l => l.text);
    assert.ok(lines.some(t => t.startsWith('Catch rate')));
    assert.ok(lines.some(t => /over 50 in/.test(t)), 'trophy share shown');
});

test('species are grouped in display order with game fish first', async () => {
    const { index, lake } = await FishDB.forLake(GENEVA);
    const groups = Array.from(FishDB.grouped(index, lake), g => g.group); // copy out of the VM context
    assert.equal(groups[0], 'game');
    assert.deepEqual(groups, [...groups].sort((a, b) =>
        ['game', 'pan', 'rough', 'forage', 'other'].indexOf(a) - ['game', 'pan', 'rough', 'forage', 'other'].indexOf(b)));
});

test('agency links for Minnesota and Wisconsin lakes', () => {
    assert.match(FishDB.agencyLink(['MN', '1020300']).url, /id=01020300$/);
    assert.match(FishDB.agencyLink(['WI', '758300']).url, /wbic=758300$/);
    assert.equal(FishDB.agencyLink(['IA', 'BIC77']), null);
});

test('plausible sizes: no walleye over the length cap', async () => {
    const { lake } = await FishDB.forLake(GENEVA);
    assert.ok(lake.sp.walleye.s.max <= 34 && lake.sp.walleye.s.mx[0] <= 34);
});
