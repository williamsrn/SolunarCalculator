import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../data/references.json', import.meta.url), 'utf8'));

test('references.json has topics and types', () => {
    assert.ok(data.generated);
    assert.ok(data.topics.length > 0);
    assert.ok(data.types.length > 0);
    for (const t of [...data.topics, ...data.types]) {
        assert.ok(t.id && t.name, `topic/type needs id and name: ${JSON.stringify(t)}`);
    }
    assert.equal(new Set(data.topics.map(t => t.id)).size, data.topics.length);
    assert.equal(new Set(data.types.map(t => t.id)).size, data.types.length);
});

test('references.json is the real list, not the sample', () => {
    assert.ok(!data.sample);
    assert.ok(data.sources.length > 100);
});

test('every source has a citation, a known type, a known topic and a URL or null', () => {
    const topics = new Set(data.topics.map(t => t.id));
    const types = new Set(data.types.map(t => t.id));
    for (const s of data.sources) {
        assert.ok(typeof s.citation === 'string' && s.citation.trim().length > 0, 'citation');
        assert.ok(types.has(s.type), `unknown type ${s.type} in "${s.citation}"`);
        assert.ok(Array.isArray(s.topics) && s.topics.length > 0, `no topics: "${s.citation}"`);
        for (const t of s.topics) assert.ok(topics.has(t), `unknown topic ${t} in "${s.citation}"`);
        assert.ok(s.url === null || /^https?:\/\//.test(s.url), `bad url ${s.url}`);
        assert.ok(s.year === null || Number.isInteger(s.year), `bad year in "${s.citation}"`);
    }
});
