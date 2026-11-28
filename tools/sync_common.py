"""Copy common/kafka_util.py and common/geo.py into every app folder.

Condense builds each app from its own folder, so each one carries its own
copy. Edit the files in common/, then run:  python tools/sync_common.py
"""
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPS = ["simulator", "hazard_detector", "bubble_engine", "stop_learner", "dashboard"]
HEADER = "# GENERATED from common/{name} by tools/sync_common.py - edit common/, not this copy\n"

for app in APPS:
    for name in ("kafka_util.py", "geo.py"):
        src = os.path.join(ROOT, "common", name)
        dst = os.path.join(ROOT, app, name)
        with open(src) as f:
            body = f.read()
        with open(dst, "w") as f:
            f.write(HEADER.format(name=name) + body)
    print("synced", app)
