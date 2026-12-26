"""Compare b1..b3 and c1..c3 from the timing plan in spec.md."""

import argparse
import csv
from pathlib import Path
from statistics import median

FIELDS = (
    "cpu js styleLayout gap maxLong peakRows rows count dom frame old host "
    "firstRow loadReady ready"
).split()


def read_run(path, large_only):
    rows = {}
    with path.open(encoding="utf8", newline="") as stream:
        for row in csv.DictReader(stream):
            scenario = row["scenario"]
            if large_only and (scenario or row["N"] != "20"):
                continue
            key = (row["N"], scenario or row["operation"])
            if row["mode"] != "time" or key in rows:
                raise ValueError(f"{path}: expected one timing sample for {key}")
            if scenario:
                if not row["ready"] or "model" not in row["next"]:
                    raise ValueError(f"{path}: incomplete search for {key}")
            elif int(row["priceRequests"]):
                raise ValueError(f"{path}: unexpected pricing request for {key}")
            rows[key] = row
    expected = 18 if large_only else 39
    if len(rows) != expected:
        raise ValueError(f"{path}: expected {expected} steps, got {len(rows)}")
    return rows


def summarize(root, large_only):
    runs = [read_run(root / f"{side}{i}" / "steps.csv", large_only)
            for side in "bc" for i in range(1, 4)]
    if any(run.keys() != runs[0].keys() for run in runs):
        raise ValueError("The six runs cover different steps")

    def value(group, key, field):
        samples = [float(run[key][field]) for run in group if run[key][field]]
        if not samples:
            return "-"
        result = median(samples)
        return str(result) if field == "gap" or large_only else str(round(result))

    yield "|数量 / 操作|" + "|".join(FIELDS) + "|"
    yield "|---|" + "---:|" * len(FIELDS)
    for key in runs[0]:
        cells = ["→".join(value(group, key, field) for group in (runs[:3], runs[3:]))
                 for field in FIELDS]
        yield "|" + " ".join(key) + "|" + "|".join(cells) + "|"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path,
                        default=Path(__file__).parent / "artifacts")
    parser.add_argument("--large-only", action="store_true",
                        help="Compare only the ordinary 20-account timing runs")
    args = parser.parse_args()
    print(*summarize(args.root, args.large_only), sep="\n")
