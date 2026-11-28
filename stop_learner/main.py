"""LiveLane stop learner (Condense transform app)."""
from kafka_util import T_POS, run_engine
from learner import StopLearner

if __name__ == "__main__":
    run_engine("stop-learner", [T_POS], StopLearner())
