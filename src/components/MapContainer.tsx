import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import * as toGeoJSON from '@tmcw/togeojson';
import * as turf from '@turf/turf';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getMapStyle, T_PALETTES, KML_TO_TERRITORY, ROAD_LAYERS } from '../utils/mapConstants';
import { subscribeS13Data, saveS13Data, loadLocalS13, saveLocalS13, type CustomPin } from '../services/s13Service';
import { loadLocalStudents, saveLocalStudents, type StudentPin } from '../services/studentService';
import { reverseGeocode, searchPlaces } from '../services/locationService';
import { formatS13Date, todayS13StorageDate } from '../utils/s13Dates';
import { preloadAllAssets } from '../utils/assetPreloader';
import type { AppState } from '../hooks/useAppState';
import type { KmlFeature, MapStyleId, RouteOption, S13Record } from '../types';

const CAMERA_EASE = (t: number) => 1 - Math.pow(1 - t, 3);

declare global {
  interface Window {
    _mapInstance: maplibregl.Map | null;
    _flyToFeature: (f: KmlFeature, idx: number) => void;
    _setMapStyle: (id: MapStyleId, label: string) => void;
    _toggleRoads: () => void;
    _geolocateMe: () => void;
    _startRealtimeTracking: () => void;
    _triggerSearch: (query: string) => void;
    _renderRouteOnMap: (routes: RouteOption[], selectedIdx: number, origin: [number, number] | null, dest: [number, number] | null) => void;
    _clearRouteFromMap: () => void;
    _startPickOrigin: (onPick: (coords: [number, number], name: string) => void) => void;
    _stopPickOrigin: () => void;
    _flyToBigTerritory: (idx: number) => void;
    _setSearchMarker: (lat: number | null, lng: number | null, name: string) => void;
    _resetMapView: () => void;
  }
}

interface MapContainerProps {
  state: AppState;
  onUpdate: (patch: Partial<AppState>) => void;
  offlineEnabled: boolean;
}

// Which KML feature indices belong to each big territory
const TERRITORY_GROUPS: Record<number, number[]> = {
  0: [0, 2, 5], // Occidental
  1: [1, 4],    // Norte
  2: [3, 6],    // Oriental
};

