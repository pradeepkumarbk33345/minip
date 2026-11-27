import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertCircle,
  Compass,
  Loader2,
  LocateFixed,
  LocateOff,
  RotateCw,
} from 'lucide-react';
import { BENGALURU_LOCALITIES } from '../data/localities';
import { useDestinationSearch } from '../hooks/useDestinationSearch';
import { useLocalityWeather } from '../hooks/useLocalityWeather';
import { useRoute } from '../hooks/useRoute';
import { useStopDetection } from '../hooks/useStopDetection';
import {
  getActiveReports,
  removeExpired,
  saveReport,
} from '../services/reportStore';
import {
  BENGALURU_DEFAULT_CENTER,
  BENGALURU_DEFAULT_ZOOM,
  GEOLOCATION_WATCH_OPTIONS,
  GeoPoint,
  TrackingStatus,
  calculateDistanceMeters,
  extractGeoPoint,
  formatAccuracyLabel,
  getTargetFollowZoom,
  interpolateGeoPoint,
  mapGeolocationError,
} from '../utils/geolocation';
import {
  ROAD_REPORT_META,
  RoadReport,
  StopReason,
} from '../utils/reports';
import {
  describeWeatherCode,
  findNearestLocality,
  formatMetric,
} from '../utils/weather';
import { DestinationPlace, LatLngPoint } from '../utils/routing';
import { hasArrivedAtDestination } from '../utils/stopDetection';
import { ReportLayer } from './ReportLayer';
import { RouteLayer } from './RouteLayer';
import { RoutePanel } from './RoutePanel';
import { StopReasonDialog } from './StopReasonDialog';
import { WeatherLayer } from './WeatherLayer';
import { WeatherLegend, WeatherToggleButton } from './WeatherPanel';

const MARKER_ANIMATION_DURATION_MS = 450;
const REPORT_EXPIRY_POLL_MS = 60_000;
const TOAST_DURATION_MS = 3500;

