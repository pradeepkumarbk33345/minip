import { FLOOD_RISK_CONFIG, Susceptibility } from '../config/floodRiskConfig';
import { isWithinBoundsBox } from './geo';
import { isValidCoordinate } from './geolocation';

export type HotspotLocationQuality = 'road_matched' | 'geocoded' | 'approximate';

export interface HotspotSourceLink {
  publisher: string;
  title: string;
  url: string;
  tier: number;
}

export interface HotspotEventSummary {
  date: string;
  rainfall: string;
  sources: HotspotSourceLink[];
}

export interface Hotspot {
  id: string;
  name: string;
  zone: string;
  lat: number;
  lng: number;
  locationQuality: HotspotLocationQuality;
  locationErrorM: number;
  isCorridor: boolean;
  susceptibility: Susceptibility;
  eventCount: number;
  lastEventDate: string | null;
  events: HotspotEventSummary[];
  sources: HotspotSourceLink[];
  roadName?: string;
  osmWayId?: string;
  roadGeometry?: [number, number][];
}

export interface RawRegisterSource {
  id?: unknown;
  publisher?: unknown;
  title?: unknown;
  url?: unknown;
  published?: unknown;
  credibility_tier?: unknown;
}

export interface RawRegisterEvent {
  event_id?: unknown;
  date?: unknown;
  year?: unknown;
  kind?: unknown;
  rainfall?: { value?: unknown } | null;
  localities_reported?: unknown;
  impacts?: unknown;
  sources?: unknown;
}

export interface RawRegisterHotspot {
  id?: unknown;
  name?: unknown;
  zone_or_grouping?: unknown;
  classification?: unknown;
  coordinates?: {
    lat?: unknown;
    lon?: unknown;
    quality?: unknown;
    est_error_m?: unknown;
    provenance?: unknown;
  } | null;
  geocode_query?: unknown;
  sources?: unknown;
  note?: unknown;
  observed_events?: unknown;
}

export interface RawWaterloggingRegister {
  schema_version?: unknown;
  meta?: Record<string, unknown>;
  sources?: unknown;
  official_flood_prone_counts?: unknown;
  hotspots?: unknown;
  events?: unknown;
  yearly_summary?: unknown;
  open_data_to_add_next?: unknown;
}

function resolveSourcesByIds(
  ids: unknown,
  sourceById: ReadonlyMap<string, HotspotSourceLink>
): HotspotSourceLink[] {
  if (!Array.isArray(ids)) return [];
  const resolved: HotspotSourceLink[] = [];
  const seen = new Set<string>();
  for (const rawId of ids) {
    if (typeof rawId !== 'string' || seen.has(rawId)) continue;
    const found = sourceById.get(rawId);
    if (found) {
      seen.add(rawId);
      resolved.push(found);
    }
  }
  return resolved;
}

function classifySusceptibility(
  classification: string,
  observedFloodEventCount: number
): Susceptibility {
  const isSeverelyVulnerable = classification.startsWith('severely_vulnerable');
  if (
    (isSeverelyVulnerable && observedFloodEventCount >= 1) ||
    observedFloodEventCount >= 3
  ) {
    return 'very_high';
  }
  if (isSeverelyVulnerable || observedFloodEventCount >= 1) {
    return 'high';
  }
  return 'medium';
}

