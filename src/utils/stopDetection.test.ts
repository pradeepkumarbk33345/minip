import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STOP_DURATION_MS,
  createInitialStopDetectionState,
  distanceToPolylineMeters,
  getEffectiveStopRadius,
  hasArrivedAtDestination,
  markStopPrompted,
  shouldPromptStop,
  updateStopDetectionWithFix,
} from './stopDetection';

// Straight route east-west along MG Road (~1 km)
const ROUTE_COORDS: [number, number][] = [
  [12.9756, 77.6000],
  [12.9756, 77.6100],
  [12.9756, 77.6200],
];

const DESTINATION = { lat: 12.9756, lng: 77.6200 };

test('getEffectiveStopRadius respects 30m minimum and 80m cap', () => {
  assert.equal(getEffectiveStopRadius(10), 30);
  assert.equal(getEffectiveStopRadius(45), 45);
  assert.equal(getEffectiveStopRadius(150), 80);
});

test('GPS jitter inside effective radius does not reset anchor or anchorSince', () => {
  let state = createInitialStopDetectionState();
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6050, accuracy: 20 },
    1000
  );
  const initialAnchor = state.anchor;
  const initialSince = state.anchorSince;

  // ~10m east (0.00009 deg lng ~ 9.7m at 13N), well inside 30m radius
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.60509, accuracy: 20 },
    30_000
  );

  assert.deepEqual(state.anchor, initialAnchor);
  assert.equal(state.anchorSince, initialSince);
  assert.equal(state.totalTravelMeters, 0);
});

test('real movement beyond effective radius resets anchor and accumulates travel', () => {
  let state = createInitialStopDetectionState();
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6000, accuracy: 15 },
    1000
  );

  // Move ~216m east (0.002 deg lng)
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6020, accuracy: 15 },
    15_000
  );

  assert.equal(state.anchor?.lng, 77.6020);
  assert.equal(state.anchorSince, 15_000);
  assert.ok(state.totalTravelMeters > 150);
});

test('inaccurate fixes (> 100m) are ignored completely', () => {
  let state = createInitialStopDetectionState();
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6000, accuracy: 15 },
    1000
  );

  const afterBadFix = updateStopDetectionWithFix(
    state,
    { lat: 12.9900, lng: 77.6500, accuracy: 120 },
    5000
  );

  assert.deepEqual(afterBadFix, state);
});

test('shouldPromptStop enforces duration, min travel, route proximity, destination buffer, popup state, and re-prompt move', () => {
  const ctx = {
    routeCoordinates: ROUTE_COORDS,
    destination: DESTINATION,
    popupOpen: false,
  };

  let state = createInitialStopDetectionState();
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6000, accuracy: 15 },
    0
  );

  // Too little travel (< 150m), even after 2 minutes
  assert.equal(shouldPromptStop(state, STOP_DURATION_MS + 1000, ctx), false);

  // Travel ~216m east along route (to 77.6020)
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6020, accuracy: 15 },
    10_000
  );

  // Before 2 minutes pass at stop anchor -> false (red light)
  assert.equal(shouldPromptStop(state, 10_000 + STOP_DURATION_MS - 1, ctx), false);

  // Popup already open -> false
  assert.equal(
    shouldPromptStop(state, 10_000 + STOP_DURATION_MS, { ...ctx, popupOpen: true }),
    false
  );

  // At 2 minutes on route after >=150m travel -> true
  assert.equal(shouldPromptStop(state, 10_000 + STOP_DURATION_MS, ctx), true);

  // Off-route (> 75m north) -> false
  let offRouteState = updateStopDetectionWithFix(
    state,
    { lat: 12.9770, lng: 77.6020, accuracy: 15 }, // ~155m north
    200_000
  );
  assert.equal(
    shouldPromptStop(offRouteState, 200_000 + STOP_DURATION_MS, ctx),
    false
  );

  // Near destination (<= 150m from 77.6200) -> false
  let nearDestState = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6195, accuracy: 15 }, // ~54m from destination
    200_000
  );
  assert.equal(
    shouldPromptStop(nearDestState, 200_000 + STOP_DURATION_MS, ctx),
    false
  );

  // After answering/dismissing at 77.6020, no repeat prompt at same place
  state = markStopPrompted(state, state.anchor!);
  assert.equal(shouldPromptStop(state, 10_000 + STOP_DURATION_MS + 60_000, ctx), false);

  // Moving >= 150m further along route (to 77.6050 ~ 325m east) and stopping 2 min -> prompts again
  state = updateStopDetectionWithFix(
    state,
    { lat: 12.9756, lng: 77.6050, accuracy: 15 },
    300_000
  );
  assert.equal(shouldPromptStop(state, 300_000 + STOP_DURATION_MS, ctx), true);
});

test('distanceToPolylineMeters and hasArrivedAtDestination compute accurate city-scale distances', () => {
  const onRoute = distanceToPolylineMeters(
    { lat: 12.9756, lng: 77.6050 },
    ROUTE_COORDS
  );
  assert.ok(onRoute < 1);

  const northOfRoute = distanceToPolylineMeters(
    { lat: 12.9766, lng: 77.6050 },
    ROUTE_COORDS
  );
  assert.ok(northOfRoute > 100 && northOfRoute < 120);

  assert.equal(hasArrivedAtDestination({ lat: 12.9756, lng: 77.6195 }, DESTINATION), true);
  assert.equal(hasArrivedAtDestination({ lat: 12.9756, lng: 77.6150 }, DESTINATION), false);
});
