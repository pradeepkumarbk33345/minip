import { Locality } from '../data/localities';
import { calculateDistanceMeters, isValidCoordinate } from './geolocation';

export type RainIntensity =
  | 'none'
  | 'light'
  | 'moderate'
  | 'heavy'
  | 'very_heavy';

export interface LocalityWeather {
  locality: Locality;
  temperature: number | null;
  feelsLike: number | null;
  humidity: number | null;
  windSpeed: number | null;
  weatherCode: number | null;
  isDay: number | null;
  rainPast3hMm: number | null;
  rainNowMm: number | null;
  rainNext3hMm: number | null;
  rainChanceNext3h: number | null;
  observedAt: string | null;
}

export interface RainIntensityStyle {
  intensity: RainIntensity;
  label: string;
  rangeLabel: string;
  strokeColor: string;
  fillColor: string;
}

export const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

export const RAIN_INTENSITY_LEGEND: readonly RainIntensityStyle[] = [
  {
    intensity: 'none',
    label: 'No rain',
    rangeLabel: '0 mm/h',
    strokeColor: '#475569',
    fillColor: '#64748b',
  },
  {
    intensity: 'light',
    label: 'Light',
    rangeLabel: '<2.5 mm/h',
    strokeColor: '#0284c7',
    fillColor: '#38bdf8',
  },
  {
    intensity: 'moderate',
    label: 'Moderate',
    rangeLabel: '2.5–7.6 mm/h',
    strokeColor: '#1d4ed8',
    fillColor: '#2563eb',
  },
  {
    intensity: 'heavy',
    label: 'Heavy',
    rangeLabel: '7.6–35 mm/h',
    strokeColor: '#312e81',
    fillColor: '#4338ca',
  },
  {
    intensity: 'very_heavy',
    label: 'Very heavy',
    rangeLabel: '>35 mm/h',
    strokeColor: '#991b1b',
    fillColor: '#dc2626',
  },
] as const;

export function buildWeatherUrl(localities: readonly Locality[]): string {
  const params = new URLSearchParams({
    latitude: localities.map((l) => l.lat.toString()).join(','),
    longitude: localities.map((l) => l.lng.toString()).join(','),
    current:
      'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    hourly: 'precipitation,precipitation_probability',
    past_days: '1',
    forecast_days: '2',
    timezone: 'Asia/Kolkata',
  });

  return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function truncateToHourKey(isoTime: unknown): string | null {
  if (typeof isoTime !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2})/.exec(isoTime.trim());
  if (!match) return null;
  return `${match[1]}:00`;
}

interface RawOpenMeteoEntry {
  current?: {
    time?: unknown;
    temperature_2m?: unknown;
    apparent_temperature?: unknown;
    relative_humidity_2m?: unknown;
    weather_code?: unknown;
    wind_speed_10m?: unknown;
    is_day?: unknown;
  };
  hourly?: {
    time?: unknown;
    precipitation?: unknown;
    precipitation_probability?: unknown;
  };
}

function parseSingleEntry(
  entry: RawOpenMeteoEntry | null | undefined,
  locality: Locality
): LocalityWeather {
  const current = entry?.current;
  const hourly = entry?.hourly;

  const observedAt =
    typeof current?.time === 'string' && current.time.trim().length > 0
      ? current.time
      : null;

  const hourKey = truncateToHourKey(observedAt);
  const hourlyTimes = Array.isArray(hourly?.time) ? hourly.time : [];
  const hourlyPrecip = Array.isArray(hourly?.precipitation)
    ? hourly.precipitation
    : [];
  const hourlyProb = Array.isArray(hourly?.precipitation_probability)
    ? hourly.precipitation_probability
    : [];

  const currentHourIndex =
    hourKey !== null ? hourlyTimes.findIndex((t) => t === hourKey) : -1;

  let rainPast3hMm: number | null = null;
  let rainNowMm: number | null = null;
  let rainNext3hMm: number | null = null;
  let rainChanceNext3h: number | null = null;

  if (currentHourIndex !== -1) {
    rainNowMm = toFiniteNumber(hourlyPrecip[currentHourIndex]);

    let past3Sum = 0;
    let hasPast3Value = false;
    for (let offset = 1; offset <= 3; offset++) {
      const idx = currentHourIndex - offset;
      if (idx < 0) continue;
      const val = toFiniteNumber(hourlyPrecip[idx]);
      if (val !== null) {
        past3Sum += val;
        hasPast3Value = true;
      }
    }
    rainPast3hMm = hasPast3Value ? Math.round(past3Sum * 100) / 100 : null;

    let next3Sum = 0;
    let hasNext3Value = false;
    for (let offset = 1; offset <= 3; offset++) {
      const val = toFiniteNumber(hourlyPrecip[currentHourIndex + offset]);
      if (val !== null) {
        next3Sum += val;
        hasNext3Value = true;
      }
    }
    rainNext3hMm = hasNext3Value ? Math.round(next3Sum * 100) / 100 : null;

    let maxProb: number | null = null;
    for (let offset = 0; offset <= 3; offset++) {
      const prob = toFiniteNumber(hourlyProb[currentHourIndex + offset]);
      if (prob !== null) {
        maxProb = maxProb === null ? prob : Math.max(maxProb, prob);
      }
    }
    rainChanceNext3h = maxProb;
  }

  return {
    locality,
    temperature: toFiniteNumber(current?.temperature_2m),
    feelsLike: toFiniteNumber(current?.apparent_temperature),
    humidity: toFiniteNumber(current?.relative_humidity_2m),
    windSpeed: toFiniteNumber(current?.wind_speed_10m),
    weatherCode: toFiniteNumber(current?.weather_code),
    isDay: toFiniteNumber(current?.is_day),
    rainPast3hMm,
    rainNowMm,
    rainNext3hMm,
    rainChanceNext3h,
    observedAt,
  };
}

