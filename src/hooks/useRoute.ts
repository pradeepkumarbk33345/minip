import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LatLngPoint,
  RouteOption,
  buildOsrmRouteUrl,
  parseOsrmResponse,
  pickShortestRouteId,
} from '../utils/routing';

export interface UseRouteResult {
  routes: RouteOption[];
  selectedRouteId: string | null;
  isRouting: boolean;
  error: string | null;
  fetchRoute: (start: LatLngPoint, end: LatLngPoint) => void;
  selectRoute: (routeId: string) => void;
  retryRoute: () => void;
  clearRoute: () => void;
}

export function useRoute(): UseRouteResult {
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [isRouting, setIsRouting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastArgsRef = useRef<{ start: LatLngPoint; end: LatLngPoint } | null>(
    null
  );

  const runFetch = useCallback(
    async (start: LatLngPoint, end: LatLngPoint) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      lastArgsRef.current = { start, end };

      setIsRouting(true);
      setError(null);

      try {
        const response = await fetch(buildOsrmRouteUrl(start, end), {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Routing request failed (${response.status})`);
        }

        const json: unknown = await response.json();
        if (controller.signal.aborted) return;

        const parsed = parseOsrmResponse(json);
        if (parsed.length === 0) {
          setRoutes([]);
          setSelectedRouteId(null);
          setError('No route found');
          return;
        }

        setRoutes(parsed);
        setSelectedRouteId(pickShortestRouteId(parsed));
        setError(null);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        setRoutes([]);
        setSelectedRouteId(null);
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to calculate route.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsRouting(false);
        }
      }
    },
    []
  );

  const fetchRoute = useCallback(
    (start: LatLngPoint, end: LatLngPoint) => {
      void runFetch(start, end);
    },
    [runFetch]
  );

  const retryRoute = useCallback(() => {
    if (lastArgsRef.current) {
      void runFetch(lastArgsRef.current.start, lastArgsRef.current.end);
    }
  }, [runFetch]);

  const selectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
  }, []);

  const clearRoute = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastArgsRef.current = null;
    setRoutes([]);
    setSelectedRouteId(null);
    setIsRouting(false);
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  return {
    routes,
    selectedRouteId,
    isRouting,
    error,
    fetchRoute,
    selectRoute,
    retryRoute,
    clearRoute,
  };
}
