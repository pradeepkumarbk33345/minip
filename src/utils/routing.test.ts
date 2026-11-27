import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RouteOption,
  buildNominatimUrl,
  buildOsrmRouteUrl,
  formatDistance,
  formatDuration,
  parseNominatimResults,
  parseOsrmResponse,
  pickFastestRouteId,
  pickShortestRouteId,
} from './routing';

test('buildNominatimUrl builds bounded Bengaluru search URL', () => {
  const url = new URL(buildNominatimUrl('  Lalbagh Botanical Garden  '));
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(url.searchParams.get('format'), 'jsonv2');
  assert.equal(url.searchParams.get('q'), 'Lalbagh Botanical Garden');
  assert.equal(url.searchParams.get('countrycodes'), 'in');
  assert.equal(url.searchParams.get('viewbox'), '77.35,13.25,77.85,12.75');
  assert.equal(url.searchParams.get('bounded'), '1');
  assert.equal(url.searchParams.get('limit'), '5');
  assert.equal(url.searchParams.get('addressdetails'), '0');
});

test('parseNominatimResults parses valid places and skips invalid coordinates', () => {
  const raw = [
    {
      place_id: 101,
      name: 'Lalbagh Botanical Garden',
      display_name: 'Lalbagh Botanical Garden, Mavalli, Bengaluru, Karnataka',
      lat: '12.9507',
      lon: '77.5848',
    },
    {
      place_id: 102,
      display_name: 'Invalid Entry',
      lat: 'not-a-number',
      lon: '77.5',
    },
    {
      place_id: 103,
      display_name: 'Out of Bounds',
      lat: '95',
      lon: '77.5',
    },
  ];

  const results = parseNominatimResults(raw);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0], {
    id: '101',
    name: 'Lalbagh Botanical Garden',
    displayName: 'Lalbagh Botanical Garden, Mavalli, Bengaluru, Karnataka',
    lat: 12.9507,
    lng: 77.5848,
  });

  assert.deepEqual(parseNominatimResults(null), []);
  assert.deepEqual(parseNominatimResults({ error: 'bad' }), []);
});

test('buildOsrmRouteUrl formats coordinates in lng,lat order', () => {
  const url = buildOsrmRouteUrl(
    { lat: 12.9716, lng: 77.5946 },
    { lat: 12.9507, lng: 77.5848 }
  );
  assert.ok(
    url.startsWith(
      'https://router.project-osrm.org/route/v1/driving/77.5946,12.9716;77.5848,12.9507?'
    )
  );
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('overview'), 'full');
  assert.equal(parsed.searchParams.get('geometries'), 'geojson');
  assert.equal(parsed.searchParams.get('alternatives'), '3');
  assert.equal(parsed.searchParams.get('steps'), 'false');
});

test('parseOsrmResponse converts GeoJSON [lng, lat] to Leaflet [lat, lng] and handles error/empty responses', () => {
  const osrmJson = {
    code: 'Ok',
    routes: [
      {
        distance: 5400,
        duration: 720,
        geometry: {
          coordinates: [
            [77.5946, 12.9716],
            [77.59, 12.96],
            [77.5848, 12.9507],
          ],
        },
      },
      {
        distance: 4800,
        duration: 840,
        geometry: {
          coordinates: [
            [77.5946, 12.9716],
            [77.5848, 12.9507],
          ],
        },
      },
    ],
  };

  const routes = parseOsrmResponse(osrmJson);
  assert.equal(routes.length, 2);
  assert.deepEqual(routes[0].coordinates[0], [12.9716, 77.5946]);
  assert.deepEqual(routes[0].coordinates[2], [12.9507, 77.5848]);
  assert.equal(routes[0].distanceMeters, 5400);
  assert.equal(routes[0].durationSeconds, 720);

  assert.deepEqual(parseOsrmResponse({ code: 'NoRoute', routes: [] }), []);
  assert.deepEqual(parseOsrmResponse({ code: 'Ok', routes: [] }), []);
  assert.deepEqual(parseOsrmResponse(null), []);
});

test('pickShortestRouteId and pickFastestRouteId pick correct routes including single-route tie', () => {
  const alternatives: RouteOption[] = [
    {
      id: 'route-0',
      distanceMeters: 6200,
      durationSeconds: 780,
      coordinates: [
        [12.97, 77.59],
        [12.95, 77.58],
      ],
    },
    {
      id: 'route-1',
      distanceMeters: 5100,
      durationSeconds: 900,
      coordinates: [
        [12.97, 77.59],
        [12.95, 77.58],
      ],
    },
  ];

  assert.equal(pickFastestRouteId(alternatives), 'route-0');
  assert.equal(pickShortestRouteId(alternatives), 'route-1');

  const single = [alternatives[0]];
  assert.equal(pickFastestRouteId(single), 'route-0');
  assert.equal(pickShortestRouteId(single), 'route-0');

  assert.equal(pickFastestRouteId([]), null);
  assert.equal(pickShortestRouteId([]), null);
});

test('formatDistance and formatDuration handle valid, boundary, and invalid inputs', () => {
  assert.equal(formatDistance(850), '850 m');
  assert.equal(formatDistance(12430), '12.4 km');
  assert.equal(formatDistance(Number.NaN), '—');
  assert.equal(formatDistance(-5), '—');

  assert.equal(formatDuration(480), '8 min');
  assert.equal(formatDuration(4500), '1 h 15 min');
  assert.equal(formatDuration(3600), '1 h');
  assert.equal(formatDuration(0), '0 min');
  assert.equal(formatDuration(Number.NaN), '—');
});
