import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  LocateFixed,
  LocateOff,
  Loader2,
  Minus,
  Plus,
} from 'lucide-react';
import {
  FLOOD_RISK_CONFIG,
} from '../config/floodRiskConfig';
import { BENGALURU_LOCALITIES } from '../data/localities';
import { WATERLOGGING_HOTSPOTS } from '../data/waterloggingRegister';
import { useCommunityHotspots } from '../hooks/useCommunityHotspots';
import { useDestinationSearch } from '../hooks/useDestinationSearch';
import { useHotspotRain } from '../hooks/useHotspotRain';
import { useLocalityWeather } from '../hooks/useLocalityWeather';
import { useRoute } from '../hooks/useRoute';
import { useStopDetection } from '../hooks/useStopDetection';
import {
  getActiveReports,
  removeExpired,
  saveReport,
} from '../services/reportStore';
import {
  DEFAULT_RAIN_SIMULATION,
  RainSimulationState,
  assessAllHotspots,
  evaluateRouteFloodRisk,
  findNearestHotspotWithin,
  findNewlyActiveHotspotAhead,
  hasAnyActiveExposure,
  pickBestNowRouteId,
} from '../utils/floodRisk';
import {
  BENGALURU_DEFAULT_CENTER,
  BENGALURU_DEFAULT_ZOOM,
  GEOLOCATION_WATCH_OPTIONS,
  GeoPoint,
  TrackingStatus,
  calculateDistanceMeters,
  extractGeoPoint,
  getTargetFollowZoom,
  interpolateGeoPoint,
  mapGeolocationError,
} from '../utils/geolocation';
import { Hotspot } from '../utils/hotspots';
import {
  LayerPreferences,
  loadLayerPreferences,
  saveLayerPreferences,
} from '../utils/layerPrefs';
import {
  ROAD_REPORT_META,
  RoadReport,
  StopReason,
} from '../utils/reports';
import {
  DestinationPlace,
  LatLngPoint,
  RouteOption,
} from '../utils/routing';
import { hasArrivedAtDestination } from '../utils/stopDetection';
import {
  describeWeatherCode,
  findNearestLocality,
  formatMetric,
} from '../utils/weather';
import {
  buildRiskPoints,
  getSurroundingsLevel,
} from '../utils/combinedRisk';
import { CombinedRiskLayer } from './CombinedRiskLayer';
import { HotspotLayer } from './HotspotLayer';
import { LayersControl, LayersPanelContent } from './LayersPopover';
import { ReportLayer } from './ReportLayer';
import { RouteLayer } from './RouteLayer';
import {
  DesktopRouteSidePanel,
  MobileRouteSheetBody,
  MobileTopSearchBar,
  RoutePlannerSharedProps,
} from './RoutePanel';
import { StopReasonDialog } from './StopReasonDialog';
import { WeatherLayer } from './WeatherLayer';

import {
  BottomSheet,
  MOBILE_SHEET_PEEK_PX,
  SheetSnap,
} from './layout/BottomSheet';
import {
  DESKTOP_BREAKPOINT_PX,
  MapOverlayLayout,
  useOverlayInsets,
} from './layout/MapOverlayLayout';

const MARKER_ANIMATION_DURATION_MS = 450;
const REPORT_EXPIRY_POLL_MS = 60_000;
const TOAST_DURATION_MS = 4000;

const BASEMAP_TILES = {
  light: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
  },
  standard: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
  },
} as const;

type ActiveOverlayPanel = 'none' | 'layers' | 'status' | 'estimation';

interface MapCanvasControllerProps {
  map: L.Map | null;
  onFocusHotspotRef: React.MutableRefObject<((hotspot: Hotspot) => void) | null>;
}

/**
 * Syncs overlay insets from MapOverlayLayout context into hotspot flyTo calls
 * so focused hotspots sit inside the unobstructed viewport area.
 */
