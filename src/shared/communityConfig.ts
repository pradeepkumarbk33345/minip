export const COMMUNITY_CONFIG = {
  // Abuse limits
  maxDistanceMeters: 300,
  maxAccuracyMeters: 100,
  voteWindowHours: 12,
  rateLimitMaxPostsPerHour: 20,

  // Rain weight thresholds (last 3 hours rainfall in mm)
  rainWeightThresholds: {
    heavyMm: 5.0, // Weight 1.0
    lightMm: 0.5, // Weight 0.5
    dryMm: 0.5,   // Below this is dry (weight 0)
  },
  heavyRainWeight: 1.0,
  lightRainWeight: 0.5,
  dryRainWeight: 0,
  fixedClaimWeight: 0.5,

  // Time decay half-life in days
  decayHalfLifeDays: 90,

  // Status transition thresholds
  statusThresholds: {
    confirmedMinStillFloodsRainDays: 2,
    confirmedWindowDays: 30,
    improvingMaxScore: -3,
    improvingMinDevices: 3,
    improvingMinRainDays: 2,
    dormantMaxScore: -6,
    dormantMinDevices: 5,
    dormantMinRainDays: 3,
    dormantNoFloodMonths: 12,
  },

  // New community hotspot creation criteria
  newHotspot: {
    radiusMeters: 200,
    minDistinctDevices: 3,
    minDistinctRainDays: 2,
    withinMonths: 12,
  },
} as const;
