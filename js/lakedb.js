// LAGOS-US lake data: reads the binary tiles built by tools/build_lakes.py
// (format documented there) and finds the lake under a map pin.
const LakeDB = (() => {
    const BASE_URL = 'data/lakes/';
    const SHORE_TOLERANCE_M = 150; // a pin this close to a shoreline still counts as that lake
    const TYPE_SIZE = { I: 4, f: 4, H: 2, B: 1 };
    const NO_STRING = 0xFFFF;
    const NO_OUTLINE = 0xFFFFFFFF;

    const STATE_NAMES = {
        AL: 'Alabama', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
        DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', ID: 'Idaho', IL: 'Illinois',
        IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
        MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
        NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
        NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
        RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
        VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
    };

    let indexPromise = null;
    const tiles = new Map(); // tile key -> Promise<lake[]>

    function loadIndex() {
        if (!indexPromise) {
            indexPromise = fetch(`${BASE_URL}index.json`).then(res => {
                if (!res.ok) throw new Error(`Lake index HTTP ${res.status}`);
                return res.json();
            });
            indexPromise.catch(() => { indexPromise = null; }); // allow a retry later
        }
        return indexPromise;
    }

    function tileKey(lat, lon, degrees) {
        return `${Math.floor(lat / degrees) * degrees}_${Math.floor(lon / degrees) * degrees}`;
    }

    function readRecord(view, pos, layout, littleEndian = true) {
        const values = {};
        for (const { name, type } of layout) {
            switch (type) {
                case 'I': values[name] = view.getUint32(pos, littleEndian); break;
                case 'f': values[name] = view.getFloat32(pos, littleEndian); break;
                case 'H': values[name] = view.getUint16(pos, littleEndian); break;
                case 'B': values[name] = view.getUint8(pos); break;
                default: throw new Error(`Unknown field type ${type}`);
            }
            pos += TYPE_SIZE[type];
        }
        return values;
    }

    function readOutline(view, offset, scale) {
        const ringCount = view.getUint16(offset, true);
        let pos = offset + 2;
        const rings = [];
        for (let r = 0; r < ringCount; r++) {
            const count = view.getUint32(pos, true);
            let lat = view.getInt32(pos + 4, true);
            let lon = view.getInt32(pos + 8, true);
            pos += 12;
            const ring = [[lat / scale, lon / scale]];
            for (let i = 1; i < count; i++) {
                lat += view.getInt16(pos, true);
                lon += view.getInt16(pos + 2, true);
                pos += 4;
                ring.push([lat / scale, lon / scale]);
            }
            rings.push(ring);
        }
        return rings;
    }

    const finite = v => (Number.isFinite(v) ? v : null);

    function decodeTile(buffer, index) {
        const view = new DataView(buffer);
        const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
        if (magic !== index.format) throw new Error(`Unexpected lake tile format ${magic}`);
        const count = view.getUint16(6, true);
        const stringBytes = view.getUint32(8, true);
        const outlineBytes = view.getUint32(12, true);
        const strings = stringBytes ? new TextDecoder().decode(new Uint8Array(buffer, 16, stringBytes)).split('\0') : [];
        let pos = 16 + stringBytes + ((4 - (stringBytes % 4)) % 4);
        const outlineStart = pos + count * index.recordSize;
        const outlineView = new DataView(buffer, outlineStart, outlineBytes);
        const str = i => (i === NO_STRING ? null : strings[i]);

        const lakes = [];
        for (let i = 0; i < count; i++) {
            const r = readRecord(view, pos, index.record);
            pos += index.recordSize;
            const rings = r.outlineOffset === NO_OUTLINE ? [] : readOutline(outlineView, r.outlineOffset, index.coordScale);
            lakes.push({
                id: r.id,
                name: str(r.name),
                state: str(r.state),
                stateName: STATE_NAMES[str(r.state)] || str(r.state),
                county: str(r.county),
                lat: r.lat, lon: r.lon,
                elevationM: finite(r.elevationM),
                maxDepthM: finite(r.maxDepthM), meanDepthM: finite(r.meanDepthM),
                areaHa: finite(r.areaHa), perimeterM: finite(r.perimeterM),
                lengthM: finite(r.lengthM), widthM: finite(r.widthM), meanWidthM: finite(r.meanWidthM),
                shorelineDev: finite(r.shorelineDev),
                secchiM: finite(r.secchiM), chlaUgL: finite(r.chlaUgL), tpUgL: finite(r.tpUgL), tsi: finite(r.tsi),
                docMgL: finite(r.docMgL), colorPcu: finite(r.colorPcu),
                nSecchi: r.nSecchi === NO_STRING ? 0 : r.nSecchi,
                nChla: r.nChla === NO_STRING ? 0 : r.nChla,
                nTp: r.nTp === NO_STRING ? 0 : r.nTp,
                yearFirst: r.yearFirst === NO_STRING ? null : r.yearFirst,
                yearLast: r.yearLast === NO_STRING ? null : r.yearLast,
                reservoir: index.enums.reservoir[r.reservoir] || '',
                connectivity: index.enums.connectivity[r.connectivity] || '',
                glaciated: r.glaciated === 1,
                rings,
                bbox: bboxOf(rings),
            });
        }
        return lakes;
    }

    function bboxOf(rings) {
        if (!rings.length) return null;
        let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
        for (const ring of rings) {
            for (const [lat, lon] of ring) {
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
                if (lon < minLon) minLon = lon;
                if (lon > maxLon) maxLon = lon;
            }
        }
        return { minLat, maxLat, minLon, maxLon };
    }

    async function loadTile(key, index) {
        if (!index.tiles[key]) return [];
        if (!tiles.has(key)) {
            const promise = fetch(`${BASE_URL}${key}.bin`)
                .then(res => {
                    if (!res.ok) throw new Error(`Lake tile ${key} HTTP ${res.status}`);
                    return res.arrayBuffer();
                })
                .then(buffer => decodeTile(buffer, index));
            promise.catch(() => tiles.delete(key));
            tiles.set(key, promise);
        }
        return tiles.get(key);
    }

    // Even-odd rule across all rings, so islands count as "not in the lake"
    function pointInRings(lat, lon, rings) {
        let inside = false;
        for (const ring of rings) {
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const [lat1, lon1] = ring[i];
                const [lat2, lon2] = ring[j];
                if ((lat1 > lat) !== (lat2 > lat)) {
                    const crossLon = lon1 + (lat - lat1) * (lon2 - lon1) / (lat2 - lat1);
                    if (lon < crossLon) inside = !inside;
                }
            }
        }
        return inside;
    }

    // Distance in metres from a point to the nearest outline edge (flat-earth, fine at this scale)
    function distanceToRings(lat, lon, rings) {
        const mPerLat = 111320;
        const mPerLon = 111320 * Math.cos(lat * Math.PI / 180);
        let best = Infinity;
        for (const ring of rings) {
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                const ax = (ring[j][1] - lon) * mPerLon, ay = (ring[j][0] - lat) * mPerLat;
                const bx = (ring[i][1] - lon) * mPerLon, by = (ring[i][0] - lat) * mPerLat;
                const dx = bx - ax, dy = by - ay;
                const len2 = dx * dx + dy * dy;
                const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
                best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
            }
        }
        return best;
    }

    function inBbox(lat, lon, b, padDeg = 0) {
        return b && lat >= b.minLat - padDeg && lat <= b.maxLat + padDeg && lon >= b.minLon - padDeg && lon <= b.maxLon + padDeg;
    }

    /**
     * The lake under the pin: { lake, onShore } where onShore means the pin is just off
     * the outline (e.g. standing on the bank), or null when no LAGOS lake is there.
     * toleranceM: how far off the outline still counts (the app's naming looks wider).
     */
    async function lakeAt(lat, lon, toleranceM = SHORE_TOLERANCE_M) {
        const index = await loadIndex();
        const lakes = await loadTile(tileKey(lat, lon, index.tileDegrees), index);

        const containing = lakes.filter(l => inBbox(lat, lon, l.bbox) && pointInRings(lat, lon, l.rings));
        if (containing.length) {
            // A lake inside another lake's outline (rare) is the more specific match
            return { lake: containing.reduce((a, b) => (a.areaHa <= b.areaHa ? a : b)), onShore: false };
        }

        const padDeg = toleranceM / 111320 * 2;
        let nearest = null;
        for (const l of lakes) {
            if (!inBbox(lat, lon, l.bbox, padDeg)) continue;
            const d = distanceToRings(lat, lon, l.rings);
            if (d <= toleranceM && (!nearest || d < nearest.distanceM)) nearest = { lake: l, distanceM: d };
        }
        return nearest ? { lake: nearest.lake, onShore: true, distanceM: nearest.distanceM } : null;
    }

    return { lakeAt, pointInRings, distanceToRings, loadIndex };
})();
