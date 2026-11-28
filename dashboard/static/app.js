// LiveLane command centre.
// Draws what the Condense engines publish. Nothing here detects anything: every zone, alert,
// distance and latency shown comes from the Kafka topics (or is plain geometry on that data).
"use strict";

/* ================================================================== setup */
const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (RM) gsap.globalTimeline.timeScale(40);         // motion becomes effectively instant
gsap.defaults({ ease: "power3.out", duration: 0.5 });

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtTime = (ms) => (ms ? new Date(ms).toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" }) : "–");
const latencyOf = (a) => (a && a.trigger_sent_at && a.processed_at ? a.processed_at - a.trigger_sent_at : null);
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
const plate = (id) => String(id || "").replace(/^MH(\d\d)-([A-Z]+)-(\d+)$/, "MH $1 $2 $3");
function haversine(a, b) {
  const R = 6371000, p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180;
  const dp = p2 - p1, dl = (b[1] - a[1]) * Math.PI / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180, dl = (b[1] - a[1]) * Math.PI / 180;
  const x = Math.sin(dl) * Math.cos(p2), y = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Place names, only to label zones in the UI ("near Andheri Subway").
const PLACES = [
  ["Andheri Subway", 19.1190, 72.8470], ["WEH · Vile Parle", 19.0970, 72.8550], ["Vikhroli truck depot", 19.1100, 72.9280],
  ["Ghatkopar fuel pump", 19.0860, 72.9080], ["Mulund check naka", 19.1880, 72.9610], ["Bhandup", 19.1420, 72.9372],
  ["Andheri", 19.1170, 72.8560], ["Bandra · Kalanagar", 19.0600, 72.8510], ["Sion", 19.0400, 72.8640],
  ["Jogeshwari", 19.1360, 72.8590], ["Goregaon", 19.1650, 72.8610], ["Santacruz", 19.0790, 72.8543],
];
function placeNear(lat, lon) {
  let best = null, bd = 900;
  for (const [n, a, b] of PLACES) { const d = haversine([lat, lon], [a, b]); if (d < bd) { bd = d; best = n; } }
  return best || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}

const KIND = {
  AMBULANCE_APPROACH: "Ambulance approach", AMBULANCE_ROUTE_HAZARD: "Hazard on ambulance route",
  HAZARD_CREATED: "Hazard detected", HAZARD_AHEAD: "Hazard ahead",
  ZONE_LEARNED: "Zone learned", SUSPICIOUS_STOP: "Suspicious stop",
};
const ZONE_STYLE = {
  hazard: { color: "#FFB020", weight: 1.6, fillOpacity: 0.14 },
  learned: { color: "#A78BFA", weight: 1.6, fillOpacity: 0.12, dashArray: "5 5" },
  bubble: { color: "#38BDF8", weight: 1.2, fillOpacity: 0.07 },
};

/* ================================================================== map */
const map = L.map("map", { zoomControl: false, preferCanvas: false, zoomSnap: 0.25 }).setView([19.105, 72.858], 13);
L.control.zoom({ position: "bottomright" }).addTo(map);
map.createPane("routes").style.zIndex = 350;
map.createPane("hl").style.zIndex = 420;
map.createPane("rings").style.zIndex = 590;

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const esriAttr = 'Tiles &copy; <a href="https://www.esri.com">Esri</a> · &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const BASES = {
  Dark: L.layerGroup([
    L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: esriAttr }),
    L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16 }),
  ]),
  Satellite: L.layerGroup([
    L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" }),
    L.tileLayer(ESRI + "Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, opacity: 0.55 }),
  ]),
  Streets: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "osm-dark",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }),
};
let currentBase = null;
function setBase(name, persist = true) {
  if (!BASES[name]) name = "Dark";
  if (currentBase) map.removeLayer(BASES[currentBase]);
  BASES[name].addTo(map); currentBase = name;
  document.querySelectorAll("#basemaps button").forEach((b) => b.classList.toggle("on", b.dataset.base === name));
  if (persist) { try { localStorage.setItem("livelane-base", name); } catch (e) { /* storage blocked */ } }
}
let savedBase = "Dark";
try { savedBase = localStorage.getItem("livelane-base") || "Dark"; } catch (e) { /* storage blocked */ }
setBase(savedBase);
document.querySelectorAll("#basemaps button").forEach((b) => b.addEventListener("click", () => setBase(b.dataset.base)));
let esriErrors = 0;                                   // Esri unreachable -> fall back to OSM
BASES.Dark.eachLayer((l) => l.on("tileerror", () => { if (++esriErrors === 6 && currentBase === "Dark") setBase("Streets", false); }));

const layers = {
  routes: L.layerGroup().addTo(map), hazard: L.layerGroup().addTo(map), learned: L.layerGroup().addTo(map),
  bubble: L.layerGroup().addTo(map), vehicles: L.layerGroup().addTo(map),
};
const hlLayer = L.layerGroup().addTo(map);           // route emphasis + signature highlight
document.querySelectorAll("#layers input[data-layer]").forEach((cb) => cb.addEventListener("change", () => {
  const lg = layers[cb.dataset.layer];
  if (cb.checked) lg.addTo(map); else map.removeLayer(lg);
}));
layers.vehicles.on("add", () => Object.values(vehicles).forEach((v) => { v.el = v.vel = null; paintVehicle(v); }));

