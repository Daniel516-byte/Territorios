const fs = require('fs');
const path = require('path');

const FILE_PATH = path.join(__dirname, 'public', 'subterritorios_simplified.geojson');
const data = JSON.parse(fs.readFileSync(FILE_PATH, 'utf8'));

// Helper: Calculate centroid of a polygon (simple average of coordinates)
function getCentroid(feature) {
  let coords = feature.geometry.coordinates;
  if (feature.geometry.type === 'MultiPolygon') {
    coords = coords[0][0]; // approximate by first polygon's outer ring
  } else if (feature.geometry.type === 'Polygon') {
    coords = coords[0]; // outer ring
  }
  
  let sumLat = 0;
  let sumLng = 0;
  let count = 0;
  
  for (const pt of coords) {
    if (!Array.isArray(pt)) continue;
    sumLng += pt[0];
    sumLat += pt[1];
    count++;
  }
  
  return { lat: sumLat / count, lng: sumLng / count };
}

// Helper: Haversine distance
function distance(p1, p2) {
  const dx = p1.lng - p2.lng;
  const dy = p1.lat - p2.lat;
  return Math.sqrt(dx * dx + dy * dy);
}

const features = data.features;
const bySector = {};

// 1. Group by sector_id and compute centroid
features.forEach((f, index) => {
  const s = f.properties.sector_id;
  if (!bySector[s]) bySector[s] = [];
  const centroid = getCentroid(f);
  bySector[s].push({ feature: f, index: index, centroid });
});

let currentDisplayId = 1;

// 2. Sort sector keys (0 to 6)
const sectors = Object.keys(bySector).map(Number).sort((a, b) => a - b);

for (const sector of sectors) {
  let group = bySector[sector];
  
  // Find the northernmost feature (max latitude) to start
  let startIdx = 0;
  let maxLat = -Infinity;
  group.forEach((item, i) => {
    if (item.centroid.lat > maxLat) {
      maxLat = item.centroid.lat;
      startIdx = i;
    }
  });
  
  const ordered = [];
  let current = group[startIdx];
  group.splice(startIdx, 1);
  ordered.push(current);
  
  // Greedy nearest neighbor
  while (group.length > 0) {
    let nearestIdx = 0;
    let minDist = Infinity;
    
    for (let i = 0; i < group.length; i++) {
      const d = distance(current.centroid, group[i].centroid);
      if (d < minDist) {
        minDist = d;
        nearestIdx = i;
      }
    }
    
    current = group[nearestIdx];
    group.splice(nearestIdx, 1);
    ordered.push(current);
  }
  
  // Assign display_id
  ordered.forEach(item => {
    item.feature.properties.display_id = currentDisplayId++;
  });
}

// 3. Save back to file
fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2));

console.log(`Assigned display_ids up to ${currentDisplayId - 1}`);
