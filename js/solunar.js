// Moon/sun event calculations. Pure functions: no DOM access. Scoring lives in scoring.js.
const Solunar = (() => {
    // Solunar windows, in minutes either side of the triggering event
    const MAJOR_HALF_WINDOW = 60;     // major periods run ~2 hours
    const MINOR_HALF_WINDOW = 30;     // minor periods run ~1 hour
    const TWILIGHT_HALF_WINDOW = 60;  // dawn/dusk activity around sunrise/sunset
    const MS_PER_MIN = 60 * 1000;
    const MOON_DEG_PER_DAY = 360 / 29.530589; // mean synodic motion, ~12.19°/day
    // Sun altitude (degrees) that starts each twilight in the morning and ends it at night
    const TWILIGHT_ALTITUDES = { civil: -6, nautical: -12, astronomical: -18 };
    const SUNRISE_ALTITUDE = -0.833; // sun's upper edge on the horizon, with refraction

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

        return { periods, sunrise, sunset, phase: describePhase(noon), sun: sunDetails(observer, day) };
    }

    // Sun's altitude in degrees (with atmospheric refraction) at an instant
    function sunAltitude(observer, date) {
        const equ = Astronomy.Equator('Sun', date, observer, true, true);
        return Astronomy.Horizon(date, observer, equ.ra, equ.dec, 'normal').altitude;
    }

    function findAltitude(observer, direction, altitude, dayStart, dayEnd) {
        const limitDays = (dayEnd - dayStart) / (24 * 60 * MS_PER_MIN);
        const time = Astronomy.SearchAltitude('Sun', observer, direction, dayStart, limitDays, altitude);
        return time && time.date < dayEnd ? time.date : null;
    }

    // Daylight in ms from the day's sunrise to the next sunset (which can fall after
    // midnight in far-north summers); with no sunrise or sunset it's all day or none
    function dayLength(observer, dayStart, dayEnd, noonTime) {
        const rise = findRiseSet('Sun', observer, +1, dayStart, dayEnd);
        if (rise) {
            const set = findRiseSet('Sun', observer, -1, rise, new Date(rise.getTime() + 24 * 60 * MS_PER_MIN));
            return set ? set - rise : 24 * 60 * MS_PER_MIN;
        }
        if (findRiseSet('Sun', observer, -1, dayStart, dayEnd)) return null; // last sunset before a polar night
        return sunAltitude(observer, noonTime) > 0 ? 24 * 60 * MS_PER_MIN : 0;
    }

    // Solar noon (time and height), day length and the change from yesterday, and the
    // three twilights. Dawn = morning start, dusk = evening end, null when it doesn't
    // happen that day. When neither happens, `all` says why: 'night' = the night never
    // gets darker than this twilight (it lasts all night), 'light' = the sun never gets
    // this low (too light), 'dark' = the sun never gets this high (too dark).
    function sunDetails(observer, day) {
        const { start, end } = day;
        const noonEvent = Astronomy.SearchHourAngle('Sun', observer, 0, start, +1);
        const solarNoon = noonEvent.time.date < end ? noonEvent.time.date : null;
        const noonTime = solarNoon || day.noon;
        const noonAltitude = sunAltitude(observer, noonTime);

        const DAY_MS = 24 * 60 * MS_PER_MIN;
        const length = dayLength(observer, start, end, noonTime);
        const yLength = dayLength(observer, new Date(start.getTime() - DAY_MS), start, new Date(noonTime.getTime() - DAY_MS));

        // Lowest the sun gets: about 12 hours from solar noon
        const lowAltitude = sunAltitude(observer, new Date(noonTime.getTime() + DAY_MS / 2));
        const twilight = {};
        let upper = SUNRISE_ALTITUDE; // each twilight runs from the level above it down to its own
        for (const [key, altitude] of Object.entries(TWILIGHT_ALTITUDES)) {
            const dawn = findAltitude(observer, +1, altitude, start, end);
            const dusk = findAltitude(observer, -1, altitude, start, end);
            let all = null;
            if (!dawn && !dusk) {
                if (noonAltitude < altitude) all = 'dark';
                else if (lowAltitude > altitude) all = lowAltitude < upper ? 'night' : 'light';
            }
            twilight[key] = { dawn, dusk, all };
            upper = altitude;
        }
        return {
            solarNoon,
            noonAltitude: solarNoon ? noonAltitude : null,
            dayLengthMs: length,
            dayLengthChangeMs: length != null && yLength != null ? length - yLength : null,
            twilight,
        };
    }

    // The sun's height in degrees at a place and time (for the light factor)
    function sunHeight(lat, lon, date) {
        return sunAltitude(new Astronomy.Observer(lat, lon, 0), date);
    }

    // Moonlight at a place and time, 0-1: 0 with the moon below the horizon; a full moon
    // MOON_FULL_ALT or more above it gives 1. Brightness falls much faster than the lit
    // fraction (a quarter moon gives about a tenth of full moonlight), hence the power.
    const MOON_BRIGHTNESS_POWER = 3.3, MOON_FULL_ALT = 30;
    function moonLight(lat, lon, date) {
        const observer = new Astronomy.Observer(lat, lon, 0);
        const equ = Astronomy.Equator('Moon', date, observer, true, true);
        const altitude = Astronomy.Horizon(date, observer, equ.ra, equ.dec, 'normal').altitude;
        if (altitude <= 0) return 0;
        const lit = Astronomy.Illumination('Moon', date).phase_fraction;
        const height = Math.min(Math.sin(altitude * Math.PI / 180) / Math.sin(MOON_FULL_ALT * Math.PI / 180), 1);
        return Math.pow(lit, MOON_BRIGHTNESS_POWER) * height;
    }

    return { PERIODS, computeDay, sunHeight, moonLight };
})();
