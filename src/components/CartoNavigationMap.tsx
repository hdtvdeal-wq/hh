import { useEffect, useRef, useState } from 'react';
import {
  Map as MapLibre,
  Marker,
  Popup,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type Marker as MapLibreMarker,
} from 'maplibre-gl';
import { LocateFixed, Maximize2, Settings2 } from 'lucide-react';
import type {
  CartoBasemapStyle,
  CityPreset,
  CornerAnchor,
  DecisionStep,
  LatLngPoint,
} from '../types/navigation';
import {
  computeBearingDegrees,
  haversineDistanceMeters,
} from '../utils/navigationHelpers';

interface CartoNavigationMapProps {
  city: CityPreset;
  originPoint: LatLngPoint | null;
  destinationPoint: LatLngPoint | null;
  detourPoint: LatLngPoint | null;
  userLocation: LatLngPoint | null;
  isApproximateLocation: boolean;
  userHeading: number;
  gpsAccuracyMeters?: number | null;
  isActiveWalk: boolean;
  isSimulating: boolean;
  isFollowingUser: boolean;
  fullPath: LatLngPoint[];
  alternativePaths: LatLngPoint[][];
  steps: DecisionStep[];
  activeStepIndex: number;
  onSelectStep: (index: number) => void;
  onDropDestination: (point: LatLngPoint) => void;
  onUserPanMap: () => void;
  onRecenterUser: () => void;
  fitNonce: number;
  onFitRoute: () => void;
  onUseMyLocation: () => void;
  onOpenSettings: () => void;
  isLocating: boolean;
}

const MAP_STYLES: Record<CartoBasemapStyle, string> = {
  osm: 'https://tiles.openfreemap.org/styles/liberty',
  voyager: 'https://tiles.openfreemap.org/styles/bright',
  light_all: 'https://tiles.openfreemap.org/styles/positron',
  dark_all: 'https://tiles.openfreemap.org/styles/dark',
};

const TILE_STYLES: { id: CartoBasemapStyle; label: string }[] = [
  { id: 'osm', label: 'Liberty' },
  { id: 'voyager', label: 'Bright' },
  { id: 'light_all', label: 'Positron' },
  { id: 'dark_all', label: 'Dark' },
];

