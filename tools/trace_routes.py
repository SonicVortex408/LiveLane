"""Turn the simulator's hand-picked waypoints into road-following routes.

Run once on a machine with internet access (no API key needed):

    python tools/trace_routes.py

For each leg between two waypoints it asks a public OSRM router (OpenStreetMap
data) for the driving path, and writes simulator/routes_traced.json. If a leg
comes back as a big detour (e.g. a waypoint snapped to the wrong carriageway),
that leg keeps its straight line and the script tells you which one.
"""
import json
import math
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "simulator"))
from routes import TRACED_FILE, WAYPOINTS  # noqa: E402

SERVERS = ["https://router.project-osrm.org/route/v1/driving/",
           "https://routing.openstreetmap.de/routed-car/route/v1/driving/"]
MAX_DETOUR = 1.6          # road leg may be at most 1.6x the straight-line distance


def dist_m(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    h = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2)
    return 2 * 6371000 * math.asin(math.sqrt(h))


def osrm_leg(a, b):
    coords = f"{a[1]},{a[0]};{b[1]},{b[0]}"
    for base in SERVERS:
        url = base + coords + "?overview=full&geometries=geojson&continue_straight=true"
        req = urllib.request.Request(url, headers={"User-Agent": "livelane-route-tracer/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.load(r)
            if data.get("code") == "Ok":
                route = data["routes"][0]
                pts = [(round(lat, 6), round(lon, 6))
                       for lon, lat in route["geometry"]["coordinates"]]
                return pts, route["distance"]
        except Exception as ex:  # noqa: BLE001 - try the next server
            print(f"   {base.split('/')[2]}: {ex}")
        time.sleep(1)
    return None, None


def main():
    out = {}
    for name, wps in WAYPOINTS.items():
        print(f"{name}: {len(wps)} waypoints")
        pts = [wps[0]]
        for i, (a, b) in enumerate(zip(wps, wps[1:])):
            leg, road = osrm_leg(a, b)
            straight = dist_m(a, b)
            if leg and road <= MAX_DETOUR * straight + 150:
                pts += leg[1:] if dist_m(pts[-1], leg[0]) < 60 else leg
                print(f"   leg {i}: road {road:.0f} m vs straight {straight:.0f} m  ok")
            else:
                pts.append(b)
                why = "no route" if not leg else f"detour {road:.0f} m vs {straight:.0f} m"
                print(f"   leg {i}: {why} -> kept straight line (move waypoint {i + 1}?)")
            time.sleep(1)          # be polite to the free public server
        out[name] = {"waypoints": [list(w) for w in wps], "points": pts}
        print(f"   -> {len(pts)} points")
    with open(TRACED_FILE, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print("wrote", os.path.relpath(TRACED_FILE, ROOT))


if __name__ == "__main__":
    main()
