import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DecisionStep, LatLngPoint } from '../types/navigation';
import {
  computeBearingDegrees,
  formatDistanceImperial,
  formatDurationMinutes,
  haversineDistanceMeters,
  projectPointOntoPath,
} from '../utils/navigationHelpers';

interface UseLiveNavigationOptions {
  fullPath: LatLngPoint[];
  steps: DecisionStep[];
  destinationPoint: LatLngPoint | null;
  totalDistanceMeters: number;
  totalDurationMillis: number;
  onStepAdvance: (stepIndex: number) => void;
  onAnchorOriginToUser: (loc: LatLngPoint) => void;
  onRerouteFromLocation: (loc: LatLngPoint) => void;
}

export interface UseLiveNavigationResult {
  gpsLocation: LatLngPoint | null;
  approximateGpsLocation: LatLngPoint | null;
  gpsHeading: number | null;
  gpsAccuracyMeters: number | null;
  isLocating: boolean;
  isWalkingLive: boolean;
  isFollowingUser: boolean;
  hasArrived: boolean;
  geoError: string | null;
  remainingDistanceText: string | null;
  remainingDurationText: string | null;
  remainingDurationMillis: number | null;
  locateUser: (anchorOrigin?: boolean) => void;
  refreshGps: (anchorOrigin?: boolean) => void;
  startLiveWalk: () => void;
  stopLiveWalk: () => void;
  toggleLiveWalk: () => void;
  pauseFollow: () => void;
  recenterUser: () => void;
  clearGeoError: () => void;
}

const OFF_ROUTE_THRESHOLD_METERS = 48;
const REROUTE_COOLDOWN_MS = 8000;
const REROUTE_MIN_MOVE_METERS = 25;
const ARRIVAL_RADIUS_METERS = 22;
const TURN_PREVIEW_METERS = 20;

interface CompassOrientationEvent extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