interface MapMarkerIcon {
  html: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

function createMapIcon(
  html: string,
  width: number,
  height: number,
  anchorX = width / 2,
  anchorY = height / 2
): MapMarkerIcon {
  return { html, width, height, anchorX, anchorY };
}

function createUserLocationArrowIcon(
  headingDeg: number,
  isActiveWalk: boolean,
  isApproximateLocation: boolean
): MapMarkerIcon {
  const haloBg = isApproximateLocation
    ? 'rgba(245,158,11,0.22)'
    : isActiveWalk
    ? 'rgba(37,99,235,0.24)'
    : 'rgba(59,130,246,0.18)';
  const haloBorder = isApproximateLocation
    ? 'rgba(217,119,6,0.65)'
    : isActiveWalk
    ? 'rgba(37,99,235,0.5)'
    : 'rgba(59,130,246,0.34)';
  return createMapIcon(
    `<div data-user-halo="true" style="width:54px;height:54px;border-radius:9999px;background:${haloBg};border:1.5px solid ${haloBorder};display:flex;align-items:center;justify-content:center;"><div style="width:34px;height:34px;border-radius:9999px;background:#ffffff;box-shadow:0 3px 12px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;"><svg data-user-arrow="true" width="19" height="19" viewBox="0 0 24 24" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;will-change:transform;" aria-hidden="true"><path d="M12 2L20.5 20L12 16L3.5 20Z" fill="#2563EB"/></svg></div></div>`,
    54,
    54
  );
}

function createOriginDotIcon(): MapMarkerIcon {
  return createMapIcon(
    `<div style="width:14px;height:14px;border-radius:9999px;background:#1E40AF;border:2.5px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
    14,
    14
  );
}

function createDestinationDotPinIcon(): MapMarkerIcon {
  return createMapIcon(
    `<div style="position:relative;width:38px;height:44px;display:flex;align-items:flex-end;justify-content:center;"><div style="position:absolute;bottom:0;width:30px;height:30px;border-radius:9999px;background:rgba(239,68,68,0.24);"></div><div style="position:absolute;bottom:8px;width:14px;height:14px;border-radius:9999px;background:#EF4444;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.32);"></div><div style="position:absolute;top:2px;width:13px;height:13px;border-radius:9999px;background:#EF4444;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.28);"></div><div style="position:absolute;top:14px;width:2.5px;height:14px;background:#B91C1C;border-radius:2px;"></div></div>`,
    38,
    44,
    19,
    34
  );
}

function createDetourPinIcon(): MapMarkerIcon {
  return createMapIcon(
    `<div style="width:28px;height:28px;border-radius:9999px;background:#0D9488;color:#ffffff;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;font-family:'Plus Jakarta Sans',sans-serif;font-size:14px;font-weight:800;">+</div>`,
    28,
    28
  );
}

function createInlineRouteChevronIcon(
  headingDeg: number,
  isHighlighted: boolean,
  scale: number
): MapMarkerIcon {
  const fill = isHighlighted ? '#FDE047' : '#FFFFFF';
  return createMapIcon(
    `<div data-route-arrow="true" style="width:28px;height:28px;border-radius:9999px;background:#1D4ED8;border:2px solid #FFFFFF;box-shadow:0 0 0 2px rgba(37,99,235,0.38),0 2px 7px rgba(15,23,42,0.5);display:flex;align-items:center;justify-content:center;pointer-events:none;transform:scale(${scale});transform-origin:center;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;" aria-hidden="true"><path d="M12 2.5L21.5 21.5L12 17L2.5 21.5Z" fill="${fill}"/></svg></div>`,
    28,
    28
  );
}

function routeArrowScale(zoom: number): number {
  return Math.min(1.45, Math.max(1, 1 + (zoom - 15) * 0.11));
}

function createTurnCornerIcon(
  headingDeg: number,
  isActive: boolean
): MapMarkerIcon {
  const size = isActive ? 30 : 20;
  const bg = isActive ? '#0D9488' : '#FFFFFF';
  const border = isActive ? '#FFFFFF' : '#1D4ED8';
  const arrowFill = isActive ? '#FFFFFF' : '#1D4ED8';
  const svgSize = isActive ? 15 : 10;
  return createMapIcon(
    `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid ${border};box-shadow:0 2px 6px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;cursor:pointer;"><svg width="${svgSize}" height="${svgSize}" viewBox="0 0 24 24" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;" aria-hidden="true"><path d="M12 2.5L19.5 19.5L12 15.5L4.5 19.5Z" fill="${arrowFill}"/></svg></div>`,
    size,
    size
  );
}

function createLandmarkIcon(kind: CornerAnchor['kind']): MapMarkerIcon {
  const color =
    kind === 'transit' ? '#1D4ED8' : kind === 'landmark' ? '#0D9488' : '#0F172A';
  return createMapIcon(
    `<div style="width:14px;height:14px;border-radius:9999px;background:${color};border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
    14,
    14
  );
}

function buildAnchorPopupContent(anchor: CornerAnchor): HTMLElement {
  const container = document.createElement('div');
  container.style.minWidth = '180px';
  container.style.fontFamily = "'DM Sans', sans-serif";

  const title = document.createElement('div');
  title.style.fontWeight = '700';
  title.style.fontSize = '13px';
  title.style.color = '#0F172A';
  title.textContent = anchor.displayName;
  container.appendChild(title);

  const meta = document.createElement('div');
  meta.style.fontSize = '12px';
  meta.style.color = '#475569';
  meta.style.marginTop = '2px';
  meta.textContent = `${anchor.category} · ${anchor.distanceMeters} m away`;
  container.appendChild(meta);

  if (anchor.address) {
    const addr = document.createElement('div');
    addr.style.fontSize = '11px';
    addr.style.color = '#64748B';
    addr.style.marginTop = '2px';
    addr.textContent = anchor.address;
    container.appendChild(addr);
  }

  if (anchor.osmUrl) {
    const link = document.createElement('a');
    link.href = anchor.osmUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'inline-block';
    link.style.marginTop = '6px';
    link.style.fontSize = '11px';
    link.style.fontWeight = '600';
    link.style.color = '#1D4ED8';
    link.style.textDecoration = 'underline';
    link.textContent = 'View place on OpenStreetMap';
    container.appendChild(link);
  }

  return container;
}

function samplePathArrows(
  points: LatLngPoint[],
  spacingMeters: number
): Array<{ location: LatLngPoint; bearing: number }> {
  if (points.length < 2) return [];
  const results: Array<{ location: LatLngPoint; bearing: number }> = [];
  let accum = spacingMeters * 0.4;

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const segLen = haversineDistanceMeters(start, end);
    if (segLen < 1) continue;

    const bearing = computeBearingDegrees(start, end);
    let offset = accum;
    while (offset <= segLen) {
      const t = offset / segLen;
      results.push({
        location: {
          lat: start.lat + (end.lat - start.lat) * t,
          lng: start.lng + (end.lng - start.lng) * t,
        },
        bearing,
      });
      offset += spacingMeters;
    }
    accum = offset - segLen;
  }

