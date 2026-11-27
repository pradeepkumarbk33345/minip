import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  ROAD_REPORT_META,
  RoadReport,
  formatReportAge,
  formatReportRemaining,
} from '../utils/reports';

const REPORT_PANE_NAME = 'reportPane';
const REPORT_PANE_Z_INDEX = '390';

interface ReportLayerProps {
  map: L.Map | null;
  reports: RoadReport[];
  nowTick: number;
}

function buildReportPopupElement(
  report: RoadReport,
  now: number
): HTMLElement {
  const meta = ROAD_REPORT_META[report.reason];

  const container = document.createElement('div');
  container.className = 'report-popup';

  const header = document.createElement('div');
  header.className = 'report-popup-header';

  const badge = document.createElement('span');
  badge.className = 'report-popup-dot';
  badge.style.backgroundColor = meta.fillColor;
  badge.style.borderColor = meta.strokeColor;

  const title = document.createElement('h3');
  title.className = 'report-popup-title';
  title.textContent = meta.label;

  header.append(badge, title);
  container.append(header);

  const metaGroup = document.createElement('div');
  metaGroup.className = 'report-popup-meta';

  const reportedEl = document.createElement('p');
  reportedEl.className = 'report-popup-line';
  reportedEl.textContent = `Reported ${formatReportAge(report.createdAt, now)}`;

  const expiresEl = document.createElement('p');
  expiresEl.className = 'report-popup-line';
  expiresEl.textContent = formatReportRemaining(report.expiresAt, now);

  metaGroup.append(reportedEl, expiresEl);
  container.append(metaGroup);

  const sourceEl = document.createElement('p');
  sourceEl.className = 'report-popup-source';
  sourceEl.textContent = 'Your report (stored on this device)';
  container.append(sourceEl);

  return container;
}

export function ReportLayer({ map, reports, nowTick }: ReportLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const paneRef = useRef<HTMLElement | null>(null);

  // Set up dedicated reportPane (zIndex 390) above routePane (380) and below user GPS dot (overlayPane 400)
  useEffect(() => {
    if (!map) return;

    let pane = map.getPane(REPORT_PANE_NAME);
    if (!pane) {
      pane = map.createPane(REPORT_PANE_NAME);
    }
    pane.style.zIndex = REPORT_PANE_Z_INDEX;
    paneRef.current = pane;

    const layerGroup = L.layerGroup().addTo(map);
    layerGroupRef.current = layerGroup;

    return () => {
      layerGroup.clearLayers();
      layerGroup.removeFrom(map);
      markersByIdRef.current.clear();
      layerGroupRef.current = null;
      if (paneRef.current) {
        paneRef.current.replaceChildren();
        paneRef.current = null;
      }
    };
  }, [map]);

  // Sync active road report markers without duplicates
  useEffect(() => {
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    const activeIds = new Set<string>();

    for (const report of reports) {
      activeIds.add(report.id);
      const meta = ROAD_REPORT_META[report.reason];
      const existingMarker = markersByIdRef.current.get(report.id);

      if (existingMarker) {
        existingMarker.setLatLng([report.lat, report.lng]);
        existingMarker.setStyle({
          color: '#ffffff',
          fillColor: meta.fillColor,
        });
        existingMarker.setPopupContent(
          buildReportPopupElement(report, nowTick)
        );
      } else {
        const marker = L.circleMarker([report.lat, report.lng], {
          pane: REPORT_PANE_NAME,
          radius: 9,
          color: '#ffffff',
          weight: 2.5,
          opacity: 1,
          fillColor: meta.fillColor,
          fillOpacity: 0.96,
          interactive: true,
        });

        marker.bindTooltip(meta.label, {
          direction: 'top',
          offset: [0, -10],
          pane: REPORT_PANE_NAME,
        });

        marker.bindPopup(buildReportPopupElement(report, nowTick), {
          maxWidth: 260,
          closeButton: true,
        });

        marker.addTo(layerGroup);
        markersByIdRef.current.set(report.id, marker);
      }
    }

    for (const [id, marker] of markersByIdRef.current.entries()) {
      if (!activeIds.has(id)) {
        layerGroup.removeLayer(marker);
        markersByIdRef.current.delete(id);
      }
    }
  }, [map, reports, nowTick]);

  return null;
}
