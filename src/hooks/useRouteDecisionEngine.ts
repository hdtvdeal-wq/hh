import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CityPreset,
  CornerAnchor,
  DecisionStep,
  LatLngPoint,
  RouteAlternativeSummary,
  RouteEndpoint,
  RouteSummaryInfo,
  TravelModeOption,
} from '../types/navigation';
import {
  buildLandmarkDecisionPrompt,
  buildOsrmStreetPrompt,
  classifyAnchorKind,
  computeBearingDegrees,
  formatDistanceImperial,
  formatDurationMinutes,
  formatOsmCategory,
  haversineDistanceMeters,
  mapOsrmManeuverToCode,
  translateManeuverTitle,
} from '../utils/navigationHelpers';

const WALKING_SPEED_MPS = 1.38;

interface OsrmStep {
  distance: number;
  duration: number;
  name: string;
  mode?: string;
  geometry?: {
    coordinates: [number, number][];
  };
  maneuver: {
    type?: string;
    modifier?: string;
    bearing_after?: number;
    location: [number, number];
  };
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry?: {
    coordinates: [number, number][];
  };
  legs: Array<{
    steps: OsrmStep[];
  }>;
}

interface PhotonFeature {
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    city?: string;
  };
  geometry: {
    coordinates: [number, number];
  };
}

function serializeEndpoint(ep: RouteEndpoint | null): string {
  if (!ep) return '';
  if (ep.location) {
    return `${ep.location.lat.toFixed(6)},${ep.location.lng.toFixed(6)}`;
  }
  return ep.query.trim();
}

function getWalkingAdjustedDurationMillis(
  route: OsrmRoute,
  travelMode: TravelModeOption
): number {
  const rawSeconds = route.duration ?? 0;
  const meters = route.distance ?? 0;
  if (travelMode !== 'WALKING') {
    return rawSeconds * 1000;
  }
  const hasDrivingMode = (route.legs ?? []).some((leg) =>
    (leg.steps ?? []).some((s) => s.mode === 'driving')
  );
  const impliedSpeedMps = rawSeconds > 0 ? meters / rawSeconds : 0;
  if (hasDrivingMode || impliedSpeedMps > 2.4) {
    return Math.round((meters / WALKING_SPEED_MPS) * 1000);
  }
  return rawSeconds * 1000;
}

async function resolveEndpointLocation(
  ep: RouteEndpoint,
  city: CityPreset,
  signal: AbortSignal
): Promise<LatLngPoint> {
  if (ep.location) return ep.location;

  const params = new URLSearchParams({
    q: ep.query,
    lat: String(city.center.lat),
    lon: String(city.center.lng),
    city: city.name,
    limit: '3',
  });
  const res = await fetch(`/api/geocode?${params.toString()}`, {
    signal,
  });
  if (!res.ok) {
    throw new Error(`Could not locate "${ep.label}".`);
  }
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const first = data.features?.[0];
  if (!first) {
    throw new Error(`Could not find "${ep.label}" in ${city.name}.`);
  }
  const [lng, lat] = first.geometry.coordinates;
  return { lat, lng };
}

