// Hour-by-hour bite chart: an SVG bar per clock hour (Scoring.scoreHours), with night
// shading, the solunar period windows underneath, and a "now" line on today's date.
// Tapping or hovering a bar shows that hour's score and main reasons.
const BiteChart = (() => {
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const H = 150;               // drawn at the container's real width, so text stays readable
    const LEFT = 22, RIGHT = 4, TOP = 8;
    const PLOT_BOTTOM = 104;     // bars stand on this line
    const BAND_Y = 108, BAND_H = 6;
    const LABEL_Y = 132;
    const GRID = [2.5, 5, 7.5, 10];
    const CLASS_BY_LABEL = {
        POOR: 'bar-poor', FAIR: 'bar-fair', GOOD: 'bar-good', 'VERY GOOD': 'bar-verygood', EXCELLENT: 'bar-excellent',
    };

    function el(name, attrs = {}, text) {
        const node = document.createElementNS(SVG_NS, name);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        if (text != null) node.textContent = text;
        return node;
    }

    function hourLabel(date, tz) {
        return date.toLocaleTimeString('en-US', { hour: 'numeric', timeZone: tz }).replace(' ', '').replace('M', '').toLowerCase();
    }

    function hourText(date, tz) {
        return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz });
    }

    // Main reasons for one hour: the biggest effects first, notes last
    function reasons(hour) {
        const order = { veto: 0, down: 1, up: 1, info: 2 };
        return [...hour.factors]
            .filter(f => f.kind !== 'info')
            .sort((a, b) => order[a.kind] - order[b.kind] || Math.abs(b.mult - 1) - Math.abs(a.mult - 1))
            .slice(0, 3);
    }

    /**
     * els: { root, best, plot, detail }
     * data: { hours, best (Scoring.scoreHours), periods (Solunar periods), tz, now (Date | null) }
     */
    function render(els, data) {
        const { hours, periods, tz, now } = data;
        if (!hours || !hours.length) {
            els.root.hidden = true;
            return;
        }
        els.root.hidden = false;
        last = { els, data };
        const W = Math.max(280, Math.round(els.plot.clientWidth || 480));

        const t0 = hours[0].start.getTime();
        const t1 = hours[hours.length - 1].end.getTime();
        const plotW = W - LEFT - RIGHT;
        const xAt = t => LEFT + plotW * (t - t0) / (t1 - t0);
        const yAt = score => PLOT_BOTTOM - (PLOT_BOTTOM - TOP) * score / 10;
        const barW = plotW / hours.length;

        const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bite-svg', role: 'img',
            'aria-label': 'Bite rating for each hour of the day' });

        // Night shading
        for (const h of hours) {
            if (!h.isDay) svg.append(el('rect', { x: xAt(h.start), y: TOP, width: barW, height: PLOT_BOTTOM - TOP, class: 'night' }));
        }
        // Score grid
        for (const g of GRID) {
            svg.append(el('line', { x1: LEFT, x2: W - RIGHT, y1: yAt(g), y2: yAt(g), class: g === 5 ? 'grid grid-good' : 'grid' }));
            if (g % 5 === 0) svg.append(el('text', { x: LEFT - 4, y: yAt(g) + 3, class: 'axis axis-y' }, g));
        }

        // Bars, each with a full-height hit area for tapping
        const bars = hours.map((h, i) => {
            const x = xAt(h.start) + 1;
            const w = Math.max(barW - 2, 1);
            const shown = h.vetoed ? 1 : h.score; // ruled-out hours score 0 but keep a short red bar
            const bar = el('rect', { x, y: yAt(shown), width: w, height: PLOT_BOTTOM - yAt(shown), rx: 1.5,
                class: `bar ${h.vetoed ? 'bar-veto' : CLASS_BY_LABEL[h.label]}` });
            const hit = el('rect', { x: xAt(h.start), y: TOP, width: barW, height: BAND_Y + BAND_H - TOP, class: 'hit' });
            hit.addEventListener('mouseenter', () => select(i));
            hit.addEventListener('click', () => select(i));
            svg.append(bar, hit);
            return bar;
        });

        // Solunar period windows under the bars
        for (const period of Object.values(periods)) {
            const w = period.window;
            if (!w) continue;
            const a = Math.max(w.start.getTime(), t0), b = Math.min(w.end.getTime(), t1);
            if (b <= a) continue;
            svg.append(el('rect', { x: xAt(a), y: BAND_Y, width: xAt(b) - xAt(a), height: BAND_H, rx: 2,
                class: period.major ? 'band band-major' : 'band band-minor' }));
        }

        // Hour labels every 3 hours (by the local clock, so DST days still line up)
        for (const h of hours) {
            const hr = TimeZone.zonedParts(h.start, tz).hour;
            if (hr % 3 === 0) {
                svg.append(el('text', { x: xAt(h.start), y: LABEL_Y, class: 'axis axis-x' }, hourLabel(h.start, tz)));
            }
        }

        // Now line
        let nowIndex = -1;
        if (now && now.getTime() >= t0 && now.getTime() < t1) {
            const x = xAt(now.getTime());
            svg.append(el('line', { x1: x, x2: x, y1: TOP - 4, y2: BAND_Y + BAND_H, class: 'now' }));
            nowIndex = hours.findIndex(h => now >= h.start && now < h.end);
        }
        els.plot.replaceChildren(svg);

        // Best stretches
        const range = r => `${hourLabel(r.start, tz)}–${hourLabel(r.end, tz)}`;
        els.best.textContent = data.best && data.best.length
            ? `Best hours: ${data.best.map(range).join(', ')}`
            : 'No standout hours today';

        function select(i) {
            const h = hours[i];
            bars.forEach((b, j) => b.classList.toggle('selected', j === i));
            const head = `${hourText(h.start, tz)} – ${hourText(h.end, tz)}: ${h.score.toFixed(1)} ${h.vetoed ? '(ruled out)' : h.label}`;
            const parts = [h.source || (h.isDay ? 'Between solunar periods' : 'Night, between solunar periods')];
            for (const f of reasons(h)) parts.push(f.text);
            els.detail.replaceChildren();
            const strong = document.createElement('strong');
            strong.textContent = head;
            els.detail.append(strong, document.createTextNode(` · ${parts.join(' · ')}`));
        }

        // Start on the current hour today, otherwise the best hour
        const bestIndex = hours.reduce((bi, h, i) => (h.score > hours[bi].score ? i : bi), 0);
        select(nowIndex >= 0 ? nowIndex : bestIndex);
    }

    // Redraw at the new width when the window is resized
    let last = null, resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (last && !last.els.root.hidden) render(last.els, last.data); }, 150);
    });

    return { render };
})();
