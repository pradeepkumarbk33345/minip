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

  const detectionStateRef = useRef<StopDetectionState>(
    createInitialStopDetectionState()
  );
  const wasTripActiveRef = useRef<boolean>(false);
  const lastFedFixRef = useRef<GeoPoint | null>(null);

  const routeCoordinatesRef = useRef(routeCoordinates);
  const destinationRef = useRef(destination);
  const stopPromptOpenRef = useRef(stopPromptOpen);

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
        setStopPromptOpen(false);
        setStopLocation(null);
      }
      wasTripActiveRef.current = false;
      return;
    }

    if (!wasTripActiveRef.current) {
      wasTripActiveRef.current = true;
      detectionStateRef.current = createInitialStopDetectionState();
      lastFedFixRef.current = null;
      stopPromptOpenRef.current = false;
      setStopPromptOpen(false);
      setStopLocation(null);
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
        stopPromptOpenRef.current = true;
        setStopLocation({
          lat: state.anchor.lat,
          lng: state.anchor.lng,
          accuracy: state.anchor.accuracy,
        });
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
    setStopPromptOpen(false);
    setStopLocation(null);
  }, [lastPosition, stopLocation]);

  const openSimulatedStop = useCallback(() => {
    if (!lastPosition) return;
    stopPromptOpenRef.current = true;
    setStopLocation(lastPosition);
    setStopPromptOpen(true);
  }, [lastPosition]);

  return {
    stopPromptOpen,
    stopLocation,
    openSimulatedStop,
    recordPromptHandled,
  };
}
