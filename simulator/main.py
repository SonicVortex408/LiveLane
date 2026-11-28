"""LiveLane vehicle simulator: synthetic Mumbai traffic -> <prefix>vehicle-positions.

Laptop:   python simulator/main.py --scenario monsoon
Condense: set SCENARIO / SPEED_UP in the ENVs panel (Input Connector app).
"""
import argparse
import os
import time

from kafka_util import T_POS, now_ms, producer, send
from sim import Scenario


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scenario", default=os.environ.get("SCENARIO", "all"),
                    help="waterlogging | ambulance | monsoon | learn | all")
    ap.add_argument("--speed-up", type=float,
                    default=float(os.environ.get("SPEED_UP", "0") or 0),
                    help="simulated seconds per real second (default 1, learn 60)")
    ap.add_argument("--tick", type=float, default=1.0, help="real seconds per tick")
    a = ap.parse_args()
    speed_up = a.speed_up or (60.0 if a.scenario == "learn" else 1.0)

    p = producer()
    now = time.time()
    sc = Scenario(a.scenario, now)
    print(f"simulating {a.scenario!r}: {len(sc.fleet)} vehicles, x{speed_up:g} -> {T_POS}",
          flush=True)
    n, nxt = 0, time.monotonic()
    while True:
        dt = a.tick * speed_up
        now += dt
        sent = now_ms()
        for ev in sc.tick(now, dt):
            ev["sent_at"] = sent
            send(p, T_POS, ev["vehicle_id"], ev)
            n += 1
        p.poll(0)
        if n and n % 500 < len(sc.fleet):
            print(f"sent {n} positions", flush=True)
        nxt += a.tick
        time.sleep(max(0.0, nxt - time.monotonic()))


if __name__ == "__main__":
    main()
