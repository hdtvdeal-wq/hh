interface ApiFeature {
  type?: string;
  geometry: {
    type?: string;
    coordinates: [number, number];
  };
  properties: Record<string, unknown>;
}

function isStaticHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.location.hostname.endsWith('.github.io') ||
      !window.location.hostname.startsWith('localhost'))
  );
}

export async function fetchPublicGeocode(
  params: URLSearchParams,
  signal?: AbortSignal
): Promise<{ features: ApiFeature[] }> {
  if (!isStaticHost()) {
    const res = await fetch(`/api/geocode?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`Search returned ${res.status}`);
    return (await res.json()) as { features: ApiFeature[] };
  }

  const photonParams = new URLSearchParams({
    q: params.get('q') ?? '',
    limit: params.get('limit') ?? '18',
    lang: 'en',
  });
  if (params.has('lat') && params.has('lon')) {
    photonParams.set('lat', params.get('lat')!);
    photonParams.set('lon', params.get('lon')!);
  }
  const res = await fetch(`https://photon.komoot.io/api/?${photonParams}`, {
    signal,
  });
  if (!res.ok) throw new Error(`Search returned ${res.status}`);
  return (await res.json()) as { features: ApiFeature[] };
}

export async function fetchPublicReverse(
  lat: number,
  lon: number,
  mode: 'place' | 'landmarks',
  signal?: AbortSignal
): Promise<{ features: ApiFeature[] }> {
  if (!isStaticHost()) {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      mode,
    });
    const res = await fetch(`/api/reverse?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`Reverse lookup returned ${res.status}`);
    return (await res.json()) as { features: ApiFeature[] };
  }

  const params = new URLSearchParams({ lon: String(lon), lat: String(lat), limit: '1', lang: 'en' });
  if (mode === 'landmarks') {
    params.set('radius', '900');
  }
  const res = await fetch(`https://photon.komoot.io/reverse?${params}`, { signal });
  if (!res.ok) throw new Error(`Reverse lookup returned ${res.status}`);
  return (await res.json()) as { features: ApiFeature[] };
}

export async function fetchPublicRoute(
  mode: 'WALKING' | 'CYCLING' | 'DRIVING',
  coords: string,
  alternatives: boolean,
  signal?: AbortSignal
): Promise<{ code: string; routes: unknown[] }> {
  if (!isStaticHost()) {
    const params = new URLSearchParams({
      mode,
      coords,
      alternatives: alternatives ? 'true' : 'false',
    });
    const res = await fetch(`/api/route?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`Routing returned ${res.status}`);
    return (await res.json()) as { code: string; routes: unknown[] };
  }

  const profile =
    mode === 'CYCLING'
      ? 'cycling'
      : mode === 'DRIVING'
      ? 'driving'
      : 'walking';
  const base =
    mode === 'CYCLING'
      ? 'https://routing.openstreetmap.de/routed-bike/route/v1'
      : mode === 'DRIVING'
      ? 'https://router.project-osrm.org/route/v1'
      : 'https://routing.openstreetmap.de/routed-foot/route/v1';
  const params =
    'steps=true&overview=full&geometries=geojson&alternatives=' +
    (alternatives ? 'true' : 'false');
  const res = await fetch(`${base}/${profile}/${coords}?${params}`, { signal });
  if (!res.ok) throw new Error(`Routing returned ${res.status}`);
  return (await res.json()) as { code: string; routes: unknown[] };
}
