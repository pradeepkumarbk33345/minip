import { COMBINED_RISK_CONFIG, RiskLevel } from '../config/combinedRiskConfig';
import { AssessedHotspot } from './floodRisk';
import { calculateDistanceMeters, isValidCoordinate } from './geolocation';
import { RoadReport, isReportActive } from './reports';
import { RouteOption } from './routing';
import { LocalityWeather } from './weather';

export interface CombinedRiskPoint {
  id: string;
  lat: number;
  lng: number;
  level: RiskLevel;
  reasons: string[];
  factorTypes: string[] /* e.g. ['hotspot', 'report', 'rain'] */;
  sourceIds: string[];
  isApproximate: boolean;
  primaryIcon: 'water' | 'accident' | 'traffic' | 'road' | 'vip' | 'clear';
}

export function rankRiskLevel(level: RiskLevel): number {
  switch (level) {
    case 'GREEN':
      return 0;
    case 'YELLOW':
      return 1;
    case 'RED':
      return 2;
  }
}

export function combineRiskLevels(
  levels: readonly RiskLevel[],
  yellowCountFromDifferentSources: number = 0
): RiskLevel {
  if (levels.includes('RED')) {
    return 'RED';
  }
  if (
    yellowCountFromDifferentSources >= COMBINED_RISK_CONFIG.yellowEscalationThreshold ||
    levels.filter((l) => l === 'YELLOW').length >= COMBINED_RISK_CONFIG.yellowEscalationThreshold
  ) {
    return 'RED';
  }
  if (levels.includes('YELLOW')) {
    return 'YELLOW';
  }
  return 'GREEN';
}

/**
 * Maps an assessed flood hotspot to its individual risk level and reason.
 */
export function assessHotspotFactor(assessed: AssessedHotspot): {
  level: RiskLevel;
  reason: string;
} {
  const { risk, delayRangeLabel } = assessed;
  if (risk === 'severe' || risk === 'high') {
    return {
      level: 'RED',
      reason: `${assessed.hotspot.name} (${risk} risk, ${delayRangeLabel})`,
    };
  }
  if (risk === 'moderate' || risk === 'low' || risk === 'watch') {
    return {
      level: 'YELLOW',
      reason: `${assessed.hotspot.name} (${risk === 'watch' ? 'rain expected' : `${risk} risk`})`,
    };
  }
  return {
    level: 'GREEN',
    reason: `${assessed.hotspot.name} clear`,
  };
}

/**
 * Maps a road report to its risk level and reason (if active).
 */
export function assessReportFactor(
  report: RoadReport,
  nowMs: number = Date.now()
): { level: RiskLevel; reason: string; factorType: string } | null {
  if (!isReportActive(report, nowMs)) return null;

  switch (report.reason) {
    case 'accident':
    case 'waterlogging':
      return {
        level: 'RED',
        reason: `${report.reason === 'accident' ? 'Accident reported' : 'Waterlogging reported'}`,
        factorType: 'report',
      };
    case 'heavy_traffic':
    case 'vip_movement':
    case 'bad_road':
      return {
        level: 'YELLOW',
        reason:
          report.reason === 'heavy_traffic'
            ? 'Heavy traffic reported'
            : report.reason === 'vip_movement'
              ? 'VIP movement reported'
              : 'Bad road condition reported',
        factorType: 'report',
      };
  }
}

/**
 * Maps locality weather rain intensity to a risk level.
 * Rule: Rain alone is never RED (heavy rain with no hotspot nearby is YELLOW).
 */
export function assessRainFactor(weather: LocalityWeather): {
  level: RiskLevel;
  reason: string;
} {
  const rain = weather.rainNowMm ?? weather.rainPast3hMm ?? 0;
  const code = weather.weatherCode ?? 0;
  if (rain >= 10 || (code >= 50 && code <= 67)) {
    return {
      level: 'YELLOW',
      reason: `Heavy rain near ${weather.locality.name} (${rain.toFixed(1)} mm/h)`,
    };
  }
  if (rain >= 2) {
    return {
      level: 'YELLOW',
      reason: `Moderate rain near ${weather.locality.name} (${rain.toFixed(1)} mm/h)`,
    };
  }
  return {
    level: 'GREEN',
    reason: `Clear weather near ${weather.locality.name}`,
  };
}

/**
 * Merges assessed hotspots, active road reports, and locality weather into combined risk points
 * within 300 meters of each other.
 */
