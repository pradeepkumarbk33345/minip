import registerData from './waterlogging_register.json';
import csvText from './csvSource';
import { Hotspot } from '../utils/hotspots';
import {
  parseCsv,
  normalizeRoadMatchedRows,
  mergeHotspots,
  ImportReport,
} from '../utils/roadMatchedImport';

let _cachedHotspots: readonly Hotspot[] | null = null;
let _cachedReport: ImportReport | null = null;

export function buildHotspotDatabase(
  rawCsv: string = csvText,
  rawRegister: unknown = registerData
): {
  hotspots: readonly Hotspot[];
  report: ImportReport;
} {
  const parsedRows = parseCsv(rawCsv);
  const normalized = normalizeRoadMatchedRows(parsedRows);
  const merged = mergeHotspots(rawRegister, normalized.hotspots);

  const combinedReport: ImportReport = {
    totalRows: normalized.report.totalRows,
    validRows: normalized.report.validRows,
    skippedRows: normalized.report.skippedRows,
    lowConfidenceCount: normalized.report.lowConfidenceCount,
    duplicatesMergedCount: normalized.report.duplicatesMergedCount,
    matchedToRegisterCount: merged.report.matchedToRegisterCount,
    newHotspotsCount: merged.report.newHotspotsCount,
    ambiguousMatches: merged.report.ambiguousMatches,
  };

  const isDev =
    typeof process !== 'undefined'
      ? process.env.NODE_ENV !== 'production'
      : typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.DEV);

  if (isDev) {
    console.info(
      `[FloodRoute Hotspot Database] ${merged.mergedHotspots.length} hotspots (${combinedReport.matchedToRegisterCount} road-matched to register, ${combinedReport.newHotspotsCount} new, ${combinedReport.skippedRows.length} skipped, ${combinedReport.duplicatesMergedCount} duplicates merged)`
    );
    if (combinedReport.skippedRows.length > 0) {
      console.warn('[FloodRoute Hotspot Database] Skipped rows:', combinedReport.skippedRows);
    }
    if (combinedReport.ambiguousMatches.length > 0) {
      console.warn('[FloodRoute Hotspot Database] Ambiguous matches:', combinedReport.ambiguousMatches);
    }
  }

  return {
    hotspots: merged.mergedHotspots,
    report: combinedReport,
  };
}

export function getHotspots(): readonly Hotspot[] {
  if (!_cachedHotspots) {
    const res = buildHotspotDatabase();
    _cachedHotspots = res.hotspots;
    _cachedReport = res.report;
  }
  return _cachedHotspots;
}

export function getImportReport(): ImportReport {
  if (!_cachedReport) {
    const res = buildHotspotDatabase();
    _cachedHotspots = res.hotspots;
    _cachedReport = res.report;
  }
  return _cachedReport;
}
