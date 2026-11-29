import { FLOOD_RISK_CONFIG, Susceptibility } from '../config/floodRiskConfig';
import { calculateDistanceMeters, isValidCoordinate } from './geolocation';
import { Hotspot, loadHotspots } from './hotspots';

export interface RoadMatchedHotspot {
  id?: string;
  name: string;
  lat: number;
  lng: number;
  originalLat?: number;
  originalLng?: number;
  roadName?: string;
  osmWayId?: string;
  matchDistanceM?: number;
  matchConfidence?: string;
  roadGeometry?: [number, number][]; // [lat, lng][]
  zone?: string;
  classification?: string;
  sourceIds?: string[];
  eventIds?: string[];
  isLowConfidence?: boolean;
}

export interface SkippedRow {
  rowNumber: number; // 1-based data row number in CSV
  reason: string;
  raw?: Record<string, string>;
}

export interface AmbiguousMatch {
  csvName: string;
  candidateIds: string[];
}

export interface ImportReport {
  totalRows: number;
  validRows: number;
  skippedRows: SkippedRow[];
  lowConfidenceCount: number;
  duplicatesMergedCount: number;
  matchedToRegisterCount: number;
  newHotspotsCount: number;
  ambiguousMatches: AmbiguousMatch[];
}

/**
 * RFC-4180-compliant pure CSV parser.
 * Handles quoted fields, commas and newlines inside quotes, escaped quotes (""),
 * UTF-8 BOM, CRLF (\r\n) or LF (\n) line endings, and trailing empty lines.
 */
export function parseCsv(text: string): string[][] {
  if (!text) return [];

  // Strip UTF-8 Byte Order Mark if present
  let input = text;
  if (input.charCodeAt(0) === 0xfeff) {
    input = input.slice(1);
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const char = input[i];

    if (inQuotes) {
      if (char === '"') {
        if (i + 1 < len && input[i + 1] === '"') {
          // Escaped quote: "" -> "
          currentField += '"';
          i += 2;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
        }
      } else {
        currentField += char;
        i++;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
      } else if (char === ',') {
        currentRow.push(currentField);
        currentField = '';
        i++;
      } else if (char === '\r') {
        if (i + 1 < len && input[i + 1] === '\n') {
          i++;
        }
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else if (char === '\n') {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = '';
        i++;
      } else {
        currentField += char;
        i++;
      }
    }
  }

  // Push final field/row if not empty
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Filter out trailing empty rows
  while (
    rows.length > 0 &&
    (rows[rows.length - 1].length === 0 ||
      (rows[rows.length - 1].length === 1 && rows[rows.length - 1][0].trim() === ''))
  ) {
    rows.pop();
  }

  return rows;
}

/**
 * Parse WKT LINESTRING or GeoJSON into [lat, lng][].
 * Longitude is first in WKT and GeoJSON, so we swap to [lat, lng].
 */
export function parseRoadGeometry(raw: unknown): [number, number][] | undefined {
  if (!raw) return undefined;
  if (Array.isArray(raw)) {
    // Already an array of points
    if (raw.length === 0) return undefined;
    if (Array.isArray(raw[0]) && typeof raw[0][0] === 'number') {
      return raw as [number, number][];
    }
    return undefined;
  }

  if (typeof raw !== 'string') return undefined;
  const str = raw.trim();
  if (!str) return undefined;

  // 1. Try WKT LINESTRING(lon lat, lon lat, ...)
  const wktMatch = str.match(/LINESTRING\s*\(\s*([^)]+)\s*\)/i);
  if (wktMatch) {
    const coordPairs = wktMatch[1].split(',');
    const points: [number, number][] = [];
    for (const pair of coordPairs) {
      const parts = pair.trim().split(/\s+/);
      if (parts.length >= 2) {
        const lon = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        if (!isNaN(lat) && !isNaN(lon) && isValidCoordinate(lat, lon)) {
          points.push([lat, lon]);
        }
      }
    }
    return points.length >= 2 ? points : undefined;
  }

  // 2. Try GeoJSON LineString (stringified JSON)
  if (str.startsWith('{') || str.startsWith('[')) {
    try {
      const json = JSON.parse(str);
      const coords =
        json && typeof json === 'object' && 'coordinates' in json
          ? (json.coordinates as unknown[])
          : Array.isArray(json)
            ? json
            : null;

      if (Array.isArray(coords)) {
        const points: [number, number][] = [];
        for (const item of coords) {
          if (Array.isArray(item) && item.length >= 2) {
            const lon = typeof item[0] === 'number' ? item[0] : parseFloat(String(item[0]));
            const lat = typeof item[1] === 'number' ? item[1] : parseFloat(String(item[1]));
            if (!isNaN(lat) && !isNaN(lon) && isValidCoordinate(lat, lon)) {
              points.push([lat, lon]);
            }
          }
        }
        return points.length >= 2 ? points : undefined;
      }
    } catch {
      // Not valid JSON
    }
  }

  return undefined;
}

