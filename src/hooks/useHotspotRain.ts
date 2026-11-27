import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FLOOD_RISK_CONFIG } from '../config/floodRiskConfig';
import { Hotspot } from '../utils/hotspots';
import {
  HotspotRainMetrics,
  buildHotspotRainGrid,
  buildHotspotRainUrl,
  parseHotspotRainResponse,
} from '../utils/hotspotRain';

export interface UseHotspotRainResult {
  rainByHotspotId: Record<string, HotspotRainMetrics>;
  cellCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  updatedAt: Date | null;
  refresh: () => void;
}

export function useHotspotRain(
  hotspots: readonly Hotspot[]
): UseHotspotRainResult {
  const { cells, hotspotToCellKey } = useMemo(
    () => buildHotspotRainGrid(hotspots),
    [hotspots]
  );

  const [rainByCell, setRainByCell] = useState<
    Record<string, HotspotRainMetrics>
  >({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFetchedAtRef = useRef<number | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  useEffect(() => {
    if (import.meta.env.DEV) {
      console.info(
        `[FloodRoute] Mapped ${hotspots.length} hotspots onto ${cells.length} unique 0.05° Open-Meteo cells`
      );
    }
  }, [cells.length, hotspots.length]);

  const fetchRain = useCallback(async () => {
    if (cells.length === 0) {
      setRainByCell({});
      setIsLoading(false);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!hasLoadedOnceRef.current) {
      setIsLoading(true);
    }
    setIsRefreshing(true);
    setError(null);

    try {
      const response = await fetch(buildHotspotRainUrl(cells), {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Hotspot rainfall request failed (${response.status})`);
      }

      const json: unknown = await response.json();
      if (controller.signal.aborted) return;

      const parsed = parseHotspotRainResponse(json, cells, Date.now());
      const now = new Date();

      hasLoadedOnceRef.current = true;
      lastFetchedAtRef.current = now.getTime();
      setRainByCell(parsed);
      setUpdatedAt(now);
      setError(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      // Keep last good data in `rainByCell` on error
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to load hotspot rainfall.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [cells]);

  useEffect(() => {
    void fetchRain();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchRain();
    }, FLOOD_RISK_CONFIG.weather.refreshIntervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const lastAt = lastFetchedAtRef.current;
      if (
        lastAt === null ||
        Date.now() - lastAt >= FLOOD_RISK_CONFIG.weather.refreshIntervalMs
      ) {
        void fetchRain();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [fetchRain]);

  const rainByHotspotId = useMemo(() => {
    const map: Record<string, HotspotRainMetrics> = {};
    for (const spot of hotspots) {
      const cellKey = hotspotToCellKey[spot.id];
      if (cellKey && rainByCell[cellKey]) {
        map[spot.id] = rainByCell[cellKey];
      }
    }
    return map;
  }, [hotspotToCellKey, hotspots, rainByCell]);

  const refresh = useCallback(() => {
    void fetchRain();
  }, [fetchRain]);

  return {
    rainByHotspotId,
    cellCount: cells.length,
    isLoading,
    isRefreshing,
    error,
    updatedAt,
    refresh,
  };
}
