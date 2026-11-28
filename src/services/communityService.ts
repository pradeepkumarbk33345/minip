import { FeedbackType } from '../shared/hotspotFeedback';

const DEVICE_ID_KEY = 'floodroute.deviceId.v1';

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'fallback-device-id';
  }
  let id = window.localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      id = crypto.randomUUID();
    } else {
      id = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    }
    window.localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

export interface CommunityHotspotData {
  updatedAt: string;
  overrides: Record<string, {
    status: 'confirmed' | 'normal' | 'improving' | 'dormant';
    susceptibilityDelta: number;
    score: number;
    distinctDevices: number;
    distinctRainDays: number;
    lastFloodAt: number | null;
    lastClearAt: number | null;
    confirmedRecentCount: number;
  }>;
  communityHotspots: any[];
}

export async function fetchCommunityHotspotData(): Promise<CommunityHotspotData | null> {
  try {
    const res = await fetch('/api/hotspots/community');
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchChangeLog(limit: number = 50): Promise<any[]> {
  try {
    const res = await fetch(`/api/hotspots/changes?limit=${limit}`);
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}

export interface PostFeedbackResult {
  accepted: boolean;
  weight: number;
  message: string;
  error?: string;
  code?: string;
}

export async function postHotspotFeedback(
  hotspotId: string,
  type: FeedbackType,
  lat: number,
  lng: number,
  accuracy: number
): Promise<PostFeedbackResult> {
  const deviceId = getOrCreateDeviceId();
  try {
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hotspotId, type, deviceId, lat, lng, accuracy }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        accepted: false,
        weight: 0,
        message: data.error || 'Failed to submit feedback',
        error: data.error,
        code: data.code,
      };
    }
    return {
      accepted: true,
      weight: data.weight,
      message: data.message,
    };
  } catch (err) {
    return {
      accepted: false,
      weight: 0,
      message: 'Network error submitting feedback. Will retry when online.',
      code: 'network_error',
    };
  }
}

export async function simulateDemoFeedback(hotspotId: string, type: FeedbackType, count = 3): Promise<boolean> {
  try {
    const res = await fetch('/api/demo/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hotspotId, type, count }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function resetDemoData(): Promise<boolean> {
  try {
    const res = await fetch('/api/demo/reset', { method: 'POST' });
    return res.ok;
  } catch {
    return false;
  }
}
