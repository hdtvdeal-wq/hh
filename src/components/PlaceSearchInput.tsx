import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import {
  type PlaceSuggestionItem,
  usePlaceAutocomplete,
} from '../hooks/usePlaceAutocomplete';
import type { CityPreset, RouteEndpoint } from '../types/navigation';

interface PlaceSearchInputProps {
  id: string;
  label: string;
  placeholder: string;
  markerTag: string;
  value: RouteEndpoint | null;
  city: CityPreset;
  onSelect: (endpoint: RouteEndpoint) => void;
  disabled?: boolean;
}

export function PlaceSearchInput({
  id,
  label,
  placeholder,
  markerTag,
  value,
  city,
  onSelect,
  disabled = false,
}: PlaceSearchInputProps) {
  const [inputText, setInputText] = useState(value?.label ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputText(value?.label ?? '');
  }, [value?.label, value?.query]);

  const queryForHook = isOpen ? inputText : '';
  const { suggestions, isLoading, error, retry, clear } =
    usePlaceAutocomplete(queryForHook, city);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSuggestionSelect = useCallback(
    (item: PlaceSuggestionItem) => {
      setInputText(item.mainText);
      setIsOpen(false);
      clear();
      onSelect({
        label: item.mainText,
        query: item.query,
        location: item.location,
        osmId: item.id,
      });
    },
    [onSelect, clear]
  );

  const handleSubmitRaw = useCallback(() => {
    const trimmed = inputText.trim();
    if (!trimmed) return;
    setIsOpen(false);
    const qualified = trimmed.toLowerCase().includes(city.name.toLowerCase())
      ? trimmed
      : `${trimmed}, ${city.name}`;
    onSelect({
      label: trimmed,
      query: qualified,
    });
  }, [inputText, city.name, onSelect]);

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor={id}
        className="block text-xs font-medium text-slate-600 mb-1.5"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="absolute left-3 flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 font-mono text-xs font-semibold text-white"
        >
          {markerTag}
        </span>
        <input
          id={id}
          type="text"
          value={inputText}
          disabled={disabled}
          onFocus={(e) => {
            e.currentTarget.select();
            setIsOpen(true);
          }}
          onChange={(e) => {
            setInputText(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSubmitRaw();
            } else if (e.key === 'Escape') {
              setIsOpen(false);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white pl-11 pr-10 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-100 disabled:text-slate-400"
        />
        {isLoading ? (
          <Loader2
            className="absolute right-3 h-4 w-4 animate-spin text-slate-400"
            aria-label="Searching places"
          />
        ) : inputText ? (
          <button
            type="button"
            onClick={() => {
              setInputText('');
              setIsOpen(true);
              clear();
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <Search
            className="pointer-events-none absolute right-3 h-4 w-4 text-slate-400"
            aria-hidden="true"
          />
        )}
      </div>

      {isOpen && (suggestions.length > 0 || error) && (
        <div className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs text-amber-800 bg-amber-50"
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

          {suggestions.length > 0 && (
            <ul
              role="listbox"
              aria-label={`${label} suggestions`}
              className="divide-y divide-slate-100 max-h-64 overflow-y-auto"
            >
              {suggestions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleSuggestionSelect(item)}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                  >
                    <MapPin className="h-4 w-4 shrink-0 text-blue-600" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {item.mainText}
                      </div>
                      {item.secondaryText && (
                        <div className="truncate text-xs text-slate-500">
                          {item.secondaryText}
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums shrink-0">
                      {item.distanceText}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