function buildStepsFromOsrmRoute(
  route: OsrmRoute,
  travelMode: TravelModeOption
): {
  steps: DecisionStep[];
  summary: RouteSummaryInfo;
  originPoint: LatLngPoint | null;
  destinationPoint: LatLngPoint | null;
} {
  const rawSteps = (route.legs ?? []).flatMap((leg) => leg.steps ?? []);
  const fullPath: LatLngPoint[] = (route.geometry?.coordinates ?? []).map(
    ([lng, lat]) => ({ lat, lng })
  );

  const totalMeters = route.distance ?? 0;
  const totalDurationMs = getWalkingAdjustedDurationMillis(route, travelMode);
  const useWalkPace =
    travelMode === 'WALKING' &&
    ((route.legs ?? []).some((leg) =>
      (leg.steps ?? []).some((s) => s.mode === 'driving')
    ) ||
      (route.duration > 0 && totalMeters / route.duration > 2.4));

  let runningMeters = 0;

  const steps: DecisionStep[] = rawSteps.map((step, idx) => {
    const isLast = idx === rawSteps.length - 1;
    const maneuver = mapOsrmManeuverToCode(
      step.maneuver?.type,
      step.maneuver?.modifier
    );
    const pathPoints: LatLngPoint[] = (step.geometry?.coordinates ?? []).map(
      ([lng, lat]) => ({ lat, lng })
    );
    const [mLng, mLat] = step.maneuver?.location ?? [0, 0];
    const startLocation: LatLngPoint | null =
      mLat && mLng ? { lat: mLat, lng: mLng } : pathPoints[0] ?? null;
    const endLocation: LatLngPoint | null =
      pathPoints.length > 0 ? pathPoints[pathPoints.length - 1] : startLocation;

    let headingDegrees: number | null =
      typeof step.maneuver?.bearing_after === 'number'
        ? step.maneuver.bearing_after
        : null;
    if (headingDegrees === null && pathPoints.length >= 2) {
      headingDegrees = computeBearingDegrees(pathPoints[0], pathPoints[1]);
    }

    const meters = step.distance ?? 0;
    const durationMs = useWalkPace
      ? Math.round((meters / WALKING_SPEED_MPS) * 1000)
      : (step.duration ?? 0) * 1000;

    const cumulativeStartMeters = runningMeters;
    const cumulativeEndMeters = runningMeters + meters;
    runningMeters = cumulativeEndMeters;

    return {
      index: idx,
      maneuver,
      actionTitle: translateManeuverTitle(maneuver, travelMode, isLast),
      streetPrompt: buildOsrmStreetPrompt(
        maneuver,
        step.name || '',
        travelMode,
        isLast
      ),
      landmarkPrompt: null,
      anchors: [],
      distanceText: formatDistanceImperial(meters),
      durationText: formatDurationMinutes(durationMs),
      distanceMeters: meters,
      cumulativeStartMeters,
      cumulativeEndMeters,
      travelMode,
      startLocation,
      endLocation,
      path: pathPoints,
      headingDegrees,
    };
  });

  const originPoint = fullPath[0] ?? steps[0]?.startLocation ?? null;
  const destinationPoint =
    fullPath[Math.max(0, fullPath.length - 1)] ??
    steps[Math.max(0, steps.length - 1)]?.endLocation ??
    null;

  return {
    steps,
    originPoint,
    destinationPoint,
    summary: {
      distanceText: formatDistanceImperial(totalMeters),
      durationText: formatDurationMinutes(totalDurationMs),
      distanceMeters: totalMeters,
      durationMillis: totalDurationMs,
      fullPath,
    },
  };
}

export interface UseRouteDecisionEngineResult {
  steps: DecisionStep[];
  summary: RouteSummaryInfo | null;
  alternatives: RouteAlternativeSummary[];
  alternativePaths: LatLngPoint[][];
  selectedRouteIndex: number;
  selectRouteIndex: (index: number) => void;
  originPoint: LatLngPoint | null;
  destinationPoint: LatLngPoint | null;
  detourPoint: LatLngPoint | null;
  isLoadingRoute: boolean;
  isEnrichingLandmarks: boolean;
  error: string | null;
  activeStepIndex: number;
  setActiveStepIndex: (index: number) => void;
  fitNonce: number;
  fitEntireRoute: () => void;
  retry: () => void;
}

