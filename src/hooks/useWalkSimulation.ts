import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DecisionStep, LatLngPoint } from '../types/navigation';
import {
  computeBearingDegrees,
  formatDistanceImperial,
  formatDurationMinutes,
  haversineDistanceMeters,
} from '../utils/navigationHelpers';

interface PathSegment {
  from: LatLngPoint;
  to: LatLngPoint;
  lengthMeters: number;
  startDist: number;
  endDist: number;
  bearing: number;
}

const SIM_SPEED_METERS_PER_SEC = 18;

export interface UseWalkSimulationResult {
  isSimulating: boolean;
  simLocation: LatLngPoint | null;
  simHeading: number;
  remainingDistanceText: string | null;
  remainingDurationText: string | null;
  remainingDurationMillis: number | null;
  startSimulation: () => void;
  stopSimulation: () => void;
  toggleSimulation: () => void;
}

export function useWalkSimulation(
  fullPath: LatLngPoint[],
  steps: DecisionStep[],
  totalDistanceMeters: number,
  totalDurationMillis: number,
  onStepAdvance: (stepIndex: number) => void
): UseWalkSimulationResult {
  const [isSimulating, setIsSimulating] = useState(false);
  const [simLocation, setSimLocation] = useState<LatLngPoint | null>(null);
  const [simHeading, setSimHeading] = useState(0);
  const [coveredMeters, setCoveredMeters] = useState(0);

  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const coveredRef = useRef(0);
  const lastStepIdxRef = useRef(0);
  const onStepAdvanceRef = useRef(onStepAdvance);

  useEffect(() => {
    onStepAdvanceRef.current = onStepAdvance;
  }, [onStepAdvance]);

  const { segments, totalPathMeters } = useMemo(() => {
    const built: PathSegment[] = [];
    let running = 0;
    for (let i = 0; i < fullPath.length - 1; i++) {
      const from = fullPath[i];
      const to = fullPath[i + 1];
      const len = haversineDistanceMeters(from, to);
      if (len < 0.2) continue;
      built.push({
        from,
        to,
        lengthMeters: len,
        startDist: running,
        endDist: running + len,
        bearing: computeBearingDegrees(from, to),
      });
      running += len;
    }
    return { segments: built, totalPathMeters: running };
  }, [fullPath]);

  const stopSimulation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastFrameTimeRef.current = null;
    setIsSimulating(false);
    setSimLocation(null);
    setCoveredMeters(0);
    coveredRef.current = 0;
  }, []);

  // Reset simulation whenever the route path changes
  useEffect(() => {
    stopSimulation();
  }, [fullPath, stopSimulation]);

  const startSimulation = useCallback(() => {
    if (segments.length === 0) return;
    coveredRef.current = 0;
    lastStepIdxRef.current = 0;
    lastFrameTimeRef.current = null;
    setCoveredMeters(0);
    setSimLocation(segments[0].from);
    setSimHeading(segments[0].bearing);
    onStepAdvanceRef.current(0);
    setIsSimulating(true);
  }, [segments]);

  const toggleSimulation = useCallback(() => {
    if (isSimulating) {
      stopSimulation();
    } else {
      startSimulation();
    }
  }, [isSimulating, startSimulation, stopSimulation]);

  useEffect(() => {
    if (!isSimulating || segments.length === 0) return;

    function tick(now: number) {
      if (lastFrameTimeRef.current === null) {
        lastFrameTimeRef.current = now;
      }
      const dtSeconds = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;

      const nextCovered = Math.min(
        totalPathMeters,
        coveredRef.current + dtSeconds * SIM_SPEED_METERS_PER_SEC
      );
      coveredRef.current = nextCovered;
      setCoveredMeters(nextCovered);

      // Find current segment
      let currentSeg = segments[segments.length - 1];
      for (let i = 0; i < segments.length; i++) {
        if (nextCovered <= segments[i].endDist) {
          currentSeg = segments[i];
          break;
        }
      }

      const ratio =
        currentSeg.lengthMeters > 0
          ? Math.min(
              1,
              Math.max(
                0,
                (nextCovered - currentSeg.startDist) / currentSeg.lengthMeters
              )
            )
          : 1;

      setSimLocation({
        lat:
          currentSeg.from.lat +
          (currentSeg.to.lat - currentSeg.from.lat) * ratio,
        lng:
          currentSeg.from.lng +
          (currentSeg.to.lng - currentSeg.from.lng) * ratio,
      });
      setSimHeading(currentSeg.bearing);

      // Advance active decision step as simulated walker progresses
      if (steps.length > 0 && totalPathMeters > 0) {
        const scaledMeters =
          (nextCovered / totalPathMeters) *
          Math.max(totalDistanceMeters, totalPathMeters);
        let matchedStep = steps.length - 1;
        for (let i = 0; i < steps.length; i++) {
          if (scaledMeters <= steps[i].cumulativeEndMeters) {
            matchedStep = i;
            break;
          }
        }
        if (matchedStep !== lastStepIdxRef.current) {
          lastStepIdxRef.current = matchedStep;
          onStepAdvanceRef.current(matchedStep);
        }
      }

      if (nextCovered >= totalPathMeters) {
        if (steps.length > 0) {
          onStepAdvanceRef.current(steps.length - 1);
        }
        rafRef.current = null;
        lastFrameTimeRef.current = null;
        setIsSimulating(false);
        return;
      }

      rafRef.current = window.requestAnimationFrame(tick);
    }

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameTimeRef.current = null;
    };
  }, [isSimulating, segments, totalPathMeters, steps, totalDistanceMeters]);

  const progressRatio =
    isSimulating && totalPathMeters > 0
      ? Math.min(1, Math.max(0, coveredMeters / totalPathMeters))
      : 0;

  const remainingMeters = isSimulating
    ? Math.max(0, totalDistanceMeters * (1 - progressRatio))
    : null;
  const remainingMs = isSimulating
    ? Math.max(60000, totalDurationMillis * (1 - progressRatio))
    : null;

  return {
    isSimulating,
    simLocation,
    simHeading,
    remainingDistanceText:
      remainingMeters !== null ? formatDistanceImperial(remainingMeters) : null,
    remainingDurationText:
      remainingMs !== null ? formatDurationMinutes(remainingMs) : null,
    remainingDurationMillis: remainingMs,
    startSimulation,
    stopSimulation,
    toggleSimulation,
  };
}
