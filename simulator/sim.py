"""Synthetic Mumbai traffic for LiveLane. Pure logic (no Kafka) so it can be tested.

Vehicles drive back and forth along real road polylines. Scenarios script the
"interesting" moments: waterlogging that makes vehicles brake hard, an
ambulance run with its siren on, and a truck fleet with regular stops plus
recurring rogue stops. Everything repeats so it can run unattended on Condense.
`all` runs every road in real time; `learn` runs the truck fleet alone at 60x.
"""
import math
import random
import zlib

from geo import bearing, dist_m
from routes import EEH_ODD_STOP, EEH_ODD_STOPS, EEH_STOPS, HAZARDS, ROUTES

BRAKE_RADIUS_M = 40          # vehicles slam the brakes this close to a hazard


class Path:
    """A polyline driven out and back: position p in [0, 2L)."""

    def __init__(self, pts):
        self.pts = pts
        self.legs = [dist_m(*a, *b) for a, b in zip(pts, pts[1:])]
        self.cum = [0.0]
        for leg in self.legs:
            self.cum.append(self.cum[-1] + leg)
        self.L = self.cum[-1]

    def at_distance(self, s):
        """(lat, lon, forward heading) at distance s along the polyline."""
        s = max(0.0, min(self.L, s))
        for i, leg in enumerate(self.legs):
            if s <= self.cum[i + 1] or i == len(self.legs) - 1:
                a, b = self.pts[i], self.pts[i + 1]
                f = 0.0 if leg == 0 else (s - self.cum[i]) / leg
                return (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f,
                        bearing(*a, *b))
        return (*self.pts[-1], 0.0)

    def at(self, p):
        p %= 2 * self.L
        if p <= self.L:
            return self.at_distance(p)
        lat, lon, h = self.at_distance(2 * self.L - p)
        return lat, lon, (h + 180) % 360

    def project(self, lat, lon):
        """Route distance of the point on the polyline nearest to (lat, lon)."""
        best, best_s = float("inf"), 0.0
        k = math.cos(math.radians(lat))
        for i, (a, b) in enumerate(zip(self.pts, self.pts[1:])):
            ax, ay = (a[1] - lon) * k, a[0] - lat
            bx, by = (b[1] - lon) * k, b[0] - lat
            dx, dy = bx - ax, by - ay
            seg = dx * dx + dy * dy
            f = 0.0 if seg == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg))
            d = (ax + f * dx) ** 2 + (ay + f * dy) ** 2
            if d < best:
                best, best_s = d, self.cum[i] + f * self.legs[i]
        return best_s

    def snap(self, lat, lon):
        lat2, lon2, _ = self.at_distance(self.project(lat, lon))
        return lat2, lon2

    def both_ways(self, s):
        """Path positions where the vehicle is at route distance s."""
        return sorted({s % (2 * self.L), (2 * self.L - s) % (2 * self.L)})