export function useRouteDecisionEngine(
  city: CityPreset,
  origin: RouteEndpoint | null,
  destination: RouteEndpoint | null,
  travelMode: TravelModeOption,
  detour: RouteEndpoint | null = null
): UseRouteDecisionEngineResult {
  const allRoutesRef = useRef<OsrmRoute[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const anchorCacheRef = useRef<Record<string, CornerAnchor[]>>({});
  const enrichmentTokenRef = useRef<number>(0);
  const enrichmentAbortRef = useRef<AbortController | null>(null);

  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const detourRef = useRef(detour);
  const cityRef = useRef(city);
  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    detourRef.current = detour;
    cityRef.current = city;
  });

  const [steps, setSteps] = useState<DecisionStep[]>([]);
  const [summary, setSummary] = useState<RouteSummaryInfo | null>(null);
  const [alternatives, setAlternatives] = useState<RouteAlternativeSummary[]>(
    []
  );
  const [alternativePaths, setAlternativePaths] = useState<LatLngPoint[][]>(
    []
  );
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [originPoint, setOriginPoint] = useState<LatLngPoint | null>(null);
  const [destinationPoint, setDestinationPoint] = useState<LatLngPoint | null>(
    null
  );
  const [detourPoint, setDetourPoint] = useState<LatLngPoint | null>(null);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [isEnrichingLandmarks, setIsEnrichingLandmarks] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const [retryCounter, setRetryCounter] = useState(0);

  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);
  const detourKey = serializeEndpoint(detour);

  const fitEntireRoute = useCallback(() => {
    setFitNonce((n) => n + 1);
  }, []);

  const enrichStepsWithLandmarks = useCallback(
    async (baseSteps: DecisionStep[], runToken: number, signal: AbortSignal) => {
      if (baseSteps.length === 0) return;

      const candidateIndices: number[] = [];
      baseSteps.forEach((step, idx) => {
        const isTurn =
          step.maneuver.includes('LEFT') ||
          step.maneuver.includes('RIGHT') ||
          step.maneuver.includes('FORK') ||
          step.maneuver.includes('ROUNDABOUT');
        if (idx === 0 || idx === baseSteps.length - 1 || isTurn) {
          candidateIndices.push(idx);
        }
      });
      const selectedIndices = candidateIndices.slice(0, 5);
      if (selectedIndices.length === 0) return;

      setIsEnrichingLandmarks(true);
      let consecutiveFailures = 0;

      for (const idx of selectedIndices) {
        if (
          signal.aborted ||
          enrichmentTokenRef.current !== runToken ||
          consecutiveFailures >= 2
        ) {
          break;
        }
        const step = baseSteps[idx];
        const targetCoord =
          idx === baseSteps.length - 1
            ? step.endLocation ?? step.startLocation
            : step.startLocation ?? step.endLocation;

        if (!targetCoord) continue;

        const cacheKey = `${targetCoord.lat.toFixed(4)},${targetCoord.lng.toFixed(4)}`;
        let anchors = anchorCacheRef.current[cacheKey];

        if (!anchors) {
          try {
            await new Promise((r) => window.setTimeout(r, 250));
            if (signal.aborted || enrichmentTokenRef.current !== runToken) break;

            const params = new URLSearchParams({
              lat: String(targetCoord.lat),
              lon: String(targetCoord.lng),
              mode: 'landmarks',
            });
            const res = await fetch(`/api/reverse?${params.toString()}`, {
              signal,
            });
            if (!res.ok) {
              consecutiveFailures += 1;
              continue;
            }
            const data = (await res.json()) as { features?: PhotonFeature[] };
            if (signal.aborted || enrichmentTokenRef.current !== runToken) break;

            const seenNames: Record<string, boolean> = {};
            anchors = (data.features ?? [])
              .map((f): CornerAnchor | null => {
                const p = f.properties ?? {};
                if (!p.name) return null;
                const normName = p.name.trim().toLowerCase();
                if (seenNames[normName]) return null;
                seenNames[normName] = true;

                const [lng, lat] = f.geometry?.coordinates ?? [0, 0];
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
                const pt = { lat, lng };
                const address = [p.housenumber, p.street]
                  .filter(Boolean)
                  .join(' ');
                const osmUrl = p.osm_id
                  ? `https://www.openstreetmap.org/${
                      p.osm_type === 'W'
                        ? 'way'
                        : p.osm_type === 'R'
                        ? 'relation'
                        : 'node'
                    }/${p.osm_id}`
                  : undefined;

                return {
                  id: `${p.osm_type ?? 'N'}-${p.osm_id ?? normName}`,
                  displayName: p.name,
                  category: formatOsmCategory(p.osm_key, p.osm_value),
                  address,
                  location: pt,
                  osmUrl,
                  distanceMeters: Math.round(
                    haversineDistanceMeters(targetCoord, pt)
                  ),
                  kind: classifyAnchorKind(p.osm_key, p.osm_value),
                };
              })
              .filter((item): item is CornerAnchor => item !== null)
              .sort((a, b) => a.distanceMeters - b.distanceMeters)
              .slice(0, 3);

            anchorCacheRef.current[cacheKey] = anchors;
            consecutiveFailures = 0;
          } catch {
            if (signal.aborted) break;
            consecutiveFailures += 1;
            continue;
          }
        }

        if (signal.aborted || enrichmentTokenRef.current !== runToken) break;

        if (anchors && anchors.length > 0) {
          const stepAnchors =
            idx === 0
              ? anchors.filter((a) => a.distanceMeters <= 35)
              : anchors;
          if (stepAnchors.length > 0) {
            setSteps((prev) =>
              prev.map((s) => {
                if (s.index !== idx) return s;
                return {
                  ...s,
                  anchors: stepAnchors,
                  landmarkPrompt: buildLandmarkDecisionPrompt(
                    s.maneuver,
                    stepAnchors,
                    idx === 0,
                    idx === baseSteps.length - 1
                  ),
                };
              })
            );
          }
        }
      }

      if (enrichmentTokenRef.current === runToken) {
        setIsEnrichingLandmarks(false);
      }
    },
    []
  );

  const applyRouteSelection = useCallback(
    (routes: OsrmRoute[], routeIdx: number) => {
      if (routes.length === 0) return;
      const safeIdx = Math.min(Math.max(0, routeIdx), routes.length - 1);
      const selected = routes[safeIdx];
      const built = buildStepsFromOsrmRoute(selected, travelMode);

      setSteps(built.steps);
      setSummary(built.summary);
      setOriginPoint(built.originPoint);
      setDestinationPoint(built.destinationPoint);
      setActiveStepIndex(0);
      setSelectedRouteIndex(safeIdx);
      setAlternativePaths(
        routes
          .filter((_, idx) => idx !== safeIdx)
          .map((r) =>
            (r.geometry?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng }))
          )
      );
      setFitNonce((n) => n + 1);

      enrichmentAbortRef.current?.abort();
      const enrichController = new AbortController();
      enrichmentAbortRef.current = enrichController;
      const token = ++enrichmentTokenRef.current;
      void enrichStepsWithLandmarks(built.steps, token, enrichController.signal);
    },
    [travelMode, enrichStepsWithLandmarks]
  );

  const selectRouteIndex = useCallback(
    (idx: number) => {
      if (allRoutesRef.current.length === 0) return;
      applyRouteSelection(allRoutesRef.current, idx);
    },
    [applyRouteSelection]
  );

  useEffect(() => {
    if (!originKey || !destinationKey) {
      enrichmentAbortRef.current?.abort();
      allRoutesRef.current = [];
      lastFetchedKeyRef.current = null;
      setSteps([]);
      setSummary(null);
      setAlternatives([]);
      setAlternativePaths([]);
      setOriginPoint(null);
      setDestinationPoint(null);
      setDetourPoint(null);
      setError(null);
      setIsLoadingRoute(false);
      return;
    }

    const requestKey = `${city.id}:${originKey}->${detourKey}->${destinationKey}:${travelMode}::${retryCounter}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const controller = new AbortController();

    async function compute() {
      setError(null);
      setIsLoadingRoute(true);
      setIsEnrichingLandmarks(false);
      enrichmentAbortRef.current?.abort();
      enrichmentTokenRef.current += 1;

      const curOrigin = originRef.current;
      const curDest = destinationRef.current;
      const curDetour = detourRef.current;
      const curCity = cityRef.current;
      if (!curOrigin || !curDest) {
        setIsLoadingRoute(false);
        setError('A start and destination are required.');
        return;
      }

      try {
        const [startPt, endPt, midPt] = await Promise.all([
          resolveEndpointLocation(curOrigin, curCity, controller.signal),
          resolveEndpointLocation(curDest, curCity, controller.signal),
          curDetour
            ? resolveEndpointLocation(curDetour, curCity, controller.signal)
            : Promise.resolve(null),
        ]);

        if (cancelled) return;
        setDetourPoint(midPt);

        const coords = midPt
          ? `${startPt.lng},${startPt.lat};${midPt.lng},${midPt.lat};${endPt.lng},${endPt.lat}`
          : `${startPt.lng},${startPt.lat};${endPt.lng},${endPt.lat}`;

        const routeParams = new URLSearchParams({
          mode: travelMode,
          coords,
          alternatives: midPt ? 'false' : 'true',
        });

        let payload: { code?: string; routes?: OsrmRoute[] } | null = null;
        let lastStatus = 0;

        try {
          const res = await fetch(`/api/route?${routeParams.toString()}`, {
            signal: controller.signal,
          });
          if (res.ok) {
            const json = (await res.json()) as {
              code?: string;
              routes?: OsrmRoute[];
            };
            if (json.code === 'Ok' && (json.routes?.length ?? 0) > 0) {
              payload = json;
            }
          }
          lastStatus = res.status;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') throw err;
        }

        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        setIsLoadingRoute(false);

        const routes = payload?.routes ?? [];
        if (!payload || payload.code !== 'Ok' || routes.length === 0) {
          allRoutesRef.current = [];
          setSteps([]);
          setSummary(null);
          setAlternatives([]);
          setAlternativePaths([]);
          setError(
            lastStatus
              ? `Routing service returned ${lastStatus}`
              : 'No route found between those places.'
          );
          return;
        }

        const sorted = [...routes].sort(
          (a, b) =>
            getWalkingAdjustedDurationMillis(a, travelMode) -
            getWalkingAdjustedDurationMillis(b, travelMode)
        );
        allRoutesRef.current = sorted;
        setAlternatives(
          sorted.map((r, idx) => {
            const adjMs = getWalkingAdjustedDurationMillis(r, travelMode);
            return {
              index: idx,
              durationMillis: adjMs,
              distanceMeters: r.distance ?? 0,
              durationText: formatDurationMinutes(adjMs),
              distanceText: formatDistanceImperial(r.distance ?? 0),
              isFastest: idx === 0,
            };
          })
        );

        applyRouteSelection(sorted, 0);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        lastFetchedKeyRef.current = requestKey;
        setIsLoadingRoute(false);
        allRoutesRef.current = [];
        setSteps([]);
        setSummary(null);
        setAlternatives([]);
        setAlternativePaths([]);
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to calculate route. Please check your locations.'
        );
      }
    }

    void compute();

    return () => {
      cancelled = true;
      controller.abort();
      enrichmentAbortRef.current?.abort();
    };
  }, [
    city.id,
    originKey,
    destinationKey,
    detourKey,
    travelMode,
    retryCounter,
    applyRouteSelection,
  ]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCounter((c) => c + 1);
  }, []);

  return {
    steps,
    summary,
    alternatives,
    alternativePaths,
    selectedRouteIndex,
    selectRouteIndex,
    originPoint,
    destinationPoint,
    detourPoint,
    isLoadingRoute,
    isEnrichingLandmarks,
    error,
    activeStepIndex,
    setActiveStepIndex,
    fitNonce,
    fitEntireRoute,
    retry,
  };
}
