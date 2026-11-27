import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { ActiveHotspotRiskLevel } from '../config/floodRiskConfig';
import { RouteFloodAssessment } from '../utils/floodRisk';
import {
  DestinationPlace,
  LatLngPoint,
  RouteOption,
} from '../utils/routing';
import { useOverlayInsets } from './layout/MapOverlayLayout';

const ROUTE_PANE_NAME = 'routePane';
const ROUTE_PANE_Z_INDEX = '380';
const RISK_PANE_NAME = 'riskPane';
const RISK_PANE_Z_INDEX = '382';

const ROUTING_ATTRIBUTION =
  '<a href="https://project-osrm.org/" target="_blank" rel="noopener noreferrer">OSRM</a>';
const SEARCH_ATTRIBUTION =
  '<a href="https://nominatim.org/" target="_blank" rel="noopener noreferrer">Nominatim</a>';

const STRETCH_COLORS: Record<string, string> = {
  moderate: '#eab308',
  high: '#dc2626',
  severe: '#dc2626',
};

interface RouteLayerProps {
  map: L.Map | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  routeAssessments?: RouteFloodAssessment[];
  destination: DestinationPlace | null;
  isPickMode: boolean;
  isSimPickMode?: boolean;
  onSelectRoute: (routeId: string) => void;
  onPauseFollow: () => void;
  onPickDestination: (point: LatLngPoint) => void;
  onCancelPickMode: () => void;
  onPickSimCenter?: (point: LatLngPoint) => void;
  onCancelSimPickMode?: () => void;
}

