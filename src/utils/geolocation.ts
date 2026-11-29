export interface GeoPoint {
  lat: number;
  lng: number;
  accuracy: number;
}

export type TrackingStatus =
  | 'requesting'
  | 'tracking'
  | 'paused'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported'
  | 'error';

export const BENGALURU_DEFAULT_CENTER = {
  lat: 12.9716,
  lng: 77.5946,
} as const;

export const BENGALURU_DEFAULT_ZOOM = 12;
export const USER_FOLLOW_MIN_ZOOM = 15;

export const GEOLOCATION_WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 5000,
  timeout: 15000,
};

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function sanitizeAccuracy(accuracy: unknown): number {
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0) {
    return 0;
  }
  return Math.min(accuracy, 50000);
}

export function extractGeoPoint(coords: {
  latitude?: unknown;
  longitude?: unknown;
  accuracy?: unknown;
} | null | undefined): GeoPoint | null {
  if (!coords) return null;
  if (
    typeof coords.latitude !== 'number' ||
    typeof coords.longitude !== 'number' ||
    !isValidCoordinate(coords.latitude, coords.longitude)
  ) {
    return null;
  }
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    accuracy: sanitizeAccuracy(coords.accuracy),
  };
}

export function mapGeolocationError(error: {
  code?: number;
  message?: string;
} | null | undefined): {
  status: Extract<TrackingStatus, 'denied' | 'unavailable' | 'timeout' | 'error'>;
  message: string;
} {
  switch (error?.code) {
    case 1:
      return {
        status: 'denied',
        message: 'Location permission denied. Enable access in browser settings.',
      };
    case 2:
      return {
        status: 'unavailable',
        message: 'GPS signal unavailable. Check device location services.',
      };
    case 3:
      return {
        status: 'timeout',
        message: 'Location request timed out. Tap locate to retry.',
      };
    default:
      return {
        status: 'error',
        message: error?.message?.trim() || 'Unable to determine your current location.',
      };
  }
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

export function interpolateGeoPoint(
  from: GeoPoint,
  to: GeoPoint,
  progress: number
): GeoPoint {
  const t = easeOutCubic(progress);
  return {
    lat: from.lat + (to.lat - from.lat) * t,
    lng: from.lng + (to.lng - from.lng) * t,
    accuracy: from.accuracy + (to.accuracy - from.accuracy) * t,
  };
}

export function getTargetFollowZoom(
  currentZoom: number,
  minFollowZoom: number = USER_FOLLOW_MIN_ZOOM
): number {
  if (!Number.isFinite(currentZoom)) return minFollowZoom;
  return Math.max(currentZoom, minFollowZoom);
}

export function formatAccuracyLabel(accuracyMeters: number): string {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
    return '';
  }
  if (accuracyMeters >= 1000) {
    return `±${(accuracyMeters / 1000).toFixed(1)} km`;
  }
  return `±${Math.round(accuracyMeters)} m`;
}

export function calculateDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number;
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number;
export function calculateDistanceMeters(
  a: { lat: number; lng: number } | number,
  b: { lat: number; lng: number } | number,
  c?: number,
  d?: number
): number {
  let lat1: number, lng1: number, lat2: number, lng2: number;
  if (typeof a === 'number') {
    lat1 = a;
    lng1 = b as number;
    lat2 = c as number;
    lng2 = d as number;
  } else {
    lat1 = a.lat;
    lng1 = a.lng;
    const p2 = b as { lat: number; lng: number };
    lat2 = p2.lat;
    lng2 = p2.lng;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(rLat1) * Math.cos(rLat2) * sinDLng * sinDLng;

  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