export default function MapContainer({ state, onUpdate, offlineEnabled }: MapContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const roadsGeoJSONRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const subGeoJSONRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const kmlFeaturesRef = useRef<KmlFeature[]>([]);
  const bigTerrGeoJSONRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const s13IdsRef = useRef<Set<number>>(new Set());
  const customPinsRef = useRef<CustomPin[]>([]);
  const studentPinsRef = useRef<StudentPin[]>([]);
  const s13RecordsRef = useRef<Record<string, S13Record>>({});
  const sectorTotalsRef = useRef<Record<number, number>>({});
  const bigTerritoryClickHandlerRef = useRef<((e: maplibregl.MapLayerMouseEvent) => void) | null>(null);
  const kmlClickHandlerRef = useRef<((e: maplibregl.MapLayerMouseEvent) => void) | null>(null);
  const kmlEnterHandlerRef = useRef<((e: maplibregl.MapLayerMouseEvent) => void) | null>(null);
  const kmlLeaveHandlerRef = useRef<((e: maplibregl.MapLayerMouseEvent) => void) | null>(null);
  const realtimeWatchIdRef = useRef<number | null>(null);
  const realtimeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const realtimeHeadingRef = useRef<number>(0);        // smoothed heading (degrees, unbounded for CSS)
  const realtimeHeadingRawRef = useRef<number>(0);     // last raw sensor reading (0-360)
  const realtimeMarkerCompassRef = useRef<HTMLDivElement | null>(null);
  const realtimeMarkerAccuracyRef = useRef<HTMLDivElement | null>(null);
  const realtimeLastCameraMoveRef = useRef<number>(0);
  const realtimeAnimationFrameRef = useRef<number | null>(null);
  const realtimeCompassRafRef = useRef<number | null>(null);  // separate RAF for compass spin
  const realtimeCurrentCoordsRef = useRef<[number, number] | null>(null);
  const realtimeTargetCoordsRef = useRef<[number, number] | null>(null);
  const realtimeFirstFixRef = useRef<boolean>(false);
  const realtimeHeadingKnownRef = useRef<boolean>(false);
  const realtimeLastOrientationTsRef = useRef<number>(0); // for 60fps throttle
  const realtimeAbsoluteAvailableRef = useRef<boolean>(false); // prefer absolute events
  const styleRehydrateTimerRef = useRef<number | null>(null);

  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const searchMarkerRef = useRef<maplibregl.Marker | null>(null);
  const realtimeAutoFollowRef = useRef<boolean>(true);

  const isS13EditModeRef = useRef<boolean>(state.isS13EditMode);
  const isEstudiantesModeRef = useRef<boolean>(state.isEstudiantesMode);
  const layerModeRef = useRef<string>(state.layerMode);
  const roadsVisibleRef = useRef<boolean>(state.roadsVisible);
  layerModeRef.current = state.layerMode;
  roadsVisibleRef.current = state.roadsVisible;

  useEffect(() => {
    isS13EditModeRef.current = state.isS13EditMode;
    isEstudiantesModeRef.current = state.isEstudiantesMode;
    if (mapRef.current && mapRef.current.getLayer('student-pins-layer')) {
      mapRef.current.setLayoutProperty('student-pins-layer', 'visibility', state.isEstudiantesMode ? 'visible' : 'none');
    }
  }, [state.isS13EditMode, state.isEstudiantesMode]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // Tell MapLibre to use our public worker instead of a blob URL.
    // Without this, in production the worker can't resolve maplibre-gl-shared.mjs
    // via relative import â†’ worker crashes silently â†’ GeoJSON layers never render.
    setWorkerUrl('/maplibre-gl-worker.mjs');

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapStyle('satellite_google') as maplibregl.StyleSpecification,
      center: [-73.05, 6.85],
      zoom: 12,
      attributionControl: false,
    });
    mapRef.current = map;
    window._mapInstance = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    const releaseCamera = () => {
      realtimeAutoFollowRef.current = false;
    };

    map.on('dragstart', releaseCamera);
    map.on('zoomstart', (e) => { if (e.originalEvent) releaseCamera(); });
    map.on('touchstart', releaseCamera);
    map.on('mousedown', releaseCamera);
    map.on('wheel', releaseCamera);

    map.on('click', (e) => {
      onUpdate({ menuOpen: false });
      if (isEstudiantesModeRef.current) {
        // Only open prompt if we didn't just click a student pin (to avoid double prompt)
        const features = map.queryRenderedFeatures(e.point, { layers: ['student-pins-layer'] });
        if (features.length === 0) {
          onUpdate({ studentActionPrompt: { lngLat: [e.lngLat.lng, e.lngLat.lat] } });
        }
      }
    });

    // â”€â”€ Single async function that paints KML first, then streams heavier layers â”€â”€
    const initAllLayers = async () => {
      if (!map.isStyleLoaded()) {
        await new Promise<void>(resolve => map.once('styledata', resolve));
      }

      console.log('[init] Map style ready. Loading lightweight layers first...');

      initS13();
      initRouteLayers(map);

      const addKmlLayers = () => {
        if (!map.getSource('kml-source')) {
          map.addSource('kml-source', { type: 'geojson', data: { type: 'FeatureCollection', features: kmlFeaturesRef.current } });
        }
        if (!map.getLayer('kml-fill')) {
          map.addLayer({
            id: 'kml-fill',
            type: 'fill',
            source: 'kml-source',
            paint: {
              'fill-color': ['case', ['boolean', ['feature-state', 'highlight'], false], '#FFFFFF', ['get', 'color']],
              'fill-opacity': ['case', ['boolean', ['feature-state', 'highlight'], false], 0.18, 0.0],
            }
          });
        }
        if (!map.getLayer('kml-outline')) {
          map.addLayer({
            id: 'kml-outline',
            type: 'line',
            source: 'kml-source',
            paint: {
              'line-color': ['case', ['boolean', ['feature-state', 'highlight'], false], '#FFFFFF', ['get', 'color_outline']],
              'line-width': ['case', ['boolean', ['feature-state', 'highlight'], false], 6, 4],
              'line-opacity': ['case', ['boolean', ['feature-state', 'highlight'], false], 1.0, 0.95],
            }
          });
        }
        if (!map.getLayer('kml-label')) {
          map.addLayer({ id: 'kml-label', type: 'symbol', source: 'kml-source', layout: { 'text-field': ['get', 'name'], 'text-font': ['literal', ['Open Sans Bold']], 'text-size': 12, 'text-max-width': 12, 'text-anchor': 'center' }, paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#000000', 'text-halo-width': 2.5 } });
        }
      };

      const bindKmlHandlers = () => {
        if (kmlClickHandlerRef.current) {
          try { map.off('click', 'kml-fill', kmlClickHandlerRef.current); } catch {}
        }
        if (kmlEnterHandlerRef.current) {
          try { map.off('mouseenter', 'kml-fill', kmlEnterHandlerRef.current); } catch {}
        }
        if (kmlLeaveHandlerRef.current) {
          try { map.off('mouseleave', 'kml-fill', kmlLeaveHandlerRef.current); } catch {}
        }

        const clickHandler = (e: maplibregl.MapLayerMouseEvent) => {
          if (isEstudiantesModeRef.current) return;
          // If there is a sub-territory under the cursor, let sub-fill handle the click
          if (map.getLayer('sub-fill') && map.queryRenderedFeatures(e.point, { layers: ['sub-fill'] }).length > 0) return;
          const props = e.features![0].properties!;
          onUpdate({ selectedTerritory: { name: props.name || 'Sector', areaKm: props._area?.toFixed(2) || '0', areaHa: (props._area ? props._area * 100 : 0).toFixed(0), lat: e.lngLat.lat, lng: e.lngLat.lng, color: props.color || '#52525B', kmlIndex: e.features![0].id as number } });
        };
        const enterHandler = () => { map.getCanvas().style.cursor = 'pointer'; };
        const leaveHandler = () => { map.getCanvas().style.cursor = ''; };

        kmlClickHandlerRef.current = clickHandler;
        kmlEnterHandlerRef.current = enterHandler;
        kmlLeaveHandlerRef.current = leaveHandler;

        map.on('click', 'kml-fill', clickHandler);
        map.on('mouseenter', 'kml-fill', enterHandler);
        map.on('mouseleave', 'kml-fill', leaveHandler);
      };

      const loadKml = async () => {
        try {
          const { kmlText: preloadedKmlText } = offlineEnabled ? await preloadAllAssets() : { kmlText: null };
          let kmlText = preloadedKmlText;
          if (!kmlText) {
            const res = await fetch('/territorio.kml');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            kmlText = await res.text();
          }
          const parser = new DOMParser();
          const kmlDoc = parser.parseFromString(kmlText, 'text/xml');
          const geojson = toGeoJSON.kml(kmlDoc) as GeoJSON.FeatureCollection;
          let totalAreaKm2 = 0;
          const features: KmlFeature[] = (geojson.features || []).map((f, i) => {
            let area = 0;
            try { area = turf.area(f as turf.AllGeoJSON) / 1e6; } catch { area = 0; }
            totalAreaKm2 += area;
            const terrIdx = KML_TO_TERRITORY[i] ?? 0;
            return { ...f, id: i, _area: area, properties: { ...(f.properties || {}), _idx: i, _terr: terrIdx, color: T_PALETTES[terrIdx]?.color_base || '#0ea5e9', color_outline: T_PALETTES[terrIdx]?.outline || '#ffffff' } } as KmlFeature;
          });
          kmlFeaturesRef.current = features;
          onUpdate({ kmlFeatures: features, totalAreaKm2 });
          addKmlLayers();
          bindKmlHandlers();
          console.log('[init] KML ready:', features.length, 'features');
          if (features.length > 0) {
            buildBigTerritories(map, features);
          }
        } catch (err) {
          console.error('[init] KML error:', err);
        }
      };

      const loadSubterritorios = async () => {
        try {
          const { subGeoJSON: preloadedSubGeoJSON } = offlineEnabled ? await preloadAllAssets() : { subGeoJSON: null };
          let subData = preloadedSubGeoJSON;
          if (!subData) {
            const res = await fetch('/subterritorios_simplified.geojson');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            subData = await res.json() as GeoJSON.FeatureCollection;
          }
          const totals: Record<number, number> = {};
          subData.features.forEach((f, i) => {
            (f as GeoJSON.Feature & { id: number }).id = i;
            (f.properties as Record<string, unknown>)._subId = i;
            const sid = (f.properties as Record<string, unknown>).sector_id as number;
            if (typeof sid === 'number') totals[sid] = (totals[sid] || 0) + 1;
          });
          sectorTotalsRef.current = totals;
          subGeoJSONRef.current = subData;
          onUpdate({ subCount: subData.features.length });
          // Si hay datos de Firebase pendientes de reconstrucciÃ³n, procesar ahora
          tryRebuildRecords(subData);
          if (!map.getSource('sub-source')) {
            map.addSource('sub-source', { type: 'geojson', data: subGeoJSONRef.current, generateId: true });
          }
          const beforeKmlFill = map.getLayer('kml-fill') ? 'kml-fill' : undefined;
          if (!map.getLayer('sub-fill')) {
            map.addLayer({ id: 'sub-fill', type: 'fill', source: 'sub-source', paint: { 'fill-color': ['case', ['boolean', ['feature-state', 'completed'], false], '#D4D4D8', ['get', 'color']], 'fill-opacity': ['case', ['boolean', ['feature-state', 'completed'], false], 0.9, 0.45] } }, beforeKmlFill);
          }
          if (!map.getLayer('sub-outline')) {
            map.addLayer({ id: 'sub-outline', type: 'line', source: 'sub-source', paint: { 'line-color': ['get', 'color_outline'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.0], 'line-opacity': 0.95 } }, beforeKmlFill);
          }
          if (map.getLayer('sub-fill')) map.setLayoutProperty('sub-fill', 'visibility', 'visible');
          if (map.getLayer('sub-outline')) map.setLayoutProperty('sub-outline', 'visibility', 'visible');
          applyS13FeatureStates();

          // Capa de pines custom
          if (!map.getSource('custom-pins-source')) {
            map.addSource('custom-pins-source', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          }
          if (!map.getLayer('custom-pins-layer')) {
            // Background circle for pin visibility
            map.addLayer({
              id: 'custom-pins-bg',
              type: 'circle',
              source: 'custom-pins-source',
              paint: {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 20],
                'circle-color': '#FF3B30',
                'circle-opacity': 0.25,
                'circle-stroke-color': '#FF3B30',
                'circle-stroke-width': 2,
                'circle-stroke-opacity': 0.8,
              }
            });
            map.addLayer({
              id: 'custom-pins-layer',
              type: 'symbol',
              source: 'custom-pins-source',
              layout: {
                'text-field': '📍',
                'text-size': ['interpolate', ['linear'], ['zoom'], 10, 22, 14, 36, 18, 52],
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-offset': [0, -0.6],
                'text-anchor': 'bottom',
              },
              paint: {
                'text-halo-color': '#000000',
                'text-halo-width': 1.5,
                'text-halo-blur': 0.5,
              }
            });
            map.on('click', 'custom-pins-layer', (e) => {
              if (isS13EditModeRef.current) {
                const props = e.features?.[0]?.properties;
                if (props?.id) {
                  const confirmed = window.confirm('¿Desea eliminar esta chincheta?');
                  if (confirmed) {
                    removeCustomPin(map, props.id);
                  }
                }
              }
            });
            map.on('mouseenter', 'custom-pins-layer', () => { if (isS13EditModeRef.current) map.getCanvas().style.cursor = 'pointer'; });
            map.on('mouseleave', 'custom-pins-layer', () => { map.getCanvas().style.cursor = ''; });
          }
          updateCustomPinsLayer(map);

          // Capa de estudiantes (solo visible en modo estudiantes)
          if (!map.getSource('student-pins-source')) {
            map.addSource('student-pins-source', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          }
          if (!map.getLayer('student-pins-layer')) {
            map.addLayer({
              id: 'student-pins-layer',
              type: 'symbol',
              source: 'student-pins-source',
              layout: {
                'text-field': '👤',
                'text-size': ['interpolate', ['linear'], ['zoom'], 12, 16, 16, 32],
                'text-allow-overlap': true,
                'text-ignore-placement': true,
                'text-offset': [0, -0.2],
                'visibility': isEstudiantesModeRef.current ? 'visible' : 'none'
              }
            });
            map.on('click', 'student-pins-layer', (e) => {
              if (isEstudiantesModeRef.current) {
                const props = e.features?.[0]?.properties;
                if (props?.id) {
                  onUpdate({ studentActionPrompt: { lngLat: [e.lngLat.lng, e.lngLat.lat], existingPinId: props.id } });
                }
              }
            });
            map.on('mouseenter', 'student-pins-layer', () => { if (isEstudiantesModeRef.current) map.getCanvas().style.cursor = 'pointer'; });
            map.on('mouseleave', 'student-pins-layer', () => { map.getCanvas().style.cursor = ''; });
          }
          updateStudentPinsLayer(map);

          map.on('click', 'sub-fill', (e) => {
            const props = e.features![0].properties!;
            const subId = props._subId as number;
            const terrId = props.sector_id as number;
            const featId = e.features![0].id as number;
            if (isS13EditModeRef.current) { 
              onUpdate({ subActionPrompt: { subId, terrId, featId, name: `Sub-territorio #${props.display_id}`, lngLat: [e.lngLat.lng, e.lngLat.lat] } }); 
              return; 
            }
            const areaHa = props.area_m2 ? (props.area_m2 / 10000).toFixed(2) : '?';
            onUpdate({ selectedTerritory: { name: `Sub-territorio #${props.display_id}`, areaKm: props.area_m2 ? (props.area_m2 / 1e6).toFixed(2) : '?', areaHa, lat: e.lngLat.lat, lng: e.lngLat.lng, color: props.color || '#52525B' } });
          });
          map.on('mouseenter', 'sub-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
          map.on('mouseleave', 'sub-fill', () => { map.getCanvas().style.cursor = ''; });

          scheduleLayerRehydration(map);
          console.log('[init] sub layers ready:', subData.features.length);
        } catch (err) {
          console.error('[init] Subterritorios error:', err);
        }
      };

      const loadRoads = async () => {
        try {
          const { roadsGeoJSON: preloadedRoadsGeoJSON } = offlineEnabled ? await preloadAllAssets() : { roadsGeoJSON: null };
          let roadsData = preloadedRoadsGeoJSON;
          if (!roadsData) {
            const resp = await fetch('/roads_clipped.geojson');
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            roadsData = await resp.json() as GeoJSON.FeatureCollection;
          }
          roadsGeoJSONRef.current = roadsData;
          addRoadLayers(map, roadsGeoJSONRef.current);
          scheduleLayerRehydration(map);
          console.log('[init] roads layers ready:', roadsData.features.length);
        } catch (err) {
          console.error('[init] Roads error:', err);
        }
      };

      void loadSubterritorios();
      void loadRoads();
      await loadKml();
    };


    map.on('style.load', () => {
      scheduleLayerRehydration(map);
    });

    map.once('load', () => {
      initAllLayers();
      addSalidasPredicarMarkers(map);
    });

    return () => {
      if (styleRehydrateTimerRef.current !== null) {
        window.clearTimeout(styleRehydrateTimerRef.current);
        styleRehydrateTimerRef.current = null;
      }
      stopRealtimeTracking();
      map.remove();
      mapRef.current = null;
      window._mapInstance = null;
    };
  }, []);

  function scheduleLayerRehydration(map: maplibregl.Map) {
    if (styleRehydrateTimerRef.current !== null) {
      window.clearTimeout(styleRehydrateTimerRef.current);
    }

    styleRehydrateTimerRef.current = window.setTimeout(() => {
      styleRehydrateTimerRef.current = null;
      if (!map.isStyleLoaded()) {
        scheduleLayerRehydration(map);
        return;
      }
      ensureLayersExist(map);
      window.setTimeout(() => {
        if (mapRef.current === map) ensureLayersExist(map);
      }, 150);
    }, 0);
  }

  function ensureLayersExist(map: maplibregl.Map) {
    // If the style isn't ready yet, retry as soon as it is
    if (!map.isStyleLoaded()) {
      map.once('styledata', () => ensureLayersExist(map));
      return;
    }

    console.log('[ensure] subGeoJSON:', !!subGeoJSONRef.current, '| sub-source exists:', !!map.getSource('sub-source'));
    console.log('[ensure] kmlFeatures:', kmlFeaturesRef.current.length, '| kml-source exists:', !!map.getSource('kml-source'));
    console.log('[ensure] roadsGeoJSON:', !!roadsGeoJSONRef.current, '| roads-source exists:', !!map.getSource('roads-source'));

    if (subGeoJSONRef.current) {
      try {
        if (!map.getSource('sub-source')) {
          map.addSource('sub-source', { type: 'geojson', data: subGeoJSONRef.current, generateId: true });
        }
        const beforeKmlFill = map.getLayer('kml-fill') ? 'kml-fill' : undefined;
        if (!map.getLayer('sub-fill')) {
          map.addLayer({
            id: 'sub-fill', type: 'fill', source: 'sub-source',
            paint: {
              'fill-color': ['case', ['boolean', ['feature-state', 'completed'], false], '#D4D4D8', ['get', 'color']],
              'fill-opacity': ['case', ['boolean', ['feature-state', 'completed'], false], 0.9, 0.45],
            }
          }, beforeKmlFill);
        }
        if (!map.getLayer('sub-outline')) {
          map.addLayer({
            id: 'sub-outline', type: 'line', source: 'sub-source',
            paint: {
              'line-color': ['get', 'color_outline'],
              'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.0],
              'line-opacity': 0.95,
            }
          }, beforeKmlFill);
        }
        if (map.getLayer('sub-fill')) map.setLayoutProperty('sub-fill', 'visibility', 'visible');
        if (map.getLayer('sub-outline')) map.setLayoutProperty('sub-outline', 'visibility', 'visible');
        applyS13FeatureStates();
        updateCustomPinsLayer(map);
        updateStudentPinsLayer(map);
        console.log('[ensure] sub layers ready');
      } catch (err) {
        console.error('[ensure] ERROR adding sub layers:', err);
      }
    }

    if (kmlFeaturesRef.current.length > 0) {
      try {
        if (!map.getSource('kml-source')) {
          map.addSource('kml-source', { type: 'geojson', data: { type: 'FeatureCollection', features: kmlFeaturesRef.current } });
        }
        if (!map.getLayer('kml-fill')) {
          map.addLayer({
            id: 'kml-fill',
            type: 'fill',
            source: 'kml-source',
            paint: {
              'fill-color': ['case', ['boolean', ['feature-state', 'highlight'], false], '#FFFFFF', ['get', 'color']],
              'fill-opacity': ['case', ['boolean', ['feature-state', 'highlight'], false], 0.10, 0.0],
            }
          });
        }
        if (!map.getLayer('kml-outline')) {
          map.addLayer({
            id: 'kml-outline',
            type: 'line',
            source: 'kml-source',
            layout: {
              'line-join': 'round',
              'line-cap': 'round',
            },
            paint: {
              'line-color': ['case', ['boolean', ['feature-state', 'highlight'], false], '#FFFFFF', ['get', 'color_outline']],
              'line-width': ['case', ['boolean', ['feature-state', 'highlight'], false], 5, 3.5],
              'line-opacity': 1.0,
            }
          });
        }
        if (!map.getLayer('kml-label')) {
          map.addLayer({
            id: 'kml-label', type: 'symbol', source: 'kml-source',
            layout: { 'text-field': ['get', 'name'], 'text-font': ['literal', ['Open Sans Bold']], 'text-size': 12, 'text-max-width': 12, 'text-anchor': 'center', 'text-allow-overlap': false },
            paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#000000', 'text-halo-width': 2.5 }
          });
        }
        console.log('[ensure] kml layers ready');
        bindKmlHandlers(map);
        if (kmlFeaturesRef.current.length > 0) {
          buildBigTerritories(map, kmlFeaturesRef.current);
        }
        applySelectedTerritoryHighlight(map);
      } catch (err) {
        console.error('[ensure] ERROR adding kml layers:', err);
      }
    }

    if (roadsGeoJSONRef.current) {
      addRoadLayers(map, roadsGeoJSONRef.current);
    }

    initRouteLayers(map);
    applyS13FeatureStates();
    applySelectedTerritoryHighlight(map);
  }


  function applySelectedTerritoryHighlight(map: maplibregl.Map = mapRef.current as maplibregl.Map) {
    if (!map || !map.isStyleLoaded() || !map.getSource('kml-source')) return;

    kmlFeaturesRef.current.forEach((_, i) => {
      try {
        map.setFeatureState({ source: 'kml-source', id: i }, { highlight: false });
      } catch {}
    });

    if (state.selectedTerritory?.kmlIndex !== undefined) {
      try {
        map.setFeatureState({ source: 'kml-source', id: state.selectedTerritory.kmlIndex }, { highlight: true });
      } catch {}
    }
  }

  function bindKmlHandlers(map: maplibregl.Map) {
    if (kmlClickHandlerRef.current) {
      try { map.off('click', 'kml-fill', kmlClickHandlerRef.current); } catch {}
    }
    if (kmlEnterHandlerRef.current) {
      try { map.off('mouseenter', 'kml-fill', kmlEnterHandlerRef.current); } catch {}
    }
    if (kmlLeaveHandlerRef.current) {
      try { map.off('mouseleave', 'kml-fill', kmlLeaveHandlerRef.current); } catch {}
    }

    const clickHandler = (e: maplibregl.MapLayerMouseEvent) => {
      if (isEstudiantesModeRef.current) return;
      // If there is a sub-territory under the cursor, let sub-fill handle the click
      if (map.getLayer('sub-fill') && map.queryRenderedFeatures(e.point, { layers: ['sub-fill'] }).length > 0) return;
      const props = e.features![0].properties!;
      onUpdate({ selectedTerritory: { name: props.name || 'Sector', areaKm: props._area?.toFixed(2) || '0', areaHa: (props._area ? props._area * 100 : 0).toFixed(0), lat: e.lngLat.lat, lng: e.lngLat.lng, color: props.color || '#52525B', kmlIndex: e.features![0].id as number } });
    };
    const enterHandler = () => { map.getCanvas().style.cursor = 'pointer'; };
    const leaveHandler = () => { map.getCanvas().style.cursor = ''; };

    kmlClickHandlerRef.current = clickHandler;
    kmlEnterHandlerRef.current = enterHandler;
    kmlLeaveHandlerRef.current = leaveHandler;

    map.on('click', 'kml-fill', clickHandler);
    map.on('mouseenter', 'kml-fill', enterHandler);
    map.on('mouseleave', 'kml-fill', leaveHandler);
  }

  // Manage highlight feature state
  useEffect(() => {
    applySelectedTerritoryHighlight();
  }, [state.selectedTerritory]);

  // Reconstruye los s13Records usando el GeoJSON cuando los records estÃ¡n vacÃ­os
  function tryRebuildRecords(subData?: GeoJSON.FeatureCollection | null) {
    const data = subData || subGeoJSONRef.current;
    if (!data) return;

    const ids = s13IdsRef.current;
    const currentRecords = s13RecordsRef.current;
    const hasCompletedIds = ids.size > 0;
    const recordsEmpty = Object.keys(currentRecords).length === 0;
    const recordsMissingDates = !recordsEmpty && Object.values(currentRecords).every(
      (r) => !r.firstCompletedAt && !r.startDate
    );
    if (!hasCompletedIds || (!recordsEmpty && !recordsMissingDates)) return;

    // Agrupar completedSubIds por sector_id usando el GeoJSON
    const countBySector: Record<number, number> = {};
    ids.forEach((subId) => {
      const feature = data.features[subId];
      const sectorId = feature?.properties?.sector_id as number | undefined;
      if (typeof sectorId === 'number') {
        countBySector[sectorId] = (countBySector[sectorId] || 0) + 1;
      }
    });

    const today = todayS13StorageDate();
    const rebuiltRecords: Record<string, S13Record> = { ...currentRecords };
    Object.entries(countBySector).forEach(([sIdStr, completedCount]) => {
      const sId = Number(sIdStr);
      const totalForSector = sectorTotalsRef.current[sId] || 0;
      const isComplete = totalForSector > 0 && completedCount >= totalForSector;
      const existing = rebuiltRecords[sIdStr] || {};
      rebuiltRecords[sIdStr] = {
        ...existing,
        sectorId: sId,
        totalSubterritories: totalForSector,
        completedSubterritories: completedCount,
        firstCompletedAt: existing.firstCompletedAt || existing.startDate || today,
        startDate: existing.startDate || today,
        lastCompletedAt: isComplete ? (existing.lastCompletedAt || existing.endDate || today) : (existing.lastCompletedAt || ''),
        endDate: isComplete ? (existing.endDate || today) : (existing.endDate || ''),
        lastCompletedDate: isComplete ? (existing.lastCompletedDate || today) : (existing.lastCompletedDate || ''),
      };
    });

    s13RecordsRef.current = rebuiltRecords;
    onUpdate({ s13Records: rebuiltRecords });
    saveLocalS13(Array.from(ids), customPinsRef.current, rebuiltRecords);
    saveS13Data({ s13Records: rebuiltRecords });
  }

  function initS13() {
    // Load Students
    studentPinsRef.current = loadLocalStudents();
    onUpdate({ studentPins: studentPinsRef.current });

    const local = loadLocalS13();
    const localRecords = local.s13Records || {};
    s13IdsRef.current = new Set(local.completedSubIds);
    customPinsRef.current = local.customPins || [];
    s13RecordsRef.current = localRecords;
    onUpdate({ s13CompletedSubIds: s13IdsRef.current, customPins: customPinsRef.current, s13Records: localRecords });
    saveLocalS13(local.completedSubIds, local.customPins || [], localRecords);

    subscribeS13Data((data) => {
      const ids = data.completedSubIds ? new Set(data.completedSubIds.map(Number)) : new Set<number>();
      const pins = data.customPins || [];
      const incomingRecords = data.s13Records || {};
      const sheetPatch: Partial<AppState> = {};
      if (typeof data.s13SheetYear === 'string') sheetPatch.s13SheetYear = data.s13SheetYear;
      if (Array.isArray(data.s13SheetRows)) sheetPatch.s13SheetRows = data.s13SheetRows as AppState['s13SheetRows'];

      s13IdsRef.current = ids;
      customPinsRef.current = pins;
      s13RecordsRef.current = incomingRecords;
      onUpdate({ s13CompletedSubIds: new Set(ids), customPins: pins, s13Records: incomingRecords, ...sheetPatch });
      saveLocalS13(Array.from(ids), pins, incomingRecords);
      applyS13FeatureStates();
      if (mapRef.current) updateCustomPinsLayer(mapRef.current);

      tryRebuildRecords();
    });
  }

  function applyS13FeatureStates() {
    const map = mapRef.current;
    if (!map || !map.getSource('sub-source')) return;
    s13IdsRef.current.forEach(id => {
      try { map.setFeatureState({ source: 'sub-source', id }, { completed: true }); } catch {}
    });
  }

  function updateCustomPinsLayer(map: maplibregl.Map) {
    if (!map.getSource('custom-pins-source')) return;
    const features: GeoJSON.Feature[] = customPinsRef.current.map(p => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id }
    }));
    (map.getSource('custom-pins-source') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features
    });
  }

  function updateStudentPinsLayer(map: maplibregl.Map) {
    if (!map.getSource('student-pins-source')) return;
    const features: GeoJSON.Feature[] = studentPinsRef.current.map(p => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, name: p.name }
    }));
    (map.getSource('student-pins-source') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features
    });
  }

  function initRouteLayers(map: maplibregl.Map) {
    if (map.getSource('route-source-alt')) return;

    map.addSource('route-source-alt', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addSource('route-source-main', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });

    // Alternative routes â€” grey with dark casing
    map.addLayer({
      id: 'route-line-alt-casing',
      type: 'line',
      source: 'route-source-alt',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#1C1C1E', 'line-width': 12, 'line-opacity': 0.85 }
    });
    map.addLayer({
      id: 'route-line-alt',
      type: 'line',
      source: 'route-source-alt',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#8E8E93', 'line-width': 8, 'line-opacity': 0.9 }
    });

    // Main (selected) route â€” solid blue with dark casing, like Google/Apple Maps
    map.addLayer({
      id: 'route-line-main-casing',
      type: 'line',
      source: 'route-source-main',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0F172A', 'line-width': 16, 'line-opacity': 1.0 }
    });
    map.addLayer({
      id: 'route-line-main',
      type: 'line',
      source: 'route-source-main',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#3B82F6', 'line-width': 10, 'line-opacity': 1.0 }
    });
    // Subtle inner shimmer for premium look
    map.addLayer({
      id: 'route-line-main-shine',
      type: 'line',
      source: 'route-source-main',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#60A5FA', 'line-width': 4, 'line-opacity': 0.9 }
    });
  }

  function bringRoutesToFront(map: maplibregl.Map) {
    const routeLayers = [
      'route-line-alt-casing',
      'route-line-alt',
      'route-line-main-casing',
      'route-line-main',
      'route-line-main-shine'
    ];
    routeLayers.forEach(id => {
      if (map.getLayer(id)) {
        map.moveLayer(id);
      }
    });
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // BUILD 3 BIG TERRITORIES via turf.union
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  function buildBigTerritories(map: maplibregl.Map, features: KmlFeature[]) {
    try {
      const bigFeatures: GeoJSON.Feature[] = [];

      for (const [terrIdxStr, memberIndices] of Object.entries(TERRITORY_GROUPS)) {
        const terrIdx = parseInt(terrIdxStr);
        const palette = T_PALETTES[terrIdx];
        if (!palette) continue;

        const memberPolygons = memberIndices
          .map(i => features[i])
          .filter(Boolean)
          .filter(f => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon');

        if (memberPolygons.length === 0) continue;

        let merged: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null = null;
        try {
          merged = memberPolygons[0] as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
          for (let i = 1; i < memberPolygons.length; i++) {
            const next = memberPolygons[i] as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
            const result = turf.union(turf.featureCollection([merged, next]));
            if (result) merged = result as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
          }
        } catch (e) {
          console.warn('turf.union failed for territory', terrIdx, e);
          merged = memberPolygons[0] as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
        }

        if (merged) {
          bigFeatures.push({
            type: 'Feature',
            geometry: merged.geometry,
            properties: {
              territorio_id: terrIdx,
              nombre: palette.nombre,
              color_fill: palette.color_base,
              color_outline: palette.outline || palette.color_base,
            },
          });
        }
      }

      const bigGeoJSON: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: bigFeatures,
      };
      bigTerrGeoJSONRef.current = bigGeoJSON;

      if (!map.getSource('territories-big-source')) {
        map.addSource('territories-big-source', { type: 'geojson', data: bigGeoJSON });
      } else {
        (map.getSource('territories-big-source') as maplibregl.GeoJSONSource).setData(bigGeoJSON);
      }

      const beforeKmlFill = map.getLayer('kml-fill') ? 'kml-fill' : undefined;
      const beforeKmlOutline = map.getLayer('kml-outline') ? 'kml-outline' : undefined;

      if (bigTerritoryClickHandlerRef.current) {
        try {
          map.off('click', 'territories-big-fill', bigTerritoryClickHandlerRef.current);
        } catch {}
        bigTerritoryClickHandlerRef.current = null;
      }

      if (!map.getLayer('territories-big-fill')) {
        map.addLayer({
          id: 'territories-big-fill',
          type: 'fill',
          source: 'territories-big-source',
          paint: {
            'fill-color': ['get', 'color_fill'],
            'fill-opacity': 0.02,
          },
        }, beforeKmlFill);
      }

      if (!map.getLayer('territories-big-outline')) {
        map.addLayer({
          id: 'territories-big-outline',
          type: 'line',
          source: 'territories-big-source',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': ['get', 'color_outline'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.4, 14, 4.8],
            'line-opacity': 1.0,
          },
        }, beforeKmlOutline);
      }

      if (!map.getLayer('territories-big-label')) {
        map.addLayer({
          id: 'territories-big-label',
          type: 'symbol',
          source: 'territories-big-source',
          minzoom: 8,
          layout: {
            'text-field': ['get', 'nombre'],
            'text-font': ['literal', ['Open Sans Bold']],
            'text-size': ['interpolate', ['linear'], ['zoom'], 9, 13, 13, 18],
            'text-max-width': 12,
            'text-anchor': 'center',
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#FFFFFF',
            'text-halo-color': '#000000',
            'text-halo-width': 3.5,
            'text-opacity': 1.0,
          },
        });
      }

      const clickHandler = (e: maplibregl.MapLayerMouseEvent) => {
        if (isEstudiantesModeRef.current) return;
        // If there is a sub-territory under the cursor, let sub-fill handle the click
        if (map.getLayer('sub-fill') && map.queryRenderedFeatures(e.point, { layers: ['sub-fill'] }).length > 0) return;
        const props = e.features?.[0]?.properties;
        if (!props) return;
        const terrIdx = props.territorio_id as number;
        const palette = T_PALETTES[terrIdx];
        if (!palette) return;

        const memberIndices = TERRITORY_GROUPS[terrIdx] || [];
        const totalKm2 = memberIndices
          .map(i => kmlFeaturesRef.current[i]?._area || 0)
          .reduce((a, b) => a + b, 0);

        onUpdate({
          selectedTerritory: {
            name: props.nombre || palette.nombre,
            areaKm: totalKm2.toFixed(2),
            areaHa: (totalKm2 * 100).toFixed(0),
            lat: e.lngLat.lat,
            lng: e.lngLat.lng,
            color: palette.color_base,
          }
        });
      };

      bigTerritoryClickHandlerRef.current = clickHandler;
      map.on('click', 'territories-big-fill', clickHandler);
    } catch (err) {
      console.error('Error building big territories:', err);
    }
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // LOAD ROADS
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  function addRoadLayers(map: maplibregl.Map, geojson: GeoJSON.FeatureCollection) {
    if (map.getLayer('roads-line-primary')) return;

    if (!map.getSource('roads-source')) {
      map.addSource('roads-source', { type: 'geojson', data: geojson });
    } else {
      (map.getSource('roads-source') as maplibregl.GeoJSONSource).setData(geojson);
    }

    const vis = roadsVisibleRef.current ? 'visible' : 'none';
    console.log('[Roads] addRoadLayers called, visibility:', vis);

    const PRIMARY = ['literal', ['motorway', 'trunk', 'primary']] as maplibregl.ExpressionSpecification;
    const SECONDARY = ['literal', ['secondary', 'tertiary', 'secondary_link', 'tertiary_link']] as maplibregl.ExpressionSpecification;
    const TRACK = ['literal', ['track', 'path', 'footway', 'cycleway', 'bridleway', 'steps', 'pedestrian']] as maplibregl.ExpressionSpecification;
    const ALL_EXPLICIT = ['motorway','trunk','primary','secondary','tertiary','secondary_link','tertiary_link','track','path','footway','cycleway','bridleway','steps','pedestrian'];

    // Primary roads: Monochrome emphasis
    map.addLayer({
      id: 'roads-glow-primary', type: 'line', source: 'roads-source',
      filter: ['in', ['get','highway'], PRIMARY],
      layout: { visibility: vis },
      paint: { 'line-color': '#D4D4D8', 'line-width': 14, 'line-opacity': 0.35, 'line-blur': 0 }
    });
    map.addLayer({
      id: 'roads-line-primary', type: 'line', source: 'roads-source',
      filter: ['in', ['get','highway'], PRIMARY],
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': '#FFFFFF', 'line-width': 5, 'line-opacity': 1.0 }
    });

    // Secondary/tertiary: Mid-gray
    map.addLayer({
      id: 'roads-line-secondary', type: 'line', source: 'roads-source',
      filter: ['in', ['get','highway'], SECONDARY],
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': '#A1A1AA', 'line-width': 3.5, 'line-opacity': 0.95 }
    });

    // Local streets: Solid white
    map.addLayer({
      id: 'roads-line-local', type: 'line', source: 'roads-source',
      filter: ['!', ['in', ['get', 'highway'], ['literal', ALL_EXPLICIT]]],
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': '#E4E4E7', 'line-width': 2.2, 'line-opacity': 0.90 }
    });

    // Tracks & paths: Dashed gray
    map.addLayer({
      id: 'roads-line-track', type: 'line', source: 'roads-source',
      filter: ['in', ['get','highway'], TRACK],
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': '#71717A', 'line-width': 1.8, 'line-opacity': 0.85, 'line-dasharray': [2, 3] }
    });

    // Ensure routes stay on top
    bringRoutesToFront(map);
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // LOAD SUBTERRITORIOS
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  function toggleSubS13(map: maplibregl.Map, subId: number, terrId: number, featId: number, sectorName?: string) {
    const ids = new Set(s13IdsRef.current);
    const recordKey = String(terrId);
    const isCompleted = ids.has(subId);
    const total = sectorTotalsRef.current[terrId] || 0;
    const completedBefore = subGeoJSONRef.current
      ? Array.from(ids).reduce((count, id) => {
          const feature = subGeoJSONRef.current?.features[id] as GeoJSON.Feature & { properties?: { sector_id?: number } } | undefined;
          return count + (feature?.properties?.sector_id === terrId ? 1 : 0);
        }, 0)
      : Number(s13RecordsRef.current[recordKey]?.completedSubterritories || 0);

    let nextCompleted = completedBefore;
    if (isCompleted) {
      ids.delete(subId);
      nextCompleted = Math.max(0, completedBefore - 1);
      map.setFeatureState({ source: 'sub-source', id: featId }, { completed: false });
    } else {
      ids.add(subId);
      nextCompleted = completedBefore + 1;
      map.setFeatureState({ source: 'sub-source', id: featId }, { completed: true });
    }

    const now = todayS13StorageDate();
    const currentRecord = s13RecordsRef.current[recordKey] || {};
    const isNowComplete = total > 0 && nextCompleted === total;
    const nextRecord: S13Record = {
      ...currentRecord,
      sectorId: terrId,
      sectorName: sectorName || currentRecord.sectorName,
      totalSubterritories: total,
      completedSubterritories: nextCompleted,
      // Fecha de inicio: primer sub marcado. Se preserva si ya existe.
      firstCompletedAt: nextCompleted > 0 ? (currentRecord.firstCompletedAt || currentRecord.startDate || now) : '',
      startDate: nextCompleted > 0 ? (currentRecord.startDate || now) : '',
      // Fecha de fin: cuando se marca el Ãºltimo sub-territorio pendiente.
      // Se actualiza con la fecha de hoy al completarse. Se borra si se desmarca alguno.
      lastCompletedAt: isNowComplete ? now : '',
      endDate: isNowComplete ? now : '',
      lastCompletedDate: isNowComplete ? now : '',
    };

    const nextRecords = {
      ...s13RecordsRef.current,
      [recordKey]: nextRecord,
    };
    const nextSheetRows = state.s13SheetRows.map((row, index) => index === terrId ? {
      ...row,
      lastCompleted: formatS13Date(nextRecord.lastCompletedAt || nextRecord.endDate || ''),
      assignedDate1: formatS13Date(nextRecord.firstCompletedAt || nextRecord.startDate || ''),
      completedDate1: formatS13Date(nextRecord.lastCompletedAt || nextRecord.endDate || ''),
    } : row);

    s13RecordsRef.current = nextRecords;
    s13IdsRef.current = ids;
    const idsArr = Array.from(ids);
    onUpdate({ s13CompletedSubIds: new Set(ids), s13Records: nextRecords, s13SheetRows: nextSheetRows });
    saveLocalS13(idsArr, customPinsRef.current, nextRecords);
    saveS13Data({ completedSubIds: idsArr, s13Records: nextRecords, s13SheetRows: nextSheetRows });
  }

  function addCustomPin(map: maplibregl.Map, lng: number, lat: number) {
    const newPin: CustomPin = { id: `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`, lng, lat };
    const pins = [...customPinsRef.current, newPin];
    
    customPinsRef.current = pins;
    onUpdate({ customPins: pins });
    saveLocalS13(Array.from(s13IdsRef.current), pins, s13RecordsRef.current);
    saveS13Data({ customPins: pins });
    updateCustomPinsLayer(map);
  }

  function removeCustomPin(map: maplibregl.Map, id: string) {
    const pins = customPinsRef.current.filter(p => p.id !== id);
    
    customPinsRef.current = pins;
    onUpdate({ customPins: pins });
    saveLocalS13(Array.from(s13IdsRef.current), pins, s13RecordsRef.current);
    saveS13Data({ customPins: pins });
    updateCustomPinsLayer(map);
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // STUDENTS LOGIC
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  function saveStudent(pin: StudentPin) {
    const map = mapRef.current;
    if (!map) return;
    
    let updated: StudentPin[];
    if (studentPinsRef.current.find(p => p.id === pin.id)) {
      updated = studentPinsRef.current.map(p => p.id === pin.id ? pin : p);
    } else {
      updated = [...studentPinsRef.current, pin];
    }
    
    studentPinsRef.current = updated;
    onUpdate({ studentPins: updated });
    saveLocalStudents(updated);
    updateStudentPinsLayer(map);
  }

  function deleteStudent(id: string) {
    const map = mapRef.current;
    if (!map) return;
    
    const updated = studentPinsRef.current.filter(p => p.id !== id);
    studentPinsRef.current = updated;
    onUpdate({ studentPins: updated });
    saveLocalStudents(updated);
    updateStudentPinsLayer(map);
  }
  // WINDOW HANDLERS
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  window._renderRouteOnMap = (routes, selectedIdx, origin, dest) => {
    const map = mapRef.current;
    if (!map) return;

    initRouteLayers(map);

    if (originMarkerRef.current) originMarkerRef.current.remove();
    if (destMarkerRef.current) destMarkerRef.current.remove();

    if (!routes || routes.length === 0) {
      window._clearRouteFromMap();
      return;
    }

    const activeRoute = routes[selectedIdx] || routes[0];
    const altRoutes = routes.filter((_, i) => i !== selectedIdx);

    const altFeatures = altRoutes.map(r => ({
      type: 'Feature' as const,
      geometry: r.geometry,
      properties: {},
    }));
    (map.getSource('route-source-alt') as maplibregl.GeoJSONSource)?.setData({
      type: 'FeatureCollection',
      features: altFeatures,
    });

    (map.getSource('route-source-main') as maplibregl.GeoJSONSource)?.setData({
      type: 'Feature',
      geometry: activeRoute.geometry,
      properties: {},
    });

    if (origin) {
      const el = document.createElement('div');
      el.style.cssText = 'width:22px;height:22px;border-radius:50%;background:#FFFFFF;border:2px solid #18181B;box-shadow:none;cursor:pointer;display:flex;align-items:center;justify-content:center;';
      el.innerHTML = '<div style="width:8px;height:8px;border-radius:50%;background:#000000;"></div>';
      originMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat(origin).addTo(map);
    }

    if (dest) {
      const el = document.createElement('div');
      el.style.cssText = 'width:28px;height:28px;border-radius:50%;background:#18181B;border:2px solid #FFFFFF;box-shadow:none;cursor:pointer;display:flex;align-items:center;justify-content:center;color:white;font-size:13px;font-weight:bold;';
      el.innerHTML = 'D';
      destMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat(dest).addTo(map);
    }

    // Mover capas de ruta para que queden por encima de las carreteras
    bringRoutesToFront(map);

    try {
      const bbox = turf.bbox({ type: 'Feature', geometry: activeRoute.geometry, properties: {} } as turf.AllGeoJSON);
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: { top: 120, bottom: 200, left: 60, right: 60 }, duration: 650, easing: CAMERA_EASE, essential: true });
    } catch { }
  };

  window._clearRouteFromMap = () => {
    const map = mapRef.current;
    if (!map) return;
    (map.getSource('route-source-alt') as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: [] });
    (map.getSource('route-source-main') as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: [] });
    if (originMarkerRef.current) { originMarkerRef.current.remove(); originMarkerRef.current = null; }
    if (destMarkerRef.current) { destMarkerRef.current.remove(); destMarkerRef.current = null; }
  };

  window._flyToFeature = (f, _idx) => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const bbox = turf.bbox(f as turf.AllGeoJSON);
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 80, duration: 600, easing: CAMERA_EASE, essential: true });
      const center = turf.centerOfMass(f as turf.AllGeoJSON);
      const coords = center.geometry.coordinates as [number, number];
      const props = f.properties || {};
      onUpdate({
        selectedTerritory: {
          name: props.name || props.Name || 'Sector',
          areaKm: f._area?.toFixed(2) || '0',
          areaHa: (f._area ? f._area * 100 : 0).toFixed(0),
          lat: coords[1],
          lng: coords[0],
          color: props.color || '#52525B',
          kmlIndex: _idx,
        }
      });
      kmlFeaturesRef.current.forEach((_, i) => {
        try {
          map.setFeatureState({ source: 'kml-source', id: i }, { highlight: false });
        } catch {}
      });
      if (_idx !== undefined) {
        try {
          map.setFeatureState({ source: 'kml-source', id: _idx }, { highlight: true });
        } catch {}
      }
    } catch { }
  };

  window._resetMapView = () => {
    const map = mapRef.current;
    if (!map || kmlFeaturesRef.current.length === 0) return;
    try {
      const allFeatures = turf.featureCollection(kmlFeaturesRef.current as any);
      const bbox = turf.bbox(allFeatures);
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 80, duration: 750, easing: CAMERA_EASE, essential: true });
    } catch { }
  };

  window._flyToBigTerritory = (idx) => {
    const map = mapRef.current;
    if (!map || !bigTerrGeoJSONRef.current) return;
    const f = bigTerrGeoJSONRef.current.features[idx];
    if (!f) return;
    try {
      const bbox = turf.bbox(f as turf.AllGeoJSON);
      map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 60, duration: 700, easing: CAMERA_EASE, essential: true });
    } catch { }
  };

  window._setMapStyle = (id, label) => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(getMapStyle(id) as maplibregl.StyleSpecification);
    onUpdate({ activeMapStyle: id, activeStyleLabel: label });
  };

  window._setSearchMarker = (lat, lng, _name) => {
    const map = mapRef.current;
    if (!map) return;
    
    if (searchMarkerRef.current) {
      searchMarkerRef.current.remove();
      searchMarkerRef.current = null;
    }

    if (lat === null || lng === null) return;

    const el = document.createElement('div');
    el.style.cssText = 'width:36px;height:36px;border-radius:50%;background:#000000;border:2px solid #FFFFFF;box-shadow:none;cursor:pointer;display:flex;align-items:center;justify-content:center;color:white;font-size:16px;';
    el.innerHTML = 'P';
    searchMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);

    map.flyTo({ center: [lng, lat], zoom: 16, duration: 650, easing: CAMERA_EASE, essential: true });
  };

  window._toggleRoads = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !roadsVisibleRef.current;
    roadsVisibleRef.current = next;
    onUpdate({ roadsVisible: next });
    const allRoadIds = [...ROAD_LAYERS, 'roads-glow-primary'];
    console.log('[Roads] Toggle roads to:', next ? 'visible' : 'none', '| layers exist:', allRoadIds.map(id => map.getLayer(id) ? id : null).filter(Boolean));
    allRoadIds.forEach(id => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', next ? 'visible' : 'none');
    });
  };

  function normalizeAngle(value: number): number {
    return ((value % 360) + 360) % 360;
  }

  function shortestAngleDelta(from: number, to: number): number {
    return ((((to - from) % 360) + 540) % 360) - 180;
  }

  function haversineMeters(a: [number, number], b: [number, number]): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const earthRadius = 6371000;
    const dLat = toRad(b[1] - a[1]);
    const dLng = toRad(b[0] - a[0]);
    const lat1 = toRad(a[1]);
    const lat2 = toRad(b[1]);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
    return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function getScreenRotationDegrees(): number {
    const anyScreen = screen as Screen & { orientation?: { angle?: number } };
    const angle = anyScreen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0;
    return normalizeAngle(typeof angle === 'number' ? angle : 0);
  }

  function resolveDeviceHeading(event: DeviceOrientationEvent, isAbsolute: boolean): number | null {
    // iOS: webkitCompassHeading is always true-north absolute — highest priority
    const compassHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
    if (typeof compassHeading === 'number' && !Number.isNaN(compassHeading) && compassHeading >= 0) {
      return normalizeAngle(compassHeading);
    }

    if (typeof event.alpha !== 'number' || Number.isNaN(event.alpha)) {
      return null;
    }

    // For Android absolute events, alpha is already relative to true north
    // For relative events, we compensate with screen rotation
    const screenOffset = isAbsolute ? 0 : getScreenRotationDegrees();
    return normalizeAngle(360 - event.alpha + screenOffset);
  }

  function createRealtimeMarkerElement() {
    const root = document.createElement('div');
    root.style.cssText = 'width:60px;height:60px;position:relative;display:flex;align-items:center;justify-content:center;pointer-events:none;transform:translateY(-2px);';

    const halo = document.createElement('div');
    halo.style.cssText = 'position:absolute;inset:0;border-radius:50%;background:rgba(255,255,255,0.12);border:2px solid #111111;box-shadow:none;';

    const accuracy = document.createElement('div');
    accuracy.style.cssText = 'position:absolute;inset:10px;border-radius:50%;border:1px solid #A1A1AA;background:transparent;opacity:0.9;';

    const compass = document.createElement('div');
    // No CSS transition - we drive rotation via RAF for smoothness and shortest-path
    compass.style.cssText = 'position:absolute;top:3px;left:50%;width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:20px solid #111111;transform-origin:50% 22px;transform:translateX(-50%) rotate(0deg);opacity:0.35;will-change:transform;';

    const core = document.createElement('div');
    core.style.cssText = 'position:absolute;width:12px;height:12px;border-radius:50%;background:#111111;border:2px solid #FFFFFF;box-shadow:none;z-index:2;';

    root.append(halo, accuracy, compass, core);
    realtimeMarkerCompassRef.current = compass;
    realtimeMarkerAccuracyRef.current = accuracy;
    return root;
  }

  function applyCompassRaf() {
    if (!realtimeMarkerCompassRef.current || !realtimeHeadingKnownRef.current) return;

    // Compute shortest angular delta between current display angle and target
    const target = realtimeHeadingRawRef.current;
    const current = realtimeHeadingRef.current;
    const delta = shortestAngleDelta(current, target);

    // Exponential smoothing: fast when delta is large, gentle on small corrections
    const speed = Math.abs(delta) > 15 ? 0.18 : Math.abs(delta) > 5 ? 0.12 : 0.08;
    const next = current + delta * speed;
    realtimeHeadingRef.current = next; // unbounded accumulation avoids wrap-around flips

    realtimeMarkerCompassRef.current.style.transform = `translateX(-50%) rotate(${next}deg)`;
    realtimeMarkerCompassRef.current.style.opacity = '1';

    realtimeCompassRafRef.current = requestAnimationFrame(applyCompassRaf);
  }

  function handleDeviceOrientationAbsolute(event: DeviceOrientationEvent) {
    realtimeAbsoluteAvailableRef.current = true;
    processOrientationEvent(event, true);
  }

  function handleDeviceOrientation(event: DeviceOrientationEvent) {
    // Skip relative events if we're already getting absolute ones
    if (realtimeAbsoluteAvailableRef.current) return;
    processOrientationEvent(event, false);
  }

  function processOrientationEvent(event: DeviceOrientationEvent, isAbsolute: boolean) {
    // Throttle to ~60fps to avoid overloading the render pipeline
    const now = performance.now();
    if (now - realtimeLastOrientationTsRef.current < 16) return;
    realtimeLastOrientationTsRef.current = now;

    const heading = resolveDeviceHeading(event, isAbsolute);
    if (heading === null) return;

    realtimeHeadingRawRef.current = heading;

    if (!realtimeHeadingKnownRef.current) {
      // First reading: snap immediately, no interpolation
      realtimeHeadingRef.current = heading;
      realtimeHeadingKnownRef.current = true;
      // Start the compass RAF loop
      if (realtimeCompassRafRef.current !== null) {
        cancelAnimationFrame(realtimeCompassRafRef.current);
      }
      realtimeCompassRafRef.current = requestAnimationFrame(applyCompassRaf);
    }
    // applyCompassRaf loop handles all subsequent updates
  }

  function updateRealtimeCompass(heading: number | null, accuracy: number) {
    if (!realtimeMarkerCompassRef.current) return;

    if (heading === null) {
      realtimeMarkerCompassRef.current.style.opacity = '0.35';
      return;
    }

    // Update raw target; the RAF loop in applyCompassRaf will smoothly drive the display
    realtimeHeadingRawRef.current = heading;

    if (realtimeMarkerAccuracyRef.current) {
      const size = Math.max(18, Math.min(54, accuracy * 0.65));
      const inset = Math.max(5, 30 - size / 2);
      realtimeMarkerAccuracyRef.current.style.inset = `${inset}px`;
      realtimeMarkerAccuracyRef.current.style.opacity = String(Math.max(0.34, Math.min(0.95, 1 - accuracy / 320)));
    }
  }

  function updateRealtimeMarker(lat: number, lng: number, heading: number | null, accuracy: number, speed = 0) {
    const map = mapRef.current;
    if (!map) return;

    const target: [number, number] = [lng, lat];
    const current = realtimeCurrentCoordsRef.current || target;
    const distance = haversineMeters(current, target);
    realtimeTargetCoordsRef.current = target;

    if (!realtimeMarkerRef.current) {
      realtimeMarkerRef.current = new maplibregl.Marker({ element: createRealtimeMarkerElement(), anchor: 'center' });
      realtimeMarkerRef.current.setLngLat(target).addTo(map);
      realtimeCurrentCoordsRef.current = target;
    } else if (realtimeAnimationFrameRef.current !== null) {
      cancelAnimationFrame(realtimeAnimationFrameRef.current);
      realtimeAnimationFrameRef.current = null;
    }

    if (typeof heading === 'number' && Number.isFinite(heading)) {
      realtimeHeadingKnownRef.current = true;
      const nextHeading = normalizeAngle(heading);
      realtimeHeadingRef.current = realtimeHeadingKnownRef.current
        ? normalizeAngle(realtimeHeadingRef.current + shortestAngleDelta(realtimeHeadingRef.current, nextHeading) * 0.45)
        : nextHeading;
    }

    updateRealtimeCompass(realtimeHeadingKnownRef.current ? realtimeHeadingRef.current : null, accuracy);

    const followWeight = Math.max(0.12, Math.min(0.42, accuracy < 15 ? 0.38 : accuracy < 35 ? 0.28 : accuracy < 75 ? 0.2 : 0.14));
    const next: [number, number] = [
      current[0] + (target[0] - current[0]) * followWeight,
      current[1] + (target[1] - current[1]) * followWeight,
    ];

    const shouldIgnoreJitter = distance < (accuracy < 25 ? 1.5 : accuracy < 60 ? 3 : 6) && speed < 0.5;
    if (shouldIgnoreJitter) {
      realtimeMarkerRef.current?.setLngLat(target);
      realtimeCurrentCoordsRef.current = target;
      return;
    }

    const duration = Math.min(700, Math.max(180, Math.round(distance * 10)));
    const startTime = performance.now();
    const startLng = current[0];
    const startLat = current[1];
    const deltaLng = next[0] - startLng;
    const deltaLat = next[1] - startLat;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = CAMERA_EASE(t);
      const pos: [number, number] = [startLng + (deltaLng * eased), startLat + (deltaLat * eased)];
      realtimeCurrentCoordsRef.current = pos;
      realtimeMarkerRef.current?.setLngLat(pos);
      if (t < 1) {
        realtimeAnimationFrameRef.current = requestAnimationFrame(step);
      } else {
        realtimeAnimationFrameRef.current = null;
      }
    };

    realtimeAnimationFrameRef.current = requestAnimationFrame(step);

    const now = Date.now();
    const shouldRefocus = realtimeAutoFollowRef.current && (!realtimeFirstFixRef.current || now - realtimeLastCameraMoveRef.current > (speed > 1.4 ? 250 : speed > 0.8 ? 550 : 900) || distance > 18);
    if (shouldRefocus) {
      realtimeFirstFixRef.current = true;
      realtimeLastCameraMoveRef.current = now;
      map.stop();
      const canRotateCamera = realtimeHeadingKnownRef.current && (speed > 0.8 || accuracy < 45);
      const cameraBearing = canRotateCamera ? realtimeHeadingRef.current : map.getBearing();
      map.easeTo({
        center: next,
        zoom: Math.max(map.getZoom(), speed > 1 ? 16.5 : 16),
        bearing: cameraBearing,
        pitch: canRotateCamera ? Math.max(map.getPitch(), 35) : map.getPitch(),
        duration: Math.min(520, Math.max(180, duration)),
        easing: CAMERA_EASE,
        essential: true,
      });
    }
  }

  function stopRealtimeTracking() {
    if (realtimeWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(realtimeWatchIdRef.current);
      realtimeWatchIdRef.current = null;
    }
    window.removeEventListener('deviceorientation', handleDeviceOrientation as EventListener, true);
    window.removeEventListener('deviceorientationabsolute', handleDeviceOrientationAbsolute as EventListener, true);
    if (realtimeMarkerRef.current) {
      realtimeMarkerRef.current.remove();
      realtimeMarkerRef.current = null;
    }
    if (realtimeAnimationFrameRef.current !== null) {
      cancelAnimationFrame(realtimeAnimationFrameRef.current);
      realtimeAnimationFrameRef.current = null;
    }
    if (realtimeCompassRafRef.current !== null) {
      cancelAnimationFrame(realtimeCompassRafRef.current);
      realtimeCompassRafRef.current = null;
    }
    realtimeMarkerCompassRef.current = null;
    realtimeMarkerAccuracyRef.current = null;
    realtimeLastCameraMoveRef.current = 0;
    realtimeCurrentCoordsRef.current = null;
    realtimeTargetCoordsRef.current = null;
    realtimeFirstFixRef.current = false;
    realtimeHeadingKnownRef.current = false;
    realtimeAbsoluteAvailableRef.current = false;
    realtimeLastOrientationTsRef.current = 0;
    // (We do not reset realtimeAutoFollowRef so it retains state if needed, but it's set to true on start)
    onUpdate({ isRealtimeLocationActive: false });
  }

  async function startRealtimeTracking() {
    if (!navigator.geolocation || realtimeWatchIdRef.current !== null) return;
    realtimeAutoFollowRef.current = true;

    const anyWindow = window as Window & { DeviceOrientationEvent?: { requestPermission?: () => Promise<'granted' | 'denied'> } };
    if (typeof anyWindow.DeviceOrientationEvent?.requestPermission === 'function') {
      try {
        const permission = await anyWindow.DeviceOrientationEvent.requestPermission();
        if (permission !== 'granted') {
          realtimeHeadingKnownRef.current = false;
        }
      } catch {
        realtimeHeadingKnownRef.current = false;
      }
    }

    onUpdate({ isRealtimeLocationActive: true });
    // Use separate handlers: absolute has priority and suppresses relative fallback
    window.addEventListener('deviceorientationabsolute', handleDeviceOrientationAbsolute as EventListener, true);
    window.addEventListener('deviceorientation', handleDeviceOrientation as EventListener, true);

    realtimeWatchIdRef.current = navigator.geolocation.watchPosition((pos) => {
      const { latitude: lat, longitude: lng, heading, accuracy, speed } = pos.coords;
      const headingAvailable = typeof heading === 'number' && !Number.isNaN(heading) && heading >= 0;
      if (headingAvailable) {
        realtimeHeadingKnownRef.current = true;
      }
      const nextHeading = headingAvailable ? heading : realtimeHeadingRef.current;
      updateRealtimeMarker(lat, lng, nextHeading, accuracy || 20, speed || 0);
    }, (err) => {
      if (err?.code === 1) {
        stopRealtimeTracking();
      } else {
        console.warn('[geo] realtime watch warning:', err);
      }
    }, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000,
    });
  }

  window._geolocateMe = () => {
    if (realtimeWatchIdRef.current !== null) {
      if (!realtimeAutoFollowRef.current) {
        realtimeAutoFollowRef.current = true;
        if (realtimeCurrentCoordsRef.current && mapRef.current) {
          mapRef.current.easeTo({ center: realtimeCurrentCoordsRef.current, zoom: Math.max(mapRef.current.getZoom(), 16), essential: true });
        }
        return;
      }
      stopRealtimeTracking();
      return;
    }
    void startRealtimeTracking();
  };

  window._startRealtimeTracking = () => {
    if (realtimeWatchIdRef.current === null) {
      void startRealtimeTracking();
    } else {
      realtimeAutoFollowRef.current = true;
    }
  };

  // ── Pick-origin mode: user taps the map to set route start point ──
  const pickOriginHandlerRef = useRef<((e: maplibregl.MapMouseEvent) => void) | null>(null);

  window._startPickOrigin = (onPick) => {
    const map = mapRef.current;
    if (!map) return;
    if (pickOriginHandlerRef.current) {
      map.off('click', pickOriginHandlerRef.current);
    }
    map.getCanvas().style.cursor = 'crosshair';

    const handler = (e: maplibregl.MapMouseEvent) => {
      const { lng, lat } = e.lngLat;
      const coords: [number, number] = [lng, lat];
      void reverseGeocode(lat, lng)
        .then(name => {
          onPick(coords, name);
        })
        .catch(() => onPick(coords, `${lat.toFixed(5)}, ${lng.toFixed(5)}`));

      map.off('click', handler);
      pickOriginHandlerRef.current = null;
      map.getCanvas().style.cursor = '';
    };

    pickOriginHandlerRef.current = handler;
    map.once('click', handler);
  };

  window._stopPickOrigin = () => {
    const map = mapRef.current;
    if (!map) return;
    if (pickOriginHandlerRef.current) {
      map.off('click', pickOriginHandlerRef.current);
      pickOriginHandlerRef.current = null;
    }
    map.getCanvas().style.cursor = '';
  };

  window._triggerSearch = async (query: string) => {
    const map = mapRef.current;
    if (!map || !query.trim()) return false;
    
    const num = parseInt(query.trim(), 10);
    if (!isNaN(num) && num > 0 && num <= 5000) { // arbitrary high bound just in case
      // Try to find sub-territorio by display_id
      if (subGeoJSONRef.current) {
        const feature = subGeoJSONRef.current.features.find(f => f.properties?.display_id === num);
        if (feature) {
          // compute rough centroid for flyTo
          const geom = feature.geometry as any;
          let coords = geom.coordinates;
          if (geom.type === 'MultiPolygon') coords = coords[0][0];
          else if (geom.type === 'Polygon') coords = coords[0];
          
          let sumLat = 0, sumLng = 0, count = 0;
          if (Array.isArray(coords)) {
            for (const pt of coords) {
              if (Array.isArray(pt)) {
                sumLng += pt[0];
                sumLat += pt[1];
                count++;
              }
            }
          }
          const lngLat: [number, number] = count > 0 ? [sumLng / count, sumLat / count] : [0, 0];
          
          map.flyTo({ center: lngLat, zoom: 16.5, duration: 800, essential: true });
          
          // Mostrar la tarjeta de información sin activar modo edición
          const props = feature.properties!;
          if (!state.isEstudiantesMode) {
            const areaHa = props.area_m2 ? (props.area_m2 / 10000).toFixed(2) : '?';
            onUpdate({ 
              selectedTerritory: {
                name: `Sub-territorio #${props.display_id}`,
                areaKm: props.area_m2 ? (props.area_m2 / 1e6).toFixed(2) : '?',
                areaHa,
                lat: lngLat[1],
                lng: lngLat[0],
                color: props.color || '#52525B',
              },
              layerMode: 'subterritorios',
            });
          }
          return true; // handled
        }
      }
    }

    try {
      const data = await searchPlaces(query, 1);
      if (data[0]) {
        map.flyTo({ center: [parseFloat(data[0].lon), parseFloat(data[0].lat)], zoom: 16, duration: 650, easing: (t: number) => t, essential: true });
        return true;
      }
    } catch { }
    return false;
  };
  return (
    <>
      <div
        ref={containerRef}
        style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 0 }}
      />
      
      {state.subActionPrompt && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)', padding: 20 }}>
          <div className="apple-glass glow-mono" style={{ padding: '24px 20px', borderRadius: 28, width: 340, maxWidth: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', boxShadow: '0 20px 40px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: 20, fontWeight: 900 }}>{state.subActionPrompt.name}</h3>
            <p style={{ margin: '0 0 24px 0', fontSize: 13, color: 'var(--text-muted)', fontWeight: 600, lineHeight: 1.4 }}>¿Qué acción desea realizar en este sub-territorio?</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
               <button onClick={() => { 
                 const p = state.subActionPrompt!;
                 toggleSubS13(mapRef.current!, p.subId, p.terrId, p.featId, p.name); 
                 onUpdate({ subActionPrompt: null }); 
               }} style={{ padding: 14, borderRadius: 16, background: 'var(--text-primary)', color: 'var(--glass-bg)', border: 'none', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>
                 Marcar / Desmarcar Completo
               </button>
               <button onClick={() => { 
                 const p = state.subActionPrompt!;
                 addCustomPin(mapRef.current!, p.lngLat[0], p.lngLat[1]); 
                 onUpdate({ subActionPrompt: null }); 
               }} style={{ padding: 14, borderRadius: 16, background: 'var(--surface)', color: 'var(--text-primary)', border: '1px solid var(--border)', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>
                 Añadir Chincheta 📍
               </button>
               <button onClick={() => onUpdate({ subActionPrompt: null })} style={{ padding: 12, borderRadius: 16, background: 'transparent', color: 'var(--text-muted)', border: 'none', fontWeight: 700, fontSize: 14, cursor: 'pointer', marginTop: 8 }}>
                 Cancelar
               </button>
            </div>
          </div>
        </div>
      )}
      {state.studentActionPrompt && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)', padding: 20 }}>
          <div className="apple-glass glow-mono" style={{ padding: '24px 20px', borderRadius: 28, width: 340, maxWidth: '100%', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: 20, fontWeight: 900, textAlign: 'center' }}>
              {state.studentActionPrompt.existingPinId ? 'Editar Estudiante' : 'Nuevo Estudiante'}
            </h3>
            
            {(() => {
              const existing = state.studentActionPrompt.existingPinId ? studentPinsRef.current.find(p => p.id === state.studentActionPrompt!.existingPinId) : null;
              
              const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
                e.preventDefault();
                const formData = new FormData(e.currentTarget);
                const name = formData.get('name') as string;
                if (!name.trim()) return;
                
                saveStudent({
                  id: existing?.id || `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
                  lat: state.studentActionPrompt!.lngLat[1],
                  lng: state.studentActionPrompt!.lngLat[0],
                  name: name.trim(),
                  description: (formData.get('description') as string) || undefined,
                  talkedAbout: (formData.get('talkedAbout') as string) || undefined,
                  pendingTopic: (formData.get('pendingTopic') as string) || undefined,
                  timestamp: existing?.timestamp || Date.now(),
                });
                onUpdate({ studentActionPrompt: null });
              };

              return (
                <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>Nombre de la persona *</label>
                    <input name="name" defaultValue={existing?.name || ''} required autoFocus style={{ width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 14 }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>Descripción (Persona/Lugar)</label>
                    <textarea name="description" defaultValue={existing?.description || ''} style={{ width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 14, minHeight: 60, resize: 'vertical' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>¿De qué hablaron?</label>
                    <textarea name="talkedAbout" defaultValue={existing?.talkedAbout || ''} style={{ width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 14, minHeight: 60, resize: 'vertical' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>Tema pendiente</label>
                    <input name="pendingTopic" defaultValue={existing?.pendingTopic || ''} style={{ width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text-primary)', fontSize: 14 }} />
                  </div>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                    <button type="submit" style={{ padding: 14, borderRadius: 16, background: 'var(--text-primary)', color: 'var(--glass-bg)', border: 'none', fontWeight: 800, fontSize: 15, cursor: 'pointer' }}>
                      Guardar
                    </button>
                    {existing && (
                      <button type="button" onClick={() => {
                        if (window.confirm('¿Eliminar este estudiante?')) {
                          deleteStudent(existing.id);
                          onUpdate({ studentActionPrompt: null });
                        }
                      }} style={{ padding: 12, borderRadius: 16, background: 'var(--surface)', color: '#ef4444', border: '1px solid var(--border)', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
                        Eliminar Estudiante
                      </button>
                    )}
                    <button type="button" onClick={() => onUpdate({ studentActionPrompt: null })} style={{ padding: 12, borderRadius: 16, background: 'transparent', color: 'var(--text-muted)', border: 'none', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
                      Cancelar
                    </button>
                  </div>
                </form>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}


/** ── Salidas a Predicar ─────────────────────────────────────────────────────
 *  Three fixed reference points always visible on the map.
 *  Coordinates confirmed from user-provided Google Maps screenshots.
 */
function addSalidasPredicarMarkers(map: maplibregl.Map) {
  const POINTS = [
    {
      name: 'Hermana Rosita',
      emoji: '🏠',
      lat: 6.927728386098536,
      lng: -73.04020817769832,
      color: '#f472b6', // pink
      description: 'Vía Teleférico · Los Curos',
    },
    {
      name: 'Salón del Reino',
      emoji: '🏛️',
      lat: 6.905360391287388,
      lng: -73.03160662220827,
      color: '#60a5fa', // blue
      description: 'Mesa de los Santos',
    },
    {
      name: 'Parador de Acuarela',
      emoji: '🎨',
      lat: 6.856885309250927,
      lng: -73.06223894977727,
      color: '#34d399', // green
      description: 'Los Santos · Santander',
    },
  ];

  // Inject keyframes once
  if (!document.getElementById('salidas-predicar-styles')) {
    const style = document.createElement('style');
    style.id = 'salidas-predicar-styles';
    style.textContent = `
      @keyframes salidas-pulse {
        0%   { box-shadow: 0 0 0 0px rgba(255,255,255,0.6), 0 4px 20px rgba(0,0,0,0.5); }
        70%  { box-shadow: 0 0 0 10px rgba(255,255,255,0), 0 4px 20px rgba(0,0,0,0.5); }
        100% { box-shadow: 0 0 0 0px rgba(255,255,255,0), 0 4px 20px rgba(0,0,0,0.5); }
      }
      @keyframes salidas-ring {
        0%   { transform: scale(1); opacity: 0.7; }
        100% { transform: scale(2.2); opacity: 0; }
      }
      .salidas-marker {
        position: absolute;
        width: 42px;
        height: 50px;
        cursor: pointer;
        z-index: 5;
      }
      .salidas-content {
        position: absolute;
        bottom: 0;
        left: 0;
        width: 42px;
        height: 50px;
        display: flex;
        flex-direction: column;
        align-items: center;
        filter: drop-shadow(0 6px 12px rgba(0,0,0,0.55));
        transition: transform 0.18s cubic-bezier(.4,2,.55,1), filter 0.18s ease;
      }
      .salidas-marker:hover {
        z-index: 999 !important;
      }
      .salidas-marker:hover .salidas-content {
        transform: scale(1.15) translateY(-3px);
        filter: drop-shadow(0 10px 20px rgba(0,0,0,0.7));
      }
      .salidas-marker:hover .salidas-tooltip { opacity: 1; transform: translateX(-50%) translateY(0px); }
      .salidas-pin {
        width: 42px;
        height: 42px;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        display: flex;
        align-items: center;
        justify-content: center;
        border: 2.5px solid rgba(255,255,255,0.9);
        animation: salidas-pulse 2.5s ease-in-out infinite;
        position: relative;
        z-index: 2;
      }
      .salidas-pin-inner {
        transform: rotate(45deg);
        font-size: 18px;
        line-height: 1;
        user-select: none;
      }
      .salidas-ring {
        position: absolute;
        top: 50%;
        left: 50%;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        transform: translate(-50%, -50%) scale(1);
        opacity: 0;
        z-index: 1;
        pointer-events: none;
      }
      .salidas-stem {
        width: 3px;
        height: 8px;
        background: rgba(255,255,255,0.75);
        border-radius: 0 0 3px 3px;
        margin-top: -1px;
      }
      .salidas-label {
        position: absolute;
        top: calc(100% + 3px);
        left: 50%;
        transform: translateX(-50%);
        background: rgba(10,10,15,0.88);
        color: #fff;
        font-size: 10px;
        font-weight: 700;
        padding: 3px 7px;
        border-radius: 20px;
        border: 1px solid rgba(255,255,255,0.18);
        white-space: nowrap;
        letter-spacing: 0.02em;
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        text-align: center;
        pointer-events: none;
      }
      .salidas-tooltip {
        position: absolute;
        bottom: calc(100% + 10px);
        left: 50%;
        transform: translateX(-50%) translateY(6px);
        background: rgba(10,10,15,0.96);
        color: #fff;
        font-size: 11px;
        font-weight: 600;
        padding: 6px 11px;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.14);
        white-space: nowrap;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.2s ease, transform 0.2s ease;
        z-index: 10;
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        text-align: center;
        line-height: 1.5;
      }
    `;
    document.head.appendChild(style);
  }

  POINTS.forEach((pt) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'salidas-marker';

    const content = document.createElement('div');
    content.className = 'salidas-content';

    // Tooltip
    const tooltip = document.createElement('div');
    tooltip.className = 'salidas-tooltip';
    tooltip.innerHTML = `<strong>${pt.name}</strong><br><span style="opacity:0.75;font-size:10px">${pt.description}</span>`;
    content.appendChild(tooltip);

    // Pin body
    const pin = document.createElement('div');
    pin.className = 'salidas-pin';
    pin.style.background = `linear-gradient(135deg, ${pt.color}, ${pt.color}cc)`;

    // Pulsing ring
    const ring = document.createElement('div');
    ring.className = 'salidas-ring';
    ring.style.cssText = `border: 2px solid ${pt.color}; animation: salidas-ring 2.5s ease-out infinite;`;
    pin.appendChild(ring);

    const inner = document.createElement('div');
    inner.className = 'salidas-pin-inner';
    inner.textContent = pt.emoji;
    pin.appendChild(inner);
    content.appendChild(pin);

    // Stem
    const stem = document.createElement('div');
    stem.className = 'salidas-stem';
    content.appendChild(stem);

    // Label
    const label = document.createElement('div');
    label.className = 'salidas-label';
    label.textContent = pt.name;
    content.appendChild(label);

    wrapper.appendChild(content);

    // Click → open routing popup
    wrapper.addEventListener('click', (e) => {
      e.stopPropagation();
      // Remove any existing popup
      document.getElementById('salidas-popup')?.remove();

      const popup = document.createElement('div');
      popup.id = 'salidas-popup';
      popup.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -60%);
        z-index: 9999;
        background: rgba(18,18,22,0.97);
        border: 1px solid rgba(255,255,255,0.13);
        border-radius: 22px;
        padding: 20px 22px;
        width: min(330px, 90vw);
        box-shadow: 0 24px 64px rgba(0,0,0,0.7);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        color: #fff;
        pointer-events: all;
      `;

      popup.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
          <div style="width:44px;height:44px;border-radius:14px;background:linear-gradient(135deg,${pt.color},${pt.color}88);display:grid;place-items:center;font-size:22px;flex-shrink:0">${pt.emoji}</div>
          <div>
            <div style="font-size:15px;font-weight:800;line-height:1.1">${pt.name}</div>
            <div style="font-size:11px;color:#A1A1AA;margin-top:2px">${pt.description}</div>
          </div>
          <button id="salidas-popup-close" style="margin-left:auto;background:none;border:none;color:#71717A;cursor:pointer;font-size:20px;line-height:1;padding:2px 6px">&times;</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button id="salidas-btn-origin" style="width:100%;padding:12px;border-radius:14px;border:none;background:linear-gradient(135deg,${pt.color},${pt.color}bb);color:#fff;font-size:14px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">
            <span style="font-size:16px">🚀</span> Salir desde aquí
          </button>
          <button id="salidas-btn-dest" style="width:100%;padding:11px;border-radius:14px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#fff;font-size:13px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">
            <span style="font-size:15px">📍</span> Ir a este punto
          </button>
        </div>
      `;

      document.body.appendChild(popup);

      const coords: [number, number] = [pt.lng, pt.lat];

      popup.querySelector('#salidas-popup-close')?.addEventListener('click', () => popup.remove());
      popup.querySelector('#salidas-btn-origin')?.addEventListener('click', () => {
        (window as any)._openDirectionsFromSalida?.(pt.name, coords, 'origin');
        popup.remove();
      });
      popup.querySelector('#salidas-btn-dest')?.addEventListener('click', () => {
        (window as any)._openDirectionsFromSalida?.(pt.name, coords, 'dest');
        popup.remove();
      });

      // Close on outside click
      setTimeout(() => {
        const dismiss = (ev: MouseEvent) => {
          if (!popup.contains(ev.target as Node)) { popup.remove(); document.removeEventListener('click', dismiss); }
        };
        document.addEventListener('click', dismiss);
      }, 10);
    });

    new maplibregl.Marker({ element: wrapper, anchor: 'bottom' })
      .setLngLat([pt.lng, pt.lat])
      .addTo(map);
  });
}
