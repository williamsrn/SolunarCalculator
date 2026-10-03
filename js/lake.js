// Lake water quality: trophic state from LAGOS-US lake data or, for lakes it doesn't
// cover, the Water Quality Portal (USGS/EPA, free, no API key); and a dissolved oxygen
// estimate from water temperature.
const Lake = (() => {
    const WQP_URL = 'https://www.waterqualitydata.us/data';
    const SEARCH_RADIUS_MI = 2;      // without a lake outline, only sites this close to the pin
    const MAX_LAKE_RADIUS_MI = 30;   // with an outline, search far enough to cover the lake
    const SITE_SHORE_TOLERANCE_M = 150;
    // Water this stained is tea-colored (humic); it behaves more like a dystrophic lake
    const STAINED_COLOR_PCU = 40;
    const STAINED_DOC_MGL = 10;
    const YEARS_BACK = 10;
    const SITE_TYPE = 'Lake, Reservoir, Impoundment';
    const REQUEST_TIMEOUT_MS = 45000;

    const SECCHI = 'Depth, Secchi disk depth';
    const CHLOROPHYLL = ['Chlorophyll a', 'Chlorophyll a, corrected for pheophytin', 'Chlorophyll a, uncorrected for pheophytin'];
    const PHOSPHORUS = ['Phosphorus', 'Total Phosphorus, mixed forms'];
    const CHARACTERISTICS = [SECCHI, ...CHLOROPHYLL, ...PHOSPHORUS];

    // doMean/doSwing: surface DO as a fraction of saturation, and the day/night swing
    // driven by algae (photosynthesis by day, respiration at night). Rough estimates.
    const TROPHIC = {
        oligotrophic:   { label: 'Oligotrophic',   doMean: 1.00, doSwing: 0.03, blurb: 'Clear, nutrient-poor, oxygen-rich' },
        mesotrophic:    { label: 'Mesotrophic',    doMean: 0.97, doSwing: 0.08, blurb: 'Moderate nutrients, fairly clear' },
        eutrophic:      { label: 'Eutrophic',      doMean: 0.95, doSwing: 0.25, blurb: 'Fertile and weedy; low oxygen at dawn and depth in summer' },
        hypereutrophic: { label: 'Hypereutrophic', doMean: 0.90, doSwing: 0.45, blurb: 'Constant algae blooms; fish-kill risk in summer' },
        dystrophic:     { label: 'Dystrophic',     doMean: 0.85, doSwing: 0.05, blurb: 'Tea-colored bog water; low productivity' },
    };

    const DO_GOOD = 6.5;     // mg/L: optimal feeding
    const DO_MARGINAL = 4.0; // mg/L: feeding slows below this, shutdown approaching 3

    // --- Water Quality Portal ---
    async function fetchCsv(endpoint, params) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const res = await fetch(`${WQP_URL}/${endpoint}/search?${params}`, { signal: controller.signal });
            if (!res.ok) throw new Error(`Water Quality Portal HTTP ${res.status}`);
            return parseCsv(await res.text());
        } finally {
            clearTimeout(timer);
        }
    }

    function parseCsv(text) {
        const rows = [];
        let row = [], field = '', inQuotes = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inQuotes) {
                if (c !== '"') field += c;
                else if (text[i + 1] === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else if (c === '"') inQuotes = true;
            else if (c === ',') { row.push(field); field = ''; }
            else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
            else if (c !== '\r') field += c;
        }
        if (field || row.length) { row.push(field); rows.push(row); }

        const [header, ...body] = rows;
        if (!header) return [];
        return body.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
    }

    function queryParams(lat, lon, radiusMiles) {
        const start = new Date();
        start.setFullYear(start.getFullYear() - YEARS_BACK);
        const params = new URLSearchParams({
            lat: lat.toFixed(5), long: lon.toFixed(5), within: radiusMiles,
            siteType: SITE_TYPE, mimeType: 'csv', zip: 'no',
            startDateLo: `01-01-${start.getFullYear()}`,
        });
        for (const c of CHARACTERISTICS) params.append('characteristicName', c);
        return params;
    }

    // --- Unit normalization ---
    function toMeters(value, unit) {
        const factor = { m: 1, ft: 0.3048, in: 0.0254, cm: 0.01 }[unit.trim().toLowerCase()];
        return factor ? value * factor : null;
    }

    // Chlorophyll and phosphorus concentrations in µg/L
    function toMicrogramsPerLiter(value, unit) {
        const u = unit.trim().toLowerCase().replace(/\s+as\s+p$/, '');
        if (['ug/l', 'µg/l', 'μg/l', 'mg/m3', 'ppb'].includes(u)) return value;
        if (['mg/l', 'ppm'].includes(u)) return value * 1000;
        return null;
    }

    // Converts a result row into { kind, value, month, year, site }, or null if unusable
    function toSample(row) {
        if (row.ResultDetectionConditionText) return null; // "not detected", etc.
        const raw = parseFloat(row.ResultMeasureValue);
        if (!Number.isFinite(raw) || raw <= 0) return null;

        const name = row.CharacteristicName;
        const unit = row['ResultMeasure/MeasureUnitCode'] || '';
        let kind, value;
        if (name === SECCHI) {
            kind = 'secchi'; value = toMeters(raw, unit);
        } else if (CHLOROPHYLL.includes(name)) {
            kind = 'chlorophyll'; value = toMicrogramsPerLiter(raw, unit);
        } else if (PHOSPHORUS.includes(name)) {
            const fraction = row.ResultSampleFractionText;
            if (fraction && fraction !== 'Total') return null;
            kind = 'phosphorus'; value = toMicrogramsPerLiter(raw, unit);
        }
        if (!kind || value == null) return null;

        const [year, month] = (row.ActivityStartDate || '').split('-').map(Number);
        if (!year || !month) return null;
        return { kind, value, year, month, site: row.MonitoringLocationIdentifier };
    }

    // --- Analysis ---
    function median(values) {
        if (!values.length) return null;
        const sorted = [...values].sort((a, b) => a - b);
        const mid = sorted.length >> 1;
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function distanceMiles(lat1, lon1, lat2, lon2) {
        const rad = Math.PI / 180;
        const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
        return 3958.8 * 2 * Math.asin(Math.sqrt(a));
    }

    // Carlson's Trophic State Index uses summer (Jun-Sep) samples when there are enough
    function summerMedian(samples) {
        const summer = samples.filter(s => s.month >= 6 && s.month <= 9);
        return median((summer.length >= 3 ? summer : samples).map(s => s.value));
    }

    function classify(tsi) {
        if (tsi < 40) return 'oligotrophic';
        if (tsi < 50) return 'mesotrophic';
        if (tsi < 70) return 'eutrophic';
        return 'hypereutrophic';
    }

    // Carlson TSI from summer medians (clarity m, chlorophyll and phosphorus µg/L)
    function trophicFrom(secchi, chlorophyll, phosphorus) {
        const tsiParts = {
            secchi: secchi != null ? 60 - 14.41 * Math.log(secchi) : null,
            chlorophyll: chlorophyll != null ? 9.81 * Math.log(chlorophyll) + 30.6 : null,
            phosphorus: phosphorus != null ? 14.42 * Math.log(phosphorus) + 4.15 : null,
        };

        // Water murkier than its algae explains points to tannin stain (dystrophic) or
        // suspended sediment; classify from the nutrient measures in that case.
        let hint = null;
        let used = Object.values(tsiParts).filter(v => v != null);
        const nutrientParts = [tsiParts.chlorophyll, tsiParts.phosphorus].filter(v => v != null);
        if (tsiParts.secchi != null && nutrientParts.length) {
            const nutrientTsi = nutrientParts.reduce((a, b) => a + b, 0) / nutrientParts.length;
            if (tsiParts.secchi - nutrientTsi >= 10) {
                hint = 'Water is murkier than its algae levels explain. It may be tea-colored (dystrophic) or carry suspended sediment.';
                used = nutrientParts;
            }
        }
        const tsi = used.length ? used.reduce((a, b) => a + b, 0) / used.length : null;
        return { tsi, trophicKey: tsi != null ? classify(tsi) : null, hint };
    }

    function analyze(rows, stations, lat, lon) {
        const samples = rows.map(toSample).filter(Boolean);
        const byKind = kind => samples.filter(s => s.kind === kind);

        const secchi = summerMedian(byKind('secchi'));
        const chlorophyll = summerMedian(byKind('chlorophyll'));
        const phosphorus = summerMedian(byKind('phosphorus'));
        const { tsi, trophicKey, hint } = trophicFrom(secchi, chlorophyll, phosphorus);

        let nearest = null;
        for (const st of stations) {
            const sLat = parseFloat(st.LatitudeMeasure), sLon = parseFloat(st.LongitudeMeasure);
            if (!Number.isFinite(sLat) || !Number.isFinite(sLon)) continue;
            const miles = distanceMiles(lat, lon, sLat, sLon);
            if (!nearest || miles < nearest.miles) nearest = { name: st.MonitoringLocationName, miles };
        }

        const orgCounts = {};
        for (const r of rows) orgCounts[r.OrganizationFormalName] = (orgCounts[r.OrganizationFormalName] || 0) + 1;
        const topOrg = Object.entries(orgCounts).sort((a, b) => b[1] - a[1])[0];
        const years = samples.map(s => s.year);

        return {
            found: samples.length > 0,
            tsi, trophicKey,
            secchi, chlorophyll, phosphorus,
            hint,
            sampleCount: samples.length,
            siteCount: new Set(samples.map(s => s.site)).size,
            nearest,
            source: topOrg ? topOrg[0] : null,
            yearRange: years.length ? [Math.min(...years), Math.max(...years)] : null,
        };
    }

    // Radius (miles) from the pin that covers the whole lake outline
    function radiusCovering(lat, lon, rings) {
        let far = 0;
        for (const ring of rings) for (const [pLat, pLon] of ring) far = Math.max(far, distanceMiles(lat, lon, pLat, pLon));
        return Math.min(MAX_LAKE_RADIUS_MI, Math.max(1, Math.ceil(far + 0.25)));
    }

    function siteOnLake(station, rings) {
        const sLat = parseFloat(station.LatitudeMeasure), sLon = parseFloat(station.LongitudeMeasure);
        if (!Number.isFinite(sLat) || !Number.isFinite(sLon)) return false;
        return LakeDB.pointInRings(sLat, sLon, rings) || LakeDB.distanceToRings(sLat, sLon, rings) <= SITE_SHORE_TOLERANCE_M;
    }

    // With the lake's outline, searches the whole lake but keeps only sampling sites on it,
    // so neighboring lakes are never mixed in. Without one, uses sites near the pin only.
    async function lookup(lat, lon, rings = null) {
        const radius = rings ? radiusCovering(lat, lon, rings) : SEARCH_RADIUS_MI;
        const params = queryParams(lat, lon, radius);
        let [rows, stations] = await Promise.all([fetchCsv('Result', params), fetchCsv('Station', params)]);
        if (rings) {
            stations = stations.filter(st => siteOnLake(st, rings));
            const onLake = new Set(stations.map(st => st.MonitoringLocationIdentifier));
            rows = rows.filter(r => onLake.has(r.MonitoringLocationIdentifier));
        }
        return { ...analyze(rows, stations, lat, lon), radius, onLakeOnly: !!rings };
    }

    // Same shape as lookup(), from a LAGOS-US lake record (summer medians, 2000 on)
    function fromLagos(lagos) {
        if (lagos.tsi == null) return null;
        const { tsi, trophicKey, hint } = trophicFrom(lagos.secchiM, lagos.chlaUgL, lagos.tpUgL);
        const stained = (lagos.colorPcu != null && lagos.colorPcu >= STAINED_COLOR_PCU)
            || (lagos.docMgL != null && lagos.docMgL >= STAINED_DOC_MGL);
        const stainNote = stained
            ? `Tea-colored water (${[lagos.colorPcu != null ? `color ${Math.round(lagos.colorPcu)} PCU` : null,
                lagos.docMgL != null ? `dissolved organic carbon ${lagos.docMgL.toFixed(1)} mg/L` : null].filter(Boolean).join(', ')}). ` +
              'Stained lakes act partly dystrophic: shallower thermocline and fish sitting shallower.'
            : null;
        return {
            found: true,
            tsi, trophicKey,
            secchi: lagos.secchiM, chlorophyll: lagos.chlaUgL, phosphorus: lagos.tpUgL,
            hint: [hint, stainNote].filter(Boolean).join(' ') || null,
            sampleCount: lagos.nSecchi + lagos.nChla + lagos.nTp,
            siteCount: null,
            nearest: null,
            source: 'LAGOS-US (state, federal and volunteer monitoring)',
            yearRange: lagos.yearFirst ? [lagos.yearFirst, lagos.yearLast] : null,
            fromLagos: true,
        };
    }

    // --- Dissolved oxygen estimate ---
    // DO at 100% saturation (mg/L), Benson & Krause (1984), corrected for elevation
    function saturation(tempC, elevationM) {
        const T = tempC + 273.15;
        const lnDo = -139.34411 + 1.575701e5 / T - 6.642308e7 / T ** 2 + 1.2438e10 / T ** 3 - 8.621949e11 / T ** 4;
        const pressureAtm = Math.pow(1 - 2.25577e-5 * elevationM, 5.25588);
        return Math.exp(lnDo) * pressureAtm;
    }

    function estimateOxygen(tempF, elevationM, trophicKey) {
        const trophic = TROPHIC[trophicKey];
        const sat = saturation((tempF - 32) * 5 / 9, elevationM || 0);
        // Algae only drive a big day/night swing in warm water
        const warmth = Math.min(Math.max((tempF - 50) / 25, 0), 1);
        const swing = trophic.doSwing * warmth;
        return {
            saturation: sat,
            dawn: sat * (trophic.doMean - swing),
            afternoon: sat * (trophic.doMean + swing),
            // Lowest around 5 AM, highest around 5 PM
            atHour: hour => sat * (trophic.doMean + swing * Math.cos(2 * Math.PI * (hour - 17) / 24)),
        };
    }

    function oxygenStatus(mgL) {
        if (mgL >= DO_GOOD) return { level: 'good', label: 'Good: fish feed normally' };
        if (mgL >= DO_MARGINAL) return { level: 'marginal', label: 'Marginal: feeding slows, trout stressed' };
        return { level: 'poor', label: 'Low: fish stressed, bite shuts down' };
    }

    return { TROPHIC, SEARCH_RADIUS_MI, lookup, fromLagos, estimateOxygen, oxygenStatus };
})();
