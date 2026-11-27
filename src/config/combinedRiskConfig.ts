/**
 * Combined Risk Configuration for FloodRoute Bengaluru.
 * Maps raw weather, historical flood hotspots, and crowd-sourced road reports
 * into a unified traffic-light risk system (Green, Yellow, Red).
 */

export type RiskLevel = 'GREEN' | 'YELLOW' | 'RED';

export interface CombinedRiskColorMeta {
  level: RiskLevel;
  label: string;
  badgeBg: string;
  badgeText: string;
  dotColor: string;
  hex: string;
}

export const COMBINED_RISK_COLORS: Record<RiskLevel, CombinedRiskColorMeta> = {
  GREEN: {
    level: 'GREEN',
    label: 'Clear',
    badgeBg: 'bg-emerald-100',
    badgeText: 'text-emerald-800',
    dotColor: 'bg-emerald-600',
    hex: '#16a34a',
  },
  YELLOW: {
    level: 'YELLOW',
    label: 'Caution',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-900',
    dotColor: 'bg-amber-500',
    hex: '#eab308',
  },
  RED: {
    level: 'RED',
    label: 'High risk',
    badgeBg: 'bg-red-100',
    badgeText: 'text-red-900',
    dotColor: 'bg-red-600',
    hex: '#dc2626',
  },
};

export const COMBINED_RISK_CONFIG = {
  /** Distance threshold (meters) within which separate factors merge into one combined risk point. */
  mergeRadiusMeters: 300,

  /** Distance threshold (meters) for road reports affecting route delay calculations. */
  routeReportBufferMeters: 100,

  /** Number of distinct YELLOW factors from different sources required to escalate a location to RED. */
  yellowEscalationThreshold: 3,

  /** Additional delay minutes added to routes when specific road reports are within range. */
  reportDelayMinutes: {
    accident: 10,
    waterlogging: 15,
    heavy_traffic: 5,
    vip_movement: 5,
    bad_road: 2,
  },

  /** Route overall risk delay thresholds (minutes). */
  routeDelayThresholds: {
    yellowMin: 5,
    redMin: 15,
  },

  /** Minimum zoom level at which GREEN (clear/inactive) points are displayed. */
  greenPointMinZoom: 14,
} as const;