/* ================================================================== state */
const vehicles = {};      // id -> marker state (interpolation, element cache, last data)
const zones = {};         // id -> {circle, pin, data, born}
const byVehicle = {};     // id -> recent alerts (newest first)
const hazardFor = {};     // id -> latest HAZARD_AHEAD / AMBULANCE_ROUTE_HAZARD alert for that vehicle
const cleared = {};       // ambulance id -> Set of vehicles warned to make way
const routes = {};        // name -> {name, points}
const LAT_WINDOW = 50;      // average over the most recent alerts, so the KPI shows the pipeline as it is now
const stats = { warned: new Set(), hazards: 0, learned: 0, lats: [], alerts: 0 };
let selected = null, voiceOn = false, revealed = false, offline = null;

/* ================================================================== header: clock, network */
function tickClock() {
  const d = new Date();
  $("clock").textContent = d.toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" });
  $("date").textContent = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
tickClock(); setInterval(tickClock, 1000);

const net = { count: 0, lags: [], lastMsg: 0, rate: 0 };
function noteMessage(topic, d) {
  net.count++; net.lastMsg = Date.now();
  if (topic === "vehicle-positions" && d.sent_at && d.received_at) {
    net.lags.push(d.received_at - d.sent_at);
    if (net.lags.length > 200) net.lags.shift();
  }
}
setInterval(() => {
  net.rate = net.count; net.count = 0;
  const lags = net.lags.slice().sort((a, b) => a - b);
  const med = lags.length ? lags[Math.floor(lags.length / 2)] : null;
  const stalled = Date.now() - net.lastMsg > 5000;
  const state = !net.lastMsg ? "Waiting" : stalled ? "Stalled" : med !== null && med > 2000 ? "Degraded" : "Healthy";
  $("net-state").textContent = state;
  $("net-dot").className = "sdot " + (state === "Healthy" ? "" : state === "Degraded" ? "warn" : "off");
  $("net-rate").textContent = net.rate;
  $("net-lag").textContent = med === null ? "–" : `${Math.max(0, med)} ms`;
  net.lags = net.lags.slice(-60);
}, 1000);

/* ================================================================== KPIs */
const kpiShown = { warned: 0, hazards: 0, learned: 0, latency: 0, live: 0 };
const kpiEl = { warned: "k-warned", hazards: "k-hazards", learned: "k-learned", latency: "k-latency", live: "k-live" };
function setKpi(name, value, bump = false) {
  if (value === null || value === undefined) { if (name === "latency") $("k-latency").textContent = "–"; return; }
  if (!revealed) return;                              // the intro count-up shows the first values
  const obj = kpiShown, el = $(kpiEl[name]);
  if (Math.round(obj[name]) === Math.round(value)) return;
  gsap.to(obj, { [name]: value, duration: 0.8, ease: "power2.out", overwrite: "auto",
    onUpdate: () => { el.textContent = Math.round(obj[name]).toLocaleString("en-IN"); } });
  if (bump) { const card = el.closest(".kpi"); card.classList.remove("bump"); void card.offsetWidth; card.classList.add("bump"); }
}
function kpiValues() {
  return { warned: stats.warned.size, hazards: stats.hazards, learned: stats.learned,
    latency: stats.lats.length ? stats.lats.reduce((s, x) => s + x, 0) / stats.lats.length : null, live: Object.keys(vehicles).length };
}
function refreshKpis(bumpName) {
  const v = kpiValues();
  for (const k of Object.keys(v)) setKpi(k, v[k], k === bumpName);
}

/* ================================================================== routes */
fetch("api/routes").then((r) => r.json()).then((data) => {
  Object.assign(routes, data);
  for (const [name, r] of Object.entries(data)) {
    if (name === "weh_amb") continue;                 // same road as the WEH; used only for highlighting
    const pts = r.points;
    L.polyline(pts, { pane: "routes", color: "#38BDF8", weight: 6, opacity: 0.08, interactive: false }).addTo(layers.routes);
    L.polyline(pts, { pane: "routes", color: "#38BDF8", weight: 1.6, opacity: 0.55, className: "route-base" })
      .bindTooltip(r.name, { sticky: true, className: "zone-tip" }).addTo(layers.routes);
  }
}).catch(() => { /* dashboard deployed without the simulator folder: no road layer */ });

function nearestIndex(pts, p) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const dy = pts[i][0] - p[0], dx = (pts[i][1] - p[1]) * 0.945;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}
function subPath(routeName, from, to) {
  const r = routes[routeName];
  if (!r) return [from, to];
  const pts = r.points, i = nearestIndex(pts, from), j = nearestIndex(pts, to);
  const mid = i <= j ? pts.slice(i, j + 1) : pts.slice(j, i + 1).reverse();
  return [from, ...mid, to];
}
function drawOn(line, duration = 1.1) {
  const p = line.getElement && line.getElement();
  if (!p || !p.getTotalLength) return;
  const len = p.getTotalLength();
  p.style.strokeDasharray = `${len}`;
  gsap.fromTo(p, { strokeDashoffset: len }, { strokeDashoffset: 0, duration, ease: "power2.inOut",
    onComplete: () => { p.style.strokeDasharray = ""; p.style.strokeDashoffset = ""; } });
}

