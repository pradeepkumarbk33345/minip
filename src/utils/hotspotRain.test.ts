import test from 'node:test';
import assert from 'node:assert/strict';
import { WATERLOGGING_HOTSPOTS } from '../data/waterloggingRegister';
import {
  buildHotspotRainGrid,
  buildHotspotRainUrl,
  formatKolkataHourKey,
  getRainCellForPoint,
  parseHotspotRainResponse,
} from './hotspotRain';

test('buildHotspotRainGrid snaps hotspots to 0.05° cells and deduplicates API locations', () => {
  const c1 = getRainCellForPoint(12.9163, 77.6215);
  assert.equal(c1.cellKey, '12.90,77.60');

  const { cells, hotspotToCellKey } = buildHotspotRainGrid(WATERLOGGING_HOTSPOTS);
  assert.ok(cells.length > 0);
  assert.ok(cells.length < WATERLOGGING_HOTSPOTS.length);
  assert.equal(
    Object.keys(hotspotToCellKey).length,
    WATERLOGGING_HOTSPOTS.length
  );
});

test('buildHotspotRainUrl requests hourly precipitation and probability in one batched request', () => {
  const cells = [
    { cellKey: '12.90,77.60', lat: 12.9, lng: 77.6 },
    { cellKey: '12.95,77.65', lat: 12.95, lng: 77.65 },
  ];
  const url = new URL(buildHotspotRainUrl(cells));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '12.90,12.95');
  assert.equal(url.searchParams.get('longitude'), '77.60,77.65');
  assert.equal(
    url.searchParams.get('hourly'),
    'precipitation,precipitation_probability'
  );
  assert.equal(url.searchParams.get('past_days'), '1');
  assert.equal(url.searchParams.get('forecast_days'), '2');
  assert.equal(url.searchParams.get('timezone'), 'Asia/Kolkata');
});

test('parseHotspotRainResponse computes rainLast1h, rainLast3h, rainNext2h, and rainChanceNext2h for single and multi cell responses', () => {
  const nowMs = new Date('2026-11-27T14:20:00+05:30').getTime();
  assert.equal(formatKolkataHourKey(nowMs), '2026-11-27T14:00');

  const cells = [
    { cellKey: '12.90,77.60', lat: 12.9, lng: 77.6 },
    { cellKey: '12.95,77.65', lat: 12.95, lng: 77.65 },
  ];

  const multiPayload = [
    {
      hourly: {
        time: [
          '2026-11-27T12:00',
          '2026-11-27T13:00',
          '2026-11-27T14:00',
          '2026-11-27T15:00',
          '2026-11-27T16:00',
        ],
        precipitation: [4.5, 6.0, 2.0, 1.5, 3.0],
        precipitation_probability: [40, 50, 60, 75, 85],
      },
    },
    {
      hourly: {
        time: [
          '2026-11-27T12:00',
          '2026-11-27T13:00',
          '2026-11-27T14:00',
          '2026-11-27T15:00',
          '2026-11-27T16:00',
        ],
        precipitation: [0, 0, 0, 2.1, 1.4],
        precipitation_probability: [10, 10, 20, 65, 55],
      },
    },
  ];

  const parsedMulti = parseHotspotRainResponse(multiPayload, cells, nowMs);
  assert.equal(parsedMulti['12.90,77.60'].rainLast1h, 2.0);
  assert.equal(parsedMulti['12.90,77.60'].rainLast3h, 12.5); // 2.0 + 6.0 + 4.5
  assert.equal(parsedMulti['12.90,77.60'].rainNext2h, 4.5); // 1.5 + 3.0
  assert.equal(parsedMulti['12.90,77.60'].rainChanceNext2h, 85);

  assert.equal(parsedMulti['12.95,77.65'].rainLast1h, 0);
  assert.equal(parsedMulti['12.95,77.65'].rainLast3h, 0);
  assert.equal(parsedMulti['12.95,77.65'].rainNext2h, 3.5);
  assert.equal(parsedMulti['12.95,77.65'].rainChanceNext2h, 65);

  // Single-location object response
  const parsedSingle = parseHotspotRainResponse(
    multiPayload[0],
    [cells[0]],
    nowMs
  );
  assert.equal(parsedSingle['12.90,77.60'].rainLast3h, 12.5);
});
