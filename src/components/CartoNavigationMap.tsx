import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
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

const TILE_URLS: Record<CartoBasemapStyle, string> = {
  osm: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  voyager:
    'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
  light_all: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
  dark_all: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
};

const TILE_SUBDOMAINS: Record<CartoBasemapStyle, string> = {
  osm: 'abc',
  voyager: 'abcd',
  light_all: 'abcd',
  dark_all: 'abcd',
};

const TILE_STYLES: { id: CartoBasemapStyle; label: string }[] = [
  { id: 'osm', label: 'OSM' },
  { id: 'voyager', label: 'Voyager' },
  { id: 'light_all', label: 'Light' },
  { id: 'dark_all', label: 'Dark' },
];

function createUserLocationArrowIcon(
  headingDeg: number,
  isActiveWalk: boolean,
  isApproximateLocation: boolean
): L.DivIcon {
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
  return L.divIcon({
    className: '',
    iconSize: [54, 54],
    iconAnchor: [27, 27],
    html: `<div data-user-halo="true" style="width:54px;height:54px;border-radius:9999px;background:${haloBg};border:1.5px solid ${haloBorder};display:flex;align-items:center;justify-content:center;"><div style="width:34px;height:34px;border-radius:9999px;background:#ffffff;box-shadow:0 3px 12px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;"><svg data-user-arrow="true" width="19" height="19" viewBox="0 0 24 24" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;will-change:transform;" aria-hidden="true"><path d="M12 2L20.5 20L12 16L3.5 20Z" fill="#2563EB"/></svg></div></div>`,
  });
}

function createOriginDotIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    html: `<div style="width:14px;height:14px;border-radius:9999px;background:#1E40AF;border:2.5px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
  });
}

function createDestinationDotPinIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [38, 44],
    iconAnchor: [19, 34],
    html: `<div style="position:relative;width:38px;height:44px;display:flex;align-items:flex-end;justify-content:center;"><div style="position:absolute;bottom:0;width:30px;height:30px;border-radius:9999px;background:rgba(239,68,68,0.24);"></div><div style="position:absolute;bottom:8px;width:14px;height:14px;border-radius:9999px;background:#EF4444;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.32);"></div><div style="position:absolute;top:2px;width:13px;height:13px;border-radius:9999px;background:#EF4444;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.28);"></div><div style="position:absolute;top:14px;width:2.5px;height:14px;background:#B91C1C;border-radius:2px;"></div></div>`,
  });
}

function createDetourPinIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:#0D9488;color:#ffffff;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.3);display:flex;align-items:center;justify-content:center;font-family:'Plus Jakarta Sans',sans-serif;font-size:14px;font-weight:800;">+</div>`,
  });
}

function createInlineRouteChevronIcon(
  headingDeg: number,
  isHighlighted: boolean
): L.DivIcon {
  const stroke = isHighlighted ? '#FDE047' : '#FFFFFF';
  return L.divIcon({
    className: '',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    html: `<div style="width:16px;height:16px;display:flex;align-items:center;justify-content:center;pointer-events:none;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;filter:drop-shadow(0 1px 1px rgba(15,23,42,0.35));" aria-hidden="true"><path d="M6 15L12 8.5L18 15" stroke="${stroke}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`,
  });
}

function createTurnCornerIcon(
  headingDeg: number,
  isActive: boolean
): L.DivIcon {
  const size = isActive ? 30 : 20;
  const bg = isActive ? '#0D9488' : '#FFFFFF';
  const border = isActive ? '#FFFFFF' : '#1D4ED8';
  const arrowFill = isActive ? '#FFFFFF' : '#1D4ED8';
  const svgSize = isActive ? 15 : 10;
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid ${border};box-shadow:0 2px 6px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;cursor:pointer;"><svg width="${svgSize}" height="${svgSize}" viewBox="0 0 24 24" style="transform:rotate(${Math.round(
      headingDeg
    )}deg);display:block;" aria-hidden="true"><path d="M12 2.5L19.5 19.5L12 15.5L4.5 19.5Z" fill="${arrowFill}"/></svg></div>`,
  });
}

