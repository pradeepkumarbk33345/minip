import test from 'node:test';
import assert from 'node:assert';
import {
  calculateFeedbackWeight,
  calculateTimeDecay,
  computeHotspotCommunityState,
  FeedbackItem,
} from './hotspotFeedback';

test('calculateFeedbackWeight enforces rain rules and fixed claims', () => {
  assert.equal(calculateFeedbackWeight('still_floods', 6.0), 1.0);
  assert.equal(calculateFeedbackWeight('clear_now', 5.0), 1.0);
  assert.equal(calculateFeedbackWeight('still_floods', 2.0), 0.5);
  assert.equal(calculateFeedbackWeight('still_floods', 0.2), 0);
  assert.equal(calculateFeedbackWeight('fixed_claim', 0.0), 0.5);
});

test('calculateTimeDecay halves every 90 days', () => {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  assert.equal(calculateTimeDecay(now, now), 1.0);
  assert.equal(calculateTimeDecay(now - 90 * dayMs, now), 0.5);
});

test('computeHotspotCommunityState handles confirmed, improving, and dormant transitions', () => {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const confirmedItems: FeedbackItem[] = [
    {
      id: '1',
      hotspotId: 'spot-1',
      deviceHash: 'dev-1',
      type: 'still_floods',
      rainLast3h: 6.0,
      createdAt: now - dayMs,
      distanceMeters: 50,
    },
    {
      id: '2',
      hotspotId: 'spot-1',
      deviceHash: 'dev-2',
      type: 'still_floods',
      rainLast3h: 6.0,
      createdAt: now - 2 * dayMs,
      distanceMeters: 80,
    },
  ];

  const state1 = computeHotspotCommunityState('spot-1', confirmedItems, false, now);
  assert.equal(state1.status, 'confirmed');

  // Improving items: 3 distinct devices, 2 distinct rain days, score <= -3
  const improvingItems: FeedbackItem[] = [
    { id: 'c1', hotspotId: 'spot-2', deviceHash: 'd1', type: 'clear_now', rainLast3h: 6.0, createdAt: now - 1 * dayMs, distanceMeters: 20 },
    { id: 'c2', hotspotId: 'spot-2', deviceHash: 'd1', type: 'clear_now', rainLast3h: 6.0, createdAt: now - 2 * dayMs, distanceMeters: 20 },
    { id: 'c3', hotspotId: 'spot-2', deviceHash: 'd2', type: 'clear_now', rainLast3h: 6.0, createdAt: now - 1 * dayMs, distanceMeters: 20 },
    { id: 'c4', hotspotId: 'spot-2', deviceHash: 'd3', type: 'clear_now', rainLast3h: 6.0, createdAt: now - 2 * dayMs, distanceMeters: 20 },
  ];

  const stateImproving = computeHotspotCommunityState('spot-2', improvingItems, false, now);
  assert.equal(stateImproving.status, 'improving');
  assert.equal(stateImproving.susceptibilityDelta, -1);
});
