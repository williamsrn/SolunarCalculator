document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const btnGeolocate = document.getElementById('btn-geolocate');
    const inputCity = document.getElementById('input-city');
    const btnSearchCity = document.getElementById('btn-search-city');
    const inputManualLat = document.getElementById('input-manual-lat');
    const inputManualLon = document.getElementById('input-manual-lon');
    const btnApplyManual = document.getElementById('btn-apply-manual');
    const inputDate = document.getElementById('input-date');
    const errorMsg = document.getElementById('error-message');

    // Display Elements
    const valLat = document.getElementById('val-lat');
    const valLon = document.getElementById('val-lon');
    const valLocName = document.getElementById('val-loc-name');
    
    const valZenith = document.getElementById('val-zenith');
    const valNadir = document.getElementById('val-nadir');
    const valMoonrise = document.getElementById('val-moonrise');
    const valMoonset = document.getElementById('val-moonset');
    const valPhase = document.getElementById('val-phase');

    // State
    let currentLat = null;
    let currentLon = null;
    let currentDate = new Date();

    // Initialize date input (local time YYYY-MM-DD)
    const year = currentDate.getFullYear();
    const month = String(currentDate.getMonth() + 1).padStart(2, '0');
    const day = String(currentDate.getDate()).padStart(2, '0');
    inputDate.value = `${year}-${month}-${day}`;

    // --- Core Astronomy Logic ---
    function calculateSolunar() {
        if (currentLat === null || currentLon === null) return;
        
        try {
            // Astronomy Engine requires a Date object and an Observer
            const dateVal = inputDate.value;
            const date = dateVal ? new Date(dateVal + 'T00:00:00') : new Date();
            // Defaulting elevation to 0 as it has minimal impact on major transits
            const observer = new Astronomy.Observer(currentLat, currentLon, 0); 
            
            // Calculate Upper Transit (Zenith) - Hour Angle 0
            // and Lower Transit (Nadir) - Hour Angle 12
            // Since we want the major periods for the *selected local day*, we should start the search from midnight local time.
            const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0);
            
            // Find Zenith (Upper Transit)
            let zenithTime = null;
            let currentSearchDate = new Date(startOfDay);
            for(let i=0; i<3; i++) {
                const hourAngleEvent = Astronomy.SearchHourAngle('Moon', observer, 0, currentSearchDate, 1);
                if (hourAngleEvent && hourAngleEvent.time.date.getDate() === date.getDate()) {
                    zenithTime = hourAngleEvent.time.date;
                    break;
                }
                if (hourAngleEvent) currentSearchDate = new Date(hourAngleEvent.time.date.getTime() + 1000 * 60 * 60 * 12);
            }

            // Find Nadir (Lower Transit)
            let nadirTime = null;
            let currentSearchDateNadir = new Date(startOfDay);
            for(let i=0; i<3; i++) {
                const hourAngleEvent = Astronomy.SearchHourAngle('Moon', observer, 12, currentSearchDateNadir, 1);
                if (hourAngleEvent && hourAngleEvent.time.date.getDate() === date.getDate()) {
                    nadirTime = hourAngleEvent.time.date;
                    break;
                }
                if (hourAngleEvent) currentSearchDateNadir = new Date(hourAngleEvent.time.date.getTime() + 1000 * 60 * 60 * 12);
            }

            // Find Moonrise and Moonset
            const riseEvent = Astronomy.SearchRiseSet('Moon', observer, 1, startOfDay, 1); // 1 = rise
            const setEvent = Astronomy.SearchRiseSet('Moon', observer, -1, startOfDay, 1); // -1 = set

            // Illumination Phase
            const illum = Astronomy.Illumination('Moon', startOfDay);
            const phasePct = Math.round(illum.phase_fraction * 100);

            // Update UI
            valZenith.textContent = formatTime(zenithTime);
            valNadir.textContent = formatTime(nadirTime);
            
            // Rise/Set are returned as complex objects, check if they exist
            valMoonrise.textContent = riseEvent && riseEvent.date.getDate() === date.getDate() ? formatTime(riseEvent.date) : '--:--';
            valMoonset.textContent = setEvent && setEvent.date.getDate() === date.getDate() ? formatTime(setEvent.date) : '--:--';
            
            valPhase.textContent = phasePct + '%';
            hideError();

        } catch (e) {
            console.error(e);
            showError("Failed to calculate periods. Check console for details.");
        }
    }

    // --- Helpers ---
    function formatTime(dateObj) {
        if (!dateObj) return '--:--';
        return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function updateLocationUI(lat, lon, name = "Custom Location") {
        currentLat = parseFloat(lat);
        currentLon = parseFloat(lon);
        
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
        
        valLocName.textContent = "Searching coordinates...";
        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`);
            const data = await res.json();
            
            if (data && data.length > 0) {
                const best = data[0];
                updateLocationUI(best.lat, best.lon, best.display_name.split(',')[0]);
            } else {
                showError("Location not found.");
                valLocName.textContent = "Search Failed";
            }
        } catch (e) {
            showError("Network error while searching location.");
            valLocName.textContent = "Network Error";
        }
    }

    // --- Event Listeners ---
    btnGeolocate.addEventListener('click', geolocate);
    
    btnSearchCity.addEventListener('click', searchCity);
    inputCity.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') searchCity();
    });

    btnApplyManual.addEventListener('click', () => {
        const lat = inputManualLat.value;
        const lon = inputManualLon.value;
        if (lat && lon) {
            updateLocationUI(lat, lon, "Manual Coordinates");
        } else {
            showError("Please enter both latitude and longitude.");
        }
    });

    inputDate.addEventListener('change', () => {
        calculateSolunar();
    });

    // Initial Trigger
    geolocate();
});