/* ================================================================== vehicles */
const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 2 L20 21 L12 16.5 L4 21 Z"/></svg>';
const SIZE = { ambulance: 30, truck: 24, bus: 24, car: 20, bike: 16 };
function vehicleIcon(d) {
  const s = SIZE[d.type] || 20;
  return L.divIcon({ className: "", iconSize: [s, s], iconAnchor: [s / 2, s / 2],
    html: `<div class="veh ${esc(d.type)}"><div class="halo"></div><div class="a">${ARROW}</div></div>` });
}
function els(v) {
  if (!v.el || !v.el.isConnected) {
    const root = v.marker.getElement();
    v.vel = root ? root.querySelector(".veh") : null;
    v.el = root ? root.querySelector(".a") : null;
  }
  return v;
}
function onPosition(d) {
  let v = vehicles[d.vehicle_id];
  const now = performance.now();
  if (!v) {
    const marker = L.marker([d.lat, d.lon], { icon: vehicleIcon(d), zIndexOffset: d.type === "ambulance" ? 1000 : 0, keyboard: false })
      .on("click", () => openDriver(d.vehicle_id, true));
    marker.bindTooltip("", { direction: "top", offset: [0, -12], className: "zone-tip" });
    marker.addTo(layers.vehicles);
    v = vehicles[d.vehicle_id] = { marker, litUntil: 0, from: [d.lat, d.lon], to: [d.lat, d.lon],
      hFrom: d.heading_deg || 0, hTo: d.heading_deg || 0, hCur: d.heading_deg || 0, t0: now, dur: 1, last: now };
    els(v);
    if (v.vel) {
      if (!revealed) gsap.set(v.vel, { scale: 0, opacity: 0 });
      else gsap.fromTo(v.vel, { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(2)" });
    }
  } else {
    const cur = v.marker.getLatLng();
    v.from = [cur.lat, cur.lng]; v.to = [d.lat, d.lon];
    v.hFrom = v.hCur; v.hTo = d.heading_deg || 0;
    v.dur = Math.min(1500, Math.max(250, now - v.last)); v.t0 = now; v.last = now;
    if (haversine(v.from, v.to) > 400) v.from = v.to;          // restart / teleport: no slide across the city
  }
  v.data = d; v.seen = Date.now(); v.done = false;
  v.marker.setTooltipContent(tipText(d));
  paintVehicle(v);
  if (selected === d.vehicle_id) renderDriver();
}
const tipText = (d) => `<b>${esc(d.vehicle_id)}</b> · ${esc(d.type)} · ${Math.round(d.speed_kmph)} km/h`;
function paintVehicle(v) {
  els(v);
  if (!v.vel) return;
  v.vel.classList.toggle("siren", !!v.data.siren);
  v.vel.classList.toggle("lit", Date.now() < v.litUntil);
  v.vel.classList.toggle("sel", selected === v.data.vehicle_id);
}
// One animation loop for every marker: glide between updates, turn along the shortest angle.
function frame(now) {
  for (const v of Object.values(vehicles)) {
    if (v.done) continue;
    const f = Math.min(1, (now - v.t0) / v.dur);
    v.done = f >= 1;
    const lat = v.from[0] + (v.to[0] - v.from[0]) * f, lon = v.from[1] + (v.to[1] - v.from[1]) * f;
    v.marker.setLatLng([lat, lon]);
    v.hCur = v.hFrom + ((((v.hTo - v.hFrom) % 360) + 540) % 360 - 180) * f;
    els(v);
    if (v.el) v.el.style.transform = `rotate(${v.hCur}deg)`;
    const bub = v.data.type === "ambulance" && zones["bub-" + v.data.vehicle_id];
    if (bub) bub.circle.setLatLng([lat, lon]);              // the bubble rides with the ambulance
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
function removeVehicle(id) {
  const v = vehicles[id];
  delete vehicles[id];
  els(v);
  if (v.vel && !RM) gsap.to(v.vel, { scale: 0, opacity: 0, duration: 0.4, onComplete: () => v.marker.remove() });
  else v.marker.remove();
  if (selected === id) closeDriver();
}

/* ================================================================== zones */
function zoneTitle(d) {
  if (d.kind === "bubble") return `Ambulance bubble · ${d.vehicle_id || d.zone_id.replace(/^bub-/, "")}`;
  return `${d.kind === "hazard" ? "Hazard zone" : "Learned stop"} · ${placeNear(d.lat, d.lon)}`;
}
function radar(lat, lon, cls, rings = 3) {
  if (RM) return;
  const m = L.marker([lat, lon], { pane: "rings", interactive: false, keyboard: false,
    icon: L.divIcon({ className: "", iconSize: [220, 220], iconAnchor: [110, 110],
      html: `<div style="position:relative;width:100%;height:100%">${'<div class="radar ' + cls + '" style="position:absolute;inset:0"></div>'.repeat(rings)}</div>` }) }).addTo(map);
  const rs = m.getElement().querySelectorAll(".radar");
  const tl = gsap.timeline({ onComplete: () => m.remove() });
  rs.forEach((r, i) => tl.fromTo(r, { scale: 0.08, opacity: 0.95 }, { scale: 1, opacity: 0, duration: 1.8, ease: "power2.out" }, i * 0.45));
}
function onZone(d, live) {
  const id = d.zone_id;
  let z = zones[id];
  if (d.action === "expired") {
    if (z) {
      delete zones[id];
      const o = { k: 1 }, base = ZONE_STYLE[d.kind] || ZONE_STYLE.hazard;
      gsap.to(o, { k: 0, duration: live ? 1.2 : 0.01, ease: "power2.in",
        onUpdate: () => z.circle.setStyle({ opacity: o.k, fillOpacity: base.fillOpacity * o.k }),
        onComplete: () => z.circle.remove() });
      if (z.pin) gsap.to(z.pin.getElement() || {}, { scale: 0, opacity: 0, duration: 0.5, onComplete: () => z.pin.remove() });
    }
    lifeExpire(d, live);
    return;
  }
  if (!z) {
    const style = ZONE_STYLE[d.kind] || ZONE_STYLE.hazard;
    const target = layers[d.kind] || layers.hazard;
    const circle = L.circle([d.lat, d.lon], { ...style, radius: d.radius_m, interactive: d.kind !== "bubble" }).addTo(target);
    let pin = null;
    if (d.kind !== "bubble") {
      pin = L.marker([d.lat, d.lon], { keyboard: false, icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13],
        html: `<div class="zpin ${d.kind}">${d.kind === "hazard" ? "!" : "◎"}</div>` }) }).addTo(target);
      pin.bindTooltip(zoneTitle(d), { direction: "top", offset: [0, -14], className: "zone-tip" });
      pin.on("click", () => map.flyTo([d.lat, d.lon], Math.max(map.getZoom(), 15.5), { duration: 0.9 }));
    }
    z = zones[id] = { circle, pin, data: d, born: d.ts };
    const born = live && d.action === "created";
    if (born) {
      const o = { r: 0 };
      gsap.to(o, { r: d.radius_m, duration: d.kind === "bubble" ? 0.6 : 1.1, ease: "expo.out", onUpdate: () => circle.setRadius(o.r) });
      if (pin && pin.getElement()) gsap.from(pin.getElement().firstChild, { scale: 0, duration: 0.6, ease: "back.out(3)", delay: 0.2 });
      if (d.kind !== "bubble") radar(d.lat, d.lon, d.kind);
      if (d.kind === "bubble") banner("accent", "Moving geofence", `${d.vehicle_id} siren on · 500 m bubble active`, null);
    }
    if (live && d.kind === "hazard") { stats.hazards++; refreshKpis("hazards"); }    // first sight of a zone counts once
    if (live && d.kind === "learned") { stats.learned++; refreshKpis("learned"); }
    lifeUpsert(d, live, born ? "created" : "active");
  } else {
    z.data = d;
    if (d.kind !== "bubble" || !vehicles[d.vehicle_id]) z.circle.setLatLng([d.lat, d.lon]);
    if (z.pin) z.pin.setTooltipContent(`${zoneTitle(d)} · evidence ${d.evidence}`);
    if (d.kind !== "bubble") lifeUpsert(d, live, "updated");
  }
}

/* ================================================================== zone lifecycle */
const lifeRows = {};          // zone_id -> active row
function lifeUpsert(d, live, how) {
  let row = lifeRows[d.zone_id];
  if (!row) {
    const li = document.createElement("li");
    li.className = `lz-row ${d.kind} active`;
    li.innerHTML = `<span class="node"></span><span class="ztitle"></span><span class="status active">${how === "created" && live ? "created" : "active"}</span><span class="zsub"></span>`;
    li.addEventListener("click", () => map.flyTo([d.lat, d.lon], Math.max(map.getZoom(), 15), { duration: 0.9 }));
    const firstHist = document.querySelector("#life .historical");
    $("life").insertBefore(li, firstHist);
    row = lifeRows[d.zone_id] = { li, born: d.ts, updates: 0, kind: d.kind, firstSeen: how };
    li.querySelector(".ztitle").textContent = zoneTitle(d);
    if (live) gsap.from(li, { opacity: 0, y: -10, duration: 0.45 });
    if (how === "created" && live) setTimeout(() => { const s = li.querySelector(".status"); if (s && li.classList.contains("active")) { s.textContent = "active"; } }, 4000);
  } else if (how === "updated") {
    row.updates++;
    const s = row.li.querySelector(".status");
    s.className = "status updated"; s.textContent = `updated ×${row.updates}`;
    if (live) gsap.fromTo(row.li, { backgroundColor: "rgba(56,189,248,.16)" }, { backgroundColor: "#192432", duration: 1.2, clearProps: "backgroundColor" });
  }
  const ev = d.evidence ? ` · evidence ${d.evidence}` : "";
  const when = row.firstSeen === "created" ? `born ${fmtTime(d.received_at || Date.now())}` : "seen active";
  row.li.querySelector(".zsub").textContent = `${d.zone_id}${ev} · ${when}${row.updates ? ` · last update ${fmtTime(d.received_at)}` : ""}`;
  row.bornAt = row.bornAt || d.received_at || Date.now();
  updateLifeMeta();
}
function lifeExpire(d, live) {
  const row = lifeRows[d.zone_id];
  if (!row) return;
  delete lifeRows[d.zone_id];
  const healed = (d.reason || "").startsWith("healed");
  const s = row.li.querySelector(".status");
  s.className = `status ${healed ? "healed" : "expired"}`;
  s.textContent = healed ? "healed" : "expired";
  const life = Math.max(0, (d.received_at || Date.now()) - row.bornAt);
  const mins = Math.floor(life / 60000), secs = Math.round((life % 60000) / 1000);
  row.li.querySelector(".zsub").textContent = `${d.zone_id} · ${d.reason || "expired"} · lived ${mins}m ${secs}s · ${fmtTime(d.received_at)}`;
  const move = () => {
    row.li.classList.remove("active"); row.li.classList.add("historical");
    row.li.remove();                                   // historical rows sit below the active ones, newest first
    $("life").insertBefore(row.li, document.querySelector("#life .historical"));
    trimList($("life"), 70, ".historical");
    updateLifeMeta();
  };
  if (live) gsap.timeline().to(row.li, { backgroundColor: healed ? "rgba(53,208,127,.16)" : "rgba(135,150,168,.12)", duration: 0.3 })
    .to(row.li, { opacity: 0, y: 8, duration: 0.35, delay: 1.2 }).add(move).to(row.li, { opacity: 1, y: 0, duration: 0.4, clearProps: "all" });
  else move();
}
function updateLifeMeta() {
  const active = Object.keys(lifeRows).length;
  $("life-meta").textContent = `${active} active`;
  $("life-empty").hidden = $("life").children.length > 0;
}
function trimList(list, max, selector) {
  const items = list.querySelectorAll(selector || "li");
  for (let i = max; i < items.length; i++) items[i].remove();
}

/* ================================================================== intelligence feed */
function addEvent(a, live) {
  const li = document.createElement("li");
  li.className = `ev ${a.severity}`;
  const lat = latencyOf(a);
  const latHtml = lat !== null && lat >= 0
    ? `<span class="lat ${lat > 1000 ? "slow" : ""}" title="Processing latency: triggering position event → engine alert">⚡ ${lat} ms</span>` : "";
  const who = a.vehicle_id ? `<span class="chip">${esc(a.vehicle_id)}</span>` : `<span class="chip">${esc(a.zone_id || "")}</span>`;
  li.innerHTML = `<span class="bar"></span>
    <div class="top"><span class="kind">${esc(KIND[a.kind] || a.kind)}</span><span class="time">${fmtTime(a.received_at)}</span></div>
    <div class="msg">${esc(a.message)}</div>
    <div class="meta">${who}${latHtml}</div>`;
  li.addEventListener("click", () => {
    if (a.vehicle_id && vehicles[a.vehicle_id]) openDriver(a.vehicle_id, true);
    else map.flyTo([a.lat, a.lon], Math.max(map.getZoom(), 15), { duration: 0.9 });
  });
  const feed = $("feed");
  feed.prepend(li);
  if (live) gsap.from(li, { height: 0, opacity: 0, paddingTop: 0, paddingBottom: 0, marginBottom: 0, x: 18, duration: 0.45, ease: "power2.out", clearProps: "all" });
  trimList(feed, 120);
  $("feed-empty").hidden = true;
}
document.querySelectorAll("#feed-filter button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#feed-filter button").forEach((x) => x.classList.toggle("on", x === b));
  $("feed").className = "list" + (b.dataset.f === "all" ? "" : " f-" + b.dataset.f);
}));

