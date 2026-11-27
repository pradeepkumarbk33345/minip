import { isValidCoordinate } from '../utils/geolocation';
import {
  ROAD_REPORT_META,
  RoadReport,
  RoadReportReason,
  getExpiryMs,
  isReportActive,
} from '../utils/reports';

const STORAGE_KEY = 'floodroute.roadReports.v1';

export interface CreateRoadReportInput {
  reason: RoadReportReason;
  lat: number;
  lng: number;
  accuracy: number;
  stoppedForMs?: number;
  nearestHotspotId?: string;
  now?: number;
}

function isValidStoredReport(item: unknown): item is RoadReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Partial<RoadReport>;
  const validStoppedFor =
    r.stoppedForMs === undefined ||
    (typeof r.stoppedForMs === 'number' &&
      Number.isFinite(r.stoppedForMs) &&
      r.stoppedForMs >= 0);
  const validLegacyDuration =
    r.durationStoppedMs === undefined ||
    (typeof r.durationStoppedMs === 'number' &&
      Number.isFinite(r.durationStoppedMs) &&
      r.durationStoppedMs >= 0);
  const validNearestHotspot =
    r.nearestHotspotId === undefined || typeof r.nearestHotspotId === 'string';
  return (
    typeof r.id === 'string' &&
    typeof r.reason === 'string' &&
    r.reason in ROAD_REPORT_META &&
    isValidCoordinate(r.lat, r.lng) &&
    typeof r.accuracy === 'number' &&
    Number.isFinite(r.accuracy) &&
    typeof r.createdAt === 'number' &&
    Number.isFinite(r.createdAt) &&
    typeof r.expiresAt === 'number' &&
    Number.isFinite(r.expiresAt) &&
    validStoppedFor &&
    validLegacyDuration &&
    validNearestHotspot &&
    r.source === 'stop_prompt'
  );
}

function readAllRaw(): RoadReport[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidStoredReport);
  } catch {
    return [];
  }
}

function writeAllRaw(reports: RoadReport[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
  } catch {
    // Ignore storage quota or private-browsing access errors
  }
}

function createReportId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return `rep-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getActiveReports(now: number = Date.now()): RoadReport[] {
  const all = readAllRaw();
  const active = all.filter((report) => isReportActive(report, now));
  if (active.length !== all.length) {
    writeAllRaw(active);
  }
  return active;
}

export function removeExpired(now: number = Date.now()): RoadReport[] {
  return getActiveReports(now);
}

export function saveReport(input: CreateRoadReportInput): RoadReport {
  const createdAt = input.now ?? Date.now();
  const safeStoppedForMs =
    typeof input.stoppedForMs === 'number' &&
    Number.isFinite(input.stoppedForMs) &&
    input.stoppedForMs >= 0
      ? Math.round(input.stoppedForMs)
      : undefined;
  const safeNearestHotspotId =
    typeof input.nearestHotspotId === 'string' &&
    input.nearestHotspotId.trim().length > 0
      ? input.nearestHotspotId.trim()
      : undefined;

  const report: RoadReport = {
    id: createReportId(),
    reason: input.reason,
    lat: input.lat,
    lng: input.lng,
    accuracy: Number.isFinite(input.accuracy) ? input.accuracy : 0,
    createdAt,
    expiresAt: createdAt + getExpiryMs(input.reason),
    ...(safeStoppedForMs !== undefined
      ? { stoppedForMs: safeStoppedForMs }
      : {}),
    ...(safeNearestHotspotId !== undefined
      ? { nearestHotspotId: safeNearestHotspotId }
      : {}),
    source: 'stop_prompt',
  };

  const active = getActiveReports(createdAt);
  active.push(report);
  writeAllRaw(active);
  return report;
}