function OverlayInsetsBridge({ map, onFocusHotspotRef }: MapCanvasControllerProps) {
  const insets = useOverlayInsets();
  const insetsRef = useRef(insets);

  useEffect(() => {
    insetsRef.current = insets;
  }, [insets]);

  useEffect(() => {
    onFocusHotspotRef.current = (hotspot: Hotspot) => {
      if (!map) return;
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const currentInsets = insetsRef.current;
      const targetZoom = Math.max(map.getZoom(), 15);
      map.fitBounds(
        L.latLngBounds([hotspot.lat, hotspot.lng], [hotspot.lat, hotspot.lng]),
        {
          paddingTopLeft: currentInsets.paddingTopLeft,
          paddingBottomRight: currentInsets.paddingBottomRight,
          maxZoom: targetZoom,
          animate: !reducedMotion,
        }
      );
    };
  }, [map, onFocusHotspotRef]);

  return null;
}

export function BengaluruMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const isFollowingRef = useRef<boolean>(true);
  const hasCenteredOnUserRef = useRef<boolean>(false);
  const lastKnownPositionRef = useRef<GeoPoint | null>(null);
  const currentRenderedPosRef = useRef<GeoPoint | null>(null);
  const focusHotspotWithInsetsRef = useRef<((hotspot: Hotspot) => void) | null>(
    null
  );

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const isDesktop = viewportWidth >= DESKTOP_BREAKPOINT_PX;

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const [layerPrefs, setLayerPrefs] = useState<LayerPreferences>(() =>
    loadLayerPreferences()
  );

  const updateLayerPrefs = useCallback(
    (updater: (prev: LayerPreferences) => LayerPreferences) => {
      setLayerPrefs((prev) => {
        const next = updater(prev);
        saveLayerPreferences(next);
        return next;
      });
    },
    []
  );

  const [status, setStatus] = useState<TrackingStatus>('requesting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState<boolean>(true);
  const [lastPosition, setLastPosition] = useState<GeoPoint | null>(null);

  const [routeQuery, setRouteQuery] = useState<string>('');
  const [destination, setDestination] = useState<DestinationPlace | null>(null);
  const [isPickMode, setIsPickMode] = useState<boolean>(false);
  const [tripActive, setTripActive] = useState<boolean>(false);

  // One-thing-at-a-time UI panel state ('none' | 'layers' | 'status' | 'estimation')
  const [activePanel, setActivePanel] = useState<ActiveOverlayPanel>('none');
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('peek');
  const [mobileSheetHeightPx, setMobileSheetHeightPx] = useState<number>(0);

  const isDemoModeEnabled = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('demo') === '1';
  }, []);

  const [rainSimulation, setRainSimulation] = useState<RainSimulationState>(
    DEFAULT_RAIN_SIMULATION
  );
  const [isSimPickMode, setIsSimPickMode] = useState<boolean>(false);

  const alertedHotspotIdsRef = useRef<Set<string>>(new Set());
  const prevActiveHotspotIdsRef = useRef<Set<string>>(new Set());
  const lastAutoSelectedRoutesRef = useRef<RouteOption[] | null>(null);
  const pendingDestinationRouteRef = useRef<boolean>(false);

  const [reports, setReports] = useState<RoadReport[]>(() => getActiveReports());
  const [reportClockTick, setReportClockTick] = useState<number>(() => Date.now());

  // Queued toast messages (show one at a time in topCenter for 4 s)
  const [toastQueue, setToastQueue] = useState<string[]>([]);
  const activeToast = toastQueue[0] ?? null;

  const showToast = useCallback((message: string) => {
    setToastQueue((prev) => [...prev, message]);
  }, []);

  useEffect(() => {
    if (!activeToast) return;
    const timer = window.setTimeout(() => {
      setToastQueue((prev) => prev.slice(1));
    }, TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [activeToast]);

  // Locality weather overlay (28 Bengaluru localities, default OFF)
  const {
    weather,
    isRefreshing: isWeatherRefreshing,
    error: weatherError,
    lastUpdated: weatherLastUpdated,
    refresh: refreshWeather,
  } = useLocalityWeather(BENGALURU_LOCALITIES);

  // Hotspot rainfall via single batched 0.05° grid Open-Meteo request
  const {
    rainByHotspotId,
    isRefreshing: isHotspotRainRefreshing,
    error: hotspotRainError,
    updatedAt: hotspotRainUpdatedAt,
    refresh: refreshHotspotRain,
  } = useHotspotRain(WATERLOGGING_HOTSPOTS);

  const {
    communityData,
    refreshCommunity,
    submitFeedback,
  } = useCommunityHotspots();

  const handleRefreshAllData = useCallback(() => {
    refreshWeather();
    refreshHotspotRain();
    refreshCommunity();
  }, [refreshHotspotRain, refreshWeather, refreshCommunity]);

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

  const assessedHotspots = useMemo(
    () =>
      assessAllHotspots(
        WATERLOGGING_HOTSPOTS,
        rainByHotspotId,
        reports,
        rainSimulation,
        reportClockTick
      ),
    [rainByHotspotId, rainSimulation, reportClockTick, reports]
  );

  const activeHotspotCount = useMemo(
    () => assessedHotspots.filter((item) => item.isActive).length,
    [assessedHotspots]
  );

  const routeAssessments = useMemo(
    () =>
      routes.map((route) =>
        evaluateRouteFloodRisk(route, assessedHotspots, reportClockTick)
      ),
    [assessedHotspots, reportClockTick, routes]
  );

  const bestNowRouteId = useMemo(
    () => pickBestNowRouteId(routeAssessments),
    [routeAssessments]
  );

  // Default to "Best now" when newly arrived routes have active flood exposure
  useEffect(() => {
    if (routes.length === 0) {
      lastAutoSelectedRoutesRef.current = null;
      return;
    }
    if (lastAutoSelectedRoutesRef.current !== routes) {
      lastAutoSelectedRoutesRef.current = routes;
      if (hasAnyActiveExposure(routeAssessments) && bestNowRouteId) {
        selectRoute(bestNowRouteId);
      }
      if (!isDesktop) {
        setSheetSnap('peek');
      }
    }
  }, [bestNowRouteId, isDesktop, routeAssessments, routes, selectRoute]);

  // Expand mobile bottom sheet to half when search results arrive
  useEffect(() => {
    if (!isDesktop && searchResults.length > 0 && routes.length === 0) {
      setSheetSnap('half');
    }
  }, [isDesktop, routes.length, searchResults.length]);

  // Re-check stored road reports every minute so expired reports disappear automatically
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setReports(removeExpired(now));
      setReportClockTick(now);
    }, REPORT_EXPIRY_POLL_MS);

    return () => window.clearInterval(intervalId);
  }, []);

  const {
    stopPromptOpen,
    stopLocation,
    getStopDurationMs,
    openSimulatedStop,
    recordPromptHandled,
  } = useStopDetection({
    tripActive,
    lastPosition,
    routeCoordinates: selectedRoute?.coordinates ?? [],
    destination,
    gpsStatus: status,
  });

  // When stop-reason dialog opens, close popovers and collapse mobile sheet to peek
  useEffect(() => {
    if (stopPromptOpen) {
      setActivePanel('none');
      setSheetSnap('peek');
    }
  }, [stopPromptOpen]);

  // Reset per-trip alerted hotspots when trip ends or selected route changes
  useEffect(() => {
    alertedHotspotIdsRef.current.clear();
  }, [tripActive, selectedRouteId]);

  // Toast once per trip if an active hotspot ahead newly turns active
  useEffect(() => {
    const nextActiveIds = new Set(
      assessedHotspots
        .filter((item) => item.isActive)
        .map((item) => item.hotspot.id)
    );

    if (tripActive && selectedRoute && lastPosition) {
      const selectedAssessment = routeAssessments.find(
        (item) => item.routeId === selectedRoute.id
      );
      if (selectedAssessment) {
        const upcoming = findNewlyActiveHotspotAhead(
          lastPosition,
          selectedRoute.coordinates,
          selectedAssessment.matchedHotspots,
          prevActiveHotspotIdsRef.current,
          alertedHotspotIdsRef.current
        );
        if (upcoming) {
          alertedHotspotIdsRef.current.add(upcoming.hotspotId);
          showToast(upcoming.message);
        }
      }
    }

    prevActiveHotspotIdsRef.current = nextActiveIds;
  }, [
    assessedHotspots,
    lastPosition,
    routeAssessments,
    selectedRoute,
    showToast,
    tripActive,
  ]);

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

  // Auto-calculate route if destination was selected before GPS fix arrived
  useEffect(() => {
    if (
      pendingDestinationRouteRef.current &&
      destination &&
      lastPosition &&
      !isRouting &&
      routes.length === 0
    ) {
      pendingDestinationRouteRef.current = false;
      fetchRoute(
        { lat: lastPosition.lat, lng: lastPosition.lng },
        { lat: destination.lat, lng: destination.lng }
      );
    }
  }, [destination, fetchRoute, isRouting, lastPosition, routes.length]);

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

    clearLocationWatch();
    setStatus(
      lastKnownPositionRef.current
        ? isFollowingRef.current
          ? 'tracking'
          : 'paused'
        : 'requesting'
    );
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

  // Initialize Leaflet map once with custom zoom (in topRight slot) and bottom-left attribution
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [BENGALURU_DEFAULT_CENTER.lat, BENGALURU_DEFAULT_CENTER.lng],
      zoom: BENGALURU_DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: false,
    });

    L.control
      .attribution({
        position: 'bottomleft',
        prefix:
          '<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>',
      })
      .addTo(map);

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
      baseTileLayerRef.current = null;
      setMapInstance(null);
      userMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, [clearLocationWatch, startLocationWatch, stopMarkerAnimation]);

  const baseTileUrlRef = useRef<string | null>(null);

  // Ensure basemap tile layer is mounted (swaps only when URL changes; Light vs Standard also styles tile pane)
  useEffect(() => {
    const map = mapInstance;
    if (!map) return;

    const tileMeta = BASEMAP_TILES[layerPrefs.basemap];
    if (baseTileLayerRef.current && baseTileUrlRef.current === tileMeta.url) {
      return;
    }

    if (baseTileLayerRef.current) {
      baseTileLayerRef.current.removeFrom(map);
      baseTileLayerRef.current = null;
    }

    const nextLayer = L.tileLayer(tileMeta.url, {
      attribution: tileMeta.attribution,
      maxZoom: 19,
    }).addTo(map);
    nextLayer.bringToBack();
    baseTileLayerRef.current = nextLayer;
    baseTileUrlRef.current = tileMeta.url;
  }, [layerPrefs.basemap, mapInstance]);

  const pauseAutoFollow = useCallback(() => {
    isFollowingRef.current = false;
    setIsFollowing(false);
    if (lastKnownPositionRef.current) {
      setStatus('paused');
    }
  }, []);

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

  const handleFocusHotspot = useCallback(
    (hotspot: Hotspot) => {
      pauseAutoFollow();
      focusHotspotWithInsetsRef.current?.(hotspot);
    },
    [pauseAutoFollow]
  );

  const handleSelectDestination = useCallback(
    (place: DestinationPlace) => {
      setTripActive(false);
      setDestination(place);
      setIsPickMode(false);
      clearSearch();
      const start = lastKnownPositionRef.current;
      if (start) {
        pendingDestinationRouteRef.current = false;
        fetchRoute(
          { lat: start.lat, lng: start.lng },
          { lat: place.lat, lng: place.lng }
        );
      } else {
        pendingDestinationRouteRef.current = true;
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
        pendingDestinationRouteRef.current = false;
        fetchRoute({ lat: start.lat, lng: start.lng }, point);
      } else {
        pendingDestinationRouteRef.current = true;
      }
    },
    [clearSearch, fetchRoute]
  );

  const handlePickSimCenter = useCallback((point: LatLngPoint) => {
    setRainSimulation((prev) => ({
      ...prev,
      scope: 'point',
      center: point,
    }));
    setIsSimPickMode(false);
  }, []);

  const handleRecalculateRoute = useCallback(() => {
    const start = lastKnownPositionRef.current;
    if (!start || !destination) return;
    fetchRoute(
      { lat: start.lat, lng: start.lng },
      { lat: destination.lat, lng: destination.lng }
    );
  }, [destination, fetchRoute]);

  const handleClearRoutePlanner = useCallback(() => {
    pendingDestinationRouteRef.current = false;
    setTripActive(false);
    setRouteQuery('');
    setDestination(null);
    setIsPickMode(false);
    if (activePanel === 'estimation') {
      setActivePanel('none');
    }
    clearSearch();
    clearRoute();
  }, [activePanel, clearRoute, clearSearch]);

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
      const exactStoppedForMs = getStopDurationMs();
      recordPromptHandled();

      if (reason === 'personal') {
        showToast('Okay, enjoy your stop');
        return;
      }

      const point = stopLocation ?? lastKnownPositionRef.current ?? lastPosition;
      if (point) {
        const now = Date.now();
        const nearestSpot = findNearestHotspotWithin(
          point,
          WATERLOGGING_HOTSPOTS
        );
        saveReport({
          reason,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          stoppedForMs: exactStoppedForMs,
          nearestHotspotId: nearestSpot?.id,
          now,
        });
        setReports(getActiveReports(now));
        setReportClockTick(now);
      }

      showToast(`Thanks — reported ${ROAD_REPORT_META[reason].label}`);
    },
    [getStopDurationMs, lastPosition, recordPromptHandled, showToast, stopLocation]
  );

  const handleSkipStopReason = useCallback(() => {
    recordPromptHandled();
  }, [recordPromptHandled]);

  const combinedRiskPoints = useMemo(
    () => buildRiskPoints(assessedHotspots, reports, weather, reportClockTick),
    [assessedHotspots, reports, weather, reportClockTick]
  );

  const surroundings = useMemo(
    () => getSurroundingsLevel(lastPosition, combinedRiskPoints),
    [lastPosition, combinedRiskPoints]
  );

  const nearestLocalityWeather = useMemo(() => {
    if (!lastPosition || weather.length === 0) return null;
    const nearest = findNearestLocality(lastPosition, BENGALURU_LOCALITIES);
    if (!nearest) return null;
    return weather.find((entry) => entry.locality.id === nearest.id) ?? null;
  }, [lastPosition, weather]);

  const nearestWeatherSummary = useMemo(() => {
    if (!nearestLocalityWeather) return null;
    const temp = formatMetric(nearestLocalityWeather.temperature, '°', 0);
    const desc = describeWeatherCode(nearestLocalityWeather.weatherCode);
    const levelText =
      surroundings.level === 'RED'
        ? '● High risk nearby'
        : surroundings.level === 'YELLOW'
          ? '● Caution: slowdown'
          : '● Clear nearby';
    return `Near ${nearestLocalityWeather.locality.name} · ${temp} · ${levelText}`;
  }, [nearestLocalityWeather, surroundings.level]);

  const statusMeta = (() => {
    switch (status) {
      case 'requesting':
        return {
          label: 'Locating',
          tone: 'text-slate-700',
          dotClass: 'bg-amber-400',
        };
      case 'tracking':
        return {
          label: 'Following location',
          tone: 'text-blue-700',
          dotClass: 'bg-emerald-500',
        };
      case 'paused':
        return {
          label: 'Auto-follow paused',
          tone: 'text-slate-700',
          dotClass: 'bg-blue-500',
        };
      case 'denied':
        return {
          label: 'Location denied',
          tone: 'text-rose-700',
          dotClass: 'bg-rose-500',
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
          dotClass: 'bg-amber-500',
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

  const isSimActive = rainSimulation.preset !== 'off';
  const simPresetMeta = FLOOD_RISK_CONFIG.simulation.presets[rainSimulation.preset];

  const handleToggleLayers = useCallback(() => {
    setActivePanel((prev) => {
      const next = prev === 'layers' ? 'none' : 'layers';
      if (next === 'layers' && !isDesktop) {
        setSheetSnap('half');
      }
      return next;
    });
  }, [isDesktop]);

  const handleToggleStatusExpanded = useCallback(() => {
    setActivePanel((prev) => (prev === 'status' ? 'none' : 'status'));
  }, []);

  const handleToggleEstimationExpanded = useCallback(() => {
    setActivePanel((prev) => (prev === 'estimation' ? 'none' : 'estimation'));
  }, []);

  const sharedRouteProps: RoutePlannerSharedProps = {
    livePosition: lastPosition,
    gpsStatus: status,
    gpsStatusLabel: statusMeta.label,
    gpsStatusTone: statusMeta.tone,
    gpsStatusDotClass: statusMeta.dotClass,
    gpsErrorMessage: errorMessage,
    onRetryGps: startLocationWatch,
    nearestWeatherSummary,
    query: routeQuery,
    onQueryChange: setRouteQuery,
    onSearchSubmit: () => {
      if (!isDesktop && activePanel === 'layers') {
        setActivePanel('none');
      }
      searchDestination(routeQuery);
    },
    searchResults,
    isSearching,
    searchError,
    hasSearched,
    searchValidationHint,
    onRetrySearch: retrySearch,
    destination,
    onSelectDestination: handleSelectDestination,
    isPickMode,
    isSimPickMode,
    onTogglePickMode: () => {
      setIsSimPickMode(false);
      setIsPickMode((prev) => !prev);
    },
    routes,
    routeAssessments,
    bestNowRouteId,
    selectedRouteId,
    isRouting,
    routeError,
    tripActive,
    estimationExpanded: activePanel === 'estimation',
    onToggleEstimationExpanded: handleToggleEstimationExpanded,
    onSelectRoute: selectRoute,
    onFocusHotspot: handleFocusHotspot,
    onToggleTrip: handleToggleTrip,
    onSimulateStop: import.meta.env.DEV ? openSimulatedStop : undefined,
    onRecalculate: handleRecalculateRoute,
    onRetryRoute: retryRoute,
    onClear: handleClearRoutePlanner,
    reports,
  };

  const hasMobileRouteOrSearch =
    Boolean(searchValidationHint) ||
    Boolean(searchError) ||
    searchResults.length > 0 ||
    (hasSearched && !isSearching && !searchError) ||
    isRouting ||
    Boolean(routeError) ||
    routes.length > 0 ||
    Boolean(destination);

  const mobileSheetMode: 'none' | 'layers' | 'route' =
    !isDesktop && activePanel === 'layers'
      ? 'layers'
      : !isDesktop && hasMobileRouteOrSearch
        ? 'route'
        : 'none';

  const mobileSheetOpen = mobileSheetMode !== 'none';

  const layersPanelProps = {
    prefs: layerPrefs,
    onChangePrefs: updateLayerPrefs,
    activeHotspotCount,
    activeReportCount: reports.length,
    lastUpdated: hotspotRainUpdatedAt ?? weatherLastUpdated,
    isRefreshing: isWeatherRefreshing || isHotspotRainRefreshing,
    weatherError: hotspotRainError ?? weatherError,
    onRefresh: handleRefreshAllData,
    isDemoModeEnabled,
    rainSimulation,
    onChangeSimulation: setRainSimulation,
    onPickSimCenterMode: () => {
      setRainSimulation((prev) => ({ ...prev, scope: 'point' }));
      setIsPickMode(false);
      setIsSimPickMode(true);
      setActivePanel('none');
    },
  };

  const topCenterSlot = isSimActive ? (
    <div
      role="status"
      aria-live="polite"
      data-testid="simulated-rain-banner"
      className="pointer-events-auto flex w-full items-center justify-between gap-2 bg-red-600 px-3 py-1.5 text-white shadow-md md:justify-center md:gap-4"
    >
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="font-bold tracking-wide">
          SIMULATED RAIN — not real data
        </span>
        <span className="hidden truncate text-red-100 sm:inline">
          · {simPresetMeta.label}
          {rainSimulation.scope === 'point'
            ? rainSimulation.center
              ? ' (within 3 km of clicked point)'
              : ' (click map to pick 3 km center)'
            : ' (all hotspots)'}
        </span>
      </div>
      <button
        type="button"
        onClick={() => {
          setRainSimulation(DEFAULT_RAIN_SIMULATION);
          setIsSimPickMode(false);
        }}
        className="shrink-0 rounded-md bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white whitespace-nowrap"
      >
        Turn off
      </button>
    </div>
  ) : null;

  const toastSlot = activeToast ? (
    <div
      role="status"
      aria-live="polite"
      data-testid="app-toast"
      className="pointer-events-none max-w-full md:mx-3 md:max-w-[420px] rounded-xl border border-slate-700/80 bg-slate-900/95 px-3.5 py-2 text-left md:text-center text-xs font-medium text-white shadow-lg backdrop-blur-md"
    >
      {activeToast}
    </div>
  ) : null;

  const topLeftSlot = isDesktop ? (
    <DesktopRouteSidePanel {...sharedRouteProps} />
  ) : (
    <MobileTopSearchBar
      {...sharedRouteProps}
      statusExpanded={activePanel === 'status'}
      onToggleStatusExpanded={handleToggleStatusExpanded}
    />
  );

  const topRightSlot = (
    <>
      {/* Zoom controls in white card matching all floating controls */}
      <div
        role="group"
        aria-label="Map zoom controls"
        className="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-md backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => mapInstance?.zoomIn()}
          aria-label="Zoom in"
          title="Zoom in"
          className="flex h-11 w-11 md:h-10 md:w-10 items-center justify-center border-b border-slate-200 text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600"
        >
          <Plus className="h-4.5 w-4.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => mapInstance?.zoomOut()}
          aria-label="Zoom out"
          title="Zoom out"
          className="flex h-11 w-11 md:h-10 md:w-10 items-center justify-center text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600"
        >
          <Minus className="h-4.5 w-4.5" aria-hidden="true" />
        </button>
      </div>

      {/* Round Layers button directly under zoom control */}
      <LayersControl
        {...layersPanelProps}
        isDesktop={isDesktop}
        open={activePanel === 'layers'}
        onToggleOpen={handleToggleLayers}
        onClosePopover={() => setActivePanel('none')}
      />
    </>
  );

  const bottomRightSlot = (
    <button
      type="button"
      onClick={handleLocateButtonClick}
      aria-label={locateButtonLabel}
      aria-pressed={lastPosition ? isFollowing : undefined}
      title={locateButtonLabel}
      data-testid="locate-btn"
      className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full border shadow-lg transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 active:scale-95 ${
        lastPosition && isFollowing
          ? 'border-blue-500 bg-blue-600 text-white shadow-blue-600/25 hover:bg-blue-700'
          : hasErrorState
            ? 'border-amber-300 bg-white/95 text-amber-700 hover:bg-amber-50'
            : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50 hover:text-blue-600'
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
  );

  const bottomSheetSlot = (
    <BottomSheet
      open={mobileSheetOpen}
      snap={sheetSnap}
      onSnapChange={(nextSnap) => {
        setSheetSnap(nextSnap);
      }}
      onHeightChange={setMobileSheetHeightPx}
      ariaLabel={
        mobileSheetMode === 'layers'
          ? 'Map layers and legend'
          : 'Route options and trip info'
      }
    >
      <MobileRouteSheetBody
        {...sharedRouteProps}
        sheetSnap={sheetSnap}
        onExpandToHalf={() => setSheetSnap('half')}
        layersContent={
          mobileSheetMode === 'layers' ? (
            <LayersPanelContent
              {...layersPanelProps}
              onClose={() => setActivePanel('none')}
            />
          ) : null
        }
      />
    </BottomSheet>
  );

  return (
    <MapOverlayLayout
      topCenter={topCenterSlot}
      toast={toastSlot}
      topLeft={topLeftSlot}
      topRight={topRightSlot}
      bottomRight={bottomRightSlot}
      bottomSheet={bottomSheetSlot}
      hasBanner={isSimActive}
      mobileSheetHeight={mobileSheetOpen ? mobileSheetHeightPx : 0}
      mobileSheetPeekHeight={mobileSheetOpen ? MOBILE_SHEET_PEEK_PX : 0}
      rootProps={{
        'data-testid': 'bengaluru-map-root',
        'data-tracking-status': status,
        'data-following': String(isFollowing),
        'data-has-position': String(Boolean(lastPosition)),
        'data-weather-visible': String(layerPrefs.showWeather),
        'data-hotspots-visible': String(layerPrefs.showHotspots),
        'data-reports-visible': String(layerPrefs.showReports),
        'data-basemap': layerPrefs.basemap,
        'data-rain-simulation': rainSimulation.preset,
        'data-trip-active': String(tripActive),
      }}
    >
      <OverlayInsetsBridge
        map={mapInstance}
        onFocusHotspotRef={focusHotspotWithInsetsRef}
      />

      {/* Interactive Map Canvas (z-index 0 inside MapOverlayLayout) */}
      <div
        ref={mapContainerRef}
        data-testid="map-canvas"
        aria-label="Interactive map of Bengaluru"
        className="h-full w-full"
      />

      <WeatherLayer
        map={mapInstance}
        weather={weather}
        visible={layerPrefs.showWeather}
        lastUpdated={weatherLastUpdated}
      />

      <HotspotLayer
        map={mapInstance}
        hotspots={assessedHotspots}
        visible={layerPrefs.showHotspots}
        rainUpdatedAt={hotspotRainUpdatedAt}
        simulation={rainSimulation}
        livePosition={lastPosition}
        communityOverrides={communityData?.overrides || {}}
        onSubmitFeedback={async (hotspotId, type) => {
          if (!lastPosition) return;
          return await submitFeedback(
            hotspotId,
            type,
            lastPosition.lat,
            lastPosition.lng,
            lastPosition.accuracy ?? 10
          );
        }}
        onShowToast={showToast}
      />

      <RouteLayer
        map={mapInstance}
        routes={routes}
        selectedRouteId={selectedRouteId}
        routeAssessments={routeAssessments}
        destination={destination}
        isPickMode={isPickMode}
        isSimPickMode={isSimPickMode}
        onSelectRoute={selectRoute}
        onPauseFollow={pauseAutoFollow}
        onPickDestination={handlePickDestination}
        onCancelPickMode={() => setIsPickMode(false)}
        onPickSimCenter={handlePickSimCenter}
        onCancelSimPickMode={() => setIsSimPickMode(false)}
      />

      <ReportLayer
        map={mapInstance}
        reports={reports}
        visible={layerPrefs.showReports}
        nowTick={reportClockTick}
      />

      <StopReasonDialog
        open={stopPromptOpen}
        onSelectReason={handleSelectStopReason}
        onSkip={handleSkipStopReason}
      />
    </MapOverlayLayout>
  );
}
