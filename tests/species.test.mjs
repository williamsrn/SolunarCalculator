import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { Species } = load('species');

before(async () => {
    const { problems } = await Species.load();
    assert.deepEqual([...problems], [], 'species.json has validation problems');
});

test('species.json loads every profile with seasonal phases', () => {
    const list = Species.list();
    assert.ok(list.length >= 23);
    for (const s of list) assert.ok(s.phases.length > 0, `${s.id} has no phases`);
    assert.equal(new Set(list.map(s => s.id)).size, list.length, 'duplicate ids');
});

test('every species has a phase for any water temperature and season', () => {
    for (const s of Species.list()) {
        for (const season of ['warming', 'cooling']) {
            for (let t = 34; t <= 90; t += 4) {
                assert.ok(Species.phaseFor(s, t, season), `${s.id} ${season} ${t}°F`);
            }
        }
    }
});

test('the turnover phase is picked when the lake is turning over', () => {
    const walleye = Species.get('walleye');
    const phase = Species.phaseFor(walleye, 53, 'cooling', true);
    assert.equal(phase.turnover, true);
    assert.notEqual(Species.phaseFor(walleye, 53, 'cooling', false).turnover, true);
});

test('season-specific phases win: same temperature, different season', () => {
    const walleye = Species.get('walleye');
    const spring = Species.phaseFor(walleye, 48, 'warming');
    const fall = Species.phaseFor(walleye, 48, 'cooling');
    assert.notEqual(spring.name, fall.name);
});

test('no water temperature, no phase', () => {
    assert.equal(Species.phaseFor(Species.get('walleye'), null, 'warming'), null);
});

test('spring phases only move forward: a cool July day is not the spawn again', () => {
    const bass = Species.get('largemouth-bass'); // Spawn 60-72°F and Post-spawn 68-78°F overlap
    assert.equal(Species.phaseFor(bass, 70, 'warming').name, 'Spawn');          // no history: first match
    assert.equal(Species.phaseFor(bass, 70, 'warming', false, 70).name, 'Spawn'); // first warm-up to 70
    assert.equal(Species.phaseFor(bass, 70, 'warming', false, 77).name, 'Post-spawn'); // already reached 77
    // a June cold snap below the spawn band after the spawn: nearest phase still ahead, not pre-spawn
    assert.notEqual(Species.phaseFor(bass, 58, 'warming', false, 76).name, 'Pre-spawn');
});

test('southern spawn date gate: no spawn phase in an early warm spell', () => {
    const bass = Species.get('largemouth-bass');
    const at = (iso, lat) => ({ date: new Date(`${iso}T18:00:00Z`), lat });
    assert.notEqual(Species.phaseFor(bass, 64, 'warming', false, null, at('2026-02-05', 33)).name, 'Spawn'); // too early at 33°N
    assert.equal(Species.phaseFor(bass, 64, 'warming', false, null, at('2026-03-20', 33)).name, 'Spawn');
    assert.equal(Species.phaseFor(bass, 64, 'warming', false, null, at('2026-02-05', 27)).name, 'Spawn');   // Florida: no gate
    const musky = Species.get('muskellunge');
    assert.notEqual(Species.phaseFor(musky, 52, 'warming', false, null, at('2026-03-01', 36)).name, 'Spawn'); // muskie: from Mar 15
});
