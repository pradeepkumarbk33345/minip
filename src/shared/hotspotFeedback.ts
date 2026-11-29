import { COMMUNITY_CONFIG } from './communityConfig';

export type FeedbackType = 'still_floods' | 'clear_now' | 'fixed_claim';
export type HotspotCommunityStatus = 'confirmed' | 'normal' | 'improving' | 'dormant';

export interface FeedbackItem {
  id: string;
  hotspotId: string;
  deviceHash: string;
  type: FeedbackType;
  rainLast3h: number;
  createdAt: number; // timestamp ms
  distanceMeters: number;
  lat?: number;
  lng?: number;
  demo?: boolean;
}

export interface HotspotCommunityMetrics {
  hotspotId: string;
  status: HotspotCommunityStatus;
  susceptibilityDelta: number; // e.g. +1, 0, -1
  score: number;
  distinctDevices: number;
  distinctRainDays: number;
  lastFloodAt: number | null;
  lastClearAt: number | null;
  confirmedRecentCount: number;
}

/**
 * Calculates the trust weight of a feedback item based on real rain and feedback type.
 */
export function calculateFeedbackWeight(type: FeedbackType, rainLast3h: number): number {
  if (type === 'fixed_claim') {
    return COMMUNITY_CONFIG.fixedClaimWeight;
  }
  if (rainLast3h >= COMMUNITY_CONFIG.rainWeightThresholds.heavyMm) {
    return COMMUNITY_CONFIG.heavyRainWeight;
  }
  if (rainLast3h >= COMMUNITY_CONFIG.rainWeightThresholds.lightMm) {
    return COMMUNITY_CONFIG.lightRainWeight;
  }
  // Dry day observation has 0 weight for clear_now / still_floods
  return COMMUNITY_CONFIG.dryRainWeight;
}

/**
 * Calculates time decay factor (halves every 90 days).
 */
export function calculateTimeDecay(createdAtMs: number, nowMs: number = Date.now()): number {
  const ageDays = Math.max(0, (nowMs - createdAtMs) / (1000 * 60 * 60 * 24));
  return Math.pow(0.5, ageDays / COMMUNITY_CONFIG.decayHalfLifeDays);
}

/**
 * Checks if a day is considered a "rain day" (>= 0.5 mm in last 3h).
 */
export function isRainDay(rainLast3h: number): boolean {
  return rainLast3h >= COMMUNITY_CONFIG.rainWeightThresholds.lightMm;
}

/**
 * Computes aggregate metrics and status for a hotspot given its feedback items.
 */
export function computeHotspotCommunityState(
  hotspotId: string,
  feedbackList: readonly FeedbackItem[],
  isSeverelyVulnerable: boolean,
  nowMs: number = Date.now()
): HotspotCommunityMetrics {
  const activeFeedback = feedbackList.filter((f) => f.hotspotId === hotspotId);

  let score = 0;
  const deviceIds = new Set<string>();
  const rainDayDeviceSet = new Set<string>(); // to count distinct rain days with verified feedback
  let lastFloodAt: number | null = null;
  let lastClearAt: number | null = null;
  let recentStillFloodsRainDevices = new Set<string>();
  let totalStillFloodsRainDays = 0;
  let recentRainDaysSet = new Set<string>();

  const thirtyDaysMs = COMMUNITY_CONFIG.statusThresholds.confirmedWindowDays * 24 * 60 * 60 * 1000;
  const twelveMonthsMs = COMMUNITY_CONFIG.statusThresholds.dormantNoFloodMonths * 30 * 24 * 60 * 60 * 1000;

  for (const f of activeFeedback) {
    const weight = calculateFeedbackWeight(f.type, f.rainLast3h);
    if (weight <= 0) continue; // ignore zero weight observations (dry days)

    const decay = calculateTimeDecay(f.createdAt, nowMs);
    const effectiveWeight = weight * decay;

    deviceIds.add(f.deviceHash);

    const isRain = isRainDay(f.rainLast3h);
    const dayKey = new Date(f.createdAt).toISOString().slice(0, 10);

    if (f.type === 'still_floods') {
      score += effectiveWeight;
      if (lastFloodAt === null || f.createdAt > lastFloodAt) {
        lastFloodAt = f.createdAt;
      }
      if (isRain) {
        totalStillFloodsRainDays++;
        if (nowMs - f.createdAt <= thirtyDaysMs) {
          recentStillFloodsRainDevices.add(f.deviceHash);
        }
      }
    } else if (f.type === 'clear_now') {
      score -= effectiveWeight;
      if (lastClearAt === null || f.createdAt > lastClearAt) {
        lastClearAt = f.createdAt;
      }
    } else if (f.type === 'fixed_claim') {
      score -= effectiveWeight; // fixed claim acts similarly to clear
    }

    if (isRain) {
      recentRainDaysSet.add(dayKey);
      rainDayDeviceSet.add(`${dayKey}:${f.deviceHash}`);
    }
  }

  const distinctDevices = deviceIds.size;
  const distinctRainDays = recentRainDaysSet.size;

  // Recovery check: any >= 2 verified still_floods from distinct devices during rain in last 30 days
  const hasRecovery = recentStillFloodsRainDevices.size >= COMMUNITY_CONFIG.statusThresholds.confirmedMinStillFloodsRainDays;

  let status: HotspotCommunityStatus = 'normal';
  let susceptibilityDelta = 0;

  if (hasRecovery) {
    status = 'confirmed';
    susceptibilityDelta = 1;
  } else if (
    score <= COMMUNITY_CONFIG.statusThresholds.dormantMaxScore &&
    distinctDevices >= COMMUNITY_CONFIG.statusThresholds.dormantMinDevices &&
    distinctRainDays >= COMMUNITY_CONFIG.statusThresholds.dormantMinRainDays &&
    (lastFloodAt === null || nowMs - lastFloodAt > twelveMonthsMs)
  ) {
    status = 'dormant';
    susceptibilityDelta = -1;
  } else if (
    score <= COMMUNITY_CONFIG.statusThresholds.improvingMaxScore &&
    distinctDevices >= COMMUNITY_CONFIG.statusThresholds.improvingMinDevices &&
    distinctRainDays >= COMMUNITY_CONFIG.statusThresholds.improvingMinRainDays
  ) {
    status = 'improving';
    susceptibilityDelta = -1;
  } else if (lastFloodAt && nowMs - lastFloodAt <= thirtyDaysMs && recentStillFloodsRainDevices.size > 0) {
    status = 'confirmed';
    susceptibilityDelta = 1;
  }

  // Official hotspot floor rule: severely_vulnerable can drop at most to improving (-1 delta), never dormant
  if (isSeverelyVulnerable && status === 'dormant') {
    status = 'improving';
    susceptibilityDelta = -1;
  }

  return {
    hotspotId,
    status,
    susceptibilityDelta,
    score: Math.round(score * 100) / 100,
    distinctDevices,
    distinctRainDays,
    lastFloodAt,
    lastClearAt,
    confirmedRecentCount: recentStillFloodsRainDevices.size,
  };
}
