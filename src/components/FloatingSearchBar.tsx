import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bike,
  Car,
  Compass,
  Footprints,
  Landmark,
  Loader2,
  LocateFixed,
  MapPin,
  Plus,
  Route,
  Search,
  Store,
  TrainFront,
  X,
} from 'lucide-react';
import {
  type PlaceSuggestionItem,
  usePlaceAutocomplete,
} from '../hooks/usePlaceAutocomplete';
import type {
  CityPreset,
  CorridorPreset,
  LatLngPoint,
  RouteEndpoint,
  TravelModeOption,
} from '../types/navigation';
import { PlaceSearchInput } from './PlaceSearchInput';

interface FloatingSearchBarProps {
  city: CityPreset;
  cities: CityPreset[];
  gpsLocation: LatLngPoint | null;
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  detour: RouteEndpoint | null;
  openStartSearchRequest: number;
  travelMode: TravelModeOption;
  activeCorridorId: string | null;
  isLocating: boolean;
  onSelectCity: (city: CityPreset) => void;
  onSelectCorridor: (corridor: CorridorPreset) => void;
  onChangeOrigin: (ep: RouteEndpoint | null) => void;
  onChangeDestination: (ep: RouteEndpoint) => void;
  onChangeDetour: (ep: RouteEndpoint | null) => void;
  onSwapEndpoints: () => void;
  onChangeTravelMode: (mode: TravelModeOption) => void;
  onUseMyLocation: () => void;
  onPickStartOnMap: () => void;
}

const MODE_OPTIONS: {
  id: TravelModeOption;
  label: string;
  icon: typeof Footprints;
}[] = [
  { id: 'WALKING', label: 'Walk', icon: Footprints },
  { id: 'CYCLING', label: 'Bike', icon: Bike },
  { id: 'DRIVING', label: 'Drive', icon: Car },
];

function renderHighlightedText(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <span className="font-bold text-slate-950">
        {text.slice(idx, idx + q.length)}
      </span>
      {text.slice(idx + q.length)}
    </>
  );
}

function SuggestionIcon({ kind }: { kind: PlaceSuggestionItem['kind'] }) {
  if (kind === 'transit') {
    return <TrainFront className="h-4 w-4 text-blue-600" aria-hidden="true" />;
  }
  if (kind === 'landmark') {
    return <Landmark className="h-4 w-4 text-teal-600" aria-hidden="true" />;
  }
  if (kind === 'storefront') {
    return <Store className="h-4 w-4 text-slate-600" aria-hidden="true" />;
  }
  return <MapPin className="h-4 w-4 text-blue-600" aria-hidden="true" />;
}

