// Moon/sun event calculations. Pure functions: no DOM access. Scoring lives in scoring.js.
const Solunar = (() => {
    // Solunar windows, in minutes either side of the triggering event
    const MAJOR_HALF_WINDOW = 60;     // major periods run ~2 hours
    const MINOR_HALF_WINDOW = 30;     // minor periods run ~1 hour
    const TWILIGHT_HALF_WINDOW = 60;  // dawn/dusk activity around sunrise/sunset
    const MS_PER_MIN = 60 * 1000;
    const MOON_DEG_PER_DAY = 360 / 29.530589; // mean synodic motion, ~12.19°/day

    const PHASE_NAMES = [
        'New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
        'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'
    ];

    const PERIODS = {
        zenith:   { name: 'Zenith',   major: true },
        nadir:    { name: 'Nadir',    major: true },
        moonrise: { name: 'Moonrise', major: false },
        moonset:  { name: 'Moonset',  major: false },
    };

    // A lunar day is ~24h50m, so each moon event happens at most once per
    // calendar day and occasionally not at all.
    function findTransit(observer, hourAngle, dayStart, dayEnd) {
        const event = Astronomy.SearchHourAngle('Moon', observer, hourAngle, dayStart, +1);
        return event.time.date < dayEnd ? event.time.date : null;
    }

    function findRiseSet(body, observer, direction, dayStart, dayEnd) {
        const limitDays = (dayEnd - dayStart) / (24 * 60 * MS_PER_MIN);
        const time = Astronomy.SearchRiseSet(body, observer, direction, dayStart, limitDays);
        return time && time.date < dayEnd ? time.date : null;
    }

    function makeWindow(center, halfMinutes) {
        if (!center) return null;
        const half = halfMinutes * MS_PER_MIN;
        return { center, start: new Date(center.getTime() - half), end: new Date(center.getTime() + half) };
    }

    function overlaps(a, b) {
        return a.start < b.end && b.start < a.end;
    }

    // Days to/from new and full moon are signed: negative = still ahead, positive = past
    function describePhase(date) {
        const angle = Astronomy.MoonPhase(date); // 0 new, 90 first quarter, 180 full, 270 last quarter
        const fraction = Astronomy.Illumination('Moon', date).phase_fraction;
        return {
            angle,
            name: PHASE_NAMES[Math.round(angle / 45) % 8],
            illumination: Math.round(fraction * 100),
            waxing: angle < 180,
            daysFromNew: (angle < 180 ? angle : angle - 360) / MOON_DEG_PER_DAY,
            daysFromFull: (angle - 180) / MOON_DEG_PER_DAY,
        };
    }

    // Everything the app shows for one calendar day at one location
    function computeDay(lat, lon, day) {
        // Defaulting elevation to 0 as it has minimal impact on major transits
        const observer = new Astronomy.Observer(lat, lon, 0);
        const { start, end, noon } = day;

        const events = {
            zenith:   findTransit(observer, 0, start, end),
            nadir:    findTransit(observer, 12, start, end),
            moonrise: findRiseSet('Moon', observer, +1, start, end),
            moonset:  findRiseSet('Moon', observer, -1, start, end),
        };
        const sunrise = findRiseSet('Sun', observer, +1, start, end);
        const sunset = findRiseSet('Sun', observer, -1, start, end);

        const twilights = [
            { label: 'sunrise', window: makeWindow(sunrise, TWILIGHT_HALF_WINDOW) },
            { label: 'sunset', window: makeWindow(sunset, TWILIGHT_HALF_WINDOW) },
        ].filter(t => t.window);

        const periods = {};
        for (const [key, def] of Object.entries(PERIODS)) {
            const win = makeWindow(events[key], def.major ? MAJOR_HALF_WINDOW : MINOR_HALF_WINDOW);
            const aligned = win ? twilights.find(t => overlaps(win, t.window)) : null;
            periods[key] = { ...def, window: win, alignedWith: aligned ? aligned.label : null };
        }

        return { periods, sunrise, sunset, phase: describePhase(noon) };
    }

    return { PERIODS, computeDay };
})();
