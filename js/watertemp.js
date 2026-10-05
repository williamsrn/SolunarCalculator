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
    const COOLING_LAG = 1.3;        // lakes cool more slowly than they warm (stored heat)
    const SUN_BONUS_F = 5;          // summer surface above the mean air temperature, at full warmth...
    const SUN_BONUS_FROM = 39, SUN_BONUS_FULL = 70; // ...growing from none at 39°F to full at 70°F
    const ICE_F = 33;
    // Hot climates: evaporation and mixing hold the surface down (Texas reservoirs peak near
    // 88-90°F, Lake Mead near 84°F), so above HOT_KNEE_F the estimate rises at HOT_SLOPE
    const HOT_KNEE_F = 82, HOT_SLOPE = 0.5;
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
    function estimate(dailyAirF, { maxDepthFt = null } = {}) {
        const air = (dailyAirF || []).filter(Number.isFinite);
        if (air.length < MIN_DAYS) return null;
        const lag = maxDepthFt != null ? interpolate(LAG_DAYS, maxDepthFt) : LAG_UNKNOWN;

        const series = [];
        let ema = air.slice(0, 7).reduce((s, v) => s + v, 0) / Math.min(7, air.length);
        for (const a of air) {
            const target = Math.max(a, ICE_F);
            ema += (target - ema) / (target < ema ? lag * COOLING_LAG : lag);
            const warmth = Math.min(Math.max((ema - SUN_BONUS_FROM) / (SUN_BONUS_FULL - SUN_BONUS_FROM), 0), 1);
            const raw = ema + SUN_BONUS_F * warmth;
            series.push(Math.max(ICE_F, raw > HOT_KNEE_F ? HOT_KNEE_F + (raw - HOT_KNEE_F) * HOT_SLOPE : raw));
        }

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
