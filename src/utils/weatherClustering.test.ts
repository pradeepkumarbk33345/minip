import test from 'node:test';
import assert from 'node:assert/strict';
import { WATERLOGGING_HOTSPOTS } from '../data/waterloggingRegister';
import { BENGALURU_LOCALITIES } from '../data/localities';
import { calculateDistanceMeters } from './geolocation';
import {
  clusterWeatherPoints,
  resolveWeatherForPoint,
} from './weatherClustering';
import { LocalityWeather } from './weather';

test('clusterWeatherPoints significantly reduces Open-Meteo coordinate count for hotspots', () => {
  const { clusters, pointToClusterId } = clusterWeatherPoints(
    WATERLOGGING_HOTSPOTS,
    3500
  );

  assert.ok(WATERLOGGING_HOTSPOTS.length >= 60);
  assert.ok(
    clusters.length < WATERLOGGING_HOTSPOTS.length * 0.65,
    `Expected strong clustering reduction, got ${clusters.length} clusters from ${WATERLOGGING_HOTSPOTS.length} hotspots`
  );

  for (const hotspot of WATERLOGGING_HOTSPOTS) {
    const clusterId = pointToClusterId[hotspot.id];
    assert.ok(clusterId, `Hotspot ${hotspot.id} must map to a cluster`);
    const cluster = clusters.find((c) => c.id === clusterId);
    assert.ok(cluster);
    const dist = calculateDistanceMeters(hotspot, cluster);
    assert.ok(
      dist <= 5000,
      `Hotspot ${hotspot.id} was ${dist.toFixed(0)}m from assigned cluster`
    );
  }
});

test('resolveWeatherForPoint resolves mapped clusters and falls back to nearest locality', () => {
  const sampleWeather: LocalityWeather[] = [
    {
      locality: BENGALURU_LOCALITIES[0],
      temperature: 24,
      feelsLike: 25,
      humidity: 80,
      windSpeed: 10,
      weatherCode: 61,
      isDay: 1,
      rainPast3hMm: 8,
      rainNowMm: 3,
      rainNext3hMm: 5,
      rainChanceNext3h: 80,
      observedAt: '2026-11-27T14:00',
    },
    {
      locality: { id: 'cluster-0', name: 'Silk Board Cluster', lat: 12.9163, lng: 77.6215 },
      temperature: 23,
      feelsLike: 24,
      humidity: 88,
      windSpeed: 12,
      weatherCode: 65,
      isDay: 1,
      rainPast3hMm: 22,
      rainNowMm: 12,
      rainNext3hMm: 10,
      rainChanceNext3h: 95,
      observedAt: '2026-11-27T14:00',
    },
  ];

  const mapped = resolveWeatherForPoint(
    { id: 'silk-board-junction', lat: 12.9163, lng: 77.6215 },
    sampleWeather,
    { 'silk-board-junction': 'cluster-0' }
  );
  assert.equal(mapped?.locality.id, 'cluster-0');

  const fallback = resolveWeatherForPoint(
    { id: 'unknown-pt', lat: 12.9767, lng: 77.5713 },
    sampleWeather
  );
  assert.equal(fallback?.locality.id, 'majestic');
});
