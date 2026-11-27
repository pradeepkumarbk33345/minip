import { FormEvent, ReactNode, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Info,
  Loader2,
  MapPin,
  Navigation,
  RotateCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  ActiveHotspotRiskLevel,
  FLOOD_RISK_CONFIG,
  RouteFloodSeverityLabel,
} from '../config/floodRiskConfig';
import { RouteFloodAssessment } from '../utils/floodRisk';
import { GeoPoint, TrackingStatus, formatAccuracyLabel } from '../utils/geolocation';
import { Hotspot } from '../utils/hotspots';
import {
  DestinationPlace,
  RouteOption,
  formatDistance,
  formatDuration,
  pickFastestRouteId,
  pickShortestRouteId,
} from '../utils/routing';
import { COMBINED_RISK_COLORS } from '../config/combinedRiskConfig';
import { getRouteLevel } from '../utils/combinedRisk';
import { RoadReport } from '../utils/reports';
import { SheetSnap } from './layout/BottomSheet';

export interface RoutePlannerSharedProps {
  livePosition: GeoPoint | null;
  gpsStatus: TrackingStatus;
  gpsStatusLabel: string;
  gpsStatusTone: string;
  gpsStatusDotClass: string;
  gpsErrorMessage: string | null;
  onRetryGps: () => void;
  nearestWeatherSummary: string | null;
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onSearchSubmit: () => void;
  searchResults: DestinationPlace[];
  isSearching: boolean;
  searchError: string | null;
  hasSearched: boolean;
  searchValidationHint: string | null;
  onRetrySearch: () => void;
  destination: DestinationPlace | null;
  onSelectDestination: (place: DestinationPlace) => void;
  isPickMode: boolean;
  isSimPickMode?: boolean;
  onTogglePickMode: () => void;
  routes: RouteOption[];
  routeAssessments: RouteFloodAssessment[];
  bestNowRouteId: string | null;
  selectedRouteId: string | null;
  isRouting: boolean;
  routeError: string | null;
  tripActive: boolean;
  estimationExpanded: boolean;
  onToggleEstimationExpanded: () => void;
  onSelectRoute: (routeId: string) => void;
  onFocusHotspot: (hotspot: Hotspot) => void;
  onToggleTrip: () => void;
  onSimulateStop?: () => void;
  onRecalculate: () => void;
  onRetryRoute: () => void;
  onClear: () => void;
  reports: RoadReport[];
}

const ACTIVE_RISK_LABEL: Record<ActiveHotspotRiskLevel, string> = {
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
};

function scoreToneClass(label: RouteFloodSeverityLabel): string {
  switch (label) {
    case 'Severe':
      return 'bg-red-100 text-red-800';
    case 'High':
      return 'bg-orange-100 text-orange-800';
    case 'Moderate':
      return 'bg-amber-100 text-amber-800';
    case 'Low':
      return 'bg-emerald-100 text-emerald-800';
  }
}

