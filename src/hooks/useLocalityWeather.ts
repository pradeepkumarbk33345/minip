import { useCallback, useEffect, useRef, useState } from 'react';
import { Locality } from '../data/localities';
import {
  LocalityWeather,
  buildWeatherUrl,
  parseWeatherResponse,
} from '../utils/weather';

export const WEATHER_REFRESH_INTERVAL_MS = 15 * 60 * 1000;

export interface UseLocalityWeatherResult {
  weather: LocalityWeather[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastUpdated: Date | null;
  refresh: () => void;
}

export function useLocalityWeather(
  localities: readonly Locality[]
): UseLocalityWeatherResult {
  const [weather, setWeather] = useState<LocalityWeather[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastFetchedAtRef = useRef<number | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);

  const fetchWeather = useCallback(async () => {
    if (localities.length === 0) {
      setWeather([]);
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
      const response = await fetch(buildWeatherUrl(localities), {
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Weather request failed (${response.status})`);
      }

      const json: unknown = await response.json();
      if (controller.signal.aborted) return;

      const parsed = parseWeatherResponse(json, localities);
      const now = new Date();

      hasLoadedOnceRef.current = true;
      lastFetchedAtRef.current = now.getTime();
      setWeather(parsed);
      setLastUpdated(now);
      setError(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to load weather data.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [localities]);

  useEffect(() => {
    void fetchWeather();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchWeather();
    }, WEATHER_REFRESH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const lastAt = lastFetchedAtRef.current;
      if (
        lastAt === null ||
        Date.now() - lastAt >= WEATHER_REFRESH_INTERVAL_MS
      ) {
        void fetchWeather();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [fetchWeather]);

  const refresh = useCallback(() => {
    void fetchWeather();
  }, [fetchWeather]);

  return {
    weather,
    isLoading,
    isRefreshing,
    error,
    lastUpdated,
    refresh,
  };
}
