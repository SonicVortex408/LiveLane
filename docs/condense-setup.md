# Deploying LiveLane on Condense

This is how the four apps were deployed (Condense Core v3.0.0, Nov 2026). Each app is built from one
folder of this repo, and each app connects to Kafka itself using three environment variables.

| App | Folder | Publish as | Title | Docker image : version |
|---|---|---|---|---|
| `livelane-simulator` | `simulator/` | Input Connector | LiveLane Simulator | `livelane-simulator:1.0.0` |
| `livelane-hazard` | `hazard_detector/` | Transform | LiveLane Hazard Detector | `livelane-hazard:1.0.0` |
| `livelane-bubble` | `bubble_engine/` | Transform | LiveLane Bubble Engine | `livelane-bubble:1.0.0` |
| `livelane-learner` | `stop_learner/` | Transform | LiveLane Stop Learner | `livelane-learner:1.0.0` |

## Per app

1. **Applications → Create Application:** the name from the table, language Python. This opens the browser IDE.
2. **Terminal in the IDE** (☰ → Terminal → New Terminal), from `/home/condense/workspace`:
   ```bash
   GIT_ASKPASS= git -c credential.helper= clone --depth 1 https://github.com/SonicVortex408/LiveLane.git /tmp/livelane
   cp -r /tmp/livelane/<folder>/. .
   ls      # Dockerfile, main.py, kafka_util.py, geo.py, requirements.txt, wheels/ ...
   ```
3. **Add Variables:**

   | Name | Type | Default |
   |---|---|---|
   | `KAFKA_BOOTSTRAP` | String | `20.219.168.118:9093` |
   | `KAFKA_USERNAME` | String | `sherlock-codes` |
   | `KAFKA_PASSWORD` | **Password** | *(empty: entered at deploy time)* |
   | `SCENARIO` *(simulator only)* | String | `all` |

4. **Publish Application:** image name and version `1.0.0` from the table, "Publish as" from the table.
   The build installs Python packages from the bundled `wheels/` folder, because the build server
   could not reach PyPI reliably.
5. **Deploy:** enter the Title and the Kafka password, then click Deploy Application. The block appears on the pipeline.
6. **Logs:** set the line count, then click ▶. Engines print `consuming [...] as sherlock-codes_<engine>`, then their `ALERT ...` lines;
   the simulator prints `sent N positions`.

Run **one instance** of each engine (state is in memory) and **one simulator**. Stop any laptop copy
first: two copies in the same consumer group would split the vehicles between them.

## Switching scenario

The `learn` scenario runs a 60× clock, so it must not run at the same time as `all`. To record it:
edit the simulator's `SCENARIO` to `learn` and redeploy, record, then set it back to `all` and
restart the three engines.

## Changing code

Push to GitHub → in the app's IDE re-run the clone and copy → Publish a new version (`1.0.1`) →
switch the deployed block to it.