function RouteBodySections({
  livePosition,
  searchResults,
  isSearching,
  searchError,
  hasSearched,
  searchValidationHint,
  onRetrySearch,
  destination,
  onSelectDestination,
  routes,
  routeAssessments,
  bestNowRouteId,
  selectedRouteId,
  isRouting,
  routeError,
  tripActive,
  estimationExpanded,
  onToggleEstimationExpanded,
  onSelectRoute,
  onFocusHotspot,
  onToggleTrip,
  onSimulateStop,
  onRecalculate,
  onRetryRoute,
  onClear,
  reports,
  hasClearableState,
}: Pick<
  RoutePlannerSharedProps,
  | 'livePosition'
  | 'searchResults'
  | 'isSearching'
  | 'searchError'
  | 'hasSearched'
  | 'searchValidationHint'
  | 'onRetrySearch'
  | 'destination'
  | 'onSelectDestination'
  | 'routes'
  | 'routeAssessments'
  | 'bestNowRouteId'
  | 'selectedRouteId'
  | 'isRouting'
  | 'routeError'
  | 'tripActive'
  | 'estimationExpanded'
  | 'onToggleEstimationExpanded'
  | 'onSelectRoute'
  | 'onFocusHotspot'
  | 'onToggleTrip'
  | 'onSimulateStop'
  | 'onRecalculate'
  | 'onRetryRoute'
  | 'onClear'
  | 'reports'
> & { hasClearableState: boolean }) {
  const hasGpsFix = livePosition !== null;
  const hasSelectedRoute = routes.length > 0 && selectedRouteId !== null;
  const shortestId = pickShortestRouteId(routes);
  const fastestId = pickFastestRouteId(routes);
  const selectedAssessment =
    routeAssessments.find((a) => a.routeId === selectedRouteId) ?? null;

  const {
    rainThresholds,
    routeBuffersMeters,
    stretchSpeedFactors,
    fixedBottleneckDelayMinutes,
    reports: reportConfig,
    bestNowSeverePenaltyMinutes,
  } = FLOOD_RISK_CONFIG;

  return (
    <div className="space-y-2.5">
      {searchValidationHint && (
        <p className="text-[11px] text-amber-700">{searchValidationHint}</p>
      )}

      {destination && !hasGpsFix && !isRouting && routes.length === 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          Destination set to <span className="font-semibold">{destination.name}</span>. Waiting for GPS fix to calculate route.
        </p>
      )}

      {searchError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{searchError}</span>
          </div>
          <button
            type="button"
            onClick={onRetrySearch}
            className="shrink-0 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {searchResults.length > 0 && (
        <ul
          aria-label="Destination search results"
          className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white"
        >
          {searchResults.slice(0, 5).map((place) => (
            <li key={place.id}>
              <button
                type="button"
                onClick={() => onSelectDestination(place)}
                className="w-full px-3 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
              >
                <p className="truncate text-xs font-medium text-slate-900">
                  {place.name}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {place.displayName}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}

      {hasSearched &&
        !isSearching &&
        !searchError &&
        searchResults.length === 0 && (
          <p className="text-xs text-slate-500">
            No places found in Bengaluru
          </p>
        )}

      {isRouting && (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-blue-600" aria-hidden="true" />
          <span>Calculating route…</span>
        </div>
      )}

      {routeError && !isRouting && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{routeError}</span>
          </div>
          <button
            type="button"
            onClick={onRetryRoute}
            className="shrink-0 rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {routes.length > 0 && (
        <div className="space-y-1.5" aria-label="Route options">
          {routes.map((route) => {
            const isSelected = route.id === selectedRouteId;
            const isShortest = route.id === shortestId;
            const isFastest = route.id === fastestId;
            const isBestNow = route.id === bestNowRouteId;
            const assessment = routeAssessments.find(
              (a) => a.routeId === route.id
            );
            const rLevel = assessment ? getRouteLevel(assessment, reports) : 'GREEN';
            const riskMeta = COMBINED_RISK_COLORS[rLevel];

            return (
              <button
                key={route.id}
                type="button"
                onClick={() => onSelectRoute(route.id)}
                aria-pressed={isSelected}
                className={`flex w-full flex-col gap-1 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <div className="flex items-baseline gap-1.5 text-xs font-mono-tabular whitespace-nowrap">
                    <span className="font-semibold text-slate-900">
                      {formatDistance(route.distanceMeters)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600">
                      {formatDuration(route.durationSeconds)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                    {isBestNow && (
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                        Best now
                      </span>
                    )}
                    {isShortest && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-blue-800">
                        Shortest
                      </span>
                    )}
                    {isFastest && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700">
                        Fastest
                      </span>
                    )}
                  </div>
                </div>

                {assessment && (
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono-tabular">
                    <span className="font-medium text-slate-800">
                      {assessment.delayRangeLabel} · {assessment.adjustedEtaRangeLabel}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${riskMeta.badgeBg} ${riskMeta.badgeText}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${riskMeta.dotColor}`} aria-hidden="true" />
                      <span>{riskMeta.label}</span>
                    </span>
                  </div>
                )}
              </button>
            );
          })}

          {selectedAssessment && selectedAssessment.matchedHotspots.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2">
              <p className="mb-1 text-[11px] font-semibold text-slate-800">
                Issues along selected route ({selectedAssessment.matchedHotspots.length})
              </p>
              <ul className="space-y-1">
                {selectedAssessment.matchedHotspots.map((matched) => {
                  const spot = matched.assessed.hotspot;
                  const risk = matched.assessed.risk;
                  const dotColor = risk === 'severe' || risk === 'high' ? 'bg-red-600' : 'bg-amber-500';
                  return (
                    <li key={spot.id}>
                      <button
                        type="button"
                        onClick={() => onFocusHotspot(spot)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] font-medium text-slate-800 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                      >
                        <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
                        <span className="truncate">{spot.name} — {matched.assessed.reasons[0] ?? 'issue'} — {matched.delayRangeLabel}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5">
            <button
              type="button"
              onClick={onToggleEstimationExpanded}
              aria-expanded={estimationExpanded}
              data-testid="estimation-disclosure-btn"
              className="flex min-h-[32px] w-full items-center justify-between gap-2 text-left text-[11px] font-medium text-blue-700 hover:text-blue-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <span className="inline-flex items-center gap-1">
                <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>How is this estimated?</span>
              </span>
              {estimationExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>

            {estimationExpanded && (
              <div
                data-testid="estimation-details"
                className="mt-2 space-y-1.5 border-t border-slate-200/80 pt-2 text-[11px] leading-relaxed text-slate-700"
              >
                <p>
                  Hotspot risk combines Open-Meteo rainfall with each site&apos;s historical flood record. Active waterlogging stop reports within 300 m raise risk by +1 tier (min High).
                </p>
                <p>
                  Routes check within {routeBuffersMeters.geocoded} m of geocoded spots, {routeBuffersMeters.corridor} m of corridors, and up to {routeBuffersMeters.approximateMax} m of approximate areas. Flagged stretches slow down to {Math.round(stretchSpeedFactors.moderate * 100)}% / {Math.round(stretchSpeedFactors.high * 100)}% / {Math.round(stretchSpeedFactors.severe * 100)}% of base speed plus +{fixedBottleneckDelayMinutes.moderate} / +{fixedBottleneckDelayMinutes.high} / +{fixedBottleneckDelayMinutes.severe} min bottleneck delay (halved for approximate spots). &ldquo;Best now&rdquo; ranks lowest adjusted travel time + {bestNowSeverePenaltyMinutes} min per severe hotspot.
                </p>
                <p>
                  OSRM cannot dynamically avoid specific intersections or zones, so alternative routes are compared by estimated waterlogging exposure rather than blocked-road routing.
                </p>
                <p className="font-medium text-slate-900">
                  Estimate based on historical hotspots and model rainfall. It is not a live flood sensor or traffic feed.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {hasSelectedRoute && (
        <div className="space-y-1.5 border-t border-slate-100 pt-2">
          <button
            key={tripActive ? 'end-trip' : 'start-trip'}
            type="button"
            onClick={onToggleTrip}
            className={`inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap ${
              tripActive
                ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {tripActive ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>End trip</span>
              </>
            ) : (
              <>
                <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Start trip</span>
              </>
            )}
          </button>

          {import.meta.env.DEV && tripActive && onSimulateStop && (
            <button
              type="button"
              onClick={onSimulateStop}
              disabled={!hasGpsFix}
              className="inline-flex h-9 w-full items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
            >
              Simulate stop
            </button>
          )}
        </div>
      )}

      {(destination || hasClearableState) && (
        <div className="flex items-center gap-2 border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={onRecalculate}
            disabled={!destination || !hasGpsFix || isRouting}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
          >
            <RotateCw className="h-3 w-3" aria-hidden="true" />
            <span>Recalculate</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={!hasClearableState}
            className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Desktop (≥768px) left side panel inside topLeft slot */
export function DesktopRouteSidePanel(props: RoutePlannerSharedProps) {
  const [panelCollapsed, setPanelCollapsed] = useState<boolean>(false);

  const {
    livePosition,
    gpsStatus,
    gpsStatusLabel,
    gpsStatusTone,
    gpsStatusDotClass,
    gpsErrorMessage,
    onRetryGps,
    nearestWeatherSummary,
    query,
    onQueryChange,
    onSearchSubmit,
    searchResults,
    isSearching,
    searchError,
    hasSearched,
    searchValidationHint,
    destination,
    isPickMode,
    isSimPickMode,
    onTogglePickMode,
    routes,
    isRouting,
    routeError,
    tripActive,
  } = props;

  const accuracyText = livePosition
    ? formatAccuracyLabel(livePosition.accuracy)
    : '';
  const hasErrorState =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'timeout' ||
    gpsStatus === 'unsupported' ||
    gpsStatus === 'error';

  const hasClearableState =
    Boolean(destination) ||
    routes.length > 0 ||
    searchResults.length > 0 ||
    query.trim().length > 0 ||
    isPickMode ||
    Boolean(searchError) ||
    Boolean(routeError);

  const hasBodyContent =
    Boolean(searchValidationHint) ||
    Boolean(searchError) ||
    searchResults.length > 0 ||
    (hasSearched && !isSearching && !searchError) ||
    isRouting ||
    Boolean(routeError) ||
    routes.length > 0 ||
    Boolean(destination && !livePosition);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSearchSubmit();
  };

  return (
    <section
      aria-label="Route planner and location status"
      data-testid="desktop-side-panel"
      className="pointer-events-auto flex w-full max-h-[calc(100dvh-var(--overlay-banner-h,0px)-56px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur-md"
    >
      {/* 1. Compact Status Header (hidden when panel is collapsed to search-only) */}
      {!panelCollapsed && (
        <div
          aria-live="polite"
          aria-label="Location tracking status"
          className="border-b border-slate-100 px-3.5 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${gpsStatusDotClass}`}
                aria-hidden="true"
              />
              <span className={`truncate font-semibold ${gpsStatusTone}`}>
                {gpsStatusLabel}
              </span>
              {accuracyText && !hasErrorState && (
                <span className="font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap">
                  · {accuracyText}
                </span>
              )}
              {tripActive && (
                <span
                  data-testid="trip-active-badge"
                  className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 whitespace-nowrap"
                >
                  Trip active
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPanelCollapsed(true)}
              aria-expanded={true}
              aria-label="Collapse panel to search box"
              title="Collapse to search box"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {nearestWeatherSummary && !gpsErrorMessage && (
            <p className="mt-1 truncate pl-4.5 text-[11px] text-slate-600">
              {nearestWeatherSummary}
            </p>
          )}

          {gpsErrorMessage && (
            <div
              role="alert"
              className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900"
            >
              <span className="leading-snug">{gpsErrorMessage}</span>
              {gpsStatus !== 'unsupported' && (
                <button
                  type="button"
                  onClick={onRetryGps}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Search Box (always visible) */}
      <form onSubmit={handleSubmit} className="px-3.5 py-2.5">
        {!panelCollapsed && (
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {livePosition
                ? 'From: Your live location'
                : 'From: Waiting for GPS…'}
            </span>
            {destination && (
              <span className="inline-flex min-w-0 items-center gap-1 text-slate-700">
                <MapPin className="h-3 w-3 shrink-0 text-rose-600" aria-hidden="true" />
                <span className="truncate font-medium">{destination.name}</span>
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          {panelCollapsed && (
            <button
              type="button"
              onClick={() => setPanelCollapsed(false)}
              aria-expanded={false}
              aria-label="Expand status and route panel"
              title="Expand panel"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <input
            id="route-destination-input"
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            aria-label="Destination"
            placeholder="Where to?"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
          />

          <button
            type="button"
            onClick={onTogglePickMode}
            aria-pressed={isPickMode}
            aria-label="Pick on map"
            title="Pick destination on map"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              isPickMode
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Crosshair className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="submit"
            disabled={isSearching}
            aria-label="Search destination"
            title="Search destination"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {isSearching ? (
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Search className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {(isPickMode || isSimPickMode) && (
          <p className="mt-1.5 rounded-lg border border-blue-100 bg-blue-50/70 px-2.5 py-1 text-[11px] font-medium text-blue-800">
            {isSimPickMode
              ? 'Click map to set 3 km simulated rain center (Esc to cancel)'
              : 'Click map to choose destination (Esc to cancel)'}
          </p>
        )}
      </form>

      {/* 3 & 4. Scrollable search results + route options (only when present and expanded) */}
      {!panelCollapsed && hasBodyContent && (
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-slate-100 px-3.5 py-2.5">
          <RouteBodySections {...props} hasClearableState={hasClearableState} />
        </div>
      )}
    </section>
  );
}

/** Mobile (<768px) compact full-width top search bar inside topLeft slot */
export function MobileTopSearchBar({
  livePosition,
  gpsStatus,
  gpsStatusLabel,
  gpsStatusTone,
  gpsStatusDotClass,
  gpsErrorMessage,
  onRetryGps,
  nearestWeatherSummary,
  query,
  onQueryChange,
  onSearchSubmit,
  isSearching,
  isPickMode,
  isSimPickMode,
  onTogglePickMode,
  statusExpanded,
  onToggleStatusExpanded,
}: Pick<
  RoutePlannerSharedProps,
  | 'livePosition'
  | 'gpsStatus'
  | 'gpsStatusLabel'
  | 'gpsStatusTone'
  | 'gpsStatusDotClass'
  | 'gpsErrorMessage'
  | 'onRetryGps'
  | 'nearestWeatherSummary'
  | 'query'
  | 'onQueryChange'
  | 'onSearchSubmit'
  | 'isSearching'
  | 'isPickMode'
  | 'isSimPickMode'
  | 'onTogglePickMode'
> & {
  statusExpanded: boolean;
  onToggleStatusExpanded: () => void;
}) {
  const accuracyText = livePosition
    ? formatAccuracyLabel(livePosition.accuracy)
    : '';
  const hasErrorState =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'timeout' ||
    gpsStatus === 'unsupported' ||
    gpsStatus === 'error';

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSearchSubmit();
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <form
        onSubmit={handleSubmit}
        data-testid="mobile-search-bar"
        className="pointer-events-auto flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur-md"
      >
        <button
          type="button"
          onClick={onToggleStatusExpanded}
          aria-expanded={statusExpanded}
          aria-label={`Location status: ${gpsStatusLabel}. Tap for details`}
          data-testid="mobile-status-dot-btn"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <span
            className={`h-3 w-3 rounded-full ring-2 ring-white shadow-sm ${gpsStatusDotClass}`}
            aria-hidden="true"
          />
        </button>

        <input
          id="mobile-route-destination-input"
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label="Destination"
          placeholder="Where to?"
          className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />

        <button
          type="button"
          onClick={onTogglePickMode}
          aria-pressed={isPickMode}
          aria-label="Pick on map"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
            isPickMode
              ? 'bg-blue-50 text-blue-700'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Crosshair className="h-4.5 w-4.5" aria-hidden="true" />
        </button>

        <button
          type="submit"
          disabled={isSearching}
          aria-label="Search destination"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {isSearching ? (
            <Loader2 className="h-4.5 w-4.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <Search className="h-4.5 w-4.5" aria-hidden="true" />
          )}
        </button>
      </form>

      {/* Expandable status details card (one thing at a time) */}
      {statusExpanded && (
        <section
          aria-live="polite"
          aria-label="Location tracking status"
          data-testid="mobile-status-details"
          className="pointer-events-auto rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur-md"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${gpsStatusDotClass}`}
                aria-hidden="true"
              />
              <span className={`font-semibold ${gpsStatusTone}`}>
                {gpsStatusLabel}
              </span>
              {accuracyText && !hasErrorState && (
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  · {accuracyText}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleStatusExpanded}
              aria-label="Close status details"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {nearestWeatherSummary && (
            <p className="mt-1 pl-4.5 text-[11px] text-slate-600">
              {nearestWeatherSummary}
            </p>
          )}

          {gpsErrorMessage && (
            <div
              role="alert"
              className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900"
            >
              <span>{gpsErrorMessage}</span>
              {gpsStatus !== 'unsupported' && (
                <button
                  type="button"
                  onClick={onRetryGps}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {(isPickMode || isSimPickMode) && (
        <p className="pointer-events-auto rounded-xl border border-blue-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-blue-800 shadow-sm">
          {isSimPickMode
            ? 'Tap map to set 3 km simulated rain center'
            : 'Tap map to choose destination'}
        </p>
      )}
    </div>
  );
}

/** Mobile (<768px) bottom sheet content (peek summary vs full route/search details) */
export function MobileRouteSheetBody({
  sheetSnap,
  onExpandToHalf,
  layersContent,
  ...props
}: RoutePlannerSharedProps & {
  sheetSnap: SheetSnap;
  onExpandToHalf: () => void;
  layersContent: ReactNode | null;
}) {
  if (layersContent) {
    return <>{layersContent}</>;
  }

  const {
    routes,
    routeAssessments,
    selectedRouteId,
    searchResults,
    isRouting,
    isSearching,
    routeError,
    searchError,
    destination,
    query,
    isPickMode,
    tripActive,
  } = props;

  const hasClearableState =
    Boolean(destination) ||
    routes.length > 0 ||
    searchResults.length > 0 ||
    query.trim().length > 0 ||
    isPickMode ||
    Boolean(searchError) ||
    Boolean(routeError);

  if (sheetSnap === 'peek') {
    const activeRoute =
      routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
    const assessment = activeRoute
      ? routeAssessments.find((a) => a.routeId === activeRoute.id)
      : null;

    if (activeRoute && assessment) {
      return (
        <button
          type="button"
          onClick={onExpandToHalf}
          data-testid="mobile-peek-summary"
          className="flex w-full items-center justify-between gap-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <div className="min-w-0">
            <p className="truncate font-mono-tabular text-xs font-semibold text-slate-900">
              {formatDuration(activeRoute.durationSeconds)} · {assessment.delayRangeLabel} · {assessment.floodScoreLabel} risk
            </p>
            <p className="truncate text-[11px] text-slate-500">
              {formatDistance(activeRoute.distanceMeters)}
              {tripActive ? ' · Trip active' : ' · Drag up for route options'}
            </p>
          </div>
          <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700">
            Details
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={onExpandToHalf}
        data-testid="mobile-peek-summary"
        className="flex w-full items-center justify-between gap-2 py-1 text-left"
      >
        <span className="truncate text-xs font-medium text-slate-800">
          {isRouting
            ? 'Calculating route…'
            : isSearching
              ? 'Searching Bengaluru…'
              : searchResults.length > 0
                ? `${searchResults.length} places found — tap to choose`
                : routeError ?? searchError ?? 'Route details'}
        </span>
        <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700">
          Expand
        </span>
      </button>
    );
  }

  return <RouteBodySections {...props} hasClearableState={hasClearableState} />;
}
