"""Stop learner: zones the fleet draws itself from where it stops.

A "stop" = speed < 2 km/h for 3+ minutes (event time).
Learned zone = 3 different vehicles stopped within 120 m of each other.
Suspicious stop = stopped 10+ minutes more than 250 m from every learned zone,
once at least 2 zones are learned. A flagged stop is removed from the learning
evidence, so repeated anomalies don't turn into a "regular" stop. Ambulances are ignored.
"""
from geo import cell, centroid, dist_m
from kafka_util import T_ALERTS, T_POS, T_ZONES, alert

STOP_SPEED = 2
STOP_MIN = 3 * 60_000
CLUSTER_M = 120
LEARN_VEH = 3
KNOWN_M = 250
SUSPICIOUS = 10 * 60_000
MIN_ZONES = 2
RADIUS = 120


class StopLearner:
    def __init__(self):
        self.stopped = {}     # vid -> {"start", "lat", "lon", "counted"}
        self.stops = []       # completed qualifying stops: {"vid", "lat", "lon"}
        self.learned = {}     # zone_id -> zone
        self.flagged = set()

    def known(self, lat, lon):
        return any(dist_m(lat, lon, z["lat"], z["lon"]) < KNOWN_M
                   for z in self.learned.values())

    def handle(self, topic, e):
        if topic != T_POS or e.get("type") == "ambulance":
            return []
        out = []
        vid, now = e["vehicle_id"], int(e["ts"])
        lat, lon = float(e["lat"]), float(e["lon"])
        if float(e["speed_kmph"]) >= STOP_SPEED:
            self.stopped.pop(vid, None)
            return out
        s = self.stopped.setdefault(vid, {"start": now, "lat": lat, "lon": lon,
                                          "counted": False})
        dur = now - s["start"]
        if dur >= STOP_MIN and not s["counted"]:
            s["counted"] = True
            if not self.known(s["lat"], s["lon"]):
                self.stops.append({"vid": vid, "lat": s["lat"], "lon": s["lon"], "start": s["start"]})
                close = [x for x in self.stops
                         if dist_m(s["lat"], s["lon"], x["lat"], x["lon"]) <= CLUSTER_M]
                vids = {x["vid"] for x in close}
                if len(vids) >= LEARN_VEH:
                    zlat, zlon = centroid([(x["lat"], x["lon"]) for x in close])
                    zid = "lz-" + cell(zlat, zlon)
                    z = self.learned[zid] = {
                        "zone_id": zid, "kind": "learned", "action": "created",
                        "lat": round(zlat, 6), "lon": round(zlon, 6), "radius_m": RADIUS,
                        "evidence": len(vids), "ts": now,
                        "label": f"Regular stop learned from {len(vids)} vehicles",
                        "trigger_sent_at": e.get("sent_at")}
                    self.stops = [x for x in self.stops if x not in close]
                    out.append((T_ZONES, zid, z))
                    out.append((T_ALERTS, zid, alert(
                        "ZONE_LEARNED", "info", z,
                        f"New regular stop learned from {len(vids)} vehicles",
                        source=e, zone_id=zid, evidence=len(vids))))
        key = (vid, s["start"])
        if (dur >= SUSPICIOUS and len(self.learned) >= MIN_ZONES
                and key not in self.flagged and not self.known(s["lat"], s["lon"])):
            self.flagged.add(key)
            # an anomaly is not evidence of a regular stop: drop it from the learning evidence
            self.stops = [x for x in self.stops if not (x["vid"] == vid and x.get("start") == s["start"])]
            out.append((T_ALERTS, vid, alert(
                "SUSPICIOUS_STOP", "warning", e,
                f"{vid} stopped {dur // 60000} min at an unknown location",
                source=e, stopped_min=dur // 60000)))
        return out
