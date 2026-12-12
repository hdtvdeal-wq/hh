import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import express from 'express';
import type { Request, Response } from 'express';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const USER_AGENT = 'CrosswalkNav/1.0 (https://openstreetmap.org)';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function createTtlCache<T>(maxEntries: number, ttlMs: number) {
  const store = new Map<string, CacheEntry<T>>();

  return {
    get(key: string): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key: string, value: T): void {
      if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
  };
}

interface GeoJsonFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    district?: string;
    city?: string;
    state?: string;
    postcode?: string;
  };
}

interface NominatimAddress {
  house_number?: string;
  road?: string;
  neighbourhood?: string;
  suburb?: string;
  borough?: string;
  city?: string;
  town?: string;
  village?: string;
  state?: string;
  postcode?: string;
}

interface NominatimItem {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  class?: string;
  type?: string;
  name?: string;
  address?: NominatimAddress;
}

const geocodeCache = createTtlCache<{ features: GeoJsonFeature[] }>(
  400,
  5 * 60 * 1000
);
const reverseCache = createTtlCache<{ features: GeoJsonFeature[] }>(
  600,
  15 * 60 * 1000
);
const routeCache = createTtlCache<Record<string, unknown>>(200, 2 * 60 * 1000);

function parseBoundedNumber(
  raw: unknown,
  min: number,
  max: number
): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function mapNominatimToGeoJsonFeature(item: NominatimItem): GeoJsonFeature | null {
  const lat = Number.parseFloat(item.lat ?? '');
  const lon = Number.parseFloat(item.lon ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const addr = item.address ?? {};
  const firstDisplayPart = item.display_name
    ? item.display_name.split(',')[0]?.trim()
    : undefined;
  const street = addr.road;
  const housenumber = addr.house_number;
  const derivedName =
    item.name ||
    (street && housenumber ? `${housenumber} ${street}` : undefined) ||
    firstDisplayPart;

  const osmTypeShort =
    item.osm_type === 'way'
      ? 'W'
      : item.osm_type === 'relation'
      ? 'R'
      : 'N';

  return {
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [lon, lat],
    },
    properties: {
      osm_type: osmTypeShort,
      osm_id: item.osm_id,
      osm_key: item.class,
      osm_value: item.type,
      name: derivedName,
      housenumber,
      street,
      locality: addr.neighbourhood || addr.suburb,
      district: addr.borough,
      city: addr.city || addr.town || addr.village,
      state: addr.state,
      postcode: addr.postcode,
    },
  };
}

async function fetchJsonSafe<T>(
  url: string,
  timeoutMs: number
): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

const COORDS_PATTERN =
  /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:;-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?){1,2}$/;

