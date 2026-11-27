import { isValidCoordinate } from './geolocation';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface DestinationPlace {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lng: number;
}

export interface RouteOption {
  id: string;
  distanceMeters: number;
  durationSeconds: number;
  coordinates: [number, number][];
}

export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const OSRM_DRIVING_ROUTE_URL =
  'https://router.project-osrm.org/route/v1/driving';

export function buildNominatimUrl(query: string): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query.trim(),
    countrycodes: 'in',
    viewbox: '77.35,13.25,77.85,12.75',
    bounded: '1',
    limit: '5',
    addressdetails: '0',
  });
  return `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
}

export function parseNominatimResults(json: unknown): DestinationPlace[] {
  if (!Array.isArray(json)) return [];

  const places: DestinationPlace[] = [];

  for (let i = 0; i < json.length; i++) {
    const raw = json[i] as Record<string, unknown> | null | undefined;
    if (!raw || typeof raw !== 'object') continue;

    const lat =
      typeof raw.lat === 'number'
        ? raw.lat
        : typeof raw.lat === 'string' && raw.lat.trim() !== ''
          ? Number(raw.lat)
          : Number.NaN;
    const lng =
      typeof raw.lon === 'number'
        ? raw.lon
        : typeof raw.lon === 'string' && raw.lon.trim() !== ''
          ? Number(raw.lon)
          : Number.NaN;

    if (!isValidCoordinate(lat, lng)) continue;

    const displayName =
      typeof raw.display_name === 'string' && raw.display_name.trim().length > 0
        ? raw.display_name.trim()
        : `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    const rawName =
      typeof raw.name === 'string' && raw.name.trim().length > 0
        ? raw.name.trim()
        : '';
    const fallbackName = displayName.split(',')[0]?.trim() || 'Destination';
    const name = rawName || fallbackName;

    const id =
      raw.place_id !== undefined && raw.place_id !== null
        ? String(raw.place_id)
        : raw.osm_id !== undefined && raw.osm_id !== null
          ? String(raw.osm_id)
          : `place-${i}`;

    places.push({
      id,
      name,
      displayName,
      lat,
      lng,
    });
  }

  return places;
}

export function buildOsrmRouteUrl(
  start: LatLngPoint,
  end: LatLngPoint
): string {
  const coords = `${start.lng},${start.lat};${end.lng},${end.lat}`;
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    alternatives: '3',
    steps: 'false',
  });
  return `${OSRM_DRIVING_ROUTE_URL}/${coords}?${params.toString()}`;
}

export function parseOsrmResponse(json: unknown): RouteOption[] {
  if (!json || typeof json !== 'object') return [];
  const data = json as { code?: unknown; routes?: unknown };

  if (data.code !== 'Ok' || !Array.isArray(data.routes)) {
    return [];
  }

  const parsed: RouteOption[] = [];

  for (let i = 0; i < data.routes.length; i++) {
    const rawRoute = data.routes[i] as {
      distance?: unknown;
      duration?: unknown;
      geometry?: { coordinates?: unknown } | null;
    } | null;

    if (!rawRoute || typeof rawRoute !== 'object') continue;

    const distance = rawRoute.distance;
    const duration = rawRoute.duration;

    if (
      typeof distance !== 'number' ||
      !Number.isFinite(distance) ||
      distance < 0 ||
      typeof duration !== 'number' ||
      !Number.isFinite(duration) ||
      duration < 0
    ) {
      continue;
    }

    const rawCoords = rawRoute.geometry?.coordinates;
    if (!Array.isArray(rawCoords)) continue;

    const coordinates: [number, number][] = [];
    for (const coord of rawCoords) {
      if (!Array.isArray(coord) || coord.length < 2) continue;
      const lng = coord[0];
      const lat = coord[1];
      if (isValidCoordinate(lat, lng)) {
        coordinates.push([lat as number, lng as number]);
      }
    }

    if (coordinates.length < 2) continue;

    parsed.push({
      id: `route-${i}`,
      distanceMeters: distance,
      durationSeconds: duration,
      coordinates,
    });
  }

  return parsed;
}

export function pickShortestRouteId(
  routes: readonly RouteOption[]
): string | null {
  if (routes.length === 0) return null;
  let best = routes[0];
  for (let i = 1; i < routes.length; i++) {
    if (routes[i].distanceMeters < best.distanceMeters) {
      best = routes[i];
    }
  }
  return best.id;
}

export function pickFastestRouteId(
  routes: readonly RouteOption[]
): string | null {
  if (routes.length === 0) return null;
  let best = routes[0];
  for (let i = 1; i < routes.length; i++) {
    if (routes[i].durationSeconds < best.durationSeconds) {
      best = routes[i];
    }
  }
  return best.id;
}

export function formatDistance(meters: number): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) {
    return '—';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  if (seconds === 0) {
    return '0 min';
  }
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}
