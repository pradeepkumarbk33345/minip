import {
  ActiveHotspotRiskLevel,
  FLOOD_RISK_CONFIG,
  HotspotRiskLevel,
  RainLevel,
  RainSimulationPreset,
  RouteFloodSeverityLabel,
} from '../config/floodRiskConfig';
import {
  distanceToPolylineMeters,
  nearestPolylinePointInfo,
  segmentLengthMeters,
  segmentMidpoint,
} from './geo';
import { calculateDistanceMeters, isValidCoordinate } from './geolocation';
import { HotspotRainMetrics } from './hotspotRain';
import { Hotspot } from './hotspots';
import { RoadReport, isReportActive } from './reports';
import { RouteOption } from './routing';

export interface RainSimulationState {
  preset: RainSimulationPreset;
  scope: 'all' | 'point';
  center: { lat: number; lng: number } | null;
}

export const DEFAULT_RAIN_SIMULATION: RainSimulationState = {
  preset: 'off',
  scope: 'all',
  center: null,
};

export interface AssessedHotspot {
  hotspot: Hotspot;
  risk: HotspotRiskLevel;
  rainLevel: RainLevel;
  rain: HotspotRainMetrics;
  isActive: boolean;
  isApproximate: boolean;
  confirmedByReport: boolean;
  isSimulated: boolean;
  reasons: string[];
  /** Individual bottleneck expected delay (minutes), halved for approximate hotspots. */
  expectedBottleneckMinutes: number;
  delayRangeLabel: string;
}

export interface RouteMatchedHotspot {
  assessed: AssessedHotspot;
  nearestIndex: number;
  distanceMeters: number;
  bufferMeters: number;
  expectedDelayMinutes: number;
  delayRangeLabel: string;
}

export interface RiskyRouteStretch {
  hotspotIds: string[];
  hotspotNames: string[];
  risk: ActiveHotspotRiskLevel;
  lengthMeters: number;
  coordinates: [number, number][];
  delayRangeLabel: string;
}

export interface RouteFloodAssessment {
  routeId: string;
  floodScore: number;
  floodScoreLabel: RouteFloodSeverityLabel;
  expectedDelayMinutes: number;
  delayMinMinutes: number;
  delayMaxMinutes: number;
  delayRangeLabel: string;
  adjustedDurationSeconds: number;
  adjustedEtaRangeLabel: string;
  matchedHotspots: RouteMatchedHotspot[];
  riskyStretches: RiskyRouteStretch[];
  severeHotspotCount: number;
  bestNowMetricMinutes: number;
}

export interface EnRouteFloodAlert {
  hotspotId: string;
  hotspotName: string;
  delayRangeLabel: string;
  message: string;
}

export function isRiskActive(
  risk: HotspotRiskLevel
): risk is ActiveHotspotRiskLevel {
  return risk === 'moderate' || risk === 'high' || risk === 'severe';
}

export function riskSeverityRank(risk: HotspotRiskLevel): number {
  return FLOOD_RISK_CONFIG.riskOrder.indexOf(risk);
}

export function classifyRainLevel(
  rain: Pick<
    HotspotRainMetrics,
    'rainLast1h' | 'rainLast3h' | 'rainNext2h' | 'rainChanceNext2h'
  >
): RainLevel {
  const { heavy, moderate, light, expected } = FLOOD_RISK_CONFIG.rainThresholds;
  const r1 = Math.max(0, rain.rainLast1h || 0);
  const r3 = Math.max(0, rain.rainLast3h || 0);
  const next2 = Math.max(0, rain.rainNext2h || 0);
  const chance2 = Math.max(0, rain.rainChanceNext2h || 0);

  if (r1 >= heavy.last1hMm || r3 >= heavy.last3hMm) {
    return 'heavy';
  }
  if (r1 >= moderate.last1hMm || r3 >= moderate.last3hMm) {
    return 'moderate';
  }
  if (r3 >= light.last3hMm) {
    return 'light';
  }
  if (next2 >= expected.next2hMm && chance2 >= expected.chanceNext2hPct) {
    return 'expected';
  }
  return 'none';
}

