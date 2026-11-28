"""Mumbai road polylines for the LiveLane simulator.

Points are approximate positions along real roads, traced by hand from
OpenStreetMap. They are good enough for a city-scale demo; refine them by
right-clicking points on openstreetmap.org for a smoother animation.
All data produced from these routes is synthetic.
"""

ROUTES = {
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

# Hazards are placed on route vertices so every vehicle on that road passes them.
HAZARDS = {
    "andheri_subway": ("andheri_subway", 3, "Waterlogging at Andheri Subway"),
    "weh_vileparle": ("weh", 4, "Waterlogging / potholes on WEH at Vile Parle"),
}

# Learn scenario: regular truck stops (route vertex index) and one unusual spot.
EEH_STOPS = {0: "Wadala depot", 4: "Vikhroli fuel station", 7: "Mulund check naka dhaba"}
EEH_ODD_STOP = (5, 0.5)   # halfway Kanjurmarg -> Bhandup: not a known stop

HOSPITAL = "Kokilaben Hospital, Andheri"
