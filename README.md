# LiveLane

**Geofences that move, learn and heal themselves.** Built for Mumbai, running on Condense.

Configure 2026 Mobility Hackathon · Team `sherlock-codes`

*Every monsoon, the same subways flood and the same ambulances get stuck. LiveLane lets the vehicles
themselves warn each other.*

Geofences today are drawn by hand and never change. Roads don't behave like that. In LiveLane the
live vehicle data creates the geofences:

| Living fence | Born when… | Dies when… | Alerts |
|---|---|---|---|
| 🚑 **Moving bubble** | An ambulance turns its siren on | The siren turns off, or the ambulance goes quiet | `AMBULANCE_APPROACH` to vehicles ahead and going the same way |
| ⚠️ **Hazard zone** | 3 different vehicles brake hard within 100 m in 5 min (Andheri Subway waterlogging, WEH potholes) | 5 vehicles pass normally (it *heals*), or 15 min with no hard braking | `HAZARD_CREATED`, then `HAZARD_AHEAD` to approaching vehicles |
| ◎ **Learned zone** | 3 different trucks stop within 120 m for 3+ min (EEH: Vikhroli depot, Ghatkopar fuel pump, Mulund check naka); flagged anomalies never count as evidence | Never: it is the fleet's memory | `ZONE_LEARNED`, then `SUSPICIOUS_STOP` for a 10+ min stop outside every known zone |

**Cross-link:** the bubble engine also reads the zones topic. When a live hazard zone is within 1 km
ahead of an ambulance, it raises `AMBULANCE_ROUTE_HAZARD` for the control room. That way the three
fences work as one system.

**Who it's for:** drivers ("Ambulance 300 m behind, move left"), city / fleet control rooms (live map
of every zone, suspicious stops) and emergency services (hazards on the ambulance's path before it
gets there).

The logic is rule-based stream processing, not AI. Every threshold is listed below.

## For the jury