function createLandmarkIcon(kind: CornerAnchor['kind']): L.DivIcon {
  const color =
    kind === 'transit' ? '#1D4ED8' : kind === 'landmark' ? '#0D9488' : '#0F172A';
  return L.divIcon({
    className: '',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    html: `<div style="width:14px;height:14px;border-radius:9999px;background:${color};border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
  });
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
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const lastFittedCityIdRef = useRef<string | null>(null);
  const lastFitNonceRef = useRef<number>(-1);
  const wasFollowingRef = useRef<boolean>(false);
  const onDropDestinationRef = useRef(onDropDestination);
  const onUserPanMapRef = useRef(onUserPanMap);
  const isFollowingUserRef = useRef(isFollowingUser);
  useEffect(() => {
    onDropDestinationRef.current = onDropDestination;
    onUserPanMapRef.current = onUserPanMap;
    isFollowingUserRef.current = isFollowingUser;
  }, [onDropDestination, onUserPanMap, isFollowingUser]);

  const [basemapStyle, setBasemapStyle] = useState<CartoBasemapStyle>('osm');

  // Initialize Leaflet map centered on New York City
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      center: [city.center.lat, city.center.lng],
      zoom: city.defaultZoom,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.attribution({ position: 'topright', prefix: false }).addTo(map);

    const tileLayer = L.tileLayer(TILE_URLS.osm, {
      subdomains: TILE_SUBDOMAINS.osm,
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    const routeLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    // Tap-to-drop red destination dot pin on map
    map.on('click', (e: L.LeafletMouseEvent) => {
      onDropDestinationRef.current({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
      });
    });

    // Pause follow-cam when the user drags the map manually
    map.on('dragstart', () => {
      if (isFollowingUserRef.current) {
        onUserPanMapRef.current();
      }
    });

    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    routeLayerRef.current = routeLayer;
    markersLayerRef.current = markersLayer;
    lastFittedCityIdRef.current = city.id;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      routeLayerRef.current = null;
      markersLayerRef.current = null;
      userMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, []);

  // Switch tile layer URL when basemapStyle changes
  useEffect(() => {
    const map = mapRef.current;
    const oldLayer = tileLayerRef.current;
    if (!map || !oldLayer) return;

    map.removeLayer(oldLayer);
    const nextLayer = L.tileLayer(TILE_URLS[basemapStyle], {
      subdomains: TILE_SUBDOMAINS[basemapStyle],
      maxZoom: basemapStyle === 'osm' ? 19 : 20,
      attribution:
        basemapStyle === 'osm'
          ? '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
          : '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OSM</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>',
    }).addTo(map);
    nextLayer.bringToBack();
    tileLayerRef.current = nextLayer;
  }, [basemapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lastFittedCityIdRef.current !== city.id && fullPath.length === 0) {
      lastFittedCityIdRef.current = city.id;
      map.setView([city.center.lat, city.center.lng], city.defaultZoom, {
        animate: true,
      });
    }
  }, [city.id, city.center.lat, city.center.lng, city.defaultZoom, fullPath.length]);

  // Draw route polylines, inline directional chevrons, turn pins, landmarks, and destination pin
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !routeLayer || !markersLayer) return;

    routeLayer.clearLayers();
    markersLayer.clearLayers();

    for (const alt of alternativePaths) {
      if (alt.length < 2) continue;
      L.polyline(
        alt.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#94A3B8',
          weight: 5,
          opacity: 0.55,
          dashArray: '6 8',
        }
      ).addTo(routeLayer);
    }

    if (fullPath.length >= 2) {
      const latLngs = fullPath.map((p) => [p.lat, p.lng] as [number, number]);
      L.polyline(latLngs, {
        color: '#1E40AF',
        weight: 10,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(routeLayer);

      L.polyline(latLngs, {
        color: '#2563EB',
        weight: 7,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(routeLayer);
    }

    const activeStep = steps[activeStepIndex] ?? null;

    if (activeStep && activeStep.path.length >= 2) {
      L.polyline(
        activeStep.path.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#0D9488',
          weight: 7,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }
      ).addTo(routeLayer);
    }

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

      L.marker([arrow.location.lat, arrow.location.lng], {
        icon: createInlineRouteChevronIcon(
          arrow.bearing,
          Boolean(isOnActiveStep)
        ),
        interactive: false,
        keyboard: false,
        zIndexOffset: isOnActiveStep ? 350 : 200,
      }).addTo(markersLayer);
    }

    steps.forEach((step) => {
      const isFirst = step.index === 0;
      const isLast = step.index === steps.length - 1;
      if (isFirst || (isLast && destinationPoint)) return;
      const loc = step.startLocation;
      if (!loc) return;

      const isActive = step.index === activeStepIndex;
      const marker = L.marker([loc.lat, loc.lng], {
        icon: createTurnCornerIcon(step.headingDegrees ?? 0, isActive),
        zIndexOffset: isActive ? 700 : 400,
        title: `${step.index + 1}. ${step.actionTitle}`,
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectStep(step.index);
      });
      marker.addTo(markersLayer);
    });

    if (activeStep) {
      activeStep.anchors.forEach((anchor) => {
        const marker = L.marker([anchor.location.lat, anchor.location.lng], {
          icon: createLandmarkIcon(anchor.kind),
          zIndexOffset: 550,
          title: anchor.displayName,
        });
        marker.bindPopup(buildAnchorPopupContent(anchor));
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
        });
        marker.addTo(markersLayer);
      });
    }

    if (originPoint) {
      L.marker([originPoint.lat, originPoint.lng], {
        icon: createOriginDotIcon(),
        zIndexOffset: 650,
        title: 'Route start',
      }).addTo(markersLayer);
    }

    if (detourPoint) {
      L.marker([detourPoint.lat, detourPoint.lng], {
        icon: createDetourPinIcon(),
        zIndexOffset: 820,
        title: 'Detour Stop',
      }).addTo(markersLayer);
    }

    if (destinationPoint) {
      L.marker([destinationPoint.lat, destinationPoint.lng], {
        icon: createDestinationDotPinIcon(),
        zIndexOffset: 850,
        title: 'Destination',
      }).addTo(markersLayer);
    }
  }, [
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
    if (!map) return;

    const displayLoc = userLocation;
    if (!displayLoc) {
      if (userMarkerRef.current) {
        map.removeLayer(userMarkerRef.current);
        userMarkerRef.current = null;
      }
      if (accuracyCircleRef.current) {
        map.removeLayer(accuracyCircleRef.current);
        accuracyCircleRef.current = null;
      }
      return;
    }

    if (
      userLocation &&
      gpsAccuracyMeters &&
      (gpsAccuracyMeters > 20 || isApproximateLocation) &&
      !isSimulating
    ) {
      const clampedRadius = Math.min(
        5000,
        Math.max(gpsAccuracyMeters, isApproximateLocation ? 50 : 0)
      );
      const isCoarse = isApproximateLocation || gpsAccuracyMeters > 70;
      if (!accuracyCircleRef.current) {
        accuracyCircleRef.current = L.circle(
          [userLocation.lat, userLocation.lng],
          {
            radius: clampedRadius,
            color: isCoarse ? '#D97706' : '#2563EB',
            weight: 1,
            opacity: 0.45,
            fillColor: isCoarse ? '#F59E0B' : '#3B82F6',
            fillOpacity: 0.12,
            interactive: false,
          }
        ).addTo(map);
      } else {
        accuracyCircleRef.current.setLatLng([
          userLocation.lat,
          userLocation.lng,
        ]);
        accuracyCircleRef.current.setRadius(clampedRadius);
        accuracyCircleRef.current.setStyle({
          color: isCoarse ? '#D97706' : '#2563EB',
          fillColor: isCoarse ? '#F59E0B' : '#3B82F6',
        });
      }
    } else if (accuracyCircleRef.current) {
      map.removeLayer(accuracyCircleRef.current);
      accuracyCircleRef.current = null;
    }

    if (!userMarkerRef.current) {
      userMarkerRef.current = L.marker([displayLoc.lat, displayLoc.lng], {
        icon: createUserLocationArrowIcon(
          userHeading,
          isActiveWalk,
          isApproximateLocation
        ),
        zIndexOffset: 950,
        interactive: false,
        keyboard: false,
      }).addTo(map);
    } else {
      userMarkerRef.current.setLatLng([displayLoc.lat, displayLoc.lng]);
      const el = userMarkerRef.current.getElement();
      const svg = el?.querySelector<SVGElement>('[data-user-arrow="true"]');
      const halo = el?.querySelector<HTMLElement>('[data-user-halo="true"]');
      if (svg) {
        svg.style.transform = `rotate(${Math.round(userHeading)}deg)`;
      } else {
        userMarkerRef.current.setIcon(
          createUserLocationArrowIcon(
            userHeading,
            isActiveWalk,
            isApproximateLocation
          )
        );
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
        map.setView(
          [userLocation.lat, userLocation.lng],
          isApproximateLocation
            ? Math.min(map.getZoom(), 13)
            : Math.max(map.getZoom(), 17),
          { animate: true }
        );
      } else {
        map.panTo([userLocation.lat, userLocation.lng], {
          animate: !isSimulating,
        });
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
    if (!map || fitNonce === lastFitNonceRef.current) return;
    lastFitNonceRef.current = fitNonce;

    const points: [number, number][] = [];
    fullPath.forEach((p) => points.push([p.lat, p.lng]));
    if (originPoint) points.push([originPoint.lat, originPoint.lng]);
    if (detourPoint) points.push([detourPoint.lat, detourPoint.lng]);
    if (destinationPoint) points.push([destinationPoint.lat, destinationPoint.lng]);

    if (points.length >= 2) {
      const isDesktop = window.innerWidth >= 768;
      map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: isDesktop ? [460, 48] : [36, 130],
        paddingBottomRight: isDesktop ? [48, 48] : [36, 220],
        maxZoom: 17,
      });
    }
  }, [
    fitNonce,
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

    const currentZoom = map.getZoom();
    map.setView([target.lat, target.lng], Math.max(currentZoom, 16), {
      animate: true,
    });
  }, [activeStepIndex, isActiveWalk, isFollowingUser]);

  return (
    <div className="relative h-full w-full bg-slate-100">
      <div
        ref={containerRef}
        className="h-full w-full cursor-crosshair"
        aria-label={`Interactive OpenStreetMap of ${city.name}. Tap anywhere on the map to drop a red destination pin.`}
      />

      {/* Right-Edge Floating Map Controls (above bottom sheet & below search on mobile) */}
      <div className="pointer-events-none absolute right-3 top-[116px] sm:top-10 sm:right-4 z-[400] flex flex-col items-end gap-2">
        <div
          role="group"
          aria-label="Map tile style"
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
