import test from 'node:test';
import assert from 'node:assert/strict';
import { Hotspot } from './hotspots';
import { HotspotRainMetrics } from './hotspotRain';
import { RoadReport } from './reports';
import { RouteOption } from './routing';
import {
  DEFAULT_RAIN_SIMULATION,
  assessHotspotRisk,
  classifyFloodScoreLabel,
  classifyRainLevel,
  evaluateRouteFloodRisk,
  findNewlyActiveHotspotAhead,
  formatDelayRangeFromExpected,
  getRouteBufferMeters,
  pickBestNowRouteId,
} from './floodRisk';

function makeHotspot(overrides: Partial<Hotspot> = {}): Hotspot {
  return {
    id: 'silk-board',
    name: 'Silk Board Junction',
    zone: 'Bommanahalli',
    lat: 12.9163,
    lng: 77.6215,
    locationQuality: 'geocoded',
    locationErrorM: 150,
    isCorridor: false,
    susceptibility: 'very_high',
    eventCount: 4,
    lastEventDate: '2025-05-19',
    events: [],
    sources: [],
    ...overrides,
  };
}

function makeRain(overrides: Partial<HotspotRainMetrics> = {}): HotspotRainMetrics {
  return {
    cellKey: '12.90,77.60',
    rainLast1h: 0,
    rainLast3h: 0,
    rainNext2h: 0,
    rainChanceNext2h: 0,
    ...overrides,
  };
}

test('classifyRainLevel enforces exact 1h, 3h, and next-2h expected thresholds', () => {
  assert.equal(classifyRainLevel(makeRain()), 'none');
  assert.equal(
    classifyRainLevel(makeRain({ rainNext2h: 2.5, rainChanceNext2h: 59 })),
    'none'
  );
  assert.equal(
    classifyRainLevel(makeRain({ rainNext2h: 2.5, rainChanceNext2h: 60 })),
    'expected'
  );
  assert.equal(classifyRainLevel(makeRain({ rainLast3h: 0.5 })), 'light');
  assert.equal(classifyRainLevel(makeRain({ rainLast3h: 5.0 })), 'moderate');
  assert.equal(classifyRainLevel(makeRain({ rainLast1h: 2.5 })), 'moderate');
  assert.equal(classifyRainLevel(makeRain({ rainLast3h: 15.0 })), 'heavy');
  assert.equal(classifyRainLevel(makeRain({ rainLast1h: 7.6 })), 'heavy');
});

test('assessHotspotRisk implements the full rain x susceptibility matrix and waterlogging report override', () => {
  const veryHigh = makeHotspot({ susceptibility: 'very_high' });
  const high = makeHotspot({ id: 'h', susceptibility: 'high' });
  const medium = makeHotspot({ id: 'm', susceptibility: 'medium' });

  // No rain -> inactive
  assert.equal(assessHotspotRisk(veryHigh, makeRain(), []).risk, 'inactive');

  // Expected rain -> watch
  const expectedRain = makeRain({ rainNext2h: 3.0, rainChanceNext2h: 70 });
  assert.equal(assessHotspotRisk(medium, expectedRain, []).risk, 'watch');

  // Light rain -> very_high=moderate, high=low, medium=low
  const lightRain = makeRain({ rainLast3h: 1.0 });
  assert.equal(assessHotspotRisk(veryHigh, lightRain, []).risk, 'moderate');
  assert.equal(assessHotspotRisk(high, lightRain, []).risk, 'low');
  assert.equal(assessHotspotRisk(medium, lightRain, []).risk, 'low');

  // Moderate rain -> very_high=high, high=high, medium=moderate
  const modRain = makeRain({ rainLast3h: 6.0 });
  assert.equal(assessHotspotRisk(veryHigh, modRain, []).risk, 'high');
  assert.equal(assessHotspotRisk(high, modRain, []).risk, 'high');
  assert.equal(assessHotspotRisk(medium, modRain, []).risk, 'moderate');

  // Heavy rain -> very_high=severe, high=severe, medium=high
  const heavyRain = makeRain({ rainLast1h: 8.0 });
  assert.equal(assessHotspotRisk(veryHigh, heavyRain, []).risk, 'severe');
  assert.equal(assessHotspotRisk(high, heavyRain, []).risk, 'severe');
  assert.equal(assessHotspotRisk(medium, heavyRain, []).risk, 'high');

  // Waterlogging report within 300 m raises risk by 1 level with minimum 'high'
  const now = 1_700_000_000_000;
  const nearReport: RoadReport = {
    id: 'rep-1',
    reason: 'waterlogging',
    lat: 12.9165,
    lng: 77.6217,
    accuracy: 15,
    createdAt: now - 30_000,
    expiresAt: now + 3_600_000,
    stoppedForMs: 130_000,
    nearestHotspotId: 'silk-board',
    source: 'stop_prompt',
  };
  const dryWithReport = assessHotspotRisk(
    veryHigh,
    makeRain(),
    [nearReport],
    DEFAULT_RAIN_SIMULATION,
    now
  );
  assert.equal(dryWithReport.risk, 'high');
  assert.equal(dryWithReport.confirmedByReport, true);

  // High + nearby waterlogging report -> severe
  const highWithReport = assessHotspotRisk(
    veryHigh,
    modRain,
    [nearReport],
    DEFAULT_RAIN_SIMULATION,
    now
  );
  assert.equal(highWithReport.risk, 'severe');

  // Far report (> 300 m) does not trigger override
  const farReport: RoadReport = { ...nearReport, lat: 12.925 };
  const dryFar = assessHotspotRisk(
    veryHigh,
    makeRain(),
    [farReport],
    DEFAULT_RAIN_SIMULATION,
    now
  );
  assert.equal(dryFar.risk, 'inactive');
  assert.equal(dryFar.confirmedByReport, false);
});

