document.addEventListener('DOMContentLoaded', () => {
    // --- Config ---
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

    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;

    // --- DOM Elements ---
    const btnGeolocate = document.getElementById('btn-geolocate');
    const inputCity = document.getElementById('input-city');
    const btnSearchCity = document.getElementById('btn-search-city');
    const searchResults = document.getElementById('search-results');
    const inputManualLat = document.getElementById('input-manual-lat');
    const inputManualLon = document.getElementById('input-manual-lon');
    const btnApplyManual = document.getElementById('btn-apply-manual');
    const inputDate = document.getElementById('input-date');
    const errorMsg = document.getElementById('error-message');

    // Display Elements
    const valLat = document.getElementById('val-lat');
    const valLon = document.getElementById('val-lon');
    const valLocName = document.getElementById('val-loc-name');
    const valTz = document.getElementById('val-tz');

    const valRating = document.getElementById('val-rating');
    const valRatingLabel = document.getElementById('val-rating-label');
    const valRatingNotes = document.getElementById('val-rating-notes');

    const valSunrise = document.getElementById('val-sunrise');
    const valSunset = document.getElementById('val-sunset');

    const valPhaseName = document.getElementById('val-phase-name');
    const valPhase = document.getElementById('val-phase');

    const PERIODS = {
        zenith:   { name: 'Zenith',   major: true },
        nadir:    { name: 'Nadir',    major: true },
        moonrise: { name: 'Moonrise', major: false },
        moonset:  { name: 'Moonset',  major: false },
    };
    for (const [key, period] of Object.entries(PERIODS)) {
        period.valueEl = document.getElementById(`val-${key}`);
        period.windowEl = document.getElementById(`win-${key}`);
        period.badgeEl = document.getElementById(`badge-${key}`);
    }

    // --- State ---
    let currentLat = null;
    let currentLon = null;
    let currentTz = browserTz;
    let dateTouched = false; // once the user picks a date, stop auto-setting it to "today"
    const partsFormatters = {}; // Intl formatter cache, keyed by time zone

    inputDate.value = todayIn(currentTz);

    // --- Time Zone Helpers ---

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
    function tzOffset(date, tz) {
        const p = zonedParts(date, tz);
        const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
    }

    // The instant when the clock in `tz` reads the given date and hour.
    // Two passes settle the offset correctly across DST transitions.
    function zonedTime(year, month, day, hour, tz) {
        const wall = Date.UTC(year, month - 1, day, hour);
        let t = wall - tzOffset(new Date(wall), tz);
        t = wall - tzOffset(new Date(t), tz);
        return new Date(t);
    }

    function todayIn(tz) {
        const p = zonedParts(new Date(), tz);
        return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
    }

    function lookupTimeZone(lat, lon) {
        try {
            return tzlookup(lat, lon);
        } catch (e) {
            console.warn('Time zone lookup failed, using browser time zone', e);
            return browserTz;
        }
    }

    function tzAbbreviation(date, tz) {
        const part = new Intl.DateTimeFormat([], { timeZone: tz, timeZoneName: 'short' })
            .formatToParts(date)
            .find(p => p.type === 'timeZoneName');
        return part ? part.value : '';
    }

    // --- Core Astronomy Logic ---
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
        return { start: new Date(center.getTime() - half), end: new Date(center.getTime() + half) };
    }

    function overlaps(a, b) {
        return a.start < b.end && b.start < a.end;
    }

    function describePhase(date) {
        const angle = Astronomy.MoonPhase(date); // 0 new, 90 first quarter, 180 full, 270 last quarter
        const fraction = Astronomy.Illumination('Moon', date).phase_fraction;
        const fromSyzygy = Math.min(angle % 180, 180 - (angle % 180));
        return {
            name: PHASE_NAMES[Math.round(angle / 45) % 8],
            illumination: Math.round(fraction * 100),
            waxing: angle < 180,
            nearest: angle < 90 || angle >= 270 ? 'New moon' : 'Full moon',
            daysFromSyzygy: fromSyzygy / MOON_DEG_PER_DAY,
        };
    }

    function calculateSolunar() {
        if (currentLat === null || currentLon === null || !inputDate.value) return;

        try {
            // The selected date is interpreted as a calendar day at the target location
            const [y, m, d] = inputDate.value.split('-').map(Number);
            const dayStart = zonedTime(y, m, d, 0, currentTz);
            const dayEnd = zonedTime(y, m, d + 1, 0, currentTz);
            const noon = zonedTime(y, m, d, 12, currentTz);
            // Defaulting elevation to 0 as it has minimal impact on major transits
            const observer = new Astronomy.Observer(currentLat, currentLon, 0);

            const events = {
                zenith:   findTransit(observer, 0, dayStart, dayEnd),
                nadir:    findTransit(observer, 12, dayStart, dayEnd),
                moonrise: findRiseSet('Moon', observer, +1, dayStart, dayEnd),
                moonset:  findRiseSet('Moon', observer, -1, dayStart, dayEnd),
            };
            const sunrise = findRiseSet('Sun', observer, +1, dayStart, dayEnd);
            const sunset = findRiseSet('Sun', observer, -1, dayStart, dayEnd);

            const twilights = [
                { label: 'sunrise', window: makeWindow(sunrise, TWILIGHT_HALF_WINDOW) },
                { label: 'sunset', window: makeWindow(sunset, TWILIGHT_HALF_WINDOW) },
            ].filter(t => t.window);

            const alignments = [];
            for (const [key, period] of Object.entries(PERIODS)) {
                const halfWindow = period.major ? MAJOR_HALF_WINDOW : MINOR_HALF_WINDOW;
                const aligned = renderPeriod(period, events[key], halfWindow, twilights);
                if (aligned) alignments.push({ period, twilight: aligned });
            }

            valSunrise.textContent = formatTime(sunrise);
            valSunset.textContent = formatTime(sunset);

            const phase = describePhase(noon);
            valPhaseName.textContent = phase.name;
            valPhase.textContent = `${phase.illumination}% illuminated · ${phase.waxing ? 'waxing' : 'waning'}`;

            renderRating(phase, alignments);

            valTz.textContent = `Times shown in ${currentTz} (${tzAbbreviation(noon, currentTz)})`;
            hideError();

        } catch (e) {
            console.error(e);
            showError("Failed to calculate periods. Check console for details.");
        }
    }

    // Fills in one period block and returns the twilight label it overlaps, if any
    function renderPeriod(period, center, halfMinutes, twilights) {
        const win = makeWindow(center, halfMinutes);
        period.valueEl.textContent = formatTime(center);
        period.windowEl.textContent = win
            ? `${formatTime(win.start)} – ${formatTime(win.end)}`
            : 'No event this day';

        const aligned = win ? twilights.find(t => overlaps(win, t.window)) : null;
        period.badgeEl.hidden = !aligned;
        if (aligned) period.badgeEl.textContent = `☀ Aligns with ${aligned.label}`;
        return aligned ? aligned.label : null;
    }

    // Scores the day 0-4: up to 2 for proximity to a new/full moon, plus 1 each
    // when a major or minor period lines up with sunrise/sunset.
    function renderRating(phase, alignments) {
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
            const matches = alignments.filter(a => a.period.major === major);
            if (matches.length) score += 1;
            for (const a of matches) notes.push(`${a.period.name} period aligns with ${a.twilight}`);
        }

        score = Math.min(score, MAX_RATING);
        valRating.textContent = '★'.repeat(score) + '☆'.repeat(MAX_RATING - score);
        valRatingLabel.textContent = RATING_LABELS[score];
        valRatingNotes.textContent = notes.length
            ? notes.join(' · ')
            : 'No moon-phase or sunrise/sunset boost today';
    }

    // --- Helpers ---
    function formatTime(dateObj) {
        if (!dateObj) return '--:--';
        return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: currentTz });
    }

    function validateCoords(lat, lon) {
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90.';
        if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180.';
        return null;
    }

    function updateLocationUI(lat, lon, name = "Custom Location") {
        lat = Number(lat);
        lon = Number(lon);
        const invalid = validateCoords(lat, lon);
        if (invalid) {
            showError(invalid);
            return;
        }

        currentLat = lat;
        currentLon = lon;
        currentTz = lookupTimeZone(lat, lon);
        if (!dateTouched) inputDate.value = todayIn(currentTz);

        valLat.textContent = currentLat.toFixed(4);
        valLon.textContent = currentLon.toFixed(4);
        valLocName.textContent = name;

        inputManualLat.value = currentLat;
        inputManualLon.value = currentLon;

        calculateSolunar();
    }

    function showError(msg) {
        errorMsg.textContent = msg;
        errorMsg.style.display = 'block';
    }

    function hideError() {
        errorMsg.style.display = 'none';
    }

    // --- Location Services ---
    function geolocate() {
        valLocName.textContent = "Acquiring GPS lock...";
        if (!navigator.geolocation) {
            showError("Geolocation is not supported by your browser");
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                updateLocationUI(position.coords.latitude, position.coords.longitude, "Current GPS Location");
            },
            (error) => {
                showError("GPS Error: " + error.message);
                valLocName.textContent = "GPS Failed";
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    async function searchCity() {
        const query = inputCity.value.trim();
        if (!query) return;

        hideSearchResults();
        valLocName.textContent = "Searching coordinates...";
        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();

            if (!data || data.length === 0) {
                showError("Location not found.");
                valLocName.textContent = "Search Failed";
            } else if (data.length === 1) {
                applySearchResult(data[0]);
            } else {
                showSearchResults(data);
            }
        } catch (e) {
            console.error(e);
            showError("Network error while searching location.");
            valLocName.textContent = "Network Error";
        }
    }

    function applySearchResult(result) {
        const shortName = result.display_name.split(',').slice(0, 2).join(',').trim();
        updateLocationUI(result.lat, result.lon, shortName);
    }

    function showSearchResults(results) {
        searchResults.replaceChildren(...results.map(result => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'search-result';
            btn.textContent = result.display_name;
            btn.addEventListener('click', () => {
                hideSearchResults();
                applySearchResult(result);
            });
            const li = document.createElement('li');
            li.append(btn);
            return li;
        }));
        searchResults.hidden = false;
        valLocName.textContent = `${results.length} matches found. Pick one below.`;
        hideError();
    }

    function hideSearchResults() {
        searchResults.hidden = true;
        searchResults.replaceChildren();
    }

    // --- Event Listeners ---
    btnGeolocate.addEventListener('click', geolocate);

    btnSearchCity.addEventListener('click', searchCity);
    inputCity.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') searchCity();
    });

    btnApplyManual.addEventListener('click', () => {
        const lat = inputManualLat.value.trim();
        const lon = inputManualLon.value.trim();
        if (lat && lon) {
            updateLocationUI(lat, lon, "Manual Coordinates");
        } else {
            showError("Please enter both latitude and longitude.");
        }
    });

    inputDate.addEventListener('change', () => {
        dateTouched = true;
        calculateSolunar();
    });

    // Initial Trigger
    geolocate();
});
