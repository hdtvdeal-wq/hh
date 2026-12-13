import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Settings2, X } from 'lucide-react';
import { CartoNavigationMap } from './components/CartoNavigationMap';
import { DecisionCardDeck } from './components/DecisionCardDeck';
import { FloatingSearchBar } from './components/FloatingSearchBar';
import { CITY_PRESETS } from './data/cities';
import { useLiveNavigation } from './hooks/useLiveNavigation';
import { useRouteDecisionEngine } from './hooks/useRouteDecisionEngine';
import { useWalkSimulation } from './hooks/useWalkSimulation';
import type {
  CityPreset,
  CorridorPreset,
  LatLngPoint,
  RouteEndpoint,
  TravelModeOption,
} from './types/navigation';
import { fetchPublicReverse } from './utils/publicApi';

const DEFAULT_CITY = CITY_PRESETS[0];
const DEFAULT_CORRIDOR = DEFAULT_CITY.corridors[0];

export default function App() {
  const [selectedCity, setSelectedCity] = useState<CityPreset>(DEFAULT_CITY);
  const [travelMode, setTravelMode] = useState<TravelModeOption>('WALKING');
  const [origin, setOrigin] = useState<RouteEndpoint | null>({
    label: DEFAULT_CORRIDOR.originLabel,
    query: DEFAULT_CORRIDOR.originQuery,
    location: DEFAULT_CORRIDOR.originLocation,
  });
  const [destination, setDestination] = useState<RouteEndpoint | null>({
    label: DEFAULT_CORRIDOR.destinationLabel,
    query: DEFAULT_CORRIDOR.destinationQuery,
    location: DEFAULT_CORRIDOR.destinationLocation,
  });
  const [detour, setDetour] = useState<RouteEndpoint | null>(null);
  const [activeCorridorId, setActiveCorridorId] = useState<string | null>(
    DEFAULT_CORRIDOR.id
  );
  const [pinMode, setPinMode] = useState<'destination' | 'origin'>(
    'destination'
  );
  const [startSearchRequest, setStartSearchRequest] = useState(0);
  const [coarseNoticeDismissed, setCoarseNoticeDismissed] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const hasCustomOriginRef = useRef(false);
  const dropAbortRef = useRef<AbortController | null>(null);

  const engine = useRouteDecisionEngine(
    selectedCity,
    origin,
    destination,
    travelMode,
    detour
  );

  const handleAnchorOriginToUser = useCallback((loc: LatLngPoint) => {
    if (hasCustomOriginRef.current) return;
    setOrigin({
      label: 'Current Location',
      query: `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`,
      location: loc,
    });
    setActiveCorridorId(null);
  }, []);

  const handleRerouteFromLocation = useCallback((loc: LatLngPoint) => {
    setOrigin({
      label: 'Current Location',
      query: `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`,
      location: loc,
    });
    setActiveCorridorId(null);
  }, []);

  const liveNav = useLiveNavigation({
    fullPath: engine.summary?.fullPath ?? [],
    steps: engine.steps,
    destinationPoint: engine.destinationPoint,
    totalDistanceMeters: engine.summary?.distanceMeters ?? 0,
    totalDurationMillis: engine.summary?.durationMillis ?? 0,
    onStepAdvance: engine.setActiveStepIndex,
    onAnchorOriginToUser: handleAnchorOriginToUser,
    onRerouteFromLocation: handleRerouteFromLocation,
  });

  const simulation = useWalkSimulation(
    engine.summary?.fullPath ?? [],
    engine.steps,
    engine.summary?.distanceMeters ?? 0,
    engine.summary?.durationMillis ?? 0,
    engine.setActiveStepIndex
  );

  // Reset coarse-notice dismissal whenever GPS becomes accurate again
  useEffect(() => {
    if (liveNav.gpsAccuracyMeters !== null && liveNav.gpsAccuracyMeters <= 60) {
      setCoarseNoticeDismissed(false);
    }
  }, [liveNav.gpsAccuracyMeters]);

  const handleSelectCity = useCallback(
    (city: CityPreset) => {
      setSelectedCity(city);
      hasCustomOriginRef.current = false;
      const firstCorridor = city.corridors[0];
      if (firstCorridor) {
        setOrigin({
          label: firstCorridor.originLabel,
          query: firstCorridor.originQuery,
          location: firstCorridor.originLocation,
        });
        setDestination({
          label: firstCorridor.destinationLabel,
          query: firstCorridor.destinationQuery,
          location: firstCorridor.destinationLocation,
        });
        setDetour(null);
        setTravelMode('WALKING');
        setActiveCorridorId(firstCorridor.id);
      }
      liveNav.clearGeoError();
    },
    [liveNav]
  );

  const handleSelectCorridor = useCallback(
    (corridor: CorridorPreset) => {
      hasCustomOriginRef.current = false;
      setOrigin({
        label: corridor.originLabel,
        query: corridor.originQuery,
        location: corridor.originLocation,
      });
      setDestination({
        label: corridor.destinationLabel,
        query: corridor.destinationQuery,
        location: corridor.destinationLocation,
      });
      setDetour(null);
      setTravelMode(corridor.recommendedMode);
      setActiveCorridorId(corridor.id);
      liveNav.clearGeoError();
    },
    [liveNav]
  );

  const handleSwapEndpoints = useCallback(() => {
    hasCustomOriginRef.current = true;
    setOrigin(destination);
    setDestination(origin);
    setActiveCorridorId(null);
  }, [origin, destination]);

  const handleMapTap = useCallback(
    (point: LatLngPoint) => {
      dropAbortRef.current?.abort();
      const controller = new AbortController();
      dropAbortRef.current = controller;

      const isSettingOrigin = pinMode === 'origin';
      const coordLabel = isSettingOrigin
        ? `Start (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`
        : `Pinned (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`;

      const endpointPayload: RouteEndpoint = {
        label: coordLabel,
        query: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
        location: point,
      };

      if (isSettingOrigin) {
        hasCustomOriginRef.current = true;
        setOrigin(endpointPayload);
        setPinMode('destination');
      } else {
        setDestination(endpointPayload);
      }
      setActiveCorridorId(null);

      void fetchPublicReverse(
        point.lat,
        point.lng,
        'place',
        controller.signal
      )
        .then((data) => {
          const props = data?.features?.[0]?.properties as
            | { name?: string; housenumber?: string; street?: string }
            | undefined;
          if (!props || controller.signal.aborted) return;
          const resolvedName =
            props.name ||
            [props.housenumber, props.street].filter(Boolean).join(' ');
          if (!resolvedName) return;

          if (isSettingOrigin) {
            setOrigin((prev) =>
              prev &&
              prev.location?.lat === point.lat &&
              prev.location?.lng === point.lng
                ? { ...prev, label: resolvedName }
                : prev
            );
          } else {
            setDestination((prev) =>
              prev &&
              prev.location?.lat === point.lat &&
              prev.location?.lng === point.lng
                ? { ...prev, label: resolvedName }
                : prev
            );
          }
        })
        .catch(() => {
          // Keep coordinate label on lookup failure
        });
    },
    [pinMode]
  );

  const handleUseMyLocation = useCallback(() => {
    hasCustomOriginRef.current = false;
    setPinMode('destination');
    setCoarseNoticeDismissed(false);
    simulation.stopSimulation();
    liveNav.refreshGps(true);
  }, [liveNav, simulation]);

  const handleRefreshGps = useCallback(() => {
    hasCustomOriginRef.current = false;
    setCoarseNoticeDismissed(false);
    simulation.stopSimulation();
    liveNav.refreshGps(true);
  }, [liveNav, simulation]);

  const handleToggleLiveWalk = useCallback(() => {
    simulation.stopSimulation();
    liveNav.toggleLiveWalk();
  }, [liveNav, simulation]);

  const handleStartDemoFallback = useCallback(() => {
    liveNav.stopLiveWalk();
    liveNav.clearGeoError();
    simulation.startSimulation();
  }, [liveNav, simulation]);

  useEffect(() => {
    return () => {
      dropAbortRef.current?.abort();
    };
  }, []);

  const activeUserLocation = simulation.isSimulating
    ? simulation.simLocation
    : liveNav.gpsLocation ?? liveNav.approximateGpsLocation;
  const isApproximateUserLocation =
    !simulation.isSimulating &&
    !liveNav.gpsLocation &&
    Boolean(liveNav.approximateGpsLocation);

  const activeUserHeading = simulation.isSimulating
    ? simulation.simHeading
    : liveNav.gpsLocation && liveNav.gpsHeading !== null
    ? liveNav.gpsHeading
    : engine.steps[0]?.headingDegrees ?? 0;

  const remainingDurationText = liveNav.isWalkingLive
    ? liveNav.remainingDurationText
    : simulation.remainingDurationText;
  const remainingDistanceText = liveNav.isWalkingLive
    ? liveNav.remainingDistanceText
    : simulation.remainingDistanceText;
  const remainingDurationMillis = liveNav.isWalkingLive
    ? liveNav.remainingDurationMillis
    : simulation.remainingDurationMillis;

  const isCoarseGps =
    !simulation.isSimulating &&
    !coarseNoticeDismissed &&
    Boolean(liveNav.approximateGpsLocation) &&
    liveNav.gpsAccuracyMeters !== null &&
    liveNav.gpsAccuracyMeters > 75;

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-slate-100 text-slate-900">
      {/* Full-Bleed OpenStreetMap Canvas */}
      <CartoNavigationMap
        city={selectedCity}
        originPoint={origin?.location ?? engine.originPoint}
        destinationPoint={engine.destinationPoint}
        detourPoint={engine.detourPoint}
        userLocation={activeUserLocation}
        isApproximateLocation={isApproximateUserLocation}
        userHeading={activeUserHeading}
        gpsAccuracyMeters={liveNav.gpsAccuracyMeters}
        isActiveWalk={liveNav.isWalkingLive || simulation.isSimulating}
        isSimulating={simulation.isSimulating}
        isFollowingUser={simulation.isSimulating || liveNav.isFollowingUser}
        fullPath={engine.summary?.fullPath ?? []}
        alternativePaths={engine.alternativePaths}
        steps={engine.steps}
        activeStepIndex={engine.activeStepIndex}
        onSelectStep={engine.setActiveStepIndex}
        onDropDestination={handleMapTap}
        onUserPanMap={liveNav.pauseFollow}
        onRecenterUser={liveNav.recenterUser}
        fitNonce={engine.fitNonce}
        onFitRoute={engine.fitEntireRoute}
        onUseMyLocation={handleUseMyLocation}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isLocating={liveNav.isLocating}
      />

      {/* Floating Top Search Bar & Mode Controls */}
      <FloatingSearchBar
        city={selectedCity}
        cities={CITY_PRESETS}
        gpsLocation={liveNav.gpsLocation}
        origin={origin}
        destination={destination}
        detour={detour}
        openStartSearchRequest={startSearchRequest}
        travelMode={travelMode}
        activeCorridorId={activeCorridorId}
        isLocating={liveNav.isLocating}
        onSelectCity={handleSelectCity}
        onSelectCorridor={handleSelectCorridor}
        onChangeOrigin={(ep) => {
          hasCustomOriginRef.current = Boolean(ep);
          setOrigin(ep);
          setActiveCorridorId(null);
        }}
        onChangeDestination={(ep) => {
          setDestination(ep);
          setActiveCorridorId(null);
        }}
        onChangeDetour={(ep) => {
          setDetour(ep);
          setActiveCorridorId(null);
        }}
        onSwapEndpoints={handleSwapEndpoints}
        onChangeTravelMode={setTravelMode}
        onUseMyLocation={handleUseMyLocation}
        onPickStartOnMap={() => setPinMode('origin')}
      />

      {isSettingsOpen && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/45 p-4"
          onClick={() => setIsSettingsOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            className="pointer-events-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-slate-600" aria-hidden="true" />
                <h2
                  id="settings-title"
                  className="font-display text-lg font-bold text-slate-900"
                >
                  Settings
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                aria-label="Close settings"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  App version
                </div>
                <div className="mt-1 font-mono text-sm text-slate-900">
                  {__APP_VERSION__}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3">
                <div className="text-sm font-semibold text-slate-900">
                  GPS status
                </div>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {liveNav.isLocating
                    ? 'Requesting a precise location…'
                    : liveNav.approximateGpsLocation ||
                      (liveNav.gpsAccuracyMeters !== null &&
                        liveNav.gpsAccuracyMeters > 75)
                    ? `Approximate fix only (±${liveNav.gpsAccuracyMeters} m).`
                    : liveNav.gpsLocation
                    ? `Fix received (±${liveNav.gpsAccuracyMeters ?? 'unknown'} m).`
                    : 'No precise location fix yet.'}
                </p>
                {liveNav.geoError && (
                  <p role="status" className="mt-2 text-xs text-amber-800">
                    {liveNav.geoError}
                  </p>
                )}
                <p className="mt-2 text-xs text-slate-500">
                  Live location uses fixes reporting accuracy of 75 m or better.
                </p>
                <button
                  type="button"
                  onClick={handleRefreshGps}
                  disabled={liveNav.isLocating}
                  className="mt-3 inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      liveNav.isLocating ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                  Retry GPS
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Pick Start Pin Mode Banner */}
      {pinMode === 'origin' && (
        <div
          role="status"
          className="pointer-events-auto fixed left-1/2 bottom-[176px] sm:bottom-auto sm:top-28 z-[520] flex w-[92vw] max-w-md -translate-x-1/2 items-center justify-between gap-2.5 rounded-2xl border border-blue-700 bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg"
        >
          <span>Tap your hotel or exact starting spot on the map</span>
          <button
            type="button"
            onClick={() => setPinMode('destination')}
            className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/30 shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Geolocation Error Notice (positioned cleanly above bottom card on mobile so map buttons stay clear) */}
      {pinMode === 'destination' && liveNav.geoError && (
        <div
          role="status"
          className="pointer-events-auto fixed left-1/2 bottom-[176px] sm:bottom-auto sm:top-28 z-[520] flex w-[92vw] max-w-md -translate-x-1/2 flex-col gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2.5 text-xs font-medium text-slate-800 shadow-lg backdrop-blur-md"
        >
          <span className="min-w-0 leading-snug">{liveNav.geoError}</span>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={handleRefreshGps}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Retry GPS
            </button>
            <button
              type="button"
              onClick={() => {
                liveNav.clearGeoError();
                setStartSearchRequest((request) => request + 1);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Search Start
            </button>
            <button
              type="button"
              onClick={() => {
                liveNav.clearGeoError();
                setPinMode('origin');
              }}
              className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
            >
              Pick on Map
            </button>
            {engine.steps.length > 0 && (
              <button
                type="button"
                onClick={handleStartDemoFallback}
                className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
              >
                Demo Walk
              </button>
            )}
            <button
              type="button"
              onClick={liveNav.clearGeoError}
              aria-label="Dismiss location notice"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Approximate GPS Accuracy Warning with Refresh GPS & Pick Start options */}
      {pinMode === 'destination' &&
        !liveNav.geoError &&
        isCoarseGps &&
        liveNav.gpsAccuracyMeters && (
          <div
            role="status"
            className="pointer-events-auto fixed left-1/2 bottom-[176px] sm:bottom-auto sm:top-28 z-[520] flex w-[92vw] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/95 px-3.5 py-2 text-xs font-medium text-amber-950 shadow-lg backdrop-blur-md"
          >
            <span className="min-w-0 leading-snug">
              Indoor GPS (±{liveNav.gpsAccuracyMeters} m)
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleRefreshGps}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 border border-amber-300 hover:bg-amber-100 whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setPinMode('origin')}
                className="rounded-lg bg-amber-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-950 whitespace-nowrap"
              >
                Pick Start
              </button>
              <button
                type="button"
                onClick={() => setCoarseNoticeDismissed(true)}
                aria-label="Dismiss accuracy notice"
                className="flex h-7 w-7 items-center justify-center rounded-full text-amber-700 hover:bg-amber-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* Floating / Anchored Turn-by-Turn Bottom Sheet */}
      <DecisionCardDeck
        steps={engine.steps}
        summary={engine.summary}
        alternatives={engine.alternatives}
        selectedRouteIndex={engine.selectedRouteIndex}
        onSelectRoute={engine.selectRouteIndex}
        activeStepIndex={engine.activeStepIndex}
        onSelectStep={engine.setActiveStepIndex}
        travelMode={travelMode}
        isWalkingLive={liveNav.isWalkingLive}
        isSimulating={simulation.isSimulating}
        hasArrived={liveNav.hasArrived}
        isLocating={liveNav.isLocating}
        onToggleLiveWalk={handleToggleLiveWalk}
        onStopSimulation={simulation.stopSimulation}
        remainingDurationText={remainingDurationText}
        remainingDistanceText={remainingDistanceText}
        remainingDurationMillis={remainingDurationMillis}
        isLoadingRoute={engine.isLoadingRoute}
        isEnrichingLandmarks={engine.isEnrichingLandmarks}
        error={engine.error}
        onRetry={engine.retry}
      />
    </main>
  );
}
