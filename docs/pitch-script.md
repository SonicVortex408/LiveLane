# LiveLane: pitch video script (≤ 5:00)

The order follows the kickoff brief: problem and solution → backend (ingestion, transform, output) → hosted on
Condense → frontend → why it should win. The spoken text is about 590 words, which fits 5 minutes at a calm pace
with pauses for the demo.

**Before recording**
- All 4 Condense blocks green; simulator `SCENARIO=all`; dashboard open, reloaded 2+ minutes earlier so it's populated.
- Have ready: `docs/architecture.png`, the Condense canvas, logs of each app, the Kafka portal (Messaging → subscribe
  to `sherlock-codes_alerts`, group `sherlock-codes_console`).
- Hide every password field (eye icon off). Close Discord/notifications. Voice on in the dashboard.
- Record each scene as its own clip; join them afterwards (Clipchamp on Windows is free).
- The cross-link fires about 4 minutes into each 8-minute cycle: start recording scene 5 just before that.
- Record the `learn` clip (scene 6) last: switch the simulator to `SCENARIO=learn`, record about 3 minutes, then switch back.

---

## Scene 1: Problem and solution (0:00–0:40)

**Screen:** dashboard, Satellite view zoomed on the WEH near the airport, cars moving.

> "Every monsoon in Mumbai, the same subways flood, potholes open up overnight on the Western Express Highway,
> and ambulances lose minutes in traffic. Yet geofences, the zones that trigger vehicle alerts, are drawn by hand
> and never change.
>
> In LiveLane, the live data creates the geofences. A bubble moves with every ambulance, hazard zones appear
> where vehicles brake hard and heal when traffic flows, and a fleet's regular stops are learned, so an unusual
> stop stands out. It's for drivers, control rooms and emergency services."

## Scene 2: Backend (0:40–1:40)

**Screen:** `docs/architecture.png` full screen. Point with the cursor as you go.

> "**Ingestion:** a simulator drives 65 vehicles along real Mumbai roads and sends about 65 position events a
> second into a Kafka topic. All vehicle data in this demo is simulated.
>
> **Transform:** three engines consume that stream. The *hazard detector* creates a zone when three vehicles brake
> hard within 100 metres, and heals it after five pass normally. The *bubble engine* puts a 500-metre bubble
> around any ambulance with its siren on and warns cars ahead. The *stop learner* learns where trucks regularly
> stop and flags long stops anywhere else.
>
> **Output:** the engines publish to `zones` and `alerts` topics. They never call each other, but the bubble engine
> also reads the hazard zones, so it can warn about a hazard ahead of an ambulance. It's rule-based stream
> processing in event time, not AI."

## Scene 3: Hosted on Condense (1:40–2:15)

**Screen:** Condense Pipelines canvas (4 green blocks) → click Hazard Detector → Logs → Bubble Engine logs
(show `AMBULANCE_ROUTE_HAZARD`) → Kafka portal Messaging with alerts arriving.

> "The whole pipeline runs on Condense: the simulator as an input connector, the engines as transforms, each
> built from our GitHub repo in Condense's IDE and deployed as a versioned image. They're linked through Kafka
> topics. Here the hazard detector creates zones, here the bubble engine flags a hazard on the ambulance's route
> from that output, and here the alerts arrive live on Kafka, about ten milliseconds after the triggering event."

## Scene 4: Frontend, waterlogging (2:15–2:55)

**Screen:** dashboard. Zoom to the Andheri Subway. Wait for the hazard to appear (radar rings + banner), then
click a car approaching it.

> "The command centre only displays what the engines publish. At the Andheri Subway, vehicles are braking hard.
> Nobody drew this zone: the vehicles did. Here's the driver's-eye view of a car approaching it: warning,
> direction, distance. When the water clears, the zone heals by itself."

*(If healing isn't on camera, say: "When traffic flows again, the zone heals itself and it moves to history here.")*

## Scene 5: Frontend, ambulance and cross-link (2:55–3:55)

**Screen:** dashboard, Dark or Satellite, WEH between Bandra and Vile Parle. Click the ambulance. Let the
cross-link fire (red route, distance tag, emergency panel, voice).

> "Now the ambulance, MH-01 108, heading north on the Western Express Highway with its siren on. The blue bubble
> moves with it, and cars ahead of it light up and get 'Ambulance behind, move left'. [let the voice play]
>
> And this is the moment where the three features become one system: the bubble engine has spotted the Vile Parle
> hazard zone, created by other vehicles' braking, about a kilometre ahead on the ambulance's route. The control room
> sees the route, the hazard and the distance, and the panel switches to emergency priority, so the dispatcher can
> divert the ambulance before it gets stuck."

## Scene 6: Frontend, learned zones (3:55–4:25)

**Screen:** dashboard during the `learn` scenario, EEH in view. Zones appear, then the suspicious-stop marker.

> "On the Eastern Express Highway, a truck fleet runs live alongside everything else. Here it's sped up sixty
> times: three regular stops are learned from the fleet's own behaviour, the Vikhroli depot, the Ghatkopar fuel
> pump and the Mulund check naka. Then a truck stops at Bhandup, where the fleet never stops, and it's flagged
> straight away. In the live pipeline the same thing happens in real time, every half hour."

## Scene 7: Why LiveLane should win (4:25–5:00)

**Screen:** dashboard overview with the KPI strip, or the canvas.

> "Why LiveLane? Geofences created by the data itself, which move, heal and learn. Truly real-time, about ten
> milliseconds end to end on Condense. And a real Mumbai problem. The limits: the data is simulated, alerts go to a
> dashboard rather than vehicles, and state lives in memory. Next: real telematics, alerts delivered to drivers,
> and zone history through Condense connectors. Thank you."

---

**After recording:** keep it ≤ 5:00, upload unlisted to YouTube or as a Google Drive link that anyone with the link
can view, then open it in a private window to check.
