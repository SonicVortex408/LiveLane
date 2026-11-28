# Message contracts

All messages are JSON objects. Times are epoch milliseconds. `ts` is **simulation (event) time**.
`sent_at`, `trigger_sent_at` and `processed_at` are wall-clock times, used only to measure latency.

## Position → `sherlock-codes_vehicle-positions` (key: `vehicle_id`)

```json
{"vehicle_id": "MH02-AMB-108", "type": "ambulance", "ts": 1764300015000,
 "lat": 19.0712, "lon": 72.8526, "speed_kmph": 68.4, "heading_deg": 13.2,
 "accel_ms2": 0.4, "ignition": true, "siren": true, "route": "weh_amb",
 "sent_at": 1764300015012}
```
`type` is one of `ambulance | truck | car | bus | bike`. A negative `accel_ms2` means braking.

## Zone → `sherlock-codes_zones` (key: `zone_id`)

```json
{"zone_id": "hz-12732:48570", "kind": "hazard", "action": "created",
 "lat": 19.0985, "lon": 72.8556, "radius_m": 150, "evidence": 3,
 "ts": 1764300106000, "expires_at": 1764301006000,
 "label": "Hazard: repeated hard braking", "trigger_sent_at": 1764300106003}
```
- `zone_id` prefix: `bub-<ambulance>` | `hz-<cell>` | `lz-<cell>`
- `kind`: `bubble | hazard | learned`; `action`: `created | updated | expired`
- expired events add a `reason` (`siren off`, `healed: 5 vehicles passed normally`, `timed out`, …)

## Alert → `sherlock-codes_alerts` (key: vehicle or zone id)

```json
{"alert_id": "a1b2c3d4e5f6", "kind": "AMBULANCE_APPROACH", "severity": "critical",
 "vehicle_id": "MH03-CX-7851", "zone_id": "bub-MH02-AMB-108",
 "lat": 19.0731, "lon": 72.8530, "message": "Ambulance 256 m behind - move left",
 "ts": 1764300050000, "trigger_ts": 1764300050000,
 "trigger_sent_at": 1764300050004, "processed_at": 1764300050391,
 "ambulance_id": "MH02-AMB-108", "distance_m": 256, "target_bearing": 193.0}
```
`target_bearing` (where present) is the bearing from the vehicle to the thing it is warned about.
The driver panel turns it into an arrow.

| kind | severity | raised by |
|---|---|---|
| AMBULANCE_APPROACH | critical | bubble engine |
| AMBULANCE_ROUTE_HAZARD | critical | bubble engine (cross-link) |
| HAZARD_CREATED | warning | hazard detector |
| HAZARD_AHEAD | warning | hazard detector |
| ZONE_LEARNED | info | stop learner |
| SUSPICIOUS_STOP | warning | stop learner |
