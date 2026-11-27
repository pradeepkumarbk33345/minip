import test from 'node:test';
import assert from 'node:assert/strict';
import registerJson from '../data/waterlogging_register.json';
import { loadHotspots } from './hotspots';

test('loadHotspots parses bundled schema_version 1.0 register cleanly', () => {
  const loaded = loadHotspots(registerJson);
  assert.ok(loaded.length >= 50);
  const silkBoard = loaded.find((h) => h.id === 'silk-board-junction');
  assert.ok(silkBoard);
  assert.equal(silkBoard.locationQuality, 'geocoded');
  assert.equal(silkBoard.locationErrorM, 150);
  assert.equal(silkBoard.susceptibility, 'very_high');
  assert.ok(silkBoard.eventCount >= 3);
  assert.ok(silkBoard.sources.length >= 1);
  assert.ok(silkBoard.lastEventDate);
});

test('loadHotspots skips null/invalid/out-of-bounds coordinates and resolves events, sources, and rules', () => {
  const sampleRegister = {
    schema_version: '1.0',
    sources: [
      {
        id: 'S1',
        publisher: 'The Hindu',
        title: 'Bengaluru Rain Report',
        url: 'https://www.thehindu.com/',
        credibility_tier: 2,
      },
      {
        id: 'S2',
        publisher: 'BBMP',
        title: 'Drain Audit',
        url: 'https://bbmp.gov.in/',
        credibility_tier: 1,
      },
    ],
    events: [
      {
        event_id: 'EV-1',
        date: '2022-09-05',
        year: 2022,
        kind: 'flood_event',
        rainfall: { value: '131 mm' },
        sources: ['S1', 'MISSING_SRC'],
      },
      {
        event_id: 'EV-2',
        date: '2024-10-22',
        year: 2024,
        kind: 'flood_event',
        rainfall: { value: '95 mm' },
        sources: ['S2'],
      },
      {
        event_id: 'EV-3',
        date: '2025-05-19',
        year: 2025,
        kind: 'flood_event',
        rainfall: { value: '105 mm' },
        sources: ['S1'],
      },
      {
        event_id: 'EV-ANNUAL',
        date: '2023',
        year: 2023,
        kind: 'annual_context',
        rainfall: { value: 'Annual overview' },
        sources: ['S1'],
      },
    ],
    hotspots: [
      {
        id: 'geocoded-spot',
        name: 'Silk Board',
        zone_or_grouping: 'Bommanahalli',
        classification: 'severely_vulnerable (junction)',
        coordinates: { lat: 12.917, lon: 77.623, quality: 'osm_nominatim_geocode' },
        sources: ['S1', 'UNKNOWN'],
        note: null,
        observed_events: ['EV-1', 'EV-ANNUAL', 'UNKNOWN_EV'],
      },
      {
        id: 'approx-corridor',
        name: 'ORR Bellandur',
        zone_or_grouping: null,
        classification: 'event_observed (corridor)',
        coordinates: {
          lat: 12.928,
          lon: 77.681,
          quality: 'approximate_landmark_centroid',
          est_error_m: 1200,
        },
        sources: ['S2'],
        note: 'Corridor, not a point',
        observed_events: ['EV-1', 'EV-2', 'EV-3'],
      },
      {
        id: 'medium-spot',
        name: 'Minor Pocket',
        zone_or_grouping: 'South',
        classification: 'event_observed (road)',
        coordinates: { lat: 12.94, lon: 77.59, quality: 'approximate_landmark_centroid' },
        sources: [],
        note: null,
        observed_events: [],
      },
      {
        id: 'null-coords',
        name: 'Missing Coords',
        classification: 'event_observed',
        coordinates: null,
        sources: [],
        observed_events: [],
      },
      {
        id: 'outside-box',
        name: 'Mysuru Spot',
        classification: 'event_observed',
        coordinates: { lat: 12.2958, lon: 76.6394, quality: 'osm_nominatim_geocode' },
        sources: [],
        observed_events: [],
      },
    ],
  };

  const hotspots = loadHotspots(sampleRegister);
  assert.equal(hotspots.length, 3);

  const [geo, approx, med] = hotspots;

  // Geocoded spot: severely_vulnerable + 1 flood_event -> very_high; annual_context ignored in count
  assert.equal(geo.lng, 77.623);
  assert.equal(geo.locationQuality, 'geocoded');
  assert.equal(geo.locationErrorM, 150);
  assert.equal(geo.isCorridor, false);
  assert.equal(geo.eventCount, 1);
  assert.equal(geo.lastEventDate, '2022-09-05');
  assert.equal(geo.susceptibility, 'very_high');
  assert.equal(geo.sources.length, 1);
  assert.equal(geo.events[0].sources.length, 1);

  // Approximate corridor: 3 flood_events -> very_high; custom est_error_m preserved
  assert.equal(approx.zone, 'Bengaluru');
  assert.equal(approx.locationQuality, 'approximate');
  assert.equal(approx.locationErrorM, 1200);
  assert.equal(approx.isCorridor, true);
  assert.equal(approx.eventCount, 3);
  assert.equal(approx.lastEventDate, '2025-05-19');
  assert.equal(approx.susceptibility, 'very_high');

  // Medium spot: fallback 1500m error, 0 events -> medium
  assert.equal(med.locationQuality, 'approximate');
  assert.equal(med.locationErrorM, 1500);
  assert.equal(med.susceptibility, 'medium');
});