/* ================================================================== alerts */
function onAlert(a, live) {
  stats.alerts++;
  const lat = latencyOf(a);
  if (lat !== null && lat >= 0 && lat < 60000) { stats.lats.push(lat); if (stats.lats.length > LAT_WINDOW) stats.lats.shift(); }
  let bump = null;
  if (a.vehicle_id && (a.kind === "AMBULANCE_APPROACH" || a.kind === "HAZARD_AHEAD")) {
    if (!stats.warned.has(a.vehicle_id)) bump = "warned";
    stats.warned.add(a.vehicle_id);
  }
  if (a.kind === "AMBULANCE_APPROACH" && a.ambulance_id) (cleared[a.ambulance_id] ||= new Set()).add(a.vehicle_id);
  if (a.vehicle_id) {
    const list = (byVehicle[a.vehicle_id] ||= []);
    list.unshift(a); if (list.length > 20) list.length = 20;
    if (a.kind === "HAZARD_AHEAD" || a.kind === "AMBULANCE_ROUTE_HAZARD") hazardFor[a.vehicle_id] = a;
    const v = vehicles[a.vehicle_id];
    if (v && live) { v.litUntil = Date.now() + 10000; paintVehicle(v); }
  }
  addEvent(a, live);
  if (!live) return;
  refreshKpis(bump || "latency");
  if (a.kind === "AMBULANCE_ROUTE_HAZARD") signature(a);
  else if (a.kind === "HAZARD_CREATED") { banner("warning", "Hazard detected", `${a.message} · ${placeNear(a.lat, a.lon)}`, lat); speak(`Hazard detected near ${placeNear(a.lat, a.lon)}.`, "hc|" + a.zone_id); }
  else if (a.kind === "SUSPICIOUS_STOP") { markStop(a); banner("warning", "Suspicious stop", a.message, lat); speak(`Suspicious stop. ${spoken_id(a.vehicle_id)} stopped at an unknown location.`, "ss|" + a.vehicle_id); }
  else if (a.kind === "ZONE_LEARNED") banner("info", "Zone learned", `${a.message} · ${placeNear(a.lat, a.lon)}`, lat);
  if (selected && a.vehicle_id === selected) {
    renderDriver(true);
    if (a.kind !== "AMBULANCE_ROUTE_HAZARD") speak(a.message, `${a.kind}|${a.vehicle_id}|${a.zone_id || ""}`);
  }
}

