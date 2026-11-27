export type RoadReportReason =
  | 'waterlogging'
  | 'heavy_traffic'
  | 'accident'
  | 'vip_movement'
  | 'bad_road';

export type StopReason = 'personal' | RoadReportReason;

export interface RoadReport {
  id: string;
  reason: RoadReportReason;
  lat: number;
  lng: number;
  accuracy: number;
  createdAt: number;
  expiresAt: number;
  stoppedForMs?: number;
  nearestHotspotId?: string;
  /** @deprecated Legacy alias kept for reading previously saved local reports. */
  durationStoppedMs?: number;
  source: 'stop_prompt';
}

export interface RoadReportMeta {
  reason: RoadReportReason;
  label: string;
  strokeColor: string;
  fillColor: string;
}

export const ROAD_REPORT_META: Record<RoadReportReason, RoadReportMeta> = {
  waterlogging: {
    reason: 'waterlogging',
    label: 'Waterlogging',
    strokeColor: '#1d4ed8',
    fillColor: '#2563eb',
  },
  heavy_traffic: {
    reason: 'heavy_traffic',
    label: 'Heavy traffic',
    strokeColor: '#c2410c',
    fillColor: '#f97316',
  },
  accident: {
    reason: 'accident',
    label: 'Accident',
    strokeColor: '#991b1b',
    fillColor: '#ef4444',
  },
  vip_movement: {
    reason: 'vip_movement',
    label: 'VIP movement',
    strokeColor: '#5b21b6',
    fillColor: '#8b5cf6',
  },
  bad_road: {
    reason: 'bad_road',
    label: 'Bad road condition',
    strokeColor: '#78350f',
    fillColor: '#d97706',
  },
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function getExpiryMs(reason: RoadReportReason): number {
  switch (reason) {
    case 'waterlogging':
      return 3 * HOUR_MS;
    case 'heavy_traffic':
      return 45 * MINUTE_MS;
    case 'accident':
      return 2 * HOUR_MS;
    case 'vip_movement':
      return 30 * MINUTE_MS;
    case 'bad_road':
      return 7 * DAY_MS;
  }
}

export function isReportActive(
  report: Pick<RoadReport, 'expiresAt'> | null | undefined,
  now: number = Date.now()
): boolean {
  if (!report || typeof report.expiresAt !== 'number') return false;
  if (!Number.isFinite(report.expiresAt) || !Number.isFinite(now)) return false;
  return report.expiresAt > now;
}

export function formatReportAge(
  createdAt: number,
  now: number = Date.now()
): string {
  if (!Number.isFinite(createdAt) || !Number.isFinite(now)) {
    return '—';
  }
  const diffMs = Math.max(0, now - createdAt);
  const diffMins = Math.floor(diffMs / MINUTE_MS);

  if (diffMins < 1) {
    return 'just now';
  }
  if (diffMins < 60) {
    return `${diffMins} min ago`;
  }
  const diffHours = Math.floor(diffMins / 60);
  const remMins = diffMins % 60;
  if (diffHours < 24) {
    return remMins === 0
      ? `${diffHours} h ago`
      : `${diffHours} h ${remMins} min ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} d ago`;
}

export function formatReportRemaining(
  expiresAt: number,
  now: number = Date.now()
): string {
  if (!Number.isFinite(expiresAt) || !Number.isFinite(now)) {
    return '—';
  }
  const diffMs = expiresAt - now;
  if (diffMs <= 0) {
    return 'Expired';
  }
  const totalMins = Math.max(1, Math.ceil(diffMs / MINUTE_MS));
  if (totalMins < 60) {
    return `Expires in ${totalMins} min`;
  }
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours < 24) {
    return mins === 0
      ? `Expires in ${hours} h`
      : `Expires in ${hours} h ${mins} min`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours === 0
    ? `Expires in ${days} d`
    : `Expires in ${days} d ${remHours} h`;
}

export function formatStoppedDuration(
  durationMs: number | null | undefined
): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return '—';
  }
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds} s`;
  }
  const mins = Math.round(durationMs / MINUTE_MS);
  if (mins < 60) {
    return `${mins} min`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins === 0 ? `${hours} h` : `${hours} h ${remMins} min`;
}
