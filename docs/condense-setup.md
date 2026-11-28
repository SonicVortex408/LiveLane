# Deploying LiveLane on Condense

Some screens may differ from what is written here. If a step doesn't match, take a screenshot
(with the password hidden) and ask.

## Once

1. **Kafka portal** (kafka-sandbox.condense.io → Hackathon → Topics): create the 4 topics
   (`sherlock-codes_vehicle-positions` with 3 partitions, the other three with 1; replication 2;
   retention 1 day). Smoke test: Messaging → Publish a position, then Live subscription with
   consumer group **`sherlock-codes_console`** (not the pre-filled `console-…`).
2. **Condense console** (console.condense.io): connect the broker. Use Condense Kafka / Apache Kafka,
   bootstrap `20.219.168.118:9093`, `SASL_PLAINTEXT`, `SCRAM-SHA-512`, user `sherlock-codes`.
3. Connect GitHub and authorise this repo.

## Per app (hazard → bubble → learner → simulator)

| App name | Folder | Publish type | Extra ENVs |
|---|---|---|---|
| `livelane-hazard` | `hazard_detector/` | Transform | – |
| `livelane-bubble` | `bubble_engine/` | Transform | – |
| `livelane-learner` | `stop_learner/` | Transform | – |
| `livelane-simulator` | `simulator/` | Input connector | `SCENARIO=all` (or `learn` + `SPEED_UP=60`) |

For each one:
1. Applications → Create Application → this repo, branch `main`, folder as above, version `v1.0.0`.
2. ENVs panel: `KAFKA_BOOTSTRAP`, `KAFKA_USERNAME`, `KAFKA_PASSWORD` (**secret**).
3. Build, then read the log. Publish. Deploy onto the pipeline.
4. Open the block's logs and look for `consuming [...] as sherlock-codes_...`.
5. **Delete the draft** (max 5 drafts; idle drafts are deleted after 3 h).
6. Check the output in the Kafka portal under Messaging → Live subscription on `sherlock-codes_alerts`.

If the console can't build from a subfolder, split the apps into small repos (one folder each). The
code doesn't change.

Optional **Split** (no-code): input `sherlock-codes_alerts`, rule `severity` string equals
`critical` → `sherlock-codes_alerts-critical`. The dashboard de-duplicates by `alert_id`.

Code change: push → rebuild → publish `v1.0.1` → switch the deployed app to the new version.

Only run **one instance** of each engine (state is in memory) and **one simulator** at a time
(don't run the laptop and Condense copies together).