function validateCoordsList(raw: string): string | null {
  const trimmed = raw.trim();
  if (!COORDS_PATTERN.test(trimmed)) return null;

  const pairs = trimmed.split(';');
  for (const pair of pairs) {
    const [lonStr, latStr] = pair.split(',');
    const lon = Number(lonStr);
    const lat = Number(latStr);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      lon < -180 ||
      lon > 180 ||
      lat < -90 ||
      lat > 90
    ) {
      return null;
    }
  }
  return trimmed;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/geocode', async (req: Request, res: Response) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (rawQ.length < 1 || rawQ.length > 200) {
      res.status(400).json({ error: 'Invalid search query', features: [] });
      return;
    }

    const lat = parseBoundedNumber(req.query.lat, -90, 90);
    const lon = parseBoundedNumber(req.query.lon, -180, 180);
    const cityHint =
      typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 80) : '';
    const limitRaw = parseBoundedNumber(req.query.limit, 1, 20);
    const limit = limitRaw ? Math.round(limitRaw) : 18;

    const cacheKey = `${rawQ.toLowerCase()}::${lat?.toFixed(3) ?? 'none'},${
      lon?.toFixed(3) ?? 'none'
    }::${cityHint.toLowerCase()}::${limit}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const photonParams = new URLSearchParams({
      q: rawQ,
      limit: String(limit),
      lang: 'en',
    });
    if (lat !== null && lon !== null) {
      photonParams.set('lat', String(lat));
      photonParams.set('lon', String(lon));
    }

    const photonData = await fetchJsonSafe<{ features?: GeoJsonFeature[] }>(
      `https://photon.komoot.io/api/?${photonParams.toString()}`,
      6000
    );

    let features = photonData?.features ?? [];

    if (features.length === 0) {
      const nomQuery =
        cityHint && !rawQ.toLowerCase().includes(cityHint.toLowerCase())
          ? `${rawQ}, ${cityHint}`
          : rawQ;
      const nomParams = new URLSearchParams({
        format: 'json',
        addressdetails: '1',
        limit: String(Math.min(limit, 12)),
        q: nomQuery,
      });

      const nomData = await fetchJsonSafe<NominatimItem[]>(
        `https://nominatim.openstreetmap.org/search?${nomParams.toString()}`,
        6000
      );
      if (Array.isArray(nomData)) {
        features = nomData
          .map(mapNominatimToGeoJsonFeature)
          .filter((item): item is GeoJsonFeature => item !== null);
      }
    }

    const payload = { features };
    if (features.length > 0) {
      geocodeCache.set(cacheKey, payload);
    }
    res.json(payload);
  });

  app.get('/api/reverse', async (req: Request, res: Response) => {
    const lat = parseBoundedNumber(req.query.lat, -90, 90);
    const lon = parseBoundedNumber(req.query.lon, -180, 180);
    const mode = req.query.mode === 'landmarks' ? 'landmarks' : 'place';

    if (lat === null || lon === null) {
      res.status(400).json({ features: [] });
      return;
    }

    const cacheKey = `${lat.toFixed(4)},${lon.toFixed(4)}:${mode}`;
    const cached = reverseCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    let features: GeoJsonFeature[] = [];

    if (mode === 'landmarks') {
      const url =
        `https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}` +
        `&radius=0.09&limit=5&osm_tag=shop&osm_tag=amenity&osm_tag=tourism&osm_tag=leisure&osm_tag=railway&osm_tag=historic`;
      const data = await fetchJsonSafe<{ features?: GeoJsonFeature[] }>(url, 5000);
      features = data?.features ?? [];
    } else {
      const photonData = await fetchJsonSafe<{ features?: GeoJsonFeature[] }>(
        `https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&limit=1&lang=en`,
        5000
      );
      features = photonData?.features ?? [];

      if (features.length === 0) {
        const nomData = await fetchJsonSafe<NominatimItem>(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`,
          5000
        );
        if (nomData) {
          const converted = mapNominatimToGeoJsonFeature(nomData);
          if (converted) {
            features = [converted];
          }
        }
      }
    }

    const payload = { features };
    reverseCache.set(cacheKey, payload);
    res.json(payload);
  });

  app.get('/api/route', async (req: Request, res: Response) => {
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : 'WALKING';
    const mode =
      rawMode === 'CYCLING' || rawMode === 'DRIVING' ? rawMode : 'WALKING';

    const rawCoords = typeof req.query.coords === 'string' ? req.query.coords : '';
    const coords = validateCoordsList(rawCoords);
    if (!coords) {
      res
        .status(400)
        .json({ code: 'InvalidQuery', message: 'Invalid route coordinates.' });
      return;
    }

    const alternatives = req.query.alternatives === 'false' ? 'false' : 'true';
    const cacheKey = `${mode}:${alternatives}:${coords}`;
    const cached = routeCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const qs = `steps=true&overview=full&geometries=geojson&alternatives=${alternatives}`;
    const candidateUrls =
      mode === 'CYCLING'
        ? [`https://routing.openstreetmap.de/routed-bike/route/v1/cycling/${coords}?${qs}`]
        : mode === 'DRIVING'
        ? [`https://router.project-osrm.org/route/v1/driving/${coords}?${qs}`]
        : [
            `https://routing.openstreetmap.de/routed-foot/route/v1/walking/${coords}?${qs}`,
            `https://router.project-osrm.org/route/v1/foot/${coords}?${qs}`,
          ];

    for (const url of candidateUrls) {
      const json = await fetchJsonSafe<{ code?: string; routes?: unknown[] }>(
        url,
        7500
      );
      if (json && json.code === 'Ok' && Array.isArray(json.routes) && json.routes.length > 0) {
        routeCache.set(cacheKey, json);
        res.json(json);
        return;
      }
    }

    res.status(502).json({
      code: 'UpstreamError',
      message: 'Routing service is temporarily unavailable.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
    }
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Crosswalk server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
