import { calculateDistanceMeters, isValidCoordinate } from './geolocation';

export const STOP_RADIUS_METERS = 30;
export const STOP_MAX_RADIUS_METERS = 80;
export const STOP_DURATION_MS = 120_000;
export const MAX_ACCEPTABLE_ACCURACY_METERS = 100;
export const MIN_TRAVEL_BEFORE_FIRST_PROMPT_METERS = 150;
export const MAX_DISTANCE_FROM_ROUTE_METERS = 75;
export const NO_PROMPT_NEAR_DESTINATION_METERS = 150;
export const RE_PROMPT_MIN_MOVE_METERS = 150;
export const ARRIVAL_RADIUS_METERS = 100;

export interface StopFix {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface StopDetectionState {
  anchor: StopFix | null;
  anchorSince: number | null;
  totalTravelMeters: number;
  lastFix: { lat: number; lng: number } | null;
  lastPromptedPoint: { lat: number; lng: number } | null;
}

export interface StopPromptContext {
  routeCoordinates: readonly [number, number][];
  destination: { lat: number; lng: number } | null;
  popupOpen: boolean;
}

export function createInitialStopDetectionState(): StopDetectionState {
  return {
    anchor: null,
    anchorSince: null,
    totalTravelMeters: 0,
    lastFix: null,
    lastPromptedPoint: null,
  };
}

export function getEffectiveStopRadius(accuracy: number): number {
  const safeAccuracy =
    typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy > 0
      ? accuracy
      : 0;
  return Math.min(
    STOP_MAX_RADIUS_METERS,
    Math.max(STOP_RADIUS_METERS, safeAccuracy)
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

export function updateStopDetectionWithFix(
  state: StopDetectionState,
  fix: StopFix,
  now: number
): StopDetectionState {
  if (
    !isValidCoordinate(fix.lat, fix.lng) ||
    typeof fix.accuracy !== 'number' ||
    !Number.isFinite(fix.accuracy) ||
    fix.accuracy < 0 ||
    fix.accuracy > MAX_ACCEPTABLE_ACCURACY_METERS
  ) {
    return state;
  }

  if (!Number.isFinite(now)) {
    return state;
  }

  const normalizedFix: StopFix = {
    lat: fix.lat,
    lng: fix.lng,
    accuracy: fix.accuracy,
  };

  if (state.anchor === null || state.lastFix === null) {
    return {
      anchor: normalizedFix,
      anchorSince: now,
      totalTravelMeters: state.totalTravelMeters,
      lastFix: { lat: normalizedFix.lat, lng: normalizedFix.lng },
      lastPromptedPoint: state.lastPromptedPoint,
    };
  }

  const effectiveRadius = getEffectiveStopRadius(normalizedFix.accuracy);
  const distFromAnchor = calculateDistanceMeters(state.anchor, normalizedFix);

  if (distFromAnchor > effectiveRadius) {
    return {
      anchor: normalizedFix,
      anchorSince: now,
      totalTravelMeters: state.totalTravelMeters + distFromAnchor,
      lastFix: { lat: normalizedFix.lat, lng: normalizedFix.lng },
      lastPromptedPoint: state.lastPromptedPoint,
    };
  }

  return {
    ...state,
    lastFix: { lat: normalizedFix.lat, lng: normalizedFix.lng },
  };
}

export function markStopPrompted(
  state: StopDetectionState,
  point: { lat: number; lng: number }
): StopDetectionState {
  if (!isValidCoordinate(point.lat, point.lng)) {
    return state;
  }
  return {
    ...state,
    lastPromptedPoint: { lat: point.lat, lng: point.lng },
  };
}

export function hasArrivedAtDestination(
  point: { lat: number; lng: number } | null | undefined,
  destination: { lat: number; lng: number } | null | undefined
): boolean {
  if (
    !point ||
    !destination ||
    !isValidCoordinate(point.lat, point.lng) ||
    !isValidCoordinate(destination.lat, destination.lng)
  ) {
    return false;
  }
  return calculateDistanceMeters(point, destination) <= ARRIVAL_RADIUS_METERS;
}

export function shouldPromptStop(
  state: StopDetectionState,
  now: number,
  context: StopPromptContext
): boolean {
  if (context.popupOpen) return false;
  if (!state.anchor || state.anchorSince === null) return false;
  if (!Number.isFinite(now)) return false;

  // 1. Stationary for at least STOP_DURATION_MS
  if (now - state.anchorSince < STOP_DURATION_MS) {
    return false;
  }

  // 2. Travelled minimum distance since trip began
  if (state.totalTravelMeters < MIN_TRAVEL_BEFORE_FIRST_PROMPT_METERS) {
    return false;
  }

  // 3. Anchor is on or near selected route polyline
  if (
    context.routeCoordinates.length < 2 ||
    distanceToPolylineMeters(state.anchor, context.routeCoordinates) >
      MAX_DISTANCE_FROM_ROUTE_METERS
  ) {
    return false;
  }

  // 4. Not near destination
  if (
    !context.destination ||
    calculateDistanceMeters(state.anchor, context.destination) <=
      NO_PROMPT_NEAR_DESTINATION_METERS
  ) {
    return false;
  }

  // 5. Not repeating at the same place
  if (
    state.lastPromptedPoint !== null &&
    calculateDistanceMeters(state.anchor, state.lastPromptedPoint) <
      RE_PROMPT_MIN_MOVE_METERS
  ) {
    return false;
  }

  return true;
}
