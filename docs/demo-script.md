# Pitch video (≤ 5 min, jury's order)

| Time | Section | Show / say |
|---|---|---|
| 0:00–0:40 | Problem & solution | Every monsoon the same subways flood and ambulances get stuck. Geofences are drawn by hand and never change. LiveLane's three living fences, and who uses them. |
| 0:40–1:40 | Backend | Architecture diagram (`docs/architecture.png`): simulator → `_vehicle-positions` → three engines → `_zones`, `_alerts` → dashboard. Rule-based and event-time. **Say that the vehicle data is simulated.** |
| 1:40–2:10 | Hosted on Condense | Pipeline canvas with every block green. Live messages in the Kafka portal's Messaging page. |
| 2:10–4:20 | Frontend demo | **Waterlogging**: Andheri Subway, 3 brakes → red zone + "detected in N ms" → approaching bus warned → water recedes, zone heals. **Ambulance**: blue bubble sweeps the WEH, cars ahead light up, open a car's driver panel with voice on ("Ambulance 250 metres behind, move left"). **Cross-link**: banner "hazard 990 m ahead on ambulance route". **Learn** (60×): zones bloom on the EEH, rogue truck flagged. |
| 4:20–5:00 | Why it should win | The data draws the geofences · real-time (show the latency counter) · a real Mumbai problem · honest limits: simulated data, dashboard delivery, in-memory state. Next: real telematics, V2X. |

Recording tips: run `--scenario all` for the first three beats (the cross-link fires about 4 min after
start), then restart the simulator with `--scenario learn`. Record each beat as its own clip. Click
**Voice on** before the driver-panel clip. Hide the password everywhere.