export function loadHotspots(register: unknown): Hotspot[] {
  if (!register || typeof register !== 'object') {
    return [];
  }

  const rawRegister = register as RawWaterloggingRegister;
  const rawSources = Array.isArray(rawRegister.sources)
    ? (rawRegister.sources as RawRegisterSource[])
    : [];
  const rawEvents = Array.isArray(rawRegister.events)
    ? (rawRegister.events as RawRegisterEvent[])
    : [];
  const rawHotspots = Array.isArray(rawRegister.hotspots)
    ? (rawRegister.hotspots as RawRegisterHotspot[])
    : [];

  // Index sources by ID
  const sourceById = new Map<string, HotspotSourceLink>();
  for (const src of rawSources) {
    if (!src || typeof src !== 'object' || typeof src.id !== 'string') continue;
    const publisher =
      typeof src.publisher === 'string' && src.publisher.trim().length > 0
        ? src.publisher.trim()
        : 'Source';
    const title =
      typeof src.title === 'string' && src.title.trim().length > 0
        ? src.title.trim()
        : publisher;
    const url = typeof src.url === 'string' ? src.url.trim() : '';
    const tier =
      typeof src.credibility_tier === 'number' &&
      Number.isFinite(src.credibility_tier)
        ? src.credibility_tier
        : 4;

    sourceById.set(src.id, { publisher, title, url, tier });
  }

  // Index events by event_id
  const eventById = new Map<
    string,
    {
      kind: string;
      summary: HotspotEventSummary;
    }
  >();

  for (const ev of rawEvents) {
    if (!ev || typeof ev !== 'object' || typeof ev.event_id !== 'string') {
      continue;
    }
    const kind = typeof ev.kind === 'string' ? ev.kind : 'flood_event';
    const date =
      typeof ev.date === 'string' && ev.date.trim().length > 0
        ? ev.date.trim()
        : ev.year !== undefined && ev.year !== null
          ? String(ev.year)
          : '';
    const rainfall =
      ev.rainfall &&
      typeof ev.rainfall === 'object' &&
      typeof ev.rainfall.value === 'string'
        ? ev.rainfall.value.trim()
        : '';

    eventById.set(ev.event_id, {
      kind,
      summary: {
        date,
        rainfall,
        sources: resolveSourcesByIds(ev.sources, sourceById),
      },
    });
  }

  const hotspots: Hotspot[] = [];
  let skippedCount = 0;

  for (const raw of rawHotspots) {
    if (!raw || typeof raw !== 'object') {
      skippedCount++;
      continue;
    }

    const coords = raw.coordinates;
    if (!coords || typeof coords !== 'object') {
      skippedCount++;
      continue;
    }

    const lat = coords.lat;
    const lng = coords.lon;
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !isValidCoordinate(lat, lng) ||
      !isWithinBoundsBox(lat, lng, FLOOD_RISK_CONFIG.bengaluruBounds)
    ) {
      skippedCount++;
      continue;
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!id || !name) {
      skippedCount++;
      continue;
    }

    const zone =
      typeof raw.zone_or_grouping === 'string' &&
      raw.zone_or_grouping.trim().length > 0
        ? raw.zone_or_grouping.trim()
        : 'Bengaluru';

    const qualityRaw =
      typeof coords.quality === 'string' ? coords.quality.trim() : '';
    const locationQuality: HotspotLocationQuality =
      qualityRaw === 'osm_nominatim_geocode' ? 'geocoded' : 'approximate';

    const rawErrorM = coords.est_error_m;
    const locationErrorM =
      locationQuality === 'geocoded'
        ? FLOOD_RISK_CONFIG.geocodedErrorMeters
        : typeof rawErrorM === 'number' &&
            Number.isFinite(rawErrorM) &&
            rawErrorM > 0
          ? rawErrorM
          : FLOOD_RISK_CONFIG.defaultApproximateErrorMeters;

    const note = typeof raw.note === 'string' ? raw.note : '';
    const isCorridor = note.toLowerCase().includes('corridor');

    const observedIds = Array.isArray(raw.observed_events)
      ? raw.observed_events
      : [];
    const resolvedEvents: HotspotEventSummary[] = [];
    let floodEventCount = 0;

    for (const evId of observedIds) {
      if (typeof evId !== 'string') continue;
      const found = eventById.get(evId);
      if (!found) continue;
      if (found.kind === 'flood_event') {
        floodEventCount++;
        resolvedEvents.push(found.summary);
      }
    }

    // Sort events descending by date string so most recent comes first
    resolvedEvents.sort((a, b) => b.date.localeCompare(a.date));
    const lastEventDate =
      resolvedEvents.length > 0 && resolvedEvents[0].date
        ? resolvedEvents[0].date
        : null;

    const classification =
      typeof raw.classification === 'string' ? raw.classification.trim() : '';
    const susceptibility = classifySusceptibility(
      classification,
      floodEventCount
    );

    hotspots.push({
      id,
      name,
      zone,
      lat,
      lng,
      locationQuality,
      locationErrorM,
      isCorridor,
      susceptibility,
      eventCount: floodEventCount,
      lastEventDate,
      events: resolvedEvents,
      sources: resolveSourcesByIds(raw.sources, sourceById),
    });
  }

  const isDev =
    typeof import.meta !== 'undefined' &&
    Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  if (isDev) {
    console.info(
      `[FloodRoute] Loaded ${hotspots.length} waterlogging hotspots (${skippedCount} skipped)`
    );
  }

  return hotspots;
}
