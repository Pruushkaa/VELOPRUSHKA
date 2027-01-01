import { GEOCODING_API_URL, WEATHER_API_URL } from '../config/endpoints';
import { resilientFetch } from '../lib/http';
import type { CityLocation, HourlyForecast, RideWindow, WeatherData } from '../types';
import { getCached, setCached } from './apiCache';

const WEATHER_CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutes

export interface WeatherCodeInfo {
  label: string;
  kind: 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';
}

export function getWeatherInfo(code: number): WeatherCodeInfo {
  if (code === 0) return { label: 'Ясно', kind: 'clear' };
  if (code === 1 || code === 2) return { label: 'Малооблачно', kind: 'partly' };
  if (code === 3) return { label: 'Пасмурно', kind: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Туман', kind: 'fog' };
  if (code >= 51 && code <= 57) return { label: 'Морось', kind: 'drizzle' };
  if (code >= 61 && code <= 67) return { label: 'Дождь', kind: 'rain' };
  if (code >= 71 && code <= 77) return { label: 'Снег', kind: 'snow' };
  if (code >= 80 && code <= 82) return { label: 'Ливень', kind: 'rain' };
  if (code >= 85 && code <= 86) return { label: 'Снегопад', kind: 'snow' };
  if (code >= 95) return { label: 'Гроза', kind: 'storm' };
  return { label: 'Переменно', kind: 'partly' };
}

export function getWindDirectionLabel(deg: number): string {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  const normalized = ((deg % 360) + 360) % 360;
  return dirs[Math.round(normalized / 45) % 8];
}

export function getWindHint(speedMs: number): string {
  if (speedMs < 2) return 'Штиль — идеально для темпа';
  if (speedMs < 4.5) return 'Лёгкий бриз — комфортно';
  if (speedMs < 7.5) return 'Заметный ветер — планируй маршрут';
  if (speedMs < 11) return 'Сильный ветер — держи руль крепче';
  return 'Штормовой ветер — лучше осторожно';
}

export async function searchCities(query: string): Promise<CityLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const url = `${GEOCODING_API_URL}?name=${encodeURIComponent(
    trimmed
  )}&count=6&language=ru&format=json`;
  const res = await resilientFetch(url, { timeoutMs: 10000, retries: 2 });
  if (!res.ok) throw new Error('Не удалось найти город');
  const json = await res.json();
  if (!Array.isArray(json.results)) return [];
  return json.results.map(
    (item: {
      name: string;
      admin1?: string;
      country?: string;
      latitude: number;
      longitude: number;
    }) => ({
      name: item.name,
      region: item.admin1,
      country: item.country,
      latitude: item.latitude,
      longitude: item.longitude,
    })
  );
}

export async function fetchWeather(lat: number, lon: number, forceRefresh = false): Promise<WeatherData> {
  const cacheKey = `weather:${lat.toFixed(2)}:${lon.toFixed(2)}`;
  if (!forceRefresh) {
    const cached = getCached<WeatherData>(cacheKey);
    if (cached) return cached;
  }

  const params = new URLSearchParams({
    latitude: lat.toString(),
    longitude: lon.toString(),
    current:
      'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
    hourly:
      'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
    daily: 'sunrise,sunset',
    wind_speed_unit: 'ms',
    timezone: 'auto',
    forecast_days: '1',
  });

  const url = `${WEATHER_API_URL}?${params.toString()}`;
  let data: {
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      apparent_temperature?: number[];
      precipitation_probability?: number[];
      precipitation?: number[];
      weather_code?: number[];
      wind_speed_10m?: number[];
      wind_direction_10m?: number[];
    };
    current?: {
      time?: string;
      temperature_2m?: number;
      apparent_temperature?: number;
      precipitation?: number;
      weather_code?: number;
      wind_speed_10m?: number;
      wind_direction_10m?: number;
    };
    daily?: {
      sunrise?: string[];
      sunset?: string[];
    };
  };
  try {
    const res = await resilientFetch(url, { timeoutMs: 10000, retries: 2 });
    if (!res.ok) {
      throw new Error('Ошибка загрузки погоды с Open-Meteo');
    }
    data = await res.json();
  } catch (err) {
    // Stale-while-revalidate fallback: return last cached forecast when offline
    const stale = getCached<WeatherData>(cacheKey, true);
    if (stale) return stale;
    throw err;
  }

  const hourlyTimes: string[] = data.hourly?.time ?? [];
  const hourly: HourlyForecast[] = hourlyTimes.map((timeStr, idx) => {
    const hourPart = Number(timeStr.slice(11, 13));
    return {
      time: timeStr,
      hour: Number.isFinite(hourPart) ? hourPart : idx,
      temp: data.hourly?.temperature_2m?.[idx] ?? 0,
      feelsLike: data.hourly?.apparent_temperature?.[idx] ?? 0,
      windSpeed: data.hourly?.wind_speed_10m?.[idx] ?? 0,
      windDirection: data.hourly?.wind_direction_10m?.[idx] ?? 0,
      precipProb: data.hourly?.precipitation_probability?.[idx] ?? 0,
      precip: data.hourly?.precipitation?.[idx] ?? 0,
      weatherCode: data.hourly?.weather_code?.[idx] ?? 0,
    };
  });

  const currentTimeStr: string = data.current?.time ?? '';
  const currentHour = Number(currentTimeStr.slice(11, 13));
  const matchedHour = hourly.find((h) => h.hour === currentHour) ?? hourly[0];

  const result: WeatherData = {
    current: {
      temp: data.current?.temperature_2m ?? matchedHour?.temp ?? 0,
      feelsLike: data.current?.apparent_temperature ?? matchedHour?.feelsLike ?? 0,
      windSpeed: data.current?.wind_speed_10m ?? matchedHour?.windSpeed ?? 0,
      windDirection: data.current?.wind_direction_10m ?? matchedHour?.windDirection ?? 0,
      precip: data.current?.precipitation ?? matchedHour?.precip ?? 0,
      precipProb: matchedHour?.precipProb ?? 0,
      weatherCode: data.current?.weather_code ?? matchedHour?.weatherCode ?? 0,
      time: currentTimeStr || new Date().toISOString(),
    },
    hourly,
    sunrise: data.daily?.sunrise?.[0],
    sunset: data.daily?.sunset?.[0],
    updatedAt: new Date().toISOString(),
  };

  setCached(cacheKey, result, WEATHER_CACHE_TTL_MS);
  return result;
}

