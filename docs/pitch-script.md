# LiveLane: pitch video script (≤ 5:00)

The order follows the kickoff brief: problem and solution → backend (ingestion, transform, output) → hosted on
Condense → frontend → why it should win. The spoken text is about 600 words, which fits 5 minutes at a calm pace
with pauses for the demo.

**Before recording**
- All 4 Condense blocks green; simulator `SCENARIO=all`; dashboard open, reloaded 2+ minutes earlier so it's populated.
- Have ready: `docs/architecture.png`, the Condense canvas, logs of each app, the Kafka portal (Messaging → subscribe
  to `sherlock-codes_alerts`, group `sherlock-codes_console`).
- Hide every password field (eye icon off). Close Discord/notifications. Voice on in the dashboard.
- Record each scene as its own clip; join them afterwards (Clipchamp on Windows is free).
- The cross-link fires about 3½ minutes into each 8-minute cycle: start recording scene 5 just before that.
- Record the `learn` clip (scene 6) last: switch the simulator to `SCENARIO=learn`, record about 3 minutes, then switch back.

---

## Scene 1: Problem and solution (0:00–0:40)

**Screen:** dashboard, Satellite view zoomed on the WEH near the airport, cars moving.

> "Every monsoon in Mumbai, the same subways flood, potholes open up overnight on the Western Express Highway,
> and ambulances lose minutes in traffic. Geofences, the virtual zones that trigger alerts for vehicles, are
> drawn by hand and never change. Roads don't work like that.
>
> LiveLane is a real-time platform where the geofences are created by the live data itself. A bubble moves with
> every ambulance. Hazard zones appear where vehicles brake hard, and heal when traffic flows again. And a truck
> fleet's regular stops are learned automatically, so an unusual stop stands out. It's built for drivers,
> city and fleet control rooms, and emergency services."

## Scene 2: Backend (0:40–1:40)

**Screen:** `docs/architecture.png` full screen. Point with the cursor as you go.

> "Here's the backend. **Ingestion:** a simulator generates synthetic traffic, 53 vehicles on real Mumbai roads,
> the Western Express Highway, the Andheri Subway and the Eastern Express Highway, about 55 position events a
> second into the `vehicle-positions` Kafka topic. All vehicle data in this demo is simulated.
>
> **Transform:** three engines consume that stream. The *hazard detector* creates a zone when three different
> vehicles brake hard within 100 metres in five minutes, warns vehicles heading into it, and heals the zone once
> five vehicles pass normally. The *bubble engine* draws a 500-metre bubble around any ambulance with its siren on
> and warns cars ahead of it going the same way. The *stop learner* learns where trucks regularly stop and flags
> long stops anywhere else.
>
> **Output:** every engine publishes to a `zones` topic and an `alerts` topic. The engines never call each other.
> But the bubble engine also reads the zones topic, so when a hazard lies ahead of an ambulance, it warns the
> control room. Everything uses event time, so it's deterministic and replayable. It's rule-based stream
> processing, not AI, and every threshold is in the README."

## Scene 3: Hosted on Condense (1:40–2:15)

**Screen:** Condense Pipelines canvas (4 green blocks) → click Hazard Detector → Logs → Bubble Engine logs
(show `AMBULANCE_ROUTE_HAZARD`) → Kafka portal Messaging with alerts arriving.

> "The whole pipeline runs on Condense. The simulator is an input connector app, and the three engines are
> transform apps. Each one was built from our GitHub repo in Condense's IDE, published as a versioned Docker
> image and deployed to this pipeline. They're linked through Kafka topics. Here the hazard detector is creating
> zones, and here the bubble engine has just flagged a hazard on the ambulance's route, using the hazard
> detector's output. And here are those alerts arriving live on the Kafka topic. From a position event to an
> alert takes about ten milliseconds."

## Scene 4: Frontend, waterlogging (2:15–2:55)

**Screen:** dashboard. Zoom to the Andheri Subway. Wait for the hazard to appear (radar rings + banner), then
click a car approaching it.

> "This is the LiveLane command centre. It only displays what the Condense engines publish. Here at the Andheri
> Subway, vehicles have started braking hard. Nobody drew this zone: the vehicles did. Detection took
> [read the badge] milliseconds. Here's the driver's-eye view of a car approaching it: the warning, the direction
> and the distance. When the water clears, five cars pass normally, and the zone heals by itself. You can see it in
> the zone lifecycle."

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

> "On the Eastern Express Highway, a truck fleet runs at sixty-times speed. Three regular stops are learned from the
> fleet's own behaviour: the Vikhroli depot, the Ghatkopar fuel pump and the Mulund check naka. Then one truck stops
> for ten minutes at Bhandup, a place none of the fleet ever stops, and it's flagged straight away."

## Scene 7: Why LiveLane should win (4:25–5:00)

**Screen:** dashboard overview with the KPI strip, or the canvas.

> "Why LiveLane? Its geofences are created by the data itself: they move, heal and learn. It's truly real-time:
> about ten milliseconds from event to alert, end to end on Condense. And it solves a real Mumbai problem for
> drivers, control rooms and emergency services. To be clear about the limits: the data is simulated, alerts go to a
> dashboard rather than real vehicles, and engine state lives in memory. Next, we'd connect real telematics, deliver
> alerts to drivers, and archive zones through Condense connectors. Thank you."

---

**After recording:** keep it ≤ 5:00, upload unlisted to YouTube or as a Google Drive link that anyone with the link
can view, then open it in a private window to check.
