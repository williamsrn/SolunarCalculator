// Hourly weather from Open-Meteo (free, no API key). Units are imperial.
const Weather = (() => {
    const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
    const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
    const HOURLY_VARS = [
        'temperature_2m', 'precipitation_probability', 'precipitation', 'cloud_cover',
        'pressure_msl', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'
    ];
    // The forecast API reaches 15 days ahead. It accepts past dates but its older data
    // can be empty, so anything before the last couple of days comes from the archive
    // (which lags real time by about a day).
    const FORECAST_PAST_DAYS = 2;
    const FORECAST_AHEAD_DAYS = 15;
    const HPA_TO_INHG = 0.02953;
    // 3-hour pressure tendency thresholds (inHg), in line with NWS "steady"/"rapidly" wording
    const TREND_STEADY = 0.02;
    const TREND_RAPID = 0.06;
    const MS_PER_HOUR = 60 * 60 * 1000;
    const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

    function addDays(dateStr, n) {
        const [y, m, d] = dateStr.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    }

    function daysBetween(fromStr, toStr) {
        return Math.round((Date.parse(toStr) - Date.parse(fromStr)) / (24 * MS_PER_HOUR));
    }

    // Which Open-Meteo endpoint covers the date, or null if it is too far ahead
    function sourceFor(dateStr, todayStr) {
        const diff = daysBetween(todayStr, dateStr);
        if (diff > FORECAST_AHEAD_DAYS) return null;
        return diff >= -FORECAST_PAST_DAYS ? 'forecast' : 'archive';
    }

    // Fetches hourly data covering the local day plus a day either side
    // (needed for pressure trends at midnight and for any UTC offset).
    async function fetchDay(lat, lon, dateStr, todayStr) {
        const source = sourceFor(dateStr, todayStr);
        if (!source) return { source: null };

        let endDate = addDays(dateStr, 1);
        if (source === 'forecast' && daysBetween(todayStr, endDate) > FORECAST_AHEAD_DAYS) endDate = dateStr;

        const params = new URLSearchParams({
            latitude: lat.toFixed(4),
            longitude: lon.toFixed(4),
            hourly: HOURLY_VARS.join(','),
            timezone: 'GMT',
            timeformat: 'unixtime',
            temperature_unit: 'fahrenheit',
            wind_speed_unit: 'mph',
            precipitation_unit: 'inch',
            start_date: addDays(dateStr, -1),
            end_date: endDate,
        });
        const res = await fetch(`${source === 'forecast' ? FORECAST_URL : ARCHIVE_URL}?${params}`);
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.reason || `HTTP ${res.status}`);

        const h = data.hourly;
        const hours = h.time.map((t, i) => ({
            time: new Date(t * 1000),
            temp: h.temperature_2m[i],
            precipProb: h.precipitation_probability ? h.precipitation_probability[i] : null,
            precip: h.precipitation[i],
            cloud: h.cloud_cover[i],
            pressure: h.pressure_msl[i] == null ? null : h.pressure_msl[i] * HPA_TO_INHG,
            wind: h.wind_speed_10m[i],
            windDir: h.wind_direction_10m[i],
            gust: h.wind_gusts_10m[i],
        }));
        return { source, elevation: data.elevation, hours };
    }

    // Fetches hourly data across a date range covering startDate to endDate.
    // Makes at most 1 forecast request and 1 archive request to avoid rate-limiting.
    // Returns { hours, days: { [dateStr]: 'forecast'|'outlook'|'past' }, elevation }
    async function fetchRange(lat, lon, startDate, endDate, todayStr) {
        const days = {};
        let cur = startDate;
        const pastDates = [];
        const forecastDates = [];

        while (cur <= endDate) {
            const diff = daysBetween(todayStr, cur);
            let status = 'outlook';
            if (diff <= FORECAST_AHEAD_DAYS) {
                if (diff >= -FORECAST_PAST_DAYS) {
                    status = 'forecast';
                    forecastDates.push(cur);
                } else {
                    status = 'past';
                    pastDates.push(cur);
                }
            }
            days[cur] = status;
            cur = addDays(cur, 1);
        }

        let pastPromise = null;
        let forecastPromise = null;

        if (pastDates.length > 0) {
            const minPast = pastDates[0];
            const maxPast = pastDates[pastDates.length - 1];
            const start = addDays(minPast, -1);
            const end = addDays(maxPast, 1);
            const params = new URLSearchParams({
                latitude: lat.toFixed(4),
                longitude: lon.toFixed(4),
                hourly: HOURLY_VARS.join(','),
                timezone: 'GMT',
                timeformat: 'unixtime',
                temperature_unit: 'fahrenheit',
                wind_speed_unit: 'mph',
                precipitation_unit: 'inch',
                start_date: start,
                end_date: end,
            });
            pastPromise = fetch(`${ARCHIVE_URL}?${params}`)
                .then(r => r.json())
                .catch(err => ({ error: true, reason: String(err) }));
        }

        if (forecastDates.length > 0) {
            const minFc = forecastDates[0];
            const maxFc = forecastDates[forecastDates.length - 1];
            let start = addDays(minFc, -1);
            if (daysBetween(todayStr, start) < -FORECAST_PAST_DAYS) {
                start = addDays(todayStr, -FORECAST_PAST_DAYS);
            }
            let end = addDays(maxFc, 1);
            if (daysBetween(todayStr, end) > FORECAST_AHEAD_DAYS) {
                end = addDays(todayStr, FORECAST_AHEAD_DAYS);
            }
            const params = new URLSearchParams({
                latitude: lat.toFixed(4),
                longitude: lon.toFixed(4),
                hourly: HOURLY_VARS.join(','),
                timezone: 'GMT',
                timeformat: 'unixtime',
                temperature_unit: 'fahrenheit',
                wind_speed_unit: 'mph',
                precipitation_unit: 'inch',
                start_date: start,
                end_date: end,
            });
            forecastPromise = fetch(`${FORECAST_URL}?${params}`)
                .then(r => r.json())
                .catch(err => ({ error: true, reason: String(err) }));
        }

        const [pastData, forecastData] = await Promise.all([pastPromise, forecastPromise]);
        let elevation = null;
        const allHours = [];
        const seenTimes = new Set();

        function addHourly(data) {
            if (!data || data.error || !data.hourly) return;
            if (data.elevation != null && elevation == null) elevation = data.elevation;
            const h = data.hourly;
            for (let i = 0; i < h.time.length; i++) {
                const tSec = h.time[i];
                if (seenTimes.has(tSec)) continue;
                seenTimes.add(tSec);
                allHours.push({
                    time: new Date(tSec * 1000),
                    temp: h.temperature_2m[i],
                    precipProb: h.precipitation_probability ? h.precipitation_probability[i] : null,
                    precip: h.precipitation[i],
                    cloud: h.cloud_cover[i],
                    pressure: h.pressure_msl[i] == null ? null : h.pressure_msl[i] * HPA_TO_INHG,
                    wind: h.wind_speed_10m[i],
                    windDir: h.wind_direction_10m[i],
                    gust: h.wind_gusts_10m[i],
                });
            }
        }

        if (pastData) addHourly(pastData);
        if (forecastData) addHourly(forecastData);

        allHours.sort((a, b) => a.time - b.time);
        return { hours: allHours, days, elevation };
    }

    function compass(deg) {
        return deg == null ? '' : COMPASS[Math.round(deg / 22.5) % 16];
    }

    // Closest hourly record to the instant, if one is within the hour
    function hourAt(weather, date) {
        if (!weather || !weather.hours) return null;
        let best = null;
        for (const hour of weather.hours) {
            const gap = Math.abs(hour.time - date);
            if (gap <= MS_PER_HOUR && (!best || gap < Math.abs(best.time - date))) best = hour;
        }
        return best;
    }

    function pressureTrend(weather, date) {
        const now = hourAt(weather, date);
        const before = hourAt(weather, new Date(date.getTime() - 3 * MS_PER_HOUR));
        if (!now || !before || now.pressure == null || before.pressure == null) return null;

        const change = now.pressure - before.pressure;
        const size = Math.abs(change);
        let label = 'Steady', arrow = '→';
        if (size >= TREND_STEADY) {
            label = (size >= TREND_RAPID ? 'Rapidly ' : '') + (change > 0 ? 'rising' : 'falling');
            label = label[0].toUpperCase() + label.slice(1);
            arrow = change > 0 ? '↑' : '↓';
        }
        return { pressure: now.pressure, change, label, arrow };
    }

    function summarizeDay(weather, day) {
        const hours = (weather.hours || []).filter(h => h.time >= day.start && h.time < day.end);
        if (!hours.length) return null;

        const values = key => hours.map(h => h[key]).filter(v => v != null);
        const max = arr => arr.length ? Math.max(...arr) : null;
        const temps = values('temp');
        const clouds = values('cloud');
        const probs = values('precipProb');

        // Speed-weighted mean wind direction
        let x = 0, y = 0;
        for (const h of hours) {
            if (h.wind == null || h.windDir == null) continue;
            x += h.wind * Math.sin(h.windDir * Math.PI / 180);
            y += h.wind * Math.cos(h.windDir * Math.PI / 180);
        }
        const meanDir = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;

        return {
            high: max(temps),
            low: temps.length ? Math.min(...temps) : null,
            precipTotal: values('precip').reduce((a, b) => a + b, 0),
            precipChance: max(probs),
            windMax: max(values('wind')),
            gustMax: max(values('gust')),
            windDir: compass(meanDir),
            cloudAvg: clouds.length ? clouds.reduce((a, b) => a + b, 0) / clouds.length : null,
        };
    }

    // --- The angler's own weather ("a shower just popped up") ---
    // override: { fromMs, sky: 'clear'|'partly'|'overcast', rain: 'none'|'light'|'shower'|'heavy'|'storm',
    //             windMph, windDir (degrees), airTempF }; null/undefined fields keep the forecast.
    const SKY_CLOUD = { clear: 10, partly: 45, overcast: 90 };
    const RAIN_IN_HR = { none: 0, light: 0.03, shower: 0.15, heavy: 0.35, storm: 0.4 };
    const RAIN_MIN_CLOUD = 80; // rain without a sky choice: at least this cloudy
    const GUST_RATIO = 1.4;

    /**
     * The weather with the override applied to every hour from override.fromMs (or the
     * start of the day) to the end of the day. With no forecast for the day (too far
     * ahead), the hours are built from the override alone (no pressure). Adjusted hours
     * carry adjusted: true, and storm: true for a thunderstorm. Returns the weather
     * unchanged when there's no override.
     */
    function withOverride(weather, override, day) {
        if (!override) return weather;
        const from = Math.max(day.start.getTime(), override.fromMs != null ? override.fromMs : 0);
        const to = day.end.getTime();
        let hours = weather && weather.hours ? weather.hours : null;
        if (!hours) {
            hours = [];
            for (let t = day.start.getTime() - 24 * MS_PER_HOUR; t < to + 24 * MS_PER_HOUR; t += MS_PER_HOUR) {
                hours.push({ time: new Date(t), temp: null, precipProb: null, precip: null, cloud: null, pressure: null, wind: null, windDir: null, gust: null });
            }
        }
        const adjusted = hours.map(h => {
            const t = h.time.getTime();
            if (t < from || t >= to) return h;
            const n = { ...h, adjusted: true };
            if (override.sky) n.cloud = SKY_CLOUD[override.sky];
            if (override.rain) {
                n.precip = RAIN_IN_HR[override.rain];
                n.precipProb = override.rain === 'none' ? 0 : 100;
                n.storm = override.rain === 'storm';
                if (override.rain !== 'none' && !override.sky) n.cloud = Math.max(n.cloud == null ? 0 : n.cloud, RAIN_MIN_CLOUD);
            }
            if (override.windMph != null) {
                n.wind = override.windMph;
                n.gust = Math.round(override.windMph * GUST_RATIO);
            }
            if (override.windDir != null) n.windDir = override.windDir;
            if (override.airTempF != null) n.temp = override.airTempF;
            return n;
        });
        return { ...(weather || {}), source: weather && weather.source ? weather.source : 'user', hours: adjusted, override };
    }

    // Any thunderstorm hour in the day (from the angler's weather)
    function hasStorm(weather, day) {
        return !!(weather && weather.hours && weather.hours.some(h => h.storm && h.time >= day.start && h.time < day.end));
    }

    return { fetchDay, fetchRange, hourAt, pressureTrend, summarizeDay, compass, withOverride, hasStorm, SKY_CLOUD, RAIN_IN_HR };
})();