export function normalizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[_\-.,'"/\\()[\]]/g, ' ')
    .replace(/\bjn\b/g, 'junction')
    .replace(/\bjunc\b/g, 'junction')
    .replace(/\brd\b/g, 'road')
    .replace(/\bcross\b/g, 'cross')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'hotspot';
}

export function generateDeterministicId(name: string, lat: number, lng: number): string {
  const slug = slugify(name);
  const lat3dp = lat.toFixed(3);
  const lng3dp = lng.toFixed(3);
  return `road_${slug}_${lat3dp}_${lng3dp}`;
}

/**
 * Normalizes rows from parsed CSV with case-insensitive column mapping and validation.
 */
export function normalizeRoadMatchedRows(rows: string[][]): {
  hotspots: RoadMatchedHotspot[];
  report: ImportReport;
} {
  const skippedRows: SkippedRow[] = [];
  const validCandidates: RoadMatchedHotspot[] = [];
  let lowConfidenceCount = 0;

  if (rows.length < 2) {
    return {
      hotspots: [],
      report: {
        totalRows: 0,
        validRows: 0,
        skippedRows: [],
        lowConfidenceCount: 0,
        duplicatesMergedCount: 0,
        matchedToRegisterCount: 0,
        newHotspotsCount: 0,
        ambiguousMatches: [],
      },
    };
  }

  const rawHeader = rows[0];
  const colIndexMap = new Map<string, number>();
  rawHeader.forEach((col, idx) => {
    colIndexMap.set(col.toLowerCase().trim(), idx);
  });

  const getCol = (row: string[], aliases: string[]): string | undefined => {
    for (const alias of aliases) {
      const idx = colIndexMap.get(alias.toLowerCase());
      if (idx !== undefined && idx < row.length) {
        const val = row[idx];
        if (val !== undefined && val.trim().length > 0) {
          return val.trim();
        }
      }
    }
    return undefined;
  };

  const totalDataRows = rows.length - 1;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const rowNumber = r + 1; // 1-based CSV line number (including header)

    // Skip blank lines
    if (row.length === 0 || (row.length === 1 && row[0].trim() === '')) {
      continue;
    }

    const rawId = getCol(row, ['id', 'hotspot_id', 'hotspotid']);
    const rawName = getCol(row, ['location', 'name', 'hotspot_name', 'title']);
    const rawLat = getCol(row, ['latitude', 'lat', 'snapped_lat', 'matched_lat', 'y']);
    const rawLng = getCol(row, ['longitude', 'lon', 'lng', 'snapped_lon', 'snapped_lng', 'matched_lon', 'matched_lng', 'x']);
    const rawOrigLat = getCol(row, ['original_lat', 'original_latitude', 'raw_lat', 'orig_lat']);
    const rawOrigLng = getCol(row, ['original_lon', 'original_lng', 'original_longitude', 'raw_lon', 'raw_lng', 'orig_lon', 'orig_lng']);
    const rawRoadName = getCol(row, ['road_name', 'road', 'street', 'highway']);
    const rawOsmWayId = getCol(row, ['nearest_road_osm_id', 'osm_way_id', 'osm_id', 'way_id']);
    const rawDistance = getCol(row, ['nearest_road_distance_m', 'distance_m', 'match_distance_m', 'distance']);
    const rawStatus = getCol(row, ['road_match_status', 'confidence', 'match_confidence', 'status']);
    const rawGeom = getCol(row, ['geometry', 'road_geometry', 'wkt', 'geojson', 'polyline']);
    const rawZone = getCol(row, ['zone', 'zone_or_grouping', 'grouping']);
    const rawClass = getCol(row, ['classification', 'susceptibility']);
    const rawSources = getCol(row, ['source_files', 'sources', 'source', 'source_file']);
    const rawEvents = getCol(row, ['event_ids', 'events', 'observed_events']);

    // Validation 1: Must have name or id
    if (!rawName && !rawId) {
      skippedRows.push({
        rowNumber,
        reason: 'Missing both name and id',
      });
      continue;
    }

    // Validation 2: Numeric coordinates
    const lat = rawLat !== undefined ? parseFloat(rawLat) : NaN;
    const lng = rawLng !== undefined ? parseFloat(rawLng) : NaN;
    if (isNaN(lat) || isNaN(lng) || !isValidCoordinate(lat, lng)) {
      skippedRows.push({
        rowNumber,
        reason: 'Missing or non-numeric coordinates',
      });
      continue;
    }

    // Validation 3: Within Bengaluru bounding box
    const bounds = FLOOD_RISK_CONFIG.bengaluruBounds;
    if (lat < bounds.minLat || lat > bounds.maxLat || lng < bounds.minLng || lng > bounds.maxLng) {
      skippedRows.push({
        rowNumber,
        reason: `Coordinates (${lat}, ${lng}) outside Bengaluru box [${bounds.minLat}-${bounds.maxLat}, ${bounds.minLng}-${bounds.maxLng}]`,
      });
      continue;
    }

    const origLat = rawOrigLat !== undefined ? parseFloat(rawOrigLat) : undefined;
    const origLng = rawOrigLng !== undefined ? parseFloat(rawOrigLng) : undefined;
    const matchDistanceM = rawDistance !== undefined ? parseFloat(rawDistance) : undefined;
    const isLowConfidence = matchDistanceM !== undefined && !isNaN(matchDistanceM) && matchDistanceM > 150;
    if (isLowConfidence) {
      lowConfidenceCount++;
    }

    const roadGeometry = parseRoadGeometry(rawGeom);

    const sourceIds: string[] = [];
    if (rawSources) {
      sourceIds.push(...rawSources.split(/[,;]/).map((s) => s.trim()).filter(Boolean));
    }

    const eventIds: string[] = [];
    if (rawEvents) {
      eventIds.push(...rawEvents.split(/[,;]/).map((s) => s.trim()).filter(Boolean));
    }

    validCandidates.push({
      id: rawId,
      name: rawName || rawId || 'Hotspot',
      lat,
      lng,
      originalLat: !isNaN(origLat ?? NaN) ? origLat : undefined,
      originalLng: !isNaN(origLng ?? NaN) ? origLng : undefined,
      roadName: rawRoadName,
      osmWayId: rawOsmWayId,
      matchDistanceM: !isNaN(matchDistanceM ?? NaN) ? matchDistanceM : undefined,
      matchConfidence: rawStatus,
      roadGeometry,
      zone: rawZone,
      classification: rawClass,
      sourceIds: sourceIds.length > 0 ? sourceIds : undefined,
      eventIds: eventIds.length > 0 ? eventIds : undefined,
      isLowConfidence,
    });
  }

  // Duplicate merging: merge exact duplicates (same normalized name within 50 m), keeping best match
  const deduped: RoadMatchedHotspot[] = [];
  let duplicatesMergedCount = 0;

  for (const candidate of validCandidates) {
    const norm = normalizeName(candidate.name);
    const existingIdx = deduped.findIndex((d) => {
      if (normalizeName(d.name) !== norm) return false;
      const dist = calculateDistanceMeters(
        { lat: d.lat, lng: d.lng },
        { lat: candidate.lat, lng: candidate.lng }
      );
      return dist <= 50;
    });

    if (existingIdx !== -1) {
      duplicatesMergedCount++;
      const existing = deduped[existingIdx];
      // Keep best match: prefer lower matchDistanceM, or one with road geometry
      const existingDist = existing.matchDistanceM ?? Infinity;
      const candidateDist = candidate.matchDistanceM ?? Infinity;
      if (candidateDist < existingDist || (!existing.roadGeometry && candidate.roadGeometry)) {
        deduped[existingIdx] = candidate;
      }
    } else {
      deduped.push(candidate);
    }
  }

  return {
    hotspots: deduped,
    report: {
      totalRows: totalDataRows,
      validRows: deduped.length,
      skippedRows,
      lowConfidenceCount,
      duplicatesMergedCount,
      matchedToRegisterCount: 0,
      newHotspotsCount: 0,
      ambiguousMatches: [],
    },
  };
}

