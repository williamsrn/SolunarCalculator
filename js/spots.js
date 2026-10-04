// Saved fishing spots, kept in this browser's localStorage.
const Spots = (() => {
    const STORAGE_KEY = 'solunar.spots.v1';

    function list() {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
        } catch (e) {
            return [];
        }
    }

    function write(spots) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(spots));
            return true;
        } catch (e) {
            console.warn('Could not save spots', e);
            return false;
        }
    }

    function get(id) {
        return list().find(s => s.id === id) || null;
    }

    function add(spot) {
        const saved = { ...spot, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
        const spots = list();
        spots.push(saved);
        return write(spots) ? saved : null;
    }

    function update(id, changes) {
        write(list().map(s => (s.id === id ? { ...s, ...changes } : s)));
    }

    function remove(id) {
        write(list().filter(s => s.id !== id));
    }

    // --- Reading log (per spot) ---
    // Entry: { id, date: 'YYYY-MM-DD', time, surfaceF, profile: [{ depthFt, tempF, doMgL }],
    //          thermoclineFt, notes }
    function addReading(spotId, reading) {
        const spot = get(spotId);
        if (!spot) return null;
        const entry = { ...reading, id: Date.now().toString(36) };
        const log = [...(spot.log || []), entry].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
        update(spotId, { log });
        return entry;
    }

    function removeReading(spotId, readingId) {
        const spot = get(spotId);
        if (spot) update(spotId, { log: (spot.log || []).filter(r => r.id !== readingId) });
    }

    const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

    // Most recent reading on or before the date, within maxDays (optionally only ones with a field)
    function latestReading(spot, dateStr, maxDays, has = null) {
        const log = (spot && spot.log) || [];
        for (let i = log.length - 1; i >= 0; i--) {
            const r = log[i];
            const age = daysBetween(r.date, dateStr);
            if (age < 0) continue;
            if (age > maxDays) break;
            if (!has || has(r)) return { ...r, ageDays: age };
        }
        return null;
    }

    // 'warming' / 'cooling' from surface readings in the two weeks up to the date, or null
    function trend(spot, dateStr) {
        const recent = ((spot && spot.log) || []).filter(r => Number.isFinite(r.surfaceF)
            && daysBetween(r.date, dateStr) >= 0 && daysBetween(r.date, dateStr) <= 14);
        if (recent.length < 2) return null;
        const change = recent[recent.length - 1].surfaceF - recent[0].surfaceF;
        if (Math.abs(change) < 2) return null;
        return change > 0 ? 'warming' : 'cooling';
    }

    // --- Spots on the same lake ---
    const SMALL_LAKE_ACRES = 500;   // smaller lakes: one spot per lake unless you choose otherwise
    const NEAR_MILES = 0.5;         // bigger lakes: a spot this close counts as the same spot
    const ACRES_PER_HA = 2.47105;

    function milesBetween(lat1, lon1, lat2, lon2) {
        const rad = Math.PI / 180;
        const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
            + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
        return 3958.8 * 2 * Math.asin(Math.sqrt(a));
    }

    /**
     * An existing spot the new location probably duplicates, or null: the nearest saved
     * spot on the same lake (LAGOS id) when the lake is small (under 500 acres) or the spot
     * is within half a mile. When either lake isn't known (a pin off the lake data, or a
     * spot saved before lake ids were kept), any spot within a quarter mile.
     * Returns { spot, miles }.
     */
    function sameLakeSpot(lat, lon, lakeId, lakeAreaHa) {
        const small = lakeAreaHa != null && lakeAreaHa * ACRES_PER_HA < SMALL_LAKE_ACRES;
        let best = null;
        for (const spot of list()) {
            const miles = milesBetween(lat, lon, spot.lat, spot.lon);
            const known = lakeId != null && spot.lakeId != null;
            const match = known
                ? spot.lakeId === lakeId && (small || miles <= NEAR_MILES)
                : miles <= NEAR_MILES / 2;
            if (match && (!best || miles < best.miles)) best = { spot, miles };
        }
        return best;
    }

    return { list, get, add, update, remove, addReading, removeReading, latestReading, trend, sameLakeSpot, milesBetween };
})();
