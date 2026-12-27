"""Exercise analyze.mjs through its trace and CSV contracts without a build."""

import csv
import json
from pathlib import Path
import subprocess
import tempfile
import unittest


LAB = Path(__file__).resolve().parent
TARGET = "perf-model-0007"
ROW = "account:perf-0:" + TARGET
FULL = "1 model · 3 offers"


def analyze(*, frames=(), timeline=(), events=(), scenario="both"):
    trace = {
        "N": 3, "M": 8, "mode": "time", "success": True, "scenario": scenario,
        "requests": [], "heaps": [],
        "steps": [{
            "name": "during" if scenario else "clear",
            "start": 100, "end": 200, "before": {}, "after": {}, "mounted": 3,
        }],
        "t": {
            "events": events, "timeline": timeline, "long": [],
            "frames": [[time] for time in frames],
        },
    }
    artifacts = LAB / "artifacts"
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=artifacts) as tmp:
        run = Path(tmp)
        (run / "sample").mkdir()
        (run / "sample/data.json").write_text(json.dumps(trace), encoding="utf8")
        subprocess.run(["node", LAB / "analyze.mjs", run.name], check=True,
                       stdout=subprocess.DEVNULL)
        with (run / "steps.csv").open(encoding="utf8", newline="") as steps:
            return next(csv.DictReader(steps))


class Statistics(unittest.TestCase):
    def test_gap_uses_end_of_each_adjacent_pair(self):
        for frames, gap in [
            ([1, 95, 175, 200, 300], "80"),
            ([25, 100], "75"),
            ([120, 200], "80"),
            ([110], "0"),
        ]:
            with self.subTest(frames=frames):
                self.assertEqual(analyze(frames=frames, scenario="")["gap"], gap)

    def test_final_result_can_follow_step_and_load(self):
        result = analyze(events=[[110, "input", TARGET]], timeline=[
            [105, FULL, ROW, 3, False],
            [115, FULL, "account:perf-0:perf-model-0000", 3, False],
            [135, "1 model · 2 offers", ROW, 2, False],
            [150, FULL, ROW, 3, True],
            [240, FULL, ROW, 3, False],
            [260, FULL, ROW, 2, False],
        ])
        self.assertEqual(result["ready"], "240")
        self.assertEqual(result["loadReady"], "105")

    def test_missing_input_or_incomplete_result_stays_blank(self):
        for events, count in [([], FULL), ([[110, "input", TARGET]], "1 model · 2 offers")]:
            with self.subTest(events=events):
                result = analyze(events=events, timeline=[[130, count, ROW, 2, False]])
                self.assertEqual(result["ready"], "")


if __name__ == "__main__":
    unittest.main(verbosity=2)
