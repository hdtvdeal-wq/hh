import { useCallback, useEffect, useRef, useState } from 'react';
import type { CityPreset, LatLngPoint } from '../types/navigation';
import {
  classifyAnchorKind,
  formatDistanceImperial,
  haversineDistanceMeters,
} from '../utils/navigationHelpers';

export interface PlaceSuggestionItem {
  id: string;
  mainText: string;
  secondaryText: string;
  query: string;
  location: LatLngPoint;
  distanceText: string;
  kind: 'landmark' | 'storefront' | 'transit' | 'address';
}

interface PhotonFeature {
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    district?: string;
    city?: string;
    state?: string;
    postcode?: string;
  };
  geometry: {
    coordinates: [number, number];
  };
}

function formatPhotonSecondary(
  p: PhotonFeature['properties'],
  mainText: string
): string {
  const parts: string[] = [];
  const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
  if (streetLine && streetLine !== mainText) {
    parts.push(streetLine);
  }
  if (p.district && p.district !== mainText) {
    parts.push(p.district);
  } else if (p.locality && p.locality !== mainText) {
    parts.push(p.locality);
  }
  if (p.city && p.city !== mainText && p.city !== p.district) {
    parts.push(p.city);
  }
  if (p.state && p.state !== p.city) {
    parts.push(p.state);
  }
  if (p.postcode) {
    parts.push(p.postcode);
  }
  return parts.join(', ');
}

function getSuggestionKind(
  p: PhotonFeature['properties']
): PlaceSuggestionItem['kind'] {
  if (!p.name) return 'address';
  return classifyAnchorKind(p.osm_key, p.osm_value);
}

export function usePlaceAutocomplete(
  inputText: string,
  city: CityPreset,
  referencePoint?: LatLngPoint | null
) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const trimmed = inputText.trim();
  const effectiveLat = referencePoint?.lat ?? city.center.lat;
  const effectiveLng = referencePoint?.lng ?? city.center.lng;
  const biasLat = effectiveLat.toFixed(3);
  const biasLng = effectiveLng.toFixed(3);
  const cityName = city.name;

  useEffect(() => {
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      setHasSearched(false);
      return;
    }

    const requestKey = `${trimmed}::${biasLat},${biasLng}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const controller = new AbortController();
    const refCoord: LatLngPoint = {
      lat: Number(biasLat),
      lng: Number(biasLng),
    };

    const timerId = window.setTimeout(async () => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      setIsLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          q: trimmed,
          lat: biasLat,
          lon: biasLng,
          city: cityName,
          limit: '18',
        });
        const res = await fetch(`/api/geocode?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Search returned ${res.status}`);
        }
        const data = (await res.json()) as { features?: PhotonFeature[] };
        if (cancelled) return;

        const seenLabels = new Set<string>();
        const coordCounts = new Map<string, number>();
        const mapped: PlaceSuggestionItem[] = [];

        (data.features ?? []).forEach((f, idx) => {
          const p = f.properties ?? {};
          const [lng, lat] = f.geometry?.coordinates ?? [0, 0];
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

          // Filter out internal radio/antenna towers that share building addresses
          if (p.osm_key === 'man_made' && p.osm_value === 'tower') return;

          const coordBucket = `${lat.toFixed(4)},${lng.toFixed(4)}`;
          const countAtCoord = coordCounts.get(coordBucket) ?? 0;
          if (countAtCoord >= 2) return;

          const streetLine = [p.housenumber, p.street].filter(Boolean).join(' ');
          const mainText =
            p.name || streetLine || p.locality || p.city || trimmed;
          const secondaryText = formatPhotonSecondary(p, mainText);
          const dedupeKey = `${mainText.toLowerCase()}||${secondaryText.toLowerCase()}`;
          if (seenLabels.has(dedupeKey)) return;

          seenLabels.add(dedupeKey);
          coordCounts.set(coordBucket, countAtCoord + 1);

          const meters = haversineDistanceMeters(refCoord, { lat, lng });
          const osmId = p.osm_id
            ? `${p.osm_type ?? 'N'}-${p.osm_id}`
            : `s-${idx}`;

          mapped.push({
            id: `${osmId}-${idx}`,
            mainText,
            secondaryText,
            query: secondaryText ? `${mainText}, ${secondaryText}` : mainText,
            location: { lat, lng },
            distanceText: formatDistanceImperial(meters),
            kind: getSuggestionKind(p),
          });
        });

        if (cancelled) return;
        setSuggestions(mapped.slice(0, 12));
        setHasSearched(true);
        setIsLoading(false);
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        setSuggestions([]);
        setHasSearched(true);
        setIsLoading(false);
        setError('Could not load addresses. Press Enter to search anyway.');
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [trimmed, biasLat, biasLng, cityName, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const clear = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setError(null);
    setIsLoading(false);
    setHasSearched(false);
  }, []);

  return { suggestions, isLoading, hasSearched, error, retry, clear };
}