test('getRouteBufferMeters handles geocoded, corridor, and approximate cap', () => {
  assert.equal(getRouteBufferMeters(makeHotspot({ locationQuality: 'geocoded', isCorridor: false })), 200);
  assert.equal(getRouteBufferMeters(makeHotspot({ locationQuality: 'geocoded', isCorridor: true })), 400);
  assert.equal(
    getRouteBufferMeters(makeHotspot({ locationQuality: 'approximate', locationErrorM: 1500 })),
    1000
  );
  assert.equal(
    getRouteBufferMeters(makeHotspot({ locationQuality: 'approximate', locationErrorM: 700 })),
    700
  );
});

test('evaluateRouteFloodRisk flags/merges segments, halves approximate hotspots, calculates delay/score, and chooses Best now', () => {
  const silkBoard = makeHotspot({
    id: 'silk-board',
    name: 'Silk Board Junction',
    lat: 12.9163,
    lng: 77.6215,
    locationQuality: 'geocoded',
    susceptibility: 'very_high',
  });
  const approxZone = makeHotspot({
    id: 'approx-zone',
    name: 'Nearby Layout',
    lat: 12.9220,
    lng: 77.6215,
    locationQuality: 'approximate',
    locationErrorM: 1500,
    susceptibility: 'very_high',
  });

  const heavy = makeRain({ rainLast1h: 10 });
  const assessedSilkBoard = assessHotspotRisk(silkBoard, heavy, []);
  const assessedApprox = assessHotspotRisk(approxZone, heavy, []);
  assert.equal(assessedSilkBoard.risk, 'severe');
  assert.equal(assessedApprox.risk, 'severe');
  assert.equal(assessedApprox.expectedBottleneckMinutes, 6); // 12 * 0.5

  // Route 1: 4 km in 10 min (6.67 m/s), 2 consecutive segments passing right over Silk Board
  const floodedShortRoute: RouteOption = {
    id: 'short',
    distanceMeters: 4000,
    durationSeconds: 600,
    coordinates: [
      [12.9163, 77.6000],
      [12.9163, 77.6205],
      [12.9163, 77.6215],
      [12.9163, 77.6225],
      [12.9163, 77.6400],
    ],
  };

  // Route 2: 5.5 km in 15 min, completely dry north corridor
  const dryDetourRoute: RouteOption = {
    id: 'detour',
    distanceMeters: 5500,
    durationSeconds: 900,
    coordinates: [
      [12.9400, 77.6000],
      [12.9400, 77.6400],
    ],
  };

  const evalShort = evaluateRouteFloodRisk(floodedShortRoute, [assessedSilkBoard]);
  const evalDetour = evaluateRouteFloodRisk(dryDetourRoute, [assessedSilkBoard]);

  assert.equal(evalShort.matchedHotspots.length, 1);
  // Two middle segments merged into 1 risky stretch
  assert.equal(evalShort.riskyStretches.length, 1);
  assert.equal(evalShort.riskyStretches[0].risk, 'severe');
  assert.ok(evalShort.riskyStretches[0].lengthMeters > 150);

  // Severe weight = 50 -> High (40..69)
  assert.equal(evalShort.floodScore, 50);
  assert.equal(evalShort.floodScoreLabel, 'High');
  assert.ok(evalShort.expectedDelayMinutes > 12);
  assert.equal(
    evalShort.delayMinMinutes,
    Math.round(evalShort.expectedDelayMinutes * 0.6)
  );
  assert.equal(
    evalShort.delayMaxMinutes,
    Math.round(evalShort.expectedDelayMinutes * 1.4)
  );

  // Approximate hotspot produces NO risky stretch and half score (25) & half fixed delay (6 min)
  const approxEval = evaluateRouteFloodRisk(floodedShortRoute, [assessedApprox]);
  assert.equal(approxEval.matchedHotspots.length, 1);
  assert.equal(approxEval.riskyStretches.length, 0);
  assert.equal(approxEval.floodScore, 25);
  assert.equal(approxEval.floodScoreLabel, 'Moderate');
  assert.equal(approxEval.expectedDelayMinutes, 6);

  // Dry route has 0 flood score & no delay
  assert.equal(evalDetour.floodScore, 0);
  assert.equal(evalDetour.floodScoreLabel, 'Low');
  assert.equal(evalDetour.delayRangeLabel, 'No delay');

  // Best now chooses dry detour over flooded shorter route
  assert.equal(pickBestNowRouteId([evalShort, evalDetour]), 'detour');
});

