// LiveLane dashboard: draws what the Condense engines publish. No detection here.
"use strict";

const map = L.map("map", { zoomControl: true, preferCanvas: false })
  .setView([19.105, 72.858], 13);     // western suburbs around Andheri; the EEH is a short pan east
// Standard OpenStreetMap tiles (free, no key); darkened with CSS (.leaflet-tile-pane).
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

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
function vehicleIcon(d) {
  return L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 9],
    html: `<div class="veh ${esc(d.type)}"><div class="a"></div></div>` });
}
function onPosition(d) {
  let v = vehicles[d.vehicle_id];
  if (!v) {
    const marker = L.marker([d.lat, d.lon], { icon: vehicleIcon(d), zIndexOffset: d.type === "ambulance" ? 1000 : 0 })
      .addTo(map).on("click", () => openDriver(d.vehicle_id));
    marker.bindTooltip("", { direction: "top", offset: [0, -8] });
    v = vehicles[d.vehicle_id] = { marker, litUntil: 0 };
  }
  v.data = d; v.seen = Date.now();
  v.marker.setLatLng([d.lat, d.lon]);
  v.marker.setTooltipContent(`<b>${esc(d.vehicle_id)}</b> · ${esc(d.type)} · ${Math.round(d.speed_kmph)} km/h`);
  paintVehicle(v);
  if (selected === d.vehicle_id) renderDriver();
}
function paintVehicle(v) {
  const el = v.marker.getElement()?.querySelector(".veh");
  if (!el) return;
  el.style.transform = `rotate(${v.data.heading_deg || 0}deg)`;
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
