"""LiveLane dashboard backend: Kafka topics -> WebSocket -> browser.

It only DISPLAYS results. All detection runs in the Condense apps.

    cd dashboard && uvicorn app:app --port 8000

Set LIVELANE_OFFLINE=monsoon (or any scenario) to preview the UI without
Kafka: the simulator and engines then run inside this process, and the page
shows an "offline preview" banner. Never use that mode for the demo video.
"""
import asyncio
import json
import os
import sys
import threading
import time
from collections import Counter, deque

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kafka_util import PREFIX, T_ALERTS, T_CRITICAL, T_POS, T_ZONES, now_ms  # noqa: E402

OFFLINE = os.environ.get("LIVELANE_OFFLINE", "").strip()
SHORT = {T_POS: "vehicle-positions", T_ZONES: "zones", T_ALERTS: "alerts",
         T_CRITICAL: "alerts-critical"}

app = FastAPI(title="LiveLane dashboard")
clients: set = set()
loop = None
FLUSH_EVERY = 0.25          # seconds: the browser gets at most 4 updates per second
pending_lock = threading.Lock()
pending_pos = {}            # vehicle_id -> latest position (older ones are dropped)
pending_other = []          # zones and alerts, in order


class State:
    """Latest picture of the city, so a freshly opened page is not empty."""

    def __init__(self):
        self.lock = threading.Lock()
        self.vehicles, self.zones = {}, {}
        self.alerts = deque(maxlen=200)
        self.lifecycle = deque(maxlen=200)
        self.seen_alerts = deque(maxlen=2000)
        self.counts = Counter()
        self.warned = set()
        self.latencies = deque(maxlen=50)      # rolling window: the KPI reflects the pipeline now

    def apply(self, topic, d):
        """Update state; return False for duplicates that should not be sent."""
        with self.lock:
            if topic == "vehicle-positions":
                self.vehicles[d["vehicle_id"]] = d
            elif topic == "zones":
                zid = d["zone_id"]
                if d.get("action") == "expired":
                    self.zones.pop(zid, None)
                else:
                    # count each zone once: at its birth, or the first time we see it alive
                    if zid not in self.zones and d.get("kind") != "bubble":
                        self.counts["zones_" + d.get("kind", "")] += 1
                    self.zones[zid] = d
                if d.get("kind") != "bubble" or d.get("action") != "updated":
                    self.lifecycle.appendleft(d)
            else:
                if d.get("alert_id") in self.seen_alerts:
                    return False             # same alert from _alerts and _alerts-critical
                self.seen_alerts.append(d.get("alert_id"))
                self.alerts.appendleft(d)
                self.counts["alerts"] += 1
                self.counts["kind_" + d.get("kind", "")] += 1
                if d.get("vehicle_id") and d["kind"] in ("AMBULANCE_APPROACH", "HAZARD_AHEAD"):
                    self.warned.add(d["vehicle_id"])
                if d.get("trigger_sent_at") and d.get("processed_at"):
                    self.latencies.append(d["processed_at"] - d["trigger_sent_at"])
            return True

    def snapshot(self):
        with self.lock:
            # freshness by wall-clock arrival, not simulation time: the 60x learn scenario
            # pushes event time hours ahead, which would hide real-time vehicles after a switch
            wall = now_ms()
            self.vehicles = {k: v for k, v in self.vehicles.items()
                             if wall - v.get("received_at", wall) < 30_000}
            fresh = self.vehicles
            lat = list(self.latencies)
            stats = {"warned": len(self.warned), "alerts": self.counts["alerts"],
                     "hazards": self.counts["zones_hazard"],
                     "learned": self.counts["zones_learned"],
                     "lat_sum": sum(lat), "lat_n": len(lat), "latencies": lat}
            return {"vehicles": list(fresh.values()), "zones": list(self.zones.values()),
                    "stats": stats, "warned_ids": sorted(self.warned),
                    "alerts": list(self.alerts)[:60][::-1],
                    "lifecycle": list(self.lifecycle)[:60][::-1]}


state = State()


async def broadcast(msg):
    data = json.dumps(msg, separators=(",", ":"))
    for ws in list(clients):
        try:
            await ws.send_text(data)
        except Exception:  # noqa: BLE001
            clients.discard(ws)


def publish(topic, data):
    data["received_at"] = now_ms()
    if not state.apply(topic, data):
        return
    with pending_lock:
        if topic == "vehicle-positions":
            pending_pos[data["vehicle_id"]] = data
        else:
            pending_other.append({"topic": topic, "data": data})
            del pending_other[:-500]          # never let a backlog flood the browser


async def flusher():
    while True:
        await asyncio.sleep(FLUSH_EVERY)
        with pending_lock:
            items = [{"topic": "vehicle-positions", "data": d} for d in pending_pos.values()]
            items += pending_other
            pending_pos.clear()
            pending_other.clear()
        if items and clients:
            await broadcast({"topic": "batch", "data": items})


def kafka_pump():
    from kafka_util import consumer, stream
    while True:
        try:
            c = consumer("dashboard", [T_POS, T_ZONES, T_ALERTS, T_CRITICAL])
            for topic, ev in stream(c):
                short = SHORT.get(topic, topic.replace(PREFIX, ""))
                publish("alerts" if short == "alerts-critical" else short, ev)
        except Exception as ex:  # noqa: BLE001 - reconnect forever
            print("dashboard consumer error, retrying:", ex, flush=True)
            time.sleep(3)


def offline_pump(scenario):
    sys.path.insert(0, os.path.join(HERE, "..", "tools"))
    from offline import OfflinePipeline
    speed = float(os.environ.get("SPEED_UP", "60" if scenario == "learn" else "1"))
    pl = OfflinePipeline(scenario, start=time.time())
    while True:
        for topic, obj in pl.tick(speed):
            publish(SHORT[topic], obj)
        time.sleep(1)


@app.on_event("startup")
async def start():
    global loop
    loop = asyncio.get_running_loop()
    asyncio.create_task(flusher())
    target, args = (offline_pump, (OFFLINE,)) if OFFLINE else (kafka_pump, ())
    threading.Thread(target=target, args=args, daemon=True).start()


ROUTE_NAMES = {"weh": "Western Express Highway", "weh_amb": "WEH ambulance corridor",
               "andheri_subway": "Andheri Subway road", "eeh": "Eastern Express Highway"}


@app.get("/api/routes")
async def api_routes():
    """Road geometry the simulator drives on (display only: route highlighting on the map)."""
    try:
        import importlib.util
        spec = importlib.util.spec_from_file_location(
            "sim_routes", os.path.join(HERE, "..", "simulator", "routes.py"))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return {k: {"name": ROUTE_NAMES.get(k, k), "points": v} for k, v in mod.ROUTES.items()}
    except Exception as ex:  # noqa: BLE001 - dashboard deployed without the simulator folder
        print("routes unavailable:", ex, flush=True)
        return {}


@app.get("/api/info")
async def info():
    return {"offline": OFFLINE or None, "prefix": PREFIX}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    await ws.send_text(json.dumps({"topic": "snapshot", "data": state.snapshot(),
                                   "offline": OFFLINE or None}))
    clients.add(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        clients.discard(ws)


app.mount("/", StaticFiles(directory=os.path.join(HERE, "static"), html=True), name="static")
