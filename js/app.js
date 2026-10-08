// Page wiring: location sources, date, the setup bar, tabs and rendering of every panel.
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
    const btnMissionPrev = $('btn-mission-prev');
    const btnMissionNext = $('btn-mission-next');
    const errorMsg = $('error-message');
    const selectTrophic = $('select-trophic');
    const linkTrophicSearch = $('link-trophic-search');
    const inputWaterTemp = $('input-water-temp');
    const inputMeasuredDo = $('input-measured-do');
    const inputMaxDepth = $('input-max-depth');
    const inputTurnoverTemp = $('input-turnover-temp');
    const inputThermocline = $('input-thermocline');
    const profileRows = $('profile-rows');
    const inputReadingNotes = $('input-reading-notes');
    const inputLocName = $('input-loc-name');
    const selectSpecies = $('select-species');

    // --- State ---
    const state = {
        lat: null,
        lon: null,
        source: '',         // where the location came from: gps, map, search, spot, manual, default
        name: '',
        region: '',
        tz: TimeZone.browserTz,
        nameEdited: false, // user typed the location name; don't overwrite it with a lookup
        spot: null,        // saved spot currently selected, if any
        dateTouched: false, // once the user picks a date, stop auto-setting it to "today"
        day: null,
        solunar: null,
        weather: null,         // the weather the rating uses: the forecast with the angler's adjustment
        weatherFetched: null,  // the forecast or archive as downloaded
        weatherOverride: null, // { fromHour, sky, rain, windMph, windDir, airTempF } or null
        weatherLoading: false,
        lagos: null,        // { lake, onShore, distanceM } from the LAGOS-US lake data, or null
        lagosLoading: false,
        lake: null,         // trophic state / water quality summary
        lakeLoading: false,
        fish: null,         // { index, lake } fish survey summary (FishDB), or null
        fishLoading: false,
        fishSelected: null, // species code whose details are open in the fish list
        rating: null,
        reasonsCount: 0,
        reasonsOpen: false,  // "Show all reasons" under the rating
        layers: null,       // Turnover.assess result: stratification, thermocline, turnover phase
    };
    const LOG_TEMP_DAYS = 2;     // a logged surface temp counts for the selected date this long
    const LOG_PROFILE_DAYS = 10; // a logged depth reading stays useful this long
    const OLD_SPECIES_KEY = 'solunar.species'; // the species was remembered here before v1.13
    const TAB_STORAGE_KEY = 'solunar.tab';
    const WX_STORAGE_PREFIX = 'solunar.wx.'; // + lat,lon (3 decimals) + '.' + date: the angler's weather
    const REASONS_SHOWN = 3;   // reasons under the rating before "Show all"
    const FT_PER_M = 3.28084;
    const ACRES_PER_HA = 2.47105;
    // LAGOS-US classes: RSVR_A = human-made or a lake heavily altered by a large dam;
    // RSVR_B = human-made (angular shape, no stream connection)
    const RESERVOIR_LABELS = { NL: 'Natural lake', RSVR_A: 'Dammed lake or reservoir', RSVR_B: 'Human-made reservoir' };
    const CONNECTIVITY_LABELS = {
        Isolated: 'No inlet or outlet streams',
        Headwater: 'Outlet stream only',
        Drainage: 'Streams flow in and out',
        DrainageLk: 'Streams flow in and out (lakes upstream)',
        Terminal: 'Inlet streams only',
        TerminalLk: 'Inlet streams only (lakes upstream)',
    };
    // Bumped on every location change so late responses for an old location are ignored
    let locationToken = 0;
    // A species restored from the session before the species list has loaded
    let pendingSpecies = null;

    // The location picker dialog. While it's open, picks only move the pin into `draft`
    // ({ lat, lon, name, region, source, spot, reverse, named, nameEdited, lake, current });
    // Done applies the draft, Cancel drops it.
    const locDialog = $('loc-dialog');
    const picker = { open: false, draft: null };
    const SAME_PLACE_MI = 0.25; // with no lake match, pins this close count as the same water
    const NAME_LAKE_M = 300;    // a pin this close to a lake is named after it, unless a creek is closer
    const waterTempNote = $('water-temp-note');
    const WATER_NOTE = 'Surface reading';
    // Shown when there's no GPS on the first load (mid-lake, on the LAGOS outline). The lake is
    // Geneva Lake; Lake Geneva is the city on its shore (PROJECT_STATE §6, 6c).
    const DEFAULT_LAKE = { lat: 42.565, lon: -88.505, name: 'Geneva Lake', region: 'Wisconsin' };
    // Where the coordinates came from, under the location button
    const SOURCE_TEXT = { gps: 'GPS', map: 'map pin', search: 'search', spot: 'saved spot', manual: 'typed in', default: 'default lake' };

    inputDate.value = TimeZone.todayIn(state.tz);

    MapPicker.init('map', (lat, lon) => {
        pick(lat, lon, { name: 'Dropped pin', source: 'map', reverse: true });
    });
    renderSpotList();
    loadSpecies();

    // --- Location ---
    // A coordinate for the latitude / longitude boxes: 5 decimals (about 1 m), no trailing zeros
    function coordText(value) {
        return String(+value.toFixed(5));
    }

    // The numbers in pasted or typed coordinates: brackets, degree signs and other symbols
    // are ignored, and an S or W after a number makes it negative ("42.5 N, 88.5 W").
    function coordNumbers(text) {
        return [...String(text).replace(/[−–]/g, '-').matchAll(/(-?\d+(?:\.\d+)?)\s*°?\s*([NSEW](?![a-z]))?/gi)]
            .map(m => Number(m[1]) * (m[2] && /[SW]/i.test(m[2]) && !m[1].startsWith('-') ? -1 : 1));
    }

    // Latitude and longitude from the two boxes; either box may hold both ("42.565, -88.505")
    function manualCoords() {
        const lat = coordNumbers(inputManualLat.value);
        const lon = coordNumbers(inputManualLon.value);
        if (lat.length === 2) return lat;
        if (lon.length === 2) return lon;
        if (lat.length === 1 && lon.length === 1) return [lat[0], lon[0]];
        return null;
    }

    function validateCoords(lat, lon) {
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90.';
        if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180.';
        return null;
    }

    // Applies a location to the whole page. `picked`: chosen in the picker, or the first
    // location on load (calls out the water temp and species afterwards). `restored`: brought
    // back from the session snapshot, so the entries restored with it are kept as they are.
    function setLocation(lat, lon, { name = 'Custom Location', region = '', source = '', reverse = false, spot = null, picked = false, restored = false } = {}) {
        lat = Number(lat);
        lon = Number(lon);
        const invalid = validateCoords(lat, lon);
        if (invalid) {
            showError(invalid);
            return;
        }
        hideError();

        // Where we were, to decide once the lake is known whether the water temp still applies
        const prev = state.lat === null ? null : {
            lat: state.lat, lon: state.lon,
            lakeId: state.lagos && state.lagos.lake ? state.lagos.lake.id : null,
            temp: inputWaterTemp.value,
        };

        state.lat = lat;
        state.lon = lon;
        state.source = source;
        state.tz = TimeZone.lookup(lat, lon);
        state.spot = spot;
        if (!state.dateTouched) inputDate.value = TimeZone.todayIn(state.tz);

        valText('val-lat', lat.toFixed(4));
        valText('val-lon', lon.toFixed(4));
        inputManualLat.value = coordText(lat);
        inputManualLon.value = coordText(lon);
        state.nameEdited = false;
        setPlaceName(name, region);
        setStatus(reverse ? 'Looking up the place name...' : '');
        valText('loc-coords', `${lat.toFixed(4)}, ${lon.toFixed(4)}${SOURCE_TEXT[source] ? ` · ${SOURCE_TEXT[source]}` : ''}`);
        if (source !== 'default') $('gps-notice').hidden = true; // a real location: the "no GPS" notice is done

        selectSpot.value = spot ? spot.id : '';
        btnDeleteSpot.disabled = !spot;
        selectTrophic.value = spot && spot.trophic ? spot.trophic : 'auto';
        // The water temp is kept for now: settleWaterTemp clears it if this is a different lake
        inputMeasuredDo.value = '';
        inputMaxDepth.value = spot && spot.maxDepthFt ? spot.maxDepthFt : '';
        inputTurnoverTemp.value = spot && spot.turnoverTempF ? spot.turnoverTempF : '';
        inputThermocline.value = '';
        inputReadingNotes.value = '';
        profileRows.replaceChildren();
        valText('reading-status', '');
        renderLog();

        if (source !== 'map') MapPicker.show(lat, lon);
        MapPicker.showLakeOutline(null);

        const token = ++locationToken;
        updateSolunar();
        loadWeather();
        const lagos = loadLagos(token);
        lagos.then(match => {
            if (token === locationToken && !restored) settleWaterTemp(prev, match, picked);
        });
        loadLake(token, lagos);
        loadFish(token, lagos);
        if (reverse) nameLocation(token, lagos);
    }

    // Same water as before? Both matched to lakes: the same lake. Neither matched: pins
    // within SAME_PLACE_MI. One matched and one not: different water.
    function sameWater(prev, match, lat, lon) {
        if (!prev) return false;
        const lakeId = match && match.lake ? match.lake.id : null;
        if (prev.lakeId != null || lakeId != null) return prev.lakeId === lakeId;
        return Spots.milesBetween(prev.lat, prev.lon, lat, lon) <= SAME_PLACE_MI;
    }

    // The surface temp stays on the same lake (even when it was empty) and is cleared on a
    // different one. After a pick it's called out either way, so it gets checked.
    function settleWaterTemp(prev, match, picked) {
        const same = sameWater(prev, match, state.lat, state.lon);
        const old = prev ? prev.temp : '';
        if (!same && inputWaterTemp.value !== '') {
            inputWaterTemp.value = '';
            renderOxygen();
        }
        if (!picked) return;

        // Short notes: the water column is narrow on phones
        const logged = currentSurfaceTemp();
        let text;
        if (logged && logged.source === 'log') {
            const [, m, d] = logged.date.split('-').map(Number);
            text = `Using log: ${logged.value}°F (${m}/${d})`;
        } else if (same && old !== '') {
            text = `Same lake: kept ${old}°F`;
        } else if (old !== '') {
            text = 'New lake: temp cleared';
        } else {
            text = "Enter today's temp";
        }
        callOut(inputWaterTemp, waterTempNote, text);
        callOut(selectSpecies, $('species-note'), selectSpecies.value ? 'Check the species' : 'Pick a species');
    }

    // Draws the eye to a setup-bar field (amber pulse, then an amber border until it's used)
    function callOut(field, note, text) {
        clearTimeout(noteTimers.get(note)); // replaces a confirmation still showing
        noteTimers.delete(note);
        setNote(note, text, 'attention');
        const group = field.closest('.input-group');
        group.classList.remove('attention');
        void group.offsetWidth; // restart the pulse
        group.classList.add('attention');
    }

    function setPlaceName(name, region) {
        state.name = name;
        state.region = region;
        if (!picker.draft) inputLocName.value = name; // don't overwrite a pick in progress
        valText('val-loc-region', region);
        renderLocSummary();
        updateLookupLink();
    }

    // The location button on the setup bar: the place name and region
    function renderLocSummary() {
        valText('loc-summary-name', state.name || (state.lat !== null ? `${state.lat.toFixed(3)}, ${state.lon.toFixed(3)}` : 'Pick a location'));
        valText('loc-summary-region', state.region ? `· ${state.region}` : '');
    }

    function setStatus(text) {
        valText('val-loc-status', text);
    }

    // A name typed in the picker (applied with Done): keep it, and rename the selected saved
    // spot to match
    function renameLocation(name) {
        name = name.trim();
        state.name = name;
        renderLocSummary();
        state.nameEdited = true;
        setStatus('');
        updateLookupLink();
        if (state.spot && name) {
            Spots.update(state.spot.id, { name });
            state.spot = Spots.get(state.spot.id);
            renderSpotList();
        }
    }

    // A lake's display name and note (data/lake_names.json via Geocode), else the lake data's
    // name. Never fails: a missing or older geocode.js (a phone's cache can mix versions after
    // an upload) left pin names stuck on "Looking up the place name...".
    async function labelLake(lake) {
        try {
            if (Geocode.lakeLabel) return await Geocode.lakeLabel(lake);
        } catch (e) {
            console.warn('Lake names unavailable', e);
        }
        return { name: lake.name, note: '' };
    }

    // A matched lake's label, whether or not it has been looked up yet
    function lakeLabelOf(match) {
        return match.label || { name: match.lake.name, note: '' };
    }

    // Names a pin; onName(name, region) can be called twice (a nearby lake first, then a
    // closer creek). Returns whether a name was found.
    // - In a lake of the lake data (match): that lake, with no network lookup.
    // - Within NAME_LAKE_M of one: that lake at once, then the online lookup; a creek or other
    //   water it finds closer to the pin than the lake replaces it (the user's rule).
    // - Otherwise: whatever the online lookup finds (water first, else the town).
    async function namePin(lat, lon, match, onName) {
        const inLake = match && !match.onShore ? lakeLabelOf(match) : null;
        if (inLake && inLake.name) {
            onName(inLake.name, match.lake.stateName || '');
            return true;
        }
        let near = null;
        try {
            near = await LakeDB.lakeAt(lat, lon, NAME_LAKE_M);
            if (near) near.label = await labelLake(near.lake);
        } catch (e) {
            console.warn('Lake data unavailable', e);
        }
        const lakeName = near && lakeLabelOf(near).name ? lakeLabelOf(near).name : null;
        if (lakeName) onName(lakeName, near.lake.stateName || '');
        let place = null;
        try {
            place = await Geocode.reverse(lat, lon);
        } catch (e) {
            console.warn('Reverse geocoding failed', e);
        }
        if (!place) return !!lakeName;
        if (!lakeName) onName(place.name, place.region);
        else if (place.isWater && place.distanceM != null && place.distanceM < (near.distanceM || 0)) onName(place.name, place.region || near.lake.stateName || '');
        return true;
    }

    // The page's location, named after setLocation (unless the user typed a name meanwhile)
    async function nameLocation(token, lagosPromise) {
        try {
            const match = await lagosPromise;
            if (token !== locationToken) return;
            await namePin(state.lat, state.lon, match, (name, region) => {
                if (token === locationToken && !state.nameEdited) setPlaceName(name, region);
            });
        } catch (e) {
            console.warn('Naming the location failed', e);
        } finally {
            if (token === locationToken) setStatus(''); // never left "Looking up…"
        }
    }

    function geolocate() {
        setStatus('Finding GPS…');
        if (!navigator.geolocation) {
            gpsFailed(null);
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                $('gps-notice').hidden = true;
                // picked: the first location on load calls out water temp and species too
                pick(position.coords.latitude, position.coords.longitude,
                    { name: 'Current GPS Location', source: 'gps', reverse: true, picked: true });
            },
            gpsFailed,
            { enableHighAccuracy: true, timeout: 10000 }
        );
    }

    // No GPS: on the first load the page shows the default lake, with a quiet notice saying
    // why (many people block GPS on purpose). Pressed in the picker: the reason there.
    function gpsFailed(error) {
        const denied = !!error && error.code === error.PERMISSION_DENIED;
        setStatus('');
        if (picker.open) {
            showError(denied ? 'GPS blocked: allow location in site settings' : 'No GPS fix: use the map or search', 'notice');
        }
        if (state.lat !== null) return;
        setLocation(DEFAULT_LAKE.lat, DEFAULT_LAKE.lon,
            { name: DEFAULT_LAKE.name, region: DEFAULT_LAKE.region, source: 'default', picked: true });
        if (picker.open && !picker.draft) renderDraft();
        valText('gps-notice-text', `${!error ? 'No GPS' : denied ? 'GPS blocked' : 'No GPS fix'}: showing ${DEFAULT_LAKE.name}`);
        valText('gps-notice-help', denied ? 'To use GPS, allow it in site settings' : '');
        $('gps-notice').hidden = false;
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
        pick(place.lat, place.lon, { name: place.name, region: place.region, source: 'search' });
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
    // The location the picker shows: the pick in progress, else the page's location
    function pickTarget() {
        return picker.draft || state;
    }

    function renderSpotList() {
        const target = pickTarget();
        const spots = Spots.list().sort((a, b) => a.name.localeCompare(b.name));
        const placeholder = new Option(spots.length ? 'Saved spots…' : 'No saved spots yet', '');
        selectSpot.replaceChildren(placeholder, ...spots.map(s => new Option(s.name, s.id)));
        selectSpot.value = target.spot ? target.spot.id : '';
        btnDeleteSpot.disabled = !target.spot;
    }

    // Ties the picked location to a spot (and its name)
    function setTargetSpot(spot, name) {
        const draft = picker.draft;
        if (draft) {
            draft.spot = spot;
            draft.name = name;
            draft.named = true;
            renderDraft();
        } else {
            state.spot = spot;
            setPlaceName(name, state.region);
            renderSpotList();
        }
    }

    // Saves the location shown in the picker (the pin, if one was just dropped)
    async function saveSpot() {
        const target = pickTarget();
        if (target.lat === null) {
            showError('Set a location before saving a spot.');
            return;
        }
        const draft = picker.draft;
        if (draft && draft.lakePromise) await draft.lakePromise;
        if (picker.draft !== draft) return; // closed or picked again while the lake loaded
        const match = draft ? draft.lake : state.lagos;
        const lake = match && match.lake;
        // The lake readings only belong to the spot when it's on the page's current water
        const here = !draft || draft.current || sameWater(
            state.lat === null ? null : { lat: state.lat, lon: state.lon, lakeId: state.lagos && state.lagos.lake ? state.lagos.lake.id : null },
            match, draft.lat, draft.lon);
        const fields = {
            region: target.region, lat: target.lat, lon: target.lon,
            lakeId: lake ? lake.id : null,
            trophic: here ? selectTrophic.value : 'auto',
            maxDepthFt: here ? fieldNum(inputMaxDepth) || null : null,
            turnoverTempF: here ? fieldNum(inputTurnoverTemp) || null : null,
        };

        // Already have a spot on this lake (or right here)? Offer to move that spot to this
        // pin instead of making a near-duplicate. Its name and reading log are kept.
        const existing = target.spot ? null : Spots.sameLakeSpot(target.lat, target.lon, fields.lakeId, lake ? lake.areaHa : null);
        if (existing) {
            const where = existing.miles < 0.05 ? 'at this location' : `${existing.miles.toFixed(1)} mi from this pin`;
            if (window.confirm(`You already have a saved spot "${existing.spot.name}" ${where}.\n\n`
                + 'Update that spot to this location? Its name and reading log are kept.\n\n'
                + 'OK = update it · Cancel = choose something else')) {
                Spots.update(existing.spot.id, fields);
                const spot = Spots.get(existing.spot.id);
                setTargetSpot(spot, spot.name);
                return;
            }
            if (!window.confirm('Save this as a new, separate spot instead?')) return;
        }

        // Use the name shown, unless it's a placeholder like "Dropped pin"
        let name = target.name;
        if (!name || GENERIC_NAMES.has(name)) name = (window.prompt('Name this spot:', '') || '').trim();
        if (!name) return;

        const spot = Spots.add({ name, ...fields });
        if (!spot) {
            showError('Could not save the spot. Browser storage may be disabled.');
            return;
        }
        setTargetSpot(spot, name);
    }

    function deleteSpot() {
        const spot = pickTarget().spot;
        if (!spot || !window.confirm(`Delete saved spot "${spot.name}"?`)) return;
        Spots.remove(spot.id);
        if (state.spot && state.spot.id === spot.id) state.spot = null;
        if (picker.draft && picker.draft.spot && picker.draft.spot.id === spot.id) picker.draft.spot = null;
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
        renderSunDetails(state.solunar.sun, time);
        valText('val-phase-name', phase.name);
        valText('val-phase', `${phase.illumination}% illuminated · ${phase.waxing ? 'waxing' : 'waning'}`);

        valText('val-tz', `Times shown in ${state.tz} (${TimeZone.abbreviation(state.day.noon, state.tz)})`);
        updateRating();
    }

    // Solar noon, daylength and the twilight table
    function renderSunDetails(sun, time) {
        valText('val-solar-noon', time(sun.solarNoon));
        const alt = sun.noonAltitude != null ? Math.round(sun.noonAltitude * 10) / 10 : null;
        valText('sub-solar-noon', alt == null ? '' : `Sun ${Math.abs(alt).toFixed(1)}° ${alt >= 0 ? 'above' : 'below'} the horizon`);

        const hm = ms => {
            const totalMin = Math.round(ms / 60000);
            return `${Math.floor(totalMin / 60)}h ${String(totalMin % 60).padStart(2, '0')}m`;
        };
        const length = sun.dayLengthMs;
        valText('val-daylength', length == null ? '--' : length === 0 ? 'No sun' : length >= 86400000 ? '24h' : hm(length));
        let change = '';
        if (sun.dayLengthChangeMs != null && length > 0 && length < 86400000) {
            const sec = Math.round(sun.dayLengthChangeMs / 1000);
            const abs = Math.abs(sec);
            const amount = abs >= 60 ? `${Math.floor(abs / 60)}m ${String(abs % 60).padStart(2, '0')}s` : `${abs}s`;
            change = sec === 0 ? 'Same as yesterday' : `${sec > 0 ? '+' : '−'}${amount} vs yesterday`;
        } else if (length === 0) change = 'Sun stays below the horizon';
        else if (length >= 86400000) change = 'Sun stays up all day';
        valText('sub-daylength', change);

        // When a twilight doesn't start or end today (far north): see Solunar sunDetails
        const allDay = { night: 'All night', light: 'Never this dark', dark: 'Never this light' };
        for (const kind of ['civil', 'nautical', 'astronomical']) {
            const tw = sun.twilight[kind];
            for (const edge of ['dawn', 'dusk']) {
                valText(`tw-${kind}-${edge}`, tw[edge] ? time(tw[edge]) : tw.all ? allDay[tw.all] : '—');
            }
        }
    }

    // --- Species ---
    async function loadSpecies() {
        // Every visit starts with no species picked (the user's call), so a choice saved by an
        // earlier version isn't wanted
        try {
            localStorage.removeItem(OLD_SPECIES_KEY);
        } catch (e) { /* storage blocked */ }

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
        renderSpeciesList();
        renderSpeciesInfo();
        updateRating();
    }

    function renderSpeciesList() {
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
        // No species until one is picked (the rating uses General meanwhile)
        const none = new Option('Pick a species…', '');
        none.disabled = true;
        // Restored from the session, or picked while the list was loading
        const picked = pendingSpecies || selectSpecies.value;
        pendingSpecies = null;
        selectSpecies.replaceChildren(none, ...options);
        selectSpecies.value = Species.list().some(p => p.id === picked) ? picked : '';
    }

    // The species picked, or General while none is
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
    function savedSpot() {
        return state.spot ? Spots.get(state.spot.id) : null;
    }

    // Surface temperature for a date: the day's own from the Trip Planner (it wins on that day,
    // on this page and in the planner alike), else the setup bar's, else a reading logged for
    // this spot within a couple of days
    function currentSurfaceTemp(date = inputDate.value) {
        if (typeof Trip !== 'undefined' && Trip.loadWaterOverride && state.lat != null) {
            const override = Trip.loadWaterOverride(state.lat, state.lon, date);
            if (override != null) return { value: override, source: 'planner' };
        }
        const typed = fieldNum(inputWaterTemp);
        if (Number.isFinite(typed)) return { value: typed, source: 'entered' };
        return loggedSurfaceTemp(date);
    }

    // A surface temperature logged for this spot within a couple of days of the date
    function loggedSurfaceTemp(date) {
        const logged = Spots.latestReading(savedSpot(), date, LOG_TEMP_DAYS, r => Number.isFinite(r.surfaceF));
        return logged ? { value: logged.surfaceF, source: 'log', date: logged.date } : null;
    }

    // Temperatures at depth: the rows being entered, else the spot's latest logged reading
    function currentProfile(date = inputDate.value) {
        const rows = readProfileRows();
        if (rows.length >= 2) return { summary: Turnover.profileSummary(rows), source: 'entered' };
        const logged = Spots.latestReading(savedSpot(), date, LOG_PROFILE_DAYS, r => (r.profile || []).length >= 2);
        return logged ? { summary: Turnover.profileSummary(logged.profile), source: 'log', date: logged.date } : null;
    }

    function lakeElevationM() {
        if (state.weather && state.weather.elevation != null) return state.weather.elevation;
        const lake = state.lagos && state.lagos.lake;
        return lake && lake.elevationM != null ? lake.elevationM : null;
    }

    // temp: the surface temperature to estimate from ({ value } or null)
    function oxygenInput(temp = currentSurfaceTemp()) {
        const measured = fieldNum(inputMeasuredDo);
        if (Number.isFinite(measured) && measured >= 0) return { measured };
        const trophic = effectiveTrophic();
        if (!temp || !trophic) return null;
        return { estimate: Lake.estimateOxygen(temp.value, lakeElevationM() || 0, trophic) };
    }

    // ownTurnover false: what the model estimates without the angler's turnover temperature.
    // date / noon / temp: the day to assess (the page's date unless given) and its surface temp.
    function assessLayers(ownTurnover = true, {
        date = inputDate.value, noon = state.day ? state.day.noon : null, temp = currentSurfaceTemp(date),
    } = {}) {
        if (state.lat === null || !noon) return null;
        const lake = state.lagos && state.lagos.lake;
        const depth = maxDepthFt();
        const profile = currentProfile(date);
        const loggedThermocline = Spots.latestReading(savedSpot(), date, LOG_PROFILE_DAYS, r => Number.isFinite(r.thermoclineFt));
        return Turnover.assess({
            lat: state.lat,
            date: noon,
            surfaceF: temp ? temp.value : null,
            trend: Spots.trend(savedSpot(), date),
            maxDepthFt: depth ? depth.ft : null,
            areaHa: lake ? lake.areaHa : null,
            lengthM: lake ? lake.lengthM : null,
            trophic: effectiveTrophic(),
            profile: profile ? profile.summary : null,
            turnoverOverrideF: ownTurnover ? fieldNum(inputTurnoverTemp) || null : null,
            thermoclineOverrideFt: fieldNum(inputThermocline) || (loggedThermocline ? loggedThermocline.thermoclineFt : null),
        });
    }

    // One day's rating for this lake, species and the angler's readings. The main page rates its
    // date with it and the Trip Planner every day of its range (Trip.init's rateDay), so the two
    // rate a day the same way. temp: the day's surface temperature ({ value, source }) or null
    // (the layers model then estimates one). Throws if scoring fails.
    function rateDay({ date, day, solunar, weather, temp }) {
        const species = currentSpecies();
        const trophic = effectiveTrophic();
        const layers = assessLayers(true, { date, noon: day.noon, temp });
        const surfaceF = temp ? temp.value : layers && layers.surfaceF != null ? layers.surfaceF : null;
        const season = layers ? layers.season : Turnover.seasonFromDate(day.noon, state.lat);
        const seasonPhase = Species.phaseFor(species, surfaceF, season, !!layers && layers.phase === 'turnover', null,
            { date: day.noon, lat: state.lat });
        const input = {
            species,
            solunar,
            day,
            tz: state.tz,
            weather,
            waterTempF: surfaceF,
            oxygen: oxygenInput(temp),
            seasonPhase,
            turnover: layers ? Turnover.factor(layers, species, trophic) : null,
            sunAltitude: d => Solunar.sunHeight(state.lat, state.lon, d),
            moonLight: d => Solunar.moonLight(state.lat, state.lon, d),
            clarityFt: lakeClarityFt(),
            coolRefuge: Turnover.coolRefuge(layers, trophic),
            lakeAreaHa: state.lagos && state.lagos.lake ? state.lagos.lake.areaHa : null,
        };
        return { species, layers, surfaceF, season, seasonPhase, rating: Scoring.scoreDay(input), hourly: Scoring.scoreHours(input) };
    }

    function updateRating() {
        if (!state.solunar) return;
        const temp = currentSurfaceTemp();
        // The day's own planner temp is in use: say so under the setup bar's field
        if (temp && temp.source === 'planner') setNote(waterTempNote, `Plan: ${temp.value}°F this day`);
        else if ((waterTempNote.dataset.text || '').startsWith('Plan:')) setNote(waterTempNote, WATER_NOTE);
        let day;
        try {
            day = rateDay({ date: inputDate.value, day: state.day, solunar: state.solunar, weather: state.weather, temp });
        } catch (e) {
            console.error(e);
            showError('Failed to calculate the rating. Check console for details.');
            return;
        }
        state.layers = day.layers;
        renderLayers(day.layers);
        renderLogNotes(day.layers);
        state.rating = day.rating;
        renderRating(day.rating, day.species);
        renderBiteChart(day.hourly);
        renderWhereToLook(day.species, day.seasonPhase, day.surfaceF, day.season, day.layers, day.rating);
        renderFish(); // the target species leads the fish list
        scheduleTripSync();
    }

    // The Trip Planner follows the page's lake, species and readings, but only while its tab is
    // open (it re-rates every day of its range and downloads weather for it), and once per burst:
    // a location change updates the rating several times as its data arrives. Opening the tab
    // syncs it (showTab).
    let tripSyncTimer = null;
    function scheduleTripSync() {
        if ($('tab-trip').hidden) return;
        clearTimeout(tripSyncTimer);
        tripSyncTimer = setTimeout(syncTripContext, 300);
    }

    function renderBiteChart(hourly) {
        const now = new Date();
        BiteChart.render(
            { root: $('bite-chart'), best: $('bite-best'), plot: $('bite-plot'), detail: $('bite-detail') },
            { hours: hourly.hours, best: hourly.best, periods: state.solunar.periods, tz: state.tz,
              now: now >= state.day.start && now < state.day.end ? now : null });
    }

    // --- Lake layers & turnover ---
    function renderLayers(layers) {
        const box = $('layers-display');
        box.hidden = !layers;
        if (!layers) return;
        valText('layers-label', layers.label);
        const s = layers.stratification;
        const details = [];
        const strat = {
            stratified: 'Stratifies in summer',
            intermittent: 'May stratify on and off in summer',
            mixed: 'Mixes all summer (no lasting thermocline)',
            unknown: `Depth unknown: about ${Math.round(s.probability * 100)}% of lakes like this stratify`,
        }[s.cls];
        details.push(`${strat} (${s.basis})`);
        if (layers.thermoclineFt) details.push(`Thermocline ~${layers.thermoclineFt} ft (${layers.thermoclineSource === 'estimate' ? 'estimate for this time of year' : layers.thermoclineSource})`);
        if (s.cls !== 'mixed') {
            const own = fieldNum(inputTurnoverTemp) ? 'your value' : 'estimate for this latitude and depth';
            details.push(`Fall turnover around ${Math.round(layers.turnoverTempF)}°F, likely ${Math.round(layers.window[0])}–${Math.round(layers.window[1])}°F (${own})`);
        }
        const trendNote = Spots.trend(savedSpot(), inputDate.value) ? ' (from your log)' : '';
        details.push(`Water ${layers.season === 'warming' ? 'warming (spring and summer)' : 'cooling (fall)'}${trendNote}`);
        if (layers.measured) details.push('Using your temperatures at depth');
        valText('layers-detail', details.join(' · '));
    }

    // Under each My Log field: whether the rating uses the angler's value or an estimate (and
    // which estimate)
    function renderLogNotes(layers) {
        const lake = state.lagos && state.lagos.lake;
        const lakeFt = lake && lake.maxDepthM != null ? Math.round(lake.maxDepthM * FT_PER_M) : null;
        const noLocation = 'Estimated once a location is set';

        setNote($('note-max-depth'), fieldNum(inputMaxDepth) > 0
            ? `Using yours${lakeFt ? ` (lake data ${lakeFt} ft)` : ''}`
            : lakeFt ? `Using lake data: ${lakeFt} ft`
            : 'Not on record: estimated from lake size');

        const oxygen = oxygenInput();
        setNote($('note-measured-do'), oxygen && oxygen.measured != null ? 'Using your reading'
            : oxygen ? `Using estimate: ~${oxygen.estimate.dawn.toFixed(1)} mg/L at dawn`
            : 'Needs water temp and trophic state');

        let turnover = noLocation;
        if (fieldNum(inputTurnoverTemp)) {
            const est = assessLayers(false);
            turnover = `Using yours${est ? ` (estimate ~${Math.round(est.turnoverTempF)}°F)` : ''}`;
        } else if (layers) {
            turnover = `Using estimate: ~${Math.round(layers.turnoverTempF)}°F`;
        }
        setNote($('note-turnover-temp'), turnover);

        let thermocline = noLocation;
        const logged = Spots.latestReading(savedSpot(), inputDate.value, LOG_PROFILE_DAYS, r => Number.isFinite(r.thermoclineFt));
        if (fieldNum(inputThermocline)) thermocline = 'Using yours';
        else if (logged) {
            const [, m, d] = logged.date.split('-').map(Number);
            thermocline = `Using your log: ${logged.thermoclineFt} ft (${m}/${d})`;
        } else if (layers && layers.thermoclineFt) {
            thermocline = layers.thermoclineSource === 'depth reading'
                ? `Using your temps at depth: ~${layers.thermoclineFt} ft`
                : `Using estimate: ~${layers.thermoclineFt} ft`;
        } else if (layers) thermocline = 'None expected now';
        setNote($('note-thermocline'), thermocline);
    }

    // --- Where to look ---
    function renderWhereToLook(species, seasonPhase, surfaceF, season, layers, rating) {
        const body = $('where-body');
        const status = $('where-status');
        if (!seasonPhase || surfaceF == null) {
            body.hidden = true;
            status.hidden = false;
            status.textContent = 'Enter the surface water temperature (top of the page) to see the seasonal pattern for the target species.';
            return;
        }
        status.hidden = true;
        body.hidden = false;
        valText('where-phase', `${species.name}: ${seasonPhase.name}`);
        valText('where-season', `${Math.round(surfaceF)}°F · ${season}`);

        let depth = seasonPhase.depthFt;
        const band = seasonPhase.thermocline;
        if (band && layers && layers.thermoclineFt && layers.stratification.cls !== 'mixed') {
            const th = layers.thermoclineFt;
            const maxFt = maxDepthFt();
            let lo = Math.max(1, th - (band.aboveFt || 0));
            let hi = th + (band.belowFt || 0);
            if (maxFt) hi = Math.min(hi, Math.round(maxFt.ft));
            depth += ` · Here: about ${lo}–${hi} ft (thermocline ~${th} ft, ${layers.thermoclineSource})`;
        }
        // Typical depths can exceed a shallow lake's depth
        const lakeMax = maxDepthFt();
        const deepest = Math.max(0, ...(seasonPhase.depthFt.match(/\d+/g) || []).map(Number));
        if (lakeMax && deepest > lakeMax.ft) {
            depth += ` · This lake is only about ${Math.round(lakeMax.ft)} ft deep, so look in its deepest water`;
        }
        valText('where-depth', depth);
        valText('where-where', seasonPhase.where);
        valText('where-when', seasonPhase.when);
        valText('where-mood', seasonPhase.mood);

        const bigFish = $('where-bigfish');
        bigFish.hidden = !seasonPhase.bigFish;
        bigFish.textContent = seasonPhase.bigFish ? `Big fish: ${seasonPhase.bigFish}` : '';
        $('where-regs').hidden = !seasonPhase.closedSeason;

        const extras = [];
        if (seasonPhase.notes) extras.push(seasonPhase.notes);
        if (layers && layers.phase === 'turnover') {
            extras.push('During turnover: fish shallow water (5 ft or less), windy banks and inflows; avoid murky, smelly water; try a part of the lake that has already turned or hasn\'t yet; cover water with moving baits.');
        }
        const extra = $('where-extra');
        extra.hidden = !extras.length;
        extra.textContent = extras.join(' ');
        renderFishNotes(species, seasonPhase);

        // Today's conditions: what the weather or lake is doing, then what that means for the species
        const tips = conditionTips(species, layers, rating);
        $('where-tips').hidden = !tips.length;
        $('where-conditions').replaceChildren(...tips.map(([label, text]) => {
            const p = document.createElement('p');
            p.className = 'where-tip';
            const strong = document.createElement('strong');
            strong.textContent = `${label}. `;
            p.append(strong, document.createTextNode(text));
            return p;
        }));
    }

    // The species' condition notes that apply to today's weather and this lake
    function conditionTips(species, layers, rating) {
        const c = species.conditions || {};
        const tips = [];
        const summary = state.weather && state.weather.hours && state.day ? Weather.summarizeDay(state.weather, state.day) : null;
        if (summary) {
            if (c.sun && summary.cloudAvg != null) {
                const cloud = Math.round(summary.cloudAvg);
                tips.push([cloud < 40 ? `Bright, sunny day (${cloud}% cloud)` : cloud > 70 ? `Overcast day (${cloud}% cloud)`
                    : `Mix of sun and cloud (${cloud}% cloud)`, c.sun]);
            }
            if (c.wind && summary.windMax != null && summary.windMax >= Math.max(5, species.wind.idealMinMph)) {
                tips.push([`Wind up to ${Math.round(summary.windMax)} mph from the ${summary.windDir}`, c.wind]);
            }
            const trend = Weather.pressureTrend(state.weather, state.day.noon);
            if (c.front && trend && Math.abs(trend.change) >= 0.02) {
                tips.push([trend.change > 0 ? 'Pressure rising (a front has passed)' : 'Pressure falling (a front is coming)', c.front]);
            }
            if (c.rain && summary.precipTotal >= 0.1) tips.push([`Rain today (${summary.precipTotal.toFixed(2)} in)`, c.rain]);
        }
        const best = rating && rating.best;
        const solunar = state.solunar;
        if (c.night && best && solunar && solunar.sunrise && solunar.sunset && (best.center < solunar.sunrise || best.center >= solunar.sunset)) {
            tips.push(["Today's best period is at night", c.night]);
        }
        const lake = state.lagos && state.lagos.lake;
        if (c.clarity && lake && lake.secchiM != null) {
            const ft = Math.round(lake.secchiM * FT_PER_M);
            const kind = ft >= 10 ? 'clear' : ft >= 5 ? 'moderately clear' : 'stained or murky';
            tips.push([`Water clarity about ${ft} ft (${kind})`, c.clarity]);
        }
        const trophic = effectiveTrophic();
        if (c.lowOxygen && trophic && trophic.tsi >= 50 && layers && layers.phase === 'stratified') tips.push(['Fertile lake with a thermocline: little oxygen down deep', c.lowOxygen]);
        return tips;
    }

    // --- Temperatures at depth and the spot log ---
    function addProfileRow(values = {}) {
        const row = document.createElement('div');
        row.className = 'profile-row';
        const field = (cls, placeholder, step, value) => {
            const input = document.createElement('input');
            input.type = 'number';
            input.step = step;
            input.className = cls;
            input.placeholder = placeholder;
            if (value != null) input.value = value;
            input.addEventListener('change', updateRating); // applies on leaving the field, like the others
            return input;
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-primary btn-danger btn-small';
        remove.textContent = '✕';
        remove.title = 'Remove this depth';
        remove.addEventListener('click', () => { row.remove(); updateRating(); });
        row.append(field('p-depth', 'Depth ft', '1', values.depthFt), field('p-temp', 'Temp °F', '0.5', values.tempF),
            field('p-do', 'DO mg/L (opt.)', '0.1', values.doMgL), remove);
        profileRows.append(row);
    }

    function readProfileRows() {
        return [...profileRows.querySelectorAll('.profile-row')].map(row => ({
            depthFt: parseFloat(row.querySelector('.p-depth').value),
            tempF: parseFloat(row.querySelector('.p-temp').value),
            doMgL: parseFloat(row.querySelector('.p-do').value),
        })).filter(r => Number.isFinite(r.depthFt) && Number.isFinite(r.tempF))
            .map(r => (Number.isFinite(r.doMgL) ? r : { depthFt: r.depthFt, tempF: r.tempF }));
    }

    function saveReading() {
        const spot = savedSpot();
        if (!spot) {
            valText('reading-status', 'Save this spot first (Saved Spots, at the top) to keep a log for it.');
            return;
        }
        const surface = fieldNum(inputWaterTemp);
        const profile = readProfileRows();
        const thermocline = fieldNum(inputThermocline);
        if (!Number.isFinite(surface) && !profile.length && !Number.isFinite(thermocline)) {
            valText('reading-status', 'Enter a surface temperature, temperatures at depth or a thermocline depth first.');
            return;
        }
        const now = new Date();
        Spots.addReading(spot.id, {
            date: inputDate.value,
            time: TimeZone.formatTime(now, state.tz),
            surfaceF: Number.isFinite(surface) ? surface : null,
            profile,
            thermoclineFt: Number.isFinite(thermocline) ? thermocline : null,
            notes: inputReadingNotes.value.trim() || null,
        });
        valText('reading-status', `Saved to the log for ${spot.name}.`);
        // The reading now lives in the log (and is used from there for the next 10 days)
        profileRows.replaceChildren();
        inputThermocline.value = '';
        inputReadingNotes.value = '';
        renderLog();
        updateRating();
    }

    function renderLog() {
        const spot = savedSpot();
        const box = $('spot-log');
        const log = spot && spot.log ? [...spot.log].reverse() : [];
        box.hidden = !log.length;
        $('log-list').replaceChildren(...log.map(entry => {
            const li = document.createElement('li');
            const parts = [entry.date + (entry.time ? ` ${entry.time}` : '')];
            if (Number.isFinite(entry.surfaceF)) parts.push(`${entry.surfaceF}°F surface`);
            if ((entry.profile || []).length) {
                const deepest = entry.profile.reduce((a, b) => (b.depthFt > a.depthFt ? b : a));
                parts.push(`${entry.profile.length} depths (${deepest.tempF}°F at ${deepest.depthFt} ft)`);
            }
            if (Number.isFinite(entry.thermoclineFt)) parts.push(`thermocline ${entry.thermoclineFt} ft`);
            if (entry.notes) parts.push(entry.notes);
            const text = document.createElement('span');
            text.textContent = parts.join(' · ');
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn-primary btn-danger btn-small';
            remove.textContent = '✕';
            remove.title = 'Delete this reading';
            remove.addEventListener('click', () => {
                if (!window.confirm('Delete this reading?')) return;
                Spots.removeReading(spot.id, entry.id);
                renderLog();
                updateRating();
            });
            li.append(text, remove);
            return li;
        }));
    }

    // Where to cut a ★ (as a share of its box, left to right) so the lit part is ¼, ½ or ¾ of
    // the star's AREA: a cut at 25% of the width lights only the left point, and one at 75%
    // looks nearly full. A star's area is 25% / 75% left of 36% / 64% of its width, and the
    // glyph's ink fills the middle ~90% of its box.
    const STAR_CUT = { 0.25: '38%', 0.5: '50%', 0.75: '62%' };

    // Five stars for a 1-10 score (2 points a star), filled to the nearest quarter star (the
    // user's call: easier to read than exact fills, finer than half stars). Display only; the
    // rating's own half-star count (Scoring.starsFor) is unchanged.
    function renderStars(el, score) {
        const stars = Math.round(score / 2 * 4) / 4;
        el.replaceChildren(...[1, 2, 3, 4, 5].map(i => {
            const star = document.createElement('span');
            const fill = Math.max(0, Math.min(1, stars - (i - 1)));
            star.className = 'star ' + (fill === 1 ? 'full' : fill === 0 ? 'empty' : 'part');
            if (STAR_CUT[fill]) star.style.setProperty('--fill', STAR_CUT[fill]);
            star.textContent = '★';
            return star;
        }));
        el.setAttribute('aria-label', `${stars} out of 5 stars`);
    }

    function renderReasonsToggle() {
        const btn = $('btn-more-reasons');
        const extra = state.reasonsCount - REASONS_SHOWN;
        btn.hidden = extra <= 0;
        $('val-rating-factors').classList.toggle('show-all', state.reasonsOpen);
        btn.textContent = state.reasonsOpen ? 'Show fewer ▴' : `Show all reasons (${state.reasonsCount}) ▾`;
        btn.setAttribute('aria-expanded', state.reasonsOpen);
    }

    function renderRating(rating, species) {
        const time = date => TimeZone.formatTime(date, state.tz);
        valText('val-rating-title', selectSpecies.value ? `DAY RATING · ${species.name.toUpperCase()}` : 'DAY RATING');
        valText('val-rating-score', rating.score.toFixed(1));
        renderStars($('val-rating'), rating.score);
        valText('val-rating-label', rating.label);

        // When every period hits a hard stop there's no meaningful "best"
        const best = rating.best && !rating.best.vetoed ? rating.best : null;
        const shown = best || rating.best; // its reasons still explain the rating
        valText('val-rating-best', best ? `Best time: ${best.name} at ${time(best.center)}`
            : rating.best ? 'Every period is ruled out by water conditions' : 'No solunar periods this day');

        // Why: hard stops first, then the biggest effects (conditions by how much they move
        // the score; the moon phase and timing notes count as medium), information last
        const weight = item => item.kind === 'veto' ? 100
            : item.kind === 'info' ? -1
            : item.mult != null ? Math.abs(Math.log(item.mult)) : 0.08;
        const items = [...rating.general, ...(shown ? shown.notes : []), ...(shown ? shown.factors : [])]
            .map((item, i) => ({ item, i }))
            .sort((a, b) => weight(b.item) - weight(a.item) || a.i - b.i)
            .map(x => x.item);
        const icons = { up: '▲', down: '▼', veto: '✖', info: '•' };
        const ownWeather = weatherOverrideText();
        const allItems = [
            ...(ownWeather ? [{ kind: 'info', iconText: '✎', text: `Your weather: ${ownWeather}` }] : []),
            ...items,
        ];
        $('val-rating-factors').replaceChildren(...allItems.map((item, i) => {
            const li = document.createElement('li');
            li.className = `factor factor-${item.kind}${i >= REASONS_SHOWN ? ' factor-extra' : ''}`;
            const icon = document.createElement('span');
            icon.className = 'factor-icon';
            icon.textContent = item.iconText || icons[item.kind] || '•';
            li.append(icon, document.createTextNode(item.text));
            return li;
        }));
        state.reasonsCount = allItems.length;
        renderReasonsToggle();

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
        state.weatherFetched = null;
        state.weatherOverride = loadWeatherOverride();
        state.weatherLoading = true;
        renderWeather();
        try {
            const weather = await Weather.fetchDay(request.lat, request.lon, request.date, TimeZone.todayIn(state.tz));
            if (!isCurrent()) return;
            state.weatherFetched = weather;
        } catch (e) {
            if (!isCurrent()) return;
            console.error(e);
            state.weatherFetched = { error: e.message };
        }
        state.weatherLoading = false;
        applyWeather();
        renderLake(); // elevation feeds the oxygen estimate (and refreshes the rating)
    }

    // --- The angler's own weather ---
    function weatherKey() {
        if (state.lat === null || !inputDate.value) return null;
        return `${WX_STORAGE_PREFIX}${state.lat.toFixed(3)},${state.lon.toFixed(3)}.${inputDate.value}`;
    }

    function loadWeatherOverride() {
        const key = weatherKey();
        if (!key) return null;
        try {
            const saved = localStorage.getItem(key);
            return saved ? JSON.parse(saved) : null;
        } catch (e) { return null; } // storage blocked or unreadable
    }

    function saveWeatherOverride(override) {
        const key = weatherKey();
        if (!key) return;
        try {
            if (override) localStorage.setItem(key, JSON.stringify(override));
            else localStorage.removeItem(key);
        } catch (e) { /* storage blocked: lasts for this visit only */ }
    }

    // The weather the rating uses = the download with the angler's adjustment applied
    function applyWeather() {
        const o = state.weatherOverride;
        const fetched = state.weatherFetched && !state.weatherFetched.error ? state.weatherFetched : null;
        if (o && state.day) {
            const [y, m, d] = inputDate.value.split('-').map(Number);
            const fromMs = TimeZone.zonedTime(y, m, d, o.fromHour || 0, state.tz).getTime();
            state.weather = Weather.withOverride(fetched, { ...o, fromMs }, state.day);
        } else {
            state.weather = state.weatherFetched;
        }
        renderWeather();
        renderWeatherOverride();
    }

    const SKY_TEXT = { clear: 'clear', partly: 'partly cloudy', overcast: 'overcast' };
    const RAIN_TEXT = { none: 'no rain', light: 'light rain', shower: 'showers', heavy: 'heavy rain', storm: 'thunderstorms' };
    function hourText(h) {
        return h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`;
    }

    // One line describing the angler's weather, or '' with none
    function weatherOverrideText() {
        const o = state.weatherOverride;
        if (!o) return '';
        const parts = [];
        if (o.sky) parts.push(SKY_TEXT[o.sky]);
        if (o.rain) parts.push(RAIN_TEXT[o.rain]);
        if (o.windMph != null) parts.push(`wind ${o.windMph} mph${o.windDir != null ? ` ${Weather.compass(o.windDir)}` : ''}`);
        else if (o.windDir != null) parts.push(`wind from the ${Weather.compass(o.windDir)}`);
        if (o.airTempF != null) parts.push(`air ${o.airTempF}°F`);
        return `${o.fromHour ? `From ${hourText(o.fromHour)}` : 'All day'}: ${parts.join(', ')}`;
    }

    function renderWeatherOverride() {
        const text = weatherOverrideText();
        $('wx-badge').hidden = !text;
        $('btn-wx-reset').hidden = !text;
        valText('wx-adjust-summary', text ? `Your weather (replaces the forecast). ${text}.` : '');
        $('storm-alert').hidden = !(state.weather && state.day && Weather.hasStorm(state.weather, state.day));
    }

    function openWeatherForm(open) {
        const form = $('wx-form');
        form.hidden = !open;
        $('btn-wx-adjust').setAttribute('aria-expanded', open);
        if (!open) return;
        const o = state.weatherOverride || {};
        const isToday = inputDate.value === TimeZone.todayIn(state.tz);
        const nowHour = TimeZone.hourOf(new Date(), state.tz);
        const from = $('wx-from');
        from.replaceChildren(...Array.from({ length: 24 }, (_, h) => {
            const opt = document.createElement('option');
            opt.value = h;
            opt.textContent = h === 0 ? 'All day (12 AM)' : (isToday && h === nowHour ? `${hourText(h)} (now)` : hourText(h));
            return opt;
        }));
        from.value = o.fromHour != null ? o.fromHour : (isToday ? nowHour : 0);
        $('wx-sky').value = o.sky || '';
        $('wx-rain').value = o.rain || '';
        $('wx-wind').value = o.windMph != null ? o.windMph : '';
        $('wx-wind-dir').value = o.windDir != null ? o.windDir : '';
        $('wx-air').value = o.airTempF != null ? o.airTempF : '';
    }

    function submitWeatherForm(e) {
        e.preventDefault();
        const num = id => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : null; };
        const override = {
            fromHour: Number($('wx-from').value) || 0,
            sky: $('wx-sky').value || null,
            rain: $('wx-rain').value || null,
            windMph: num('wx-wind'),
            windDir: $('wx-wind-dir').value === '' ? null : Number($('wx-wind-dir').value),
            airTempF: num('wx-air'),
        };
        const any = override.sky || override.rain || override.windMph != null || override.windDir != null || override.airTempF != null;
        state.weatherOverride = any ? override : null;
        saveWeatherOverride(state.weatherOverride);
        openWeatherForm(false);
        applyWeather();
        updateRating();
    }

    function resetWeatherOverride() {
        state.weatherOverride = null;
        saveWeatherOverride(null);
        openWeatherForm(false);
        applyWeather();
        updateRating();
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
            status.textContent = 'No forecast yet (forecasts reach about 15 days ahead). Use "Adjust weather" to rate the day on your own weather.';
            return;
        }
        const summary = Weather.summarizeDay(weather, state.day);
        if (!summary) {
            status.textContent = 'No weather data for this day.';
            return;
        }

        const today = TimeZone.todayIn(state.tz);
        const date = inputDate.value;
        status.textContent = weather.source === 'user'
            ? 'Your weather only: there is no forecast this far ahead, and pressure is unknown.'
            : (date > today ? 'Forecast' : date === today ? "Today's forecast" : 'Recorded conditions')
                + (weather.source === 'archive' ? ' (historical archive)' : '') + ' · Open-Meteo'
                + (weather.override ? ', adjusted by you' : '');

        const round = v => (v == null ? '--' : Math.round(v));
        valText('val-temp', `${round(summary.high)}° / ${round(summary.low)}°`);
        valText('val-precip', `${summary.precipTotal.toFixed(2)} in`);
        valText('sub-precip', summary.precipChance != null ? `Up to ${summary.precipChance}% chance` : 'Day total');
        const ownRain = state.weatherOverride && state.weatherOverride.rain;
        if (ownRain) { // a rate typed for the rest of the day isn't a real total: show what was chosen
            const text = RAIN_TEXT[ownRain];
            valText('val-precip', text[0].toUpperCase() + text.slice(1));
            valText('sub-precip', 'Your weather');
        }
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
    async function loadLagos(token) {
        state.lagos = null;
        state.lagosLoading = true;
        renderLagos();
        let match = null;
        try {
            match = await LakeDB.lakeAt(state.lat, state.lon);
            if (match) match.label = await labelLake(match.lake); // name to show, note
        } catch (e) {
            console.warn('Lake data unavailable', e);
        }
        if (token !== locationToken) return null;
        state.lagos = match;
        state.lagosLoading = false;
        MapPicker.showLakeOutline(match ? match.lake.rings : null);
        renderLagos();
        return match;
    }

    // Effective max depth in feet: the user's entry beats the lake data
    function maxDepthFt() {
        const typed = fieldNum(inputMaxDepth);
        if (Number.isFinite(typed) && typed > 0) return { ft: typed, source: 'entered' };
        const lake = state.lagos && state.lagos.lake;
        if (lake && lake.maxDepthM != null) return { ft: lake.maxDepthM * FT_PER_M, source: 'lagos' };
        return null;
    }

    function renderLagos() {
        const box = $('lagos-lake');
        const facts = $('lagos-facts');
        const match = state.lagos;
        if (state.lat === null || state.lagosLoading) {
            box.hidden = true;
            return;
        }
        box.hidden = false;
        const note = $('lagos-note');
        note.hidden = true;
        if (!match) {
            valText('lagos-name', 'Not in the LAGOS-US lake data');
            valText('lagos-place', 'It covers about 63,500 US lakes: every named lake of 10 acres or more, and others '
                + 'with a measured depth, water quality data or fish surveys. Enter the max depth in My Log if you know it.');
            facts.replaceChildren(...factItems([depthFact()].filter(Boolean)));
            return;
        }

        const lake = match.lake;
        // Many lakes have no recorded depth: say so calmly instead of listing "Not measured"
        const depth = maxDepthFt();
        if (!depth) {
            note.hidden = false;
            note.textContent = 'Max depth isn\'t on record for this lake. If you know it, enter it in My Log.';
        }
        const label = lakeLabelOf(match);
        valText('lagos-name', label.name || 'Unnamed lake');
        $('lagos-aka').hidden = !label.note;
        valText('lagos-aka', label.note || '');
        const place = [lake.county ? `${lake.county} County` : null, lake.stateName].filter(Boolean).join(', ');
        const kind = RESERVOIR_LABELS[lake.reservoir];
        const shore = match.onShore ? `Pin is ${Math.round(match.distanceM * FT_PER_M)} ft off the shoreline` : null;
        valText('lagos-place', [place, kind, shore].filter(Boolean).join(' · '));

        const items = depth ? [depthFact()] : [];
        if (lake.meanDepthM != null) items.push([`${Math.round(lake.meanDepthM * FT_PER_M)} ft`, 'mean depth']);
        if (lake.areaHa != null) items.push([Math.round(lake.areaHa * ACRES_PER_HA).toLocaleString(), 'acres']);
        if (lake.lengthM != null) items.push([`${(lake.lengthM / 1609.34).toFixed(1)} mi`, 'long']);
        if (lake.elevationM != null) items.push([`${Math.round(lake.elevationM * FT_PER_M).toLocaleString()} ft`, 'elevation']);
        if (lake.shorelineDev != null && lake.shorelineDev >= 3) items.push(['Irregular', 'shoreline (many bays and arms)']);
        if (CONNECTIVITY_LABELS[lake.connectivity]) items.push([CONNECTIVITY_LABELS[lake.connectivity], '']);
        facts.replaceChildren(...factItems(items.filter(Boolean)));
    }

    // Water clarity (Secchi depth, ft) from the lake data, or null
    function lakeClarityFt() {
        const lake = state.lagos && state.lagos.lake;
        return lake && lake.secchiM != null ? lake.secchiM * FT_PER_M : null;
    }

    // --- Fish surveys (MidFish) ---
    async function loadFish(token, lagosPromise) {
        state.fish = null;
        state.fishLoading = true;
        state.fishSelected = null;
        renderFish();
        const match = await lagosPromise;
        let fish = null;
        if (match) {
            try {
                fish = await FishDB.forLake(match.lake);
            } catch (e) {
                console.warn('Fish data unavailable', e);
            }
        }
        if (token !== locationToken) return;
        state.fish = fish;
        state.fishLoading = false;
        updateRating(); // Where to Look uses the lake's species and forage; also redraws the fish list
        renderFish();
    }

    function fishLines(lines) {
        return lines.map(({ text, kind }) => {
            const li = document.createElement('li');
            li.className = `factor factor-${kind}`;
            const icon = document.createElement('span');
            icon.className = 'factor-icon';
            icon.textContent = { up: '▲', down: '▼', info: '•' }[kind] || '•';
            li.append(icon, document.createTextNode(text));
            return li;
        });
    }

    // One species' details: name, then catch rate, size and survey lines
    function fishCard(entry, state0) {
        const card = document.createElement('div');
        card.className = 'fish-card';
        const title = document.createElement('div');
        title.className = 'fish-card-title';
        title.textContent = entry.info.name;
        const list = document.createElement('ul');
        list.className = 'rating-factors fish-lines';
        list.append(...fishLines(FishDB.describe(state.fish.index, entry, state0)));
        card.append(title, list);
        return card;
    }

    function renderFish() {
        const box = $('fish-lake');
        if (state.lat === null || state.fishLoading || !state.lagos) {
            box.hidden = true;
            return;
        }
        box.hidden = false;
        const fish = state.fish;
        const target = $('fish-target'), groupsEl = $('fish-groups'), detail = $('fish-detail');
        if (!fish) {
            valText('fish-source', 'No fish survey data for this lake. Survey data covers about 7,800 lakes in Minnesota, '
                + 'Wisconsin, Michigan, Iowa, Illinois, Indiana and South Dakota.');
            target.replaceChildren();
            groupsEl.replaceChildren();
            detail.hidden = true;
            $('fish-note').hidden = true;
            return;
        }
        $('fish-note').hidden = false;
        const { index, lake } = fish;
        const primary = lake.src[0];
        const source = $('fish-source');
        source.replaceChildren(document.createTextNode(
            `Surveyed in ${lake.ny} year${lake.ny === 1 ? '' : 's'}, ${FishDB.years(lake.y)} · ${lake.src.map(FishDB.sourceText).join(', ')}`));
        const link = FishDB.agencyLink(primary);
        if (link) {
            const a = document.createElement('a');
            a.href = link.url;
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = `${link.label} ↗`;
            source.append(document.createTextNode(' · '), a);
        }

        // Target species first
        const species = currentSpecies();
        target.replaceChildren();
        if (species.id !== 'general') {
            const entries = FishDB.forSpecies(index, lake, species.id);
            if (entries.length) {
                target.append(...entries.map(e => fishCard(e, primary[0])));
            } else {
                const none = document.createElement('p');
                none.className = 'where-note where-warn';
                none.textContent = `No ${species.name} recorded in this lake's surveys (${FishDB.years(lake.y)}).`;
                target.append(none);
            }
        }

        // Every species, by group; tap one for its details
        const targetCodes = new Set(species.id !== 'general' ? FishDB.forSpecies(index, lake, species.id).map(e => e.code) : []);
        groupsEl.replaceChildren(...FishDB.grouped(index, lake).map(({ group, label, species: list }) => {
            const row = document.createElement(group === 'other' ? 'details' : 'div');
            row.className = 'fish-group';
            const head = document.createElement(group === 'other' ? 'summary' : 'div');
            head.className = 'fish-group-label';
            head.textContent = group === 'other' ? `${label} (${list.length})` : label;
            const chips = document.createElement('div');
            chips.className = 'fish-chips';
            for (const entry of list) {
                const chip = document.createElement('button');
                chip.type = 'button';
                const a = entry.sp.c && entry.sp.c.v > 0 ? FishDB.abundance(entry.sp.c.p) : null;
                chip.className = `fish-chip${a ? ` fish-chip-${a.kind}` : ''}${targetCodes.has(entry.code) ? ' fish-chip-target' : ''}`;
                chip.textContent = entry.info.name + (a && a.kind !== 'info' ? (a.kind === 'up' ? ' ▲' : ' ▼') : '');
                chip.title = a ? `${a.label} catch rate: ${a.text}` : `Last caught ${entry.sp.y[1]}`;
                chip.setAttribute('aria-pressed', String(state.fishSelected === entry.code));
                chip.addEventListener('click', () => {
                    state.fishSelected = state.fishSelected === entry.code ? null : entry.code;
                    renderFish();
                });
                chips.append(chip);
            }
            row.append(head, chips);
            if (group === 'other' && list.some(e => e.code === state.fishSelected)) row.open = true;
            return row;
        }));

        const selected = state.fishSelected && lake.sp[state.fishSelected]
            ? { code: state.fishSelected, info: index.species[state.fishSelected] || { name: state.fishSelected }, sp: lake.sp[state.fishSelected] }
            : null;
        detail.hidden = !selected;
        detail.replaceChildren(...(selected ? [fishCard(selected, primary[0])] : []));
    }

    // Where to Look: forage tips for the lake's forage fish, and a note when the target
    // species was never recorded in its surveys
    function renderFishNotes(species, seasonPhase) {
        const absent = $('where-absent');
        const forageBox = $('where-forage');
        const fish = state.fish;
        absent.hidden = true;
        forageBox.hidden = true;
        if (!fish || species.id === 'general') return;
        const { index, lake } = fish;
        if (!FishDB.forSpecies(index, lake, species.id).length) {
            absent.hidden = false;
            absent.textContent = `No ${species.name} recorded in this lake's fish surveys (${FishDB.years(lake.y)}). They may be rare or absent.`;
        }
        const tips = (lake.f || []).map(code => {
            const text = (seasonPhase && seasonPhase.forage && seasonPhase.forage[code]) || (species.forage && species.forage[code]);
            return text ? [index.species[code] ? index.species[code].name : code, text] : null;
        }).filter(Boolean);
        if (!tips.length) return;
        forageBox.hidden = false;
        forageBox.replaceChildren(...tips.map(([name, text]) => {
            const p = document.createElement('p');
            p.className = 'where-note';
            const strong = document.createElement('strong');
            strong.textContent = `Forage: ${name}. `;
            p.append(strong, document.createTextNode(text));
            return p;
        }));
    }

    function depthFact() {
        const depth = maxDepthFt();
        const lake = state.lagos && state.lagos.lake;
        if (!depth) return ['Not measured', 'max depth'];
        if (depth.source === 'entered' && lake && lake.maxDepthM != null) {
            return [`${Math.round(depth.ft)} ft`, `max depth (your entry; lake data says ${Math.round(lake.maxDepthM * FT_PER_M)} ft)`];
        }
        return [`${Math.round(depth.ft)} ft`, depth.source === 'entered' ? 'max depth (your entry)' : 'max depth'];
    }

    function factItems(items) {
        return items.map(([value, label]) => {
            const el = document.createElement('span');
            el.className = 'fact';
            const strong = document.createElement('strong');
            strong.textContent = value;
            el.append(strong);
            if (label) el.append(document.createTextNode(` ${label}`));
            return el;
        });
    }

    async function loadLake(token, lagosPromise) {
        state.lake = null;
        state.lakeLoading = true;
        renderLake();
        const match = await lagosPromise;
        if (token !== locationToken) return;

        // LAGOS-US already has summer water quality for most lakes it covers
        const fromLagos = match ? Lake.fromLagos(match.lake) : null;
        if (fromLagos) {
            state.lake = fromLagos;
            state.lakeLoading = false;
            renderLake();
            return;
        }
        try {
            const lake = await Lake.lookup(state.lat, state.lon, match ? match.lake.rings : null);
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

    // { tsi, dystrophic, key, label, text } on the sliding scale, or null if unknown
    function effectiveTrophic() {
        const choice = selectTrophic.value;
        const autoTsi = state.lake && state.lake.tsi != null ? state.lake.tsi : null;
        if (choice === 'auto') return autoTsi != null ? Lake.trophicInfo(autoTsi) : null;
        if (choice === 'dystrophic') return Lake.trophicInfo(autoTsi != null ? autoTsi : 45, true);
        return Lake.trophicInfo(Lake.MANUAL_TSI[choice]);
    }

    function renderLake() {
        const lake = state.lake;
        const status = $('lake-status');
        const summary = $('lake-summary');
        summary.hidden = true;

        const autoLabel = lake && lake.tsi != null ? Lake.trophicInfo(lake.tsi).text : state.lakeLoading ? 'Looking up...' : 'No data';
        selectTrophic.options[0].textContent = `${autoLabel} (Auto)`;

        // TSI next to the lake name, whichever source it came from
        const tsiBadge = $('lagos-tsi');
        tsiBadge.hidden = !(lake && lake.tsi != null);
        if (!tsiBadge.hidden) tsiBadge.textContent = `TSI ${Math.round(lake.tsi)}`;

        if (state.lat === null) {
            status.textContent = 'Drop a pin on a lake to look up its depth and water quality.';
        } else if (state.lakeLoading) {
            status.textContent = 'Looking up water quality...';
        } else if (!lake || lake.error) {
            status.textContent = 'Water quality lookup failed. Pick the trophic state manually or look it up.';
        } else if (!lake.found) {
            status.textContent = lake.onLakeOnly
                ? 'No water quality samples from this lake. Pick the trophic state manually or look it up.'
                : `No lake sampling data within ${lake.radius} miles of the pin. Pick the trophic state manually or look it up.`;
        } else {
            status.textContent = lake.fromLagos ? 'Water quality from the LAGOS-US lake data.'
                : lake.onLakeOnly ? 'Water quality samples from sites on this lake (Water Quality Portal).'
                : 'Water quality samples found near the pin (Water Quality Portal).';
            renderLakeSummary(lake);
            summary.hidden = false;
        }
        renderOxygen();
    }

    function renderLakeSummary(lake) {
        valText('lake-summary-label', lake.fromLagos ? 'SUMMER WATER SAMPLES (LAGOS-US)' : 'FROM WATER QUALITY SAMPLES');
        const info = lake.tsi != null ? Lake.trophicInfo(lake.tsi) : null;
        valText('lake-class', info
            ? `${info.text} (TSI ${Math.round(lake.tsi)})`
            : 'Not enough data to classify');

        const details = [];
        if (info) details.push(info.blurb);
        if (lake.secchi != null) details.push(`Typical summer clarity ${(lake.secchi / 0.3048).toFixed(1)} ft`);
        if (lake.chlorophyll != null) details.push(`chlorophyll ${lake.chlorophyll.toFixed(1)} µg/L`);
        if (lake.phosphorus != null) details.push(`phosphorus ${Math.round(lake.phosphorus)} µg/L`);
        const years = lake.yearRange ? (lake.yearRange[0] === lake.yearRange[1] ? `${lake.yearRange[0]}` : `${lake.yearRange[0]}–${lake.yearRange[1]}`) : '';
        details.push(lake.siteCount != null
            ? `${lake.sampleCount} sample${lake.sampleCount === 1 ? '' : 's'} from ${lake.siteCount} site${lake.siteCount === 1 ? '' : 's'}${years ? `, ${years}` : ''}`
            : `${lake.sampleCount} summer reading${lake.sampleCount === 1 ? '' : 's'}${years ? `, ${years}` : ''}`);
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
        const measured = fieldNum(inputMeasuredDo);
        if (Number.isFinite(measured) && measured >= 0) {
            const status = Lake.oxygenStatus(measured);
            doValue.textContent = `${measured.toFixed(1)} mg/L`;
            doStatus.textContent = status.label;
            doStatus.classList.add(`do-${status.level}`);
            valText('val-do-detail', 'Measured value entered in My Log.');
            return;
        }

        const temp = currentSurfaceTemp();
        const tempF = temp ? temp.value : null;
        const hasTemp = temp != null;
        const trophic = effectiveTrophic();
        inputWaterTemp.placeholder = temp && temp.source === 'log' ? `Log: ${temp.value}°F` : 'e.g. 68';
        if (!trophic || !hasTemp) {
            doValue.textContent = '--';
            doStatus.textContent = '';
            valText('val-do-detail', !trophic && !hasTemp
                ? 'Pick a trophic state and enter the water temperature to estimate oxygen.'
                : !trophic ? 'Pick a trophic state to estimate oxygen.' : 'Enter the surface water temperature to estimate oxygen.');
            return;
        }

        const elevation = lakeElevationM();
        const estimate = Lake.estimateOxygen(tempF, elevation || 0, trophic);
        const swings = estimate.afternoon - estimate.dawn >= 0.3;
        const status = Lake.oxygenStatus(estimate.dawn);
        doValue.textContent = swings
            ? `${estimate.dawn.toFixed(1)} – ${estimate.afternoon.toFixed(1)} mg/L`
            : `~${estimate.dawn.toFixed(1)} mg/L`;
        doStatus.textContent = status.label;
        doStatus.classList.add(`do-${status.level}`);

        const parts = [
            `Estimate for ${trophic.text.toLowerCase()} water (TSI ${Math.round(trophic.tsi)}) at ${Math.round(tempF)}°F`,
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

    // Errors show in the picker while it's open (the page behind it is covered). `kind`
    // 'notice': amber, for something to know rather than a failure.
    function showError(msg, kind = '') {
        const el = picker.open ? $('loc-error') : errorMsg;
        el.textContent = msg;
        el.classList.toggle('is-notice', kind === 'notice');
        el.style.display = 'block';
    }

    function hideError() {
        errorMsg.style.display = 'none';
        $('loc-error').style.display = 'none';
    }

    // A typed field's number as last applied (not what's being typed while it has focus)
    function fieldNum(input) {
        return parseFloat(input.dataset.applied !== undefined ? input.dataset.applied : input.value);
    }

    // Field notes: a lasting text (`kind` styles it) and short confirmations shown over it
    const noteTimers = new Map();
    function showNote(el, text, kind) {
        el.textContent = text;
        el.className = `field-note${kind ? ` note-${kind}` : ''}`;
    }
    function setNote(el, text, kind = '') {
        el.dataset.text = text;
        el.dataset.kind = kind;
        if (!noteTimers.has(el)) showNote(el, text, kind);
    }
    function flashNote(el, text, kind = 'ok') {
        clearTimeout(noteTimers.get(el));
        showNote(el, text, kind);
        noteTimers.set(el, setTimeout(() => {
            noteTimers.delete(el);
            showNote(el, el.dataset.text || '', el.dataset.kind || '');
        }, 5000));
    }

    // Typed readings apply when you leave the field (or press Enter or ✓), so nothing is
    // recalculated while typing; ✕ or Escape puts the old value back. A short note under the
    // field and a pulse on the rating confirm it.
    function applyOnLeave(input, note, apply) {
        const wrap = document.createElement('div');
        wrap.className = 'apply-field';
        input.before(wrap);
        const button = (text, label, cls) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `apply-btn ${cls}`;
            b.textContent = text;
            b.title = label;
            b.setAttribute('aria-label', label);
            b.tabIndex = -1; // keyboard: Enter and Escape
            // Keep the focus in the field, so leaving it doesn't apply the value first
            b.addEventListener('mousedown', e => e.preventDefault());
            return b;
        };
        const ok = button('✓', 'Apply', 'apply-ok');
        const undo = button('✕', 'Undo: put the old value back', 'apply-undo');
        wrap.append(input, ok, undo);

        input.addEventListener('focus', () => {
            input.dataset.applied = input.value;
            wrap.classList.add('editing');
            const group = input.closest('.input-group');
            if (group) group.classList.remove('attention');
            if (note.dataset.kind === 'attention') setNote(note, note.dataset.text); // seen: no longer amber
        });
        input.addEventListener('blur', () => {
            wrap.classList.remove('editing');
            const before = input.dataset.applied;
            delete input.dataset.applied;
            if (input.validity.badInput || input.validity.rangeUnderflow || input.validity.rangeOverflow) {
                input.value = before; // not changed
                flashNote(note, `Must be ${input.min}–${input.max}`, 'warn');
                return;
            }
            if (input.value === before) return;
            const was = state.rating ? state.rating.score : null;
            apply();
            const now = state.rating ? state.rating.score : null;
            flashNote(note, now == null ? 'Applied'
                : was == null || was.toFixed(1) === now.toFixed(1) ? `Rating stays ${now.toFixed(1)}`
                : `Rating ${was.toFixed(1)} → ${now.toFixed(1)}`);
            const rating = document.querySelector('.rating-display');
            rating.classList.remove('flash');
            void rating.offsetWidth; // restart the pulse
            rating.classList.add('flash');
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
            } else if (e.key === 'Escape') {
                input.value = input.dataset.applied;
                input.blur();
            }
        });
        ok.addEventListener('click', () => input.blur());
        undo.addEventListener('click', () => {
            input.value = input.dataset.applied;
            input.blur();
        });
    }

    // --- Event Listeners ---
    btnGeolocate.addEventListener('click', geolocate);

    btnSearchCity.addEventListener('click', searchCity);
    inputCity.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') searchCity();
    });

    btnApplyManual.addEventListener('click', () => {
        const coords = manualCoords();
        if (!coords) {
            showError('Enter a latitude and a longitude, e.g. 42.565, -88.505');
            return;
        }
        inputManualLat.value = coordText(coords[0]);
        inputManualLon.value = coordText(coords[1]);
        pick(coords[0], coords[1], { name: 'Manual Coordinates', source: 'manual', reverse: true });
    });
    for (const input of [inputManualLat, inputManualLon]) {
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') btnApplyManual.click();
        });
        // Both pasted into one box: split them and move the pin
        input.addEventListener('input', e => {
            if (e.inputType === 'insertFromPaste' && coordNumbers(input.value).length === 2) btnApplyManual.click();
        });
    }

    selectSpot.addEventListener('change', () => {
        const spot = Spots.get(selectSpot.value);
        if (spot) pick(spot.lat, spot.lon, { name: spot.name, region: spot.region, source: 'spot', spot });
        else {
            currentDraft().spot = null; // the location stays, no longer tied to the spot
            btnDeleteSpot.disabled = true;
        }
    });
    btnSaveSpot.addEventListener('click', saveSpot);
    btnDeleteSpot.addEventListener('click', deleteSpot);

    // A new mission date (the date box, the −/+ steppers or the planner's View Day): re-rate for
    // it. The location and its lookups stay as they are.
    function setMissionDate(dateStr) {
        inputDate.value = dateStr;
        state.dateTouched = true;
        updateSolunar();
        loadWeather();
        renderOxygen();
    }

    function shiftMissionDate(deltaDays) {
        const cur = inputDate.value || TimeZone.todayIn(state.tz);
        const [y, m, d] = cur.split('-').map(Number);
        setMissionDate(new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10));
    }

    if (btnMissionPrev) btnMissionPrev.addEventListener('click', () => shiftMissionDate(-1));
    if (btnMissionNext) btnMissionNext.addEventListener('click', () => shiftMissionDate(1));

    inputDate.addEventListener('change', () => setMissionDate(inputDate.value));

    selectTrophic.addEventListener('change', () => {
        if (state.spot) Spots.update(state.spot.id, { trophic: selectTrophic.value });
        renderOxygen();
    });
    applyOnLeave(inputWaterTemp, waterTempNote, () => {
        setNote(waterTempNote, WATER_NOTE);
        renderOxygen();
        // Temp in, no species yet: that's next
        if (inputWaterTemp.value !== '' && !selectSpecies.value) callOut(selectSpecies, $('species-note'), 'Pick a species');
    });
    applyOnLeave(inputMeasuredDo, $('note-measured-do'), renderOxygen);
    applyOnLeave(inputTurnoverTemp, $('note-turnover-temp'), () => {
        if (state.spot) Spots.update(state.spot.id, { turnoverTempF: fieldNum(inputTurnoverTemp) || null });
        updateRating();
    });
    applyOnLeave(inputThermocline, $('note-thermocline'), updateRating);
    applyOnLeave(inputMaxDepth, $('note-max-depth'), () => {
        if (state.spot) Spots.update(state.spot.id, { maxDepthFt: fieldNum(inputMaxDepth) || null });
        renderLagos();
        updateRating();
    });
    $('btn-add-depth').addEventListener('click', () => addProfileRow());
    $('btn-save-reading').addEventListener('click', saveReading);
    inputLocName.addEventListener('input', () => {
        const draft = currentDraft();
        draft.name = inputLocName.value;
        draft.nameEdited = true;
        setStatus('');
    });

    selectSpecies.addEventListener('focus', () => { // checked: the call-out is done
        selectSpecies.closest('.input-group').classList.remove('attention');
        setNote($('species-note'), '');
    });
    selectSpecies.addEventListener('change', () => {
        // Species in, no water temp yet: that's next
        if (inputWaterTemp.value === '') callOut(inputWaterTemp, waterTempNote, "Enter today's temp");
        renderSpeciesInfo();
        updateRating();
    });

    // --- Setup bar: the location picker dialog ---
    // A location from GPS, the map, search, a saved spot or coordinates. In the picker it only
    // moves the pin (and looks up the lake and name); the page changes on Done.
    function pick(lat, lon, opts = {}) {
        if (!picker.open) {
            setLocation(lat, lon, opts);
            return;
        }
        lat = Number(lat);
        lon = Number(lon);
        const invalid = validateCoords(lat, lon);
        if (invalid) {
            showError(invalid);
            return;
        }
        hideError();
        if (picker.draft) picker.draft.dropped = true; // replaced: its lookups are ignored
        // dropped: replaced or cancelled. committed: the locationToken it was applied with
        // (Done before its name came: the name still goes to the page when it comes).
        const draft = picker.draft = {
            lat, lon,
            name: opts.name || 'Custom Location', region: opts.region || '',
            source: opts.source || '', spot: opts.spot || null,
            reverse: !!opts.reverse, named: !opts.reverse, nameEdited: false, naming: !!opts.reverse,
            lake: null, current: false, dropped: false, committed: null,
        };
        renderDraft();
        renderDoneHint();
        if (draft.source !== 'map') MapPicker.show(lat, lon);
        MapPicker.showLakeOutline(null);
        setStatus(draft.reverse ? 'Looking up the place name...' : '');
        draft.lakePromise = findDraftLake(draft); // the lake (also awaited by Save spot)
        draft.lakePromise.then(match => nameDraft(draft, match));
        // Backstop: even if a download stalls, "Looking up the place name..." doesn't stay up
        if (draft.reverse) setTimeout(() => { if (picker.draft === draft && draft.naming) setStatus(''); }, 15000);
    }

    // After a pick: point to Done (a line above it and a pulse), so the next step is clear
    function renderDoneHint() {
        const done = $('btn-loc-done');
        $('loc-next').hidden = !picker.draft;
        done.classList.remove('ready');
        if (!picker.draft) return;
        void done.offsetWidth; // restart the pulse
        done.classList.add('ready');
    }

    // The pick in progress; with none yet, one for the page's own location (a name typed
    // or a spot cleared without moving the pin)
    function currentDraft() {
        if (!picker.draft) {
            picker.draft = {
                lat: state.lat, lon: state.lon, name: state.name, region: state.region,
                source: '', spot: state.spot, reverse: false, named: true, nameEdited: false,
                lake: state.lagos, current: true,
            };
            renderDoneHint();
        }
        return picker.draft;
    }

    // The picked lake (its outline on the map)
    async function findDraftLake(draft) {
        let match = null;
        try {
            match = await LakeDB.lakeAt(draft.lat, draft.lon);
            if (match) match.label = await labelLake(match.lake);
        } catch (e) {
            console.warn('Lake data unavailable', e);
        }
        if (draft.dropped || draft.committed) return match;
        draft.lake = match;
        MapPicker.showLakeOutline(match ? match.lake.rings : null);
        renderDraft(); // the lake's note, if it has one
        return match;
    }

    // A dropped pin's name. It keeps going after Done, so a name found then still reaches the
    // page; it stops counting once the pin is replaced or cancelled.
    async function nameDraft(draft, match) {
        if (!draft.reverse || draft.dropped) return;
        try {
            await namePin(draft.lat, draft.lon, match, (name, region) => setDraftName(draft, name, region));
        } catch (e) {
            console.warn('Naming the pin failed', e);
        } finally {
            draft.naming = false;
            if (!draft.dropped && !draft.committed) setStatus(''); // never left "Looking up…"
        }
    }

    function setDraftName(draft, name, region) {
        if (draft.dropped || draft.nameEdited) return;
        draft.name = name;
        draft.region = region;
        draft.named = true;
        if (draft.committed) { // Done came first: name the page's location, if it's still this pin
            if (draft.committed === locationToken && !state.nameEdited) setPlaceName(name, region);
            return;
        }
        setStatus('');
        renderDraft();
    }

    // The picker's name, coordinates and saved spot: the pick in progress, else the page's
    function renderDraft() {
        const target = pickTarget();
        const has = target.lat !== null;
        valText('val-lat', has ? target.lat.toFixed(4) : '--.----');
        valText('val-lon', has ? target.lon.toFixed(4) : '---.----');
        inputManualLat.value = has ? coordText(target.lat) : '';
        inputManualLon.value = has ? coordText(target.lon) : '';
        if (document.activeElement !== inputLocName) inputLocName.value = target.name || '';
        valText('val-loc-region', target.region || '');
        const match = picker.draft ? picker.draft.lake : state.lagos;
        valText('loc-aka', match && match.label ? match.label.note : '');
        renderSpotList();
    }

    function openPicker() {
        if (picker.open) return;
        picker.open = true;
        picker.draft = null;
        hideSearchResults();
        hideError();
        setStatus('');
        renderDraft();
        renderDoneHint();
        locDialog.showModal();
        document.body.classList.add('modal-open');
        MapPicker.refresh(); // the map was laid out while hidden
    }

    function closePicker() {
        picker.open = false;
        picker.draft = null;
        renderDoneHint();
        hideSearchResults();
        hideError();
        document.body.classList.remove('modal-open');
        if (locDialog.open) locDialog.close();
        $('btn-loc').focus();
    }

    // Done: apply the pick to the page
    function commitPicker() {
        const draft = picker.draft;
        closePicker();
        if (!draft) return;
        if (draft.current) { // same location: only the name or the spot link changed
            if (state.lat === null) return;
            if (state.spot !== draft.spot) {
                state.spot = draft.spot;
                renderSpotList();
                renderLog();
                updateRating();
            }
            if (draft.nameEdited) renameLocation(draft.name);
            return;
        }
        setLocation(draft.lat, draft.lon, {
            name: draft.name, region: draft.region, source: draft.source, spot: draft.spot,
            // The pin's own lookup keeps naming it; look again only if that one ended without a name
            reverse: draft.reverse && !draft.named && !draft.nameEdited && !draft.naming, picked: true,
        });
        draft.committed = locationToken;
        if (draft.nameEdited) renameLocation(draft.name);
    }

    // Cancel (also ✕ and Escape): back to the page's location
    function cancelPicker() {
        const changed = !!picker.draft;
        if (picker.draft) picker.draft.dropped = true;
        closePicker();
        if (changed) {
            if (state.lat !== null) {
                MapPicker.show(state.lat, state.lon);
                MapPicker.showLakeOutline(state.lagos ? state.lagos.lake.rings : null);
            } else {
                MapPicker.clear();
            }
        }
        renderDraft();
        setStatus('');
    }

    $('btn-loc').addEventListener('click', openPicker);
    $('btn-notice-x').addEventListener('click', () => { $('gps-notice').hidden = true; });
    $('btn-loc-done').addEventListener('click', commitPicker);
    $('btn-loc-cancel').addEventListener('click', cancelPicker);
    $('btn-loc-x').addEventListener('click', cancelPicker);
    locDialog.addEventListener('cancel', e => { // Escape
        e.preventDefault();
        cancelPicker();
    });
    locDialog.addEventListener('close', () => { // closed some other way: treat as Cancel
        // (a late event from an earlier close, after it was opened again, is ignored)
        if (picker.open && !locDialog.open) cancelPicker();
    });

    // "?" buttons: show or hide a short explanation
    document.addEventListener('click', e => {
        const btn = e.target.closest('[data-help]');
        if (!btn) return;
        const text = $(btn.dataset.help);
        text.hidden = !text.hidden;
        btn.setAttribute('aria-expanded', !text.hidden);
    });

    // --- Tabs: the open one is kept in the address (#lake) and on this device ---
    const TABS = ['where', 'solunar', 'weather', 'lake', 'log', 'trip'];
    function showTab(name, { remember = true } = {}) {
        if (name === 'timing') { // its old name, in a bookmark or saved on the device:
            name = 'solunar';    // open it, and rewrite the address and the saved tab
            remember = true;
        }
        if (!TABS.includes(name)) name = 'where';
        for (const t of TABS) {
            const on = t === name;
            $(`tab-btn-${t}`).setAttribute('aria-selected', on);
            $(`tab-btn-${t}`).tabIndex = on ? 0 : -1;
            $(`tab-${t}`).hidden = !on;
        }
        if (name === 'trip') {
            syncTripContext();
        }
        if (remember) {
            history.replaceState(null, '', `#${name}`);
            try { localStorage.setItem(TAB_STORAGE_KEY, name); } catch (e) { /* storage blocked */ }
        }
    }

    function syncTripContext() {
        if (typeof Trip !== 'undefined' && Trip.setContext) {
            // Days without their own temp use the setup bar's (only what was typed there: not the
            // mission date's own planner temp or a logged reading, which belong to their dates)
            const typed = fieldNum(inputWaterTemp);
            const depth = maxDepthFt();
            Trip.setContext({
                lat: state.lat,
                lon: state.lon,
                tz: state.tz,
                species: currentSpecies(),
                missionDate: inputDate.value,
                waterTempF: Number.isFinite(typed) ? typed : null,
                lake: state.lagos && state.lagos.lake,
                spot: savedSpot(),
                trophic: effectiveTrophic(),
                maxDepthFt: depth ? depth.ft : null,
                measuredDo: fieldNum(inputMeasuredDo),
                elevationM: lakeElevationM(),
                // The rest of what rateDay uses, so changing a reading re-rates the planner
                readings: JSON.stringify({
                    turnover: fieldNum(inputTurnoverTemp), thermocline: fieldNum(inputThermocline),
                    profile: readProfileRows(), clarity: lakeClarityFt(),
                }),
            });
        }
    }

    // Initialize Trip Planner
    if (typeof Trip !== 'undefined' && Trip.init) {
        Trip.init({
            monthSelect: $('select-trip-month'),
            yearSelect: $('select-trip-year'),
            btnPrevMonth: $('btn-trip-prev'),
            btnNextMonth: $('btn-trip-next'),
            btnSyncDate: $('btn-trip-sync'),
            moonGrid: $('trip-moon-grid'),
            filters: $('trip-filters'),
            inputStart: $('input-trip-start'),
            inputEnd: $('input-trip-end'),
            btnStartPrev: $('btn-start-prev'),
            btnStartNext: $('btn-start-next'),
            btnEndPrev: $('btn-end-prev'),
            btnEndNext: $('btn-end-next'),
            rangeCount: $('trip-range-count'),
            selectSavedTrip: $('select-saved-trip'),
            btnSaveTrip: $('btn-save-trip'),
            btnDeleteTrip: $('btn-delete-trip'),
            status: $('trip-status'),
            list: $('trip-day-list'),
        }, {
            // Each planner day is rated by the page's own rating; waterF: the day's planner temp or
            // the setup bar's, else a reading logged near that date
            rateDay: (dateStr, { day, solunar, weather, waterF }) => rateDay({
                date: dateStr, day, solunar, weather,
                temp: waterF != null ? { value: waterF, source: 'planner' } : loggedSurfaceTemp(dateStr),
            }),
            // The day in full: its periods on the Solunar tab, and up to the rating
            onViewDay: (dateStr) => {
                setMissionDate(dateStr);
                showTab('solunar');
                // Not smooth: the tab switch changes the page height mid-scroll and it overshot
                document.querySelector('.hero-card').scrollIntoView({ block: 'start' });
            },
            onSyncSetup: (dateStr) => {
                if (inputDate.value === dateStr) {
                    updateRating();
                    loadWeather();
                }
            },
            onLoadTrip: (trip) => {
                if (Number.isFinite(trip.lat) && Number.isFinite(trip.lon) &&
                    (Math.abs(trip.lat - state.lat) > 0.0001 || Math.abs(trip.lon - state.lon) > 0.0001)) {
                    setLocation(trip.lat, trip.lon, { name: trip.lakeName || 'Saved Trip Location', source: 'trip' });
                }
                if (trip.speciesId && selectSpecies.value !== trip.speciesId) {
                    selectSpecies.value = trip.speciesId;
                    selectSpecies.dispatchEvent(new Event('change'));
                }
            },
        });
    }

    const btnHeroTrip = $('btn-hero-trip');
    if (btnHeroTrip) {
        btnHeroTrip.addEventListener('click', () => {
            showTab('trip');
            $('tabs').scrollIntoView({ block: 'start', behavior: 'smooth' });
        });
    }

    const btnPickerTrip = $('btn-picker-trip');
    if (btnPickerTrip) {
        btnPickerTrip.addEventListener('click', () => {
            commitPicker();
            showTab('trip');
            $('tabs').scrollIntoView({ block: 'start', behavior: 'smooth' });
        });
    }
    $('tabs').addEventListener('click', e => {
        const tab = e.target.closest('[data-tab]');
        if (tab) showTab(tab.dataset.tab);
    });
    $('tabs').addEventListener('keydown', e => { // arrow keys move between tabs
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = TABS.findIndex(t => $(`tab-btn-${t}`).getAttribute('aria-selected') === 'true');
        const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
        showTab(next);
        $(`tab-btn-${next}`).focus();
    });
    document.addEventListener('click', e => {
        const link = e.target.closest('[data-goto-tab]');
        if (!link) return;
        e.preventDefault();
        showTab(link.dataset.gotoTab);
        $('tabs').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    window.addEventListener('hashchange', () => showTab(location.hash.slice(1), { remember: false }));
    let savedTab = null;
    try { savedTab = localStorage.getItem(TAB_STORAGE_KEY); } catch (e) { /* storage blocked */ }
    showTab(location.hash.slice(1) || savedTab || 'where', { remember: false });

    $('btn-wx-adjust').addEventListener('click', () => openWeatherForm($('wx-form').hidden));
    $('btn-wx-cancel').addEventListener('click', () => openWeatherForm(false));
    $('btn-wx-reset').addEventListener('click', resetWeatherOverride);
    $('wx-form').addEventListener('submit', submitWeatherForm);

    $('btn-more-reasons').addEventListener('click', () => {
        state.reasonsOpen = !state.reasonsOpen;
        renderReasonsToggle();
    });

    // --- Keep what was entered while visiting About or References (this tab only) ---
    // A snapshot goes to sessionStorage when the page is left and comes back when the page is
    // reached again by a link or Back, so nothing has to be entered twice. A reload starts
    // fresh. Weather adjustments and the open tab are kept in localStorage already.
    const SESSION_KEY = 'solunar.page';

    function snapshot() {
        if (state.lat === null) return null;
        return {
            lat: state.lat, lon: state.lon, name: state.name, region: state.region,
            source: state.source, spotId: state.spot ? state.spot.id : null, nameEdited: state.nameEdited,
            date: state.dateTouched ? inputDate.value : null,
            species: selectSpecies.value,
            water: inputWaterTemp.value,
            trophic: selectTrophic.value,
            maxDepth: inputMaxDepth.value,
            oxygen: inputMeasuredDo.value,
            turnover: inputTurnoverTemp.value,
            thermocline: inputThermocline.value,
            notes: inputReadingNotes.value,
            trip: typeof Trip !== 'undefined' && Trip.getRange ? Trip.getRange() : null, // the planner's month and range
            profile: [...profileRows.querySelectorAll('.profile-row')].map(row => ({
                depthFt: row.querySelector('.p-depth').value,
                tempF: row.querySelector('.p-temp').value,
                doMgL: row.querySelector('.p-do').value,
            })),
        };
    }

    function restore(saved) {
        if (saved.date) {
            inputDate.value = saved.date;
            state.dateTouched = true;
        }
        if (selectSpecies.options.length > 1) selectSpecies.value = saved.species; // list already loaded
        else pendingSpecies = saved.species;
        const spot = saved.spotId ? Spots.get(saved.spotId) || null : null;
        setLocation(saved.lat, saved.lon, { name: saved.name, region: saved.region, source: saved.source, spot, restored: true });
        state.nameEdited = saved.nameEdited;
        // setLocation resets the lake readings; put back what was entered
        inputWaterTemp.value = saved.water;
        selectTrophic.value = saved.trophic;
        inputMaxDepth.value = saved.maxDepth;
        inputMeasuredDo.value = saved.oxygen;
        inputTurnoverTemp.value = saved.turnover;
        inputThermocline.value = saved.thermocline;
        inputReadingNotes.value = saved.notes;
        saved.profile.forEach(row => addProfileRow(row));
        renderSpeciesInfo();
        renderLagos();
        if (saved.trip && typeof Trip !== 'undefined' && Trip.setRange) Trip.setRange(saved.trip);
        renderOxygen(); // re-rates with everything restored
    }

    window.addEventListener('pagehide', () => {
        try {
            const saved = snapshot();
            if (saved) sessionStorage.setItem(SESSION_KEY, JSON.stringify(saved));
        } catch (e) { /* storage blocked: the page starts fresh next time */ }
    });

    // Start: the session's entries when coming back to the page, else GPS
    const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    let lastSession = null;
    try {
        if (!nav || nav.type !== 'reload') lastSession = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    } catch (e) { /* storage blocked or unreadable */ }
    if (lastSession && lastSession.lat != null) restore(lastSession);
    else geolocate();
});