/**
 * Merges road-matched hotspots with the existing waterlogging register.
 * Preserves all register IDs, classifications, event histories, and sources.
 */
export function mergeHotspots(
  registerData: unknown,
  roadMatched: RoadMatchedHotspot[]
): {
  mergedHotspots: Hotspot[];
  report: ImportReport;
} {
  const baseHotspots = loadHotspots(registerData);
  const matchedRegisterHotspots = new Map<string, Hotspot>();
  const unmatchedRoadPoints: RoadMatchedHotspot[] = [];
  const ambiguousMatches: AmbiguousMatch[] = [];

  // Index base register hotspots for rapid lookup
  const registerById = new Map<string, Hotspot>();
  baseHotspots.forEach((h) => registerById.set(h.id, h));

  // Track which register hotspots have been matched
  const matchedRegisterIds = new Set<string>();

  for (const rm of roadMatched) {
    let matchedRegister: Hotspot | null = null;

    // 1. Match by id/hotspot_id if present in register
    if (rm.id && registerById.has(rm.id)) {
      matchedRegister = registerById.get(rm.id)!;
    }

    // 2. Otherwise match by normalized name AND distance <= 1500m
    if (!matchedRegister) {
      const rmNorm = normalizeName(rm.name);
      const nameCandidates = baseHotspots.filter((h) => {
        const hNorm = normalizeName(h.name);
        const nameMatches = hNorm === rmNorm || hNorm.includes(rmNorm) || rmNorm.includes(hNorm);
        if (!nameMatches) return false;
        const d = calculateDistanceMeters({ lat: h.lat, lng: h.lng }, { lat: rm.lat, lng: rm.lng });
        return d <= 1500;
      });

      if (nameCandidates.length === 1) {
        matchedRegister = nameCandidates[0];
      } else if (nameCandidates.length > 1) {
        ambiguousMatches.push({
          csvName: rm.name,
          candidateIds: nameCandidates.map((c) => c.id),
        });
      }
    }

    // 3. Otherwise match by nearest hotspot within 300m
    if (!matchedRegister) {
      const nearCandidates = baseHotspots
        .map((h) => ({
          h,
          d: calculateDistanceMeters({ lat: h.lat, lng: h.lng }, { lat: rm.lat, lng: rm.lng }),
        }))
        .filter((c) => c.d <= 300)
        .sort((a, b) => a.d - b.d);

      if (nearCandidates.length === 1) {
        matchedRegister = nearCandidates[0].h;
      } else if (nearCandidates.length > 1) {
        // If candidates are ambiguously close (< 10m difference), log as ambiguous
        if (nearCandidates[1].d - nearCandidates[0].d < 10) {
          ambiguousMatches.push({
            csvName: rm.name,
            candidateIds: nearCandidates.map((c) => c.h.id),
          });
        } else {
          matchedRegister = nearCandidates[0].h;
        }
      }
    }

    if (matchedRegister) {
      // Check if this register hotspot was already matched by an earlier CSV row
      const existingMatched = matchedRegisterHotspots.get(matchedRegister.id);
      if (existingMatched) {
        // Compare to keep the best road match (e.g. closer matchDistanceM)
        const oldDist = existingMatched.locationErrorM;
        const newDist = rm.isLowConfidence ? 150 : Math.max(rm.matchDistanceM ?? 30, 30);
        if (newDist < oldDist) {
          // Replace with better match
          matchedRegisterHotspots.set(matchedRegister.id, {
            ...matchedRegister,
            lat: rm.lat,
            lng: rm.lng,
            locationQuality: 'road_matched',
            locationErrorM: newDist,
            roadName: rm.roadName,
            osmWayId: rm.osmWayId,
            roadGeometry: rm.roadGeometry,
          });
        }
      } else {
        matchedRegisterIds.add(matchedRegister.id);
        const locationErrorM = rm.isLowConfidence
          ? 150
          : Math.max(rm.matchDistanceM ?? 30, 30);

        matchedRegisterHotspots.set(matchedRegister.id, {
          ...matchedRegister,
          lat: rm.lat,
          lng: rm.lng,
          locationQuality: 'road_matched',
          locationErrorM,
          roadName: rm.roadName,
          osmWayId: rm.osmWayId,
          roadGeometry: rm.roadGeometry,
        });
      }
    } else {
      unmatchedRoadPoints.push(rm);
    }
  }

  // Build the final merged list:
  // 1. Matched register hotspots (with updated road coordinates and attributes)
  // 2. Unmatched register hotspots (kept unchanged with old quality)
  // 3. New hotspots from unmatched CSV rows (deterministic IDs)
  const result: Hotspot[] = [];

  for (const base of baseHotspots) {
    if (matchedRegisterHotspots.has(base.id)) {
      result.push(matchedRegisterHotspots.get(base.id)!);
    } else {
      result.push(base);
    }
  }

  let newHotspotsCount = 0;
  for (const rm of unmatchedRoadPoints) {
    const id = generateDeterministicId(rm.name, rm.lat, rm.lng);
    const locationErrorM = rm.isLowConfidence
      ? 150
      : Math.max(rm.matchDistanceM ?? 30, 30);

    const susceptibility: Susceptibility =
      rm.classification === 'very_high' || rm.classification === 'high' || rm.classification === 'medium'
        ? (rm.classification as Susceptibility)
        : 'medium';

    result.push({
      id,
      name: rm.name,
      zone: rm.zone || 'Bengaluru',
      lat: rm.lat,
      lng: rm.lng,
      locationQuality: 'road_matched',
      locationErrorM,
      isCorridor: false,
      susceptibility,
      eventCount: 0,
      lastEventDate: null,
      events: [],
      sources: [
        {
          publisher: 'road_matched_csv',
          title: 'Road-Matched Hotspot Import',
          url: '',
          tier: 3,
        },
      ],
      roadName: rm.roadName,
      osmWayId: rm.osmWayId,
      roadGeometry: rm.roadGeometry,
    });
    newHotspotsCount++;
  }

  const report: ImportReport = {
    totalRows: roadMatched.length,
    validRows: roadMatched.length,
    skippedRows: [],
    lowConfidenceCount: roadMatched.filter((r) => r.isLowConfidence).length,
    duplicatesMergedCount: 0,
    matchedToRegisterCount: matchedRegisterIds.size,
    newHotspotsCount,
    ambiguousMatches,
  };

  return {
    mergedHotspots: result,
    report,
  };
}