interface DeviceOrientationStatic {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function shortestAngleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

export function useLiveNavigation({
  fullPath,
  steps,
  destinationPoint,
  totalDistanceMeters,
  totalDurationMillis,
  onStepAdvance,
  onAnchorOriginToUser,
  onRerouteFromLocation,
}: UseLiveNavigationOptions): UseLiveNavigationResult {
  const [gpsLocation, setGpsLocation] = useState<LatLngPoint | null>(null);
  const [approximateGpsLocation, setApproximateGpsLocation] =
    useState<LatLngPoint | null>(null);
  const [gpsHeading, setGpsHeading] = useState<number | null>(null);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(
    null
  );
  const [compassHeading, setCompassHeading] = useState<number | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [isWalkingLive, setIsWalkingLive] = useState(false);
  const [isFollowingUser, setIsFollowingUser] = useState(false);
  const [hasArrived, setHasArrived] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const coarseWatchIdRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const refineTimerRef = useRef<number | null>(null);
  const refineAttemptsRef = useRef<number>(0);

  const prevGpsRef = useRef<LatLngPoint | null>(null);
  const lastFixTimeRef = useRef<number>(0);
  const lastAccuracyRef = useRef<number>(Number.POSITIVE_INFINITY);
  const anchoredAccuracyRef = useRef<number | null>(null);

  const isWalkingLiveRef = useRef(false);
  const anchorOnNextFixRef = useRef(false);
  const lastStepIdxRef = useRef(-1);
  const lastRerouteAtRef = useRef(0);
  const lastRerouteCoordRef = useRef<LatLngPoint | null>(null);

  const hasAbsoluteCompassRef = useRef(false);
  const lastCompassSentRef = useRef<{ heading: number; at: number } | null>(
    null
  );

  const onStepAdvanceRef = useRef(onStepAdvance);
  const onAnchorOriginRef = useRef(onAnchorOriginToUser);
  const onRerouteRef = useRef(onRerouteFromLocation);

  useEffect(() => {
    isWalkingLiveRef.current = isWalkingLive;
  }, [isWalkingLive]);

  useEffect(() => {
    onStepAdvanceRef.current = onStepAdvance;
    onAnchorOriginRef.current = onAnchorOriginToUser;
    onRerouteRef.current = onRerouteFromLocation;
  }, [onStepAdvance, onAnchorOriginToUser, onRerouteFromLocation]);

  const stopWatch = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (refineTimerRef.current !== null) {
      window.clearTimeout(refineTimerRef.current);
      refineTimerRef.current = null;
    }
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (coarseWatchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(coarseWatchIdRef.current);
      coarseWatchIdRef.current = null;
    }
  }, []);

  const handlePositionUpdate = useCallback(
    (pos: GeolocationPosition, isCoarseBackup = false) => {
      if (
        !Number.isFinite(pos.coords.latitude) ||
        !Number.isFinite(pos.coords.longitude) ||
        pos.coords.latitude < -90 ||
        pos.coords.latitude > 90 ||
        pos.coords.longitude < -180 ||
        pos.coords.longitude > 180
      ) {
        setGeoError('The GPS returned an invalid location. Move outdoors and retry.');
        setIsLocating(false);
        return;
      }

      const accuracy =
        typeof pos.coords.accuracy === 'number' &&
        Number.isFinite(pos.coords.accuracy)
          ? pos.coords.accuracy
          : 100;
      const nextLoc: LatLngPoint = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      };
      if (isCoarseBackup || accuracy > 75) {
        if (!prevGpsRef.current) {
          setApproximateGpsLocation(nextLoc);
          setGpsAccuracyMeters(Math.round(accuracy));
          setIsLocating(false);
          setGeoError(
            `Only an approximate location is available (±${Math.round(
              accuracy
            )} m). The map marker is an estimate; wait for a precise GPS fix before starting a live walk.`
          );
          if (isWalkingLiveRef.current) {
            setIsWalkingLive(false);
          }
        }
        return;
      }

      const now = Date.now();
      const fixAgeMs = now - lastFixTimeRef.current;

      if (
        prevGpsRef.current &&
        fixAgeMs < 15000 &&
        accuracy > Math.max(40, lastAccuracyRef.current * 1.5)
      ) {
        return;
      }

      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }

      const prev = prevGpsRef.current;
      const speed = pos.coords.speed;
      if (
        typeof pos.coords.heading === 'number' &&
        Number.isFinite(pos.coords.heading) &&
        (speed === null || speed > 0.5)
      ) {
        setGpsHeading(pos.coords.heading);
      } else if (
        prev &&
        haversineDistanceMeters(prev, nextLoc) > 4 &&
        accuracy <= 65
      ) {
        setGpsHeading(computeBearingDegrees(prev, nextLoc));
      }

      prevGpsRef.current = nextLoc;
      lastFixTimeRef.current = now;
      lastAccuracyRef.current = accuracy;
      if (accuracy <= 40 && coarseWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(coarseWatchIdRef.current);
        coarseWatchIdRef.current = null;
      }

      setIsLocating(false);
      setGpsLocation(nextLoc);
      setApproximateGpsLocation(null);
      setGpsAccuracyMeters(Math.round(accuracy));
      setGeoError(null);

      // Anchor route origin on first fix, and auto-refine if initial lock was coarse (>40m)
      const shouldRefineCoarseOrigin =
        anchoredAccuracyRef.current !== null &&
        anchoredAccuracyRef.current > 40 &&
        accuracy <= 35;

      if (
        (anchorOnNextFixRef.current && accuracy <= 75) ||
        shouldRefineCoarseOrigin
      ) {
        anchorOnNextFixRef.current = false;
        anchoredAccuracyRef.current = accuracy;
        onAnchorOriginRef.current(nextLoc);
      }

      // If fix is still coarse (>45m), nudge high-accuracy GPS up to 3 times to refine lock
      if (accuracy > 45 && refineAttemptsRef.current < 3 && !refineTimerRef.current) {
        refineTimerRef.current = window.setTimeout(() => {
          refineTimerRef.current = null;
          if (lastAccuracyRef.current <= 40 || !('geolocation' in navigator)) {
            return;
          }
          refineAttemptsRef.current += 1;
          navigator.geolocation.getCurrentPosition(
            (refinedPos) => handlePositionUpdate(refinedPos, false),
            () => {
              // Keep existing watchPosition active
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
          );
        }, 6000);
      } else if (accuracy <= 35) {
        refineAttemptsRef.current = 0;
        if (refineTimerRef.current !== null) {
          window.clearTimeout(refineTimerRef.current);
          refineTimerRef.current = null;
        }
      }
    },
    []
  );

  const handlePermissionDenied = useCallback(
    (err: GeolocationPositionError) => {
      stopWatch();
      setIsLocating(false);
      anchorOnNextFixRef.current = false;

      const isEmbedded =
        typeof window !== 'undefined' && window.self !== window.top;
      const isPolicyBlock = /permissions policy|disabled in this document/i.test(
        err.message || ''
      );

      setGeoError(
        isEmbedded || isPolicyBlock
          ? 'Location is blocked in this embedded view. Open the published link directly in your browser tab or use Demo Walk.'
          : 'Location permission was blocked. Enable Precise Location in browser settings or use Demo Walk.'
      );

      if (isWalkingLiveRef.current) {
        setIsWalkingLive(false);
        setIsFollowingUser(false);
      }
    },
    [stopWatch]
  );

  const startHighAccuracyWatch = useCallback(() => {
    if (!('geolocation' in navigator)) return;

    stopWatch();
    refineAttemptsRef.current = 0;

    const startCoarseBackupWatch = () => {
      if (coarseWatchIdRef.current !== null) return;
      coarseWatchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => handlePositionUpdate(pos, true),
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            handlePermissionDenied(err);
          }
        },
        { enableHighAccuracy: false, maximumAge: 30000, timeout: 30000 }
      );
    };

    // Wait 6s for hardware GPS lock before requesting a non-blocking coarse backup fix
    // so phones don't prematurely lock onto a cached Wi-Fi storefront nearby.
    fallbackTimerRef.current = window.setTimeout(() => {
      if (prevGpsRef.current) return;
      startCoarseBackupWatch();
      navigator.geolocation.getCurrentPosition(
        (pos) => handlePositionUpdate(pos, true),
        () => {
          // Keep waiting for high-accuracy watchPosition
        },
        { enableHighAccuracy: false, maximumAge: 15000, timeout: 6000 }
      );
    }, 6000);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => handlePositionUpdate(pos, false),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          handlePermissionDenied(err);
          return;
        }

        if (!prevGpsRef.current) {
          startCoarseBackupWatch();
          navigator.geolocation.getCurrentPosition(
            (pos) => handlePositionUpdate(pos, true),
            (fallbackErr) => {
              if (prevGpsRef.current) {
                setIsLocating(false);
                return;
              }
              setIsLocating(false);
              anchorOnNextFixRef.current = false;
              if (fallbackErr.code === fallbackErr.PERMISSION_DENIED) {
                setGeoError(
                  'Location permission was blocked. Enable Precise Location in browser settings or use Demo Walk.'
                );
              } else if (err.code === err.POSITION_UNAVAILABLE) {
                setGeoError(
                  'GPS is unavailable. Check that location services are enabled, then step outside and retry.'
                );
              } else {
                setGeoError(
                  'Unable to get a GPS lock. Step near a window, set your Start pin on the map, or tap Demo Walk.'
                );
              }
              if (isWalkingLiveRef.current) {
                setIsWalkingLive(false);
                setIsFollowingUser(false);
              }
            },
            { enableHighAccuracy: false, maximumAge: 30000, timeout: 8000 }
          );
        } else {
          setIsLocating(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  }, [handlePermissionDenied, handlePositionUpdate, stopWatch]);

  const ensureWatching = useCallback(
    (anchorOrigin: boolean, forceRestart = false) => {
      if (!('geolocation' in navigator)) {
        setGeoError('Location services are not supported in this browser.');
        setIsWalkingLive(false);
        setIsFollowingUser(false);
        return;
      }

      if (!window.isSecureContext) {
        setGeoError('Live GPS requires an HTTPS connection.');
        setIsWalkingLive(false);
        setIsFollowingUser(false);
        return;
      }

      if (anchorOrigin) {
        anchorOnNextFixRef.current = true;
      }

      setGeoError(null);

      if (forceRestart || watchIdRef.current === null) {
        if (forceRestart) {
          prevGpsRef.current = null;
          lastAccuracyRef.current = Number.POSITIVE_INFINITY;
          anchoredAccuracyRef.current = null;
          setGpsLocation(null);
          setApproximateGpsLocation(null);
          setGpsAccuracyMeters(null);
          setGpsHeading(null);
        }
        setIsLocating(true);
        startHighAccuracyWatch();
      } else {
        setIsLocating(!prevGpsRef.current);
        const isStaleOrCoarse =
          !prevGpsRef.current ||
          lastAccuracyRef.current > 40 ||
          Date.now() - lastFixTimeRef.current > 8000;
        if (isStaleOrCoarse) {
          setIsLocating(true);
          navigator.geolocation.getCurrentPosition(
            (pos) => handlePositionUpdate(pos, false),
            () => {
              setIsLocating(false);
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
          );
        }
      }
    },
    [handlePositionUpdate, startHighAccuracyWatch]
  );

  // Automatically track GPS on startup if permission is already granted
  useEffect(() => {
    if (!('permissions' in navigator) || !('geolocation' in navigator)) return;
    let active = true;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (active && status.state === 'granted') {
          ensureWatching(false);
        }
      })
      .catch(() => {
        // Permissions API unsupported
      });
    return () => {
      active = false;
    };
  }, [ensureWatching]);

  // Listen to device compass orientation during live walk (throttled for mobile performance)
  useEffect(() => {
    if (!isWalkingLive) {
      hasAbsoluteCompassRef.current = false;
      lastCompassSentRef.current = null;
      setCompassHeading(null);
      return;
    }

    function commitCompassHeading(rawHeading: number) {
      const normalized = ((rawHeading % 360) + 360) % 360;
      const now = Date.now();
      const last = lastCompassSentRef.current;
      if (
        last &&
        now - last.at < 150 &&
        shortestAngleDiffDeg(normalized, last.heading) < 4
      ) {
        return;
      }
      if (last && shortestAngleDiffDeg(normalized, last.heading) < 3) {
        return;
      }
      lastCompassSentRef.current = { heading: normalized, at: now };
      setCompassHeading(normalized);
    }

    function handleAbsoluteOrientation(e: Event) {
      const orient = e as CompassOrientationEvent;
      if (
        typeof orient.webkitCompassHeading === 'number' &&
        Number.isFinite(orient.webkitCompassHeading)
      ) {
        hasAbsoluteCompassRef.current = true;
        commitCompassHeading(orient.webkitCompassHeading);
      } else if (
        typeof orient.alpha === 'number' &&
        Number.isFinite(orient.alpha)
      ) {
        hasAbsoluteCompassRef.current = true;
        commitCompassHeading(360 - orient.alpha);
      }
    }

    function handleRelativeOrientation(e: Event) {
      const orient = e as CompassOrientationEvent;
      if (
        typeof orient.webkitCompassHeading === 'number' &&
        Number.isFinite(orient.webkitCompassHeading)
      ) {
        hasAbsoluteCompassRef.current = true;
        commitCompassHeading(orient.webkitCompassHeading);
        return;
      }
      if (hasAbsoluteCompassRef.current && !orient.absolute) {
        return;
      }
      if (
        typeof orient.alpha === 'number' &&
        Number.isFinite(orient.alpha) &&
        orient.absolute
      ) {
        hasAbsoluteCompassRef.current = true;
        commitCompassHeading(360 - orient.alpha);
      }
    }

    window.addEventListener(
      'deviceorientationabsolute',
      handleAbsoluteOrientation
    );
    window.addEventListener('deviceorientation', handleRelativeOrientation);
    return () => {
      window.removeEventListener(
        'deviceorientationabsolute',
        handleAbsoluteOrientation
      );
      window.removeEventListener('deviceorientation', handleRelativeOrientation);
    };
  }, [isWalkingLive]);

  useEffect(() => {
    return () => {
      stopWatch();
    };
  }, [stopWatch]);

  // Reset arrival tracking when route path changes
  useEffect(() => {
    lastStepIdxRef.current = -1;
    setHasArrived(false);
  }, [fullPath]);

  const locateUser = useCallback(
    (anchorOrigin = true) => {
      setIsFollowingUser(true);
      if (gpsLocation && anchorOrigin) {
        anchoredAccuracyRef.current = lastAccuracyRef.current;
        onAnchorOriginRef.current(gpsLocation);
      }
      ensureWatching(anchorOrigin && !gpsLocation);
    },
    [ensureWatching, gpsLocation]
  );

  const refreshGps = useCallback(
    (anchorOrigin = true) => {
      setIsFollowingUser(true);
      ensureWatching(anchorOrigin, true);
    },
    [ensureWatching]
  );

  const startLiveWalk = useCallback(() => {
    lastStepIdxRef.current = -1;
    setHasArrived(false);
    setIsWalkingLive(true);
    setIsFollowingUser(true);

    // Unlock iOS Safari compass orientation from the user tap gesture when available
    if (typeof DeviceOrientationEvent !== 'undefined') {
      const ctor = DeviceOrientationEvent as unknown as DeviceOrientationStatic;
      if (typeof ctor.requestPermission === 'function') {
        void ctor.requestPermission().catch(() => 'denied');
      }
    }

    if (gpsLocation) {
      anchoredAccuracyRef.current = lastAccuracyRef.current;
      onAnchorOriginRef.current(gpsLocation);
      ensureWatching(false);
    } else {
      ensureWatching(true);
    }
  }, [ensureWatching, gpsLocation]);

  const stopLiveWalk = useCallback(() => {
    setIsWalkingLive(false);
    setIsFollowingUser(false);
    setHasArrived(false);
    lastStepIdxRef.current = -1;
  }, []);

  const toggleLiveWalk = useCallback(() => {
    if (isWalkingLive) {
      stopLiveWalk();
    } else {
      startLiveWalk();
    }
  }, [isWalkingLive, startLiveWalk, stopLiveWalk]);

  const pauseFollow = useCallback(() => {
    setIsFollowingUser(false);
  }, []);

  const recenterUser = useCallback(() => {
    setIsFollowingUser(true);
    if (!gpsLocation) {
      ensureWatching(false);
    }
  }, [ensureWatching, gpsLocation]);

  const clearGeoError = useCallback(() => {
    setGeoError(null);
  }, []);

  // Compute live route projection, remaining metrics, step advancement, and off-route rerouting
  const liveMetrics = useMemo(() => {
    if (!isWalkingLive || !gpsLocation || fullPath.length < 2) {
      return null;
    }

    const projection = projectPointOntoPath(gpsLocation, fullPath);
    if (!projection || projection.totalPathMeters <= 0) return null;

    const progressRatio = Math.min(
      1,
      Math.max(0, projection.coveredMeters / projection.totalPathMeters)
    );
    const effectiveTotalMeters = Math.max(
      totalDistanceMeters,
      projection.totalPathMeters
    );
    const remainingMeters = Math.max(
      0,
      effectiveTotalMeters * (1 - progressRatio)
    );
    const remainingMs = Math.max(
      0,
      totalDurationMillis * (1 - progressRatio)
    );

    const distToDestination = destinationPoint
      ? haversineDistanceMeters(gpsLocation, destinationPoint)
      : remainingMeters;

    const arrived =
      distToDestination <= ARRIVAL_RADIUS_METERS &&
      (progressRatio >= 0.7 || effectiveTotalMeters < 60);

    let matchedStep = 0;
    if (arrived && steps.length > 0) {
      matchedStep = steps.length - 1;
    } else if (steps.length > 0) {
      const scaledMeters = progressRatio * effectiveTotalMeters;
      matchedStep = steps.length - 1;
      for (let i = 0; i < steps.length; i++) {
        if (scaledMeters <= steps[i].cumulativeEndMeters) {
          matchedStep = i;
          const distToTurnEnd = steps[i].cumulativeEndMeters - scaledMeters;
          if (
            i < steps.length - 1 &&
            distToTurnEnd >= 0 &&
            distToTurnEnd <= TURN_PREVIEW_METERS &&
            steps[i].distanceMeters > TURN_PREVIEW_METERS * 1.4
          ) {
            matchedStep = i + 1;
          }
          break;
        }
      }
    }

    return {
      projection,
      remainingMeters,
      remainingMs,
      matchedStep,
      arrived,
    };
  }, [
    isWalkingLive,
    gpsLocation,
    fullPath,
    steps,
    destinationPoint,
    totalDistanceMeters,
    totalDurationMillis,
  ]);

  // Synchronize step advancement, arrival status, and automatic off-route rerouting
  useEffect(() => {
    if (!isWalkingLive || !liveMetrics || !gpsLocation) return;

    if (liveMetrics.arrived !== hasArrived) {
      setHasArrived(liveMetrics.arrived);
    }

    if (
      steps.length > 0 &&
      liveMetrics.matchedStep !== lastStepIdxRef.current
    ) {
      lastStepIdxRef.current = liveMetrics.matchedStep;
      onStepAdvanceRef.current(liveMetrics.matchedStep);
    }

    if (
      !liveMetrics.arrived &&
      lastAccuracyRef.current <= 50 &&
      liveMetrics.projection.distanceFromRouteMeters > OFF_ROUTE_THRESHOLD_METERS
    ) {
      const now = Date.now();
      const movedEnough =
        !lastRerouteCoordRef.current ||
        haversineDistanceMeters(lastRerouteCoordRef.current, gpsLocation) >
          REROUTE_MIN_MOVE_METERS;
      if (now - lastRerouteAtRef.current > REROUTE_COOLDOWN_MS && movedEnough) {
        lastRerouteAtRef.current = now;
        lastRerouteCoordRef.current = gpsLocation;
        onRerouteRef.current(gpsLocation);
      }
    }
  }, [isWalkingLive, liveMetrics, gpsLocation, steps.length, hasArrived]);

  const effectiveHeading =
    gpsHeading !== null
      ? gpsHeading
      : compassHeading !== null
      ? compassHeading
      : null;

  return {
    gpsLocation,
    approximateGpsLocation,
    gpsHeading: effectiveHeading,
    gpsAccuracyMeters,
    isLocating,
    isWalkingLive,
    isFollowingUser,
    hasArrived,
    geoError,
    remainingDistanceText: liveMetrics
      ? liveMetrics.arrived
        ? '0 ft'
        : formatDistanceImperial(liveMetrics.remainingMeters)
      : null,
    remainingDurationText: liveMetrics
      ? liveMetrics.arrived
        ? 'Arrived'
        : formatDurationMinutes(liveMetrics.remainingMs)
      : null,
    remainingDurationMillis: liveMetrics ? liveMetrics.remainingMs : null,
    locateUser,
    refreshGps,
    startLiveWalk,
    stopLiveWalk,
    toggleLiveWalk,
    pauseFollow,
    recenterUser,
    clearGeoError,
  };
}
