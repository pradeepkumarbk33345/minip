import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { storage } from './src/server/storage/jsonStorage';
import {
  FeedbackItem,
  FeedbackType,
  computeHotspotCommunityState,
  calculateFeedbackWeight,
} from './src/shared/hotspotFeedback';
import { COMMUNITY_CONFIG } from './src/shared/communityConfig';
import { getHotspots } from './src/data/hotspotDatabase';
import { calculateDistanceMeters, isValidCoordinate } from './src/utils/geolocation';
import { buildHotspotRainUrl, parseHotspotRainResponse, getRainCellForPoint } from './src/utils/hotspotRain';
import { RoadReport, isReportActive } from './src/utils/reports';

dotenv.config();

const app = express();
app.use(express.json());

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const isProduction = process.env.NODE_ENV === 'production';
const isDemoAllowed = !isProduction || process.env.DEMO_MODE === 'true';

// In-memory rate limiting map: key (deviceHash or IP) -> timestamp[]
const rateLimitMap = new Map<string, number[]>();
const RAIN_CACHE_DURATION_MS = 30 * 60 * 1000;
const rainCache = new Map<string, { fetchedAt: number; rainLast3h: number }>();

function hashDeviceId(deviceId: unknown): string {
  if (typeof deviceId !== 'string' || !deviceId.trim()) {
    deviceId = 'anonymous-device';
  }
  return crypto.createHash('sha256').update(`${deviceId}-salt-floodroute-bengaluru`).digest('hex');
}

async function fetchServerRainForPoint(lat: number, lng: number): Promise<number> {
  const cell = getRainCellForPoint(lat, lng);
  const cached = rainCache.get(cell.cellKey);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < RAIN_CACHE_DURATION_MS) {
    return cached.rainLast3h;
  }

  try {
    const url = buildHotspotRainUrl([cell]);
    const response = await fetch(url);
    if (!response.ok) return 0.0;
    const json = await response.json();
    const metricsMap = parseHotspotRainResponse(json, [cell], now);
    const metrics = metricsMap[cell.cellKey];
    const rain = metrics ? metrics.rainLast3h : 0.0;
    rainCache.set(cell.cellKey, { fetchedAt: now, rainLast3h: rain });
    return rain;
  } catch {
    return 0.0;
  }
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  let timestamps = rateLimitMap.get(key) || [];
  timestamps = timestamps.filter((t) => now - t < windowMs);
  if (timestamps.length >= COMMUNITY_CONFIG.rateLimitMaxPostsPerHour) {
    rateLimitMap.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateLimitMap.set(key, timestamps);
  return true;
}

// Load merged hotspots (client and server use the same list)
let cachedOriginalHotspots = getHotspots();

function getHotspotCoordinates(hotspotId: string, communityHotspots: any[]): { lat: number; lng: number; isSevere: boolean } | null {
  const orig = cachedOriginalHotspots.find((h) => h.id === hotspotId);
  if (orig) {
    return {
      lat: orig.lat,
      lng: orig.lng,
      isSevere: orig.susceptibility === 'very_high',
    };
  }
  const comm = communityHotspots.find((h) => h.id === hotspotId);
  if (comm) {
    return {
      lat: comm.lat,
      lng: comm.lng,
      isSevere: false,
    };
  }
  return null;
}

