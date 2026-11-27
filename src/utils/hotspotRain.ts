import { FLOOD_RISK_CONFIG } from '../config/floodRiskConfig';
import { isValidCoordinate } from './geolocation';
import { Hotspot } from './hotspots';

export interface RainGridCell {
  cellKey: string;
  lat: number;
  lng: number;
}

export interface HotspotRainMetrics {
  cellKey: string;
  rainLast1h: number;
  rainLast3h: number;
  rainNext2h: number;
  rainChanceNext2h: number;
}

interface RawOpenMeteoHourlyEntry {
  current?: { time?: unknown };
  hourly?: {
    time?: unknown;
    precipitation?: unknown;
    precipitation_probability?: unknown;
  };
}

export function snapCoordToGrid(
  value: number,
  stepDeg: number = FLOOD_RISK_CONFIG.weather.gridStepDeg
): number {
  const snapped = Math.round(value / stepDeg) * stepDeg;
  // Avoid floating point noise like 12.950000000000001 or -0
  const fixed = Number(snapped.toFixed(4));
  return fixed === 0 ? 0 : fixed;
}

export function getRainCellForPoint(
  lat: number,
  lng: number,
  stepDeg: number = FLOOD_RISK_CONFIG.weather.gridStepDeg
): RainGridCell {
  const cellLat = snapCoordToGrid(lat, stepDeg);
  const cellLng = snapCoordToGrid(lng, stepDeg);
  return {
    cellKey: `${cellLat.toFixed(2)},${cellLng.toFixed(2)}`,
    lat: cellLat,
    lng: cellLng,
  };
}

export function buildHotspotRainGrid(hotspots: readonly Pick<Hotspot, 'id' | 'lat' | 'lng'>[]): {
  cells: RainGridCell[];
  hotspotToCellKey: Record<string, string>;
} {
  const cellMap = new Map<string, RainGridCell>();
  const hotspotToCellKey: Record<string, string> = {};

  for (const spot of hotspots) {
    if (!isValidCoordinate(spot.lat, spot.lng)) continue;
    const cell = getRainCellForPoint(spot.lat, spot.lng);
    if (!cellMap.has(cell.cellKey)) {
      cellMap.set(cell.cellKey, cell);
    }
    hotspotToCellKey[spot.id] = cell.cellKey;
  }

  return {
    cells: Array.from(cellMap.values()),
    hotspotToCellKey,
  };
}

export function buildHotspotRainUrl(cells: readonly RainGridCell[]): string {
  const latitudes = cells.map((c) => c.lat.toFixed(2)).join(',');
  const longitudes = cells.map((c) => c.lng.toFixed(2)).join(',');
  const params = new URLSearchParams({
    latitude: latitudes,
    longitude: longitudes,
    hourly: 'precipitation,precipitation_probability',
    past_days: String(FLOOD_RISK_CONFIG.weather.pastDays),
    forecast_days: String(FLOOD_RISK_CONFIG.weather.forecastDays),
    timezone: 'Asia/Kolkata',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

export function formatKolkataHourKey(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nowMs));

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:00`;
}

function toFiniteNonNegative(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, value);
}

function parseCellEntry(
  entry: RawOpenMeteoHourlyEntry | undefined,
  cellKey: string,
  targetHourKey: string
): HotspotRainMetrics {
  const hourly = entry?.hourly;
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const precip = Array.isArray(hourly?.precipitation) ? hourly.precipitation : [];
  const probs = Array.isArray(hourly?.precipitation_probability)
    ? hourly.precipitation_probability
    : [];

  const explicitHourKey =
    typeof entry?.current?.time === 'string' && entry.current.time.length >= 13
      ? `${entry.current.time.slice(0, 13)}:00`
      : targetHourKey;

  let currentIdx = times.findIndex((t) => t === explicitHourKey);
  if (currentIdx === -1 && explicitHourKey !== targetHourKey) {
    currentIdx = times.findIndex((t) => t === targetHourKey);
  }

  if (currentIdx === -1) {
    return {
      cellKey,
      rainLast1h: 0,
      rainLast3h: 0,
      rainNext2h: 0,
      rainChanceNext2h: 0,
    };
  }

  const rainLast1h = toFiniteNonNegative(precip[currentIdx]) ?? 0;

  let last3Sum = 0;
  for (let offset = 0; offset <= 2; offset++) {
    const idx = currentIdx - offset;
    if (idx < 0) continue;
    last3Sum += toFiniteNonNegative(precip[idx]) ?? 0;
  }

  let next2Sum = 0;
  let maxChance = 0;
  for (let offset = 1; offset <= 2; offset++) {
    const idx = currentIdx + offset;
    if (idx >= times.length) continue;
    next2Sum += toFiniteNonNegative(precip[idx]) ?? 0;
    const p = toFiniteNonNegative(probs[idx]);
    if (p !== null && p > maxChance) {
      maxChance = p;
    }
  }

  return {
    cellKey,
    rainLast1h: Math.round(rainLast1h * 100) / 100,
    rainLast3h: Math.round(last3Sum * 100) / 100,
    rainNext2h: Math.round(next2Sum * 100) / 100,
    rainChanceNext2h: Math.round(maxChance),
  };
}

export function parseHotspotRainResponse(
  json: unknown,
  cells: readonly RainGridCell[],
  nowMs: number = Date.now()
): Record<string, HotspotRainMetrics> {
  if (cells.length === 0) return {};

  const entries: RawOpenMeteoHourlyEntry[] = Array.isArray(json)
    ? (json as RawOpenMeteoHourlyEntry[])
    : json && typeof json === 'object'
      ? [json as RawOpenMeteoHourlyEntry]
      : [];

  const targetHourKey = formatKolkataHourKey(nowMs);
  const result: Record<string, HotspotRainMetrics> = {};

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    result[cell.cellKey] = parseCellEntry(entries[i], cell.cellKey, targetHourKey);
  }

  return result;
}
