# GENERATED from common/kafka_util.py by tools/sync_common.py - edit common/, not this copy
"""Kafka plumbing shared by every LiveLane app.

All connection details come from environment variables (or a .env file when
running on a laptop). Nothing secret is ever hard-coded here.
"""
import json
import os
import time
import uuid

try:  # optional on Condense, handy on a laptop
    from dotenv import load_dotenv
    load_dotenv()
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env"))
except ImportError:
    pass

PREFIX = os.environ.get("TEAM_PREFIX", "sherlock-codes_")
T_POS = os.environ.get("TOPIC_POSITIONS", PREFIX + "vehicle-positions")
T_ZONES = os.environ.get("TOPIC_ZONES", PREFIX + "zones")
T_ALERTS = os.environ.get("TOPIC_ALERTS", PREFIX + "alerts")
T_CRITICAL = os.environ.get("TOPIC_ALERTS_CRITICAL", PREFIX + "alerts-critical")


def now_ms():
    """Wall-clock time in ms (used only for latency measurement)."""
    return int(time.time() * 1000)


def _conf():
    user = os.environ.get("KAFKA_USERNAME")
    pwd = os.environ.get("KAFKA_PASSWORD")
    if not user or not pwd:
        raise SystemExit("KAFKA_USERNAME and KAFKA_PASSWORD must be set "
                         "(in .env on a laptop, in the ENVs panel on Condense)")
    return {
        "bootstrap.servers": os.environ.get("KAFKA_BOOTSTRAP", "20.219.168.118:9093"),
        "security.protocol": os.environ.get("KAFKA_SECURITY_PROTOCOL", "SASL_PLAINTEXT"),
        "sasl.mechanisms": os.environ.get("KAFKA_SASL_MECHANISM", "SCRAM-SHA-512"),
        "sasl.username": user,
        "sasl.password": pwd,
        "reconnect.backoff.ms": 500,
        "reconnect.backoff.max.ms": 10000,
    }


def producer():
    from confluent_kafka import Producer
    # enable.idempotence stays OFF: the team ACL has no cluster-level rights.
    return Producer({**_conf(), "linger.ms": 5, "retries": 10,
                     "enable.idempotence": False})


def consumer(name, topics, offset="latest"):
    from confluent_kafka import Consumer
    group = name if name.startswith(PREFIX) else PREFIX + name
    c = Consumer({**_conf(), "group.id": group,
                  "auto.offset.reset": os.environ.get("KAFKA_OFFSET_RESET", offset),
                  "enable.auto.commit": True})
    c.subscribe(topics)
    print("consuming", topics, "as", group, flush=True)
    return c


def _delivery(err, msg):
    if err is not None:
        print("delivery failed:", err, flush=True)


def send(p, topic, key, obj):
    """Produce one JSON message; survives a full local queue."""
    data = json.dumps(obj, separators=(",", ":"))
    for _ in range(5):
        try:
            p.produce(topic, key=str(key), value=data, on_delivery=_delivery)
            break
        except BufferError:
            p.poll(0.5)
    p.poll(0)


def stream(c):
    """Yield (topic, event) forever; never crash on bad data or broker hiccups."""
    while True:
        try:
            m = c.poll(1.0)
        except Exception as ex:  # noqa: BLE001 - keep the engine alive
            print("poll error:", ex, flush=True)
            time.sleep(1)
            continue
        if m is None:
            continue
        if m.error():
            print("kafka:", m.error(), flush=True)
            time.sleep(1)
            continue
        try:
            ev = json.loads(m.value())
        except (ValueError, TypeError):
            print("skipped non-JSON message", flush=True)
            continue
        if isinstance(ev, dict):
            yield m.topic(), ev
        else:
            print("skipped non-object message", flush=True)


def alert(kind, severity, where, message, source=None, **extra):
    """Build an alert in the shared contract.

    `source` is the event that triggered the alert; its sim time and wall-clock
    send time are copied so the dashboard can show real detection latency.
    """
    src = source or where
    return {
        "alert_id": uuid.uuid4().hex[:12],
        "kind": kind,
        "severity": severity,
        "vehicle_id": where.get("vehicle_id"),
        "lat": where["lat"],
        "lon": where["lon"],
        "message": message,
        "ts": where["ts"],
        "trigger_ts": src.get("ts"),
        "trigger_sent_at": src.get("sent_at"),
        "processed_at": now_ms(),
        **extra,
    }


def run_engine(name, topics, engine):
    """Generic main loop: feed every event to engine.handle() and publish results."""
    p = producer()
    c = consumer(name, topics)
    n = 0
    try:
        for topic, ev in stream(c):
            try:
                out = engine.handle(topic, ev)
            except (KeyError, TypeError, ValueError) as ex:
                print("skipped malformed event:", ex, ev, flush=True)
                continue
            for t, key, obj in out:
                send(p, t, key, obj)
                if t == T_ALERTS:
                    print("ALERT", obj["kind"], obj["message"], flush=True)
            n += 1
            if n % 2000 == 0:
                print(f"processed {n} events", flush=True)
    finally:
        p.flush(5)
        c.close()