  return results;
}

function addMapDataLayers(map: MapLibreMap): void {
  const firstSymbolLayer = map
    .getStyle()
    .layers.find((layer) => layer.type === 'symbol')?.id;

  if (!map.getSource('crosswalk-routes')) {
    map.addSource('crosswalk-routes', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addLayer(
      {
        id: 'crosswalk-route-alternatives',
        type: 'line',
        source: 'crosswalk-routes',
        filter: ['==', ['get', 'kind'], 'alternative'],
        paint: {
          'line-color': '#94A3B8',
          'line-width': 5,
          'line-opacity': 0.55,
          'line-dasharray': [2, 2.5],
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      },
      firstSymbolLayer
    );
    map.addLayer(
      {
        id: 'crosswalk-route-glow',
        type: 'line',
        source: 'crosswalk-routes',
        filter: [
          'any',
          ['==', ['get', 'kind'], 'route'],
          ['==', ['get', 'kind'], 'active'],
        ],
        paint: {
          'line-color': '#3B82F6',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            14,
            16,
            22,
            20,
            30,
          ],
          'line-opacity': 0.45,
          'line-blur': 8,
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      },
      firstSymbolLayer
    );
    map.addLayer(
      {
        id: 'crosswalk-route-casing',
        type: 'line',
        source: 'crosswalk-routes',
        filter: ['==', ['get', 'kind'], 'route'],
        paint: {
          'line-color': '#1E40AF',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            7,
            16,
            11,
            20,
            14,
          ],
          'line-opacity': 0.95,
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      },
      firstSymbolLayer
    );
    map.addLayer(
      {
        id: 'crosswalk-route',
        type: 'line',
        source: 'crosswalk-routes',
        filter: ['==', ['get', 'kind'], 'route'],
        paint: {
          'line-color': '#3B82F6',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            5,
            16,
            8,
            20,
            10,
          ],
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      },
      firstSymbolLayer
    );
    map.addLayer(
      {
        id: 'crosswalk-route-active',
        type: 'line',
        source: 'crosswalk-routes',
        filter: ['==', ['get', 'kind'], 'active'],
        paint: {
          'line-color': '#93C5FD',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            10,
            7,
            16,
            10,
            20,
            12,
          ],
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      },
      firstSymbolLayer
    );
  }

  if (!map.getSource('crosswalk-accuracy')) {
    map.addSource('crosswalk-accuracy', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addLayer(
      {
        id: 'crosswalk-accuracy-fill',
        type: 'fill',
        source: 'crosswalk-accuracy',
        paint: {
          'fill-color': '#F59E0B',
          'fill-opacity': 0.12,
        },
      },
      firstSymbolLayer
    );
    map.addLayer(
      {
        id: 'crosswalk-accuracy-outline',
        type: 'line',
        source: 'crosswalk-accuracy',
        paint: {
          'line-color': '#D97706',
          'line-width': 1,
          'line-opacity': 0.45,
        },
      },
      firstSymbolLayer
    );
  }

  const style = map.getStyle();
  const hasBuildingExtrusions = style.layers.some(
    (layer) => layer.type === 'fill-extrusion' && layer['source-layer'] === 'building'
  );
  const vectorSourceId = Object.entries(style.sources).find(
    ([, source]) => source.type === 'vector'
  )?.[0];
  if (!hasBuildingExtrusions && vectorSourceId) {
    map.addLayer(
      {
        id: 'crosswalk-3d-buildings',
        type: 'fill-extrusion',
        source: vectorSourceId,
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': '#CBD5E1',
          'fill-extrusion-height': [
            'coalesce',
            ['to-number', ['get', 'render_height']],
            ['to-number', ['get', 'height']],
            8,
          ],
          'fill-extrusion-base': [
            'coalesce',
            ['to-number', ['get', 'render_min_height']],
            ['to-number', ['get', 'min_height']],
            0,
          ],
          'fill-extrusion-opacity': 0.78,
        },
        layout: { visibility: 'none' },
      },
      map.getLayer('crosswalk-route-alternatives')
        ? 'crosswalk-route-alternatives'
        : firstSymbolLayer
    );
  }
}

function setBuildingLayerVisibility(map: MapLibreMap, visible: boolean): void {
  for (const layer of map.getStyle().layers) {
    if (layer.type === 'fill-extrusion' && layer['source-layer'] === 'building') {
      map.setLayoutProperty(
        layer.id,
        'visibility',
        visible ? 'visible' : 'none'
      );
    }
  }
}

function createAccuracyPolygon(
  location: LatLngPoint,
  radiusMeters: number
): string {
  const coordinates: [number, number][] = [];
  const earthRadiusMeters = 6_371_000;
  const latitudeRadians = (location.lat * Math.PI) / 180;
  const angularDistance = radiusMeters / earthRadiusMeters;
  for (let index = 0; index <= 64; index++) {
    const bearing = (index / 64) * 2 * Math.PI;
    const latitude = Math.asin(
      Math.sin(latitudeRadians) * Math.cos(angularDistance) +
        Math.cos(latitudeRadians) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const longitude =
      (location.lng * Math.PI) / 180 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitudeRadians),
        Math.cos(angularDistance) -
          Math.sin(latitudeRadians) * Math.sin(latitude)
      );
    coordinates.push([(longitude * 180) / Math.PI, (latitude * 180) / Math.PI]);
  }
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [coordinates] },
      },
    ],
  });
}

