import { useCallback, useEffect, useRef, useState } from 'react';
import { GeoPoint, TrackingStatus } from '../utils/geolocation';
import {
  StopDetectionState,
  createInitialStopDetectionState,
  markStopPrompted,
  shouldPromptStop,
  updateStopDetectionWithFix,
} from '../utils/stopDetection';

const STOP_CHECK_INTERVAL_MS = 5000;

export interface UseStopDetectionParams {
  tripActive: boolean;
  lastPosition: GeoPoint | null;
  routeCoordinates: readonly [number, number][];
  destination: { lat: number; lng: number } | null;
  gpsStatus: TrackingStatus;
}

export interface UseStopDetectionResult {
  stopPromptOpen: boolean;
  stopLocation: GeoPoint | null;
  stopDurationMs: number;
  getStopDurationMs: () => number;
  openSimulatedStop: () => void;
  recordPromptHandled: () => void;
}

export function useStopDetection({
  tripActive,
  lastPosition,
  routeCoordinates,
  destination,
  gpsStatus,
}: UseStopDetectionParams): UseStopDetectionResult {
  const [stopPromptOpen, setStopPromptOpen] = useState<boolean>(false);
  const [stopLocation, setStopLocation] = useState<GeoPoint | null>(null);
  const [stopPromptOpenedAt, setStopPromptOpenedAt] = useState<number | null>(null);
  const [anchorDurationAtOpenMs, setAnchorDurationAtOpenMs] = useState<number>(0);

  const detectionStateRef = useRef<StopDetectionState>(
    createInitialStopDetectionState()
  );
  const wasTripActiveRef = useRef<boolean>(false);
  const lastFedFixRef = useRef<GeoPoint | null>(null);

  const routeCoordinatesRef = useRef(routeCoordinates);
  const destinationRef = useRef(destination);
  const stopPromptOpenRef = useRef(stopPromptOpen);
  const stopPromptOpenedAtRef = useRef<number | null>(null);
  const anchorDurationAtOpenMsRef = useRef<number>(0);

  useEffect(() => {
    routeCoordinatesRef.current = routeCoordinates;
  }, [routeCoordinates]);

  useEffect(() => {
    destinationRef.current = destination;
  }, [destination]);

  useEffect(() => {
    stopPromptOpenRef.current = stopPromptOpen;
  }, [stopPromptOpen]);

  const gpsActive = gpsStatus === 'tracking' || gpsStatus === 'paused';

  // Reset on trip start/end and feed new GPS fixes while trip & GPS are active
  useEffect(() => {
    if (!tripActive) {
      if (wasTripActiveRef.current) {
        detectionStateRef.current = createInitialStopDetectionState();
        lastFedFixRef.current = null;
        stopPromptOpenRef.current = false;
        stopPromptOpenedAtRef.current = null;
        anchorDurationAtOpenMsRef.current = 0;
        setStopPromptOpen(false);
        setStopLocation(null);
        setStopPromptOpenedAt(null);
        setAnchorDurationAtOpenMs(0);
      }
      wasTripActiveRef.current = false;
      return;
    }

    if (!wasTripActiveRef.current) {
      wasTripActiveRef.current = true;
      detectionStateRef.current = createInitialStopDetectionState();
      lastFedFixRef.current = null;
      stopPromptOpenRef.current = false;
      stopPromptOpenedAtRef.current = null;
      anchorDurationAtOpenMsRef.current = 0;
      setStopPromptOpen(false);
      setStopLocation(null);
      setStopPromptOpenedAt(null);
      setAnchorDurationAtOpenMs(0);
    }

    if (gpsActive && lastPosition && lastPosition !== lastFedFixRef.current) {
      lastFedFixRef.current = lastPosition;
      detectionStateRef.current = updateStopDetectionWithFix(
        detectionStateRef.current,
        lastPosition,
        Date.now()
      );
    }
  }, [tripActive, gpsActive, lastPosition]);

  // Periodically check stop condition because stationary browsers emit few GPS updates
  useEffect(() => {
    if (!tripActive || !gpsActive) {
      return;
    }

    const checkForStop = () => {
      const state = detectionStateRef.current;
      const shouldOpen = shouldPromptStop(state, Date.now(), {
        routeCoordinates: routeCoordinatesRef.current,
        destination: destinationRef.current,
        popupOpen: stopPromptOpenRef.current,
      });

      if (shouldOpen && state.anchor) {
        const now = Date.now();
        const anchorMs =
          state.anchorSince !== null ? Math.max(0, now - state.anchorSince) : 0;
        stopPromptOpenRef.current = true;
        anchorDurationAtOpenMsRef.current = anchorMs;
        stopPromptOpenedAtRef.current = now;
        setStopLocation({
          lat: state.anchor.lat,
          lng: state.anchor.lng,
          accuracy: state.anchor.accuracy,
        });
        setAnchorDurationAtOpenMs(anchorMs);
        setStopPromptOpenedAt(now);
        setStopPromptOpen(true);
      }
    };

    const timerId = window.setInterval(checkForStop, STOP_CHECK_INTERVAL_MS);
    return () => {
      window.clearInterval(timerId);
    };
  }, [tripActive, gpsActive]);

  const recordPromptHandled = useCallback(() => {
    const point =
      stopLocation ?? detectionStateRef.current.anchor ?? lastPosition;
    if (point) {
      detectionStateRef.current = markStopPrompted(detectionStateRef.current, {
        lat: point.lat,
        lng: point.lng,
      });
    }
    stopPromptOpenRef.current = false;
    stopPromptOpenedAtRef.current = null;
    anchorDurationAtOpenMsRef.current = 0;
    setStopPromptOpen(false);
    setStopLocation(null);
    setStopPromptOpenedAt(null);
    setAnchorDurationAtOpenMs(0);
  }, [lastPosition, stopLocation]);

  const openSimulatedStop = useCallback(() => {
    if (!lastPosition) return;
    const now = Date.now();
    const state = detectionStateRef.current;
    const anchorMs =
      state.anchorSince !== null ? Math.max(0, now - state.anchorSince) : 0;
    stopPromptOpenRef.current = true;
    anchorDurationAtOpenMsRef.current = anchorMs;
    stopPromptOpenedAtRef.current = now;
    setStopLocation(lastPosition);
    setAnchorDurationAtOpenMs(anchorMs);
    setStopPromptOpenedAt(now);
    setStopPromptOpen(true);
  }, [lastPosition]);

  const getStopDurationMs = useCallback(() => {
    if (stopPromptOpenedAtRef.current === null) return 0;
    return (
      anchorDurationAtOpenMsRef.current +
      Math.max(0, Date.now() - stopPromptOpenedAtRef.current)
    );
  }, []);

  const stopDurationMs =
    stopPromptOpenedAt !== null
      ? anchorDurationAtOpenMs + Math.max(0, Date.now() - stopPromptOpenedAt)
      : 0;

  return {
    stopPromptOpen,
    stopLocation,
    stopDurationMs,
    getStopDurationMs,
    openSimulatedStop,
    recordPromptHandled,
  };
}
