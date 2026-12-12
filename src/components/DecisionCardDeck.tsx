import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Landmark,
  List,
  Loader2,
  MapPinned,
  Navigation,
  Square,
  Store,
  TrainFront,
} from 'lucide-react';
import type {
  DecisionStep,
  RouteAlternativeSummary,
  RouteSummaryInfo,
  TravelModeOption,
} from '../types/navigation';
import { ManeuverGlyph } from './ManeuverGlyph';

interface DecisionCardDeckProps {
  steps: DecisionStep[];
  summary: RouteSummaryInfo | null;
  alternatives: RouteAlternativeSummary[];
  selectedRouteIndex: number;
  onSelectRoute: (index: number) => void;
  activeStepIndex: number;
  onSelectStep: (index: number) => void;
  travelMode: TravelModeOption;
  isWalkingLive: boolean;
  isSimulating: boolean;
  hasArrived: boolean;
  isLocating: boolean;
  onToggleLiveWalk: () => void;
  onStopSimulation: () => void;
  remainingDurationText: string | null;
  remainingDistanceText: string | null;
  remainingDurationMillis: number | null;
  isLoadingRoute: boolean;
  isEnrichingLandmarks: boolean;
  error: string | null;
  onRetry: () => void;
}

type ExpandedTab = 'card' | 'all';

