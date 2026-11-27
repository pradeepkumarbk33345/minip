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
  now?: number;
}

function isValidStoredReport(item: unknown): item is RoadReport {
  if (!item || typeof item !== 'object') return false;
  const r = item as Partial<RoadReport>;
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
  const report: RoadReport = {
    id: createReportId(),
    reason: input.reason,
    lat: input.lat,
    lng: input.lng,
    accuracy: Number.isFinite(input.accuracy) ? input.accuracy : 0,
    createdAt,
    expiresAt: createdAt + getExpiryMs(input.reason),
    source: 'stop_prompt',
  };

  const active = getActiveReports(createdAt);
  active.push(report);
  writeAllRaw(active);
  return report;
}
