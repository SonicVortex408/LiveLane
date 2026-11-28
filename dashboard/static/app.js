// LiveLane dashboard: draws what the Condense engines publish. No detection here.
"use strict";

const map = L.map("map", { zoomControl: true, preferCanvas: false })
  .setView([19.105, 72.858], 13);     // western suburbs around Andheri; the EEH is a short pan east
// Basemaps: all free and keyless. Esri Dark Gray by default; falls back to darkened OSM if Esri fails.
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const esriAttr = 'Tiles &copy; <a href="https://www.esri.com">Esri</a> | &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const darkBase = L.layerGroup([
  L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16, attribution: esriAttr }),
  L.tileLayer(ESRI + "Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxZoom: 16 }),
]);
const satellite = L.layerGroup([
  L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19,
    attribution: 'Imagery &copy; <a href="https://www.esri.com">Esri</a>, Maxar, Earthstar Geographics' }),
  L.tileLayer(ESRI + "Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, opacity: 0.6 }),
]);
const osmDark = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "osm-dark",
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
const bases = { "Dark": darkBase, "Satellite": satellite, "Streets (OSM)": osmDark };
let baseName = "Dark";
try { baseName = localStorage.getItem("livelane-base") || "Dark"; } catch (e) { /* storage blocked */ }
(bases[baseName] || darkBase).addTo(map);
L.control.layers(bases, null, { position: "topright" }).addTo(map);
map.on("baselayerchange", (e) => { try { localStorage.setItem("livelane-base", e.name); } catch (er) { /* ignore */ } });
let esriErrors = 0;          // if Esri is unreachable, switch to OSM automatically
darkBase.eachLayer((l) => l.on("tileerror", () => {
  if (++esriErrors === 6 && map.hasLayer(darkBase)) { map.removeLayer(darkBase); osmDark.addTo(map); }
}));

const COLOR = { bubble: "#3b9eff", hazard: "#ff4d4f", learned: "#a78bfa" };
const KIND_LABEL = {
  AMBULANCE_APPROACH: "Ambulance approach", AMBULANCE_ROUTE_HAZARD: "Hazard on ambulance route",
  HAZARD_CREATED: "Hazard detected", HAZARD_AHEAD: "Hazard ahead",
  ZONE_LEARNED: "Zone learned", SUSPICIOUS_STOP: "Suspicious stop",
};
const $ = (id) => document.getElementById(id);
const vehicles = {};      // id -> {marker, data, seen, litUntil}
const zones = {};         // id -> {circle, data}
const byVehicle = {};     // id -> [alerts]
const stats = { warned: new Set(), hazards: 0, learned: 0, latSum: 0, latN: 0 };
let selected = null, voiceOn = false, alertTotal = 0;

// ---------- helpers ----------
const fmtTime = (ms) => new Date(ms).toLocaleTimeString("en-IN", { hour12: false });
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const latencyOf = (a) => (a.trigger_sent_at && a.processed_at) ? a.processed_at - a.trigger_sent_at : null;
function trim(list, n) { while (list.children.length > n) list.lastChild.remove(); }

function refreshCounters() {
  $("c-warned").textContent = stats.warned.size;
  $("c-hazards").textContent = stats.hazards;
  $("c-learned").textContent = stats.learned;
  $("c-latency").textContent = stats.latN ? Math.round(stats.latSum / stats.latN) + " ms" : "–";
  $("c-vehicles").textContent = Object.keys(vehicles).length;
  $("alert-count").textContent = alertTotal ? alertTotal + " total" : "";
}