export function buildRiskPoints(
  assessedHotspots: readonly AssessedHotspot[],
  reports: readonly RoadReport[],
  weather: readonly LocalityWeather[],
  nowMs: number = Date.now()
): CombinedRiskPoint[] {
  interface RawFactor {
    lat: number;
    lng: number;
    level: RiskLevel;
    reason: string;
    factorType: string;
    sourceId: string;
    isApproximate: boolean;
    icon: 'water' | 'accident' | 'traffic' | 'road' | 'vip' | 'clear';
  }

  const factors: RawFactor[] = [];

  for (const assessed of assessedHotspots) {
    const { level, reason } = assessHotspotFactor(assessed);
    factors.push({
      lat: assessed.hotspot.lat,
      lng: assessed.hotspot.lng,
      level,
      reason,
      factorType: 'hotspot',
      sourceId: assessed.hotspot.id,
      isApproximate: assessed.isApproximate,
      icon: 'water',
    });
  }

  for (const report of reports) {
    const rep = assessReportFactor(report, nowMs);
    if (!rep) continue;
    let icon: 'water' | 'accident' | 'traffic' | 'road' | 'vip' = 'water';
    if (report.reason === 'accident') icon = 'accident';
    else if (report.reason === 'heavy_traffic') icon = 'traffic';
    else if (report.reason === 'vip_movement') icon = 'vip';
    else if (report.reason === 'bad_road') icon = 'road';

    factors.push({
      lat: report.lat,
      lng: report.lng,
      level: rep.level,
      reason: rep.reason,
      factorType: 'report',
      sourceId: report.id,
      isApproximate: report.accuracy > 50,
      icon,
    });
  }

  for (const w of weather) {
    const rf = assessRainFactor(w);
    if (rf.level === 'GREEN') continue;
    factors.push({
      lat: w.locality.lat,
      lng: w.locality.lng,
      level: rf.level,
      reason: rf.reason,
      factorType: 'rain',
      sourceId: w.locality.id,
      isApproximate: false,
      icon: 'water',
    });
  }

  // Cluster factors within mergeRadiusMeters (300m)
  const clusters: {
    latSum: number;
    lngSum: number;
    count: number;
    factors: RawFactor[];
  }[] = [];

  for (const f of factors) {
    let placed = false;
    for (const c of clusters) {
      const center = { lat: c.latSum / c.count, lng: c.lngSum / c.count };
      if (calculateDistanceMeters(center, { lat: f.lat, lng: f.lng }) <= COMBINED_RISK_CONFIG.mergeRadiusMeters) {
        c.latSum += f.lat;
        c.lngSum += f.lng;
        c.count += 1;
        c.factors.push(f);
        placed = true;
        break;
      }
    }
    if (!placed) {
      clusters.push({
        latSum: f.lat,
        lngSum: f.lng,
        count: 1,
        factors: [f],
      });
    }
  }

  return clusters.map((c, idx) => {
    const lat = c.latSum / c.count;
    const lng = c.lngSum / c.count;
    const levels = c.factors.map((f) => f.level);
    const sourceTypes = new Set(c.factors.map((f) => f.factorType));
    const level = combineRiskLevels(levels, sourceTypes.size);
    const reasons = c.factors.map((f) => f.reason);
    const factorTypes = Array.from(sourceTypes);
    const sourceIds = c.factors.map((f) => f.sourceId);
    const isApproximate = c.factors.some((f) => f.isApproximate);

    // Pick primary icon (RED/accident > RED/waterlogging > YELLOW/traffic > YELLOW/rain)
    let primaryIcon: CombinedRiskPoint['primaryIcon'] = 'clear';
    const hasAccident = c.factors.some((f) => f.icon === 'accident');
    const hasWater = c.factors.some((f) => f.icon === 'water');
    const hasTraffic = c.factors.some((f) => f.icon === 'traffic');
    const hasVip = c.factors.some((f) => f.icon === 'vip');
    const hasRoad = c.factors.some((f) => f.icon === 'road');

    if (hasAccident) primaryIcon = 'accident';
    else if (hasWater) primaryIcon = 'water';
    else if (hasTraffic) primaryIcon = 'traffic';
    else if (hasVip) primaryIcon = 'vip';
    else if (hasRoad) primaryIcon = 'road';

    return {
      id: `risk-pt-${idx}-${Math.round(lat * 1000)}`,
      lat,
      lng,
      level,
      reasons,
      factorTypes,
      sourceIds,
      isApproximate,
      primaryIcon,
    };
  });
}

/**
 * Determines route level based on matched risk points, stretches, and delay minutes.
 */
export function getRouteLevel(
  routeAssessment: {
    delayMinMinutes: number;
    delayMaxMinutes: number;
    matchedHotspots: readonly { assessed: AssessedHotspot }[];
    riskyStretches: readonly { risk: string }[];
  },
  routeReports: readonly RoadReport[] = [],
  nowMs: number = Date.now()
): RiskLevel {
  const activeReports = routeReports.filter((r) => isReportActive(r, nowMs));
  const hasRedReport = activeReports.some((r) => r.reason === 'accident' || r.reason === 'waterlogging');
  const hasYellowReport = activeReports.some((r) => r.reason === 'heavy_traffic' || r.reason === 'vip_movement' || r.reason === 'bad_road');

  if (
    routeAssessment.delayMaxMinutes >= COMBINED_RISK_CONFIG.routeDelayThresholds.redMin ||
    routeAssessment.matchedHotspots.some((m) => m.assessed.risk === 'severe' || m.assessed.risk === 'high') ||
    routeAssessment.riskyStretches.some((s) => s.risk === 'severe' || s.risk === 'high') ||
    hasRedReport
  ) {
    return 'RED';
  }

  if (
    routeAssessment.delayMaxMinutes >= COMBINED_RISK_CONFIG.routeDelayThresholds.yellowMin ||
    routeAssessment.matchedHotspots.length > 0 ||
    routeAssessment.riskyStretches.length > 0 ||
    hasYellowReport
  ) {
    return 'YELLOW';
  }

  return 'GREEN';
}

/**
 * Computes the surroundings level within 1km of the user's live position.
 */
export function getSurroundingsLevel(
  userPos: { lat: number; lng: number } | null | undefined,
  riskPoints: readonly CombinedRiskPoint[]
): { level: RiskLevel; topReason: string | null } {
  if (!userPos || !isValidCoordinate(userPos.lat, userPos.lng) || riskPoints.length === 0) {
    return { level: 'GREEN', topReason: 'Clear nearby' };
  }

  let worstLevel: RiskLevel = 'GREEN';
  let topReason: string | null = null;

  for (const pt of riskPoints) {
    const dist = calculateDistanceMeters(userPos, pt);
    if (dist <= 1000) {
      if (rankRiskLevel(pt.level) > rankRiskLevel(worstLevel)) {
        worstLevel = pt.level;
        topReason = pt.reasons[0] ?? null;
      }
    }
  }

  return { level: worstLevel, topReason };
}