export function RouteLayer({
  map,
  routes,
  selectedRouteId,
  routeAssessments,
  destination,
  isPickMode,
  isSimPickMode = false,
  onSelectRoute,
  onPauseFollow,
  onPickDestination,
  onCancelPickMode,
  onPickSimCenter,
  onCancelSimPickMode,
}: RouteLayerProps) {
  const routesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const riskLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const destinationMarkerRef = useRef<L.CircleMarker | null>(null);
  const routePaneRef = useRef<HTMLElement | null>(null);
  const riskPaneRef = useRef<HTMLElement | null>(null);
  const lastFittedRoutesRef = useRef<RouteOption[] | null>(null);
  const overlayInsets = useOverlayInsets();
  const overlayInsetsRef = useRef(overlayInsets);

  useEffect(() => {
    overlayInsetsRef.current = overlayInsets;
  }, [overlayInsets]);

  const onSelectRouteRef = useRef(onSelectRoute);
  const onPauseFollowRef = useRef(onPauseFollow);
  const onPickDestinationRef = useRef(onPickDestination);
  const onCancelPickModeRef = useRef(onCancelPickMode);
  const onPickSimCenterRef = useRef(onPickSimCenter);
  const onCancelSimPickModeRef = useRef(onCancelSimPickMode);

  useEffect(() => {
    onSelectRouteRef.current = onSelectRoute;
    onPauseFollowRef.current = onPauseFollow;
    onPickDestinationRef.current = onPickDestination;
    onCancelPickModeRef.current = onCancelPickMode;
    onPickSimCenterRef.current = onPickSimCenter;
    onCancelSimPickModeRef.current = onCancelSimPickMode;
  }, [
    onSelectRoute,
    onPauseFollow,
    onPickDestination,
    onCancelPickMode,
    onPickSimCenter,
    onCancelSimPickMode,
  ]);

  // Create routePane (380) and riskPane (382) + attribution
  useEffect(() => {
    if (!map) return;

    let routePane = map.getPane(ROUTE_PANE_NAME);
    if (!routePane) {
      routePane = map.createPane(ROUTE_PANE_NAME);
    }
    routePane.style.zIndex = ROUTE_PANE_Z_INDEX;
    routePaneRef.current = routePane;

    let riskPane = map.getPane(RISK_PANE_NAME);
    if (!riskPane) {
      riskPane = map.createPane(RISK_PANE_NAME);
    }
    riskPane.style.zIndex = RISK_PANE_Z_INDEX;
    riskPaneRef.current = riskPane;

    const routesLayerGroup = L.layerGroup().addTo(map);
    const riskLayerGroup = L.layerGroup().addTo(map);
    routesLayerGroupRef.current = routesLayerGroup;
    riskLayerGroupRef.current = riskLayerGroup;

    map.attributionControl?.addAttribution(ROUTING_ATTRIBUTION);
    map.attributionControl?.addAttribution(SEARCH_ATTRIBUTION);

    return () => {
      map.attributionControl?.removeAttribution(ROUTING_ATTRIBUTION);
      map.attributionControl?.removeAttribution(SEARCH_ATTRIBUTION);
      routesLayerGroup.clearLayers();
      routesLayerGroup.removeFrom(map);
      riskLayerGroup.clearLayers();
      riskLayerGroup.removeFrom(map);
      routesLayerGroupRef.current = null;
      riskLayerGroupRef.current = null;
      if (destinationMarkerRef.current) {
        destinationMarkerRef.current.removeFrom(map);
        destinationMarkerRef.current = null;
      }
      if (routePaneRef.current) {
        routePaneRef.current.replaceChildren();
        routePaneRef.current = null;
      }
      if (riskPaneRef.current) {
        riskPaneRef.current.replaceChildren();
        riskPaneRef.current = null;
      }
    };
  }, [map]);

  // Manage pick-on-map listener (destination or rain simulation center)
  useEffect(() => {
    if (!map || (!isPickMode && !isSimPickMode)) return;

    const container = map.getContainer();
    container.classList.add('map-pick-cursor');

    const handleMapClick = (event: L.LeafletMouseEvent) => {
      const point = { lat: event.latlng.lat, lng: event.latlng.lng };
      if (isSimPickMode && onPickSimCenterRef.current) {
        onPickSimCenterRef.current(point);
        return;
      }
      if (isPickMode) {
        onPickDestinationRef.current(point);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isSimPickMode && onCancelSimPickModeRef.current) {
          onCancelSimPickModeRef.current();
        } else {
          onCancelPickModeRef.current();
        }
      }
    };

    map.on('click', handleMapClick);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      container.classList.remove('map-pick-cursor');
      map.off('click', handleMapClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [map, isPickMode, isSimPickMode]);

  // Render destination marker without duplicates
  useEffect(() => {
    if (!map) return;

    if (!destination) {
      if (destinationMarkerRef.current) {
        destinationMarkerRef.current.removeFrom(map);
        destinationMarkerRef.current = null;
      }
      return;
    }

    if (destinationMarkerRef.current) {
      destinationMarkerRef.current.setLatLng([destination.lat, destination.lng]);
      destinationMarkerRef.current.setTooltipContent(destination.name);
    } else {
      destinationMarkerRef.current = L.circleMarker(
        [destination.lat, destination.lng],
        {
          pane: ROUTE_PANE_NAME,
          radius: 8,
          color: '#ffffff',
          weight: 3,
          opacity: 1,
          fillColor: '#dc2626',
          fillOpacity: 1,
          interactive: true,
        }
      )
        .bindTooltip(destination.name, {
          direction: 'top',
          offset: [0, -10],
        })
        .addTo(map);
    }
  }, [map, destination]);

  // Render routes + risky stretches in riskPane and fit bounds on new route results
  useEffect(() => {
    const routesGroup = routesLayerGroupRef.current;
    const riskGroup = riskLayerGroupRef.current;
    if (!map || !routesGroup || !riskGroup) return;

    routesGroup.clearLayers();
    riskGroup.clearLayers();

    if (routes.length === 0) {
      lastFittedRoutesRef.current = null;
      return;
    }

    // Draw non-selected routes underneath + thinner/fainter risky stretches
    for (const route of routes) {
      if (route.id === selectedRouteId) continue;
      const altLine = L.polyline(route.coordinates, {
        pane: ROUTE_PANE_NAME,
        color: '#64748b',
        weight: 4,
        opacity: 0.55,
        lineCap: 'round',
        lineJoin: 'round',
      });
      altLine.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        onSelectRouteRef.current(route.id);
      });
      altLine.addTo(routesGroup);

      const altAssessment = routeAssessments?.find(
        (item) => item.routeId === route.id
      );
      if (altAssessment) {
        for (const stretch of altAssessment.riskyStretches) {
          L.polyline(stretch.coordinates, {
            pane: RISK_PANE_NAME,
            color: STRETCH_COLORS[stretch.risk],
            weight: 4,
            opacity: 0.42,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false,
          }).addTo(riskGroup);
        }
      }
    }

    // Draw selected route with white casing + solid blue polyline on top
    const activeRoute =
      routes.find((route) => route.id === selectedRouteId) ?? routes[0];
    if (activeRoute) {
      L.polyline(activeRoute.coordinates, {
        pane: ROUTE_PANE_NAME,
        color: '#ffffff',
        weight: 9,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(routesGroup);

      L.polyline(activeRoute.coordinates, {
        pane: ROUTE_PANE_NAME,
        color: '#2563eb',
        weight: 6,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(routesGroup);

      const assessment = routeAssessments?.find(
        (item) => item.routeId === activeRoute.id
      );
      if (assessment) {
        for (const stretch of assessment.riskyStretches) {
          const stretchColor = STRETCH_COLORS[stretch.risk];
          const stretchLine = L.polyline(stretch.coordinates, {
            pane: RISK_PANE_NAME,
            color: stretchColor,
            weight: 7,
            opacity: 0.8,
            lineCap: 'round',
            lineJoin: 'round',
          });
          stretchLine.bindTooltip(
            `Waterlogging risk near ${stretch.hotspotNames.join(', ')} · ${stretch.delayRangeLabel}`,
            { sticky: true, pane: RISK_PANE_NAME }
          );
          stretchLine.addTo(riskGroup);
        }
      }
    }

    // Pause auto-follow first, then fitBounds once for each newly fetched route set
    if (lastFittedRoutesRef.current !== routes) {
      lastFittedRoutesRef.current = routes;
      onPauseFollowRef.current();

      const allCoords: [number, number][] = [];
      for (const route of routes) {
        for (const coord of route.coordinates) {
          allCoords.push(coord);
        }
      }
      if (destination) {
        allCoords.push([destination.lat, destination.lng]);
      }

      if (allCoords.length > 0) {
        const bounds = L.latLngBounds(allCoords);
        const currentInsets = overlayInsetsRef.current;
        const reducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        map.fitBounds(bounds, {
          paddingTopLeft: currentInsets.paddingTopLeft,
          paddingBottomRight: currentInsets.paddingBottomRight,
          maxZoom: 16,
          animate: !reducedMotion,
        });
      }
    }
  }, [map, routes, selectedRouteId, routeAssessments, destination]);

  return null;
}