test('handles empty, no-rain, and no-hotspot cases safely', () => {
  const emptyRoute: RouteOption = {
    id: 'empty',
    distanceMeters: 0,
    durationSeconds: 0,
    coordinates: [],
  };
  const emptyEval = evaluateRouteFloodRisk(emptyRoute, []);
  assert.equal(emptyEval.floodScore, 0);
  assert.equal(emptyEval.delayRangeLabel, 'No delay');
  assert.equal(emptyEval.riskyStretches.length, 0);
  assert.equal(pickBestNowRouteId([]), null);

  assert.equal(classifyFloodScoreLabel(0), 'Low');
  assert.equal(classifyFloodScoreLabel(15), 'Moderate');
  assert.equal(classifyFloodScoreLabel(40), 'High');
  assert.equal(classifyFloodScoreLabel(70), 'Severe');
  assert.equal(formatDelayRangeFromExpected(15), '+9–21 min');
});

test('findNewlyActiveHotspotAhead only alerts for newly active hotspots ahead of user', () => {
  const hotspot = makeHotspot();
  const assessed = assessHotspotRisk(hotspot, makeRain({ rainLast1h: 9 }), []);
  const route: RouteOption = {
    id: 'r0',
    distanceMeters: 3000,
    durationSeconds: 600,
    coordinates: [
      [12.9163, 77.6100],
      [12.9163, 77.6150],
      [12.9163, 77.6215],
      [12.9163, 77.6300],
    ],
  };
  const evaluation = evaluateRouteFloodRisk(route, [assessed]);

  // User is before Silk Board and Silk Board was NOT previously active -> triggers toast
  const alert = findNewlyActiveHotspotAhead(
    { lat: 12.9163, lng: 77.6105 },
    route.coordinates,
    evaluation.matchedHotspots,
    new Set(),
    new Set()
  );
  assert.ok(alert);
  assert.ok(alert.message.includes('Rain at Silk Board Junction ahead — expect +'));

  // Already active prior to refresh -> suppressed
  assert.equal(
    findNewlyActiveHotspotAhead(
      { lat: 12.9163, lng: 77.6105 },
      route.coordinates,
      evaluation.matchedHotspots,
      new Set(['silk-board']),
      new Set()
    ),
    null
  );

  // User already passed Silk Board -> suppressed
  assert.equal(
    findNewlyActiveHotspotAhead(
      { lat: 12.9163, lng: 77.6295 },
      route.coordinates,
      evaluation.matchedHotspots,
      new Set(),
      new Set()
    ),
    null
  );
});
