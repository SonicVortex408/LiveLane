"""Run the simulator and all three engines in one process, with no Kafka.

Used by the tests and by the dashboard's --offline preview mode. It wires the
same engine classes that run on Condense to an in-memory bus.
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for d in ("common", "simulator", "hazard_detector", "bubble_engine", "stop_learner"):
    p = os.path.join(ROOT, d)
    if p not in sys.path:
        sys.path.insert(0 if d == "common" else len(sys.path), p)

from bubble import BubbleEngine            # noqa: E402
from hazard import HazardDetector          # noqa: E402
from kafka_util import T_ALERTS, T_POS, T_ZONES, now_ms  # noqa: E402
from learner import StopLearner            # noqa: E402
from sim import Scenario                   # noqa: E402


class OfflinePipeline:
    def __init__(self, scenario, start=1_764_300_000.0):
        self.sc = Scenario(scenario, start)
        self.now = start
        self.engines = [HazardDetector(), BubbleEngine(), StopLearner()]
        self.subs = {T_POS: self.engines, T_ZONES: [self.engines[1]], T_ALERTS: []}

    def tick(self, dt):
        """Advance dt sim seconds; return [(topic, obj)] produced this tick."""
        self.now += dt
        sent = now_ms()
        queue, produced = [], []
        for ev in self.sc.tick(self.now, dt):
            ev["sent_at"] = sent
            queue.append((T_POS, ev))
        while queue:
            topic, obj = queue.pop(0)
            produced.append((topic, obj))
            for eng in self.subs.get(topic, []):
                for t, _key, out in eng.handle(topic, dict(obj)):
                    queue.append((t, json.loads(json.dumps(out))))  # like Kafka: a copy
        return produced


def run(scenario, seconds, dt=1.0, verbose=True):
    pl = OfflinePipeline(scenario)
    alerts, zones = [], []
    t = 0.0
    while t < seconds:
        t += dt
        for topic, obj in pl.tick(dt):
            if topic == T_ALERTS:
                alerts.append(obj)
                if verbose:
                    print(f"[{t:7.0f}s] ALERT {obj['kind']:<24} {obj['message']}")
            elif topic == T_ZONES:
                zones.append(obj)
                if verbose and obj["kind"] != "bubble" or obj["action"] != "updated":
                    if verbose:
                        print(f"[{t:7.0f}s] ZONE  {obj['kind']:<8} {obj['action']:<8} "
                              f"{obj['zone_id']} {obj.get('reason', '')}")
    return alerts, zones


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenario", default="monsoon")
    ap.add_argument("--seconds", type=float, default=600)
    ap.add_argument("--dt", type=float, default=1.0)
    a = ap.parse_args()
    al, zs = run(a.scenario, a.seconds, a.dt)
    from collections import Counter
    print("\nalerts:", dict(Counter(x["kind"] for x in al)))
    print("zones :", dict(Counter((z["kind"], z["action"]) for z in zs)))
