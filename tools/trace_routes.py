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


def bearing(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return int((math.degrees(math.atan2(x, y)) + 360) % 360)


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "livelane-route-tracer/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def osrm_leg(a, b):
    """Road path from a to b. Tries, in order: a route constrained to the direction of travel
    (keeps both ends on the correct carriageway of a divided highway), then a plain route."""
    coords = f"{a[1]},{a[0]};{b[1]},{b[0]}"
    br = bearing(a, b)
    attempts = [f"&bearings={br},60;{br},60&radiuses=150;150", ""]
    for base in SERVERS:
        for extra in attempts:
            url = base + coords + "?overview=full&geometries=geojson&continue_straight=true" + extra
            try:
                data = _get(url)
            except Exception as ex:  # noqa: BLE001 - try the next option
                print(f"   {base.split('/')[2]}: {ex}")
                time.sleep(1)
                continue
            if data.get("code") == "Ok":
                route = data["routes"][0]
                pts = [(round(lat, 6), round(lon, 6)) for lon, lat in route["geometry"]["coordinates"]]
                if route["distance"] <= MAX_DETOUR * dist_m(a, b) + 150:
                    return pts, route["distance"]
                print(f"   detour {route['distance']:.0f} m ({'with' if extra else 'without'} bearings), retrying")
            time.sleep(1)
    return None, None


CHECK_M = 450              # a whole-road route must pass this close to every intermediate waypoint


def osrm_whole(wps):
    """One route from the first to the last waypoint (direction-constrained at both ends).
    Accepted only if it passes within CHECK_M of every intermediate waypoint and isn't a detour."""
    a, b = wps[0], wps[-1]
    expected = sum(dist_m(p, q) for p, q in zip(wps, wps[1:]))
    b0, b1 = bearing(wps[0], wps[1]), bearing(wps[-2], wps[-1])
    for base in SERVERS:
        for extra in (f"&bearings={b0},60;{b1},60&radiuses=150;150", ""):
            url = (base + f"{a[1]},{a[0]};{b[1]},{b[0]}"
                   + "?overview=full&geometries=geojson&continue_straight=true" + extra)
            try:
                data = _get(url)
            except Exception as ex:  # noqa: BLE001
                print(f"   {base.split('/')[2]}: {ex}")
                time.sleep(1)
                continue
            time.sleep(1)
            if data.get("code") != "Ok":
                continue
            route = data["routes"][0]
            pts = [(round(lat, 6), round(lon, 6)) for lon, lat in route["geometry"]["coordinates"]]
            misses = [round(min(dist_m(w, p) for p in pts)) for w in wps[1:-1]]
            ok_near = all(m <= CHECK_M for m in misses)
            ok_len = route["distance"] <= 1.45 * expected + 300
            print(f"   whole route: {route['distance']:.0f} m (waypoint path {expected:.0f} m), "
                  f"misses {misses} m -> {'ok' if ok_near and ok_len else 'rejected'}")
            if ok_near and ok_len:
                return pts
    return None


def main():
    out = {}
    straight_legs = []
    for name, wps in WAYPOINTS.items():
        print(f"{name}: {len(wps)} waypoints")
        whole = osrm_whole(wps) if len(wps) > 2 else None
        if whole:
            out[name] = {"waypoints": [list(w) for w in wps], "points": whole}
            print(f"   -> {len(whole)} points (single road route)")
            continue
        pts = [wps[0]]
        for i, (a, b) in enumerate(zip(wps, wps[1:])):
            leg, road = osrm_leg(a, b)
            straight = dist_m(a, b)
            if leg:
                pts += leg[1:] if dist_m(pts[-1], leg[0]) < 60 else leg
                print(f"   leg {i}: road {road:.0f} m vs straight {straight:.0f} m  ok")
            else:
                pts.append(b)
                why = "no route" if not leg else f"detour {road:.0f} m vs {straight:.0f} m"
                print(f"   leg {i}: {why} -> kept straight line (move waypoint {i + 1}?)")
                straight_legs.append((name, i, round(straight)))
            time.sleep(1)          # be polite to the free public server
        out[name] = {"waypoints": [list(w) for w in wps], "points": pts}
        print(f"   -> {len(pts)} points")
    with open(TRACED_FILE, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print("wrote", os.path.relpath(TRACED_FILE, ROOT))
    if straight_legs:
        print("\nWARNING: these legs are straight lines (no road found):", straight_legs)
        print("Send this output to Claude: a waypoint needs moving.")
    else:
        print("\nAll routes follow roads.")


if __name__ == "__main__":
    main()
