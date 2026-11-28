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
    # Western Express Highway, northbound: Kalanagar (Bandra E) -> Jogeshwari (JVLR)
    "weh": [
        (19.0595, 72.8497),   # Kalanagar junction, Bandra East
        (19.0688, 72.8521),   # BKC connector
        (19.0790, 72.8543),   # Vakola / Santacruz
        (19.0885, 72.8551),   # Santacruz airport stretch
        (19.0985, 72.8556),   # Vile Parle (Hanuman Road) flyover
        (19.1080, 72.8562),   # Parle / Andheri boundary
        (19.1172, 72.8566),   # Andheri (Gundavali)
        (19.1268, 72.8578),   # Andheri East (Chakala)
        (19.1385, 72.8593),   # Jogeshwari - JVLR junction
    ],
    # Ambulance run: WEH northbound Kalanagar -> Andheri (exit for the hospital)
    "weh_amb": [
        (19.0595, 72.8497), (19.0688, 72.8521), (19.0790, 72.8543),
        (19.0885, 72.8551), (19.0985, 72.8556), (19.1080, 72.8562),
        (19.1172, 72.8566),
    ],
    # Andheri West (S.V. Road) -> Andheri Subway -> Andheri East
    "andheri_subway": [
        (19.1205, 72.8352),   # S.V. Road near Andheri West market
        (19.1199, 72.8398),
        (19.1196, 72.8436),
        (19.1194, 72.8466),   # Andheri Subway (low point, floods every monsoon)
        (19.1185, 72.8502),
        (19.1170, 72.8545),   # Andheri East, towards WEH
    ],
    # Eastern Express Highway, northbound: Wadala truck terminal -> Mulund check naka
    "eeh": [
        (19.0300, 72.8652),   # Wadala truck terminal (fleet depot)
        (19.0440, 72.8655),   # Sion
        (19.0610, 72.8890),   # Chunabhatti / Everard Nagar
        (19.0800, 72.9080),   # Ghatkopar (Ramabai Nagar)
        (19.1080, 72.9262),   # Vikhroli (fuel station)
        (19.1250, 72.9318),   # Kanjurmarg
        (19.1420, 72.9372),   # Bhandup
        (19.1740, 72.9561),   # Mulund check naka (truckers' dhaba)
    ],
}

# Hazards and stops are coordinates; the simulator snaps them onto the route.
HAZARDS = {
    "andheri_subway": ("andheri_subway", (19.1194, 72.8466), "Waterlogging at Andheri Subway"),
    "weh_vileparle": ("weh", (19.0985, 72.8556), "Waterlogging / potholes on WEH at Vile Parle"),
}

# Learn scenario: regular truck stops on the EEH and one unusual spot.
EEH_STOPS = {
    "Wadala depot": (19.0300, 72.8652),
    "Vikhroli fuel station": (19.1080, 72.9262),
    "Mulund check naka dhaba": (19.1740, 72.9561),
}
EEH_ODD_STOP = (19.1335, 72.9345)   # between Kanjurmarg and Bhandup: not a known stop

HOSPITAL = "Kokilaben Hospital, Andheri"


TRACED_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "routes_traced.json")


def _load():
    routes = {k: list(v) for k, v in WAYPOINTS.items()}
    try:
        with open(TRACED_FILE) as f:
            for name, pts in json.load(f).items():
                if name in routes and len(pts) >= 2:
                    routes[name] = [tuple(p) for p in pts]
    except (OSError, ValueError):
        pass        # no traced file yet: fall back to straight lines between waypoints
    return routes


ROUTES = _load()
