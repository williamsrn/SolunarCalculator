// Estimated surface water temperature from recent air temperatures, for when no reading
// is entered. Pure functions: no DOM access.
//
// The lake surface follows the air with a lag: an exponential average of the daily mean
// air temperature (deeper lakes lag more, and give up their heat more slowly in fall),
// plus a few degrees in warm weather (sun heats the surface above the air mean), never
// below 33°F (ice). Good to a few degrees on most days; a typed reading always wins.
const WaterTemp = (() => {
    const LAG_DAYS = [[15, 7], [40, 10], [100, 13]]; // max depth ft -> days of lag (shallow lakes react fastest)
    const LAG_UNKNOWN = 10;
    // Lakes cool more slowly than they warm (stored heat), deep ones most (they reached 39°F
    // 1-2 weeks early in the estimate): max depth ft -> extra lag factor when cooling
    const COOLING_LAG = [[15, 1.2], [40, 1.3], [100, 1.6]];
    const SUN_BONUS_F = 5;          // summer surface above the mean air temperature, at full warmth
                                    // and full summer sun (scaled down after midsummer, see sunShare)...
    const SUN_BONUS_FROM = 39, SUN_BONUS_FULL = 70; // ...growing from none at 39°F to full at 70°F
    const ICE_F = 33;
    // Hot climates: evaporation and mixing hold the surface down (Texas reservoirs peak near
    // 88-90°F, Lake Mead near 84°F), so above HOT_KNEE_F the estimate rises at HOT_SLOPE
    const HOT_KNEE_F = 82, HOT_SLOPE = 0.3;
    const MIN_DAYS = 21;            // fewer days of air temperatures than this: no estimate
    const TREND_DAYS = 7, TREND_F = 1; // change over a week that counts as warming / cooling

    const interpolate = (pairs, x) => {
        if (x <= pairs[0][0]) return pairs[0][1];
        for (let i = 1; i < pairs.length; i++) {
            if (x <= pairs[i][0]) {
                const [x0, y0] = pairs[i - 1], [x1, y1] = pairs[i];
                return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
            }
        }
        return pairs[pairs.length - 1][1];
    };

    /**
     * dailyAirF: daily mean air temperatures (°F), oldest first, ending on the day wanted.
     * At least MIN_DAYS; a few months gives the season's peak for the seasonal phase.
     * Returns { surfaceF, trend: 'warming'|'cooling'|null, seasonPeakF, series } or null.
     *   seasonPeakF: the warmest estimate since the coldest point in the series (how far
     *   the spring warm-up has already gone).
     */
    // How much of the summer sun bonus applies on a day of the year: full around the solstice,
    // none at the equinoxes and in winter (the estimate ran 2-6°F warm in September)
    const SOLSTICE_DOY = 172;
    function sunShare(doy, lat) {
        const d = lat < 0 ? (doy + 182) % 365 : doy;
        return Math.max(0, Math.cos(2 * Math.PI * (d - SOLSTICE_DOY) / 365));
    }

    // endDate (optional, the day wanted) and lat: scale the sun bonus by the time of year
    function estimate(dailyAirF, { maxDepthFt = null, endDate = null, lat = 45 } = {}) {
        const air = (dailyAirF || []).filter(Number.isFinite);
        if (air.length < MIN_DAYS) return null;
        const lag = maxDepthFt != null ? interpolate(LAG_DAYS, maxDepthFt) : LAG_UNKNOWN;
        const coolLag = interpolate(COOLING_LAG, maxDepthFt != null ? maxDepthFt : 40);
        const endDoy = endDate ? Math.floor((endDate - Date.UTC(endDate.getUTCFullYear(), 0, 1)) / 86400000) + 1 : null;

        const series = [];
        let ema = air.slice(0, 7).reduce((s, v) => s + v, 0) / Math.min(7, air.length);
        air.forEach((a, i) => {
            const target = Math.max(a, ICE_F);
            ema += (target - ema) / (target < ema ? lag * coolLag : lag);
            const warmth = Math.min(Math.max((ema - SUN_BONUS_FROM) / (SUN_BONUS_FULL - SUN_BONUS_FROM), 0), 1);
            const sun = endDoy != null ? sunShare(((endDoy - (air.length - 1 - i)) % 365 + 365) % 365 || 365, lat) : 1;
            const raw = ema + SUN_BONUS_F * warmth * sun;
            series.push(Math.max(ICE_F, raw > HOT_KNEE_F ? HOT_KNEE_F + (raw - HOT_KNEE_F) * HOT_SLOPE : raw));
        });

        const surfaceF = series[series.length - 1];
        const weekAgo = series[series.length - 1 - TREND_DAYS];
        const change = surfaceF - weekAgo;
        const trend = change >= TREND_F ? 'warming' : change <= -TREND_F ? 'cooling' : null;
        let coldest = 0;
        series.forEach((v, i) => { if (v <= series[coldest]) coldest = i; });
        const seasonPeakF = Math.max(...series.slice(coldest));
        return { surfaceF, trend, seasonPeakF, series };
    }

    return { estimate };
})();
