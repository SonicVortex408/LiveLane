"""End-to-end logic tests: simulator + engines on an in-memory bus (no Kafka).

    python -m pytest tests -q      (or simply: python tests/test_pipeline.py)
"""
import os
import sys
from collections import Counter

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
from offline import run  # noqa: E402
from bubble import BubbleEngine  # noqa: E402
from hazard import HazardDetector  # noqa: E402
from kafka_util import T_POS, T_ZONES  # noqa: E402
from learner import StopLearner  # noqa: E402


def kinds(alerts):
    return Counter(a["kind"] for a in alerts)


def test_waterlogging_zone_is_born_and_heals():
    alerts, zones = run("waterlogging", 480, verbose=False)
    hz = [z for z in zones if z["kind"] == "hazard"]
    assert [z["action"] for z in hz if z["action"] != "updated"] == ["created", "expired"]
    assert hz[-1]["reason"].startswith("healed")
    assert kinds(alerts)["HAZARD_CREATED"] == 1
    assert kinds(alerts)["HAZARD_AHEAD"] >= 1


def test_ambulance_bubble_warns_only_vehicles_ahead():
    alerts, zones = run("ambulance", 420, verbose=False)
    k = kinds(alerts)
    assert k["AMBULANCE_APPROACH"] >= 3
    assert "HAZARD_CREATED" not in k            # no hazard in this scenario
    bub = [z for z in zones if z["kind"] == "bubble"]
    assert bub[0]["action"] == "created" and bub[-1]["action"] == "expired"
    # throttle: never twice for the same car within 30 s
    seen = {}
    for a in alerts:
        if a["kind"] == "AMBULANCE_APPROACH":
            assert a["ts"] - seen.get(a["vehicle_id"], -10**12) > 30_000
            seen[a["vehicle_id"]] = a["ts"]


def test_monsoon_cross_link_fires():
    alerts, _ = run("monsoon", 300, verbose=False)
    k = kinds(alerts)
    assert k["HAZARD_CREATED"] == 1
    assert k["AMBULANCE_ROUTE_HAZARD"] == 1


def test_learn_scenario_learns_three_zones_and_one_rogue_stop():
    alerts, zones = run("learn", 4 * 3600, dt=60, verbose=False)
    k = kinds(alerts)
    assert k["ZONE_LEARNED"] == 3
    assert k["SUSPICIOUS_STOP"] == 1
    assert "HAZARD_CREATED" not in k


def test_all_learns_the_eeh_fleet_live_alongside_everything_else():
    alerts, _ = run("all", 40 * 60, verbose=False)
    k = kinds(alerts)
    assert k["ZONE_LEARNED"] == 3              # the fleet's three regular stops, learned in real time
    assert k["SUSPICIOUS_STOP"] >= 1           # the first rogue stop at Bhandup gets flagged
    runs = 1 + (40 * 60 - 15) // 480           # ambulance dispatches in 40 min
    assert 1 <= k["AMBULANCE_ROUTE_HAZARD"] <= runs   # at most one cross-link alert per run


def test_latency_fields_present():
    alerts, _ = run("monsoon", 200, verbose=False)
    assert alerts and all("trigger_sent_at" in a and "processed_at" in a for a in alerts)


def test_engines_survive_bad_events():
    bad = [{}, {"vehicle_id": "X"}, {"vehicle_id": "X", "ts": "nope", "lat": 1, "lon": 2,
                                     "speed_kmph": 0, "heading_deg": 0}]
    for eng in (HazardDetector(), BubbleEngine(), StopLearner()):
        for ev in bad:
            try:
                eng.handle(T_POS, dict(ev))
            except (KeyError, TypeError, ValueError):
                pass        # run_engine() catches exactly these and carries on
        assert eng.handle(T_ZONES, {"kind": "hazard", "action": "expired", "zone_id": "z"}) == []


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
