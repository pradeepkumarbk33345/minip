import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BENGALURU_DEFAULT_CENTER,
  BENGALURU_DEFAULT_ZOOM,
  GEOLOCATION_WATCH_OPTIONS,
  calculateDistanceMeters,
  extractGeoPoint,
  formatAccuracyLabel,
  getTargetFollowZoom,
  interpolateGeoPoint,
  isValidCoordinate,
  mapGeolocationError,
  sanitizeAccuracy,
} from './geolocation';

test('Bengaluru default coordinates and zoom match specification', () => {
  assert.deepEqual(BENGALURU_DEFAULT_CENTER, { lat: 12.9716, lng: 77.5946 });
  assert.equal(BENGALURU_DEFAULT_ZOOM, 12);
  assert.equal(GEOLOCATION_WATCH_OPTIONS.enableHighAccuracy, true);
});

test('isValidCoordinate accepts valid coordinates and rejects invalid or missing values', () => {
  assert.equal(isValidCoordinate(12.9716, 77.5946), true);
  assert.equal(isValidCoordinate(-90, 180), true);
  assert.equal(isValidCoordinate(91, 77.5946), false);
  assert.equal(isValidCoordinate(12.9716, 181), false);
  assert.equal(isValidCoordinate(NaN, 77.5946), false);
  assert.equal(isValidCoordinate(undefined, 77.5946), false);
  assert.equal(isValidCoordinate(null, null), false);
});

test('extractGeoPoint handles missing or malformed coordinates safely', () => {
  assert.equal(extractGeoPoint(null), null);
  assert.equal(extractGeoPoint(undefined), null);
  assert.equal(extractGeoPoint({ latitude: NaN, longitude: 77.5 }), null);

  const valid = extractGeoPoint({
    latitude: 12.9756,
    longitude: 77.6066,
    accuracy: 18.4,
  });
  assert.deepEqual(valid, { lat: 12.9756, lng: 77.6066, accuracy: 18.4 });

  const missingAccuracy = extractGeoPoint({
    latitude: 12.9756,
    longitude: 77.6066,
    accuracy: -5,
  });
  assert.deepEqual(missingAccuracy, { lat: 12.9756, lng: 77.6066, accuracy: 0 });
});

test('sanitizeAccuracy clamps negative, non-finite, and extreme values', () => {
  assert.equal(sanitizeAccuracy(-10), 0);
  assert.equal(sanitizeAccuracy(Number.POSITIVE_INFINITY), 0);
  assert.equal(sanitizeAccuracy(24), 24);
  assert.equal(sanitizeAccuracy(999999), 50000);
});

test('mapGeolocationError maps browser error codes to distinct user-facing states', () => {
  assert.equal(mapGeolocationError({ code: 1 }).status, 'denied');
  assert.equal(mapGeolocationError({ code: 2 }).status, 'unavailable');
  assert.equal(mapGeolocationError({ code: 3 }).status, 'timeout');
  assert.equal(mapGeolocationError({ code: 99, message: 'Custom failure' }).status, 'error');
  assert.equal(
    mapGeolocationError({ code: 99, message: 'Custom failure' }).message,
    'Custom failure'
  );
});

test('interpolateGeoPoint smoothly moves between points and clamps progress', () => {
  const start = { lat: 12.97, lng: 77.59, accuracy: 20 };
  const end = { lat: 12.98, lng: 77.61, accuracy: 10 };

  assert.deepEqual(interpolateGeoPoint(start, end, 0), start);
  assert.deepEqual(interpolateGeoPoint(start, end, 1), end);
  assert.deepEqual(interpolateGeoPoint(start, end, 2), end);

  const mid = interpolateGeoPoint(start, end, 0.5);
  assert.ok(mid.lat > start.lat && mid.lat < end.lat);
  assert.ok(mid.lng > start.lng && mid.lng < end.lng);
  assert.ok(mid.accuracy < start.accuracy && mid.accuracy > end.accuracy);
});

test('getTargetFollowZoom preserves deeper user zoom and elevates wide city zoom', () => {
  assert.equal(getTargetFollowZoom(12), 15);
  assert.equal(getTargetFollowZoom(17), 17);
  assert.equal(getTargetFollowZoom(Number.NaN), 15);
});

test('formatAccuracyLabel formats meters and kilometers cleanly', () => {
  assert.equal(formatAccuracyLabel(0), '');
  assert.equal(formatAccuracyLabel(14.7), '±15 m');
  assert.equal(formatAccuracyLabel(1500), '±1.5 km');
});

test('calculateDistanceMeters computes accurate geodesic distance', () => {
  // MG Road to Indiranagar in Bengaluru (~3.7 km)
  const dist = calculateDistanceMeters(
    { lat: 12.9756, lng: 77.6066 },
    { lat: 12.9784, lng: 77.6408 }
  );
  assert.ok(dist > 3500 && dist < 4000);
});
