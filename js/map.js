// Leaflet map for picking a location: click or tap to drop a pin, drag it to adjust.
const MapPicker = (() => {
    const DEFAULT_VIEW = { center: [39.5, -98.35], zoom: 4 }; // continental US
    const FOCUS_ZOOM = 12;

    let map = null;
    let marker = null;
    let lakeOutline = null;
    let onPick = null;

    // Leaflet reports longitudes past ±180 once the map is panned around the globe
    function wrapLon(lon) {
        return ((lon + 540) % 360) - 180;
    }

    function init(elementId, pickHandler) {
        onPick = pickHandler;
        map = L.map(elementId).setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);

        // OpenStreetMap has the most fishing detail (boat launches, small lakes, access
        // roads). Its tile servers require a Referer, so it stays blank when index.html
        // is opened straight from disk; the Esri layers work either way.
        const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            className: 'tiles-dark',
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        });
        const esriTiles = (service, options = {}) => L.tileLayer(
            `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`,
            { maxZoom: 19, ...options });
        const dark = L.layerGroup([
            esriTiles('Canvas/World_Dark_Gray_Base', { maxNativeZoom: 16, attribution: 'Map &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors' }),
            esriTiles('Canvas/World_Dark_Gray_Reference', { maxNativeZoom: 16 }),
        ]);
        const satellite = L.layerGroup([
            esriTiles('World_Imagery', { attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }),
            esriTiles('Reference/World_Boundaries_and_Places'),
        ]);
        street.addTo(map);
        L.control.layers({ 'Map': street, 'Dark': dark, 'Satellite': satellite }, null, { position: 'topright' }).addTo(map);

        map.on('click', e => {
            placeMarker(e.latlng.lat, e.latlng.lng);
            onPick(e.latlng.lat, wrapLon(e.latlng.lng));
        });
    }

    function placeMarker(lat, lon) {
        if (marker) {
            marker.setLatLng([lat, lon]);
            return;
        }
        const icon = L.divIcon({ className: 'map-pin', iconSize: [22, 22], iconAnchor: [11, 11] });
        marker = L.marker([lat, lon], { draggable: true, icon, keyboard: false }).addTo(map);
        marker.on('dragend', () => {
            const pos = marker.getLatLng();
            onPick(pos.lat, wrapLon(pos.lng));
        });
    }

    // Moves the pin to a location chosen some other way (GPS, search, saved spot)
    function show(lat, lon) {
        if (!map) return;
        placeMarker(lat, lon);
        map.setView([lat, lon], Math.max(map.getZoom(), FOCUS_ZOOM));
    }

    // Outlines the matched lake (rings of [lat, lon]; islands are cut out by the even-odd
    // fill). Not clickable, so taps still drop the pin. Pass null to clear it.
    function showLakeOutline(rings) {
        if (!map) return;
        if (lakeOutline) {
            lakeOutline.remove();
            lakeOutline = null;
        }
        if (!rings || !rings.length) return;
        lakeOutline = L.polygon(rings, {
            interactive: false,
            fillRule: 'evenodd',
            color: '#ff7b00',
            weight: 2,
            opacity: 0.9,
            fillColor: '#ff7b00',
            fillOpacity: 0.08,
        }).addTo(map);
    }

    // Re-measure after the map's container was hidden (Leaflet lays out at zero size), and
    // keep the pin in view
    function refresh() {
        if (!map) return;
        map.invalidateSize();
        if (marker) map.setView(marker.getLatLng(), Math.max(map.getZoom(), FOCUS_ZOOM));
    }

    // No location yet (a pick was cancelled before one was ever set): no pin, no outline
    function clear() {
        if (!map) return;
        if (marker) {
            marker.remove();
            marker = null;
        }
        showLakeOutline(null);
        map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
    }

    return { init, show, showLakeOutline, refresh, clear };
})();