function formatArrivalTime(durationMillis: number): string {
  const arrival = new Date(Date.now() + durationMillis);
  return arrival.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatModeLabel(
  mode: TravelModeOption,
  isWalkingLive: boolean,
  isSimulating: boolean,
  hasArrived: boolean
): string {
  if (hasArrived) return 'Arrived';
  if (isWalkingLive) return 'Walking with you';
  if (isSimulating) return 'Demo walk';
  if (mode === 'CYCLING') return 'Bike';
  if (mode === 'DRIVING') return 'Drive';
  return 'Walking';
}

export function DecisionCardDeck({
  steps,
  summary,
  alternatives,
  selectedRouteIndex,
  onSelectRoute,
  activeStepIndex,
  onSelectStep,
  travelMode,
  isWalkingLive,
  isSimulating,
  hasArrived,
  isLocating,
  onToggleLiveWalk,
  onStopSimulation,
  remainingDurationText,
  remainingDistanceText,
  remainingDurationMillis,
  isLoadingRoute,
  isEnrichingLandmarks,
  error,
  onRetry,
}: DecisionCardDeckProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedTab, setExpandedTab] = useState<ExpandedTab>('card');

  const safeIndex = Math.min(
    Math.max(0, activeStepIndex),
    Math.max(0, steps.length - 1)
  );
  const activeStep = steps[safeIndex];
  const nextStep = steps[safeIndex + 1];

  const effectiveDurationMillis =
    remainingDurationMillis ?? summary?.durationMillis ?? 0;

  const arrivalText = useMemo(() => {
    if (!summary) return '';
    return formatArrivalTime(effectiveDurationMillis);
  }, [summary, effectiveDurationMillis]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (steps.length === 0) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSelectStep(Math.min(steps.length - 1, safeIndex + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelectStep(Math.max(0, safeIndex - 1));
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [steps.length, safeIndex, onSelectStep]);

  const shellClassName =
    'fixed inset-x-0 bottom-0 z-[480] rounded-t-3xl border-t border-slate-200/90 bg-white/98 shadow-[0_-10px_32px_rgba(15,23,42,0.14)] backdrop-blur-md sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[420px] sm:rounded-2xl sm:border sm:shadow-xl';

  if (isLoadingRoute) {
    return (
      <section aria-label="Loading route" className={shellClassName}>
        <div className="flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>
        <div className="flex items-center gap-3 px-5 py-4 text-slate-700">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600 shrink-0" />
          <p className="text-sm font-medium">
            Finding fastest walking route and corner landmarks...
          </p>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section role="alert" className={shellClassName}>
        <div className="flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-slate-900">
              Route unavailable
            </p>
            <p className="text-xs text-slate-600 truncate">{error}</p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  if (steps.length === 0 || !activeStep) {
    return (
      <section aria-label="Route prompt" className={shellClassName}>
        <div className="flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>
        <div className="px-5 py-4">
          <p className="font-display text-base font-bold text-slate-900">
            Search or tap the map to walk
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Search any NYC address above or tap anywhere on the map to drop a
            red destination pin.
          </p>
        </div>
      </section>
    );
  }

  const displayDuration = remainingDurationText ?? summary?.durationText ?? '';
  const displayDistance = remainingDistanceText ?? summary?.distanceText ?? '';

  return (
    <section
      id="decision-deck"
      aria-label="Turn-by-turn navigation sheet"
      className={shellClassName}
    >
      {/* Top Drag Handle / Expand Toggle */}
      <button
        type="button"
        onClick={() => setIsExpanded((v) => !v)}
        aria-expanded={isExpanded}
        aria-label={
          isExpanded
            ? 'Collapse turn-by-turn details'
            : 'Expand landmarks and all steps'
        }
        className="flex w-full items-center justify-center pt-2.5 pb-1.5 hover:bg-slate-50/70 rounded-t-3xl sm:rounded-t-2xl"
      >
        <span className="h-1 w-10 rounded-full bg-slate-300" />
      </button>

      {/* Primary Turn Prompt Row */}
      <div className="px-5 pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
              <ManeuverGlyph
                maneuver={activeStep.maneuver}
                travelMode={activeStep.travelMode}
                isLastStep={safeIndex === steps.length - 1}
                className="h-6 w-6"
              />
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-900 truncate">
                {activeStep.streetPrompt}
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 font-mono tabular-nums">
                <span>
                  Step {safeIndex + 1}/{steps.length}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeStep.distanceText}</span>
                {isEnrichingLandmarks && activeStep.anchors.length === 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-slate-400">
                      Checking corner
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Quick Prev / Next Step Chevrons */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => onSelectStep(Math.max(0, safeIndex - 1))}
              aria-label="Previous turn"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={safeIndex >= steps.length - 1}
              onClick={() =>
                onSelectStep(Math.min(steps.length - 1, safeIndex + 1))
              }
              aria-label="Next turn"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Next turn preview + 1-line landmark cue */}
        {nextStep && (
          <p className="mt-1.5 text-xs text-slate-500 truncate">
            <span className="font-semibold text-slate-700">Then: </span>
            {nextStep.streetPrompt} in{' '}
            <span className="font-mono tabular-nums">
              {activeStep.distanceText}
            </span>
          </p>
        )}

        {activeStep.landmarkPrompt && (
          <button
            type="button"
            onClick={() => {
              setIsExpanded(true);
              setExpandedTab('card');
            }}
            className="mt-1.5 flex w-full items-center gap-1.5 text-left text-xs font-medium text-blue-700 hover:underline"
          >
            <MapPinned className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{activeStep.landmarkPrompt}</span>
          </button>
        )}
      </div>

      {/* Expandable Landmarks / All Steps Drawer */}
      {isExpanded && (
        <div className="border-t border-slate-100 px-5 py-3 max-h-[38vh] overflow-y-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Details view"
              className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={expandedTab === 'card'}
                onClick={() => setExpandedTab('card')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  expandedTab === 'card'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Corner Landmarks
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={expandedTab === 'all'}
                onClick={() => setExpandedTab('all')}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  expandedTab === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Steps ({steps.length})
              </button>
            </div>

            {alternatives.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {alternatives.map((alt) => (
                  <button
                    key={alt.index}
                    type="button"
                    onClick={() => onSelectRoute(alt.index)}
                    className={`min-h-[32px] rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap tabular-nums ${
                      alt.index === selectedRouteIndex
                        ? 'border-blue-600 bg-blue-50 text-blue-700 font-semibold'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {alt.isFastest ? 'Fastest' : `Alt ${alt.index}`} ·{' '}
                    {alt.durationText}
                  </button>
                ))}
              </div>
            )}
          </div>

          {expandedTab === 'card' ? (
            activeStep.anchors.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {activeStep.anchors.map((anchor) => (
                  <li
                    key={anchor.id}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {anchor.kind === 'transit' ? (
                        <TrainFront className="h-4 w-4 shrink-0 text-blue-700" />
                      ) : anchor.kind === 'landmark' ? (
                        <Landmark className="h-4 w-4 shrink-0 text-teal-700" />
                      ) : (
                        <Store className="h-4 w-4 shrink-0 text-slate-600" />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 truncate block">
                          {anchor.displayName}
                        </span>
                        <span className="text-xs text-slate-500">
                          {anchor.category} ·{' '}
                          <span className="font-mono tabular-nums">
                            {anchor.distanceMeters} m away
                          </span>
                        </span>
                      </div>
                    </div>

                    {anchor.osmUrl && (
                      <a
                        href={anchor.osmUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline shrink-0 whitespace-nowrap"
                      >
                        <span>Place</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-xs text-slate-500">
                No storefronts or landmarks tagged right on this corner. Switch to
                All Steps to view the full route.
              </p>
            )
          ) : (
            <ol className="divide-y divide-slate-100">
              {steps.map((step) => {
                const isActive = step.index === safeIndex;
                return (
                  <li key={step.index}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectStep(step.index);
                        setExpandedTab('card');
                      }}
                      className={`flex w-full items-start gap-3 py-2.5 px-2 rounded-lg text-left transition-colors ${
                        isActive ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isActive
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <ManeuverGlyph
                          maneuver={step.maneuver}
                          travelMode={step.travelMode}
                          isLastStep={step.index === steps.length - 1}
                          className="h-4 w-4"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {step.index + 1}. {step.streetPrompt}
                          </span>
                          <span className="font-mono text-xs text-slate-500 shrink-0 tabular-nums">
                            {step.distanceText}
                          </span>
                        </div>
                        {step.landmarkPrompt && (
                          <p className="mt-0.5 text-xs text-blue-700 truncate">
                            {step.landmarkPrompt}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}

      {/* Bottom Summary & Live Walk / Steps Actions */}
      {summary && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {displayDuration}
              </span>
              <span className="text-base font-medium text-slate-500 tabular-nums">
                ({displayDistance})
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs font-medium">
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  hasArrived ? 'text-teal-700' : 'text-blue-600'
                }`}
              >
                {isWalkingLive && !hasArrived && (
                  <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
                )}
                <span>
                  {formatModeLabel(
                    travelMode,
                    isWalkingLive,
                    isSimulating,
                    hasArrived
                  )}
                </span>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-500 tabular-nums">
                {hasArrived ? 'At destination' : `Arrives ${arrivalText}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSimulating ? (
              <button
                type="button"
                onClick={onStopSimulation}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-white" aria-hidden="true" />
                <span>Stop Demo</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleLiveWalk}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isWalkingLive
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                }`}
              >
                {isWalkingLive ? (
                  <>
                    <Square
                      className="h-3.5 w-3.5 fill-white"
                      aria-hidden="true"
                    />
                    <span>{isLocating ? 'Locating...' : 'End Walk'}</span>
                  </>
                ) : (
                  <>
                    <Navigation
                      className="h-3.5 w-3.5 fill-white"
                      aria-hidden="true"
                    />
                    <span>{isLocating ? 'Locating...' : 'Start Walk'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isExpanded && expandedTab === 'all') {
                  setIsExpanded(false);
                } else {
                  setIsExpanded(true);
                  setExpandedTab('all');
                }
              }}
              aria-label={
                isExpanded && expandedTab === 'all'
                  ? 'Hide steps'
                  : 'Show all steps'
              }
              className="flex min-h-[42px] min-w-[42px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-slate-600 hover:bg-slate-100 transition-colors"
            >
              {isExpanded && expandedTab === 'all' ? (
                <ChevronUp
                  className="h-4 w-4 rotate-180 transition-transform"
                  aria-hidden="true"
                />
              ) : (
                <List className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="text-[10px] font-semibold">
                {isExpanded && expandedTab === 'all' ? 'Hide' : 'Steps'}
              </span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
