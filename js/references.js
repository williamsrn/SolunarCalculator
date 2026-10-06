// References page: lists data/references.json (built by tools/build_references.py from the
// research source inventory) by topic, with a search box and source-type filters.
//
// data/references.json:
//   { generated, topics: [{ id, name, about }], types: [{ id, name }],
//     sources: [{ citation, url, type, topics: [topic ids], year }] }
document.addEventListener('DOMContentLoaded', async () => {
    const $ = id => document.getElementById(id);
    let data;
    try {
        const res = await fetch('data/references.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
    } catch (e) {
        $('ref-summary').textContent = `The reference list couldn't be loaded (${e.message}).`;
        return;
    }

    const typeName = Object.fromEntries(data.types.map(t => [t.id, t.name]));
    const active = new Set(data.types.map(t => t.id));
    const countByType = {};
    for (const s of data.sources) countByType[s.type] = (countByType[s.type] || 0) + 1;

    // Type filter chips
    $('ref-types').replaceChildren(...data.types.filter(t => countByType[t.id]).map(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ref-chip';
        b.setAttribute('aria-pressed', 'true');
        b.textContent = `${t.name} (${countByType[t.id].toLocaleString()})`;
        b.addEventListener('click', () => {
            if (active.has(t.id)) active.delete(t.id); else active.add(t.id);
            b.setAttribute('aria-pressed', active.has(t.id));
            render();
        });
        return b;
    }));

    const words = text => text.toLowerCase().split(/\s+/).filter(Boolean);
    let timer = null;
    $('ref-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 150); });

    function entry(s) {
        const li = document.createElement('li');
        li.className = 'ref-item';
        const badge = document.createElement('span');
        badge.className = `ref-type ref-type-${s.type}`;
        badge.textContent = typeName[s.type] || s.type;
        const text = document.createElement('span');
        text.className = 'ref-citation';
        text.textContent = `${s.citation} `;
        li.append(badge, text);
        if (s.url) {
            const a = document.createElement('a');
            a.href = s.url;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = 'link ↗';
            li.append(a);
        }
        return li;
    }

    function render() {
        const query = words($('ref-search').value);
        const matches = s => active.has(s.type)
            && query.every(w => (s.citation + ' ' + (s.url || '')).toLowerCase().includes(w));
        let shown = 0;
        const sections = data.topics.map(topic => {
            const list = data.sources.filter(s => s.topics.includes(topic.id) && matches(s))
                .sort((a, b) => a.citation.localeCompare(b.citation));
            if (!list.length) return null;
            shown += list.length;
            const details = document.createElement('details');
            details.className = 'card ref-topic';
            details.open = query.length > 0 || data.topics.length <= 3;
            const summary = document.createElement('summary');
            summary.innerHTML = `<span class="ref-topic-name"></span> <span class="ref-count"></span>`;
            summary.querySelector('.ref-topic-name').textContent = topic.name;
            summary.querySelector('.ref-count').textContent = `${list.length.toLocaleString()} source${list.length === 1 ? '' : 's'}`;
            details.append(summary);
            if (topic.about) {
                const p = document.createElement('p');
                p.className = 'fine-print';
                p.textContent = topic.about;
                details.append(p);
            }
            const ul = document.createElement('ul');
            ul.className = 'ref-list';
            ul.append(...list.map(entry));
            details.append(ul);
            return details;
        }).filter(Boolean);
        $('ref-topics').replaceChildren(...sections);
        $('ref-empty').hidden = shown > 0;
        const total = data.sources.length;
        $('ref-summary').textContent = `${total.toLocaleString()} unique sources${data.generated ? `, compiled ${data.generated}` : ''}`
            + (query.length || active.size < data.types.length ? ` · ${shown.toLocaleString()} listed by the current search and filters` : '')
            + (data.sample ? ' · SAMPLE DATA: the full list is still being compiled' : '');
    }
    render();
});
