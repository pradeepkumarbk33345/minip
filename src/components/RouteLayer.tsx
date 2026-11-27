import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  DestinationPlace,
  LatLngPoint,
  RouteOption,
} from '../utils/routing';

const ROUTE_PANE_NAME = 'routePane';
const ROUTE_PANE_Z_INDEX = '380';
const ROUTING_ATTRIBUTION =
  'Routing &copy; <a href="https://project-osrm.org/" target="_blank" rel="noopener noreferrer">OSRM</a>';
const SEARCH_ATTRIBUTION =
  'Search &copy; <a href="https://nominatim.org/" target="_blank" rel="noopener noreferrer">Nominatim</a>';

interface RouteLayerProps {
  map: L.Map | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  destination: DestinationPlace | null;
  isPickMode: boolean;
  onSelectRoute: (routeId: string) => void;
  onPauseFollow: () => void;
  onPickDestination: (point: LatLngPoint) => void;
  onCancelPickMode: () => void;
}

export function RouteLayer({
  map,
  routes,
  selectedRouteId,
  destination,
  isPickMode,
  onSelectRoute,
  onPauseFollow,
  onPickDestination,
  onCancelPickMode,
}: RouteLayerProps) {
  const routesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const destinationMarkerRef = useRef<L.CircleMarker | null>(null);
  const paneRef = useRef<HTMLElement | null>(null);
  const lastFittedRoutesRef = useRef<RouteOption[] | null>(null);

  const onSelectRouteRef = useRef(onSelectRoute);
  const onPauseFollowRef = useRef(onPauseFollow);
  const onPickDestinationRef = useRef(onPickDestination);
  const onCancelPickModeRef = useRef(onCancelPickMode);

  useEffect(() => {
    onSelectRouteRef.current = onSelectRoute;
    onPauseFollowRef.current = onPauseFollow;
    onPickDestinationRef.current = onPickDestination;
    onCancelPickModeRef.current = onCancelPickMode;
  }, [onSelectRoute, onPauseFollow, onPickDestination, onCancelPickMode]);

  // Create dedicated routePane (zIndex 380), single layerGroup, and attribution
  useEffect(() => {
    if (!map) return;

    let pane = map.getPane(ROUTE_PANE_NAME);
    if (!pane) {
      pane = map.createPane(ROUTE_PANE_NAME);
    }
    pane.style.zIndex = ROUTE_PANE_Z_INDEX;
    paneRef.current = pane;

    const layerGroup = L.layerGroup().addTo(map);
    routesLayerGroupRef.current = layerGroup;

    map.attributionControl?.addAttribution(ROUTING_ATTRIBUTION);
    map.attributionControl?.addAttribution(SEARCH_ATTRIBUTION);

    return () => {
      map.attributionControl?.removeAttribution(ROUTING_ATTRIBUTION);
      map.attributionControl?.removeAttribution(SEARCH_ATTRIBUTION);
      layerGroup.clearLayers();
      layerGroup.removeFrom(map);
      routesLayerGroupRef.current = null;
      if (destinationMarkerRef.current) {
        destinationMarkerRef.current.removeFrom(map);
        destinationMarkerRef.current = null;
      }
      if (paneRef.current) {
        paneRef.current.replaceChildren();
        paneRef.current = null;
      }
    };
  }, [map]);

  // Manage pick-on-map listener and crosshair cursor cleanly
  useEffect(() => {
    if (!map || !isPickMode) return;

    const container = map.getContainer();
    container.classList.add('map-pick-cursor');

    const handleMapClick = (event: L.LeafletMouseEvent) => {
      onPickDestinationRef.current({
        lat: event.latlng.lat,
        lng: event.latlng.lng,
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancelPickModeRef.current();
      }
    };

    map.on('click', handleMapClick);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      container.classList.remove('map-pick-cursor');
      map.off('click', handleMapClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [map, isPickMode]);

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

  // Render routes and fit bounds when a new route result arrives
  useEffect(() => {
    const layerGroup = routesLayerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    if (routes.length === 0) {
      lastFittedRoutesRef.current = null;
      return;
    }

    // Draw non-selected routes underneath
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
      altLine.addTo(layerGroup);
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
      }).addTo(layerGroup);

      L.polyline(activeRoute.coordinates, {
        pane: ROUTE_PANE_NAME,
        color: '#2563eb',
        weight: 6,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(layerGroup);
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
        const size = map.getSize();
        const isDesktop = size.x >= 640;
        const reducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        map.fitBounds(bounds, {
          paddingTopLeft: isDesktop ? [350, 48] : [24, 140],
          paddingBottomRight: isDesktop ? [56, 56] : [80, 220],
          maxZoom: 16,
          animate: !reducedMotion,
        });
      }
    }
  }, [map, routes, selectedRouteId, destination]);

  return null;
}
