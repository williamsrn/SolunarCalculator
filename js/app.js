// Page wiring: location sources, date, and rendering of every card.
document.addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);

    // Location names that don't identify a water body (no "look it up" link for these)
    const GENERIC_NAMES = new Set(['Current GPS Location', 'Manual Coordinates', 'Dropped pin', 'Custom Location']);

    // --- DOM Elements ---
    const btnGeolocate = $('btn-geolocate');
    const inputCity = $('input-city');
    const btnSearchCity = $('btn-search-city');
    const searchResults = $('search-results');
    const inputManualLat = $('input-manual-lat');
    const inputManualLon = $('input-manual-lon');
    const btnApplyManual = $('btn-apply-manual');
    const selectSpot = $('select-spot');
    const btnSaveSpot = $('btn-save-spot');
    const btnDeleteSpot = $('btn-delete-spot');
    const inputDate = $('input-date');
    const errorMsg = $('error-message');
    const selectTrophic = $('select-trophic');
    const linkTrophicSearch = $('link-trophic-search');
    const inputWaterTemp = $('input-water-temp');
    const inputMeasuredDo = $('input-measured-do');
    const inputLocName = $('input-loc-name');
    const selectSpecies = $('select-species');

    // --- State ---
    const state = {
        lat: null,
        lon: null,
        name: '',
        region: '',
        tz: TimeZone.browserTz,
        nameEdited: false, // user typed the location name; don't overwrite it with a lookup
        spot: null,        // saved spot currently selected, if any
        dateTouched: false, // once the user picks a date, stop auto-setting it to "today"
        day: null,
        solunar: null,
        weather: null,
        weatherLoading: false,
        lake: null,
        lakeLoading: false,
        rating: null,
    };
    const SPECIES_STORAGE_KEY = 'solunar.species';
    // Bumped on every location change so late responses for an old location are ignored
    let locationToken = 0;

    inputDate.value = TimeZone.todayIn(state.tz);

    MapPicker.init('map', (lat, lon) => {
        setLocation(lat, lon, { name: 'Dropped pin', source: 'map', reverse: true });
    });
    renderSpotList();
    loadSpecies();

    // --- Location ---
    function validateCoords(lat, lon) {
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90.';
        if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180.';
        return null;
    }

    function setLocation(lat, lon, { name = 'Custom Location', region = '', source = '', reverse = false, spot = null } = {}) {
        lat = Number(lat);
        lon = Number(lon);
        const invalid = validateCoords(lat, lon);
        if (invalid) {
            showError(invalid);
            return;
        }
        hideError();

        state.lat = lat;
        state.lon = lon;
        state.tz = TimeZone.lookup(lat, lon);
        state.spot = spot;
        if (!state.dateTouched) inputDate.value = TimeZone.todayIn(state.tz);

        valText('val-lat', lat.toFixed(4));
        valText('val-lon', lon.toFixed(4));
        inputManualLat.value = lat;
        inputManualLon.value = lon;
        state.nameEdited = false;
        setPlaceName(name, region);
        setStatus(reverse ? 'Looking up the place name...' : '');

        selectSpot.value = spot ? spot.id : '';
        btnDeleteSpot.disabled = !spot;
        selectTrophic.value = spot && spot.trophic ? spot.trophic : 'auto';
        inputWaterTemp.value = '';
        inputMeasuredDo.value = '';

        if (source !== 'map') MapPicker.show(lat, lon);

        const token = ++locationToken;
        updateSolunar();
        loadWeather();
        loadLake(token);
        if (reverse) nameLocation(token);
    }

    function setPlaceName(name, region) {
        state.name = name;
        state.region = region;
        inputLocName.value = name;
        valText('val-loc-region', region);
        updateLookupLink();
    }

    function setStatus(text) {
        valText('val-loc-status', text);
    }

    // The user typed a name: keep it, and rename the selected saved spot to match
    function renameLocation() {
        const name = inputLocName.value.trim();
        state.name = name;
        state.nameEdited = true;
        setStatus('');
        updateLookupLink();
        if (state.spot && name) {
            Spots.update(state.spot.id, { name });
            state.spot = Spots.get(state.spot.id);
            renderSpotList();
        }
    }

    async function nameLocation(token) {
        try {
            const place = await Geocode.reverse(state.lat, state.lon);
            if (token !== locationToken) return;
            setStatus('');
            // Don't overwrite a name the user typed while the lookup was running
            if (place && !state.nameEdited) setPlaceName(place.name, place.region);
        } catch (e) {
            console.warn('Reverse geocoding failed', e);
            if (token === locationToken) setStatus('');
        }
    }

    function geolocate() {
        setStatus('Acquiring GPS lock...');
        if (!navigator.geolocation) {
            showError("Geolocation is not supported by your browser");
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                setLocation(position.coords.latitude, position.coords.longitude,
                    { name: 'Current GPS Location', source: 'gps', reverse: true });
            },
            (error) => {
                showError("GPS Error: " + error.message);
                setStatus(state.lat === null ? 'GPS failed. Tap the map or search instead.' : '');
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    async function searchCity() {
        const query = inputCity.value.trim();
        if (!query) return;

        hideSearchResults();
        setStatus('Searching...');
        try {
            const places = await Geocode.search(query);
            if (places.length === 0) {
                showError("Location not found.");
                setStatus('');
            } else if (places.length === 1) {
                applyPlace(places[0]);
            } else {
                showSearchResults(places);
            }
        } catch (e) {
            console.error(e);
            showError("Network error while searching location.");
            setStatus('');
        }
    }

    function applyPlace(place) {
        setLocation(place.lat, place.lon, { name: place.name, region: place.region, source: 'search' });
    }

    function showSearchResults(places) {
        searchResults.replaceChildren(...places.map(place => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'search-result';
            btn.textContent = place.displayName;
            btn.addEventListener('click', () => {
                hideSearchResults();
                applyPlace(place);
            });
            const li = document.createElement('li');
            li.append(btn);
            return li;
        }));
        searchResults.hidden = false;
        setStatus(`${places.length} matches found. Pick one below.`);
        hideError();
    }

    function hideSearchResults() {
        searchResults.hidden = true;
        searchResults.replaceChildren();
    }

    // --- Saved spots ---
    function renderSpotList() {
        const spots = Spots.list().sort((a, b) => a.name.localeCompare(b.name));
        const placeholder = new Option(spots.length ? 'Select a saved spot' : 'No saved spots yet', '');
        selectSpot.replaceChildren(placeholder, ...spots.map(s => new Option(s.name, s.id)));
        selectSpot.value = state.spot ? state.spot.id : '';
        btnDeleteSpot.disabled = !state.spot;
    }

    function saveSpot() {
        if (state.lat === null) {
            showError('Set a location before saving a spot.');
            return;
        }
        // Use the name shown, unless it's a placeholder like "Dropped pin"
        let name = state.name;
        if (!name || GENERIC_NAMES.has(name)) name = (window.prompt('Name this spot:', '') || '').trim();
        if (!name) return;

        const spot = Spots.add({
            name, region: state.region, lat: state.lat, lon: state.lon,
            trophic: selectTrophic.value,
        });
        if (!spot) {
            showError('Could not save the spot. Browser storage may be disabled.');
            return;
        }
        state.spot = spot;
        setPlaceName(name, state.region);
        renderSpotList();
    }

    function deleteSpot() {
        if (!state.spot || !window.confirm(`Delete saved spot "${state.spot.name}"?`)) return;
        Spots.remove(state.spot.id);
        state.spot = null;
        renderSpotList();
    }

    // --- Solunar ---
    function updateSolunar() {
        if (state.lat === null || !inputDate.value) return;

        try {
            state.day = TimeZone.dayBounds(inputDate.value, state.tz);
            state.solunar = Solunar.computeDay(state.lat, state.lon, state.day);
            renderSolunar();
        } catch (e) {
            console.error(e);
            showError("Failed to calculate periods. Check console for details.");
        }
    }

    function renderSolunar() {
        const { periods, sunrise, sunset, phase } = state.solunar;
        const time = date => TimeZone.formatTime(date, state.tz);

        for (const [key, period] of Object.entries(periods)) {
            const win = period.window;
            valText(`val-${key}`, time(win && win.center));
            valText(`win-${key}`, win ? `${time(win.start)} – ${time(win.end)}` : 'No event this day');
            const badge = $(`badge-${key}`);
            badge.hidden = !period.alignedWith;
            if (period.alignedWith) badge.textContent = `☀ Aligns with ${period.alignedWith}`;
        }
        renderPeriodWeather();

        valText('val-sunrise', time(sunrise));
        valText('val-sunset', time(sunset));
        valText('val-phase-name', phase.name);
        valText('val-phase', `${phase.illumination}% illuminated · ${phase.waxing ? 'waxing' : 'waning'}`);

        valText('val-tz', `Times shown in ${state.tz} (${TimeZone.abbreviation(state.day.noon, state.tz)})`);
        updateRating();
    }

    // --- Species ---
    async function loadSpecies() {
        let saved = null;
        try {
            saved = localStorage.getItem(SPECIES_STORAGE_KEY);
        } catch (e) { /* storage blocked: start with General */ }

        const warning = $('species-warning');
        try {
            const { problems } = await Species.load();
            if (problems.length) {
                console.warn('species.json problems:', problems);
                warning.textContent = `species.json has ${problems.length} problem${problems.length === 1 ? '' : 's'}: ${problems.join('; ')}`;
                warning.hidden = false;
            }
        } catch (e) {
            console.error(e);
            warning.textContent = `Couldn't load species profiles (${e.message}). Using the built-in General settings. ` +
                'If you opened index.html straight from disk, run it from a web server instead.';
            warning.hidden = false;
        }
        renderSpeciesList(saved);
        renderSpeciesInfo();
        updateRating();
    }

    function renderSpeciesList(selectedId) {
        const groups = new Map();
        for (const p of Species.list()) {
            const group = p.group || 'Other';
            if (!groups.has(group)) groups.set(group, []);
            groups.get(group).push(p);
        }
        const options = [];
        for (const [group, members] of groups) {
            const el = document.createElement('optgroup');
            el.label = group;
            el.append(...members.map(p => new Option(p.name, p.id)));
            options.push(el);
        }
        selectSpecies.replaceChildren(...options);
        selectSpecies.value = Species.get(selectedId).id;
    }

    function currentSpecies() {
        return Species.get(selectSpecies.value);
    }

    function renderSpeciesInfo() {
        const sp = currentSpecies();
        const traits = [];
        if (sp.bladder === 'closed') traits.push('Closed swim bladder: pressure-sensitive');
        else if (sp.bladder === 'open') traits.push('Open swim bladder: handles pressure changes');
        traits.push(`Water ${sp.waterTempF.optimalMin}–${sp.waterTempF.optimalMax}°F`);
        traits.push(`Wind ${sp.wind.idealMinMph}–${sp.wind.idealMaxMph} mph`);
        traits.push(`Oxygen ${sp.oxygen.minMgL}+ mg/L`);
        valText('species-traits', traits.join(' · '));
        valText('species-notes', sp.notes || '');
    }

    // --- Rating ---
    function oxygenInput() {
        const measured = parseFloat(inputMeasuredDo.value);
        if (Number.isFinite(measured) && measured >= 0) return { measured };
        const tempF = parseFloat(inputWaterTemp.value);
        const trophicKey = effectiveTrophic();
        if (!Number.isFinite(tempF) || !trophicKey) return null;
        const elevation = state.weather && state.weather.elevation != null ? state.weather.elevation : 0;
        return { estimate: Lake.estimateOxygen(tempF, elevation, trophicKey) };
    }

    function updateRating() {
        if (!state.solunar) return;
        const species = currentSpecies();
        const waterTempF = parseFloat(inputWaterTemp.value);
        let rating;
        try {
            rating = Scoring.scoreDay({
                species,
                solunar: state.solunar,
                day: state.day,
                tz: state.tz,
                weather: state.weather,
                waterTempF: Number.isFinite(waterTempF) ? waterTempF : null,
                oxygen: oxygenInput(),
            });
        } catch (e) {
            console.error(e);
            showError('Failed to calculate the rating. Check console for details.');
            return;
        }
        state.rating = rating;
        renderRating(rating, species);
    }

    function renderStars(el, stars) {
        el.replaceChildren(...[1, 2, 3, 4].map(i => {
            const star = document.createElement('span');
            star.className = 'star ' + (stars >= i ? 'full' : stars >= i - 0.5 ? 'half' : 'empty');
            star.textContent = '★';
            return star;
        }));
        el.setAttribute('aria-label', `${stars} out of 4 stars`);
    }

    function renderRating(rating, species) {
        const time = date => TimeZone.formatTime(date, state.tz);
        valText('val-rating-title', `DAY RATING · ${species.name.toUpperCase()}`);
        valText('val-rating-score', rating.score.toFixed(1));
        renderStars($('val-rating'), rating.stars);
        valText('val-rating-label', rating.label);

        // When every period hits a hard stop there's no meaningful "best"
        const best = rating.best && !rating.best.vetoed ? rating.best : null;
        const shown = best || rating.best; // its reasons still explain the rating
        valText('val-rating-best', best ? `Best period: ${best.name} at ${time(best.center)}`
            : rating.best ? 'Every period is ruled out by water conditions' : 'No solunar periods this day');

        // Why: phase, the best period's sun alignment, then conditions, worst problems first
        const order = { veto: 0, down: 1, up: 2, info: 3 };
        const items = [...rating.general, ...(shown ? shown.notes : []),
            ...(shown ? [...shown.factors].sort((a, b) => order[a.kind] - order[b.kind]) : [])];
        const icons = { up: '▲', down: '▼', veto: '✖', info: '•' };
        $('val-rating-factors').replaceChildren(...items.map(item => {
            const li = document.createElement('li');
            li.className = `factor factor-${item.kind}`;
            const icon = document.createElement('span');
            icon.className = 'factor-icon';
            icon.textContent = icons[item.kind];
            li.append(icon, document.createTextNode(item.text));
            return li;
        }));

        for (const key of Object.keys(Solunar.PERIODS)) {
            const el = $(`score-${key}`);
            const period = rating.periods[key];
            el.hidden = !period;
            if (!period) continue;
            el.textContent = `${period.score.toFixed(1)} / 10${period === best ? ' · BEST' : ''}`;
            el.className = `period-score${period === best ? ' best' : ''}${period.vetoed ? ' vetoed' : ''}`;
        }
    }

    // --- Weather ---
    async function loadWeather() {
        if (state.lat === null || !inputDate.value) return;
        const request = { lat: state.lat, lon: state.lon, date: inputDate.value };
        const isCurrent = () => request.lat === state.lat && request.lon === state.lon && request.date === inputDate.value;

        state.weather = null;
        state.weatherLoading = true;
        renderWeather();
        try {
            const weather = await Weather.fetchDay(request.lat, request.lon, request.date, TimeZone.todayIn(state.tz));
            if (!isCurrent()) return;
            state.weather = weather;
        } catch (e) {
            if (!isCurrent()) return;
            console.error(e);
            state.weather = { error: e.message };
        }
        state.weatherLoading = false;
        renderWeather();
        renderLake(); // elevation feeds the oxygen estimate
    }

    function renderWeather() {
        const status = $('weather-status');
        const grid = $('weather-grid');
        const weather = state.weather;
        grid.hidden = true;
        renderPeriodWeather();

        if (state.weatherLoading) {
            status.textContent = 'Loading weather...';
            return;
        }
        if (!weather) return;
        if (weather.error) {
            status.textContent = `Weather unavailable: ${weather.error}`;
            return;
        }
        if (!weather.source) {
            status.textContent = 'No forecast yet. Forecasts reach about 15 days ahead.';
            return;
        }
        const summary = Weather.summarizeDay(weather, state.day);
        if (!summary) {
            status.textContent = 'No weather data for this day.';
            return;
        }

        const today = TimeZone.todayIn(state.tz);
        const date = inputDate.value;
        status.textContent = (date > today ? 'Forecast' : date === today ? "Today's forecast" : 'Recorded conditions')
            + (weather.source === 'archive' ? ' (historical archive)' : '') + ' · Open-Meteo';

        const round = v => (v == null ? '--' : Math.round(v));
        valText('val-temp', `${round(summary.high)}° / ${round(summary.low)}°`);
        valText('val-precip', `${summary.precipTotal.toFixed(2)} in`);
        valText('sub-precip', summary.precipChance != null ? `Up to ${summary.precipChance}% chance` : 'Day total');
        valText('val-wind', `${round(summary.windMax)} mph`);
        valText('sub-wind', `Mostly ${summary.windDir} · gusts ${round(summary.gustMax)} mph`);
        valText('val-clouds', `${round(summary.cloudAvg)}%`);
        valText('sub-clouds', cloudLabel(summary.cloudAvg));

        // Pressure "now" for today, otherwise at local noon
        const when = date === today ? new Date() : state.day.noon;
        const trend = Weather.pressureTrend(weather, when);
        if (trend) {
            const sign = trend.change > 0 ? '+' : trend.change < 0 ? '−' : '±';
            valText('val-pressure', `${trend.pressure.toFixed(2)} inHg`);
            valText('sub-pressure', `${trend.arrow} ${trend.label} (${sign}${Math.abs(trend.change).toFixed(2)} in 3 hrs)`);
            valText('when-pressure', `${date === today ? 'Now' : 'At'} ${TimeZone.formatTime(when, state.tz)}`);
        } else {
            valText('val-pressure', '--');
            valText('sub-pressure', '');
            valText('when-pressure', '');
        }
        grid.hidden = false;
    }

    function cloudLabel(pct) {
        if (pct == null) return '';
        if (pct < 20) return 'Clear';
        if (pct < 50) return 'Partly cloudy';
        if (pct < 80) return 'Mostly cloudy';
        return 'Overcast';
    }

    // Wind, rain chance and pressure trend at the center of each solunar period
    function renderPeriodWeather() {
        const weather = state.weather;
        for (const key of Object.keys(Solunar.PERIODS)) {
            const el = $(`wx-${key}`);
            const win = state.solunar && state.solunar.periods[key].window;
            const hour = win && weather && weather.hours ? Weather.hourAt(weather, win.center) : null;
            el.hidden = !hour;
            if (!hour) continue;

            const parts = [`${Math.round(hour.wind)} mph ${Weather.compass(hour.windDir)}`];
            if (hour.precipProb != null) parts.push(`${hour.precipProb}% rain`);
            else if (hour.precip > 0) parts.push(`${hour.precip.toFixed(2)} in rain`);
            const trend = Weather.pressureTrend(weather, win.center);
            if (trend) parts.push(`${trend.arrow} ${trend.label.toLowerCase()}`);
            el.textContent = parts.join(' · ');
        }
    }

    // --- Water body ---
    async function loadLake(token) {
        state.lake = null;
        state.lakeLoading = true;
        renderLake();
        try {
            const lake = await Lake.lookup(state.lat, state.lon);
            if (token !== locationToken) return;
            state.lake = lake;
        } catch (e) {
            if (token !== locationToken) return;
            console.error(e);
            state.lake = { error: true };
        }
        state.lakeLoading = false;
        renderLake();
    }

    function effectiveTrophic() {
        if (selectTrophic.value !== 'auto') return selectTrophic.value;
        return state.lake && state.lake.trophicKey ? state.lake.trophicKey : null;
    }

    function renderLake() {
        const lake = state.lake;
        const status = $('lake-status');
        const summary = $('lake-summary');
        summary.hidden = true;

        const autoLabel = lake && lake.trophicKey ? Lake.TROPHIC[lake.trophicKey].label : state.lakeLoading ? 'looking up...' : 'no data';
        selectTrophic.options[0].textContent = `Auto (${autoLabel})`;

        if (state.lat === null) {
            status.textContent = 'Drop a pin on a lake to look up water quality samples.';
        } else if (state.lakeLoading) {
            status.textContent = 'Looking up water quality samples...';
        } else if (!lake || lake.error) {
            status.textContent = 'Water quality lookup failed. Pick the trophic state manually or look it up.';
        } else if (!lake.found) {
            status.textContent = `No lake sampling data within ${lake.radius} miles of the pin. Pick the trophic state manually or look it up.`;
        } else {
            status.textContent = lake.widened
                ? `Nothing sampled within ${Lake.SEARCH_RADII_MI[0]} miles, so this uses sites up to ${lake.radius} miles away. Check the nearest site below is your lake.`
                : 'Water quality samples found near the pin.';
            renderLakeSummary(lake);
            summary.hidden = false;
        }
        renderOxygen();
    }

    function renderLakeSummary(lake) {
        valText('lake-class', lake.trophicKey
            ? `${Lake.TROPHIC[lake.trophicKey].label} (TSI ${Math.round(lake.tsi)})`
            : 'Not enough data to classify');

        const details = [];
        if (lake.trophicKey) details.push(Lake.TROPHIC[lake.trophicKey].blurb);
        if (lake.secchi != null) details.push(`Typical summer clarity ${(lake.secchi / 0.3048).toFixed(1)} ft`);
        if (lake.chlorophyll != null) details.push(`chlorophyll ${lake.chlorophyll.toFixed(1)} µg/L`);
        if (lake.phosphorus != null) details.push(`phosphorus ${Math.round(lake.phosphorus)} µg/L`);
        const years = lake.yearRange ? (lake.yearRange[0] === lake.yearRange[1] ? `${lake.yearRange[0]}` : `${lake.yearRange[0]}–${lake.yearRange[1]}`) : '';
        details.push(`${lake.sampleCount} samples from ${lake.siteCount} site${lake.siteCount === 1 ? '' : 's'}${years ? `, ${years}` : ''}`);
        if (lake.nearest) details.push(`Nearest site: ${lake.nearest.name} (${lake.nearest.miles.toFixed(1)} mi)`);
        if (lake.source) details.push(`Source: ${lake.source}`);
        valText('lake-detail', details.join(' · '));

        const hint = $('lake-hint');
        hint.hidden = !lake.hint;
        hint.textContent = lake.hint || '';
    }

    function renderOxygen() {
        renderOxygenCard();
        updateRating();
    }

    function renderOxygenCard() {
        const doValue = $('val-do');
        const doStatus = $('val-do-status');
        doStatus.className = 'data-sub';

        // A meter reading beats any estimate
        const measured = parseFloat(inputMeasuredDo.value);
        if (Number.isFinite(measured) && measured >= 0) {
            const status = Lake.oxygenStatus(measured);
            doValue.textContent = `${measured.toFixed(1)} mg/L`;
            doStatus.textContent = status.label;
            doStatus.classList.add(`do-${status.level}`);
            valText('val-do-detail', 'Measured value entered under Advanced.');
            return;
        }

        const tempF = parseFloat(inputWaterTemp.value);
        const hasTemp = Number.isFinite(tempF);
        const trophicKey = effectiveTrophic();
        if (!trophicKey || !hasTemp) {
            doValue.textContent = '--';
            doStatus.textContent = '';
            valText('val-do-detail', !trophicKey && !hasTemp
                ? 'Pick a trophic state and enter the water temperature to estimate oxygen.'
                : !trophicKey ? 'Pick a trophic state to estimate oxygen.' : 'Enter the surface water temperature to estimate oxygen.');
            return;
        }

        const elevation = state.weather && state.weather.elevation != null ? state.weather.elevation : null;
        const estimate = Lake.estimateOxygen(tempF, elevation || 0, trophicKey);
        const swings = estimate.afternoon - estimate.dawn >= 0.3;
        const status = Lake.oxygenStatus(estimate.dawn);
        doValue.textContent = swings
            ? `${estimate.dawn.toFixed(1)} – ${estimate.afternoon.toFixed(1)} mg/L`
            : `~${estimate.dawn.toFixed(1)} mg/L`;
        doStatus.textContent = status.label;
        doStatus.classList.add(`do-${status.level}`);

        const parts = [
            `Estimate for ${Lake.TROPHIC[trophicKey].label.toLowerCase()} water at ${Math.round(tempF)}°F`,
            `Fully saturated water would hold ${estimate.saturation.toFixed(1)} mg/L`
                + (elevation != null ? ` at ${Math.round(elevation * 3.28084).toLocaleString()} ft elevation` : ''),
        ];
        if (swings) parts.push('Lowest near dawn, highest mid-afternoon');
        valText('val-do-detail', parts.join('. ') + '.');
    }

    function updateLookupLink() {
        const usable = state.name && !GENERIC_NAMES.has(state.name);
        linkTrophicSearch.hidden = !usable;
        if (usable) {
            const query = `${state.name} ${state.region} trophic state`.replace(/\s+/g, ' ').trim();
            linkTrophicSearch.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        }
    }

    // --- Helpers ---
    function valText(id, text) {
        $(id).textContent = text;
    }

    function showError(msg) {
        errorMsg.textContent = msg;
        errorMsg.style.display = 'block';
    }

    function hideError() {
        errorMsg.style.display = 'none';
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
            setLocation(lat, lon, { name: 'Manual Coordinates', source: 'manual', reverse: true });
        } else {
            showError("Please enter both latitude and longitude.");
        }
    });

    selectSpot.addEventListener('change', () => {
        const spot = Spots.get(selectSpot.value);
        if (spot) setLocation(spot.lat, spot.lon, { name: spot.name, region: spot.region, source: 'spot', spot });
        else {
            state.spot = null;
            btnDeleteSpot.disabled = true;
        }
    });
    btnSaveSpot.addEventListener('click', saveSpot);
    btnDeleteSpot.addEventListener('click', deleteSpot);

    inputDate.addEventListener('change', () => {
        state.dateTouched = true;
        updateSolunar();
        loadWeather();
        renderOxygen();
    });

    selectTrophic.addEventListener('change', () => {
        if (state.spot) Spots.update(state.spot.id, { trophic: selectTrophic.value });
        renderOxygen();
    });
    inputWaterTemp.addEventListener('input', renderOxygen);
    inputMeasuredDo.addEventListener('input', renderOxygen);
    inputLocName.addEventListener('input', () => {
        state.nameEdited = true;
        setStatus('');
    });
    inputLocName.addEventListener('change', renameLocation);

    selectSpecies.addEventListener('change', () => {
        try {
            localStorage.setItem(SPECIES_STORAGE_KEY, selectSpecies.value);
        } catch (e) { /* storage blocked: choice lasts for this visit only */ }
        renderSpeciesInfo();
        updateRating();
    });

    // Initial Trigger
    geolocate();
});
