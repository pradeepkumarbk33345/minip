import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessReportFactor,
  buildRiskPoints,
  combineRiskLevels,
  getRouteLevel,
  getSurroundingsLevel,
} from './combinedRisk';
import { RoadReport } from './reports';
import { LocalityWeather } from './weather';

test('combineRiskLevels respects worst-wins and escalation', () => {
  assert.equal(combineRiskLevels(['GREEN', 'GREEN']), 'GREEN');
  assert.equal(combineRiskLevels(['GREEN', 'YELLOW']), 'YELLOW');
  assert.equal(combineRiskLevels(['GREEN', 'RED']), 'RED');
  // Escalation: 3 different YELLOW factors become RED
  assert.equal(combineRiskLevels(['YELLOW', 'YELLOW', 'YELLOW'], 3), 'RED');
});

test('assessReportFactor respects active state and expiry', () => {
  const now = Date.now();
  const activeAccident: RoadReport = {
    id: 'rep-1',
    reason: 'accident',
    lat: 12.91,
    lng: 77.62,
    accuracy: 10,
    createdAt: now - 60000,
    expiresAt: now + 3600000,
    source: 'stop_prompt',
  };
  const expiredReport: RoadReport = {
    id: 'rep-2',
    reason: 'waterlogging',
    lat: 12.92,
    lng: 77.63,
    accuracy: 10,
    createdAt: now - 1000000,
    expiresAt: now - 1000,
    source: 'stop_prompt',
  };

  const res1 = assessReportFactor(activeAccident, now);
  assert.ok(res1);
  assert.equal(res1?.level, 'RED');

  const res2 = assessReportFactor(expiredReport, now);
  assert.equal(res2, null);
});

test('buildRiskPoints merges items within 300m and separates beyond 300m', () => {
  const now = Date.now();
  const reports: RoadReport[] = [
    {
      id: 'r1',
      reason: 'accident',
      lat: 12.9716,
      lng: 77.5946,
      accuracy: 10,
      createdAt: now,
      expiresAt: now + 3600000,
      source: 'stop_prompt',
    },
    {
      id: 'r2',
      reason: 'heavy_traffic',
      lat: 13.1000, // far away (> 300m)
      lng: 77.7000,
      accuracy: 10,
      createdAt: now,
      expiresAt: now + 3600000,
      source: 'stop_prompt',
    },
  ];
  const weather: LocalityWeather[] = [
    {
      locality: { id: 'l1', name: 'Majestic', lat: 12.9720, lng: 77.5950 },
      temperature: 26,
      feelsLike: 27,
      humidity: 80,
      windSpeed: 10,
      weatherCode: 63,
      isDay: 1,
      rainPast3hMm: 5,
      rainNowMm: 12.5,
      rainNext3hMm: 2,
      rainChanceNext3h: 80,
      observedAt: new Date(now).toISOString(),
    },
  ];

  const points = buildRiskPoints([], reports, weather, now);
  // r1 and weather are within 300m of each other (Majestic locality vs accident), r2 is far away
  assert.equal(points.length, 2);
});

test('getRouteLevel returns RED, YELLOW or GREEN correctly', () => {
  assert.equal(
    getRouteLevel({ delayMinMinutes: 16, delayMaxMinutes: 20, matchedHotspots: [], riskyStretches: [] }),
    'RED'
  );
  assert.equal(
    getRouteLevel({ delayMinMinutes: 5, delayMaxMinutes: 10, matchedHotspots: [], riskyStretches: [] }),
    'YELLOW'
  );
  assert.equal(
    getRouteLevel({ delayMinMinutes: 0, delayMaxMinutes: 2, matchedHotspots: [], riskyStretches: [] }),
    'GREEN'
  );
});

test('getSurroundingsLevel finds worst level within 1km', () => {
  const points = [
    {
      id: 'p1',
      lat: 12.972,
      lng: 77.595,
      level: ('RED' as const),
      reasons: ['Accident reported'],
      factorTypes: ['report'],
      sourceIds: ['r1'],
      isApproximate: false,
      primaryIcon: ('accident' as const),
    },
  ];
  const res = getSurroundingsLevel({ lat: 12.9716, lng: 77.5946 }, points);
  assert.equal(res.level, 'RED');
  assert.equal(res.topReason, 'Accident reported');

  const resFar = getSurroundingsLevel({ lat: 13.5, lng: 78.0 }, points);
  assert.equal(resFar.level, 'GREEN');
});
