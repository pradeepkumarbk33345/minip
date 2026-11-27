import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ROAD_REPORT_META,
  RoadReport,
  formatReportAge,
  formatReportRemaining,
  formatStoppedDuration,
} from '../utils/reports';
import { useOverlayInsets } from './layout/MapOverlayLayout';

const REPORT_PANE_NAME = 'reportPane';
const REPORT_PANE_Z_INDEX = '390';

interface ReportLayerProps {
  map: L.Map | null;
  reports: RoadReport[];
  visible: boolean;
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

  const stoppedMs = report.stoppedForMs ?? report.durationStoppedMs;
  if (stoppedMs !== undefined) {
    const stoppedEl = document.createElement('p');
    stoppedEl.className = 'report-popup-line';
    stoppedEl.textContent = `Stopped for ${formatStoppedDuration(stoppedMs)}`;
    metaGroup.append(stoppedEl);
  }

  container.append(metaGroup);

  const sourceEl = document.createElement('p');
  sourceEl.className = 'report-popup-source';
  sourceEl.textContent = 'Your report (stored on this device)';
  container.append(sourceEl);

  return container;
}

export function ReportLayer({
  map,
  reports,
  visible,
  nowTick,
}: ReportLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const paneRef = useRef<HTMLElement | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(() => (map ? map.getZoom() : 12));
  const overlayInsets = useOverlayInsets();
  const overlayInsetsRef = useRef(overlayInsets);

  useEffect(() => {
    overlayInsetsRef.current = overlayInsets;
    for (const marker of markersByIdRef.current.values()) {
      const popup = marker.getPopup();
      if (popup) {
        popup.options.autoPanPaddingTopLeft = L.point(
          overlayInsets.paddingTopLeft[0],
          overlayInsets.paddingTopLeft[1]
        );
        popup.options.autoPanPaddingBottomRight = L.point(
          overlayInsets.paddingBottomRight[0],
          overlayInsets.paddingBottomRight[1]
        );
      }
    }
  }, [overlayInsets]);

  // Set up dedicated reportPane (zIndex 390) above hotspotPane (386) and below user GPS dot (overlayPane 400)
  useEffect(() => {
    if (!map) return;

    setMapZoom(map.getZoom());
    const handleZoomEnd = () => {
      setMapZoom(map.getZoom());
    };
    map.on('zoomend', handleZoomEnd);

    let pane = map.getPane(REPORT_PANE_NAME);
    if (!pane) {
      pane = map.createPane(REPORT_PANE_NAME);
    }
    pane.style.zIndex = REPORT_PANE_Z_INDEX;
    paneRef.current = pane;

    const layerGroup = L.layerGroup();
    layerGroupRef.current = layerGroup;

    return () => {
      map.off('zoomend', handleZoomEnd);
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

  // Sync active road report markers without duplicates; below zoom 13 show only accident and waterlogging
  useEffect(() => {
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    if (!visible) {
      if (map.hasLayer(layerGroup)) {
        layerGroup.removeFrom(map);
      }
      return;
    }

    if (!map.hasLayer(layerGroup)) {
      layerGroup.addTo(map);
    }

    const showAllTypes = mapZoom >= 13;
    const activeIds = new Set<string>();

    for (const report of reports) {
      if (
        !showAllTypes &&
        report.reason !== 'accident' &&
        report.reason !== 'waterlogging'
      ) {
        continue;
      }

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
          autoPanPaddingTopLeft: L.point(
            overlayInsetsRef.current.paddingTopLeft[0],
            overlayInsetsRef.current.paddingTopLeft[1]
          ),
          autoPanPaddingBottomRight: L.point(
            overlayInsetsRef.current.paddingBottomRight[0],
            overlayInsetsRef.current.paddingBottomRight[1]
          ),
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
  }, [map, reports, visible, mapZoom, nowTick]);

  return null;
}
