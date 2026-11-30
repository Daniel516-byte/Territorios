import re
import sys

def rewrite_map():
    with open("src/components/MapContainer.tsx", "r", encoding="utf-8") as f:
        content = f.read()

    new_ensure_layers = """  function ensureLayersExist(map: maplibregl.Map) {
    if (!map.isStyleLoaded()) return;

    if (subGeoJSONRef.current && !map.getSource('sub-source')) {
      map.addSource('sub-source', { type: 'geojson', data: subGeoJSONRef.current, generateId: true });
      const beforeKmlFill = map.getLayer('kml-fill') ? 'kml-fill' : undefined;
      map.addLayer({
        id: 'sub-fill', type: 'fill', source: 'sub-source',
        paint: {
          'fill-color': ['case', ['boolean', ['feature-state', 'completed'], false], '#f59e0b', ['get', 'color']],
          'fill-opacity': ['case', ['boolean', ['feature-state', 'completed'], false], 0.85, 0.45],
        }
      }, beforeKmlFill);
      map.addLayer({
        id: 'sub-outline', type: 'line', source: 'sub-source',
        paint: {
          'line-color': ['get', 'color_outline'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.0],
          'line-opacity': 0.95,
        }
      }, beforeKmlFill);
      applyS13FeatureStates();
    }

    if (kmlFeaturesRef.current.length > 0 && !map.getSource('kml-source')) {
      map.addSource('kml-source', { type: 'geojson', data: { type: 'FeatureCollection', features: kmlFeaturesRef.current } });
      map.addLayer({ id: 'kml-fill', type: 'fill', source: 'kml-source', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.0 } });
      map.addLayer({ id: 'kml-outline', type: 'line', source: 'kml-source', paint: { 'line-color': ['get', 'color_outline'], 'line-width': 4, 'line-opacity': 1.0 } });
      map.addLayer({
        id: 'kml-label', type: 'symbol', source: 'kml-source',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['literal', ['Open Sans Bold']], 'text-size': 12, 'text-max-width': 12, 'text-anchor': 'center' },
        paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#000000', 'text-halo-width': 2.5 }
      });
    }

    if (bigTerrGeoJSONRef.current && !map.getSource('territories-big-source')) {
      map.addSource('territories-big-source', { type: 'geojson', data: bigTerrGeoJSONRef.current });
      const beforeKmlFill = map.getLayer('kml-fill') ? 'kml-fill' : undefined;
      const beforeKmlOutline = map.getLayer('kml-outline') ? 'kml-outline' : undefined;
      map.addLayer({ id: 'territories-big-fill', type: 'fill', source: 'territories-big-source', paint: { 'fill-color': ['get', 'color_fill'], 'fill-opacity': 0.0 } }, beforeKmlFill);
      map.addLayer({ id: 'territories-big-outline-glow', type: 'line', source: 'territories-big-source', paint: { 'line-color': ['get', 'color_outline'], 'line-width': 16, 'line-opacity': 0.35, 'line-blur': 10 } }, beforeKmlFill);
      map.addLayer({ id: 'territories-big-outline', type: 'line', source: 'territories-big-source', paint: { 'line-color': ['get', 'color_outline'], 'line-width': 5, 'line-opacity': 1.0 } }, beforeKmlOutline);
      map.addLayer({
        id: 'territories-big-label', type: 'symbol', source: 'territories-big-source',
        layout: { 'text-field': ['get', 'nombre'], 'text-font': ['literal', ['Open Sans Bold']], 'text-size': 16, 'text-anchor': 'center' },
        paint: { 'text-color': '#FFFFFF', 'text-halo-color': '#000000', 'text-halo-width': 3.5 }
      });
    }

    if (roadsGeoJSONRef.current && !map.getSource('roads-source')) {
      addRoadLayers(map, roadsGeoJSONRef.current);
    }

    initRouteLayers(map);
  }"""

    # 1. Add ensureLayersExist and remove applyLayerVisibility
    content = re.sub(r'  function applyLayerVisibility[\s\S]*?(?=\s+// Manage highlight feature state)', new_ensure_layers + '\n', content)

    # 2. Bind styledata inside map initialization
    content = content.replace("    if (map.isStyleLoaded()) {", "    map.on('styledata', () => ensureLayersExist(map));\n\n    if (map.isStyleLoaded()) {")

    # 3. Simplify loadKML
    kml_regex = r"      if \(!map\.getSource\('kml-source'\)\) \{[\s\S]*?applyLayerVisibility\(map, layerModeRef\.current\);\s*\}"
    content = re.sub(kml_regex, "      ensureLayersExist(map);", content)

    # 4. Simplify loadSubterritorios
    sub_regex = r"      if \(!map\.getSource\('sub-source'\)\) \{[\s\S]*?applyLayerVisibility\(map, layerModeRef\.current\);\s*\}"
    content = re.sub(sub_regex, "      ensureLayersExist(map);", content)

    # 5. Simplify _setMapStyle
    style_regex = r"    map\.once\('style\.load', \(\) => \{[\s\S]*?applyLayerVisibility\(map, layerModeRef\.current\);\s*\}\);"
    content = re.sub(style_regex, "", content)

    # 6. Simplify loadRoads
    roads_regex = r"      addRoadLayers\(map, data\);"
    content = re.sub(roads_regex, "      ensureLayersExist(map);", content)
    content = content.replace("applyLayerVisibility(map, layerModeRef.current);", "")

    with open("src/components/MapContainer.tsx", "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == '__main__':
    rewrite_map()
    print("Done")
