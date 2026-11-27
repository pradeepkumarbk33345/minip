import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  FLOOD_RISK_CONFIG,
  HotspotRiskLevel,
} from '../config/floodRiskConfig';
import {
  AssessedHotspot,
  RainSimulationState,
  isRiskActive,
} from '../utils/floodRisk';
import { formatTimeHHMM } from '../utils/weather';
import { useOverlayInsets } from './layout/MapOverlayLayout';

const HOTSPOT_PANE_NAME = 'hotspotPane';
const HOTSPOT_PANE_Z_INDEX = '386';

interface HotspotLayerProps {
  map: L.Map | null;
  hotspots: AssessedHotspot[];
  visible: boolean;
  rainUpdatedAt: Date | null;
  simulation: RainSimulationState;
}

const RISK_LABELS: Record<HotspotRiskLevel, string> = {
  inactive: 'Inactive',
  watch: 'Watch (rain expected)',
  low: 'Low risk',
  moderate: 'Moderate risk',
  high: 'High risk',
  severe: 'Severe risk',
};

const APPROX_CIRCLE_COLORS: Record<HotspotRiskLevel, string> = {
  inactive: '#64748b',
  watch: '#2563eb',
  low: '#d97706',
  moderate: '#f59e0b',
  high: '#f97316',
  severe: '#dc2626',
};

