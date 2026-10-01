// Time zone helpers built on Intl, so any IANA zone can be used regardless of
// the browser's own zone.
const TimeZone = (() => {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const partsFormatters = {}; // Intl formatter cache, keyed by time zone

    // Wall-clock fields of an instant as seen in the given IANA time zone
    function zonedParts(date, tz) {
        if (!partsFormatters[tz]) {
            partsFormatters[tz] = new Intl.DateTimeFormat('en-US', {
                timeZone: tz, hourCycle: 'h23',
                year: 'numeric', month: '2-digit', day: '2-digit',
                hour: '2-digit', minute: '2-digit', second: '2-digit'
            });
        }
        const parts = {};
        for (const p of partsFormatters[tz].formatToParts(date)) parts[p.type] = Number(p.value);
        return parts;
    }

    // Milliseconds the zone is ahead of UTC at the given instant
    function offset(date, tz) {
        const p = zonedParts(date, tz);
        const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
    }

    // The instant when the clock in `tz` reads the given date and hour.
    // Two passes settle the offset correctly across DST transitions.
    function zonedTime(year, month, day, hour, tz) {
        const wall = Date.UTC(year, month - 1, day, hour);
        let t = wall - offset(new Date(wall), tz);
        t = wall - offset(new Date(t), tz);
        return new Date(t);
    }

    function isoDate(year, month, day) {
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }

    function todayIn(tz) {
        const p = zonedParts(new Date(), tz);
        return isoDate(p.year, p.month, p.day);
    }

    // Start, end and noon of a YYYY-MM-DD calendar day in `tz`
    function dayBounds(dateStr, tz) {
        const [y, m, d] = dateStr.split('-').map(Number);
        return {
            year: y, month: m, day: d,
            start: zonedTime(y, m, d, 0, tz),
            end: zonedTime(y, m, d + 1, 0, tz),
            noon: zonedTime(y, m, d, 12, tz),
        };
    }

    function lookup(lat, lon) {
        try {
            return tzlookup(lat, lon);
        } catch (e) {
            console.warn('Time zone lookup failed, using browser time zone', e);
            return browserTz;
        }
    }

    function abbreviation(date, tz) {
        const part = new Intl.DateTimeFormat([], { timeZone: tz, timeZoneName: 'short' })
            .formatToParts(date)
            .find(p => p.type === 'timeZoneName');
        return part ? part.value : '';
    }

    function formatTime(date, tz) {
        if (!date) return '--:--';
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: tz });
    }

    function hourOf(date, tz) {
        const p = zonedParts(date, tz);
        return p.hour + p.minute / 60;
    }

    return { browserTz, zonedParts, zonedTime, isoDate, todayIn, dayBounds, lookup, abbreviation, formatTime, hourOf };
})();
