"""Mumbai road routes for the LiveLane simulator.

WAYPOINTS are hand-picked points along real roads. Run
    python tools/trace_routes.py
once (on a machine with internet) to turn them into road-following
geometry from OpenStreetMap via the public OSRM router; the result is saved
in routes_traced.json next to this file and used automatically.
All data produced from these routes is synthetic.
"""
import json
import os

WAYPOINTS = {
    # Western Express Highway, northbound: Bandra (Kalanagar) -> Goregaon.
    # Few waypoints on purpose: the router follows the WEH between them. (Earlier hand-picked
    # points near Vile Parle sat inside the airport and produced straight lines over the runway.)
    "weh": [
        (19.0600, 72.8510),   # Bandra - Kalanagar junction
        (19.1170, 72.8559),   # Andheri (the router follows the WEH past Santacruz and the airport)
        (19.1360, 72.8590),   # Jogeshwari (JVLR)
        (19.1650, 72.8610),   # Goregaon
    ],
    # Ambulance run: WEH northbound Bandra -> Andheri (hospital exit)
    "weh_amb": [
        (19.0600, 72.8510), (19.1170, 72.8559),
    ],
    # S.V. Road (Andheri West) -> Andheri Subway -> Andheri East
    "andheri_subway": [
        (19.1199, 72.8398),   # S.V. Road, Andheri West
        (19.1196, 72.8436),
        (19.1190, 72.8470),   # Andheri Subway (floods every monsoon)
        (19.1185, 72.8502),
        (19.1170, 72.8545),   # Andheri East, towards the WEH
    ],
    # Eastern Express Highway, northbound: Sion -> Mulund check naka (Thane border)
    "eeh": [
        (19.0400, 72.8640),   # Sion
        (19.0610, 72.8890),   # Chunabhatti / Everard Nagar
        (19.0860, 72.9080),   # Ghatkopar (fuel pump)
        (19.1099, 72.9284),   # Vikhroli (truck depot, on-road point from a previous trace)
        (19.1740, 72.9561),   # Mulund
        (19.1880, 72.9610),   # Mulund check naka
    ],
}

# Hazards and stops are coordinates; the simulator snaps them onto the route.
HAZARDS = {
    "andheri_subway": ("andheri_subway", (19.1190, 72.8470), "Waterlogging at Andheri Subway"),
    "weh_vileparle": ("weh", (19.0970, 72.8550), "Waterlogging / potholes on WEH at Vile Parle"),
}

# Learn scenario: the truck fleet's regular stops on the EEH and one unusual spot.
EEH_STOPS = {
    "Vikhroli truck depot": (19.1100, 72.9280),
    "Ghatkopar fuel pump": (19.0860, 72.9080),
    "Mulund check naka": (19.1880, 72.9610),
}
EEH_ODD_STOP = (19.1420, 72.9372)   # Bhandup: not a known stop (the `learn` clip uses this one)
# Real-time scenarios rotate rogue stops over several unknown places on the EEH
EEH_ODD_STOPS = {
    "Bhandup": (19.1420, 72.9372),
    "Kanjurmarg": (19.1250, 72.9318),
    "Chunabhatti": (19.0610, 72.8890),
}

HOSPITAL = "Andheri"

TRACED_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "routes_traced.json")


def _load():
    routes = {k: list(v) for k, v in WAYPOINTS.items()}
    try:
        with open(TRACED_FILE) as f:
            for name, rec in json.load(f).items():
                # use a traced route only if it was traced from today's waypoints
                if (name in routes and isinstance(rec, dict)
                        and [tuple(p) for p in rec.get("waypoints", [])] == routes[name]
                        and len(rec.get("points", [])) >= 2):
                    routes[name] = [tuple(p) for p in rec["points"]]
    except (OSError, ValueError):
        pass        # no traced file yet: fall back to straight lines between waypoints
    return routes


ROUTES = _load()
