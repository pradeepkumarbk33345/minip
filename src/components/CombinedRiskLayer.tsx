import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Car,
  Construction,
  Droplets,
  Siren,
  TriangleAlert,
} from 'lucide-react';
import { COMBINED_RISK_COLORS } from '../config/combinedRiskConfig';
import { CombinedRiskPoint } from '../utils/combinedRisk';
import { useOverlayInsets } from './layout/MapOverlayLayout';

const COMBINED_PANE_NAME = 'combinedRiskPane';
const COMBINED_PANE_Z_INDEX = '387';

interface CombinedRiskLayerProps {
  map: L.Map | null;
  points: readonly CombinedRiskPoint[];
  visible: boolean;
  lastUpdated: Date | null;
}

function createCombinedDivIcon(point: CombinedRiskPoint): L.DivIcon {
  const { level, primaryIcon } = point;
  const isRed = level === 'RED';
  const isGreen = level === 'GREEN';
  const size: [number, number] = isRed ? [30, 30] : isGreen ? [14, 14] : [24, 24];
  const anchor: [number, number] = isRed ? [15, 15] : isGreen ? [7, 7] : [12, 12];

  let iconSvg = '';
  if (!isGreen) {
    if (primaryIcon === 'accident') iconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    else if (primaryIcon === 'traffic') iconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.5-1.2-.7-1.9-.7H7c-.6 0-1.2.3-1.6.8L2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>';
    else if (primaryIcon === 'road') iconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m2 22 10-20 10 20"/><path d="M12 2v20"/></svg>';
    else if (primaryIcon === 'vip') iconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 18h8"/><path d="M3 22h18"/><path d="M14 22a7 7 0 1 0 0-14h-1"/><path d="M9 14h2"/><path d="M9 10h2"/></svg>';
    else iconSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>';
  }

  const colorMeta = COMBINED_RISK_COLORS[level];

  return L.divIcon({
    className: 'combined-risk-marker-wrap',
    iconSize: size,
    iconAnchor: anchor,
    html: isRed
      ? `<div class="combined-marker combined-${level.toLowerCase()}"><div class="combined-pulse"></div><div class="combined-core" style="background-color: ${colorMeta.hex};">${iconSvg}</div></div>`
      : isGreen
        ? `<div class="combined-marker combined-${level.toLowerCase()}"><div class="combined-core-green" style="background-color: ${colorMeta.hex};"></div></div>`
        : `<div class="combined-marker combined-${level.toLowerCase()}"><div class="combined-core" style="background-color: ${colorMeta.hex};">${iconSvg}</div></div>`,
  });
}

function buildPopupElement(point: CombinedRiskPoint, lastUpdated: Date | null): HTMLElement {
  const colorMeta = COMBINED_RISK_COLORS[point.level];

  const container = document.createElement('div');
  container.className = 'combined-popup';

  const header = document.createElement('div');
  header.className = 'combined-popup-header';
  header.style.backgroundColor = colorMeta.hex;

  const title = document.createElement('h3');
  title.className = 'combined-popup-title';
  title.textContent = colorMeta.label;
  header.append(title);
  container.append(header);

  const body = document.createElement('div');
  body.className = 'combined-popup-body';

  const list = document.createElement('ul');
  list.className = 'combined-popup-reasons';

  for (const reason of point.reasons) {
    const li = document.createElement('li');
    li.textContent = reason;
    list.append(li);
  }
  body.append(list);

  if (point.isApproximate) {
    const approx = document.createElement('p');
    approx.className = 'combined-popup-approx';
    approx.textContent = 'Location approximate';
    body.append(approx);
  }

  const footer = document.createElement('div');
  footer.className = 'combined-popup-footer';
  const updatedText = lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
  footer.textContent = updatedText;
  body.append(footer);

  container.append(body);
  return container;
}

export function CombinedRiskLayer({
  map,
  points,
  visible,
  lastUpdated,
}: CombinedRiskLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const paneRef = useRef<HTMLElement | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(() => (map ? map.getZoom() : 12));
  const overlayInsets = useOverlayInsets();
  const overlayInsetsRef = useRef(overlayInsets);

  useEffect(() => {
    overlayInsetsRef.current = overlayInsets;
  }, [overlayInsets]);

  useEffect(() => {
    if (!map) return;
    setMapZoom(map.getZoom());
    const handleZoomEnd = () => setMapZoom(map.getZoom());
    map.on('zoomend', handleZoomEnd);

    let pane = map.getPane(COMBINED_PANE_NAME);
    if (!pane) {
      pane = map.createPane(COMBINED_PANE_NAME);
    }
    pane.style.zIndex = COMBINED_PANE_Z_INDEX;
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

    const activeIds = new Set<string>();
    const showGreen = mapZoom >= 14;

    for (const pt of points) {
      if (pt.level === 'GREEN' && !showGreen) continue;
      activeIds.add(pt.id);

      const existing = markersByIdRef.current.get(pt.id);
      if (existing) {
        existing.setLatLng([pt.lat, pt.lng]);
        existing.setIcon(createCombinedDivIcon(pt));
        existing.setPopupContent(buildPopupElement(pt, lastUpdated));
      } else {
        const marker = L.marker([pt.lat, pt.lng], {
          pane: COMBINED_PANE_NAME,
          icon: createCombinedDivIcon(pt),
          zIndexOffset: pt.level === 'RED' ? 200 : pt.level === 'YELLOW' ? 100 : 0,
        });

        marker.bindPopup(buildPopupElement(pt, lastUpdated), {
          maxWidth: 280,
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
        markersByIdRef.current.set(pt.id, marker);
      }
    }

    for (const [id, marker] of markersByIdRef.current.entries()) {
      if (!activeIds.has(id)) {
        layerGroup.removeLayer(marker);
        markersByIdRef.current.delete(id);
      }
    }
  }, [map, points, visible, mapZoom, lastUpdated]);

  return null;
}