export function getMinutesUntilSunset(sunsetIso?: string): number | null {
  if (!sunsetIso) return null;
  const ms = Date.parse(sunsetIso);
  if (!Number.isFinite(ms)) return null;
  return Math.round((ms - Date.now()) / 60000);
}

/**
 * Given meteorological wind FROM direction (deg) and rider heading (deg),
 * classifies headwind / tailwind / crosswind.
 */
export function getWindRelation(windFromDeg: number, headingDeg: number): {
  label: string;
  type: 'head' | 'tail' | 'cross';
} {
  let diff = Math.abs(((windFromDeg - headingDeg) % 360 + 540) % 360 - 180);
  if (diff <= 50) return { label: 'Встречный', type: 'head' };
  if (diff >= 130) return { label: 'Попутный', type: 'tail' };
  return { label: 'Боковой', type: 'cross' };
}

export function findBestRideWindow(hourly: HourlyForecast[]): RideWindow | null {
  if (!hourly.length) return null;

  const nowHour = new Date().getHours();
  // Prefer upcoming hours today; if late evening, evaluate all hours of the day as reference
  const upcoming = hourly.filter((h) => h.hour >= Math.max(0, nowHour));
  const pool = upcoming.length >= 2 ? upcoming : hourly;

  // Prefer daylight/reasonable cycling hours when scoring, but allow any if late
  const windowSize = pool.length >= 3 ? 3 : 2;
  let best: RideWindow | null = null;

  for (let i = 0; i <= pool.length - windowSize; i++) {
    const slice = pool.slice(i, i + windowSize);
    const totalPrecip = slice.reduce((acc, h) => acc + h.precip, 0);
    const maxPrecipProb = Math.max(...slice.map((h) => h.precipProb));
    const avgWind = slice.reduce((acc, h) => acc + h.windSpeed, 0) / slice.length;
    const avgTemp = slice.reduce((acc, h) => acc + h.feelsLike, 0) / slice.length;

    const isDry = totalPrecip < 0.2 && maxPrecipProb < 35;

    // Lower penalty = better score
    let penalty = 0;
    penalty += totalPrecip * 45;
    penalty += maxPrecipProb * 0.8;
    penalty += avgWind * 3.5;

    // Comfort bonus around 15-22°C
    if (avgTemp < 10) penalty += (10 - avgTemp) * 1.4;
    else if (avgTemp > 25) penalty += (avgTemp - 25) * 1.8;

    // Slight preference for non-night hours (07:00 - 21:00)
    const nightHours = slice.filter((h) => h.hour < 7 || h.hour >= 22).length;
    penalty += nightHours * 12;

    const score = Math.max(0, Math.round(100 - penalty));

    if (!best || score > best.score) {
      best = {
        startHour: slice[0].hour,
        endHour: (slice[slice.length - 1].hour + 1) % 24,
        hours: slice,
        avgTemp,
        avgWind,
        maxPrecipProb,
        score,
        isDry,
      };
    }
  }

  return best;
}

export function formatHour(hour: number): string {
  return `${hour.toString().padStart(2, '0')}:00`;
}
