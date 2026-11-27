import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoadReport,
  formatReportAge,
  formatReportRemaining,
  formatStoppedDuration,
  getExpiryMs,
  isReportActive,
} from './reports';

test('getExpiryMs returns exact TTLs for all road report reasons', () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  assert.equal(getExpiryMs('waterlogging'), 3 * HOUR);
  assert.equal(getExpiryMs('heavy_traffic'), 45 * MIN);
  assert.equal(getExpiryMs('accident'), 2 * HOUR);
  assert.equal(getExpiryMs('vip_movement'), 30 * MIN);
  assert.equal(getExpiryMs('bad_road'), 7 * DAY);
});

test('isReportActive checks expiry timestamp strictly against now', () => {
  const report: RoadReport = {
    id: 'r1',
    reason: 'waterlogging',
    lat: 12.97,
    lng: 77.6,
    accuracy: 15,
    createdAt: 1000,
    expiresAt: 5000,
    stoppedForMs: 135_000,
    nearestHotspotId: 'silk-board-junction',
    source: 'stop_prompt',
  };

  assert.equal(isReportActive(report, 4999), true);
  assert.equal(isReportActive(report, 5000), false);
  assert.equal(isReportActive(report, 6000), false);
  assert.equal(isReportActive(null, 1000), false);
});

test('formatReportAge and formatReportRemaining format human durations cleanly', () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const base = 1_700_000_000_000;

  assert.equal(formatReportAge(base, base + 20_000), 'just now');
  assert.equal(formatReportAge(base, base + 12 * MIN), '12 min ago');
  assert.equal(formatReportAge(base, base + 75 * MIN), '1 h 15 min ago');

  assert.equal(formatReportRemaining(base + 2 * HOUR + 48 * MIN, base), 'Expires in 2 h 48 min');
  assert.equal(formatReportRemaining(base + 30 * MIN, base), 'Expires in 30 min');
  assert.equal(formatReportRemaining(base - 1000, base), 'Expired');

  assert.equal(formatStoppedDuration(35_000), '35 s');
  assert.equal(formatStoppedDuration(180_000), '3 min');
  assert.equal(formatStoppedDuration(null), '—');
});