class Vehicle:
    def __init__(self, vid, vtype, route, speed, offset_m=0.0, siren=False,
                 one_way=False):
        self.id, self.type, self.route = vid, vtype, route
        self.path = Path(ROUTES[route])
        self.base, self.speed = speed, speed
        self.p = offset_m % (2 * self.path.L)
        self.siren, self.one_way = siren, one_way
        self.pause_until = 0.0
        self.stops = []           # path positions where it pauses
        self.stop_minutes = 0.0
        self.extra_stop = None    # (path position, minutes): a one-off stop
        self.active = True        # False = not on the road (sends nothing)
        self.jitter = random.Random(zlib.crc32(vid.encode()))   # stable across runs (hash() is not)

    def _advance(self, dist, now):
        """Move along the path, pausing at the first stop crossed."""
        old, new = self.p, self.p + dist
        if self.extra_stop:
            pos, minutes = self.extra_stop
            for cand in (pos, pos + 2 * self.path.L):
                if old < cand <= new:
                    self.p, self.extra_stop = pos, None
                    self.pause_until = now + minutes * 60
                    return
        for s in self.stops:
            for cand in (s, s + 2 * self.path.L):
                if old < cand <= new:
                    self.p = cand % (2 * self.path.L)
                    self.pause_until = now + self.stop_minutes * 60
                    return
        self.p = new % (2 * self.path.L)

    def step(self, dt, now, hazards):
        old = self.speed
        lat, lon, _ = self.path.at(self.p)
        if now < self.pause_until:
            self.speed = 0.0
        elif self.one_way and self.p >= self.path.L:
            self.speed = 0.0                                   # arrived
        elif any(dist_m(lat, lon, *h) < BRAKE_RADIUS_M for h in hazards):
            self.speed = max(8.0, self.base * 0.25)            # harsh brake
        else:
            self.speed = min(self.base, self.speed + 8 * dt) * self.jitter.uniform(.97, 1.03)
        if self.speed > 0:
            dist = self.speed / 3.6 * dt
            if self.one_way:
                self.p = min(self.path.L, self.p + dist)
            else:
                self._advance(dist, now)
        accel = (self.speed - old) / 3.6 / dt
        lat, lon, hdg = self.path.at(self.p)
        n = 0.00003   # ~3 m of GPS noise
        return {
            "vehicle_id": self.id, "type": self.type, "ts": int(now * 1000),
            "lat": round(lat + self.jitter.uniform(-n, n), 6),
            "lon": round(lon + self.jitter.uniform(-n, n), 6),
            "speed_kmph": round(self.speed, 1), "heading_deg": round(hdg, 1),
            "accel_ms2": round(accel, 2), "ignition": True,
            "siren": bool(self.siren), "route": self.route,
        }


def hazard_point(name):
    route, pt, _ = HAZARDS[name]
    return Path(ROUTES[route]).snap(*pt)


