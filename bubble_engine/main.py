"""LiveLane bubble engine (Condense transform app)."""
from bubble import BubbleEngine
from kafka_util import T_POS, T_ZONES, run_engine

if __name__ == "__main__":
    run_engine("bubble-engine", [T_POS, T_ZONES], BubbleEngine())