/* where the stop learner reported a suspicious stop (marker clears after 15 min) */
function markStop(a) {
  const m = L.marker([a.lat, a.lon], { keyboard: false, icon: L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13],
    html: '<div class="zpin focus">?</div>' }) }).addTo(layers.learned);
  m.bindTooltip(`Suspicious stop · ${esc(a.vehicle_id)} · ${fmtTime(a.received_at)}`, { direction: "top", offset: [0, -14], className: "zone-tip" });
  if (m.getElement()) gsap.from(m.getElement().firstChild, { scale: 0, duration: 0.6, ease: "back.out(3)" });
  radar(a.lat, a.lon, "critical", 3);
  if ($("autofocus").checked) map.flyTo([a.lat, a.lon], Math.max(map.getZoom(), 14.5), { duration: 1.2 });
  setTimeout(() => m.remove(), 15 * 60000);
}

/* ================================================================== banner */
let bannerTimer = null;
function banner(level, kind, msg, lat) {
  const b = $("banner");
  b.className = "map-banner " + level;
  $("banner-kind").textContent = kind;
  $("banner-msg").textContent = msg;
  $("banner-lat").textContent = lat !== null && lat !== undefined && lat >= 0 ? `⚡ ${lat} ms` : "";
  const wasHidden = b.hidden;
  b.hidden = false;
  if (wasHidden) gsap.fromTo(b, { y: -16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45 });
  else gsap.fromTo(b, { scale: 0.98 }, { scale: 1, duration: 0.3 });
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => gsap.to(b, { y: -16, opacity: 0, duration: 0.35, onComplete: () => { b.hidden = true; } }),
    level === "critical" ? 9000 : 6000);
}

