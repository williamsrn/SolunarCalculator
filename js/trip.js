// Trip Planner module for Solunar Tactical
// Enables long-range multi-day scouting across months and years with monthly moon phase peak windows.
const Trip = (() => {
    const WX_STORAGE_PREFIX = 'solunar.wx.';
    const WATER_STORAGE_PREFIX = 'solunar.water.';
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const MONTH_NAMES = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    function pad(n) {
        return String(n).padStart(2, '0');
    }

    function addDays(dateStr, n) {
        const [y, m, d] = dateStr.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    }

    function daysBetween(aStr, bStr) {
        return Math.round((Date.parse(bStr) - Date.parse(aStr)) / MS_PER_DAY);
    }

    function waterKey(lat, lon, dateStr) {
        if (!Number.isFinite(lat) || !dateStr) return null;
        return `${WATER_STORAGE_PREFIX}${lat.toFixed(3)},${lon.toFixed(3)}.${dateStr}`;
    }

    function wxKey(lat, lon, dateStr) {
        if (!Number.isFinite(lat) || !dateStr) return null;
        return `${WX_STORAGE_PREFIX}${lat.toFixed(3)},${lon.toFixed(3)}.${dateStr}`;
    }

    function loadWaterOverride(lat, lon, dateStr) {
        const key = waterKey(lat, lon, dateStr);
        if (!key) return null;
        try {
            const v = localStorage.getItem(key);
            return v !== null && !isNaN(Number(v)) ? Number(v) : null;
        } catch (e) { return null; }
    }

    function saveWaterOverride(lat, lon, dateStr, tempF) {
        const key = waterKey(lat, lon, dateStr);
        if (!key) return;
        try {
            if (tempF != null && Number.isFinite(tempF)) localStorage.setItem(key, String(tempF));
            else localStorage.removeItem(key);
        } catch (e) { /* storage blocked */ }
    }

    function loadWeatherOverride(lat, lon, dateStr) {
        const key = wxKey(lat, lon, dateStr);
        if (!key) return null;
        try {
            const v = localStorage.getItem(key);
            return v ? JSON.parse(v) : null;
        } catch (e) { return null; }
    }

    function saveWeatherOverride(lat, lon, dateStr, override) {
        const key = wxKey(lat, lon, dateStr);
        if (!key) return;
        try {
            if (override) localStorage.setItem(key, JSON.stringify(override));
            else localStorage.removeItem(key);
        } catch (e) { /* storage blocked */ }
    }

    /**
     * Compute the 4 primary moon quarters for a given month and year using Astronomy Engine.
     * Returns an array of objects: { quarter: 0..3, date: 'YYYY-MM-DD', name, icon, peakStart, peakEnd, illumination }
     */
    function getMonthQuarters(year, month, tz) {
        if (typeof Astronomy === 'undefined' || !Astronomy.SearchMoonQuarter) {
            return [];
        }
        const start = new Date(Date.UTC(year, month, 1));
        const end = new Date(Date.UTC(year, month + 1, 1));
        // Start search slightly before month to catch any quarter right at boundary
        const scanStart = new Date(Date.UTC(year, month, 1) - 7 * MS_PER_DAY);
        let q = Astronomy.SearchMoonQuarter(scanStart);
        const quarters = [];
        const seenQuarters = new Set();

        const QUARTER_DEFS = {
            0: { name: 'New Moon', icon: '🌑', isPeak: true },
            1: { name: 'First Quarter', icon: '🌓', isPeak: false },
            2: { name: 'Full Moon', icon: '🌕', isPeak: true },
            3: { name: 'Last Quarter', icon: '🌗', isPeak: false },
        };

        while (q && q.time.date < end) {
            const dateObj = q.time.date;
            if (dateObj >= start && !seenQuarters.has(q.quarter)) {
                seenQuarters.add(q.quarter);
                // The lake's calendar date (a full moon at 04:12 UTC is the evening before in Central time)
                const p = TimeZone.zonedParts(dateObj, tz);
                const localStr = TimeZone.isoDate(p.year, p.month, p.day);
                const def = QUARTER_DEFS[q.quarter] || { name: 'Quarter', icon: '🌔', isPeak: false };
                const illum = Math.round(Astronomy.Illumination('Moon', dateObj).phase_fraction * 100);
                quarters.push({
                    quarter: q.quarter,
                    name: def.name,
                    icon: def.icon,
                    isPeak: def.isPeak,
                    date: localStr,
                    peakStart: addDays(localStr, -2),
                    peakEnd: addDays(localStr, 2),
                    illumination: illum,
                });
            }
            q = Astronomy.NextMoonQuarter(q);
        }

        quarters.sort((a, b) => a.date.localeCompare(b.date));
        return quarters;
    }

    /**
     * One planner day: its sun and moon, its weather (the forecast, the angler's override, or
     * none on an outlook day) and water temp (its own, else the setup bar's), rated by the main
     * page's rating (app.js rateDay, passed to init) so a day rates the same in both places.
     */
    function evaluateDay(params) {
        const { lat, lon, tz, dateStr, species, baseWaterTempF, weather, weatherSource } = params;

        if (lat == null || lon == null || !dateStr || !species || !rateDayCallback) return null;

        // Check for date-specific water temperature override
        const overrideTempF = loadWaterOverride(lat, lon, dateStr);
        const surfaceF = overrideTempF != null ? overrideTempF : (baseWaterTempF != null ? baseWaterTempF : null);
        const hasWaterOverride = overrideTempF != null;

        const day = TimeZone.dayBounds(dateStr, tz);
        const solunar = Solunar.computeDay(lat, lon, day);

        // Check for date-specific weather override
        const overrideWx = loadWeatherOverride(lat, lon, dateStr);
        let dayWeather = null;
        let hasWeatherOverride = false;

        if (overrideWx) {
            hasWeatherOverride = true;
            const [y, m, d] = dateStr.split('-').map(Number);
            const fromMs = TimeZone.zonedTime(y, m, d, overrideWx.fromHour || 0, tz).getTime();
            // An outlook day has no forecast hours: the override builds the day from the angler's
            // weather alone (as on the main page)
            dayWeather = Weather.withOverride(weatherSource === 'outlook' ? null : weather, { ...overrideWx, fromMs }, day);
        } else if (weatherSource === 'outlook') {
            dayWeather = null;
        } else {
            dayWeather = weather;
        }

        let rated;
        try {
            rated = rateDayCallback(dateStr, { day, solunar, weather: dayWeather, waterF: surfaceF });
        } catch (e) {
            console.error('Error scoring day ' + dateStr, e);
            return null;
        }

        return {
            dateStr,
            day,
            solunar,
            layers: rated.layers,
            surfaceF: rated.surfaceF,
            hasWaterOverride,
            hasWeatherOverride,
            season: rated.season,
            seasonPhase: rated.seasonPhase,
            rating: rated.rating,
            hourly: rated.hourly,
            dayWeather,
        };
    }

    // --- Saved Trips Management ---
    const TRIPS_STORAGE_KEY = 'solunar.trips.v1';

    function getSavedTrips() {
        try {
            const raw = localStorage.getItem(TRIPS_STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            return [];
        }
    }

    function saveTrip(trip) {
        if (!trip || !trip.startDate || !trip.endDate) return null;
        const trips = getSavedTrips();
        const id = trip.id || `trip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const newTrip = {
            ...trip,
            id,
            savedAt: trip.savedAt || new Date().toISOString(),
        };
        const existingIndex = trips.findIndex(t => t.id === id);
        if (existingIndex >= 0) {
            trips[existingIndex] = newTrip;
        } else {
            trips.unshift(newTrip);
        }
        try {
            localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trips));
        } catch (e) {
            console.warn('Could not save trip to localStorage:', e);
        }
        return newTrip;
    }

    function deleteTrip(id) {
        if (!id) return;
        const trips = getSavedTrips().filter(t => t.id !== id);
        try {
            localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trips));
        } catch (e) {
            console.warn('Could not delete trip from localStorage:', e);
        }
    }

    // --- State and UI Controller ---
    let state = {
        lat: null,
        lon: null,
        tz: 'America/Chicago',
        species: null,
        missionDate: '',
        waterTempF: null,
        lake: null,
        spot: null,
        trophic: 'mesotrophic',
        maxDepthFt: null,
        measuredDo: null,
        elevationM: null,
        selectedYear: new Date().getFullYear(),
        selectedMonth: new Date().getMonth(),
        activeFilter: 'full', // 'full', 'new', 'week', 'all', 'custom'
        customStart: null,
        customEnd: null,
        expandedAdjustDate: null,
        weatherCache: null,
        weatherKey: null,     // lake and range the weather was downloaded for
        weatherPromise: null, // that download
        loading: false,
    };

    let dom = {};
    let rateDayCallback = null;
    let onViewDayCallback = null;
    let onSyncSetupCallback = null;
    let onLoadTripCallback = null;

    function init(elements, callbacks) {
        dom = elements;
        rateDayCallback = callbacks.rateDay;
        onViewDayCallback = callbacks.onViewDay;
        onSyncSetupCallback = callbacks.onSyncSetup;
        onLoadTripCallback = callbacks.onLoadTrip;

        populateSavedTripsSelect();
        bindEvents();
    }

    function bindEvents() {
        if (!dom.monthSelect || !dom.yearSelect) return;

        dom.monthSelect.addEventListener('change', () => {
            state.selectedMonth = Number(dom.monthSelect.value);
            state.activeFilter = 'full';
            refresh();
        });

        dom.yearSelect.addEventListener('change', () => {
            state.selectedYear = Number(dom.yearSelect.value);
            state.activeFilter = 'full';
            refresh();
        });

        if (dom.btnPrevMonth) {
            dom.btnPrevMonth.addEventListener('click', () => {
                if (state.selectedMonth === 0) {
                    state.selectedMonth = 11;
                    state.selectedYear--;
                } else {
                    state.selectedMonth--;
                }
                syncSelects();
                state.activeFilter = 'full';
                refresh();
            });
        }

        if (dom.btnNextMonth) {
            dom.btnNextMonth.addEventListener('click', () => {
                if (state.selectedMonth === 11) {
                    state.selectedMonth = 0;
                    state.selectedYear++;
                } else {
                    state.selectedMonth++;
                }
                syncSelects();
                state.activeFilter = 'full';
                refresh();
            });
        }

        if (dom.btnSyncDate) {
            dom.btnSyncDate.addEventListener('click', () => {
                if (state.missionDate) {
                    const [y, m] = state.missionDate.split('-').map(Number);
                    state.selectedYear = y;
                    state.selectedMonth = m - 1;
                    state.activeFilter = 'week';
                    syncSelects();
                    refresh();
                }
            });
        }

        if (dom.filters) {
            dom.filters.addEventListener('click', e => {
                const btn = e.target.closest('[data-filter]');
                if (!btn) return;
                state.activeFilter = btn.dataset.filter;
                updateFilterButtons();
                refresh();
            });
        }

        // Custom Date Range Inputs
        if (dom.inputStart) {
            dom.inputStart.addEventListener('change', () => {
                let s = dom.inputStart.value;
                let e = dom.inputEnd ? dom.inputEnd.value : s;
                if (!s) return;
                if (e && s > e) {
                    e = s;
                    if (dom.inputEnd) dom.inputEnd.value = e;
                }
                if (e && daysBetween(s, e) > 60) {
                    e = addDays(s, 59);
                    if (dom.inputEnd) dom.inputEnd.value = e;
                }
                state.customStart = s;
                state.customEnd = e;
                state.activeFilter = 'custom';
                updateFilterButtons();
                refresh();
            });
        }

        if (dom.inputEnd) {
            dom.inputEnd.addEventListener('change', () => {
                let e = dom.inputEnd.value;
                let s = dom.inputStart ? dom.inputStart.value : e;
                if (!e) return;
                if (s && e < s) {
                    s = e;
                    if (dom.inputStart) dom.inputStart.value = s;
                }
                if (s && daysBetween(s, e) > 60) {
                    s = addDays(e, -59);
                    if (dom.inputStart) dom.inputStart.value = s;
                }
                state.customStart = s;
                state.customEnd = e;
                state.activeFilter = 'custom';
                updateFilterButtons();
                refresh();
            });
        }

        // Date Range Steppers
        if (dom.btnStartPrev) {
            dom.btnStartPrev.addEventListener('click', () => adjustRange(-1, 0));
        }
        if (dom.btnStartNext) {
            dom.btnStartNext.addEventListener('click', () => {
                if (state.customStart && state.customEnd && state.customStart < state.customEnd) {
                    adjustRange(1, 0);
                }
            });
        }
        if (dom.btnEndPrev) {
            dom.btnEndPrev.addEventListener('click', () => {
                if (state.customStart && state.customEnd && state.customEnd > state.customStart) {
                    adjustRange(0, -1);
                }
            });
        }
        if (dom.btnEndNext) {
            dom.btnEndNext.addEventListener('click', () => adjustRange(0, 1));
        }

        // Saved Trips Events
        if (dom.btnSaveTrip) {
            dom.btnSaveTrip.addEventListener('click', handleSaveTripClick);
        }
        if (dom.btnDeleteTrip) {
            dom.btnDeleteTrip.addEventListener('click', handleDeleteTripClick);
        }
        if (dom.selectSavedTrip) {
            dom.selectSavedTrip.addEventListener('change', handleSavedTripChange);
        }

        if (dom.list) {
            dom.list.addEventListener('click', handleListClick);
        }
    }

    function adjustRange(deltaStart, deltaEnd) {
        if (!state.customStart || !state.customEnd) return;
        let s = state.customStart;
        let e = state.customEnd;
        if (deltaStart) s = addDays(s, deltaStart);
        if (deltaEnd) e = addDays(e, deltaEnd);
        if (s > e) return;
        if (daysBetween(s, e) > 60) return;
        state.customStart = s;
        state.customEnd = e;
        state.activeFilter = 'custom';
        updateFilterButtons();
        refresh();
    }

    function populateSavedTripsSelect(selectedId = null) {
        if (!dom.selectSavedTrip) return;
        const trips = getSavedTrips();
        dom.selectSavedTrip.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = trips.length ? '-- Select a saved trip --' : '-- No saved trips --';
        dom.selectSavedTrip.appendChild(placeholder);

        trips.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.id;
            const sShort = t.startDate ? t.startDate.slice(5) : '';
            const eShort = t.endDate ? t.endDate.slice(5) : '';
            const dateSpan = (sShort && eShort) ? ` (${sShort} to ${eShort})` : '';
            opt.textContent = `${t.name || 'Unnamed trip'}${dateSpan}`;
            if (selectedId && t.id === selectedId) {
                opt.selected = true;
            }
            dom.selectSavedTrip.appendChild(opt);
        });

        if (dom.btnDeleteTrip) {
            dom.btnDeleteTrip.hidden = !dom.selectSavedTrip.value;
        }
    }

    function handleSaveTripClick() {
        if (!state.customStart || !state.customEnd) return;
        const lakeName = state.lake && state.lake.name ? state.lake.name : 'Trip';
        const speciesName = state.species && state.species.name ? state.species.name : '';
        const defaultName = `${lakeName}${speciesName ? ' · ' + speciesName : ''} (${formatShort(state.customStart)} to ${formatShort(state.customEnd)})`;
        const name = window.prompt('Name this trip:', defaultName);
        if (!name || !name.trim()) return;

        const saved = saveTrip({
            name: name.trim(),
            startDate: state.customStart,
            endDate: state.customEnd,
            lat: state.lat,
            lon: state.lon,
            lakeName: state.lake ? state.lake.name : 'Custom Location',
            speciesId: state.species ? state.species.id : null,
            speciesName: state.species ? state.species.name : null,
        });

        populateSavedTripsSelect(saved ? saved.id : null);
    }

    function handleDeleteTripClick() {
        const id = dom.selectSavedTrip ? dom.selectSavedTrip.value : null;
        if (!id) return;
        const trips = getSavedTrips();
        const trip = trips.find(t => t.id === id);
        if (!trip) return;
        if (window.confirm(`Delete saved trip "${trip.name}"?`)) {
            deleteTrip(id);
            populateSavedTripsSelect();
            if (dom.btnDeleteTrip) dom.btnDeleteTrip.hidden = true;
        }
    }

    function handleSavedTripChange() {
        const id = dom.selectSavedTrip ? dom.selectSavedTrip.value : null;
        if (dom.btnDeleteTrip) dom.btnDeleteTrip.hidden = !id;
        if (!id) return;
        const trips = getSavedTrips();
        const trip = trips.find(t => t.id === id);
        if (!trip) return;

        state.customStart = trip.startDate;
        state.customEnd = trip.endDate;
        state.activeFilter = 'custom';

        const [y, m] = trip.startDate.split('-').map(Number);
        state.selectedYear = y;
        state.selectedMonth = m - 1;
        syncSelects();

        if (onLoadTripCallback) {
            onLoadTripCallback(trip);
        }
        refresh();
    }

    function syncSelects() {
        if (dom.monthSelect) dom.monthSelect.value = String(state.selectedMonth);
        if (dom.yearSelect) {
            let found = Array.from(dom.yearSelect.options).some(o => Number(o.value) === state.selectedYear);
            if (!found) {
                const opt = document.createElement('option');
                opt.value = String(state.selectedYear);
                opt.textContent = String(state.selectedYear);
                dom.yearSelect.appendChild(opt);
            }
            dom.yearSelect.value = String(state.selectedYear);
        }
    }

    function updateFilterButtons() {
        if (!dom.filters) return;
        const buttons = dom.filters.querySelectorAll('[data-filter]');
        buttons.forEach(b => {
            const active = b.dataset.filter === state.activeFilter;
            b.classList.toggle('active', active);
            b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function formatShort(dateStr) {
        if (!dateStr) return '';
        const [y, m, d] = dateStr.split('-').map(Number);
        return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}`;
    }

    // The range shown (month, filter and dates), so the page can keep it across About and
    // References visits (app.js session snapshot)
    function getRange() {
        const { selectedYear, selectedMonth, activeFilter, customStart, customEnd } = state;
        return { selectedYear, selectedMonth, activeFilter, customStart, customEnd };
    }

    function setRange(range) {
        if (!range) return;
        for (const k of Object.keys(getRange())) if (k in range) state[k] = range[k];
        state.initialDateSynced = true; // keep this month, not the mission date's
        syncSelects();
        updateFilterButtons();
    }

    // The app rebuilds the trophic and spot objects on every call: compare their contents (the
    // lake and species by id), or every rating update looks like a change
    function sameValue(key, a, b) {
        if (a === b) return true;
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
        if (key === 'lake' || key === 'species') return a.id === b.id;
        return JSON.stringify(a) === JSON.stringify(b);
    }

    function setContext(newCtx) {
        let changed = false;
        for (const [k, v] of Object.entries(newCtx)) {
            if (!sameValue(k, state[k], v)) {
                state[k] = v;
                changed = true;
            }
        }
        if (state.missionDate && !state.initialDateSynced) {
            state.initialDateSynced = true;
            const [y, m] = state.missionDate.split('-').map(Number);
            state.selectedYear = y;
            state.selectedMonth = m - 1;
            syncSelects();
        }
        if (changed) {
            refresh();
        }
    }

    async function refresh() {
        if (state.lat == null || state.lon == null || !state.species) {
            if (dom.status) {
                dom.status.hidden = false;
                dom.status.textContent = 'Set a location and pick a target species to view the trip planner.';
            }
            if (dom.moonGrid) dom.moonGrid.replaceChildren();
            if (dom.list) dom.list.replaceChildren();
            return;
        }

        if (dom.status) dom.status.hidden = true;
        renderMoonMilestones();

        // Calculate days in selected month
        const daysInMonth = new Date(state.selectedYear, state.selectedMonth + 1, 0).getDate();
        const monthStart = `${state.selectedYear}-${pad(state.selectedMonth + 1)}-01`;
        const monthEnd = `${state.selectedYear}-${pad(state.selectedMonth + 1)}-${pad(daysInMonth)}`;

        const quarters = getMonthQuarters(state.selectedYear, state.selectedMonth, state.tz);
        const newMoon = quarters.find(q => q.quarter === 0);
        const fullMoon = quarters.find(q => q.quarter === 2);

        // Determine which date range to display based on activeFilter
        if (state.activeFilter === 'full') {
            if (fullMoon) {
                state.customStart = fullMoon.peakStart;
                state.customEnd = fullMoon.peakEnd;
            } else {
                state.customStart = monthStart;
                state.customEnd = addDays(monthStart, 4);
            }
        } else if (state.activeFilter === 'new') {
            if (newMoon) {
                state.customStart = newMoon.peakStart;
                state.customEnd = newMoon.peakEnd;
            } else {
                state.customStart = monthStart;
                state.customEnd = addDays(monthStart, 4);
            }
        } else if (state.activeFilter === 'week') {
            state.customStart = state.missionDate || monthStart;
            state.customEnd = addDays(state.customStart, 6);
        } else if (state.activeFilter === 'all') {
            state.customStart = monthStart;
            state.customEnd = monthEnd;
        } else if (state.activeFilter === 'custom') {
            state.customStart = state.customStart || monthStart;
            state.customEnd = state.customEnd || monthEnd;
        }

        // Sync inputs and range counter
        if (dom.inputStart) dom.inputStart.value = state.customStart;
        if (dom.inputEnd) dom.inputEnd.value = state.customEnd;
        if (dom.rangeCount) {
            const count = daysBetween(state.customStart, state.customEnd) + 1;
            dom.rangeCount.textContent = `${count} day${count === 1 ? '' : 's'} selected`;
        }

        updateFilterButtons();

        // Determine fetch bounds to cover both the month and custom range
        let fetchStart = monthStart;
        let fetchEnd = monthEnd;
        if (state.customStart && state.customStart < fetchStart) fetchStart = state.customStart;
        if (state.customEnd && state.customEnd > fetchEnd) fetchEnd = state.customEnd;

        const todayStr = TimeZone.todayIn ? TimeZone.todayIn(state.tz) : new Date().toISOString().slice(0, 10);

        // Weather is downloaded again only for a new lake or range (other changes just re-rate),
        // and a download that a newer one replaced is ignored
        const weatherKey = `${state.lat},${state.lon},${fetchStart},${fetchEnd},${todayStr}`;
        if (weatherKey !== state.weatherKey) {
            state.weatherKey = weatherKey;
            state.weatherCache = null;
            state.weatherPromise = Weather.fetchRange(state.lat, state.lon, fetchStart, fetchEnd, todayStr)
                .catch(e => {
                    console.warn('Weather range fetch error:', e);
                    return { hours: [], days: {}, elevation: null };
                });
            if (dom.list) {
                dom.list.innerHTML = '<div class="trip-loading">Calculating solunar and weather conditions…</div>';
            }
        }
        const weather = await state.weatherPromise;
        if (state.weatherKey !== weatherKey) return; // a newer lake or range took over
        state.weatherCache = weather;

        renderList();
    }

    function renderMoonMilestones() {
        if (!dom.moonGrid) return;
        const quarters = getMonthQuarters(state.selectedYear, state.selectedMonth, state.tz);
        dom.moonGrid.replaceChildren();

        quarters.forEach(q => {
            const card = document.createElement('div');
            card.className = `moon-milestone-card ${q.isPeak ? (q.quarter === 0 ? 'peak-new' : 'peak-full') : ''}`;
            
            const [y, m, d] = q.date.split('-').map(Number);
            const dateShort = `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}`;
            
            card.innerHTML = `
                <div class="moon-card-top">
                    <span class="moon-card-icon">${q.icon}</span>
                    <span class="moon-card-name">${q.name}</span>
                    ${q.isPeak ? '<span class="moon-card-badge">PEAK</span>' : ''}
                </div>
                <div class="moon-card-date">${dateShort}</div>
                <div class="moon-card-sub">${q.illumination}% lit</div>
                ${q.isPeak ? `
                    <button type="button" class="btn-peak-window" data-quarter="${q.quarter}" data-start="${q.peakStart}" data-end="${q.peakEnd}">
                        Window: ${q.peakStart.slice(5)} to ${q.peakEnd.slice(5)} ➔
                    </button>
                ` : ''}
            `;

            if (q.isPeak) {
                const btn = card.querySelector('.btn-peak-window');
                btn.addEventListener('click', () => {
                    state.activeFilter = q.quarter === 0 ? 'new' : 'full';
                    state.customStart = q.peakStart;
                    state.customEnd = q.peakEnd;
                    updateFilterButtons();
                    refresh();
                });
            }

            dom.moonGrid.appendChild(card);
        });
    }

    function renderList() {
        if (!dom.list || state.lat == null) return;

        const start = state.customStart;
        const end = state.customEnd;
        if (!start || !end) return;

        // Build list of evaluated days
        const evaluatedDays = [];
        let cur = start;
        while (cur <= end) {
            const status = (state.weatherCache && state.weatherCache.days && state.weatherCache.days[cur]) || 'outlook';
            const evalResult = evaluateDay({
                lat: state.lat,
                lon: state.lon,
                tz: state.tz,
                dateStr: cur,
                species: state.species,
                baseWaterTempF: state.waterTempF,
                weather: state.weatherCache,
                weatherSource: status,
                lake: state.lake,
                spot: state.spot,
                trophic: state.trophic,
                maxDepthFt: state.maxDepthFt,
                measuredDo: state.measuredDo,
                elevationM: state.elevationM,
            });

            if (evalResult) {
                evaluatedDays.push({ ...evalResult, status });
            }
            cur = addDays(cur, 1);
        }

        if (evaluatedDays.length === 0) {
            dom.list.innerHTML = '<div class="trip-empty">No days found for this selection.</div>';
            return;
        }

        // Find highest score to mark TOP PICK
        const maxScore = Math.max(...evaluatedDays.map(d => d.rating.score));

        dom.list.replaceChildren();

        // Top list extender: + Add Day Before
        const topExtender = document.createElement('div');
        topExtender.className = 'trip-list-extender extender-top';
        topExtender.innerHTML = `
            <button type="button" class="btn-trip-extender" data-action="add-day-before">
                + Add Day Before (${formatShort(addDays(start, -1))})
            </button>
        `;
        dom.list.appendChild(topExtender);

        evaluatedDays.forEach(dayData => {
            const card = createDayCard(dayData, maxScore);
            dom.list.appendChild(card);
        });

        // Bottom list extender: + Add Day After
        const bottomExtender = document.createElement('div');
        bottomExtender.className = 'trip-list-extender extender-bottom';
        bottomExtender.innerHTML = `
            <button type="button" class="btn-trip-extender" data-action="add-day-after">
                + Add Day After (${formatShort(addDays(end, 1))})
            </button>
        `;
        dom.list.appendChild(bottomExtender);
    }

    // Five stars in quarter steps, each cut where that share of its area is lit (as on the
    // rating box, app.js renderStars). Returns { html, stars }.
    const STAR_CUT = { 0: '0%', 0.25: '38%', 0.5: '50%', 0.75: '62%', 1: '100%' };
    function formatStars(score) {
        const stars = Math.round(score / 2 * 4) / 4;
        const html = [1, 2, 3, 4, 5].map(i => {
            const fill = Math.max(0, Math.min(1, stars - (i - 1)));
            return `<span class="tstar" style="--fill:${STAR_CUT[fill]}">★</span>`;
        }).join('');
        return { html, stars };
    }

    function createDayCard(data, maxScore) {
        const { dateStr, solunar, rating, hourly, surfaceF, status, hasWaterOverride, hasWeatherOverride } = data;
        const [y, m, d] = dateStr.split('-').map(Number);
        const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0));
        const dow = DOW_NAMES[dateObj.getUTCDay()];
        const dateLabel = `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}, ${y}`;
        const isTopPick = rating.score >= maxScore && rating.score >= 7.0;

        const article = document.createElement('article');
        // Outlook day with no weather of the angler's: rated on moon, sun and season only, so quieter
        const isOutlook = status === 'outlook' && !hasWeatherOverride;
        article.className = `trip-day-card${isTopPick ? ' top-pick' : ''}${isOutlook ? ' is-outlook' : ''}`;
        article.dataset.date = dateStr;

        // Moon phase text
        const phase = solunar.phase;
        const phaseText = `${phase.name} (${phase.illumination}%)`;

        // Water temp text
        const tempText = surfaceF != null ? `Water ~${Math.round(surfaceF)}°F` : 'Water: entering temp adds seasonal depth';

        // Best bite: the day's best stretch of hours (as in "Bite by hour"; scoreHours().best
        // lists up to 3 stretches { start, end, peak } in time order) and the best time
        let bestWindowStr = 'No standout hours';
        let subPeriodsStr = '';
        const stretches = hourly && hourly.best ? hourly.best : [];
        if (stretches.length) {
            const top = stretches.reduce((a, b) => (b.peak > a.peak ? b : a));
            bestWindowStr = `${formatTime(top.start, state.tz)} – ${formatTime(top.end, state.tz)}`;
        }
        const bestTime = rating.best && !rating.best.vetoed ? rating.best : null;
        if (bestTime) subPeriodsStr = `best time: ${bestTime.name} ${formatTime(bestTime.center, state.tz)}`;

        // Conditions line: high/low, wind, sky or rain, pressure trend (Weather.summarizeDay
        // gives high, low, windMax, windDir, cloudAvg, precipTotal)
        let conditionsStr = '';
        if (isOutlook) {
            conditionsStr = 'Outlook: no forecast yet, so rated on moon, sun and season only. Adjust to add your own weather.';
        } else if (data.dayWeather) {
            const summary = Weather.summarizeDay(data.dayWeather, data.day);
            if (summary) {
                const parts = [];
                if (summary.high != null && summary.low != null) parts.push(`${Math.round(summary.high)}°/${Math.round(summary.low)}°`);
                // A direction only if the day has one (summarizeDay says "N" when none is known)
                const hasDir = data.dayWeather.hours.some(h => h.windDir != null && h.time >= data.day.start && h.time < data.day.end);
                if (summary.windMax != null) parts.push(`${hasDir && summary.windDir ? `${summary.windDir} ` : ''}${Math.round(summary.windMax)} mph`);
                parts.push(skyText(summary));
                const trend = Weather.pressureTrend(data.dayWeather, data.day.noon);
                if (trend) parts.push(`${trend.arrow} ${trend.label.toLowerCase()}`);
                conditionsStr = parts.filter(Boolean).join(' · ');
                // What the day is rated on: the forecast or recorded weather, or the angler's own
                if (hasWeatherOverride) {
                    conditionsStr = `${status === 'outlook' ? 'Your weather (no forecast yet)' : 'Your weather'}: ${conditionsStr}`;
                }
            } else {
                conditionsStr = 'No weather for this day';
            }
        } else {
            conditionsStr = 'No forecast data';
        }

        const scoreColorClass = rating.score >= 8.0 ? 'score-high' : rating.score >= 6.0 ? 'score-mid' : 'score-low';

        article.innerHTML = `
            <div class="trip-day-header">
                <div class="trip-day-left">
                    <div class="trip-date-badge">
                        <span class="trip-dow">${dow}</span>
                        <span class="trip-day-num">${d}</span>
                    </div>
                    <div class="trip-day-meta">
                        <div class="trip-date-title-row">
                            <span class="trip-date-title">${dateLabel}</span>
                            <span class="trip-badge badge-${status}">${status.toUpperCase()}</span>
                            ${isTopPick ? '<span class="trip-badge badge-top-pick">TOP PICK</span>' : ''}
                            ${hasWeatherOverride ? '<span class="trip-badge badge-custom">YOUR WEATHER</span>' : ''}
                            ${hasWaterOverride ? '<span class="trip-badge badge-custom">YOUR WATER TEMP</span>' : ''}
                        </div>
                        <div class="trip-moon-meta">
                            <span>${phaseText}</span> · <span>${tempText}</span>
                        </div>
                    </div>
                </div>

                <div class="trip-day-right">
                    <div class="trip-score-box">
                        <div class="trip-score-val ${scoreColorClass}">
                            <span class="score-num font-orbitron">${rating.score.toFixed(1)}</span>
                            <span class="score-max">/10</span>
                        </div>
                        <div class="trip-score-stars ${scoreColorClass}" role="img" aria-label="${formatStars(rating.score).stars} out of 5 stars">${formatStars(rating.score).html}</div>
                    </div>
                    <button type="button" class="btn-primary btn-small btn-view-day" data-action="view-day" data-date="${dateStr}" title="Open this day in full">
                        View Day ➔
                    </button>
                </div>
            </div>

            <div class="trip-day-details">
                <div class="trip-detail-line">
                    <div class="trip-detail-main">
                        <span class="detail-label">BEST BITE:</span>
                        <span class="detail-val-highlight">${bestWindowStr}</span>
                        ${subPeriodsStr ? `<span class="detail-sub">(${subPeriodsStr})</span>` : ''}
                    </div>
                </div>
                <div class="trip-detail-line trip-detail-wx">
                    <div class="trip-detail-main">
                        <span class="detail-label">CONDITIONS:</span>
                        <span class="detail-val">${conditionsStr}</span>
                    </div>
                    <button type="button" class="btn-adjust-badge" data-action="toggle-adjust" data-date="${dateStr}" title="Adjust weather or water temperature for this day">
                        ✎ Adjust
                    </button>
                </div>
            </div>

            <div class="trip-adjust-drawer" id="trip-adjust-${dateStr}" hidden>
                <form class="trip-adjust-form" data-date="${dateStr}">
                    <p class="lake-detail">For this day only, saved for this lake. Blank fields keep the forecast, and a blank water temp uses the setup bar's.</p>
                    <div class="wx-grid">
                        <div class="input-group">
                            <label>WATER TEMP (°F)</label>
                            <input type="number" step="0.5" min="32" max="105" name="waterTemp" value="${hasWaterOverride ? surfaceF : ''}" placeholder="${!hasWaterOverride && surfaceF != null ? `Now ~${Math.round(surfaceF)}` : 'e.g. 62'}">
                        </div>
                        <div class="input-group">
                            <label>FROM</label>
                            <select name="fromHour"></select>
                        </div>
                        <div class="input-group">
                            <label>SKY</label>
                            <select name="sky">
                                <option value="">Forecast</option>
                                <option value="clear">Clear / sunny</option>
                                <option value="partly">Partly cloudy</option>
                                <option value="overcast">Overcast</option>
                            </select>
                        </div>
                        <div class="input-group">
                            <label>RAIN</label>
                            <select name="rain">
                                <option value="">Forecast</option>
                                <option value="none">None</option>
                                <option value="light">Light rain</option>
                                <option value="shower">Showers</option>
                                <option value="heavy">Heavy rain</option>
                                <option value="storm">Thunderstorm</option>
                            </select>
                        </div>
                        <div class="input-group">
                            <label>WIND (mph)</label>
                            <input type="number" min="0" max="80" name="wind" placeholder="Forecast">
                        </div>
                        <div class="input-group">
                            <label>WIND FROM</label>
                            <select name="windDir">
                                <option value="">Forecast</option>
                                <option value="0">N</option><option value="45">NE</option><option value="90">E</option><option value="135">SE</option>
                                <option value="180">S</option><option value="225">SW</option><option value="270">W</option><option value="315">NW</option>
                            </select>
                        </div>
                        <div class="input-group">
                            <label>AIR TEMP (°F)</label>
                            <input type="number" min="-40" max="120" name="airTemp" placeholder="Forecast">
                        </div>
                    </div>
                    <div class="wx-actions">
                        <button type="submit" class="btn-primary btn-small">APPLY &amp; RECALCULATE</button>
                        <button type="button" class="btn-primary btn-small btn-danger" data-action="reset-adjust" data-date="${dateStr}">RESET</button>
                        <button type="button" class="btn-primary btn-small btn-quiet" data-action="close-adjust" data-date="${dateStr}">CANCEL</button>
                    </div>
                </form>
            </div>
        `;

        return article;
    }

    // Rain if there's a real amount, else the sky (same cloud bands as the Weather tab)
    function skyText(summary) {
        if (summary.precipTotal >= 0.1) return `Rain ${summary.precipTotal.toFixed(2)} in`;
        const c = summary.cloudAvg;
        if (c == null) return '';
        return c < 20 ? 'Clear' : c < 50 ? 'Partly cloudy' : c < 80 ? 'Mostly cloudy' : 'Overcast';
    }

    function formatTime(d, tz) {
        return TimeZone.formatTime ? TimeZone.formatTime(d, tz) : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    }

    function handleListClick(e) {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const dateStr = btn.dataset.date;

        if (action === 'add-day-before') {
            adjustRange(-1, 0);
        } else if (action === 'add-day-after') {
            adjustRange(0, 1);
        } else if (action === 'view-day') {
            if (onViewDayCallback) onViewDayCallback(dateStr);
        } else if (action === 'toggle-adjust') {
            const drawer = document.getElementById(`trip-adjust-${dateStr}`);
            if (drawer) {
                drawer.hidden = !drawer.hidden;
                if (!drawer.hidden) {
                    populateAdjustForm(drawer.querySelector('form'), dateStr);
                }
            }
        } else if (action === 'close-adjust') {
            const drawer = document.getElementById(`trip-adjust-${dateStr}`);
            if (drawer) drawer.hidden = true;
        } else if (action === 'reset-adjust') {
            saveWaterOverride(state.lat, state.lon, dateStr, null);
            saveWeatherOverride(state.lat, state.lon, dateStr, null);
            if (onSyncSetupCallback) onSyncSetupCallback(dateStr);
            renderList();
        }
    }

    function populateAdjustForm(form, dateStr) {
        if (!form) return;
        const wxOverride = loadWeatherOverride(state.lat, state.lon, dateStr);
        const waterOverride = loadWaterOverride(state.lat, state.lon, dateStr);

        if (waterOverride != null) form.elements['waterTemp'].value = waterOverride;
        // From which hour the weather applies (as on the Weather tab), kept when re-saving
        const hourText = h => (h === 0 ? 'All day (12 AM)' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);
        form.elements['fromHour'].replaceChildren(...Array.from({ length: 24 }, (_, h) => new Option(hourText(h), h)));
        form.elements['fromHour'].value = wxOverride && wxOverride.fromHour ? wxOverride.fromHour : 0;
        if (wxOverride) {
            if (wxOverride.sky) form.elements['sky'].value = wxOverride.sky;
            if (wxOverride.rain) form.elements['rain'].value = wxOverride.rain;
            if (wxOverride.windMph != null) form.elements['wind'].value = wxOverride.windMph;
            if (wxOverride.windDir != null) form.elements['windDir'].value = wxOverride.windDir;
            if (wxOverride.airTempF != null) form.elements['airTemp'].value = wxOverride.airTempF;
        }

        form.onsubmit = e => {
            e.preventDefault();
            const wtVal = form.elements['waterTemp'].value.trim();
            saveWaterOverride(state.lat, state.lon, dateStr, wtVal ? Number(wtVal) : null);

            const sky = form.elements['sky'].value;
            const rain = form.elements['rain'].value;
            const wind = form.elements['wind'].value.trim();
            const windDir = form.elements['windDir'].value;
            const air = form.elements['airTemp'].value.trim();

            if (sky || rain || wind || windDir || air) {
                saveWeatherOverride(state.lat, state.lon, dateStr, {
                    sky: sky || null,
                    rain: rain || null,
                    windMph: wind ? Number(wind) : null,
                    windDir: windDir !== '' ? Number(windDir) : null,
                    airTempF: air ? Number(air) : null,
                    fromHour: Number(form.elements['fromHour'].value) || 0,
                });
            } else {
                saveWeatherOverride(state.lat, state.lon, dateStr, null);
            }

            if (onSyncSetupCallback) onSyncSetupCallback(dateStr);
            renderList();
        };
    }

    return {
        init,
        setContext,
        getRange,
        setRange,
        evaluateDay,
        getMonthQuarters,
        loadWaterOverride,
        saveWaterOverride,
        loadWeatherOverride,
        saveWeatherOverride,
        getSavedTrips,
        saveTrip,
        deleteTrip,
    };
})();

