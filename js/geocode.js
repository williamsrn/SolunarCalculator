// Place search and reverse lookup via OpenStreetMap Nominatim, plus the Overpass API
// to find which lake a point is in. Nominatim's usage policy allows at most one
// request per second.
const Geocode = (() => {
    const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
    const MIN_INTERVAL_MS = 1100;
    const WATER_CATEGORIES = new Set(['water', 'waterway']);
    const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
    // Overpass is often overloaded (it timed out on every call on 2026-10-08); it runs at the
    // same time as Nominatim, and its answer is used only if it comes within this time
    const OVERPASS_TIMEOUT_MS = 2000;
    const NOMINATIM_TIMEOUT_MS = 8000;
    const M_PER_DEG_LAT = 110540;
    const M_PER_DEG_LON = 111320;

    let nextSlot = 0;

    async function request(path, params) {
        const wait = nextSlot - Date.now();
        nextSlot = Math.max(nextSlot, Date.now()) + MIN_INTERVAL_MS;
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));

        // A stalled request (phones on weak signal) gives up instead of leaving the lookup hanging
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), NOMINATIM_TIMEOUT_MS);
        try {
            const res = await fetch(`${NOMINATIM_URL}/${path}?${new URLSearchParams({ format: 'jsonv2', ...params })}`, { signal: controller.signal });
            if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
            return await res.json();
        } finally {
            clearTimeout(timer);
        }
    }

    function regionOf(result) {
        const address = result.address || {};
        return address.state || address.province || address.region || address.country || '';
    }

    function toPlace(result) {
        return {
            name: result.name || result.display_name.split(',')[0],
            region: regionOf(result),
            lat: Number(result.lat),
            lon: Number(result.lon),
            displayName: result.display_name,
            isWater: WATER_CATEGORIES.has(result.category),
        };
    }

    // Lake names that differ from the lake data (data/lake_names.json, keyed by LAGOS id)
    let namesPromise = null;
    function lakeNames() {
        if (!namesPromise) {
            namesPromise = fetch('data/lake_names.json')
                .then(res => (res.ok ? res.json() : {}))
                .catch(e => {
                    console.warn('Lake names unavailable', e);
                    return {};
                });
        }
        return namesPromise;
    }

    // The name to show for a LAGOS lake, and a note about it ('' when none)
    async function lakeLabel(lake) {
        const entry = (await lakeNames())[lake.id];
        return { name: (entry && entry.name) || lake.name, note: (entry && entry.note) || '' };
    }

    const words = text => ` ${String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

    // Lakes from lake_names.json whose name or other names are in the query. withState: the
    // query also names the lake's state, so it's surely the one meant.
    async function nameMatches(query) {
        const q = words(query);
        const matches = [];
        for (const [id, entry] of Object.entries(await lakeNames())) {
            if (id.startsWith('_') || entry.lat == null) continue;
            const names = [entry.name, ...(entry.aka || [])];
            if (!names.some(n => q.includes(words(n)))) continue;
            const withState = [entry.state, entry.stateAbbr].some(s => s && q.includes(words(s)));
            matches.push({
                withState,
                place: {
                    name: entry.name, region: entry.state || '', lat: entry.lat, lon: entry.lon,
                    displayName: `${entry.name}, ${entry.state} (lake)`, isWater: true,
                },
            });
        }
        return matches;
    }

    async function search(query) {
        // A lake people call by another name (e.g. "Lake Geneva, WI" for Geneva Lake) comes
        // first; with its state named, it's the only result
        const matches = await nameMatches(query);
        if (matches.some(m => m.withState)) return matches.filter(m => m.withState).map(m => m.place);
        const results = await request('search', { q: query, limit: 5, addressdetails: 1 });
        return [...matches.map(m => m.place), ...results.map(toPlace)];
    }

    // Name of the lake/reservoir polygon containing the point, via the Overpass API.
    // (Nominatim's reverse lookup favors nearby rivers over a big lake around the point.)
    async function waterBodyAt(lat, lon) {
        const query = `[out:json][timeout:5];is_in(${lat.toFixed(6)},${lon.toFixed(6)})->.a;area.a[natural=water][name];out tags;`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
        try {
            const res = await fetch(OVERPASS_URL, { method: 'POST', body: new URLSearchParams({ data: query }), signal: controller.signal });
            if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
            const areas = (await res.json()).elements || [];
            // Prefer a lake/reservoir over e.g. a named river polygon passing through it
            const best = areas.find(a => ['lake', 'reservoir', 'pond'].includes(a.tags.water)) || areas[0];
            return best ? best.tags.name : null;
        } finally {
            clearTimeout(timer);
        }
    }

    // Meters from the point to a GeoJSON shape (Point, LineString, Polygon or their Multi
    // forms); 0 inside a polygon. Flat-earth math around the point: fine at these distances.
    function distanceToShape(lat, lon, geo) {
        const kx = M_PER_DEG_LON * Math.cos(lat * Math.PI / 180);
        const xy = ([x, y]) => [(x - lon) * kx, (y - lat) * M_PER_DEG_LAT]; // GeoJSON is [lon, lat]
        const toSegment = (a, b) => {
            const [ax, ay] = xy(a), [bx, by] = xy(b);
            const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
            const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
            return Math.hypot(ax + t * dx, ay + t * dy);
        };
        const toLine = line => line.length === 1 ? Math.hypot(...xy(line[0]))
            : Math.min(...line.slice(1).map((p, i) => toSegment(line[i], p)));
        const inside = ring => { // the point (origin) inside the ring: ray casting
            let hit = false;
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [xi, yi] = xy(ring[i]), [xj, yj] = xy(ring[j]);
                if ((yi > 0) !== (yj > 0) && 0 < (xj - xi) * (0 - yi) / (yj - yi) + xi) hit = !hit;
            }
            return hit;
        };
        const toPolygon = rings => (inside(rings[0]) && !rings.slice(1).some(inside) ? 0 : Math.min(...rings.map(toLine)));
        switch (geo && geo.type) {
            case 'Point': return toLine([geo.coordinates]);
            case 'LineString': return toLine(geo.coordinates);
            case 'MultiLineString': return Math.min(...geo.coordinates.map(toLine));
            case 'Polygon': return toPolygon(geo.coordinates);
            case 'MultiPolygon': return Math.min(...geo.coordinates.map(toPolygon));
            default: return null;
        }
    }

    // Names a coordinate, preferring the water body it is on: { name, region, lat, lon,
    // isWater, distanceM }, distanceM being how far the named water is from the point (0 in a
    // lake or pond, null when the name isn't water). Overpass (the lake the point is in) and
    // Nominatim (the nearest natural feature, with its shape) are asked at the same time.
    async function reverse(lat, lon) {
        const coords = { lat: lat.toFixed(6), lon: lon.toFixed(6), zoom: 14, addressdetails: 1 };
        const lakeP = waterBodyAt(lat, lon).catch(e => {
            console.warn('Overpass lookup failed', e);
            return null;
        });
        let natural = null;
        try {
            natural = await request('reverse', { ...coords, layer: 'natural', polygon_geojson: 1 });
        } catch (e) {
            console.warn('Nominatim lookup failed', e);
        }
        const water = natural && !natural.error && natural.name && WATER_CATEGORIES.has(natural.category) ? natural : null;
        let waterM = null;
        if (water) {
            const d = distanceToShape(lat, lon, water.geojson);
            waterM = d != null ? d : distanceToShape(lat, lon, { type: 'Point', coordinates: [Number(water.lon), Number(water.lat)] });
        }
        // Already in the water Nominatim found: no need to wait for Overpass
        const lakeName = waterM === 0 ? null : await lakeP;
        const region = natural && !natural.error ? regionOf(natural) : '';

        if (lakeName) return { name: lakeName, region, lat, lon, isWater: true, distanceM: 0 };
        if (water) return { ...toPlace(water), distanceM: waterM };
        // Not on or near named water: the town or road
        const place = await request('reverse', coords);
        return place && !place.error ? { ...toPlace(place), distanceM: null } : null;
    }

    return { search, reverse, lakeLabel };
})();