class Scenario:
    """Builds a fleet and scripts events against the simulation clock."""

    CYCLE = 480          # seconds per repeat (sim time)
    HAZARD_ON = 300      # hazard active for the first 300 s of each cycle
    AMB_DISPATCH = 15    # ambulance leaves Kalanagar 15 s into each cycle
    # EEH truck fleet. `learn` runs it alone at 60x for a quick demo; `all` and `fleet` run it in
    # real time next to the other roads, so the stop learner builds its zones live.
    FLEET = {  # scenario -> (trucks, minutes per regular stop, first odd stop, odd stop every, odd stop minutes)
        "learn": (7, 5, 40 * 60, None, 25),
        "fleet": (12, 4, 18 * 60, 30 * 60, 12),
        "all": (12, 4, 18 * 60, 30 * 60, 12),
    }

    def __init__(self, name, start):
        self.name, self.start = name, start
        self.fleet, self.hazard_names = [], []
        self.ambulance = None
        self.trucks, self.rogue_pos, self.next_odd, self.odd_count = [], None, None, 0
        r = random.Random(7)
        if name in ("waterlogging", "all"):
            self.hazard_names.append("andheri_subway")
            L = Path(ROUTES["andheri_subway"]).L
            for i in range(16):
                vtype, spd = (("bus", 28) if i % 4 == 0 else ("bike", 34) if i % 3 == 0
                              else ("car", 30))
                code = {"bus": "BEST", "bike": "BK", "car": "CX"}[vtype]
                state = "MH01" if vtype == "bus" else "MH02"
                self.fleet.append(Vehicle(f"{state}-{code}-{r.randint(1000, 9999)}",
                                          vtype, "andheri_subway", spd, i * 2 * L / 16))
        if name in ("ambulance", "monsoon", "all"):
            if name != "ambulance":
                self.hazard_names.append("weh_vileparle")
            L = Path(ROUTES["weh"]).L
            n = 36
            for i in range(n):
                vtype, spd, code = (("truck", 38, "TR") if i % 5 == 0 else
                                    ("bus", 34, "BEST") if i % 7 == 3 else ("car", 40, "CX"))
                state = ("MH04" if i % 2 else "MH43") if vtype == "truck" else "MH01" if vtype == "bus" else "MH02"
                self.fleet.append(Vehicle(f"{state}-{code}-{r.randint(1000, 9999)}",
                                          vtype, "weh", spd, 250 + i * 2 * L / n))
            self.ambulance = Vehicle("MH01-AMB-108", "ambulance", "weh_amb", 70, 0,
                                     siren=False, one_way=True)
            self.ambulance.active = False
            self.fleet.append(self.ambulance)
        if name in self.FLEET:
            n, stop_min, first_odd, _every, _odd_min = self.FLEET[name]
            path = Path(ROUTES["eeh"])
            stops = sorted({q for pt in EEH_STOPS.values()
                            for q in path.both_ways(path.project(*pt))})
            for i in range(n):
                v = Vehicle(f"{'MH04' if i % 2 else 'MH43'}-TR-{r.randint(1000, 9999)}", "truck",
                            "eeh", 40, i * 2 * path.L / n)
                v.stops, v.stop_minutes = stops, stop_min
                self.trucks.append(v)
                self.fleet.append(v)
            spots = [EEH_ODD_STOP] if name == "learn" else list(EEH_ODD_STOPS.values())
            self.rogue_pos = sorted({q for pt in spots for q in path.both_ways(path.project(*pt))})
            self.next_odd = first_odd
            if name != "learn":
                # everyday EEH traffic: drives through, never makes the fleet's stops
                for i in range(18):
                    vtype, spd, code, state = (("bus", 36, "BEST", "MH01") if i % 6 == 0 else
                                               ("bike", 42, "BK", "MH03") if i % 4 == 1 else
                                               ("car", 48, "CX", "MH03"))
                    self.fleet.append(Vehicle(f"{state}-{code}-{r.randint(1000, 9999)}", vtype, "eeh",
                                              spd, 600 + i * 2 * path.L / 18))
        if not self.fleet:
            raise SystemExit(f"unknown scenario {name!r}")
        self.hazard_cache = {True: [hazard_point(h) for h in self.hazard_names], False: []}

    def active_hazards(self, now):
        return (now - self.start) % self.CYCLE < self.HAZARD_ON

    def script(self, now):
        t = now - self.start
        amb = self.ambulance
        if amb is not None:
            ct = t % self.CYCLE
            if not amb.active and self.AMB_DISPATCH <= ct < self.AMB_DISPATCH + 60:
                amb.p, amb.speed, amb.active, amb.siren = 0.0, 0.0, True, True
            elif amb.active and amb.siren and amb.p >= amb.path.L:
                amb.siren = False                     # arrived: siren off
            elif amb.active and not amb.siren and ct < self.AMB_DISPATCH:
                amb.active = False                    # off the road until next run
        if self.next_odd is not None and t >= self.next_odd:
            self._send_rogue(now)

    def _send_rogue(self, now):
        """The moving truck that will reach the odd spot soonest makes a long, unexplained stop."""
        _n, _stop, first, every, minutes = self.FLEET[self.name]
        two_l = 2 * self.trucks[0].path.L
        free = [v for v in self.trucks if v.extra_stop is None]
        options = [((pos - v.p) % two_l, i, v, pos) for i, v in enumerate(free) for pos in self.rogue_pos
                   if (pos - v.p) % two_l > 100]        # nearest truck to any odd spot, in either direction
        if options:
            _ahead, _i, truck, pos = min(options)
            truck.extra_stop = (pos, minutes)
            self.odd_count += 1
        self.next_odd = first + self.odd_count * every if every else None

    def tick(self, now, dt):
        self.script(now)
        hz = self.hazard_cache.get(bool(self.active_hazards(now)))
        return [v.step(dt, now, hz) for v in self.fleet if v.active]
