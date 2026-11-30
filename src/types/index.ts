export interface KmlFeature {
  type: 'Feature';
  geometry: GeoJSON.Geometry;
  properties: {
    name?: string;
    Name?: string;
    _idx: number;
    _terr: number;
    color: string;
    color_outline: string;
    [key: string]: unknown;
  };
  _area?: number;
}

export interface SubFeature {
  type: 'Feature';
  id: number;
  geometry: GeoJSON.Geometry;
  properties: {
    _subId: number;
    sector_id: number;
    territorio_id: number;
    territorio_nombre: string;
    color: string;
    color_outline: string;
    area_m2?: number;
    [key: string]: unknown;
  };
}

export interface S13Record {
  assignedTo?: string;
  startDate?: string;
  endDate?: string;
  lastCompletedDate?: string;
  sectorId?: number;
  sectorName?: string;
  totalSubterritories?: number;
  completedSubterritories?: number;
  firstCompletedAt?: string;
  lastCompletedAt?: string;
}

export interface S13SheetRow {
  lastCompleted: string;
  assignedTo1: string;
  assignedDate1: string;
  completedDate1: string;
  assignedTo2: string;
  assignedDate2: string;
  completedDate2: string;
  assignedTo3: string;
  assignedDate3: string;
  completedDate3: string;
  assignedTo4: string;
  assignedDate4: string;
  completedDate4: string;
}

export interface TerritoryPalette {
  nombre: string;
  color_base: string;
  outline: string;
  paleta: string[];
}

export type MapStyleId = 'satellite_google' | 'satellite_google_hybrid' | 'google_roadmap' | 'carto';

export type LayerMode = 'sectores' | 'subterritorios';

export type TravelMode = 'car' | 'foot' | 'bike';

export interface RouteManeuver {
  type: string;
  modifier?: string;
  location: [number, number];
  instruction?: string;
}

export interface RouteStep {
  distance: number;
  duration: number;
  name: string;
  maneuver: RouteManeuver;
  geometry: GeoJSON.LineString;
}

export interface RouteOption {
  distance: number;
  duration: number;
  geometry: GeoJSON.LineString;
  steps: RouteStep[];
  summary: string;
}

export interface DirectionsState {
  isOpen: boolean;
  mode: TravelMode;
  originText: string;
  originCoords: [number, number] | null;
  destText: string;
  destCoords: [number, number] | null;
  routes: RouteOption[];
  selectedRouteIdx: number;
  isLoading: boolean;
  isNavigating: boolean;
  isMinimized: boolean;
  currentStepIdx: number;
}
