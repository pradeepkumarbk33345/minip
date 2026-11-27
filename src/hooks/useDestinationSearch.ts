import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DestinationPlace,
  buildNominatimUrl,
  parseNominatimResults,
} from '../utils/routing';

const MIN_QUERY_LENGTH = 3;
const MIN_SEARCH_INTERVAL_MS = 1000;

export interface UseDestinationSearchResult {
  results: DestinationPlace[];
  isSearching: boolean;
  error: string | null;
  hasSearched: boolean;
  validationHint: string | null;
  search: (query: string) => void;
  retrySearch: () => void;
  clearSearch: () => void;
}

export function useDestinationSearch(): UseDestinationSearchResult {
  const [results, setResults] = useState<DestinationPlace[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [validationHint, setValidationHint] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const throttleTimerRef = useRef<number | null>(null);
  const lastRequestTimeRef = useRef<number>(0);
  const lastQueryRef = useRef<string>('');

  const clearPendingThrottle = useCallback(() => {
    if (throttleTimerRef.current !== null) {
      window.clearTimeout(throttleTimerRef.current);
      throttleTimerRef.current = null;
    }
  }, []);

  const executeFetch = useCallback(async (trimmedQuery: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    lastRequestTimeRef.current = Date.now();
    setIsSearching(true);
    setError(null);
    setValidationHint(null);

    try {
      const response = await fetch(buildNominatimUrl(trimmedQuery), {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Search failed (${response.status})`);
      }

      const json: unknown = await response.json();
      if (controller.signal.aborted) return;

      const parsed = parseNominatimResults(json);
      setResults(parsed);
      setHasSearched(true);
      setError(null);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      setResults([]);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to search places right now.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  }, []);

  const search = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      if (trimmed.length === 0) {
        setValidationHint(null);
        return;
      }
      if (trimmed.length < MIN_QUERY_LENGTH) {
        setValidationHint('Enter at least 3 characters to search.');
        return;
      }

      lastQueryRef.current = trimmed;
      setValidationHint(null);
      clearPendingThrottle();

      const elapsed = Date.now() - lastRequestTimeRef.current;
      if (elapsed >= MIN_SEARCH_INTERVAL_MS) {
        void executeFetch(trimmed);
      } else {
        setIsSearching(true);
        setError(null);
        throttleTimerRef.current = window.setTimeout(() => {
          throttleTimerRef.current = null;
          void executeFetch(trimmed);
        }, MIN_SEARCH_INTERVAL_MS - elapsed);
      }
    },
    [clearPendingThrottle, executeFetch]
  );

  const retrySearch = useCallback(() => {
    if (lastQueryRef.current.length >= MIN_QUERY_LENGTH) {
      search(lastQueryRef.current);
    }
  }, [search]);

  const clearSearch = useCallback(() => {
    clearPendingThrottle();
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    lastQueryRef.current = '';
    setResults([]);
    setIsSearching(false);
    setError(null);
    setHasSearched(false);
    setValidationHint(null);
  }, [clearPendingThrottle]);

  useEffect(() => {
    return () => {
      clearPendingThrottle();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [clearPendingThrottle]);

  return {
    results,
    isSearching,
    error,
    hasSearched,
    validationHint,
    search,
    retrySearch,
    clearSearch,
  };
}