function addIconMarker(
  map: MapLibreMap,
  point: LatLngPoint,
  icon: MapMarkerIcon,
  title: string,
  onClick?: () => void
): MapLibreMarker {
  const element = document.createElement('div');
  element.setAttribute('aria-label', title);
  element.title = title;
  element.innerHTML = icon.html;
  const marker = new Marker({
    element,
    anchor: 'center',
    offset: [icon.width / 2 - icon.anchorX, icon.height / 2 - icon.anchorY],
  }).setLngLat([point.lng, point.lat]);
  if (onClick) {
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
  }
  return marker.addTo(map);
}

export function CartoNavigationMap({
  city,
  originPoint,
  destinationPoint,
  detourPoint,
  userLocation,
  isApproximateLocation,
  userHeading,
  gpsAccuracyMeters,
  isActiveWalk,
  isSimulating,
  isFollowingUser,
  fullPath,
  alternativePaths,
  steps,
  activeStepIndex,
  onSelectStep,
  onDropDestination,
  onUserPanMap,
  onRecenterUser,
  fitNonce,
  onFitRoute,
  onUseMyLocation,
  onOpenSettings,
  isLocating,
}: CartoNavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<MapLibreMarker[]>([]);
  const userMarkerRef = useRef<MapLibreMarker | null>(null);
  const styleLoadedRef = useRef(false);
  const activeStyleRef = useRef<CartoBasemapStyle>('osm');
  const lastFittedCityIdRef = useRef<string | null>(null);
  const lastFitNonceRef = useRef<number>(-1);
  const wasFollowingRef = useRef<boolean>(false);
  const onDropDestinationRef = useRef(onDropDestination);
  const onUserPanMapRef = useRef(onUserPanMap);
  const isFollowingUserRef = useRef(isFollowingUser);
  const [is3d, setIs3d] = useState(false);
  const [styleVersion, setStyleVersion] = useState(0);
  useEffect(() => {
    onDropDestinationRef.current = onDropDestination;
    onUserPanMapRef.current = onUserPanMap;
    isFollowingUserRef.current = isFollowingUser;
  }, [onDropDestination, onUserPanMap, isFollowingUser]);

  const [basemapStyle, setBasemapStyle] = useState<CartoBasemapStyle>('osm');

  // Initialize a MapLibre vector map with OpenFreeMap styles.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = new MapLibre({
      container: el,
      style: MAP_STYLES.osm,
      center: [city.center.lng, city.center.lat],
      zoom: city.defaultZoom,
      pitch: 0,
      attributionControl: { compact: true },
      maplibreLogo: false,
    });

    // Tap-to-drop red destination dot pin on map
    map.on('click', (e) => {
      onDropDestinationRef.current({
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
      });
    });

    map.on('zoom', () => {
      const scale = routeArrowScale(map.getZoom());
      el.querySelectorAll<HTMLElement>('[data-route-arrow="true"]').forEach(
        (arrow) => {
          arrow.style.transform = `scale(${scale})`;
        }
      );
    });

    // Pause follow-cam when the user drags the map manually
    map.on('dragstart', () => {
      if (isFollowingUserRef.current) {
        onUserPanMapRef.current();
      }
    });
    map.on('style.load', () => {
      styleLoadedRef.current = true;
      addMapDataLayers(map);
      setStyleVersion((version) => version + 1);
    });

    mapRef.current = map;
    lastFittedCityIdRef.current = city.id;

    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      styleLoadedRef.current = false;
      markersRef.current = [];
      userMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Swap OpenFreeMap vector styles without replacing map controls or overlays.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeStyleRef.current === basemapStyle) return;
    activeStyleRef.current = basemapStyle;
    styleLoadedRef.current = false;
    map.setStyle(MAP_STYLES[basemapStyle]);
  }, [basemapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    setBuildingLayerVisibility(map, is3d);
    map.easeTo({ pitch: is3d ? 55 : 0, duration: 650 });
  }, [is3d, styleVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lastFittedCityIdRef.current !== city.id && fullPath.length === 0) {
      lastFittedCityIdRef.current = city.id;
      map.flyTo({
        center: [city.center.lng, city.center.lat],
        zoom: city.defaultZoom,
        duration: 800,
      });
    }
  }, [city.id, city.center.lat, city.center.lng, city.defaultZoom, fullPath.length]);

  // Draw route polylines, inline directional chevrons, turn pins, landmarks, and destination pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;

    const routeSource = map.getSource('crosswalk-routes') as
      | GeoJSONSource
      | undefined;
    if (!routeSource) return;

    const routeFeatures: {
      type: 'Feature';
      properties: { kind: string };
      geometry: {
        type: 'LineString';
        coordinates: [number, number][];
      };
    }[] = [];

    for (const alt of alternativePaths) {
      if (alt.length < 2) continue;
      routeFeatures.push({
        type: 'Feature',
        properties: { kind: 'alternative' },
        geometry: {
          type: 'LineString',
          coordinates: alt.map((point) => [point.lng, point.lat]),
        },
      });
    }

    if (fullPath.length >= 2) {
      routeFeatures.push({
        type: 'Feature',
        properties: { kind: 'route' },
        geometry: {
          type: 'LineString',
          coordinates: fullPath.map((point) => [point.lng, point.lat]),
        },
      });
    }

    const activeStep = steps[activeStepIndex] ?? null;
    if (activeStep && activeStep.path.length >= 2) {
      routeFeatures.push({
        type: 'Feature',
        properties: { kind: 'active' },
        geometry: {
          type: 'LineString',
          coordinates: activeStep.path.map((point) => [
            point.lng,
            point.lat,
          ]),
        },
      });
    }
    routeSource.setData(
      JSON.stringify({
        type: 'FeatureCollection',
        features: routeFeatures,
      })
    );

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];

    const turnCoords = steps
      .map((s) => s.startLocation)
      .filter((p): p is LatLngPoint => p !== null);

    const pathArrows = samplePathArrows(fullPath, 60);
    for (const arrow of pathArrows) {
      const tooCloseToTurn = turnCoords.some(
        (tp) => haversineDistanceMeters(tp, arrow.location) < 20
      );
      if (tooCloseToTurn) continue;

      const isOnActiveStep =
        activeStep &&
        activeStep.path.some(
          (pt) => haversineDistanceMeters(pt, arrow.location) < 18
        );

      markersRef.current.push(
        addIconMarker(
          map,
          arrow.location,
          createInlineRouteChevronIcon(
            arrow.bearing,
            Boolean(isOnActiveStep),
            routeArrowScale(map.getZoom())
          ),
          'Route direction'
        )
      );
    }

    steps.forEach((step) => {
      const isFirst = step.index === 0;
      const isLast = step.index === steps.length - 1;
      if (isFirst || (isLast && destinationPoint)) return;
      const loc = step.startLocation;
      if (!loc) return;

      const isActive = step.index === activeStepIndex;
      markersRef.current.push(
        addIconMarker(
          map,
          loc,
          createTurnCornerIcon(step.headingDegrees ?? 0, isActive),
          `${step.index + 1}. ${step.actionTitle}`,
          () => onSelectStep(step.index)
        )
      );
    });

    if (activeStep) {
      activeStep.anchors.forEach((anchor) => {
        const marker = addIconMarker(
          map,
          anchor.location,
          createLandmarkIcon(anchor.kind),
          anchor.displayName
        );
        marker.setPopup(
          new Popup({ offset: 10 }).setDOMContent(
            buildAnchorPopupContent(anchor)
          )
        );
        markersRef.current.push(marker);
      });
    }

    if (originPoint) {
      markersRef.current.push(
        addIconMarker(map, originPoint, createOriginDotIcon(), 'Route start')
      );
    }

    if (detourPoint) {
      markersRef.current.push(
        addIconMarker(map, detourPoint, createDetourPinIcon(), 'Detour Stop')
      );
    }

    if (destinationPoint) {
      markersRef.current.push(
        addIconMarker(
          map,
          destinationPoint,
          createDestinationDotPinIcon(),
          'Destination'
        )
      );
    }
  }, [
    styleVersion,
    fullPath,
    alternativePaths,
    steps,
    activeStepIndex,
    originPoint,
    destinationPoint,
    detourPoint,
    onSelectStep,
  ]);

  // Update rotating blue user-location directional arrow smoothly without recreating DOM
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;

    const displayLoc = userLocation;
    if (!displayLoc) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      const accuracySource = map.getSource('crosswalk-accuracy') as
        | GeoJSONSource
        | undefined;
      accuracySource?.setData(
        JSON.stringify({ type: 'FeatureCollection', features: [] })
      );
      return;
    }

    const accuracySource = map.getSource('crosswalk-accuracy') as
      | GeoJSONSource
      | undefined;
    if (accuracySource) {
      const radius = Math.min(
        5000,
        Math.max(gpsAccuracyMeters ?? 0, isApproximateLocation ? 50 : 0)
      );
      if (!isSimulating && radius > 20) {
        accuracySource.setData(createAccuracyPolygon(userLocation, radius));
      } else {
        accuracySource.setData(
          JSON.stringify({ type: 'FeatureCollection', features: [] })
        );
      }
    }

    if (!userMarkerRef.current) {
      userMarkerRef.current = addIconMarker(
        map,
        displayLoc,
        createUserLocationArrowIcon(
          userHeading,
          isActiveWalk,
          isApproximateLocation
        ),
        'Your current location'
      );
    } else {
      userMarkerRef.current.setLngLat([displayLoc.lng, displayLoc.lat]);
      const el = userMarkerRef.current.getElement();
      const svg = el?.querySelector<SVGElement>('[data-user-arrow="true"]');
      const halo = el?.querySelector<HTMLElement>('[data-user-halo="true"]');
      if (svg) {
        svg.style.transform = `rotate(${Math.round(userHeading)}deg)`;
      } else {
        const nextIcon = createUserLocationArrowIcon(
          userHeading,
          isActiveWalk,
          isApproximateLocation
        );
        el.innerHTML = nextIcon.html;
      }
      if (halo) {
        halo.style.background = isActiveWalk
          ? isApproximateLocation
            ? 'rgba(245,158,11,0.22)'
            : 'rgba(37,99,235,0.24)'
          : isApproximateLocation
          ? 'rgba(245,158,11,0.22)'
          : 'rgba(59,130,246,0.18)';
        halo.style.borderColor = isActiveWalk
          ? isApproximateLocation
            ? 'rgba(217,119,6,0.65)'
            : 'rgba(37,99,235,0.5)'
          : isApproximateLocation
          ? 'rgba(217,119,6,0.65)'
          : 'rgba(59,130,246,0.34)';
      }
    }

    const shouldFollow = isFollowingUser;
    if (shouldFollow && userLocation) {
      if (!wasFollowingRef.current) {
        map.flyTo({
          center: [userLocation.lng, userLocation.lat],
          zoom: isApproximateLocation
            ? Math.min(map.getZoom(), 13)
            : Math.max(map.getZoom(), 17),
          duration: 800,
        });
      } else {
        const camera = {
          center: [userLocation.lng, userLocation.lat] as [number, number],
          duration: isSimulating ? 0 : 300,
        };
        if (isSimulating) map.jumpTo(camera);
        else map.easeTo(camera);
      }
    }
    wasFollowingRef.current = shouldFollow;
  }, [
    userLocation,
    isApproximateLocation,
    userHeading,
    gpsAccuracyMeters,
    isActiveWalk,
    isSimulating,
    isFollowingUser,
  ]);

  // Fit route with padding for floating top bar & bottom card (skip if actively following user)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current || fitNonce === lastFitNonceRef.current)
      return;
    lastFitNonceRef.current = fitNonce;

    const points: [number, number][] = fullPath.map((point) => [
      point.lng,
      point.lat,
    ]);
    if (originPoint) points.push([originPoint.lng, originPoint.lat]);
    if (detourPoint) points.push([detourPoint.lng, detourPoint.lat]);
    if (destinationPoint)
      points.push([destinationPoint.lng, destinationPoint.lat]);

    if (points.length >= 2) {
      const isDesktop = window.innerWidth >= 768;
      const west = Math.min(...points.map(([lng]) => lng));
      const east = Math.max(...points.map(([lng]) => lng));
      const south = Math.min(...points.map(([, lat]) => lat));
      const north = Math.max(...points.map(([, lat]) => lat));
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        {
          padding: isDesktop
            ? { top: 48, right: 48, bottom: 48, left: 460 }
            : { top: 130, right: 36, bottom: 220, left: 36 },
          maxZoom: 17,
          duration: 650,
        }
      );
    }
  }, [
    fitNonce,
    styleVersion,
    fullPath,
    originPoint,
    detourPoint,
    destinationPoint,
    isActiveWalk,
    isFollowingUser,
  ]);

  const stepsRef = useRef(steps);
  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);
  const prevStepIndexRef = useRef<number>(activeStepIndex);

  // Pan to selected turn corner ONLY when activeStepIndex changes manually
  useEffect(() => {
    const prevIdx = prevStepIndexRef.current;
    prevStepIndexRef.current = activeStepIndex;
    if (prevIdx === activeStepIndex) return;

    const map = mapRef.current;
    const curSteps = stepsRef.current;
    if (!map || curSteps.length === 0 || (isActiveWalk && isFollowingUser)) return;
    const step = curSteps[activeStepIndex];
    if (!step) return;
    const target = step.startLocation ?? step.endLocation;
    if (!target) return;

    map.easeTo({
      center: [target.lng, target.lat],
      zoom: Math.max(map.getZoom(), 16),
      duration: 600,
    });
  }, [activeStepIndex, isActiveWalk, isFollowingUser]);

  return (
    <div className="relative h-full w-full bg-slate-100">
      <div
        ref={containerRef}
        className="h-full w-full cursor-crosshair"
        aria-label={`Interactive OpenFreeMap of ${city.name}. Tap anywhere on the map to drop a red destination pin.`}
      />

      {/* Right-Edge Floating Map Controls (above bottom sheet & below search on mobile) */}
      <div className="pointer-events-none absolute right-3 top-[116px] sm:top-10 sm:right-4 z-[400] flex flex-col items-end gap-2">
        <div
          role="group"
          aria-label="Map style and view"
          className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-200/80 bg-white/95 p-1 shadow-md backdrop-blur-md"
        >
          {TILE_STYLES.map((style) => {
            const active = basemapStyle === style.id;
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => setBasemapStyle(style.id)}
                className={`min-h-[32px] rounded-full px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {style.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setIs3d((current) => !current)}
            aria-pressed={is3d}
            className={`min-h-[32px] rounded-full px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              is3d
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            3D
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/80 bg-white/95 text-slate-800 shadow-md backdrop-blur-md hover:bg-white"
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </button>

          {isActiveWalk && !isFollowingUser && (
            <button
              type="button"
              onClick={onRecenterUser}
              aria-label="Re-center on your walking position"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-blue-700 bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md hover:bg-blue-700 whitespace-nowrap"
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Re-center</span>
            </button>
          )}

          {fullPath.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (isFollowingUser) onUserPanMap();
                onFitRoute();
              }}
              aria-label="Fit entire walking route"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-md backdrop-blur-md hover:bg-white whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fit Route</span>
            </button>
          )}

          <button
            type="button"
            onClick={onUseMyLocation}
            aria-label="Center on my current location"
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full border shadow-md backdrop-blur-md ${
              isFollowingUser
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200/80 bg-white/95 text-slate-800 hover:bg-white'
            }`}
          >
            <LocateFixed
              className={`h-4 w-4 ${isLocating ? 'animate-pulse text-blue-600' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </div>
  );
}
