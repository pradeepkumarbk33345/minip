/**
 * Central configuration for FloodRoute Bengaluru.
 *
 * Every threshold, buffer, speed factor, and ranking weight lives here with its
 * urban-hydrology / traffic rationale so assumptions can be reviewed and tuned
 * transparently.
 *
 * IMPORTANT DISCLOSURE:
 * There is no live flood sensor or live traffic feed. All delay estimates are
 * heuristic rules derived from historical waterlogging hotspots and Open-Meteo
 * model rainfall. User-submitted stop durations (`stoppedForMs`) are saved
 * locally to calibrate these assumptions over time.
 */

export type Susceptibility = 'very_high' | 'high' | 'medium';

export type RainLevel = 'heavy' | 'moderate' | 'light' | 'expected' | 'none';

export type HotspotRiskLevel =
  | 'inactive'
  | 'watch'
  | 'low'
  | 'moderate'
  | 'high'
  | 'severe';

export type ActiveHotspotRiskLevel = 'moderate' | 'high' | 'severe';

export type RouteFloodSeverityLabel = 'Low' | 'Moderate' | 'High' | 'Severe';

export const FLOOD_RISK_CONFIG = {
  /** Valid Bengaluru bounding box; points outside this box are skipped on load. */
  bengaluruBounds: {
    minLat: 12.70,
    maxLat: 13.25,
    minLng: 77.35,
    maxLng: 77.85,
  },

  /** Location error (m) assigned to exact OSM Nominatim geocoded hotspots. */
  geocodedErrorMeters: 150,

  /** Fallback error (m) when an approximate hotspot lacks `est_error_m`. */
  defaultApproximateErrorMeters: 1500,

  weather: {
    /** Snap hotspot coordinates to 0.05° (~5.5 km) cells to avoid duplicate Open-Meteo calls. */
    gridStepDeg: 0.05,
    /** Refresh Open-Meteo hotspot rainfall every 30 minutes while tab is active. */
    refreshIntervalMs: 30 * 60 * 1000,
    /** Include yesterday's hourly history so the 3 h lookback window is always complete. */
    pastDays: 1,
    /** Include 2 forecast days so the next-2h forecast window is always available around midnight. */
    forecastDays: 2,
  },

  rainThresholds: {
    /** Heavy rain: intense 1 h downpour (>= 7.6 mm, IMD heavy) or 15 mm accumulated over 3 h. */
    heavy: { last1hMm: 7.6, last3hMm: 15 },
    /** Moderate rain: steady 1 h rain (>= 2.5 mm) or 5 mm over 3 h causing drain surcharge. */
    moderate: { last1hMm: 2.5, last3hMm: 5 },
    /** Light / lingering runoff: >= 0.5 mm in 3 h (waterlogging persists after rain stops). */
    light: { last3hMm: 0.5 },
    /** Expected rain: dry right now, but >= 2.5 mm forecast in next 2 h with >= 60% probability. */
    expected: { next2hMm: 2.5, chanceNext2hPct: 60 },
  },

  /** Ordered progression of hotspot risk tiers from lowest to highest. */
  riskOrder: ['inactive', 'watch', 'low', 'moderate', 'high', 'severe'] as readonly HotspotRiskLevel[],

  /** Active risks trigger route exposure, risky stretches, and travel delay estimates. */
  activeRiskLevels: ['moderate', 'high', 'severe'] as readonly ActiveHotspotRiskLevel[],

  /** Matrix mapping (rain level x historical susceptibility) -> hotspot risk tier. */
  riskMatrix: {
    heavy: { very_high: 'severe', high: 'severe', medium: 'high' },
    moderate: { very_high: 'high', high: 'high', medium: 'moderate' },
    light: { very_high: 'moderate', high: 'low', medium: 'low' },
    expected: { very_high: 'watch', high: 'watch', medium: 'watch' },
    none: { very_high: 'inactive', high: 'inactive', medium: 'inactive' },
  } as const satisfies Record<RainLevel, Record<Susceptibility, HotspotRiskLevel>>,

  reports: {
    /** Radius (m) within which an active crowd-sourced waterlogging report overrides hotspot risk. */
    matchRadiusMeters: 300,
    /** Minimum risk assigned when confirmed by a nearby active waterlogging report. */
    minOverrideRisk: 'high' as HotspotRiskLevel,
  },

  routeBuffersMeters: {
    /** Exact intersection/underpass buffer (m) around a route polyline. */
    geocoded: 200,
    /** Road-matched hotspot without road geometry uses a tighter 100 m buffer. */
    roadMatched: 100,
    /** Wider buffer (m) for road-corridor hotspots spanning an arterial stretch. */
    corridor: 400,
    /** Upper cap (m) on approximate landmark uncertainty buffers so routes aren't over-flagged. */
    approximateMax: 1000,
  },

  /** Geometry-aware matching when a hotspot has a road polyline geometry. */
  roadGeometryOverlap: {
    /** Maximum distance (m) from a route to the road line to count as traveling along it. */
    maxDistanceMeters: 25,
    /** Minimum route distance (m) along the road line to count as exposed. Avoids junction cross-traffic. */
    minOverlapMeters: 60,
  },

  /** Speed fraction retained on flagged road stretches (normalSpeed = route distance / OSRM duration). */
  stretchSpeedFactors: {
    moderate: 0.6,
    high: 0.35,
    severe: 0.15,
  } as const satisfies Record<ActiveHotspotRiskLevel, number>,

  /** Fixed queue / bottleneck delay (minutes) added per matched active hotspot. */
  fixedBottleneckDelayMinutes: {
    moderate: 2,
    high: 5,
    severe: 12,
  } as const satisfies Record<ActiveHotspotRiskLevel, number>,

  /** Approximate hotspots draw no road stretch and contribute half weight/delay to avoid false alarms. */
  approximateDelayMultiplier: 0.5,

  /** Uncertainty band around expected delay so estimates are shown honestly as a range. */
  delayRangeMultipliers: {
    low: 0.6,
    high: 1.4,
  },

  /** Route flood-score weights (summed per matched active hotspot and capped at 100). */
  floodScoreWeights: {
    moderate: 15,
    high: 30,
    severe: 50,
  } as const satisfies Record<ActiveHotspotRiskLevel, number>,

  maxFloodScore: 100,

  /** Score thresholds mapping 0–100 route flood score to severity labels. */
  floodScoreLabels: {
    moderateMin: 15,
    highMin: 40,
    severeMin: 70,
  },

  /** Extra penalty (minutes per severe hotspot) added when picking the "Best now" route. */
  bestNowSeverePenaltyMinutes: 10,

  simulation: {
    /** Radius (m) applied when rain simulation targets a clicked point on the map. */
    radiusMeters: 3000,
    /** Presets represent simulated 3 h rainfall accumulation (mm) for demo mode. */
    presets: {
      off: { label: 'Off', rainLast3hMm: 0, rainLast1hMm: 0 },
      light: { label: 'Light (2 mm in 3 h)', rainLast3hMm: 2, rainLast1hMm: 1 },
      moderate: { label: 'Moderate (8 mm in 3 h)', rainLast3hMm: 8, rainLast1hMm: 3.5 },
      heavy: { label: 'Heavy (25 mm in 3 h)', rainLast3hMm: 25, rainLast1hMm: 11 },
    },
  },
} as const;

export type RainSimulationPreset = keyof typeof FLOOD_RISK_CONFIG.simulation.presets;