// ---------- vehicles ----------
const ARROW = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 2 L20 21 L12 16.5 L4 21 Z"/></svg>';
function vehicleIcon(d) {
  const size = { ambulance: 30, truck: 24, bus: 24, car: 20, bike: 16 }[d.type] || 20;
  return L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div class="veh ${esc(d.type)}"><div class="halo"></div><div class="a">${ARROW}</div></div>` });
}
function onPosition(d) {
  let v = vehicles[d.vehicle_id];
  const now = performance.now();
  if (!v) {
    const marker = L.marker([d.lat, d.lon], { icon: vehicleIcon(d), zIndexOffset: d.type === "ambulance" ? 1000 : 0 })
      .addTo(map).on("click", () => openDriver(d.vehicle_id));
    marker.bindTooltip("", { direction: "top", offset: [0, -10] });
    v = vehicles[d.vehicle_id] = { marker, litUntil: 0, from: [d.lat, d.lon], to: [d.lat, d.lon],
      hFrom: d.heading_deg || 0, hTo: d.heading_deg || 0, t0: now, dur: 1, last: now };
  } else {
    // glide from wherever the marker is now to the new position over ~one update interval
    const cur = v.marker.getLatLng();
    v.from = [cur.lat, cur.lng]; v.to = [d.lat, d.lon];
    v.hFrom = v.hCur ?? v.hTo; v.hTo = d.heading_deg || 0;
    v.dur = Math.min(1500, Math.max(250, now - v.last)); v.t0 = now; v.last = now;
    if (map.distance(v.from, v.to) > 400) v.from = v.to;   // big jump (restart): don't slide across the city
  }
  v.data = d; v.seen = Date.now();
  v.marker.setTooltipContent(`<b>${esc(d.vehicle_id)}</b> · ${esc(d.type)} · ${Math.round(d.speed_kmph)} km/h`);
  paintVehicle(v);
  if (selected === d.vehicle_id) renderDriver();
}
function animate(now) {
  for (const v of Object.values(vehicles)) {
    const f = Math.min(1, (now - v.t0) / v.dur);
    if (f >= 1 && v.done) continue;
    v.done = f >= 1;
    v.marker.setLatLng([v.from[0] + (v.to[0] - v.from[0]) * f, v.from[1] + (v.to[1] - v.from[1]) * f]);
    const dh = ((v.hTo - v.hFrom + 540) % 360) - 180;        // shortest turn
    v.hCur = v.hFrom + dh * f;
    const el = v.el || (v.el = v.marker.getElement()?.querySelector(".a"));
    if (el) el.style.transform = `rotate(${v.hCur}deg)`;
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
function paintVehicle(v) {
  const el = v.marker.getElement()?.querySelector(".veh");
  if (!el) return;
  v.done = false;
  el.classList.toggle("siren", !!v.data.siren);
  el.classList.toggle("lit", Date.now() < v.litUntil);
  el.classList.toggle("sel", selected === v.data.vehicle_id);
}
setInterval(() => {                    // fade out lit markers; drop vehicles gone quiet
  const now = Date.now();
  for (const [id, v] of Object.entries(vehicles)) {
    if (now - v.seen > 15000) { v.marker.remove(); delete vehicles[id]; continue; }
    paintVehicle(v);
  }
  refreshCounters();
}, 1000);

// ---------- zones ----------
function onZone(d, live = true) {
  const z = zones[d.zone_id];
  if (d.action === "expired") {
    if (z) fadeOut(z.circle);
    delete zones[d.zone_id];
  } else if (!z) {
    const circle = L.circle([d.lat, d.lon], {
      radius: d.radius_m, color: COLOR[d.kind] || "#888", weight: 2,
      fillOpacity: d.kind === "bubble" ? 0.12 : 0.22, dashArray: d.kind === "learned" ? "4 4" : null,
    }).addTo(map);
    if (d.kind !== "bubble") {
      circle.bindTooltip(d.kind === "hazard" ? `⚠ Hazard · ${d.evidence} vehicles` : `◎ Learned stop · ${d.evidence} trucks`,
        { permanent: true, direction: "top", className: "zone-label", offset: [0, -8] });
    }
    zones[d.zone_id] = { circle, data: d };
    const born = live && d.action === "created";
    if (born && d.kind === "hazard") stats.hazards++;
    if (born && d.kind === "learned") stats.learned++;
    if (born && d.kind === "bubble") showBanner(`🚑 ${d.vehicle_id} siren on: moving geofence active`, "info");
  } else {
    z.data = d;
    z.circle.setLatLng([d.lat, d.lon]);
    if (d.kind === "hazard") z.circle.setTooltipContent(`⚠ Hazard · ${d.evidence} vehicles`);
  }
  if (live && (d.kind !== "bubble" || d.action !== "updated")) addLifecycle(d);
}
function fadeOut(layer) {
  let o = 1;
  const t = setInterval(() => {
    o -= 0.1;
    layer.setStyle({ opacity: o, fillOpacity: Math.max(0, o * 0.2) });
    if (o <= 0) { clearInterval(t); layer.remove(); }
  }, 80);
}
const listed = new Set();     // zones already shown in the lifecycle feed
function addLifecycle(d) {
  // Show births and deaths. A zone first seen via "updated" (dashboard opened late) is shown once as "active".
  if (d.action === "updated") {
    if (listed.has(d.zone_id)) return;
    d = { ...d, action: "active" };
  }
  if (d.action === "expired") listed.delete(d.zone_id); else listed.add(d.zone_id);
  const li = document.createElement("li");
  li.className = `${d.kind} ${d.action}`;
  const what = { bubble: "Ambulance bubble", hazard: "Hazard zone", learned: "Learned zone" }[d.kind] || d.kind;
  const why = d.reason ? ` · ${esc(d.reason)}` : d.evidence ? ` · evidence ${d.evidence}` : "";
  li.innerHTML = `<div class="k" style="color:${COLOR[d.kind]}">${esc(what)} ${esc(d.action)}</div>
    <div class="meta"><span>${esc(d.zone_id)}${why}</span><span>${fmtTime(d.received_at || Date.now())}</span></div>`;
  li.onclick = () => map.flyTo([d.lat, d.lon], 15);
  $("lifecycle").prepend(li); trim($("lifecycle"), 80);
}

// ---------- alerts ----------
function onAlert(a, live = true) {
  alertTotal++;
  const lat = latencyOf(a);
  if (lat !== null && lat >= 0 && lat < 60000) { stats.latSum += lat; stats.latN++; }
  if (a.vehicle_id && (a.kind === "AMBULANCE_APPROACH" || a.kind === "HAZARD_AHEAD")) stats.warned.add(a.vehicle_id);
  if (a.vehicle_id) {
    (byVehicle[a.vehicle_id] ||= []).unshift(a);
    byVehicle[a.vehicle_id].length = Math.min(byVehicle[a.vehicle_id].length, 20);
    const v = vehicles[a.vehicle_id];
    if (v && live) { v.litUntil = Date.now() + 10000; paintVehicle(v); }
  }
  const li = document.createElement("li");
  li.className = a.severity;
  const badge = lat !== null && lat >= 0
    ? `<span class="lat" title="time from the triggering position event to the engine's alert">⚡ ${lat} ms</span>` : "<span></span>";
  li.innerHTML = `<div class="k">${esc(KIND_LABEL[a.kind] || a.kind)}</div>
    <div class="m">${esc(a.message)}</div>
    <div class="meta"><span>${esc(a.vehicle_id || a.zone_id || "")} · ${fmtTime(a.received_at || Date.now())}</span>${badge}</div>`;
  li.onclick = () => { map.flyTo([a.lat, a.lon], 15); if (vehicles[a.vehicle_id]) openDriver(a.vehicle_id); };
  $("alerts").prepend(li); trim($("alerts"), 120);
  if (!live) return;
  if (a.kind === "AMBULANCE_ROUTE_HAZARD") showBanner("🚑⚠ " + a.message, "critical");
  if (a.kind === "HAZARD_CREATED") showBanner("⚠ " + a.message + (lat !== null ? ` (in ${lat} ms)` : ""), "warning");
  if (a.kind === "SUSPICIOUS_STOP") showBanner("🚚 " + a.message, "warning");
  if (selected && a.vehicle_id === selected) { renderDriver(); speak(a.message); }
  else if (!selected && (a.kind === "AMBULANCE_ROUTE_HAZARD" || a.kind === "HAZARD_CREATED" || a.kind === "SUSPICIOUS_STOP")) speak(a.message);
}
let bannerTimer;
function showBanner(text, level) {
  const b = $("banner");
  b.textContent = text;
  b.style.background = { critical: "var(--critical)", warning: "#b7791f", info: "#1f5fa8" }[level];
  b.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => (b.hidden = true), 6000);
}

// ---------- voice ----------
function speak(text) {
  if (!voiceOn || !("speechSynthesis" in window)) return;
  const say = text.replace(/ - /g, ". ").replace(/\bm\b/g, "metres").replace(/MH(\d\d)-/g, "M H $1 ");
  if (speechSynthesis.pending) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(say);
  u.lang = "en-IN"; u.rate = 1.05;
  speechSynthesis.speak(u);
}
$("voice").onclick = () => {
  voiceOn = !voiceOn;
  $("voice").textContent = voiceOn ? "🔊 Voice on" : "🔇 Voice off";
  if (voiceOn) speak("LiveLane voice alerts on");
};

// ---------- driver's-eye panel ----------
function openDriver(id) {
  const prev = selected; selected = id;
  if (vehicles[prev]) paintVehicle(vehicles[prev]);
  $("driver").hidden = false;
  renderDriver();
}
$("driver-close").onclick = () => { const p = selected; selected = null; $("driver").hidden = true; if (vehicles[p]) paintVehicle(vehicles[p]); };
function renderDriver() {
  const v = vehicles[selected];
  if (!v) return;
  const d = v.data;
  $("d-id").textContent = d.vehicle_id;
  $("d-meta").textContent = `${d.type}${d.siren ? " · siren on" : ""} · heading ${Math.round(d.heading_deg)}°`;
  $("d-speed").textContent = Math.round(d.speed_kmph);
  const list = byVehicle[selected] || [];
  const latest = list[0];
  const box = document.querySelector(".arrowbox");
  const recent = latest && (Date.now() - (latest.received_at || 0) < 30000);
  box.className = "arrowbox " + (recent ? latest.severity : "");
  if (recent && latest.target_bearing != null) {
    $("d-arrow").style.transform = `rotate(${latest.target_bearing - d.heading_deg}deg)`;
    $("d-arrow").textContent = "▲";
  } else {
    $("d-arrow").style.transform = "none";
    $("d-arrow").textContent = recent ? "!" : "▲";
  }
  $("d-msg").textContent = recent ? latest.message : "No alerts. Drive safe.";
  $("d-alerts").innerHTML = list.slice(0, 6).map((a) =>
    `<li class="${esc(a.severity)}"><div class="k">${esc(KIND_LABEL[a.kind] || a.kind)}</div><div class="m">${esc(a.message)}</div></li>`).join("");
}

// ---------- WebSocket ----------
function connect() {
  const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
  ws.onopen = () => { $("conn").className = "dot"; $("conn-text").textContent = "live"; };
  ws.onclose = () => { $("conn").className = "dot off"; $("conn-text").textContent = "reconnecting…"; setTimeout(connect, 2000); };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.topic === "batch") { msg.data.forEach(handle); return; }
    handle(msg);
  };
}
function handle({ topic, data, offline }) {
  {
    if (topic === "snapshot") {
      $("offline").hidden = !offline;
      for (const z of Object.values(zones)) z.circle.remove();
      for (const k of Object.keys(zones)) delete zones[k];
      $("alerts").innerHTML = ""; $("lifecycle").innerHTML = ""; alertTotal = 0;
      data.vehicles.forEach(onPosition);
      data.lifecycle.forEach((z) => addLifecycle(z));
      data.zones.forEach((z) => onZone({ ...z, action: "snapshot" }, false));
      data.alerts.forEach((a) => onAlert(a, false));
      const s = data.stats;
      stats.warned = new Set(data.warned_ids); stats.hazards = s.hazards; stats.learned = s.learned;
      stats.latSum = s.lat_sum; stats.latN = s.lat_n; alertTotal = s.alerts;
      refreshCounters();
      return;
    }
    if (topic === "vehicle-positions") onPosition(data);
    else if (topic === "zones") onZone(data);
    else if (topic === "alerts") onAlert(data);
  }
}
connect();
