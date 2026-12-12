import type {
  CornerAnchor,
  LatLngPoint,
  TravelModeOption,
} from '../types/navigation';

export function formatDistanceImperial(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 ft';
  const feet = meters * 3.28084;
  if (feet < 950) {
    const rounded = Math.max(10, Math.round(feet / 10) * 10);
    return `${rounded} ft`;
  }
  const miles = meters / 1609.344;
  return `${miles.toFixed(miles >= 10 ? 1 : 2)} mi`;
}

export function formatDurationMinutes(
  millis: number | null | undefined
): string {
  if (!millis || !Number.isFinite(millis) || millis <= 0) return '< 1 min';
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours} hr` : `${hours} hr ${mins} min`;
}

export function haversineDistanceMeters(
  a: LatLngPoint,
  b: LatLngPoint
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeBearingDegrees(
  from: LatLngPoint,
  to: LatLngPoint
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function computePathCumulativeMeters(points: LatLngPoint[]): number[] {
  if (points.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const seg = haversineDistanceMeters(points[i - 1], points[i]);
    cum.push(cum[i - 1] + seg);
  }
  return cum;
}

export function samplePointAlongPath(
  points: LatLngPoint[],
  cumulativeMeters: number[],
  targetMeters: number
): { position: LatLngPoint; heading: number } {
  if (points.length === 0) {
    return { position: { lat: 40.7501, lng: -73.9879 }, heading: 0 };
  }
  if (points.length === 1 || cumulativeMeters.length !== points.length) {
    return { position: points[0], heading: 0 };
  }

  const total = cumulativeMeters[cumulativeMeters.length - 1];
  const clamped = Math.max(0, Math.min(total, targetMeters));

  let idx = 0;
  while (idx < cumulativeMeters.length - 2 && cumulativeMeters[idx + 1] < clamped) {
    idx++;
  }

  const start = points[idx];
  const end = points[idx + 1];
  const segStart = cumulativeMeters[idx];
  const segEnd = cumulativeMeters[idx + 1];
  const segLen = Math.max(0.001, segEnd - segStart);
  const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));

  return {
    position: {
      lat: start.lat + (end.lat - start.lat) * t,
      lng: start.lng + (end.lng - start.lng) * t,
    },
    heading: computeBearingDegrees(start, end),
  };
}

export interface RouteProjectionResult {
  distanceFromRouteMeters: number;
  coveredMeters: number;
  totalPathMeters: number;
  snappedPoint: LatLngPoint;
  segmentBearing: number;
}

export function projectPointOntoPath(
  point: LatLngPoint,
  points: LatLngPoint[]
): RouteProjectionResult | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    return {
      distanceFromRouteMeters: haversineDistanceMeters(point, points[0]),
      coveredMeters: 0,
      totalPathMeters: 0,
      snappedPoint: points[0],
      segmentBearing: 0,
    };
  }

  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  const metersPerLat = 111320;
  const metersPerLng = 111320 * Math.max(0.1, cosLat);

  let runningMeters = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestCovered = 0;
  let bestPoint = points[0];
  let bestBearing = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = haversineDistanceMeters(a, b);
    const bx = (b.lng - a.lng) * metersPerLng;
    const by = (b.lat - a.lat) * metersPerLat;
    const px = (point.lng - a.lng) * metersPerLng;
    const py = (point.lat - a.lat) * metersPerLat;
    const lenSq = bx * bx + by * by;
    const t =
      lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;

    const projX = bx * t;
    const projY = by * t;
    const dist = Math.hypot(px - projX, py - projY);

    if (dist < bestDist) {
      bestDist = dist;
      bestCovered = runningMeters + segLen * t;
      bestPoint = {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      };
      bestBearing = segLen > 0.2 ? computeBearingDegrees(a, b) : bestBearing;
    }

    runningMeters += segLen;
  }

  return {
    distanceFromRouteMeters: bestDist,
    coveredMeters: bestCovered,
    totalPathMeters: runningMeters,
    snappedPoint: bestPoint,
    segmentBearing: bestBearing,
  };
}

export function mapOsrmManeuverToCode(
  type: string | undefined,
  modifier: string | undefined
): string {
  const t = (type ?? '').toLowerCase();
  const m = (modifier ?? '').toLowerCase();

  if (t === 'arrive') return 'DESTINATION';
  if (t === 'depart') return 'DEPART';

  if (m === 'uturn') return 'UTURN_LEFT';
  if (m === 'sharp left') return 'TURN_SHARP_LEFT';
  if (m === 'left') return 'TURN_LEFT';
  if (m === 'slight left') return 'TURN_SLIGHT_LEFT';
  if (m === 'sharp right') return 'TURN_SHARP_RIGHT';
  if (m === 'right') return 'TURN_RIGHT';
  if (m === 'slight right') return 'TURN_SLIGHT_RIGHT';
  if (t === 'fork') {
    return m.includes('left') ? 'FORK_LEFT' : 'FORK_RIGHT';
  }
  if (t === 'roundabout' || t === 'rotary') {
    return 'ROUNDABOUT_RIGHT';
  }
  return 'STRAIGHT';
}

export function translateManeuverTitle(
  maneuver: string,
  travelMode: TravelModeOption,
  isLastStep: boolean
): string {
  switch (maneuver) {
    case 'TURN_LEFT':
      return 'Turn left';
    case 'TURN_SLIGHT_LEFT':
      return 'Bear left';
    case 'TURN_SHARP_LEFT':
      return 'Sharp left';
    case 'TURN_RIGHT':
      return 'Turn right';
    case 'TURN_SLIGHT_RIGHT':
      return 'Bear right';
    case 'TURN_SHARP_RIGHT':
      return 'Sharp right';
    case 'UTURN_LEFT':
    case 'UTURN_RIGHT':
      return 'Turn around';
    case 'RAMP_LEFT':
    case 'FORK_LEFT':
      return 'Keep left';
    case 'RAMP_RIGHT':
    case 'FORK_RIGHT':
      return 'Keep right';
    case 'ROUNDABOUT_LEFT':
    case 'ROUNDABOUT_RIGHT':
      return 'Cross plaza';
    case 'DEPART':
      return travelMode === 'WALKING' ? 'Head out' : 'Depart';
    case 'DESTINATION':
      return 'Arrive at destination';
    case 'STRAIGHT':
      return isLastStep ? 'Walk to destination' : 'Continue straight';
    default:
      return isLastStep ? 'Arrive ahead' : 'Continue straight';
  }
}

export function buildOsrmStreetPrompt(
  maneuver: string,
  streetName: string,
  travelMode: TravelModeOption,
  isLastStep: boolean
): string {
  const cleanStreet = streetName.trim();
  const verb = travelMode === 'WALKING' ? 'Walk' : 'Continue';

  if (maneuver === 'DESTINATION' || isLastStep) {
    return cleanStreet
      ? `Destination ahead on ${cleanStreet}`
      : 'You have reached your destination';
  }
  if (maneuver === 'DEPART') {
    return cleanStreet
      ? `Walk along ${cleanStreet}`
      : `${verb} toward the next corner`;
  }
  if (maneuver === 'TURN_LEFT') {
    return cleanStreet ? `Turn left onto ${cleanStreet}` : 'Turn left at corner';
  }
  if (maneuver === 'TURN_SLIGHT_LEFT' || maneuver === 'FORK_LEFT') {
    return cleanStreet ? `Bear left onto ${cleanStreet}` : 'Bear left ahead';
  }
  if (maneuver === 'TURN_SHARP_LEFT') {
    return cleanStreet
      ? `Make a sharp left onto ${cleanStreet}`
      : 'Make a sharp left';
  }
  if (maneuver === 'TURN_RIGHT') {
    return cleanStreet
      ? `Turn right onto ${cleanStreet}`
      : 'Turn right at corner';
  }
  if (maneuver === 'TURN_SLIGHT_RIGHT' || maneuver === 'FORK_RIGHT') {
    return cleanStreet ? `Bear right onto ${cleanStreet}` : 'Bear right ahead';
  }
  if (maneuver === 'TURN_SHARP_RIGHT') {
    return cleanStreet
      ? `Make a sharp right onto ${cleanStreet}`
      : 'Make a sharp right';
  }
  if (maneuver === 'UTURN_LEFT' || maneuver === 'UTURN_RIGHT') {
    return cleanStreet ? `Turn around onto ${cleanStreet}` : 'Turn around';
  }
  return cleanStreet
    ? `Continue straight on ${cleanStreet}`
    : `${verb} straight ahead`;
}

export function buildLandmarkDecisionPrompt(
  maneuver: string,
  anchors: CornerAnchor[],
  isFirstStep: boolean,
  isLastStep: boolean
): string | null {
  if (anchors.length === 0) return null;

  const primary = anchors[0];
  const secondary = anchors[1];

  if (isLastStep || maneuver === 'DESTINATION') {
    return secondary
      ? `Near ${primary.displayName} & ${secondary.displayName}`
      : `Near ${primary.displayName}`;
  }

  if (isFirstStep || maneuver === 'DEPART') {
    return `Passing ${primary.displayName}`;
  }

  if (maneuver.includes('LEFT') || maneuver.includes('RIGHT')) {
    return `Turn at ${primary.displayName}`;
  }

  return `Pass ${primary.displayName}`;
}

export function classifyAnchorKind(
  osmKey: string | undefined,
  osmValue: string | undefined
): CornerAnchor['kind'] {
  const k = (osmKey ?? '').toLowerCase();
  const v = (osmValue ?? '').toLowerCase();
  if (
    k === 'railway' ||
    v.includes('station') ||
    v.includes('subway') ||
    v.includes('bus_stop')
  ) {
    return 'transit';
  }
  if (
    k === 'tourism' ||
    k === 'leisure' ||
    k === 'historic' ||
    v.includes('park') ||
    v.includes('museum') ||
    v.includes('theatre') ||
    v.includes('library') ||
    v.includes('stadium')
  ) {
    return 'landmark';
  }
  return 'storefront';
}

export function formatOsmCategory(
  osmKey: string | undefined,
  osmValue: string | undefined
): string {
  const raw = osmValue || osmKey || 'Landmark';
  return raw
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function reverseGeocodeLabel(
  point: LatLngPoint,
  signal?: AbortSignal
): Promise<string> {
  try {
    const params = new URLSearchParams({
      lat: String(point.lat),
      lon: String(point.lng),
      mode: 'place',
    });
    const res = await fetch(`/api/reverse?${params.toString()}`, { signal });
    if (!res.ok) {
      return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
    }
    const data = (await res.json()) as {
      features?: Array<{
        properties?: {
          name?: string;
          street?: string;
          housenumber?: string;
          locality?: string;
        };
      }>;
    };
    const p = data.features?.[0]?.properties;
    if (!p) {
      return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
    }
    const streetAddr = [p.housenumber, p.street].filter(Boolean).join(' ');
    return (
      p.name ||
      streetAddr ||
      p.locality ||
      `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`
    );
  } catch {
    return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
  }
}
