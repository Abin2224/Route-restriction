// =====================================================
// Kerala Route Watch - app.js
//
// Commit guide:
//   Commit 1 "Extract JS"            -> everything NOT marked below (your old code, moved here)
//   Commit 2 "Load restrictions from JSON" -> sections marked [COMMIT 2]
//   Commit 3 "Validate coordinate input"   -> sections marked [COMMIT 3]
// =====================================================

const statusEl = document.getElementById('status');


// ---------- MAP ----------
const map = L.map('map').setView([10.5, 76.3], 8);

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19
}).addTo(map);

// OSM tiles sometimes gives 403 errors. Anyway for the below code to work,API key is required.
// L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png', {
//   attribution: '&copy; OpenStreetMap contributors &copy; CARTO', maxZoom: 19
// }).addTo(map);


// ---------- DATA ----------  [COMMIT 2]
// The restrictions now live in data/restrictions.json instead of this file.
// fetch() of a local file only works through a server (python -m http.server),
// not by double-clicking index.html.
let restrictions = [];
let dataError = null;

async function loadRestrictions() {
  const res = await fetch('data/restrictions.json');
  if (!res.ok) throw new Error('Could not load restrictions.json (HTTP ' + res.status + ')');
  restrictions = await res.json();

  restrictions.forEach(r => {
    L.circle([r.lat, r.lng], { radius: r.radius_m, color: 'orange', fillOpacity: 0.15 })
      .addTo(map)
      .bindPopup(r.name + "<br>" + r.notes + "<br>Status: " + r.status);
  });
}

// Start loading immediately. run() waits for this promise, so clicking
// the button before the data has arrived cannot give a wrong "no match".
const dataReady = loadRestrictions().catch(e => {
  dataError = e;
  statusEl.textContent = 'Error: ' + e.message;
});


// ---------- INPUT CHECKING ----------  [COMMIT 3]
// Accepts only plain decimal numbers, e.g. 11.2489 or -5.5
const DECIMAL = /^-?\d+(\.\d+)?$/;

function parseLatLng(text, label) {
  const parts = text.split(',').map(p => p.trim());

  if (parts.length !== 2 || !DECIMAL.test(parts[0]) || !DECIMAL.test(parts[1])) {
    throw new Error(
      label + ' must be decimal degrees like 11.2489,75.7839 ' +
      '(not degrees-minutes-seconds like 11°14\'56"). You typed: ' + text
    );
  }

  const lat = Number(parts[0]);
  const lng = Number(parts[1]);

  if (lat < -90 || lat > 90)   throw new Error(label + ': latitude must be between -90 and 90.');
  if (lng < -180 || lng > 180) throw new Error(label + ': longitude must be between -180 and 180.');

  return { lat, lng };
}


// ---------- ROUTING ----------
// (Changed in COMMIT 3: now takes {lat, lng} objects instead of raw text.)
async function getRoute(start, end) {
  // NOTE: OSRM wants lng,lat - reversed from what you type
  const url = `https://router.project-osrm.org/route/v1/driving/`
            + `${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Routing service error " + res.status);
  const data = await res.json();
  if (!data.routes || !data.routes.length) throw new Error("No route found");
  return data.routes[0].geometry.coordinates; // [lng, lat][]
}


// ---------- MATCHING LOGIC ----------
// (Known weakness: only checks the route's points, not the gaps between them.
//  This is fixed in Milestone 2.)
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat/2)**2
          + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Pure function - testable on its own in the console
function checkRoute(routeCoords, restrictions) {
  return routeCoords.map(([lng, lat]) => {
    const hit = restrictions.find(r => haversine(lat, lng, r.lat, r.lng) <= r.radius_m);
    return hit || null;   // null = clear
  });
}


// ---------- DRAW ----------
let drawnLayers = [];

function drawRoute(routeCoords, flags) {
  drawnLayers.forEach(l => map.removeLayer(l));
  drawnLayers = [];

  let current = [], currentFlag = flags[0];

  const flush = () => {
    if (current.length < 2) return;
    const line = L.polyline(current, {
      color: currentFlag ? 'red' : 'blue',
      weight: currentFlag ? 7 : 5
    }).addTo(map);
    if (currentFlag) line.bindPopup("⚠️ " + currentFlag.notes);   // [COMMIT 2] was .note
    drawnLayers.push(line);
  };

  routeCoords.forEach(([lng, lat], i) => {
    if (flags[i] !== currentFlag) {
      current.push([lat, lng]);   // overlap so segments connect
      flush();
      current = [];
      currentFlag = flags[i];
    }
    current.push([lat, lng]);
  });
  flush();

  map.fitBounds(L.polyline(routeCoords.map(([lng, lat]) => [lat, lng])).getBounds());
}


// ---------- GLUE ----------
async function run() {
  statusEl.textContent = "Loading...";
  try {
    // [COMMIT 3] check the input BEFORE calling the routing service
    const start = parseLatLng(document.getElementById('start').value, 'Start');
    const end   = parseLatLng(document.getElementById('end').value, 'End');

    // [COMMIT 2] wait for the restriction data
    await dataReady;
    if (dataError) throw dataError;

    const coords = await getRoute(start, end);
    const flags = checkRoute(coords, restrictions);
    drawRoute(coords, flags);

    const hits = [...new Set(flags.filter(Boolean).map(r => r.name))];
    statusEl.textContent = hits.length
      ? `⚠️ ${hits.length} restriction(s) on route: ${hits.join(', ')}`
      : `No match with the ${restrictions.length} restriction(s) in the database. This is not a safety guarantee.`;
  } catch (e) {
    statusEl.textContent = "Error: " + e.message;
    console.error(e);
  }
}

// Replaces the old onclick="run()" in the HTML
document.getElementById('go').addEventListener('click', run);
