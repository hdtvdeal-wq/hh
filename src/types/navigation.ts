export type TravelModeOption = 'WALKING' | 'CYCLING' | 'DRIVING';

export type CartoBasemapStyle = 'osm' | 'voyager' | 'light_all' | 'dark_all';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface CityPreset {
  id: string;
  name: string;
  shortName: string;
  countryCode: string;
  center: LatLngPoint;
  defaultZoom: number;
  corridors: CorridorPreset[];
}

export interface CorridorPreset {
  id: string;
  label: string;
  neighborhood: string;
  originLabel: string;
  originQuery: string;
  originLocation?: LatLngPoint;
  destinationLabel: string;
  destinationQuery: string;
  destinationLocation?: LatLngPoint;
  recommendedMode: TravelModeOption;
}

export interface RouteEndpoint {
  label: string;
  query: string;
  location?: LatLngPoint;
  osmId?: string;
}

export interface CornerAnchor {
  id: string;
  displayName: string;
  category: string;
  address: string;
  location: LatLngPoint;
  osmUrl?: string;
  distanceMeters: number;
  kind: 'landmark' | 'storefront' | 'transit';
}

export interface DecisionStep {
  index: number;
  maneuver: string;
  actionTitle: string;
  streetPrompt: string;
  landmarkPrompt: string | null;
  anchors: CornerAnchor[];
  distanceText: string;
  durationText: string;
  distanceMeters: number;
  cumulativeStartMeters: number;
  cumulativeEndMeters: number;
  travelMode: TravelModeOption;
  startLocation: LatLngPoint | null;
  endLocation: LatLngPoint | null;
  path: LatLngPoint[];
  headingDegrees: number | null;
}

export interface RouteAlternativeSummary {
  index: number;
  durationText: string;
  distanceText: string;
  durationMillis: number;
  distanceMeters: number;
  isFastest: boolean;
}

export interface RouteSummaryInfo {
  distanceText: string;
  durationText: string;
  distanceMeters: number;
  durationMillis: number;
  fullPath: LatLngPoint[];
}
