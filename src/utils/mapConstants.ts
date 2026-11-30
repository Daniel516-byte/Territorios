import type { TerritoryPalette, MapStyleId } from '../types';

export const T_PALETTES: TerritoryPalette[] = [
  {
    nombre: 'Territorio Occidental',
    color_base: '#0ea5e9', // sky-blue (cian claro como se ve en el mapa)
    outline: '#7dd3fc',
    paleta: ['#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9', '#0284c7', '#0369a1', '#075985'],
  },
  {
    nombre: 'Territorio Norte',
    color_base: '#14b8a6', // teal-green (verde azulado como se ve en el mapa)
    outline: '#5eead4',
    paleta: ['#f0fdfa', '#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6', '#0d9488', '#0f766e'],
  },
  {
    nombre: 'Territorio Oriental',
    color_base: '#7c3aed', // purple (púrpura como se ve en el mapa)
    outline: '#a78bfa',
    paleta: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9'],
  },
];

export const KML_TO_TERRITORY: Record<number, number> = {
  0: 0, 1: 1, 2: 0, 3: 2, 4: 1, 5: 0, 6: 2,
};

export const ROAD_LAYERS = [
  'roads-line-primary',
  'roads-line-secondary',
  'roads-line-local',
  'roads-line-track',
] as const;

export const BIG_TERRITORY_LAYERS = [
  'territories-big-fill',
  'territories-big-outline-glow',
  'territories-big-outline',
  'territories-big-label',
] as const;

const GLYPHS = 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf';

export function getMapStyle(id: MapStyleId): object | string {
  switch (id) {
    case 'satellite_google':
      return { version: 8, glyphs: GLYPHS, sources: { gs: { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2'], tileSize: 256, maxzoom: 22, attribution: '   Google' } }, layers: [{ id: 'gs', type: 'raster', source: 'gs', paint: { 'raster-opacity': 0.88 } }] };
    case 'satellite_google_hybrid':
      return { version: 8, glyphs: GLYPHS, sources: { gh: { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}&scale=2'], tileSize: 256, maxzoom: 22, attribution: '   Google' } }, layers: [{ id: 'gh', type: 'raster', source: 'gh', paint: { 'raster-opacity': 0.88 } }] };
    case 'google_roadmap':
      return { version: 8, glyphs: GLYPHS, sources: { gr: { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'], tileSize: 256, maxzoom: 22, attribution: '   Google' } }, layers: [{ id: 'gr', type: 'raster', source: 'gr', paint: { 'raster-opacity': 0.92 } }] };
    case 'carto':
      return 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
    default:
      return { version: 8, glyphs: GLYPHS, sources: { gs: { type: 'raster', tiles: ['https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'], tileSize: 256, maxzoom: 22 } }, layers: [{ id: 'gs', type: 'raster', source: 'gs', paint: { 'raster-opacity': 0.88 } }] };
  }
}


