import { isValidCoordinate } from '../utils/geolocation';
import {
  ROAD_REPORT_META,
  RoadReport,
  RoadReportReason,
  getExpiryMs,
  isReportActive,
} from '../utils/reports';

const OFFLINE_QUEUE_KEY = 'floodroute.offlineReports.v1';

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
    validNearestHotspot &&
    r.source === 'stop_prompt'
  );
}

function getOfflineQueue(): RoadReport[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidStoredReport);
  } catch {
    return [];
  }
}

function saveOfflineQueue(reports: RoadReport[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(reports));
  } catch {}
}

function createReportId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rep-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

let cachedReports: RoadReport[] = [];
let lastFetchTime = 0;
const FETCH_CACHE_MS = 15000; // 15 seconds

export async function fetchAndSyncReports(): Promise<RoadReport[]> {
  const now = Date.now();
  if (now - lastFetchTime < FETCH_CACHE_MS && cachedReports.length > 0) {
    return cachedReports.filter((r) => isReportActive(r, now));
  }

  // First try to flush offline queue
  const queue = getOfflineQueue();
  if (queue.length > 0) {
    const remaining: RoadReport[] = [];
    for (const report of queue) {
      try {
        const res = await fetch('/api/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(report),
        });
        if (!res.ok) {
          remaining.push(report);
        }
      } catch {
        remaining.push(report);
      }
    }
    saveOfflineQueue(remaining);
  }

  try {
    const res = await fetch('/api/reports');
    if (res.ok) {
      const serverReports: RoadReport[] = await res.json();
      cachedReports = serverReports.filter(isValidStoredReport);
      lastFetchTime = now;
      return cachedReports.filter((r) => isReportActive(r, now));
    }
  } catch {
    // Offline fallback to queue / cached
  }

  const offline = getOfflineQueue();
  return offline.filter((r) => isReportActive(r, now));
}

export function getActiveReports(now: number = Date.now()): RoadReport[] {
  // Synchronous fallback for components expecting sync data
  const offline = getOfflineQueue();
  const active = [...cachedReports, ...offline].filter((r) => isReportActive(r, now));
  // Deduplicate by ID
  const seen = new Set<string>();
  return active.filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
}

export async function saveReportAsync(input: CreateRoadReportInput): Promise<RoadReport> {
  const createdAt = input.now ?? Date.now();
  const safeStoppedForMs =
    typeof input.stoppedForMs === 'number' && Number.isFinite(input.stoppedForMs) && input.stoppedForMs >= 0
      ? Math.round(input.stoppedForMs)
      : undefined;
  const safeNearestHotspotId =
    typeof input.nearestHotspotId === 'string' && input.nearestHotspotId.trim().length > 0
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
    ...(safeStoppedForMs !== undefined ? { stoppedForMs: safeStoppedForMs } : {}),
    ...(safeNearestHotspotId !== undefined ? { nearestHotspotId: safeNearestHotspotId } : {}),
    source: 'stop_prompt',
  };

  cachedReports.push(report);

  try {
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
    });
    if (!res.ok) {
      queueOffline(report);
    }
  } catch {
    queueOffline(report);
  }

  return report;
}

export function saveReport(input: CreateRoadReportInput): RoadReport {
  // Synchronous wrapper that queues offline if fetch fails asynchronously
  const createdAt = input.now ?? Date.now();
  const safeStoppedForMs =
    typeof input.stoppedForMs === 'number' && Number.isFinite(input.stoppedForMs) && input.stoppedForMs >= 0
      ? Math.round(input.stoppedForMs)
      : undefined;
  const safeNearestHotspotId =
    typeof input.nearestHotspotId === 'string' && input.nearestHotspotId.trim().length > 0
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
    ...(safeStoppedForMs !== undefined ? { stoppedForMs: safeStoppedForMs } : {}),
    ...(safeNearestHotspotId !== undefined ? { nearestHotspotId: safeNearestHotspotId } : {}),
    source: 'stop_prompt',
  };

  cachedReports.push(report);
  saveReportAsync(input).catch(() => {});
  return report;
}

function queueOffline(report: RoadReport): void {
  const queue = getOfflineQueue();
  if (!queue.some((r) => r.id === report.id)) {
    queue.push(report);
    saveOfflineQueue(queue);
  }
}

export function removeExpired(now: number = Date.now()): RoadReport[] {
  return getActiveReports(now);
}
