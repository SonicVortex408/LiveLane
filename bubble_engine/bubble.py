"""Bubble engine: a geofence that moves with every ambulance whose siren is on.

- Publishes a bubble zone (500 m) once per second per ambulance, and an
  "expired" zone when the siren turns off or the ambulance goes quiet.
- Warns vehicles inside the bubble that are AHEAD of the ambulance and going
  the same way (AMBULANCE_APPROACH), at most once per pair per 30 s.
- Cross-link: also reads the zones topic, and when an active hazard zone lies
  150 m - 1 km ahead of the ambulance raises AMBULANCE_ROUTE_HAZARD, once per
  ambulance run and zone.
"""
from geo import angle_diff, bearing, compass, dist_m
from kafka_util import T_ALERTS, T_POS, T_ZONES, alert

RADIUS = 500
AHEAD_ANGLE = 60
SAME_WAY = 45
STALE = 10_000
THROTTLE = 30_000
BUBBLE_EVERY = 1_000
ROUTE_HAZARD_M = 1000
ROUTE_HAZARD_MIN_M = 150     # closer than this the ambulance is already there: too late to divert
ROUTE_HAZARD_ANGLE = 30


class BubbleEngine:
    def __init__(self):
        self.last_pos = {}
        self.last_alert = {}
        self.route_warned = set()   # (ambulance, zone) pairs already warned this run
        self.bubbles = {}       # ambulance id -> last bubble zone event
        self.hazards = {}

    def _bubble(self, amb, action):
        return {"zone_id": "bub-" + amb["vehicle_id"], "kind": "bubble",
                "action": action, "lat": amb["lat"], "lon": amb["lon"],
                "radius_m": RADIUS, "ts": amb["ts"], "vehicle_id": amb["vehicle_id"],
                "heading_deg": amb.get("heading_deg"),
                "label": f"Ambulance {amb['vehicle_id']} - siren on"}

    def _check(self, amb, v, out):
        if v["vehicle_id"] == amb["vehicle_id"] or v.get("type") == "ambulance":
            return
        d = dist_m(amb["lat"], amb["lon"], v["lat"], v["lon"])
        if d > RADIUS or abs(amb["ts"] - v["ts"]) > STALE:
            return
        ahead = angle_diff(bearing(amb["lat"], amb["lon"], v["lat"], v["lon"]),
                           amb["heading_deg"]) < AHEAD_ANGLE
        same_way = angle_diff(v["heading_deg"], amb["heading_deg"]) < SAME_WAY
        pair = (amb["vehicle_id"], v["vehicle_id"])
        now = max(amb["ts"], v["ts"])
        if ahead and same_way and now - self.last_alert.get(pair, -THROTTLE - 1) > THROTTLE:
            self.last_alert[pair] = now
            src = amb if amb["ts"] >= v["ts"] else v
            out.append((T_ALERTS, v["vehicle_id"], alert(
                "AMBULANCE_APPROACH", "critical", v,
                f"Ambulance {int(d)} m behind - move left",
                source=src, zone_id="bub-" + amb["vehicle_id"],
                ambulance_id=amb["vehicle_id"], distance_m=int(d),
                target_bearing=round(bearing(v["lat"], v["lon"], amb["lat"], amb["lon"]), 1))))

    def _expire_stale(self, now, out):
        for aid in list(self.bubbles):
            last = self.last_pos.get(aid)
            if last is None or now - last["ts"] > STALE:
                b = self.bubbles.pop(aid)
                self.route_warned = {k for k in self.route_warned if k[0] != aid}
                out.append((T_ZONES, b["zone_id"], {**b, "action": "expired", "ts": now,
                                                    "reason": "ambulance went quiet"}))

    def handle(self, topic, e):
        out = []
        if topic == T_ZONES:
            if e.get("kind") == "hazard":
                if e.get("action") == "expired":
                    self.hazards.pop(e["zone_id"], None)
                    self.route_warned = {k for k in self.route_warned if k[1] != e["zone_id"]}
                else:
                    self.hazards[e["zone_id"]] = e
            return out
        if topic != T_POS:
            return out
        e["ts"] = int(e["ts"])
        e["lat"], e["lon"] = float(e["lat"]), float(e["lon"])
        e["heading_deg"] = float(e["heading_deg"])
        vid = e["vehicle_id"]
        self.last_pos[vid] = e
        is_amb = e.get("type") == "ambulance"

        if is_amb and e.get("siren"):
            for v in list(self.last_pos.values()):
                self._check(e, v, out)
            prev = self.bubbles.get(vid)
            if prev is None or e["ts"] - prev["ts"] >= BUBBLE_EVERY:
                z = self._bubble(e, "created" if prev is None else "updated")
                self.bubbles[vid] = z
                out.append((T_ZONES, z["zone_id"], {**z, "trigger_sent_at": e.get("sent_at")}))
            for z in self.hazards.values():          # cross-link
                d = dist_m(e["lat"], e["lon"], z["lat"], z["lon"])
                brg = bearing(e["lat"], e["lon"], z["lat"], z["lon"])
                if (ROUTE_HAZARD_MIN_M < d < ROUTE_HAZARD_M
                        and angle_diff(brg, e["heading_deg"]) < ROUTE_HAZARD_ANGLE):
                    key = (vid, z["zone_id"])
                    if key not in self.route_warned:
                        self.route_warned.add(key)
                        out.append((T_ALERTS, z["zone_id"], alert(
                            "AMBULANCE_ROUTE_HAZARD", "critical", e,
                            f"{vid}: hazard {int(d)} m ahead on route - consider diverting",
                            source=e, zone_id=z["zone_id"], ambulance_id=vid,
                            distance_m=int(d), target_bearing=round(brg, 1),
                            direction=compass(brg))))
        elif is_amb and vid in self.bubbles:          # siren switched off
            b = self.bubbles.pop(vid)
            self.route_warned = {k for k in self.route_warned if k[0] != vid}   # next run warns again
            out.append((T_ZONES, b["zone_id"], {**b, "action": "expired", "ts": e["ts"],
                                                "reason": "siren off"}))
        else:
            for amb in list(self.last_pos.values()):
                if amb.get("type") == "ambulance" and amb.get("siren"):
                    self._check(amb, e, out)
        self._expire_stale(e["ts"], out)
        # forget vehicles that have gone quiet (keeps memory bounded)
        if len(self.last_pos) > 500:
            self.last_pos = {k: v for k, v in self.last_pos.items()
                             if e["ts"] - v["ts"] <= STALE}
        return out
