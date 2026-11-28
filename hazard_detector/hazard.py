"""Hazard detector: crowd-sourced hazard zones from harsh braking.

Born:  3 different vehicles brake hard within 100 m of each other in 5 minutes.
Dies:  5 vehicles pass through normally (no hard brake, never below 25 km/h),
       or 15 minutes pass with no new hard braking.
Warns: vehicles 150 m - 1 km away and heading towards an active zone.
All windows use event time, so sped-up or replayed data behaves the same.
"""
from geo import angle_diff, bearing, cell, centroid, dist_m
from kafka_util import T_ALERTS, T_POS, T_ZONES, alert

HARSH = -4.0             # m/s^2
MIN_SPEED = 5            # km/h; ignore "braking" noise while crawling
WINDOW = 5 * 60_000      # evidence window, ms
CLUSTER_M = 100          # brakes this close together count as one spot
MIN_VEH = 3
TTL = 15 * 60_000
RADIUS = 150
SMOOTH_SPEED = 25
SMOOTH_PASSES = 5
WARN_MIN, WARN_MAX, WARN_ANGLE = 150, 1000, 30
UPDATE_EVERY = 5_000     # at most one "updated" zone event per 5 s


class HazardDetector:
    def __init__(self):
        self.brakes = []       # recent harsh brakes: dicts with vid, ts, lat, lon, ev
        self.zones = {}        # zone_id -> zone event (current state)
        self.visits = {}       # (vid, zone_id) -> {"braked": bool, "min_speed": float}
        self.smooth = {}       # zone_id -> set of vehicles that passed normally
        self.warned = set()    # (vid, zone_id)
        self.last_update = {}

    def _zone(self, zid, lat, lon, action, now, n, src):
        return {"zone_id": zid, "kind": "hazard", "action": action,
                "lat": round(lat, 6), "lon": round(lon, 6), "radius_m": RADIUS,
                "evidence": n, "ts": now, "expires_at": now + TTL,
                "label": "Hazard: repeated hard braking",
                "trigger_sent_at": src.get("sent_at")}

    def handle(self, topic, e):
        if topic != T_POS:
            return []
        out = []
        vid, now = e["vehicle_id"], int(e["ts"])
        lat, lon = float(e["lat"]), float(e["lon"])
        speed, accel = float(e["speed_kmph"]), float(e.get("accel_ms2", 0))
        harsh = accel <= HARSH and speed > MIN_SPEED

        # 1. evidence
        self.brakes = [b for b in self.brakes if now - b["ts"] <= WINDOW]
        if harsh:
            near_zone = next((z for z in self.zones.values()
                              if dist_m(lat, lon, z["lat"], z["lon"]) <= RADIUS), None)
            if near_zone is not None:                    # keeps an existing zone alive
                zid = near_zone["zone_id"]
                near_zone["expires_at"] = now + TTL
                near_zone["evidence"] += 1
                self.smooth[zid] = set()
                if now - self.last_update.get(zid, 0) >= UPDATE_EVERY:
                    self.last_update[zid] = now
                    out.append((T_ZONES, zid, {**near_zone, "action": "updated", "ts": now}))
            else:
                self.brakes.append({"vid": vid, "ts": now, "lat": lat, "lon": lon})
                close = [b for b in self.brakes
                         if dist_m(lat, lon, b["lat"], b["lon"]) <= CLUSTER_M]
                vids = {b["vid"] for b in close}
                if len(vids) >= MIN_VEH:
                    zlat, zlon = centroid([(b["lat"], b["lon"]) for b in close])
                    zid = "hz-" + cell(zlat, zlon)
                    z = self.zones[zid] = self._zone(zid, zlat, zlon, "created", now,
                                                     len(vids), e)
                    self.smooth[zid] = set()
                    self.brakes = [b for b in self.brakes if b not in close]
                    out.append((T_ZONES, zid, z))
                    out.append((T_ALERTS, zid, alert(
                        "HAZARD_CREATED", "warning", z,
                        f"Hazard detected: {len(vids)} vehicles braked hard here",
                        source=e, zone_id=zid, evidence=len(vids))))

        # 2. smooth passes through each zone (heal the fence)
        for zid, z in list(self.zones.items()):
            inside = dist_m(lat, lon, z["lat"], z["lon"]) <= RADIUS
            key = (vid, zid)
            if inside:
                v = self.visits.setdefault(key, {"braked": False, "min_speed": speed})
                v["braked"] |= harsh
                v["min_speed"] = min(v["min_speed"], speed)
            elif key in self.visits:
                v = self.visits.pop(key)
                if not v["braked"] and v["min_speed"] >= SMOOTH_SPEED:
                    self.smooth.setdefault(zid, set()).add(vid)
                self.warned.discard(key)           # may be warned again next time

        # 3. warn vehicles heading into a zone
        for zid, z in self.zones.items():
            d = dist_m(lat, lon, z["lat"], z["lon"])
            if (WARN_MIN < d < WARN_MAX and (vid, zid) not in self.warned and speed > 5
                    and angle_diff(bearing(lat, lon, z["lat"], z["lon"]),
                                   float(e["heading_deg"])) < WARN_ANGLE):
                self.warned.add((vid, zid))
                out.append((T_ALERTS, vid, alert(
                    "HAZARD_AHEAD", "warning", e, f"Hazard {int(d)} m ahead - slow down",
                    source=e, zone_id=zid, distance_m=int(d),
                    target_bearing=round(bearing(lat, lon, z["lat"], z["lon"]), 1))))

        # 4. expire
        for zid in list(self.zones):
            z = self.zones[zid]
            healed = len(self.smooth.get(zid, ())) >= SMOOTH_PASSES
            if healed or now > z["expires_at"]:
                del self.zones[zid]
                self.smooth.pop(zid, None)
                self.visits = {k: v for k, v in self.visits.items() if k[1] != zid}
                self.warned = {w for w in self.warned if w[1] != zid}
                reason = "healed: 5 vehicles passed normally" if healed else "timed out"
                out.append((T_ZONES, zid, {**z, "action": "expired", "ts": now,
                                           "reason": reason}))
        return out