- **Condense pipeline:** workspace **`SherlockCodes`** on [app.condense.io](https://app.condense.io), Pipelines page.
  Four apps, all running and linked on the canvas: **LiveLane Simulator** (Input Connector) → `vehicle_positions` →
  **Hazard Detector**, **Bubble Engine**, **Stop Learner** (Transforms), plus the `zones (cross-link)` link from the
  Hazard Detector to the Bubble Engine. Each app's **Logs** tab shows it working: the Bubble Engine logs
  `AMBULANCE_ROUTE_HAZARD` about every 8 minutes, and the Stop Learner logs `ZONE_LEARNED` and `SUSPICIOUS_STOP`.
  The organisers' team can open the workspace; if you need an invite, ask the team leader on the Configure Discord
  and we'll add you. No passwords are shared here or in the form.
- **What to look at in the code:** the three engines are `hazard_detector/hazard.py`, `bubble_engine/bubble.py` and
  `stop_learner/learner.py`; the simulator is `simulator/sim.py`. Each Condense app folder holds its own Dockerfile.
- **Check the logic without Kafka (about 1 minute):** `pip install -r requirements-dev.txt` then `python -m pytest tests -q`
  runs the whole pipeline in memory (7 tests), and `python tools/offline.py --scenario monsoon --seconds 300` prints the alerts it produces.
- **The dashboard** has no login. It runs on a laptop and only displays what the engines publish
  ([how to run it](#the-command-centre-dashboard)); it needs Hackathon Kafka credentials, set as environment variables.
- **What is simulated:** all vehicle data (83 vehicles on real Mumbai road geometry). Everything else is real: the
  Condense apps, the Kafka topics, the engines and the alerts.
- **Diagrams:** [architecture](docs/architecture.png) and the [Condense pipeline](docs/screenshots/condense-pipeline.png).

## Architecture

![LiveLane architecture](docs/architecture.png)

*(Source: [docs/architecture.svg](docs/architecture.svg).)*

The engines never call each other. They only read and write topics. The dashboard only **displays**
results. All detection runs inside Condense.

| Topic | Partitions | Key | Holds |
|---|---|---|---|
| `sherlock-codes_vehicle-positions` | 3 | vehicle_id | One event per vehicle per tick |
| `sherlock-codes_zones` | 1 | zone_id | Zone lifecycle: created / updated / expired |
| `sherlock-codes_alerts` | 1 | vehicle or zone id | Every alert |
| `sherlock-codes_alerts-critical` | 1 | same | Reserved for critical-only routing (the dashboard reads it if present; no Split block is available in this workspace) |

| App | Folder | Consumer group |
|---|---|---|
| Simulator | `simulator/` | (producer only) |
| Hazard detector | `hazard_detector/` | `sherlock-codes_hazard-detector` |
| Bubble engine | `bubble_engine/` | `sherlock-codes_bubble-engine` |
| Stop learner | `stop_learner/` | `sherlock-codes_stop-learner` |
| Dashboard | `dashboard/` | `sherlock-codes_dashboard` |

Message contracts are in [docs/contracts.md](docs/contracts.md).
Every alert carries `trigger_sent_at` (when the triggering position left the simulator) and
`processed_at` (when the engine raised it). The dashboard shows the difference as a live latency
badge.

All windows and timeouts use the event's `ts` (simulation time), so the 60× learn scenario and
replays behave the same as real time.

## Repo layout

```
common/            kafka_util.py, geo.py  (source of truth; copied into each app)
simulator/         main.py (Kafka loop) · sim.py (scenarios) · routes.py (Mumbai roads)
hazard_detector/   main.py · hazard.py   (pure logic, unit-tested)
bubble_engine/     main.py · bubble.py
stop_learner/      main.py · learner.py
dashboard/         app.py · static/ (index.html, app.js, style.css, vendored Leaflet + GSAP)
tools/             offline.py (whole pipeline in-memory) · sync_common.py
tests/             test_pipeline.py
docs/              contracts.md · condense-setup.md · demo-script.md
```

Condense builds each app from its own folder, so every app folder carries its own `Dockerfile`,
`requirements.txt` and a copy of `kafka_util.py` / `geo.py`. Edit `common/`, then run
`python tools/sync_common.py`.

## Setup (laptop)

Python 3.11+.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
copy .env.example .env                 # then put your Kafka password in .env
```

Trace the routes onto real roads once (free public OSRM router on OpenStreetMap data, no key),
then commit `simulator/routes_traced.json` so Condense uses it too:

```powershell
python tools/trace_routes.py
```

Create the four topics in the Kafka portal first (names above, replication 2, retention 1 day).

### Check the logic without Kafka

```powershell
python -m pytest tests -q
python tools/offline.py --scenario monsoon --seconds 300
```

### Run against the Hackathon Kafka cluster

Each line is a separate terminal (skip any engine that is already running on Condense):

```powershell
python simulator/main.py --scenario all
python hazard_detector/main.py
python bubble_engine/main.py
python stop_learner/main.py
cd dashboard; uvicorn app:app --port 8000     # open http://localhost:8000
```

### Scenarios

| `--scenario` | What happens | Speed |
|---|---|---|
| `waterlogging` | 12 vehicles shuttle through the Andheri Subway. It floods, they brake hard, a hazard zone is born, approaching vehicles are warned. After 5 min the water recedes, 5 vehicles pass normally and the zone heals. Repeats every 8 min. | 1× |
| `ambulance` | `MH01-AMB-108` runs the WEH northbound, Bandra (Kalanagar) → Andheri, siren on, through 36 vehicles on the Bandra–Goregaon stretch. Cars ahead light up. Siren off on arrival. Repeats every 8 min. | 1× |
| `monsoon` | Ambulance run plus waterlogging on the WEH at Vile Parle. Shows the **cross-link** alert about 4 min in. | 1× |
| `learn` | The EEH truck fleet alone at **60× speed**, for a quick demo: three regular stops are learned in about 40 s, then one truck stops 25 min at Bhandup and gets flagged. | 60× |
| `all` | **Everything at once, in real time** (default, what runs on Condense): `waterlogging` + `monsoon` plus EEH traffic: a 12-truck fleet and 18 cars, bikes and BEST buses (83 vehicles). The stop learner learns the fleet's three stops live within ~16 min, and from ~30 min a truck makes an unexplained 12-min stop at Chunabhatti, Kanjurmarg or Bhandup about every 30 min. | 1× |

To preview the UI with no Kafka at all: `LIVELANE_OFFLINE=monsoon uvicorn app:app` (PowerShell:
`$env:LIVELANE_OFFLINE="monsoon"`). The page then shows an *offline preview* banner. Don't use it for
the demo.

## The command centre (dashboard)

`http://localhost:8000` shows, all from the Kafka topics:

- **Header:** stream status, network health (messages/s and simulator→screen lag), IST clock, voice toggle.
- **KPIs:** vehicles warned, hazards auto-detected, zones learned, average detection latency, vehicles live.
- **Map:** vehicles glide between updates; ambulance bubbles ride with the ambulance; hazard and learned zones
  with pins; the road network; layer toggles; Dark / Satellite / Streets basemaps.
- **Intelligence feed:** every alert with severity, vehicle, time and processing latency, filterable.
- **Zone lifecycle:** created → updated → healed / expired, with active zones above history.
- **Driver's-eye panel** (click any vehicle): plate, speed, heading, route, upcoming hazard with live distance,
  active warnings, and an emergency state for ambulances. Voice reads the warnings once each.
- **Signature moment:** when the bubble engine raises `AMBULANCE_ROUTE_HAZARD`, the map highlights the hazard, draws
  the ambulance's route to it, shows the reported distance and latency, opens the ambulance's panel and speaks the warning.

Nothing in the dashboard detects anything. It only displays what the engines publish.

## Running on Condense

The whole pipeline runs on Condense as four apps in the `SherlockCodes` workspace: the **LiveLane Simulator**
(Input Connector) and three Transforms: **Hazard Detector**, **Bubble Engine** and **Stop Learner**.
Only the dashboard runs elsewhere, because it only displays results. With everything inside Condense,
detection latency (triggering position → engine alert) is about **10 ms**.

![The LiveLane pipeline on Condense: simulator feeding three engines, all running](docs/screenshots/condense-pipeline.png)

Step-by-step deployment, variables and scenario switching: [docs/condense-setup.md](docs/condense-setup.md).

## How LiveLane uses Condense

- **Ingestion:** the vehicle simulator runs as a Condense **Input Connector** app and publishes ~83 positions per second.
- **Processing:** three Condense **Transform** apps (hazard detector, bubble engine, stop learner) consume the
  stream, keep per-vehicle state in event time, and publish zone lifecycle events and alerts.
- **Composition:** engines never call each other. The bubble engine subscribes to the hazard detector's zones
  topic, which is what makes the ambulance ↔ hazard cross-link work.
- **Operations:** apps are built from this repo in Condense's IDE, published as versioned Docker images and deployed
  onto the pipeline. We monitor them with Condense's logs and observability.
- **Latency:** with every stage on Condense, a triggering position becomes an alert in about **10 ms**.

## Challenges

- **Builds without PyPI:** Condense's build server timed out reaching pypi.org. Each app now bundles its two
  Python wheels and installs with `--no-index`.
- **ACL-safe Kafka:** the team ACL covers `sherlock-codes_*` topics and groups only, so idempotent producers
  are off and every consumer group carries the prefix.
- **Mixed clocks:** all windows use event time, so the 60× learn scenario and the real-time scenarios use the
  same engine code, but they must not run at the same time.
- **Making it look real:** routes are traced onto real roads, and the dashboard interpolates motion between
  updates and batches WebSocket traffic to 4 updates a second.

## Next steps

- Real telematics feeds (AIS-140 devices on Mumbai buses and ambulances) instead of the simulator.
- Deliver alerts to vehicles: a driver app or V2X, not just the dashboard.
- Persist zones and learned stops (Condense's Kafka → NATS → MongoDB connectors) so state survives restarts
  and builds up a city-wide hazard history.
- Use road topology ("ahead on the same road") instead of straight-line bearings.

## Thresholds

| Engine | Rule |
|---|---|
| Hazard | harsh brake = `accel_ms2 ≤ -4` above 5 km/h · 3 vehicles within 100 m in 5 min · zone radius 150 m · heals after 5 normal passes (≥ 25 km/h, no harsh brake) or 15 min · warns at 150 m–1 km, heading within 30° |
| Bubble | radius 500 m · "ahead" = bearing from ambulance within 60° of its heading · same way = heading diff < 45° · ignore positions older than 10 s · once per pair per 30 s · cross-link within 1 km and 30° |
| Learner | stop = < 2 km/h for 3 min · 3 vehicles within 120 m · known = within 250 m of a learned zone · suspicious = 10 min stop at an unknown place once 2 zones are learned · ambulances ignored |

## Limitations

- **All vehicle data is synthetic** and comes from our simulator (the data generator). Routes follow real Mumbai roads (OSRM on OpenStreetMap), but both directions share one carriageway line.
- Alerts go to the dashboard, not to real vehicles. Real delivery would need V2X or a driver app.
- Each engine keeps its state in memory and runs as a single instance. A restart forgets learned zones (it re-learns them from the stream). Production would checkpoint state, for example to MongoDB through a Condense connector.
- "Ahead" uses straight-line bearings, not road topology, so a parallel service road can occasionally count.
- The latency badge compares two machines' clocks (simulator and engine). It is accurate to the clock sync between them, usually a few ms.

## Declarations

- **AI tools:** Claude (Anthropic) was used as a coding assistant throughout. It wrote most of the code (simulator,
  engines, dashboard), the tests, the docs and the architecture diagram; commits it authored are attributed to
  "Claude" in the history. We checked the work by running the unit/scenario tests (`tests/`), running every
  scenario against the live Hackathon Kafka cluster and on Condense, and reviewing the engine logic and
  thresholds. The design, Mumbai scenarios, Condense setup and deployment were done by the team, and we take
  responsibility for everything submitted.
- **Libraries:** [confluent-kafka](https://github.com/confluentinc/confluent-kafka-python) (Apache 2.0), [FastAPI](https://fastapi.tiangolo.com) (MIT), [Uvicorn](https://www.uvicorn.org) (BSD-3), [python-dotenv](https://github.com/theskumar/python-dotenv) (BSD-3), [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2, vendored in `dashboard/static/vendor/leaflet`), [GSAP](https://gsap.com) 3.13 (GSAP Standard "no charge" license, vendored in `dashboard/static/vendor/gsap`) for UI motion, pytest (MIT).
- **Road geometry:** traced once with the public [OSRM](https://project-osrm.org) demo router (BSD-2) on OpenStreetMap data (`tools/trace_routes.py`).
- **Map data and tiles:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Basemaps: Esri World Dark Gray Canvas and World Imagery (© Esri, Maxar, Earthstar Geographics; keyless public tile services, attribution shown on the map), with the standard OSM tiles as a fallback. Fonts: Inter and JetBrains Mono (OFL) from Google Fonts.
- **Data:** synthetic only. No real people's locations.
- **Outside help:** one question in Discord #condense-help, answered by a Condense mentor (whether the workspace
  provides a NATS server: it doesn't). No other outside help.

## License

[MIT](LICENSE)