export function formatDelayRangeFromExpected(expectedMinutes: number): string {
  if (!Number.isFinite(expectedMinutes) || expectedMinutes <= 0) {
    return 'No delay';
  }
  const low = Math.round(
    expectedMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.low
  );
  const high = Math.round(
    expectedMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.high
  );
  if (high <= 0) {
    return 'No delay';
  }
  if (low === high) {
    return `+${high} min`;
  }
  return `+${low}–${high} min`;
}

function formatClockHHMM(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatAdjustedEtaRange(
  baseDurationSeconds: number,
  expectedDelayMinutes: number,
  nowMs: number = Date.now()
): string {
  if (!Number.isFinite(baseDurationSeconds) || baseDurationSeconds < 0) {
    return '—';
  }
  const baseMs = baseDurationSeconds * 1000;
  if (!Number.isFinite(expectedDelayMinutes) || expectedDelayMinutes <= 0) {
    return `ETA ${formatClockHHMM(nowMs + baseMs)}`;
  }
  const lowMin = Math.round(
    expectedDelayMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.low
  );
  const highMin = Math.round(
    expectedDelayMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.high
  );
  const minStr = formatClockHHMM(nowMs + baseMs + lowMin * 60_000);
  const maxStr = formatClockHHMM(nowMs + baseMs + highMin * 60_000);
  return minStr === maxStr ? `ETA ${minStr}` : `ETA ${minStr}–${maxStr}`;
}

export function classifyFloodScoreLabel(
  score: number
): RouteFloodSeverityLabel {
  const { moderateMin, highMin, severeMin } = FLOOD_RISK_CONFIG.floodScoreLabels;
  if (score >= severeMin) return 'Severe';
  if (score >= highMin) return 'High';
  if (score >= moderateMin) return 'Moderate';
  return 'Low';
}

export function isHotspotInSimulation(
  hotspot: Pick<Hotspot, 'lat' | 'lng'>,
  simulation: RainSimulationState
): boolean {
  if (simulation.preset === 'off') return false;
  if (simulation.scope === 'all') return true;
  if (!simulation.center || !isValidCoordinate(simulation.center.lat, simulation.center.lng)) {
    return false;
  }
  return (
    calculateDistanceMeters(hotspot, simulation.center) <=
    FLOOD_RISK_CONFIG.simulation.radiusMeters
  );
}

export function assessHotspotRisk(
  hotspot: Hotspot,
  liveRain: HotspotRainMetrics | null | undefined,
  activeReports: readonly RoadReport[],
  simulation: RainSimulationState = DEFAULT_RAIN_SIMULATION,
  nowMs: number = Date.now()
): AssessedHotspot {
  const simActive = isHotspotInSimulation(hotspot, simulation);
  const simPreset = FLOOD_RISK_CONFIG.simulation.presets[simulation.preset];

  const baseRain: HotspotRainMetrics = liveRain ?? {
    cellKey: '',
    rainLast1h: 0,
    rainLast3h: 0,
    rainNext2h: 0,
    rainChanceNext2h: 0,
  };

  const rain: HotspotRainMetrics = simActive
    ? {
        cellKey: baseRain.cellKey,
        rainLast1h: Math.max(baseRain.rainLast1h, simPreset.rainLast1hMm),
        rainLast3h: Math.max(baseRain.rainLast3h, simPreset.rainLast3hMm),
        rainNext2h: baseRain.rainNext2h,
        rainChanceNext2h: baseRain.rainChanceNext2h,
      }
    : baseRain;

  const rainLevel = classifyRainLevel(rain);
  let risk: HotspotRiskLevel =
    FLOOD_RISK_CONFIG.riskMatrix[rainLevel][hotspot.susceptibility];

  let confirmedByReport = false;
  for (const report of activeReports) {
    if (report.reason !== 'waterlogging') continue;
    if (!isReportActive(report, nowMs)) continue;
    const dist = calculateDistanceMeters(hotspot, report);
    if (dist <= FLOOD_RISK_CONFIG.reports.matchRadiusMeters) {
      confirmedByReport = true;
      break;
    }
  }

  if (confirmedByReport) {
    const currentIdx = riskSeverityRank(risk);
    const minIdx = riskSeverityRank(FLOOD_RISK_CONFIG.reports.minOverrideRisk);
    const raisedIdx = Math.min(
      FLOOD_RISK_CONFIG.riskOrder.length - 1,
      Math.max(minIdx, currentIdx + 1)
    );
    risk = FLOOD_RISK_CONFIG.riskOrder[raisedIdx];
  }

  const active = isRiskActive(risk);
  const isApproximate = hotspot.locationQuality === 'approximate';
  const expectedBottleneckMinutes = isRiskActive(risk)
    ? FLOOD_RISK_CONFIG.fixedBottleneckDelayMinutes[risk] *
      (isApproximate ? FLOOD_RISK_CONFIG.approximateDelayMultiplier : 1)
    : 0;

  const reasons: string[] = [];
  if (simActive) {
    reasons.push(`Simulated ${simPreset.rainLast3hMm} mm rain in last 3 h`);
  } else if (rain.rainLast3h >= FLOOD_RISK_CONFIG.rainThresholds.light.last3hMm) {
    reasons.push(`${rain.rainLast3h.toFixed(1)} mm rain in last 3 h`);
  } else if (rainLevel === 'expected') {
    reasons.push(
      `${rain.rainNext2h.toFixed(1)} mm expected next 2 h (${rain.rainChanceNext2h}%)`
    );
  }

  if (hotspot.susceptibility === 'very_high') {
    reasons.push('severely vulnerable');
  } else if (hotspot.susceptibility === 'high') {
    reasons.push('historically vulnerable');
  }

  if (hotspot.eventCount > 0) {
    reasons.push(
      hotspot.eventCount === 1
        ? '1 past flood'
        : `${hotspot.eventCount} past floods`
    );
  }
  if (confirmedByReport) {
    reasons.push('confirmed by a recent report');
  }

  return {
    hotspot,
    risk,
    rainLevel,
    rain,
    isActive: active,
    isApproximate,
    confirmedByReport,
    isSimulated: simActive,
    reasons,
    expectedBottleneckMinutes,
    delayRangeLabel: formatDelayRangeFromExpected(expectedBottleneckMinutes),
  };
}

export function assessAllHotspots(
  hotspots: readonly Hotspot[],
  rainByHotspotId: Readonly<Record<string, HotspotRainMetrics>>,
  activeReports: readonly RoadReport[],
  simulation: RainSimulationState = DEFAULT_RAIN_SIMULATION,
  nowMs: number = Date.now()
): AssessedHotspot[] {
  return hotspots.map((hotspot) =>
    assessHotspotRisk(
      hotspot,
      rainByHotspotId[hotspot.id],
      activeReports,
      simulation,
      nowMs
    )
  );
}

export function getRouteBufferMeters(hotspot: Hotspot): number {
  if (hotspot.isCorridor) {
    return FLOOD_RISK_CONFIG.routeBuffersMeters.corridor;
  }
  if (hotspot.locationQuality === 'road_matched') {
    return FLOOD_RISK_CONFIG.routeBuffersMeters.roadMatched;
  }
  if (hotspot.locationQuality === 'geocoded') {
    return FLOOD_RISK_CONFIG.routeBuffersMeters.geocoded;
  }
  return Math.min(
    hotspot.locationErrorM,
    FLOOD_RISK_CONFIG.routeBuffersMeters.approximateMax
  );
}

/**
 * Calculates the overlap distance (m) where a route polyline runs along a road line.
 * A route point is considered "along" the road if its distance to the road line is <= maxDistanceMeters (default 25 m).
 */
export function calculateRouteRoadOverlap(
  routeCoordinates: readonly [number, number][],
  roadGeometry: readonly [number, number][],
  maxDistanceMeters: number = FLOOD_RISK_CONFIG.roadGeometryOverlap.maxDistanceMeters
): {
  totalOverlapMeters: number;
  overlapCoordinates: [number, number][];
} {
  if (routeCoordinates.length < 2 || roadGeometry.length < 2) {
    return { totalOverlapMeters: 0, overlapCoordinates: [] };
  }

  let totalOverlapMeters = 0;
  const overlapCoordinates: [number, number][] = [];
  const STEP_METERS = 10;

  for (let i = 0; i < routeCoordinates.length - 1; i++) {
    const a = routeCoordinates[i];
    const b = routeCoordinates[i + 1];
    const segLen = segmentLengthMeters(a, b);
    if (segLen <= 0) continue;

    const steps = Math.max(1, Math.ceil(segLen / STEP_METERS));
    const stepLength = segLen / steps;

    for (let s = 0; s < steps; s++) {
      const frac = (s + 0.5) / steps;
      const lat = a[0] + frac * (b[0] - a[0]);
      const lng = a[1] + frac * (b[1] - a[1]);
      const dist = distanceToPolylineMeters({ lat, lng }, roadGeometry);

      if (dist <= maxDistanceMeters) {
        totalOverlapMeters += stepLength;
        overlapCoordinates.push([lat, lng]);
      }
    }
  }

  return {
    totalOverlapMeters,
    overlapCoordinates,
  };
}

export function evaluateRouteFloodRisk(
  route: RouteOption,
  assessedHotspots: readonly AssessedHotspot[],
  nowMs: number = Date.now()
): RouteFloodAssessment {
  const activeHotspots = assessedHotspots.filter((item) => item.isActive);

  // 1. Find all active hotspots near this route, ordered by nearest vertex index
  const nearEntries: {
    assessed: AssessedHotspot;
    nearestIndex: number;
    distanceMeters: number;
    bufferMeters: number;
    geometryStretch?: [number, number][];
    overlapMeters?: number;
  }[] = [];

  for (const assessed of activeHotspots) {
    if (assessed.hotspot.roadGeometry && assessed.hotspot.roadGeometry.length >= 2) {
      // Geometry-aware matching: route is exposed if it runs along the road for >= 60m within 25m
      const overlap = calculateRouteRoadOverlap(
        route.coordinates,
        assessed.hotspot.roadGeometry,
        FLOOD_RISK_CONFIG.roadGeometryOverlap.maxDistanceMeters
      );

      if (overlap.totalOverlapMeters >= FLOOD_RISK_CONFIG.roadGeometryOverlap.minOverlapMeters) {
        const info = nearestPolylinePointInfo(assessed.hotspot, route.coordinates);
        nearEntries.push({
          assessed,
          nearestIndex: info.nearestIndex !== -1 ? info.nearestIndex : 0,
          distanceMeters: Math.min(info.distanceMeters, 25),
          bufferMeters: 25,
          geometryStretch: assessed.hotspot.roadGeometry,
          overlapMeters: overlap.totalOverlapMeters,
        });
      }
    } else {
      const bufferMeters = getRouteBufferMeters(assessed.hotspot);
      const info = nearestPolylinePointInfo(assessed.hotspot, route.coordinates);
      if (info.nearestIndex !== -1 && info.distanceMeters <= bufferMeters) {
        nearEntries.push({
          assessed,
          nearestIndex: info.nearestIndex,
          distanceMeters: info.distanceMeters,
          bufferMeters,
        });
      }
    }
  }

  nearEntries.sort((a, b) => a.nearestIndex - b.nearestIndex);

  // 2. Flag route segments for non-geometry hotspots (and approximate hotspots draw no stretch)
  const stretchEligible = nearEntries.filter(
    (entry) => !entry.geometryStretch && !entry.assessed.isApproximate
  );

  interface FlaggedSegment {
    a: [number, number];
    b: [number, number];
    hotspotIds: string[];
    hotspotNames: string[];
    risk: ActiveHotspotRiskLevel;
    lengthMeters: number;
  }

  const flaggedSegments: FlaggedSegment[] = [];

  if (route.coordinates.length >= 2 && stretchEligible.length > 0) {
    for (let i = 0; i < route.coordinates.length - 1; i++) {
      const a = route.coordinates[i];
      const b = route.coordinates[i + 1];
      const mid = segmentMidpoint(a, b);

      const matchingIds: string[] = [];
      const matchingNames: string[] = [];
      let maxRisk: ActiveHotspotRiskLevel | null = null;

      for (const entry of stretchEligible) {
        const d = calculateDistanceMeters(mid, entry.assessed.hotspot);
        if (d <= entry.bufferMeters) {
          matchingIds.push(entry.assessed.hotspot.id);
          matchingNames.push(entry.assessed.hotspot.name);
          if (
            maxRisk === null ||
            riskSeverityRank(entry.assessed.risk) > riskSeverityRank(maxRisk)
          ) {
            maxRisk = entry.assessed.risk as ActiveHotspotRiskLevel;
          }
        }
      }

      if (maxRisk !== null && matchingIds.length > 0) {
        flaggedSegments.push({
          a,
          b,
          hotspotIds: matchingIds,
          hotspotNames: matchingNames,
          risk: maxRisk,
          lengthMeters: segmentLengthMeters(a, b),
        });
      }
    }
  }

  // Merge consecutive flagged segments into sub-polylines
  interface RawMergedStretch {
    hotspotIds: Set<string>;
    hotspotNames: Set<string>;
    risk: ActiveHotspotRiskLevel;
    lengthMeters: number;
    coordinates: [number, number][];
    endIndex: number;
  }

  const mergedRaw: RawMergedStretch[] = [];

  if (route.coordinates.length >= 2 && stretchEligible.length > 0) {
    // Re-walk by segment index so consecutive segments merge cleanly
    let current: RawMergedStretch | null = null;
    let flaggedPtr = 0;

    for (let i = 0; i < route.coordinates.length - 1; i++) {
      const a = route.coordinates[i];
      const b = route.coordinates[i + 1];
      const candidate =
        flaggedPtr < flaggedSegments.length &&
        flaggedSegments[flaggedPtr].a === a &&
        flaggedSegments[flaggedPtr].b === b
          ? flaggedSegments[flaggedPtr++]
          : null;

      if (candidate) {
        if (current && current.endIndex === i) {
          for (const id of candidate.hotspotIds) current.hotspotIds.add(id);
          for (const nm of candidate.hotspotNames) current.hotspotNames.add(nm);
          if (
            riskSeverityRank(candidate.risk) > riskSeverityRank(current.risk)
          ) {
            current.risk = candidate.risk;
          }
          current.lengthMeters += candidate.lengthMeters;
          current.coordinates.push(candidate.b);
          current.endIndex = i + 1;
        } else {
          current = {
            hotspotIds: new Set(candidate.hotspotIds),
            hotspotNames: new Set(candidate.hotspotNames),
            risk: candidate.risk,
            lengthMeters: candidate.lengthMeters,
            coordinates: [candidate.a, candidate.b],
            endIndex: i + 1,
          };
          mergedRaw.push(current);
        }
      } else {
        current = null;
      }
    }
  }

  // Add road geometry stretches (drawn along the road line instead of point buffer)
  for (const entry of nearEntries) {
    if (entry.geometryStretch) {
      let geomLen = 0;
      for (let g = 0; g < entry.geometryStretch.length - 1; g++) {
        geomLen += segmentLengthMeters(
          entry.geometryStretch[g],
          entry.geometryStretch[g + 1]
        );
      }
      mergedRaw.push({
        hotspotIds: new Set([entry.assessed.hotspot.id]),
        hotspotNames: new Set([entry.assessed.hotspot.name]),
        risk: entry.assessed.risk as ActiveHotspotRiskLevel,
        lengthMeters: Math.max(geomLen, entry.overlapMeters ?? 60),
        coordinates: entry.geometryStretch,
        endIndex: -1,
      });
    }
  }

  // 3. Delay calculations using OSRM normalSpeed = distance / duration
  const normalSpeedMs =
    route.distanceMeters > 0 && route.durationSeconds > 0
      ? route.distanceMeters / route.durationSeconds
      : 0;

  // Attribute per-hotspot stretch delay for informative per-hotspot badges & tooltips
  const perHotspotStretchDelayMin = new Map<string, number>();
  let totalStretchDelayMinutes = 0;

  const riskyStretches: RiskyRouteStretch[] = mergedRaw.map((stretch) => {
    const speedFactor = FLOOD_RISK_CONFIG.stretchSpeedFactors[stretch.risk];
    const stretchDelaySec =
      normalSpeedMs > 0
        ? stretch.lengthMeters / (normalSpeedMs * speedFactor) -
          stretch.lengthMeters / normalSpeedMs
        : 0;
    const stretchDelayMin = stretchDelaySec / 60;
    totalStretchDelayMinutes += stretchDelayMin;

    const ids = Array.from(stretch.hotspotIds);
    const share = ids.length > 0 ? stretchDelayMin / ids.length : 0;
    for (const id of ids) {
      perHotspotStretchDelayMin.set(
        id,
        (perHotspotStretchDelayMin.get(id) ?? 0) + share
      );
    }

    // Include bottleneck delay of hotspots represented by this stretch for tooltip clarity
    let stretchBottleneckMin = 0;
    for (const id of ids) {
      const entry = nearEntries.find((e) => e.assessed.hotspot.id === id);
      if (entry) stretchBottleneckMin += entry.assessed.expectedBottleneckMinutes;
    }

    return {
      hotspotIds: ids,
      hotspotNames: Array.from(stretch.hotspotNames),
      risk: stretch.risk,
      lengthMeters: Math.round(stretch.lengthMeters),
      coordinates: stretch.coordinates,
      delayRangeLabel: formatDelayRangeFromExpected(
        stretchDelayMin + stretchBottleneckMin
      ),
    };
  });

  let totalFixedDelayMinutes = 0;
  let rawFloodScore = 0;
  let severeHotspotCount = 0;

  const matchedHotspots: RouteMatchedHotspot[] = nearEntries.map((entry) => {
    const activeRisk = entry.assessed.risk as ActiveHotspotRiskLevel;
    const multiplier = entry.assessed.isApproximate
      ? FLOOD_RISK_CONFIG.approximateDelayMultiplier
      : 1;

    totalFixedDelayMinutes += entry.assessed.expectedBottleneckMinutes;
    rawFloodScore +=
      FLOOD_RISK_CONFIG.floodScoreWeights[activeRisk] * multiplier;
    if (activeRisk === 'severe') {
      severeHotspotCount++;
    }

    const hotspotExpectedDelayMin =
      entry.assessed.expectedBottleneckMinutes +
      (perHotspotStretchDelayMin.get(entry.assessed.hotspot.id) ?? 0);

    return {
      assessed: entry.assessed,
      nearestIndex: entry.nearestIndex,
      distanceMeters: Math.round(entry.distanceMeters),
      bufferMeters: Math.round(entry.bufferMeters),
      expectedDelayMinutes: hotspotExpectedDelayMin,
      delayRangeLabel: formatDelayRangeFromExpected(hotspotExpectedDelayMin),
    };
  });

  const expectedDelayMinutes = totalStretchDelayMinutes + totalFixedDelayMinutes;
  const delayMinMinutes =
    expectedDelayMinutes > 0
      ? Math.round(
          expectedDelayMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.low
        )
      : 0;
  const delayMaxMinutes =
    expectedDelayMinutes > 0
      ? Math.round(
          expectedDelayMinutes * FLOOD_RISK_CONFIG.delayRangeMultipliers.high
        )
      : 0;

  const floodScore = Math.min(
    FLOOD_RISK_CONFIG.maxFloodScore,
    Math.round(rawFloodScore)
  );
  const floodScoreLabel = classifyFloodScoreLabel(floodScore);

  const adjustedDurationSeconds = Math.round(
    route.durationSeconds + expectedDelayMinutes * 60
  );
  const bestNowMetricMinutes =
    adjustedDurationSeconds / 60 +
    FLOOD_RISK_CONFIG.bestNowSeverePenaltyMinutes * severeHotspotCount;

  return {
    routeId: route.id,
    floodScore,
    floodScoreLabel,
    expectedDelayMinutes,
    delayMinMinutes,
    delayMaxMinutes,
    delayRangeLabel: formatDelayRangeFromExpected(expectedDelayMinutes),
    adjustedDurationSeconds,
    adjustedEtaRangeLabel: formatAdjustedEtaRange(
      route.durationSeconds,
      expectedDelayMinutes,
      nowMs
    ),
    matchedHotspots,
    riskyStretches,
    severeHotspotCount,
    bestNowMetricMinutes,
  };
}

export function pickBestNowRouteId(
  assessments: readonly RouteFloodAssessment[]
): string | null {
  if (assessments.length === 0) return null;
  let best = assessments[0];
  for (let i = 1; i < assessments.length; i++) {
    if (assessments[i].bestNowMetricMinutes < best.bestNowMetricMinutes) {
      best = assessments[i];
    }
  }
  return best.routeId;
}

export function hasAnyActiveExposure(
  assessments: readonly RouteFloodAssessment[]
): boolean {
  return assessments.some((a) => a.matchedHotspots.length > 0);
}

/**
 * Finds an active hotspot ahead of the user's current route vertex that newly
 * became active since the last check and has not yet toasted in this trip.
 */
export function findNewlyActiveHotspotAhead(
  userPos: { lat: number; lng: number } | null | undefined,
  routeCoordinates: readonly [number, number][],
  matchedHotspots: readonly RouteMatchedHotspot[],
  previouslyActiveIds: ReadonlySet<string>,
  alreadyAlertedIds: ReadonlySet<string>
): EnRouteFloodAlert | null {
  if (
    !userPos ||
    !isValidCoordinate(userPos.lat, userPos.lng) ||
    routeCoordinates.length < 2 ||
    matchedHotspots.length === 0
  ) {
    return null;
  }

  const userInfo = nearestPolylinePointInfo(userPos, routeCoordinates);
  if (userInfo.nearestIndex < 0) return null;

  for (const matched of matchedHotspots) {
    const id = matched.assessed.hotspot.id;
    if (matched.nearestIndex <= userInfo.nearestIndex) continue;
    if (previouslyActiveIds.has(id) || alreadyAlertedIds.has(id)) continue;

    return {
      hotspotId: id,
      hotspotName: matched.assessed.hotspot.name,
      delayRangeLabel: matched.delayRangeLabel,
      message: `Rain at ${matched.assessed.hotspot.name} ahead — expect ${matched.delayRangeLabel}`,
    };
  }

  return null;
}

export function findNearestHotspotWithin(
  point: { lat: number; lng: number },
  hotspots: readonly Hotspot[],
  maxDistanceMeters: number = FLOOD_RISK_CONFIG.reports.matchRadiusMeters
): Hotspot | null {
  if (!isValidCoordinate(point.lat, point.lng)) return null;
  let nearest: Hotspot | null = null;
  let bestDist = maxDistanceMeters;
  for (const spot of hotspots) {
    const d = calculateDistanceMeters(point, spot);
    if (d <= bestDist) {
      bestDist = d;
      nearest = spot;
    }
  }
  return nearest;
}