async function recomputeAndSaveAll(): Promise<void> {
  const store = await storage.getCommunityData();
  const now = Date.now();
  const allHotspotIds = new Set<string>();
  cachedOriginalHotspots.forEach((h) => allHotspotIds.add(h.id));
  store.communityHotspots.forEach((h) => allHotspotIds.add(h.id));
  store.feedback.forEach((f) => allHotspotIds.add(f.hotspotId));

  const overrides: Record<string, any> = {};

  for (const hotspotId of allHotspotIds) {
    const coords = getHotspotCoordinates(hotspotId, store.communityHotspots);
    if (!coords) {
      console.warn(`[Server] Warning: Hotspot ID "${hotspotId}" in community data does not exist in merged hotspot database. Keeping override.`);
    }
    const isSevere = coords ? coords.isSevere : false;
    const oldStatus = store.communityHotspots.find((h) => h.id === hotspotId)?.status || 'normal';

    const metrics = computeHotspotCommunityState(hotspotId, store.feedback, isSevere, now);
    overrides[hotspotId] = metrics;

    if (metrics.status !== oldStatus) {
      await storage.logChange({
        hotspotId,
        fromStatus: oldStatus,
        toStatus: metrics.status,
        reason: `Recomputed status score=${metrics.score}, devices=${metrics.distinctDevices}`,
      });
    }
  }

  // Check for new community hotspots creation criteria:
  // >= 3 distinct devices report still_floods within 200m on >= 2 different rain days within 12 months
  const stillFloodsFeedback = store.feedback.filter(
    (f): f is FeedbackItem & { lat: number; lng: number } =>
      f.type === 'still_floods' &&
      f.rainLast3h >= COMMUNITY_CONFIG.rainWeightThresholds.lightMm &&
      typeof f.lat === 'number' &&
      typeof f.lng === 'number'
  );
  // Group by rough grid or proximity (200m)
  const candidateClusters: { lat: number; lng: number; items: (FeedbackItem & { lat: number; lng: number })[] }[] = [];

  for (const f of stillFloodsFeedback) {
    let placed = false;
    for (const cluster of candidateClusters) {
      if (calculateDistanceMeters(cluster, { lat: f.lat, lng: f.lng }) <= COMMUNITY_CONFIG.newHotspot.radiusMeters) {
        cluster.items.push(f);
        placed = true;
        break;
      }
    }
    if (!placed) {
      candidateClusters.push({ lat: f.lat, lng: f.lng, items: [f] });
    }
  }

  for (const cluster of candidateClusters) {
    const devices = new Set(cluster.items.map((i) => i.deviceHash));
    const rainDays = new Set(cluster.items.map((i) => new Date(i.createdAt).toISOString().slice(0, 10)));
    if (
      devices.size >= COMMUNITY_CONFIG.newHotspot.minDistinctDevices &&
      rainDays.size >= COMMUNITY_CONFIG.newHotspot.minDistinctRainDays
    ) {
      // Check if a community hotspot already exists nearby
      const existingNear = store.communityHotspots.find(
        (ch) => calculateDistanceMeters({ lat: ch.lat, lng: ch.lng }, cluster) <= COMMUNITY_CONFIG.newHotspot.radiusMeters
      );
      if (!existingNear) {
        const avgLat = cluster.items.reduce((acc, cur) => acc + cur.lat, 0) / cluster.items.length;
        const avgLng = cluster.items.reduce((acc, cur) => acc + cur.lng, 0) / cluster.items.length;
        const newId = `community_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newHotspot = {
          id: newId,
          name: `Community Hotspot near ${avgLat.toFixed(4)}, ${avgLng.toFixed(4)}`,
          zone: 'Community Reported',
          lat: avgLat,
          lng: avgLng,
          locationQuality: 'geocoded',
          locationErrorM: 20,
          isCorridor: false,
          susceptibility: 'medium',
          eventCount: cluster.items.length,
          lastEventDate: new Date().toISOString().slice(0, 10),
          events: [],
          sources: [{ publisher: 'Community', title: 'Community Waterlogging Report', url: '#', tier: 3 }],
          source: 'community',
        };
        store.communityHotspots.push(newHotspot);
        await storage.logChange({
          hotspotId: newId,
          fromStatus: 'none',
          toStatus: 'confirmed',
          reason: `New community hotspot created from ${devices.size} devices across ${rainDays.size} rain days`,
        });
      }
    }
  }

  await storage.saveCommunityData(store);
}

// Set up 6-hour interval for recomputation & decay
setInterval(() => {
  recomputeAndSaveAll().catch((err) => console.error('[Server] 6-hour recompute failed:', err));
}, 6 * 60 * 60 * 1000);

// API Routes
app.get('/api/reports', async (req, res) => {
  try {
    const reports = await storage.getReports();
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

app.post('/api/reports', async (req, res) => {
  try {
    const report = req.body;
    if (!report || !report.id || !report.reason || !isValidCoordinate(report.lat, report.lng)) {
      return res.status(400).json({ error: 'Invalid report data' });
    }
    const saved = await storage.saveReport(report);
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save report' });
  }
});

app.get('/api/hotspots/community', async (req, res) => {
  try {
    const store = await storage.getCommunityData();
    const now = Date.now();
    const overrides: Record<string, any> = {};

    const allIds = new Set<string>();
    cachedOriginalHotspots.forEach((h) => allIds.add(h.id));
    store.communityHotspots.forEach((h) => allIds.add(h.id));
    store.feedback.forEach((f) => allIds.add(f.hotspotId));

    for (const id of allIds) {
      const coords = getHotspotCoordinates(id, store.communityHotspots);
      const isSevere = coords ? coords.isSevere : false;
      overrides[id] = computeHotspotCommunityState(id, store.feedback, isSevere, now);
    }

    res.json({
      updatedAt: new Date().toISOString(),
      overrides,
      communityHotspots: store.communityHotspots,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch community hotspot data' });
  }
});

app.get('/api/hotspots/changes', async (req, res) => {
  try {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const store = await storage.getCommunityData();
    res.json(store.changes.slice(0, limit));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch change log' });
  }
});

app.post('/api/feedback', async (req, res) => {
  try {
    const { hotspotId, type, deviceId, lat, lng, accuracy } = req.body;

    if (!hotspotId || !['still_floods', 'clear_now', 'fixed_claim'].includes(type)) {
      return res.status(400).json({ error: 'Invalid hotspotId or feedback type', code: 'invalid' });
    }
    if (!isValidCoordinate(lat, lng) || typeof accuracy !== 'number' || accuracy > COMMUNITY_CONFIG.maxAccuracyMeters) {
      return res.status(400).json({ error: 'Invalid coordinates or accuracy > 100m', code: 'invalid' });
    }

    const coords = getHotspotCoordinates(hotspotId, (await storage.getCommunityData()).communityHotspots);
    if (!coords) {
      return res.status(404).json({ error: 'Unknown hotspot', code: 'unknown_hotspot' });
    }

    const distanceMeters = calculateDistanceMeters({ lat: coords.lat, lng: coords.lng }, { lat, lng });
    if (distanceMeters > COMMUNITY_CONFIG.maxDistanceMeters) {
      return res.status(400).json({ error: `Too far from hotspot (${Math.round(distanceMeters)}m away; must be within 300m)`, code: 'too_far' });
    }

    const deviceHash = hashDeviceId(deviceId);
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown-ip';
    if (!checkRateLimit(deviceHash) || !checkRateLimit(clientIp)) {
      return res.status(429).json({ error: 'Rate limit exceeded (max 20 posts per hour)', code: 'rate_limited' });
    }

    // 12-hour one-vote rule per device per hotspot
    const store = await storage.getCommunityData();
    const now = Date.now();
    const window12h = COMMUNITY_CONFIG.voteWindowHours * 60 * 60 * 1000;

    const existingIndex = store.feedback.findIndex(
      (f) => f.hotspotId === hotspotId && f.deviceHash === deviceHash && now - f.createdAt < window12h
    );

    const rainLast3h = await serverRainVerify(coords.lat, coords.lng);
    const weight = calculateFeedbackWeight(type as FeedbackType, rainLast3h);

    const feedbackItem: FeedbackItem = {
      id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      hotspotId,
      deviceHash,
      type: type as FeedbackType,
      rainLast3h,
      createdAt: now,
      distanceMeters: Math.round(distanceMeters),
      lat,
      lng,
    };

    if (existingIndex !== -1) {
      store.feedback[existingIndex] = feedbackItem; // Replace within 12h window
    } else {
      store.feedback.push(feedbackItem);
    }

    await storage.saveCommunityData(store);
    await recomputeAndSaveAll();

    let message = 'Thank you for helping keep the map accurate!';
    if (weight === 0 && type !== 'fixed_claim') {
      message = "Thanks! We count 'clear' reports only during or after rain, because that's when this spot used to flood.";
    }

    res.json({
      accepted: true,
      weight,
      message,
    });
  } catch (err) {
    console.error('[Server] Feedback error:', err);
    res.status(500).json({ error: 'Internal server error', code: 'invalid' });
  }
});

async function serverRainVerify(lat: number, lng: number): Promise<number> {
  return await fetchServerRainForPoint(lat, lng);
}

// Demo Simulation Endpoints
if (isDemoAllowed) {
  app.post('/api/demo/feedback', async (req, res) => {
    try {
      const { hotspotId, type, count = 3, rainLast3h = 6.0 } = req.body;
      const store = await storage.getCommunityData();
      const now = Date.now();

      const coords = getHotspotCoordinates(hotspotId, store.communityHotspots);
      if (!coords) return res.status(404).json({ error: 'Unknown hotspot' });

      for (let i = 0; i < count; i++) {
        store.feedback.push({
          id: `demo-fb-${Date.now()}-${i}`,
          hotspotId,
          deviceHash: `demo-dev-${i}-${Math.random()}`,
          type: type as FeedbackType,
          rainLast3h,
          createdAt: now - i * 3600000,
          distanceMeters: 25,
          lat: coords.lat,
          lng: coords.lng,
          demo: true,
        });
      }

      await storage.saveCommunityData(store);
      await recomputeAndSaveAll();
      res.json({ success: true, added: count });
    } catch (err) {
      res.status(500).json({ error: 'Demo simulation failed' });
    }
  });

  app.post('/api/demo/reset', async (req, res) => {
    try {
      await storage.saveCommunityData({
        feedback: [],
        communityHotspots: [],
        changes: [],
        reports: [],
      });
      res.json({ success: true, message: 'Demo data reset successfully' });
    } catch (err) {
      res.status(500).json({ error: 'Demo reset failed' });
    }
  });
}

// Vite middleware or static serving
if (!isProduction) {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.info(`[Server] FloodRoute Bengaluru server running on http://0.0.0.0:${PORT}`);
});
