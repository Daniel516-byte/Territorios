import { useState, useCallback } from 'react';
import type { KmlFeature, S13Record, S13SheetRow, MapStyleId, LayerMode, DirectionsState } from '../types';
import { createEmptyS13SheetRows } from '../utils/s13Sheet';
import type { CustomPin } from '../services/s13Service';
import type { StudentPin } from '../services/studentService';

export interface AppState {
  isDark: boolean;
  menuOpen: boolean;
  styleMenuOpen: boolean;
  kmlFeatures: KmlFeature[];
  roadsVisible: boolean;
  subVisible: boolean;
  layerMode: LayerMode;
  totalAreaKm2: number;
  subCount: number;
  isS13EditMode: boolean;
  isEstudiantesMode: boolean;
  s13CompletedSubIds: Set<number>;
  customPins: CustomPin[];
  studentPins: StudentPin[];
  s13Records: Record<string, S13Record>;
  activeMapStyle: MapStyleId;
  activeStyleLabel: string;
  isRealtimeLocationActive: boolean;
  directions: DirectionsState;
  pickingOrigin: boolean;
  pickingDest: boolean;
  s13PanelOpen: boolean;
  s13DetailsOpen: boolean;
  s13SheetYear: string;
  s13SheetRows: S13SheetRow[];
  selectedTerritory: { name: string; areaKm: string; areaHa: string; lat: number; lng: number; color: string; kmlIndex?: number } | null;
  subActionPrompt: { subId: number; terrId: number; featId: number; name: string; lngLat: [number, number] } | null;
  studentActionPrompt: { lngLat: [number, number]; existingPinId?: string } | null;
}

export function useAppState() {
  const [state, setState] = useState<AppState>({
    isDark: true,
    menuOpen: false,
    styleMenuOpen: false,
    kmlFeatures: [],
    roadsVisible: true,
    subVisible: true,
    layerMode: 'subterritorios',
    totalAreaKm2: 0,
    subCount: 0,
    isS13EditMode: false,
    isEstudiantesMode: false,
    s13CompletedSubIds: new Set(),
    customPins: [],
    studentPins: [],
    s13Records: {},
    activeMapStyle: 'satellite_google',
    activeStyleLabel: 'G-Sat',
    isRealtimeLocationActive: false,
    selectedTerritory: null,
    directions: {
      isOpen: false,
      mode: 'car',
      originText: '',
      originCoords: null,
      destText: '',
      destCoords: null,
      routes: [],
      selectedRouteIdx: 0,
      isLoading: false,
      isNavigating: false,
      isMinimized: false,
      currentStepIdx: 0,
    },
    pickingOrigin: false,
    pickingDest: false,
    subActionPrompt: null,
    studentActionPrompt: null,
    s13PanelOpen: false,
    s13DetailsOpen: false,
    s13SheetYear: '',
    s13SheetRows: createEmptyS13SheetRows(),
  });

  const update = useCallback((patch: Partial<AppState>) => {
    setState(prev => ({ ...prev, ...patch }));
  }, []);

  const updateDirections = useCallback((patch: Partial<DirectionsState>) => {
    setState(prev => ({
      ...prev,
      directions: { ...prev.directions, ...patch },
    }));
  }, []);

  return { state, update, updateDirections };
}
