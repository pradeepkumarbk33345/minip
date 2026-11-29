import { useEffect, useRef } from 'react';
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
import { calculateDistanceMeters, isValidCoordinate, GeoPoint } from '../utils/geolocation';
import { Hotspot } from '../utils/hotspots';
import { FeedbackType } from '../shared/hotspotFeedback';

const HOTSPOT_PANE_NAME = 'hotspotPane';
const HOTSPOT_PANE_Z_INDEX = '386';

export type SubmitFeedbackFn = (
  hotspotId: string,
  type: FeedbackType
) => Promise<{ message?: string } | void | undefined>;

interface HotspotLayerProps {
  map: L.Map | null;
  hotspots: AssessedHotspot[];
  visible: boolean;
  rainUpdatedAt: Date | null;
  simulation: RainSimulationState;
  livePosition?: GeoPoint | null;
  communityOverrides?: Record<string, any>;
  onSubmitFeedback?: SubmitFeedbackFn;
  onShowToast?: (message: string) => void;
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

function getLocationQualityLabel(hotspot: Hotspot): string {
  if (hotspot.locationQuality === 'road_matched') {
    if (hotspot.locationErrorM >= 150) {
      return 'Low-confidence road match';
    }
    return 'Road-matched location';
  }
  if (hotspot.locationQuality === 'approximate') {
    return 'Location approximate (±1.5 km)';
  }
  return 'Road-matched location';
}

function buildHotspotPopupElement(
  assessed: AssessedHotspot,
  rainUpdatedAt: Date | null,
  livePosition: GeoPoint | null | undefined,
  communityData: any,
  onSubmitFeedback?: SubmitFeedbackFn,
  onShowToast?: (message: string) => void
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
  const hasRoad = Boolean(hotspot.roadName && hotspot.roadName.trim().length > 0);
  const roadAlreadyInName = hasRoad && hotspot.name.toLowerCase().includes(hotspot.roadName!.toLowerCase().trim());
  title.textContent = hasRoad && !roadAlreadyInName
    ? `${hotspot.roadName} — near ${hotspot.name}`
    : hotspot.name;

  const sub = document.createElement('p');
  sub.className = 'hotspot-popup-sub';
  sub.textContent = `${hotspot.zone}${hotspot.isCorridor ? ' · Corridor' : ''}`;

  const qualityBadge = document.createElement('p');
  qualityBadge.className = 'hotspot-popup-quality text-[11px] font-medium text-slate-500 mt-0.5';
  qualityBadge.textContent = getLocationQualityLabel(hotspot);

  header.append(title, sub, qualityBadge);
  container.append(header);

  // Community badge & status
  const comm = communityData?.[hotspot.id];
  if (comm && comm.status !== 'normal') {
    const badge = document.createElement('div');
    badge.className = `hotspot-popup-badge badge-${comm.status}`;
    badge.textContent =
      comm.status === 'confirmed'
        ? 'Recently confirmed'
        : comm.status === 'improving'
          ? 'Improving'
          : comm.status === 'dormant'
            ? 'Dormant (no recent flooding)'
            : '';
    if (badge.textContent) container.append(badge);
  } else if ((hotspot as any).source === 'community') {
    const badge = document.createElement('div');
    badge.className = 'hotspot-popup-badge badge-community';
    badge.textContent = 'Community-reported';
    container.append(badge);
  }

  const statusLine = document.createElement('p');
  statusLine.className = `hotspot-popup-status hotspot-status-${risk}`;
  statusLine.textContent = isActive
    ? `${RISK_LABELS[risk]} · ${delayRangeLabel}`
    : RISK_LABELS[risk];
  container.append(statusLine);

  if (comm && comm.distinctDevices > 0) {
    const commSummary = document.createElement('p');
    commSummary.className = 'hotspot-popup-comm-summary';
    commSummary.textContent = `${comm.distinctDevices} community reports · score ${comm.score}`;
    container.append(commSummary);
  }

  // Feedback section
  const feedbackWrap = document.createElement('div');
  feedbackWrap.className = 'hotspot-feedback-wrap';

  const feedbackHeading = document.createElement('h4');
  feedbackHeading.className = 'hotspot-feedback-heading';
  feedbackHeading.textContent = 'Is this spot waterlogged right now?';
  feedbackWrap.append(feedbackHeading);

  const distance = livePosition
    ? calculateDistanceMeters(
        { lat: livePosition.lat, lng: livePosition.lng },
        { lat: hotspot.lat, lng: hotspot.lng }
      )
    : null;
  const isWithin300m = distance !== null && distance <= 300;

  const btnRow = document.createElement('div');
  btnRow.className = 'hotspot-feedback-buttons';

  const btnYes = document.createElement('button');
  btnYes.className = 'btn-feedback btn-yes';
  btnYes.textContent = 'Yes, waterlogged';

  const btnNo = document.createElement('button');
  btnNo.className = 'btn-feedback btn-no';
  btnNo.textContent = "No, it's clear";

  const btnFixed = document.createElement('button');
  btnFixed.className = 'btn-feedback btn-fixed';
  btnFixed.textContent = 'This spot has been fixed';

  if (!isWithin300m) {
    btnYes.disabled = true;
    btnNo.disabled = true;
    btnFixed.disabled = true;
    const hint = document.createElement('p');
    hint.className = 'hotspot-feedback-hint';
    hint.textContent = 'Go within 300 m of this spot to give feedback';
    feedbackWrap.append(hint);
  } else {
    const handleVote = async (type: FeedbackType) => {
      btnYes.disabled = true;
      btnNo.disabled = true;
      btnFixed.disabled = true;
      if (onSubmitFeedback) {
        const res = (await onSubmitFeedback(hotspot.id, type)) as
          | { message?: string }
          | undefined;
        if (res && typeof res.message === 'string') {
          onShowToast?.(res.message);
        } else {
          onShowToast?.('Feedback submitted. Thank you!');
        }
      }
    };

    btnYes.onclick = () => handleVote('still_floods');
    btnNo.onclick = () => handleVote('clear_now');
    btnFixed.onclick = () => handleVote('fixed_claim');
  }

  btnRow.append(btnYes, btnNo, btnFixed);
  feedbackWrap.append(btnRow);
  container.append(feedbackWrap);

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
  livePosition = null,
  communityOverrides = {},
  onSubmitFeedback,
  onShowToast,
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

  useEffect(() => {
    if (!map) return;
    let pane = map.getPane(HOTSPOT_PANE_NAME);
    if (!pane) {
      pane = map.createPane(HOTSPOT_PANE_NAME);
      pane.style.zIndex = HOTSPOT_PANE_Z_INDEX;
    }

    const group = L.layerGroup();
    group.addTo(map);
    layerGroupRef.current = group;

    return () => {
      group.remove();
      layerGroupRef.current = null;
      markersByIdRef.current.clear();
    };
  }, [map]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    if (!visible) return;

    for (const assessed of hotspots) {
      const { hotspot, risk, isApproximate } = assessed;
      if (!isValidCoordinate(hotspot.lat, hotspot.lng)) continue;

      const commState = communityOverrides[hotspot.id];
      if (commState && commState.status === 'dormant') {
        // Hide dormant spots in simple view or show grey
        continue;
      }

      const icon = createHotspotDivIcon(risk);
      const marker = L.marker([hotspot.lat, hotspot.lng], {
        icon,
        pane: HOTSPOT_PANE_NAME,
      });

      marker.bindTooltip(formatTooltipText(assessed), {
        direction: 'top',
        offset: [0, -10],
      });

      const popupEl = buildHotspotPopupElement(
        assessed,
        rainUpdatedAt,
        livePosition,
        communityOverrides,
        onSubmitFeedback,
        onShowToast
      );
      marker.bindPopup(popupEl, { maxWidth: 320, className: 'hotspot-popup-pane' });

      let approxCircle: L.Circle | null = null;
      if (isApproximate && hotspot.locationErrorM > 0) {
        approxCircle = L.circle([hotspot.lat, hotspot.lng], {
          radius: hotspot.locationErrorM,
          color: APPROX_CIRCLE_COLORS[risk],
          weight: 1,
          opacity: 0.5,
          fillColor: APPROX_CIRCLE_COLORS[risk],
          fillOpacity: 0.1,
          pane: HOTSPOT_PANE_NAME,
          interactive: false,
        });
        approxCircle.addTo(group);
      }

      marker.addTo(group);
      markersByIdRef.current.set(hotspot.id, { marker, approxCircle, risk });
    }
  }, [map, hotspots, visible, rainUpdatedAt, livePosition, communityOverrides, onSubmitFeedback, onShowToast]);

  return null;
}