export function BengaluruMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const isFollowingRef = useRef<boolean>(true);
  const hasCenteredOnUserRef = useRef<boolean>(false);
  const lastKnownPositionRef = useRef<GeoPoint | null>(null);
  const currentRenderedPosRef = useRef<GeoPoint | null>(null);

  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const [weatherVisible, setWeatherVisible] = useState<boolean>(true);
  const [status, setStatus] = useState<TrackingStatus>('requesting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState<boolean>(true);
  const [lastPosition, setLastPosition] = useState<GeoPoint | null>(null);

  const [routeQuery, setRouteQuery] = useState<string>('');
  const [destination, setDestination] = useState<DestinationPlace | null>(null);
  const [isPickMode, setIsPickMode] = useState<boolean>(false);

  const [tripActive, setTripActive] = useState<boolean>(false);
  const [reports, setReports] = useState<RoadReport[]>(() => getActiveReports());
  const [reportClockTick, setReportClockTick] = useState<number>(() => Date.now());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const {
    weather,
    isLoading: isWeatherLoading,
    isRefreshing: isWeatherRefreshing,
    error: weatherError,
    lastUpdated: weatherLastUpdated,
    refresh: refreshWeather,
  } = useLocalityWeather(BENGALURU_LOCALITIES);

  const {
    results: searchResults,
    isSearching,
    error: searchError,
    hasSearched,
    validationHint: searchValidationHint,
    search: searchDestination,
    retrySearch,
    clearSearch,
  } = useDestinationSearch();

  const {
    routes,
    selectedRouteId,
    isRouting,
    error: routeError,
    fetchRoute,
    selectRoute,
    retryRoute,
    clearRoute,
  } = useRoute();

  const selectedRoute = useMemo(
    () => routes.find((route) => route.id === selectedRouteId) ?? null,
    [routes, selectedRouteId]
  );

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  // Re-check stored road reports every minute so expired reports disappear automatically
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setReports(removeExpired(now));
      setReportClockTick(now);
    }, REPORT_EXPIRY_POLL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  const {
    stopPromptOpen,
    stopLocation,
    openSimulatedStop,
    recordPromptHandled,
  } = useStopDetection({
    tripActive,
    lastPosition,
    routeCoordinates: selectedRoute?.coordinates ?? [],
    destination,
    gpsStatus: status,
  });

  // Automatically end the trip once the user arrives within 100 m of the destination
  useEffect(() => {
    if (!tripActive) return;
    if (!selectedRoute || !destination) {
      setTripActive(false);
      return;
    }
    if (lastPosition && hasArrivedAtDestination(lastPosition, destination)) {
      setTripActive(false);
      showToast('You have arrived');
    }
  }, [tripActive, selectedRoute, destination, lastPosition, showToast]);

  const prefersReducedMotion = useCallback((): boolean => {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }, []);

  const stopMarkerAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const updateMarkerVisuals = useCallback(
    (nextPoint: GeoPoint) => {
      const map = mapInstanceRef.current;
      if (!map) return;

      // Create accuracy circle and blue marker once; never duplicate
      if (!accuracyCircleRef.current) {
        accuracyCircleRef.current = L.circle([nextPoint.lat, nextPoint.lng], {
          radius: nextPoint.accuracy,
          color: '#2563eb',
          weight: 1.5,
          opacity: 0.32,
          fillColor: '#3b82f6',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(map);
      }

      if (!userMarkerRef.current) {
        userMarkerRef.current = L.circleMarker([nextPoint.lat, nextPoint.lng], {
          radius: 8.5,
          color: '#ffffff',
          weight: 3,
          opacity: 1,
          fillColor: '#2563eb',
          fillOpacity: 1,
          interactive: true,
        })
          .bindTooltip('Your current location', {
            direction: 'top',
            offset: [0, -10],
          })
          .addTo(map);

        userMarkerRef.current.bringToFront();
        currentRenderedPosRef.current = nextPoint;
        return;
      }

      const startPoint = currentRenderedPosRef.current ?? nextPoint;
      const moveDistance = calculateDistanceMeters(startPoint, nextPoint);

      stopMarkerAnimation();

      if (
        prefersReducedMotion() ||
        moveDistance < 0.5 ||
        moveDistance > 50000
      ) {
        userMarkerRef.current.setLatLng([nextPoint.lat, nextPoint.lng]);
        accuracyCircleRef.current.setLatLng([nextPoint.lat, nextPoint.lng]);
        accuracyCircleRef.current.setRadius(nextPoint.accuracy);
        userMarkerRef.current.bringToFront();
        currentRenderedPosRef.current = nextPoint;
        return;
      }

      const startTime = performance.now();
      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / MARKER_ANIMATION_DURATION_MS);
        const interpolated = interpolateGeoPoint(startPoint, nextPoint, progress);

        if (userMarkerRef.current && accuracyCircleRef.current) {
          userMarkerRef.current.setLatLng([interpolated.lat, interpolated.lng]);
          accuracyCircleRef.current.setLatLng([
            interpolated.lat,
            interpolated.lng,
          ]);
          accuracyCircleRef.current.setRadius(interpolated.accuracy);
          currentRenderedPosRef.current = interpolated;
        }

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          userMarkerRef.current?.bringToFront();
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [prefersReducedMotion, stopMarkerAnimation]
  );

  const clearLocationWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startLocationWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unsupported');
      setErrorMessage('Geolocation is not supported by this browser.');
      return;
    }

    // Ensure no duplicate active geolocation watchers
    clearLocationWatch();
    setStatus(lastKnownPositionRef.current ? (isFollowingRef.current ? 'tracking' : 'paused') : 'requesting');
    setErrorMessage(null);

    const handlePositionSuccess = (position: GeolocationPosition) => {
      const point = extractGeoPoint(position.coords);
      if (!point) return;

      lastKnownPositionRef.current = point;
      setLastPosition(point);
      setErrorMessage(null);

      updateMarkerVisuals(point);

      const map = mapInstanceRef.current;
      if (!map) return;

      const animate = !prefersReducedMotion();

      if (!hasCenteredOnUserRef.current) {
        hasCenteredOnUserRef.current = true;
        isFollowingRef.current = true;
        setIsFollowing(true);
        setStatus('tracking');

        const targetZoom = getTargetFollowZoom(map.getZoom());
        map.setView([point.lat, point.lng], targetZoom, { animate });
      } else if (isFollowingRef.current) {
        setStatus('tracking');
        map.panTo([point.lat, point.lng], { animate, duration: 0.45 });
      } else {
        setStatus('paused');
      }
    };

    const handlePositionError = (error: GeolocationPositionError) => {
      const mapped = mapGeolocationError(error);
      setStatus(mapped.status);
      setErrorMessage(mapped.message);

      if (mapped.status === 'denied') {
        clearLocationWatch();
      }
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePositionSuccess,
      handlePositionError,
      GEOLOCATION_WATCH_OPTIONS
    );
  }, [clearLocationWatch, prefersReducedMotion, updateMarkerVisuals]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [BENGALURU_DEFAULT_CENTER.lat, BENGALURU_DEFAULT_CENTER.lng],
      zoom: BENGALURU_DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);

    const handleDragStart = () => {
      if (isFollowingRef.current) {
        isFollowingRef.current = false;
        setIsFollowing(false);
        if (lastKnownPositionRef.current) {
          setStatus('paused');
        }
      }
    };

    map.on('dragstart', handleDragStart);
    mapInstanceRef.current = map;
    setMapInstance(map);

    startLocationWatch();

    return () => {
      clearLocationWatch();
      stopMarkerAnimation();
      map.off('dragstart', handleDragStart);
      map.remove();
      mapInstanceRef.current = null;
      setMapInstance(null);
      userMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, [clearLocationWatch, startLocationWatch, stopMarkerAnimation]);

  const handleLocateButtonClick = () => {
    const map = mapInstanceRef.current;
    const latestPos = lastKnownPositionRef.current;

    if (map && latestPos) {
      isFollowingRef.current = true;
      setIsFollowing(true);
      setStatus('tracking');
      setErrorMessage(null);

      const targetZoom = getTargetFollowZoom(map.getZoom());
      if (prefersReducedMotion()) {
        map.setView([latestPos.lat, latestPos.lng], targetZoom, {
          animate: false,
        });
      } else {
        map.flyTo([latestPos.lat, latestPos.lng], targetZoom, {
          duration: 0.55,
        });
      }
      return;
    }

    isFollowingRef.current = true;
    setIsFollowing(true);
    startLocationWatch();
  };

  const pauseAutoFollow = useCallback(() => {
    isFollowingRef.current = false;
    setIsFollowing(false);
    if (lastKnownPositionRef.current) {
      setStatus('paused');
    }
  }, []);

  const handleSelectDestination = useCallback(
    (place: DestinationPlace) => {
      setTripActive(false);
      setDestination(place);
      setIsPickMode(false);
      clearSearch();
      const start = lastKnownPositionRef.current;
      if (start) {
        fetchRoute({ lat: start.lat, lng: start.lng }, { lat: place.lat, lng: place.lng });
      }
    },
    [clearSearch, fetchRoute]
  );

  const handlePickDestination = useCallback(
    (point: LatLngPoint) => {
      const picked: DestinationPlace = {
        id: 'map-pick',
        name: 'Pinned destination',
        displayName: `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`,
        lat: point.lat,
        lng: point.lng,
      };
      setTripActive(false);
      setDestination(picked);
      setIsPickMode(false);
      clearSearch();
      const start = lastKnownPositionRef.current;
      if (start) {
        fetchRoute({ lat: start.lat, lng: start.lng }, point);
      }
    },
    [clearSearch, fetchRoute]
  );

  const handleRecalculateRoute = useCallback(() => {
    const start = lastKnownPositionRef.current;
    if (!start || !destination) return;
    fetchRoute(
      { lat: start.lat, lng: start.lng },
      { lat: destination.lat, lng: destination.lng }
    );
  }, [destination, fetchRoute]);

  const handleClearRoutePlanner = useCallback(() => {
    setTripActive(false);
    setRouteQuery('');
    setDestination(null);
    setIsPickMode(false);
    clearSearch();
    clearRoute();
  }, [clearRoute, clearSearch]);

  const handleToggleTrip = useCallback(() => {
    if (tripActive) {
      setTripActive(false);
      return;
    }
    if (!selectedRoute || !destination) return;
    const current = lastKnownPositionRef.current ?? lastPosition;
    if (current && hasArrivedAtDestination(current, destination)) {
      showToast('You have arrived');
      return;
    }
    setTripActive(true);
  }, [destination, lastPosition, selectedRoute, showToast, tripActive]);

  const handleSelectStopReason = useCallback(
    (reason: StopReason) => {
      recordPromptHandled();

      if (reason === 'personal') {
        showToast('Okay, enjoy your stop');
        return;
      }

      const point = stopLocation ?? lastKnownPositionRef.current ?? lastPosition;
      if (point) {
        const now = Date.now();
        saveReport({
          reason,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          now,
        });
        setReports(getActiveReports(now));
        setReportClockTick(now);
      }

      showToast(`Thanks — reported ${ROAD_REPORT_META[reason].label}`);
    },
    [lastPosition, recordPromptHandled, showToast, stopLocation]
  );

  const handleSkipStopReason = useCallback(() => {
    recordPromptHandled();
  }, [recordPromptHandled]);

  const accuracyText = lastPosition
    ? formatAccuracyLabel(lastPosition.accuracy)
    : '';

  const nearestLocalityWeather = useMemo(() => {
    if (!lastPosition || weather.length === 0) return null;
    const nearest = findNearestLocality(lastPosition, BENGALURU_LOCALITIES);
    if (!nearest) return null;
    return weather.find((entry) => entry.locality.id === nearest.id) ?? null;
  }, [lastPosition, weather]);

  const statusMeta = (() => {
    switch (status) {
      case 'requesting':
        return {
          label: 'Locating',
          tone: 'text-slate-600',
          icon: <Loader2 className="h-4 w-4 animate-spin text-blue-600 shrink-0" aria-hidden="true" />,
        };
      case 'tracking':
        return {
          label: 'Following location',
          tone: 'text-blue-700',
          icon: <LocateFixed className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />,
        };
      case 'paused':
        return {
          label: 'Auto-follow paused',
          tone: 'text-slate-700',
          icon: <Compass className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />,
        };
      case 'denied':
        return {
          label: 'Location denied',
          tone: 'text-rose-700',
          icon: <LocateOff className="h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />,
        };
      case 'unavailable':
      case 'timeout':
      case 'unsupported':
      case 'error':
        return {
          label:
            status === 'timeout'
              ? 'Location timed out'
              : status === 'unavailable'
                ? 'GPS unavailable'
                : status === 'unsupported'
                  ? 'GPS unsupported'
                  : 'Location error',
          tone: 'text-amber-700',
          icon: <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />,
        };
    }
  })();

  const hasErrorState =
    status === 'denied' ||
    status === 'unavailable' ||
    status === 'timeout' ||
    status === 'unsupported' ||
    status === 'error';

  const locateButtonLabel = lastPosition
    ? isFollowing
      ? 'Following your current location'
      : 'Recenter map on your current location'
    : 'Locate my current position';

  return (
    <main
      className="relative h-dvh w-screen overflow-hidden bg-slate-100 select-none"
      data-testid="bengaluru-map-root"
      data-tracking-status={status}
      data-following={String(isFollowing)}
      data-has-position={String(Boolean(lastPosition))}
      data-weather-visible={String(weatherVisible)}
      data-trip-active={String(tripActive)}
    >
      {/* Interactive OpenStreetMap Canvas */}
      <div
        ref={mapContainerRef}
        data-testid="map-canvas"
        aria-label="Interactive map of Bengaluru"
        className="h-full w-full z-0"
      />

      <WeatherLayer
        map={mapInstance}
        weather={weather}
        visible={weatherVisible}
        lastUpdated={weatherLastUpdated}
      />

      <RouteLayer
        map={mapInstance}
        routes={routes}
        selectedRouteId={selectedRouteId}
        destination={destination}
        isPickMode={isPickMode}
        onSelectRoute={selectRoute}
        onPauseFollow={pauseAutoFollow}
        onPickDestination={handlePickDestination}
        onCancelPickMode={() => setIsPickMode(false)}
      />

      <ReportLayer
        map={mapInstance}
        reports={reports}
        nowTick={reportClockTick}
      />

      {/* Top-Left Stack: Status Card + Weather Controls + Desktop RoutePanel */}
      <div className="pointer-events-none absolute top-3 left-3 sm:top-4 sm:left-4 z-[1000] flex max-w-[calc(100vw-80px)] sm:max-w-sm flex-col items-start gap-2">
        <section
          aria-live="polite"
          aria-label="Location tracking status"
          className="pointer-events-auto w-full rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-sm backdrop-blur-md"
        >
          <div className="flex items-center gap-2 sm:gap-2.5">
            {statusMeta.icon}
            <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm leading-snug">
              <h1 className="font-semibold tracking-tight text-slate-900 whitespace-nowrap">
                Bengaluru
              </h1>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className={`font-medium whitespace-nowrap ${statusMeta.tone}`}>
                {statusMeta.label}
              </span>
              {accuracyText && !hasErrorState && (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-tabular text-xs text-slate-500">
                    {accuracyText}
                  </span>
                </span>
              )}
            </div>
          </div>

          {nearestLocalityWeather && (
            <p className="mt-1 border-t border-slate-100 pt-1 text-xs text-slate-600">
              Near {nearestLocalityWeather.locality.name}
              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-tabular font-medium text-slate-800">
                {formatMetric(nearestLocalityWeather.temperature, '°', 0)}
              </span>
              <span className="mx-1.5 text-slate-300" aria-hidden="true">
                ·
              </span>
              <span>{describeWeatherCode(nearestLocalityWeather.weatherCode)}</span>
            </p>
          )}

          {errorMessage && (
            <div className="mt-1.5 flex items-start justify-between gap-3 border-t border-slate-100 pt-1.5">
              <p className="text-xs leading-relaxed text-slate-600">
                {errorMessage}
              </p>
              {status !== 'unsupported' && (
                <button
                  type="button"
                  onClick={startLocationWatch}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}
        </section>

        <WeatherToggleButton
          visible={weatherVisible}
          isLoading={isWeatherLoading}
          onToggle={() => setWeatherVisible((prev) => !prev)}
        />

        {/* On mobile (<640px) legend sits below Weather button; on desktop (>=640px) sm:fixed moves it to bottom-left */}
        <WeatherLegend
          visible={weatherVisible}
          isLoading={isWeatherLoading}
          isRefreshing={isWeatherRefreshing}
          error={weatherError}
          lastUpdated={weatherLastUpdated}
          activeReportCount={reports.length}
          onRefresh={refreshWeather}
        />

        <RoutePanel
          livePosition={lastPosition}
          query={routeQuery}
          onQueryChange={setRouteQuery}
          onSearchSubmit={() => searchDestination(routeQuery)}
          searchResults={searchResults}
          isSearching={isSearching}
          searchError={searchError}
          hasSearched={hasSearched}
          searchValidationHint={searchValidationHint}
          onRetrySearch={retrySearch}
          destination={destination}
          onSelectDestination={handleSelectDestination}
          isPickMode={isPickMode}
          onTogglePickMode={() => setIsPickMode((prev) => !prev)}
          routes={routes}
          selectedRouteId={selectedRouteId}
          isRouting={isRouting}
          routeError={routeError}
          tripActive={tripActive}
          onSelectRoute={selectRoute}
          onToggleTrip={handleToggleTrip}
          onSimulateStop={import.meta.env.DEV ? openSimulatedStop : undefined}
          onRecalculate={handleRecalculateRoute}
          onRetryRoute={retryRoute}
          onClear={handleClearRoutePlanner}
        />
      </div>

      {/* Transient status toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className="pointer-events-none fixed top-[102px] right-3 z-[1150] max-w-[calc(100vw-24px)] rounded-xl border border-slate-700/80 bg-slate-900/95 px-3.5 py-2 text-center text-xs font-medium text-white shadow-lg backdrop-blur-md sm:top-4 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 sm:px-4"
        >
          {toastMessage}
        </div>
      )}

      <StopReasonDialog
        open={stopPromptOpen}
        onSelectReason={handleSelectStopReason}
        onSkip={handleSkipStopReason}
      />

      {/* Bottom-Right Floating Current-Location Button */}
      <div className="pointer-events-auto absolute bottom-5 right-4 sm:bottom-6 sm:right-5 z-[1000]">
        <button
          type="button"
          onClick={handleLocateButtonClick}
          aria-label={locateButtonLabel}
          aria-pressed={lastPosition ? isFollowing : undefined}
          title={locateButtonLabel}
          className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:scale-95 ${
            lastPosition && isFollowing
              ? 'border-blue-500 bg-blue-600 text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700'
              : hasErrorState
                ? 'border-amber-300 bg-white/95 text-amber-700 shadow-lg shadow-slate-900/12 hover:bg-amber-50'
                : 'border-slate-200/90 bg-white/95 text-slate-700 shadow-lg shadow-slate-900/12 hover:bg-slate-50 hover:text-blue-600'
          }`}
        >
          {status === 'requesting' && !lastPosition ? (
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" aria-hidden="true" />
          ) : hasErrorState && !lastPosition ? (
            <LocateOff className="h-5 w-5" aria-hidden="true" />
          ) : (
            <LocateFixed className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>
    </main>
  );
}