function createHotspotDivIcon(risk: HotspotRiskLevel): L.DivIcon {
  const active = isRiskActive(risk);
  if (risk === 'watch') {
    return L.divIcon({
      className: 'hotspot-marker-wrapper',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<span class="hotspot-marker hotspot-level-watch"><span class="hotspot-watch-ring"></span><span class="hotspot-core"></span></span>`,
    });
  }

  return L.divIcon({
    className: 'hotspot-marker-wrapper',
    iconSize: active ? [24, 24] : [14, 14],
    iconAnchor: active ? [12, 12] : [7, 7],
    html: active
      ? `<span class="hotspot-marker hotspot-level-${risk}"><span class="hotspot-pulse"></span><span class="hotspot-core"></span></span>`
      : `<span class="hotspot-marker hotspot-level-${risk}"><span class="hotspot-core"></span></span>`,
  });
}

function isSafeHttpUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://');
}

function formatTooltipText(assessed: AssessedHotspot): string {
  const { hotspot, risk, delayRangeLabel } = assessed;
  if (risk === 'watch') {
    return `${hotspot.name} · rain expected`;
  }
  if (isRiskActive(risk)) {
    return `${hotspot.name} · ${RISK_LABELS[risk]} · ${delayRangeLabel}`;
  }
  if (risk === 'low') {
    return `${hotspot.name} · Low risk`;
  }
  return hotspot.name;
}

function buildHotspotPopupElement(
  assessed: AssessedHotspot,
  rainUpdatedAt: Date | null
): HTMLElement {
  const {
    hotspot,
    risk,
    rain,
    isActive,
    isApproximate,
    confirmedByReport,
    isSimulated,
    reasons,
    delayRangeLabel,
  } = assessed;

  const container = document.createElement('div');
  container.className = 'hotspot-popup';

  const header = document.createElement('div');
  header.className = 'hotspot-popup-header';

  const title = document.createElement('h3');
  title.className = 'hotspot-popup-title';
  title.textContent = hotspot.name;

  const sub = document.createElement('p');
  sub.className = 'hotspot-popup-sub';
  sub.textContent = `${hotspot.zone}${hotspot.isCorridor ? ' · Corridor' : ''}`;

  header.append(title, sub);
  container.append(header);

  const statusLine = document.createElement('p');
  statusLine.className = `hotspot-popup-status hotspot-status-${risk}`;
  statusLine.textContent = isActive
    ? `${RISK_LABELS[risk]} · ${delayRangeLabel}`
    : RISK_LABELS[risk];
  container.append(statusLine);

  if (reasons.length > 0) {
    const reasonEl = document.createElement('p');
    reasonEl.className = 'hotspot-popup-reasons';
    reasonEl.textContent = reasons.join(' · ');
    container.append(reasonEl);
  }

  const rainEl = document.createElement('p');
  rainEl.className = 'hotspot-popup-rain';
  rainEl.textContent = `Rain: ${rain.rainLast3h.toFixed(1)} mm last 3 h · ${rain.rainNext2h.toFixed(1)} mm next 2 h (${rain.rainChanceNext2h}%)`;
  container.append(rainEl);

  if (isApproximate) {
    const approxEl = document.createElement('p');
    approxEl.className = 'hotspot-popup-warning';
    const kmLabel = (hotspot.locationErrorM / 1000).toFixed(1);
    approxEl.textContent = `Location approximate (±${kmLabel} km)`;
    container.append(approxEl);
  }

  if (confirmedByReport) {
    const confirmedEl = document.createElement('p');
    confirmedEl.className = 'hotspot-popup-confirmed';
    confirmedEl.textContent = 'Confirmed by a recent report';
    container.append(confirmedEl);
  }

  const historyEl = document.createElement('p');
  historyEl.className = 'hotspot-popup-dates';
  if (hotspot.events.length > 0) {
    const items = hotspot.events.map((ev) =>
      ev.rainfall ? `${ev.date} (${ev.rainfall})` : ev.date
    );
    historyEl.textContent = `Past flood events (${hotspot.eventCount}): ${items.join('; ')}`;
  } else {
    historyEl.textContent = 'Past flood events: none dated in register';
  }
  container.append(historyEl);

  if (hotspot.sources.length > 0) {
    const sourcesWrap = document.createElement('div');
    sourcesWrap.className = 'hotspot-popup-sources';

    const sourcesHeading = document.createElement('span');
    sourcesHeading.className = 'hotspot-popup-sources-label';
    sourcesHeading.textContent = 'Sources';
    sourcesWrap.append(sourcesHeading);

    const list = document.createElement('ul');
    list.className = 'hotspot-popup-source-list';

    for (const src of hotspot.sources) {
      const li = document.createElement('li');
      const labelText = `${src.publisher} — ${src.title}`;
      if (isSafeHttpUrl(src.url)) {
        const anchor = document.createElement('a');
        anchor.href = src.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.className = 'hotspot-popup-link';
        anchor.textContent = labelText;
        li.append(anchor);
      } else {
        li.textContent = labelText;
      }
      list.append(li);
    }

    sourcesWrap.append(list);
    container.append(sourcesWrap);
  }

  const updatedEl = document.createElement('p');
  updatedEl.className = 'hotspot-popup-updated';
  updatedEl.textContent = isSimulated
    ? `Simulated rain · Data updated ${formatTimeHHMM(rainUpdatedAt)}`
    : `Data updated ${formatTimeHHMM(rainUpdatedAt)}`;
  container.append(updatedEl);

  return container;
}

export function HotspotLayer({
  map,
  hotspots,
  visible,
  rainUpdatedAt,
  simulation,
}: HotspotLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<
    Map<
      string,
      {
        marker: L.Marker;
        approxCircle: L.Circle | null;
        risk: HotspotRiskLevel;
      }
    >
  >(new Map());
  const simCircleRef = useRef<L.Circle | null>(null);
  const paneRef = useRef<HTMLElement | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(() => (map ? map.getZoom() : 12));
  const overlayInsets = useOverlayInsets();
  const overlayInsetsRef = useRef(overlayInsets);

  useEffect(() => {
    overlayInsetsRef.current = overlayInsets;
    for (const entry of markersByIdRef.current.values()) {
      const popup = entry.marker.getPopup();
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

  useEffect(() => {
    if (!map) return;

    setMapZoom(map.getZoom());
    const handleZoomEnd = () => {
      setMapZoom(map.getZoom());
    };
    map.on('zoomend', handleZoomEnd);

    let pane = map.getPane(HOTSPOT_PANE_NAME);
    if (!pane) {
      pane = map.createPane(HOTSPOT_PANE_NAME);
    }
    pane.style.zIndex = HOTSPOT_PANE_Z_INDEX;
    paneRef.current = pane;

    const layerGroup = L.layerGroup();
    layerGroupRef.current = layerGroup;

    return () => {
      map.off('zoomend', handleZoomEnd);
      layerGroup.clearLayers();
      layerGroup.removeFrom(map);
      markersByIdRef.current.clear();
      simCircleRef.current?.removeFrom(map);
      simCircleRef.current = null;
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

    const showInactive = mapZoom >= 13;
    const activeIds = new Set<string>();

    for (const assessed of hotspots) {
      const { hotspot, risk, isApproximate } = assessed;
      if (risk === 'inactive' && !showInactive) {
        continue;
      }
      activeIds.add(hotspot.id);

      const tooltipText = formatTooltipText(assessed);
      const zOffset = isRiskActive(risk) ? 120 : risk === 'watch' ? 60 : 0;
      const existing = markersByIdRef.current.get(hotspot.id);

      if (existing) {
        existing.marker.setLatLng([hotspot.lat, hotspot.lng]);
        if (existing.risk !== risk) {
          existing.marker.setIcon(createHotspotDivIcon(risk));
          existing.risk = risk;
        }
        existing.marker.setZIndexOffset(zOffset);
        existing.marker.setTooltipContent(tooltipText);
        existing.marker.setPopupContent(
          buildHotspotPopupElement(assessed, rainUpdatedAt)
        );

        if (isApproximate && existing.approxCircle) {
          existing.approxCircle.setLatLng([hotspot.lat, hotspot.lng]);
          existing.approxCircle.setRadius(hotspot.locationErrorM);
          existing.approxCircle.setStyle({
            color: APPROX_CIRCLE_COLORS[risk],
            opacity: isRiskActive(risk) || risk === 'watch' ? 0.65 : 0.25,
            fillColor: APPROX_CIRCLE_COLORS[risk],
            fillOpacity: isRiskActive(risk) ? 0.08 : 0.02,
          });
        }
      } else {
        let approxCircle: L.Circle | null = null;
        if (isApproximate) {
          approxCircle = L.circle([hotspot.lat, hotspot.lng], {
            pane: HOTSPOT_PANE_NAME,
            radius: hotspot.locationErrorM,
            color: APPROX_CIRCLE_COLORS[risk],
            weight: 1.5,
            dashArray: '5 5',
            opacity: isRiskActive(risk) || risk === 'watch' ? 0.65 : 0.25,
            fillColor: APPROX_CIRCLE_COLORS[risk],
            fillOpacity: isRiskActive(risk) ? 0.08 : 0.02,
            interactive: false,
          });
          approxCircle.addTo(layerGroup);
        }

        const marker = L.marker([hotspot.lat, hotspot.lng], {
          pane: HOTSPOT_PANE_NAME,
          icon: createHotspotDivIcon(risk),
          zIndexOffset: zOffset,
        });

        marker.bindTooltip(tooltipText, {
          direction: 'top',
          offset: [0, -8],
          pane: HOTSPOT_PANE_NAME,
        });

        marker.bindPopup(buildHotspotPopupElement(assessed, rainUpdatedAt), {
          maxWidth: 300,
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
        markersByIdRef.current.set(hotspot.id, { marker, approxCircle, risk });
      }
    }

    for (const [id, entry] of markersByIdRef.current.entries()) {
      if (!activeIds.has(id)) {
        layerGroup.removeLayer(entry.marker);
        if (entry.approxCircle) {
          layerGroup.removeLayer(entry.approxCircle);
        }
        markersByIdRef.current.delete(id);
      }
    }
  }, [map, hotspots, visible, mapZoom, rainUpdatedAt]);

  // Render optional 3 km simulation scope boundary circle on the map
  useEffect(() => {
    if (!map) return;

    const showSimCircle =
      simulation.preset !== 'off' &&
      simulation.scope === 'point' &&
      simulation.center !== null;

    if (!showSimCircle || !simulation.center) {
      if (simCircleRef.current) {
        simCircleRef.current.removeFrom(map);
        simCircleRef.current = null;
      }
      return;
    }

    if (simCircleRef.current) {
      simCircleRef.current.setLatLng([
        simulation.center.lat,
        simulation.center.lng,
      ]);
    } else {
      simCircleRef.current = L.circle(
        [simulation.center.lat, simulation.center.lng],
        {
          pane: HOTSPOT_PANE_NAME,
          radius: FLOOD_RISK_CONFIG.simulation.radiusMeters,
          color: '#dc2626',
          weight: 2,
          dashArray: '6 4',
          opacity: 0.75,
          fillColor: '#ef4444',
          fillOpacity: 0.08,
          interactive: false,
        }
      ).addTo(map);
    }
  }, [map, simulation]);

  return null;
}
