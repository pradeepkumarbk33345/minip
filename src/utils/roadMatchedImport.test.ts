import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv,
  parseRoadGeometry,
  normalizeRoadMatchedRows,
  normalizeName,
  slugify,
  generateDeterministicId,
  mergeHotspots,
  RoadMatchedHotspot,
} from './roadMatchedImport';

describe('roadMatchedImport - pure parser and validation', () => {
  it('parseCsv handles RFC-4180 quotes, commas, newlines, escaped quotes, BOM and CRLF', () => {
    const rawCsv =
      '\uFEFFid,location,latitude,longitude,road_name\r\n' +
      '1,"Ashok Nagar\n,Museum Road",12.970,77.590,"Museum ""Main"" Road"\r\n' +
      '2,Simple Point,12.980,77.600,MG Road\r\n' +
      '\r\n';

    const rows = parseCsv(rawCsv);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], ['id', 'location', 'latitude', 'longitude', 'road_name']);
    assert.equal(rows[1][0], '1');
    assert.equal(rows[1][1], 'Ashok Nagar\n,Museum Road');
    assert.equal(rows[1][2], '12.970');
    assert.equal(rows[1][3], '77.590');
    assert.equal(rows[1][4], 'Museum "Main" Road');
    assert.deepEqual(rows[2], ['2', 'Simple Point', '12.980', '77.600', 'MG Road']);
  });

  it('parseRoadGeometry converts WKT LINESTRING (lon lat) to [lat, lng][]', () => {
    const wkt = 'LINESTRING(77.590 12.970, 77.600 12.980, 77.610 12.990)';
    const geom = parseRoadGeometry(wkt);
    assert.ok(geom);
    assert.equal(geom.length, 3);
    assert.deepEqual(geom[0], [12.970, 77.590]);
    assert.deepEqual(geom[1], [12.980, 77.600]);
    assert.deepEqual(geom[2], [12.990, 77.610]);
  });

  it('parseRoadGeometry converts GeoJSON LineString (lon lat) to [lat, lng][]', () => {
    const geojson = JSON.stringify({
      type: 'LineString',
      coordinates: [
        [77.595, 12.975],
        [77.605, 12.985],
      ],
    });
    const geom = parseRoadGeometry(geojson);
    assert.ok(geom);
    assert.equal(geom.length, 2);
    assert.deepEqual(geom[0], [12.975, 77.595]);
    assert.deepEqual(geom[1], [12.985, 77.605]);
  });

  it('normalizeRoadMatchedRows validates bounds, coordinates, confidence and merges duplicates', () => {
    const rows = [
      ['id', 'location', 'latitude', 'longitude', 'road_name', 'nearest_road_distance_m'],
      // Valid row
      ['P1', 'Silk Board Area', '12.917', '77.622', 'Hosur Road', '12.5'],
      // Missing coord
      ['P2', 'Missing Coord Point', 'not-a-number', '77.600', 'Road', '10.0'],
      // Outside Bengaluru bounds (e.g. Delhi coords)
      ['P3', 'Out of Bounds Point', '28.613', '77.209', 'Delhi Road', '5.0'],
      // Missing name and id
      ['', '', '12.950', '77.600', 'Road', '5.0'],
      // Low confidence (distance > 150m)
      ['P4', 'Low Confidence Point', '12.950', '77.600', 'Far Road', '180.0'],
      // Duplicate of Silk Board Area within 50m (higher distance, so it should be discarded)
      ['P5', 'Silk Board Area', '12.9172', '77.6221', 'Hosur Road', '25.0'],
    ];

    const { hotspots, report } = normalizeRoadMatchedRows(rows);
    assert.equal(report.totalRows, 6);
    assert.equal(report.skippedRows.length, 3);
    assert.equal(report.lowConfidenceCount, 1);
    assert.equal(report.duplicatesMergedCount, 1);
    assert.equal(report.validRows, 2); // P1 (kept over P5) and P4

    const p1 = hotspots.find((h) => h.name === 'Silk Board Area');
    assert.ok(p1);
    assert.equal(p1.matchDistanceM, 12.5); // Better match kept
    assert.equal(p1.isLowConfidence, false);

    const p4 = hotspots.find((h) => h.id === 'P4');
    assert.ok(p4);
    assert.equal(p4.isLowConfidence, true);
  });

  it('slugify and generateDeterministicId produce stable, deterministic IDs', () => {
    const id1 = generateDeterministicId('Bhadrappa Layout', 13.0484, 77.576);
    const id2 = generateDeterministicId('Bhadrappa Layout', 13.0484, 77.576);
    assert.equal(id1, id2);
    assert.equal(id1, 'road_bhadrappa-layout_13.048_77.576');
  });

  it('mergeHotspots updates existing register hotspots and adds deterministic new ones', () => {
    const mockRegister = {
      hotspots: [
        {
          id: 'existing-silk-board',
          name: 'Silk Board Junction',
          zone_or_grouping: 'Bommanahalli',
          classification: 'severely_vulnerable (junction)',
          coordinates: { lat: 12.9163, lon: 77.6215, quality: 'osm_nominatim_geocode' },
          sources: ['S1'],
          observed_events: ['EV1'],
        },
        {
          id: 'unmatched-hotspot',
          name: 'Unmatched Old Hotspot',
          coordinates: { lat: 12.9900, lon: 77.5500, quality: 'approximate_centroid' },
          sources: ['S2'],
          observed_events: [],
        },
      ],
      sources: [
        { id: 'S1', publisher: 'Source 1', title: 'S1', url: 'https://example.com' },
        { id: 'S2', publisher: 'Source 2', title: 'S2', url: 'https://example.com' },
      ],
      events: [
        { event_id: 'EV1', date: '2024-05-20', rainfall: { value: '50mm' }, sources: ['S1'] },
      ],
    };

    const roadMatched: RoadMatchedHotspot[] = [
      // Matches existing-silk-board by normalized name and distance <= 1500m
      {
        id: 'F1_100',
        name: 'Silk Board Jn',
        lat: 12.9170,
        lng: 77.6220,
        roadName: 'Hosur Road',
        osmWayId: '123456',
        matchDistanceM: 5.0,
      },
      // Completely new road point
      {
        name: 'Novel Road Flooding Area',
        lat: 13.0100,
        lng: 77.6500,
        roadName: 'Outer Ring Road',
        matchDistanceM: 10.0,
      },
    ];

    const { mergedHotspots, report } = mergeHotspots(mockRegister, roadMatched);

    assert.equal(report.matchedToRegisterCount, 1);
    assert.equal(report.newHotspotsCount, 1);
    assert.equal(mergedHotspots.length, 3); // 1 updated + 1 unmatched old + 1 new

    // 1. Updated existing
    const updated = mergedHotspots.find((h) => h.id === 'existing-silk-board');
    assert.ok(updated);
    assert.equal(updated.name, 'Silk Board Junction'); // Preserves register metadata
    assert.equal(updated.lat, 12.9170); // Road-matched coords
    assert.equal(updated.lng, 77.6220);
    assert.equal(updated.locationQuality, 'road_matched');
    assert.equal(updated.locationErrorM, 30); // max(5.0, 30) = 30
    assert.equal(updated.roadName, 'Hosur Road');
    assert.equal(updated.osmWayId, '123456');
    assert.equal(updated.events.length, 1); // Preserves events history
    assert.equal(updated.sources.length, 1); // Preserves sources

    // 2. Unmatched register hotspot kept unchanged
    const oldHotspot = mergedHotspots.find((h) => h.id === 'unmatched-hotspot');
    assert.ok(oldHotspot);
    assert.equal(oldHotspot.locationQuality, 'approximate');

    // 3. New hotspot has deterministic ID
    const newHotspot = mergedHotspots.find((h) => h.name === 'Novel Road Flooding Area');
    assert.ok(newHotspot);
    assert.equal(newHotspot.id, 'road_novel-road-flooding-area_13.010_77.650');
    assert.equal(newHotspot.susceptibility, 'medium');
    assert.equal(newHotspot.locationQuality, 'road_matched');
  });
});
