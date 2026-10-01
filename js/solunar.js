// Moon/sun event calculations and the day rating. Pure functions: no DOM access.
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
    const RATING_LABELS = ['POOR', 'FAIR', 'GOOD', 'VERY GOOD', 'EXCELLENT'];
    const MAX_RATING = RATING_LABELS.length - 1;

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

    function describePhase(date) {
        const angle = Astronomy.MoonPhase(date); // 0 new, 90 first quarter, 180 full, 270 last quarter
        const fraction = Astronomy.Illumination('Moon', date).phase_fraction;
        const fromSyzygy = Math.min(angle % 180, 180 - (angle % 180));
        return {
            angle,
            name: PHASE_NAMES[Math.round(angle / 45) % 8],
            illumination: Math.round(fraction * 100),
            waxing: angle < 180,
            nearest: angle < 90 || angle >= 270 ? 'New moon' : 'Full moon',
            daysFromSyzygy: fromSyzygy / MOON_DEG_PER_DAY,
        };
    }

    // Scores the day 0-4: up to 2 for proximity to a new/full moon, plus 1 each
    // when a major or minor period lines up with sunrise/sunset.
    function rateDay(phase, alignments) {
        let score = 0;
        const notes = [];

        if (phase.daysFromSyzygy <= 1) {
            score += 2;
            notes.push(`${phase.nearest} within 1 day`);
        } else if (phase.daysFromSyzygy <= 3) {
            score += 1;
            notes.push(`${phase.nearest} within 3 days`);
        }

        for (const major of [true, false]) {
            const matches = alignments.filter(a => PERIODS[a.key].major === major);
            if (matches.length) score += 1;
            for (const a of matches) notes.push(`${PERIODS[a.key].name} period aligns with ${a.twilight}`);
        }

        score = Math.min(score, MAX_RATING);
        return { score, max: MAX_RATING, label: RATING_LABELS[score], notes };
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
        const alignments = [];
        for (const [key, def] of Object.entries(PERIODS)) {
            const win = makeWindow(events[key], def.major ? MAJOR_HALF_WINDOW : MINOR_HALF_WINDOW);
            const aligned = win ? twilights.find(t => overlaps(win, t.window)) : null;
            periods[key] = { ...def, window: win, alignedWith: aligned ? aligned.label : null };
            if (aligned) alignments.push({ key, twilight: aligned.label });
        }

        const phase = describePhase(noon);
        return { periods, sunrise, sunset, phase, rating: rateDay(phase, alignments) };
    }

    return { PERIODS, computeDay };
})();