export function parseWeatherResponse(
  json: unknown,
  localities: readonly Locality[]
): LocalityWeather[] {
  if (!localities.length) return [];

  let entries: RawOpenMeteoEntry[];
  if (Array.isArray(json)) {
    entries = json as RawOpenMeteoEntry[];
  } else if (typeof json === 'object' && json !== null) {
    entries = [json as RawOpenMeteoEntry];
  } else {
    entries = [];
  }

  return localities.map((locality, index) =>
    parseSingleEntry(entries[index], locality)
  );
}

export function classifyRainIntensity(
  mmPerHour: number | null | undefined
): RainIntensity {
  if (typeof mmPerHour !== 'number' || !Number.isFinite(mmPerHour) || mmPerHour <= 0) {
    return 'none';
  }
  if (mmPerHour < 2.5) {
    return 'light';
  }
  if (mmPerHour <= 7.6) {
    return 'moderate';
  }
  if (mmPerHour <= 35) {
    return 'heavy';
  }
  return 'very_heavy';
}

export function getRainIntensityStyle(
  intensity: RainIntensity
): RainIntensityStyle {
  return (
    RAIN_INTENSITY_LEGEND.find((item) => item.intensity === intensity) ??
    RAIN_INTENSITY_LEGEND[0]
  );
}

export function describeWeatherCode(code: number | null | undefined): string {
  if (typeof code !== 'number' || !Number.isFinite(code)) {
    return '—';
  }
  switch (Math.round(code)) {
    case 0:
      return 'Clear';
    case 1:
      return 'Mainly clear';
    case 2:
      return 'Partly cloudy';
    case 3:
      return 'Overcast';
    case 45:
    case 48:
      return 'Fog';
    case 51:
    case 53:
    case 55:
      return 'Drizzle';
    case 56:
    case 57:
      return 'Freezing drizzle';
    case 61:
      return 'Light rain';
    case 63:
      return 'Moderate rain';
    case 65:
      return 'Heavy rain';
    case 66:
    case 67:
      return 'Freezing rain';
    case 71:
    case 73:
    case 75:
    case 77:
      return 'Snow';
    case 80:
      return 'Light showers';
    case 81:
      return 'Rain showers';
    case 82:
      return 'Heavy showers';
    case 85:
    case 86:
      return 'Snow showers';
    case 95:
      return 'Thunderstorm';
    case 96:
    case 99:
      return 'Severe thunderstorm';
    default:
      return 'Unknown';
  }
}

export function findNearestLocality<T extends { lat: number; lng: number }>(
  point: { lat: number; lng: number } | null | undefined,
  localities: readonly T[]
): T | null {
  if (
    !point ||
    !isValidCoordinate(point.lat, point.lng) ||
    localities.length === 0
  ) {
    return null;
  }

  let nearest: T | null = null;
  let minDistance = Number.POSITIVE_INFINITY;

  for (const locality of localities) {
    if (!isValidCoordinate(locality.lat, locality.lng)) continue;
    const distance = calculateDistanceMeters(point, locality);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = locality;
    }
  }

  return nearest;
}

export function formatMetric(
  value: number | null | undefined,
  unit: string = '',
  decimals: number = 0
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  const formatted =
    decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();
  return unit ? `${formatted}${unit}` : formatted;
}

export function formatTimeHHMM(input: Date | string | null | undefined): string {
  if (!input) return '—';
  if (typeof input === 'string') {
    const match = /T(\d{2}:\d{2})/.exec(input);
    if (match) return match[1];
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) return '—';
    return parsed.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (Number.isNaN(input.getTime())) return '—';
  return input.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