export function FloatingSearchBar({
  city,
  cities,
  gpsLocation,
  origin,
  destination,
  detour,
  openStartSearchRequest,
  travelMode,
  activeCorridorId,
  isLocating,
  onSelectCity,
  onSelectCorridor,
  onChangeOrigin,
  onChangeDestination,
  onChangeDetour,
  onSwapEndpoints,
  onChangeTravelMode,
  onUseMyLocation,
  onPickStartOnMap,
}: FloatingSearchBarProps) {
  const [destInput, setDestInput] = useState(destination?.label ?? '');
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [hasTyped, setHasTyped] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'stops' | 'explore'>(
    'none'
  );
  const [showDetourField, setShowDetourField] = useState(Boolean(detour));

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (openStartSearchRequest === 0) return;
    setIsSuggestOpen(false);
    setActiveDrawer('stops');
  }, [openStartSearchRequest]);

  useEffect(() => {
    if (openStartSearchRequest === 0 || activeDrawer !== 'stops') return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('drawer-origin-input')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeDrawer, openStartSearchRequest]);

  useEffect(() => {
    setDestInput(destination?.label ?? '');
    setHasTyped(false);
  }, [destination?.label, destination?.query]);

  useEffect(() => {
    if (detour) setShowDetourField(true);
  }, [detour]);

  const shouldQueryAutocomplete = isSuggestOpen && hasTyped;
  const { suggestions, isLoading, hasSearched, error, retry, clear } =
    usePlaceAutocomplete(
      shouldQueryAutocomplete ? destInput : '',
      city,
      gpsLocation
    );

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [suggestions]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsSuggestOpen(false);
        setActiveDrawer('none');
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelectSuggestion = useCallback(
    (item: PlaceSuggestionItem) => {
      setDestInput(item.mainText);
      setIsSuggestOpen(false);
      setHasTyped(false);
      setHighlightedIndex(-1);
      clear();
      onChangeDestination({
        label: item.mainText,
        query: item.query,
        location: item.location,
        osmId: item.id,
      });
    },
    [clear, onChangeDestination]
  );

  const handleSubmitRawDestination = useCallback(() => {
    if (highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
      handleSelectSuggestion(suggestions[highlightedIndex]);
      return;
    }
    if (suggestions.length > 0) {
      handleSelectSuggestion(suggestions[0]);
      return;
    }
    const trimmed = destInput.trim();
    if (!trimmed) return;
    setIsSuggestOpen(false);
    setHasTyped(false);
    const qualified = trimmed.toLowerCase().includes(city.name.toLowerCase())
      ? trimmed
      : `${trimmed}, ${city.name}`;
    onChangeDestination({
      label: trimmed,
      query: qualified,
    });
  }, [
    highlightedIndex,
    suggestions,
    handleSelectSuggestion,
    destInput,
    city.name,
    onChangeDestination,
  ]);

  const showTypedDropdown =
    isSuggestOpen &&
    hasTyped &&
    destInput.trim().length >= 2 &&
    (isLoading || suggestions.length > 0 || hasSearched || Boolean(error));

  const showQuickPicks =
    isSuggestOpen && !showTypedDropdown && destInput.trim().length < 2;

  const isAnyDropdownOpen = showTypedDropdown || showQuickPicks;

  return (
    <div
      ref={wrapperRef}
      className="pointer-events-none absolute inset-x-3 top-3 z-[500] sm:inset-x-auto sm:left-4 sm:top-4 sm:w-[420px]"
    >
      {/* Floating Search Bar + Google Maps-Style Attached Suggestions */}
      <div className="pointer-events-auto relative">
        <div
          className={`flex items-center border border-slate-200/80 bg-white/98 px-3.5 shadow-lg backdrop-blur-md ${
            isAnyDropdownOpen
              ? 'rounded-t-2xl border-b-slate-100'
              : 'rounded-2xl'
          }`}
        >
          <Search
            className="h-4 w-4 shrink-0 text-slate-500"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="floating-destination-input"
            type="text"
            value={destInput}
            onFocus={(e) => {
              e.currentTarget.select();
              setIsSuggestOpen(true);
              setActiveDrawer('none');
            }}
            onChange={(e) => {
              setDestInput(e.target.value);
              setHasTyped(true);
              setIsSuggestOpen(true);
              setActiveDrawer('none');
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                if (suggestions.length > 0) {
                  e.preventDefault();
                  setIsSuggestOpen(true);
                  setHighlightedIndex((prev) =>
                    prev < suggestions.length - 1 ? prev + 1 : 0
                  );
                }
              } else if (e.key === 'ArrowUp') {
                if (suggestions.length > 0) {
                  e.preventDefault();
                  setHighlightedIndex((prev) =>
                    prev > 0 ? prev - 1 : suggestions.length - 1
                  );
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                handleSubmitRawDestination();
              } else if (e.key === 'Escape') {
                setIsSuggestOpen(false);
              }
            }}
            placeholder="Search address, place, or landmark..."
            aria-label="Search destination address or place"
            aria-autocomplete="list"
            aria-expanded={isAnyDropdownOpen}
            autoComplete="off"
            className="min-h-[48px] w-full bg-transparent px-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />

          <div className="flex items-center gap-1 shrink-0">
            {isLoading ? (
              <Loader2
                className="h-4 w-4 animate-spin text-blue-600 mx-1"
                aria-label="Searching addresses"
              />
            ) : destInput ? (
              <button
                type="button"
                onClick={() => {
                  setDestInput('');
                  setHasTyped(true);
                  setIsSuggestOpen(true);
                  clear();
                  inputRef.current?.focus();
                }}
                aria-label="Clear address"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setIsSuggestOpen(false);
                setActiveDrawer((d) => (d === 'stops' ? 'none' : 'stops'));
              }}
              aria-expanded={activeDrawer === 'stops'}
              aria-label="Edit start and detour stop"
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeDrawer === 'stops' || detour
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Route className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{detour ? 'Via +1' : 'Stops'}</span>
            </button>
          </div>
        </div>

        {/* Attached Google Maps-Style Address Dropdown */}
        {showTypedDropdown && (
          <div className="overflow-hidden rounded-b-2xl border border-t-0 border-slate-200/90 bg-white shadow-xl">
            {error && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 bg-amber-50 px-4 py-2.5 text-xs text-amber-800"
              >
                <span>{error}</span>
                <button
                  type="button"
                  onClick={retry}
                  className="font-semibold underline hover:text-amber-950 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {suggestions.length > 0 ? (
              <ul
                role="listbox"
                aria-label="Matching addresses and places"
                className="divide-y divide-slate-100 max-h-[52vh] overflow-y-auto"
              >
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <li key={item.id} role="option" aria-selected={isHighlighted}>
                      <button
                        type="button"
                        onClick={() => handleSelectSuggestion(item)}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                          isHighlighted ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-col items-center justify-center w-10 shrink-0">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100">
                            <SuggestionIcon kind={item.kind} />
                          </div>
                          <span className="mt-0.5 text-[10px] font-medium text-slate-400 tabular-nums whitespace-nowrap">
                            {item.distanceText}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-slate-900">
                            {renderHighlightedText(item.mainText, destInput)}
                          </div>
                          {item.secondaryText && (
                            <div className="truncate text-xs text-slate-500 mt-0.5">
                              {item.secondaryText}
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : !isLoading && hasSearched && !error ? (
              <div className="px-4 py-4 text-xs text-slate-500">
                No matching addresses found for &ldquo;{destInput.trim()}&rdquo;.
                Try adding a street name or borough.
              </div>
            ) : isLoading ? (
              <div className="flex items-center gap-2 px-4 py-3.5 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                <span>Finding matching addresses in {city.name}...</span>
              </div>
            ) : null}
          </div>
        )}

        {/* Quick Picks when Search Input Cleared */}
        {showQuickPicks && (
          <div className="overflow-hidden rounded-b-2xl border border-t-0 border-slate-200/90 bg-white shadow-xl">
            <div className="px-4 py-2 text-[11px] font-semibold text-slate-400">
              Popular {city.shortName} destinations — or tap anywhere on the map
            </div>
            <ul className="divide-y divide-slate-100">
              {city.corridors.map((corridor) => (
                <li key={corridor.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSuggestOpen(false);
                      setHasTyped(false);
                      onSelectCorridor(corridor);
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <Landmark className="h-4 w-4 text-teal-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {corridor.destinationLabel}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        From {corridor.originLabel} · {corridor.neighborhood}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Mode & Explore Floating Filter Chips (hidden cleanly while dropdown is open) */}
      {!isAnyDropdownOpen && (
        <div className="pointer-events-auto mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
          {MODE_OPTIONS.map((mode) => {
            const Icon = mode.icon;
            const active = travelMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeTravelMode(mode.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-700 bg-blue-600 text-white'
                    : 'border-slate-200/80 bg-white/95 text-slate-700 hover:bg-white hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{mode.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setIsSuggestOpen(false);
              setActiveDrawer((d) => (d === 'explore' ? 'none' : 'explore'));
            }}
            aria-expanded={activeDrawer === 'explore'}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md transition-colors whitespace-nowrap shrink-0 ${
              activeDrawer === 'explore'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200/80 bg-white/95 text-slate-700 hover:bg-white hover:text-slate-900'
            }`}
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Explore</span>
          </button>
        </div>
      )}

      {/* Stops & Detour Deviation Drawer */}
      {activeDrawer === 'stops' && (
        <div className="pointer-events-auto mt-1.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Start & Detour Stop
            </h2>
            <button
              type="button"
              onClick={() => setActiveDrawer('none')}
              aria-label="Close stops panel"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <PlaceSearchInput
            id="drawer-origin-input"
            label="Starting from"
            placeholder={`Search street or station in ${city.shortName}...`}
            markerTag="A"
            value={origin}
            city={city}
            onSelect={(ep) => onChangeOrigin(ep)}
          />

          {showDetourField && (
            <div>
              <PlaceSearchInput
                id="drawer-detour-input"
                label="Detour stop (Deviation)"
                placeholder={`Optional stop in ${city.shortName}...`}
                markerTag="+"
                value={detour}
                city={city}
                onSelect={(ep) => onChangeDetour(ep)}
              />
              <button
                type="button"
                onClick={() => {
                  onChangeDetour(null);
                  setShowDetourField(false);
                }}
                className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                <X className="h-3 w-3" />
                <span>Remove detour stop</span>
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onUseMyLocation}
                disabled={isLocating}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isLocating ? 'Locating...' : 'My Location'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveDrawer('none');
                  onPickStartOnMap();
                }}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <MapPin className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                <span>Pick Start</span>
              </button>

              {!showDetourField && (
                <button
                  type="button"
                  onClick={() => setShowDetourField(true)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add detour</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onSwapEndpoints}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Swap A & B</span>
            </button>
          </div>
        </div>
      )}

      {/* Explore Cities & Corridors Drawer */}
      {activeDrawer === 'explore' && (
        <div className="pointer-events-auto mt-1.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl space-y-3.5 max-h-[65vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Explore {city.name} Walks
            </h2>
            <button
              type="button"
              onClick={() => setActiveDrawer('none')}
              aria-label="Close explore panel"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            role="group"
            aria-label="Select city"
            className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto"
          >
            {cities.map((c) => {
              const active = c.id === city.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCity(c)}
                  className={`min-h-[34px] flex-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c.shortName}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            {city.corridors.map((corridor) => {
              const isActive = activeCorridorId === corridor.id;
              return (
                <button
                  key={corridor.id}
                  type="button"
                  onClick={() => {
                    onSelectCorridor(corridor);
                    setActiveDrawer('none');
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    isActive
                      ? 'border-blue-600 bg-blue-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">
                      {corridor.label}
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {corridor.neighborhood}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-blue-700 shrink-0">
                    Load
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
