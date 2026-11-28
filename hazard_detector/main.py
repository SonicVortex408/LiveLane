"""LiveLane hazard detector (Condense transform app)."""
from hazard import HazardDetector
from kafka_util import T_POS, run_engine

if __name__ == "__main__":
    run_engine("hazard-detector", [T_POS], HazardDetector())
