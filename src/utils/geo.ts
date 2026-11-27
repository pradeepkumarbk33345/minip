import { calculateDistanceMeters, isValidCoordinate } from './geolocation';

export interface LatLngBoundsBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function isWithinBoundsBox(
  lat: number,
  lng: number,
  box: LatLngBoundsBox
): boolean {
  if (!isValidCoordinate(lat, lng)) return false;
  return (
    lat >= box.minLat &&
    lat <= box.maxLat &&
    lng >= box.minLng &&
    lng <= box.maxLng
  );
}

/**
 * Shortest distance in meters from a point to a single segment [a, b] ([lat, lng])
 * using an equirectangular local projection (accurate at city scale).
 */
export function distanceToSegmentMeters(
  point: { lat: number; lng: number },
  a: readonly [number, number],
  b: readonly [number, number]
): number {
  const latRad = (point.lat * Math.PI) / 180;
  const metersPerDegLat = 111_132.92;
  const metersPerDegLng = 111_412.84 * Math.cos(latRad);

  const ax = (a[1] - point.lng) * metersPerDegLng;
  const ay = (a[0] - point.lat) * metersPerDegLat;
  const bx = (b[1] - point.lng) * metersPerDegLng;
  const by = (b[0] - point.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq <= 0) {
    return Math.hypot(ax, ay);
  }

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const closestX = ax + t * dx;
  const closestY = ay + t * dy;

  return Math.hypot(closestX, closestY);
}

export function distanceToPolylineMeters(
  point: { lat: number; lng: number },
  coordinates: readonly [number, number][]
): number {
  if (!isValidCoordinate(point.lat, point.lng) || coordinates.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  if (coordinates.length === 1) {
    return calculateDistanceMeters(point, {
      lat: coordinates[0][0],
      lng: coordinates[0][1],
    });
  }

  let minDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < coordinates.length - 1; i++) {
    const d = distanceToSegmentMeters(point, coordinates[i], coordinates[i + 1]);
    if (d < minDistance) {
      minDistance = d;
    }
  }
  return minDistance;
}

/**
 * Finds the nearest vertex index on `coordinates` to `point`, alongside
 * the shortest distance from `point` to the polyline.
 */
export function nearestPolylinePointInfo(
  point: { lat: number; lng: number },
  coordinates: readonly [number, number][]
): { distanceMeters: number; nearestIndex: number } {
  if (!isValidCoordinate(point.lat, point.lng) || coordinates.length === 0) {
    return { distanceMeters: Number.POSITIVE_INFINITY, nearestIndex: -1 };
  }

  let nearestIndex = 0;
  let bestVertexDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < coordinates.length; i++) {
    const d = calculateDistanceMeters(point, {
      lat: coordinates[i][0],
      lng: coordinates[i][1],
    });
    if (d < bestVertexDist) {
      bestVertexDist = d;
      nearestIndex = i;
    }
  }

  return {
    distanceMeters: distanceToPolylineMeters(point, coordinates),
    nearestIndex,
  };
}

export function segmentMidpoint(
  a: readonly [number, number],
  b: readonly [number, number]
): { lat: number; lng: number } {
  return {
    lat: (a[0] + b[0]) / 2,
    lng: (a[1] + b[1]) / 2,
  };
}

export function segmentLengthMeters(
  a: readonly [number, number],
  b: readonly [number, number]
): number {
  return calculateDistanceMeters(
    { lat: a[0], lng: a[1] },
    { lat: b[0], lng: b[1] }
  );
}
