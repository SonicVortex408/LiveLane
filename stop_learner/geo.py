# GENERATED from common/geo.py by tools/sync_common.py - edit common/, not this copy
"""Small geo helpers shared by every LiveLane app (no dependencies)."""
import math

R = 6371000.0      # Earth radius, metres
CELL = 0.0015      # grid cell, ~165 m at Mumbai's latitude (used for zone ids)


def dist_m(a_lat, a_lon, b_lat, b_lon):
    """Great-circle distance in metres."""
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def bearing(a_lat, a_lon, b_lat, b_lon):
    """Initial bearing from a to b in degrees, 0 = north, 90 = east."""
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dl = math.radians(b_lon - a_lon)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def angle_diff(a, b):
    """Smallest difference between two headings, 0..180."""
    return abs((a - b + 180) % 360 - 180)


def cell(lat, lon):
    """Grid id such as '12745:48571'. Used only to name zones stably."""
    return f"{round(lat / CELL)}:{round(lon / CELL)}"


def centroid(points):
    """Mean of a list of (lat, lon)."""
    n = len(points)
    return sum(p[0] for p in points) / n, sum(p[1] for p in points) / n


def compass(deg):
    """8-point compass name for a bearing."""
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][int((deg % 360 + 22.5) // 45) % 8]