/* ================================================================== signature: ambulance x hazard */
let sig = null;
function clearSignature() {
  if (!sig) return;
  const s = sig; sig = null;
  clearTimeout(s.timer);
  for (const l of s.layers) {
    const el = l.getElement && l.getElement();
    if (el) gsap.to(el, { opacity: 0, duration: 0.6, onComplete: () => hlLayer.removeLayer(l) });
    else hlLayer.removeLayer(l);
  }
  if (s.pinEl) s.pinEl.classList.remove("focus");
}
function signature(a) {
  const amb = vehicles[a.vehicle_id], z = zones[a.zone_id];
  const lat = latencyOf(a);
  const hz = z ? [z.data.lat, z.data.lon] : [a.lat, a.lon];
  const ambPos = amb ? [amb.marker.getLatLng().lat, amb.marker.getLatLng().lng] : [a.lat, a.lon];
  clearSignature();
  sig = { layers: [] };
  // 1. highlight the hazard
  if (z && z.pin) { sig.pinEl = z.pin.getElement() && z.pin.getElement().firstChild; if (sig.pinEl) sig.pinEl.classList.add("focus"); }
  if (z) { const o = { w: 6 }; gsap.to(o, { w: 1.6, duration: 2.5, ease: "power2.out", onUpdate: () => z.circle.setStyle({ weight: o.w }) }); }
  radar(hz[0], hz[1], "critical", 4);
  // 2. highlight the ambulance's route up to the hazard
  const path = subPath(amb ? amb.data.route : null, ambPos, hz);
  const glow = L.polyline(path, { pane: "hl", color: "#FF4757", weight: 10, opacity: 0.18, interactive: false }).addTo(hlLayer);
  const line = L.polyline(path, { pane: "hl", color: "#FF4757", weight: 3.5, opacity: 0.95, interactive: false }).addTo(hlLayer);
  drawOn(glow, 1.3); drawOn(line, 1.3);
  // 3. the distance the bubble engine reported
  const tag = L.marker(hz, { pane: "rings", interactive: false, keyboard: false,
    icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="dist-wrap"><span class="dist-tag">${a.distance_m ?? "?"} m ahead${lat !== null ? ` · ⚡ ${lat} ms` : ""}</span></div>` }) }).addTo(hlLayer);
  if (tag.getElement()) gsap.from(tag.getElement().querySelector(".dist-tag"), { opacity: 0, y: 8, delay: 1.1, duration: 0.4 });
  sig.layers.push(glow, line, tag);
  // camera
  if ($("autofocus").checked) {
    map.flyToBounds(L.latLngBounds([ambPos, hz]).pad(0.5), { duration: 1.2, maxZoom: 15.5,
      paddingTopLeft: [230, 70], paddingBottomRight: [360, 50] });
  }
  // 4-5. driver's-eye panel + warning
  if (amb) openDriver(a.vehicle_id, false);
  banner("critical", "Hazard on ambulance route", a.message, lat);
  // 6. speak
  speak(`Ambulance ${spoken_id(a.vehicle_id)}. Hazard ${a.distance_m} metres ahead on route. Consider diverting.`, "arh|" + a.vehicle_id + "|" + a.zone_id);
  sig.timer = setTimeout(clearSignature, 25000);
}

/* ================================================================== driver's-eye panel */
let lastWarnId = null;
function openDriver(id, userAction) {
  const v = vehicles[id];
  if (!v) return;
  const prev = selected;
  selected = id;
  if (prev && vehicles[prev]) paintVehicle(vehicles[prev]);
  paintVehicle(v);
  const panel = $("driver");
  $("mapwrap").classList.add("drv");
  const opening = panel.hidden;
  panel.hidden = false;
  renderDriver(false);
  if (opening || prev !== id) {
    gsap.fromTo(panel, { x: 30, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5 });
    gsap.from(panel.querySelectorAll(".dp-head, .dp-row, .dp-hazard, .dp-warn, .dp-sub-title, #dp-alerts"),
      { opacity: 0, y: 8, stagger: 0.05, duration: 0.4, delay: 0.1 });
    lastWarnId = null;
  }
  if (userAction) {
    const ll = v.marker.getLatLng();
    map.flyTo(ll, Math.max(map.getZoom(), 15), { duration: 1.0 });
    emphasiseRoute(v);
  }
}
let routeHl = null;
function emphasiseRoute(v) {
  if (routeHl) { hlLayer.removeLayer(routeHl); routeHl = null; }
  const r = routes[v.data.route];
  if (!r) return;
  routeHl = L.polyline(r.points, { pane: "hl", color: "#38BDF8", weight: 4, opacity: 0.75, interactive: false }).addTo(hlLayer);
  drawOn(routeHl, 1.4);
}
function closeDriver() {
  const p = selected; selected = null;
  if (p && vehicles[p]) paintVehicle(vehicles[p]);
  if (routeHl) { hlLayer.removeLayer(routeHl); routeHl = null; }
  $("mapwrap").classList.remove("drv");
  gsap.to("#driver", { x: 30, opacity: 0, duration: 0.3, onComplete: () => { $("driver").hidden = true; } });
}
$("dp-close").addEventListener("click", closeDriver);
function renderDriver(flash) {
  const v = vehicles[selected];
  if (!v) return;
  const d = v.data, pos = [v.marker.getLatLng().lat, v.marker.getLatLng().lng];
  const isAmb = d.type === "ambulance";
  $("dp-plate").textContent = plate(d.vehicle_id);
  $("dp-type").textContent = isAmb ? "Ambulance · emergency vehicle" : d.type;
  $("dp-emergency").hidden = !(isAmb && d.siren);
  $("dp-speed").textContent = Math.round(d.speed_kmph);
  const h = d.heading_deg || 0;
  $("dp-heading").textContent = `${Math.round(h)}° ${compass(h)}`;
  gsap.to("#dp-needle", { rotation: `${h}_short`, svgOrigin: "40 40", duration: 0.6, overwrite: "auto" });
  $("dp-route").textContent = routes[d.route] ? routes[d.route].name : (d.route || "–");

  // upcoming hazard: the latest hazard alert the engines sent this vehicle, if that zone is still alive
  const ha = hazardFor[d.vehicle_id], box = $("dp-hazard");
  const hz = ha && zones[ha.zone_id];
  box.className = "dp-hazard";
  if (hz) {
    const zp = [hz.data.lat, hz.data.lon], dist = Math.round(haversine(pos, zp));
    const ahead = angleDiff(bearing(pos, zp), h) < 90;
    box.classList.add(ha.kind === "AMBULANCE_ROUTE_HAZARD" ? "crit" : "on");
    $("dp-hz-name").textContent = placeNear(zp[0], zp[1]);
    $("dp-hz-dist").textContent = ahead ? `${dist} m ahead` : `passed · ${dist} m`;
    const l = latencyOf(ha);
    $("dp-hz-sub").textContent = `${ha.zone_id} · flagged ${fmtTime(ha.received_at)} at ${ha.distance_m} m${l !== null ? ` · ⚡ ${l} ms` : ""}`;
  } else {
    $("dp-hz-name").textContent = "None active";
    $("dp-hz-dist").textContent = "";
    $("dp-hz-sub").textContent = ha ? `Last flagged hazard (${ha.zone_id}) has cleared.` : "The engines haven't flagged a hazard on this vehicle's path.";
  }

  // warning card: the newest alert in the last 60 s
  const list = byVehicle[d.vehicle_id] || [];
  const recent = list.filter((a) => Date.now() - (a.received_at || 0) < 120000);
  const w = recent[0], warn = $("dp-warn");
  if (w && Date.now() - w.received_at < 60000) {
    warn.className = `dp-warn ${w.severity}`;
    $("dp-msg").textContent = w.message;
    const l = latencyOf(w);
    $("dp-meta").textContent = `${KIND[w.kind] || w.kind} · ${fmtTime(w.received_at)}${l !== null ? ` · ⚡ ${l} ms` : ""}`;
    const tb = w.target_bearing;
    gsap.to("#dp-arrow svg", { rotation: tb !== undefined && tb !== null ? `${tb - h}_short` : 0, duration: 0.5, overwrite: "auto" });
    if (flash && w.alert_id !== lastWarnId) gsap.fromTo(warn, { scale: 0.96 }, { scale: 1, duration: 0.5, ease: "back.out(3)" });
    lastWarnId = w.alert_id;
  } else {
    warn.className = "dp-warn";
    const n = isAmb && cleared[d.vehicle_id] ? cleared[d.vehicle_id].size : 0;
    $("dp-msg").textContent = isAmb && d.siren ? `Clearing traffic: ${n} vehicle${n === 1 ? "" : "s"} warned` : "No active warnings";
    $("dp-meta").textContent = isAmb && d.siren ? "bubble engine · AMBULANCE_APPROACH" : "";
    gsap.set("#dp-arrow svg", { rotation: 0 });
  }
  $("dp-count").textContent = recent.length ? `(${recent.length})` : "";
  $("dp-alerts").innerHTML = recent.slice(0, 5).map((a) =>
    `<li class="${esc(a.severity)}"><span class="t">${fmtTime(a.received_at)}</span>${esc(KIND[a.kind] || a.kind)}<br><span style="color:var(--muted)">${esc(a.message)}</span></li>`).join("")
    || `<li style="color:var(--dim)">Nothing in the last 2 minutes.</li>`;
  $("dp-last").textContent = list[0] ? `${fmtTime(list[0].received_at)} · ${KIND[list[0].kind] || list[0].kind}` : `position ${fmtTime(d.received_at)}`;
}

/* ================================================================== voice */
const spokenAt = new Map();
const spoken_id = (id) => String(id || "").replace(/^MH(\d\d)-([A-Z]+)-(\d+)$/, "M H $1 $2 $3");
function speak(text, key) {
  if (!voiceOn || !("speechSynthesis" in window)) return;
  const now = Date.now();
  if (key) { if (now - (spokenAt.get(key) || 0) < 45000) return; spokenAt.set(key, now); }
  const say = text.replace(/ - /g, ". ").replace(/(\d+) m\b/g, "$1 metres").replace(/MH(\d\d)-([A-Z]+)-(\d+)/g, "M H $1 $2 $3");
  if (speechSynthesis.pending) speechSynthesis.cancel();      // never build up a backlog
  const u = new SpeechSynthesisUtterance(say);
  u.lang = "en-IN"; u.rate = 1.05;
  speechSynthesis.speak(u);
}
$("voice").addEventListener("click", () => {
  voiceOn = !voiceOn;
  $("voice").setAttribute("aria-pressed", String(voiceOn));
  $("voice").querySelector("span").textContent = voiceOn ? "Voice on" : "Voice off";
  if (voiceOn) speak("LiveLane voice warnings on.");
});

/* ================================================================== housekeeping (1 Hz) */
setInterval(() => {
  const now = Date.now();
  for (const [id, v] of Object.entries(vehicles)) {
    if (now - v.seen > 15000) { removeVehicle(id); continue; }
    if (v.vel && v.vel.classList.contains("lit") !== now < v.litUntil) paintVehicle(v);
  }
  if (revealed) setKpi("live", Object.keys(vehicles).length);
  if (selected) renderDriver(false);
}, 1000);

/* ================================================================== intro */
gsap.set("#boot .lg-ring, #boot .lg-core", { transformOrigin: "50% 50%" });
const bootTl = gsap.timeline()
  .from("#boot .lg-ring", { scale: 0, opacity: 0, stagger: 0.12, duration: 0.7 })
  .from("#boot .lg-lane", { scaleY: 0, transformOrigin: "50% 100%", duration: 0.4 }, "-=.35")
  .from("#boot .lg-core", { scale: 0, duration: 0.45, ease: "back.out(2.5)" }, "-=.25")
  .from(".boot-word", { opacity: 0, letterSpacing: "1.1em", duration: 0.7, ease: "power2.out" }, "-=.3")
  .to(".boot-line span", { scaleX: 0.65, duration: 1.4, ease: "power1.inOut" }, "-=.2");

function reveal() {
  if (revealed) return;
  revealed = true;
  $("boot-status").textContent = "Stream connected";
  bootTl.progress(1);
  const shown = { ...kpiShown };
  const target = kpiValues();
  const tl = gsap.timeline();
  tl.to(".boot-line span", { scaleX: 1, duration: 0.3 })
    .to("#boot", { opacity: 0, duration: 0.45, onComplete: () => $("boot").remove() })
    .set("#app", { visibility: "visible" }, "<")
    .from("#hdr", { y: -18, opacity: 0, duration: 0.6 }, "<")
    .from("#hdr .lg-ring", { scale: 0, transformOrigin: "50% 50%", stagger: 0.1, duration: 0.6 }, "<0.1")
    .from(".kpi", { y: 14, opacity: 0, stagger: 0.06, duration: 0.5 }, "-=.35")
    .fromTo("#mapwrap", { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: 0.9, ease: "power3.inOut", clearProps: "clipPath" }, "-=.35")
    .from("#side .panel", { x: 28, opacity: 0, stagger: 0.1, duration: 0.6, clearProps: "transform,opacity" }, "-=.65")
    .from("#layers, #legend", { opacity: 0, y: 8, stagger: 0.08, duration: 0.4 }, "-=.3")
    .add(() => {
      map.invalidateSize();
      const vs = Object.values(vehicles).map((v) => els(v).vel).filter(Boolean);
      if (vs.length) gsap.to(vs, { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(2)", stagger: { each: 0.012, from: "random" } });
      for (const k of Object.keys(target)) {
        if (target[k] === null) continue;
        const el = $(kpiEl[k]);
        gsap.fromTo(shown, { [k]: 0 }, { [k]: target[k], duration: 1.4, ease: "power2.out",
          onUpdate: () => { el.textContent = Math.round(shown[k]).toLocaleString("en-IN"); },
          onComplete: () => { kpiShown[k] = target[k]; } });
      }
    }, "-=.4");
}
setTimeout(reveal, 4000);                             // never trap the user on the boot screen

/* ================================================================== WebSocket */
function handle({ topic, data }) {
  if (topic === "vehicle-positions") { noteMessage(topic, data); onPosition(data); }
  else if (topic === "zones") { noteMessage(topic, data); onZone(data, true); }
  else if (topic === "alerts") { noteMessage(topic, data); onAlert(data, true); }
}
function applySnapshot(s, off) {
  offline = off;
  $("offline").hidden = !off;
  // reset what the snapshot replaces
  for (const z of Object.values(zones)) { z.circle.remove(); if (z.pin) z.pin.remove(); }
  for (const k of Object.keys(zones)) delete zones[k];
  for (const k of Object.keys(lifeRows)) delete lifeRows[k];
  $("feed").innerHTML = ""; $("life").innerHTML = "";
  s.vehicles.forEach(onPosition);
  s.lifecycle.forEach((z) => { if (z.action === "created") lifeUpsert(z, false, "created"); else if (z.action === "expired") lifeExpire(z, false); });
  s.zones.forEach((z) => onZone(z, false));
  s.alerts.forEach((a) => onAlert(a, false));
  const st = s.stats;
  stats.warned = new Set(s.warned_ids); stats.hazards = st.hazards; stats.learned = st.learned;
  stats.lats = (st.latencies || []).slice(-LAT_WINDOW); stats.alerts = st.alerts;
  $("feed-empty").hidden = $("feed").children.length > 0;
  updateLifeMeta();
  if (revealed) refreshKpis(); else setTimeout(reveal, Math.max(0, 1900 - performance.now()));   // let the intro play
}
let ws = null;
function connect() {
  ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onopen = () => {
    $("conn-dot").className = "sdot"; $("conn-text").textContent = "Live";
    $("conn-sub").textContent = "WebSocket · 4 updates/s";
    $("boot-status") && ($("boot-status").textContent = "Receiving snapshot…");
  };
  ws.onclose = () => {
    $("conn-dot").className = "sdot off"; $("conn-text").textContent = "Reconnecting";
    $("conn-sub").textContent = "retrying in 2 s";
    setTimeout(connect, 2000);
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.topic === "snapshot") { applySnapshot(msg.data, msg.offline); return; }
    if (msg.topic === "batch") { msg.data.forEach(handle); return; }
    handle(msg);
  };
}
connect();
window.addEventListener("beforeunload", () => { if (ws) { ws.onclose = null; ws.close(); } });

// exposed for debugging in the browser console
window.livelane = { map, vehicles, zones, stats };
