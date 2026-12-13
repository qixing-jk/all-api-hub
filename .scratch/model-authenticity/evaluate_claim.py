"""Offline model claim experiment. See evaluation.md for methodology and limits."""

import collections
import hashlib
import itertools
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

models = [
    "openai/gpt-5.4",
    "openai/gpt-5.4-mini",
    "openai/gpt-5.4-nano",
    "anthropic/claude-opus-4.6",
    "anthropic/claude-opus-4.7",
    "anthropic/claude-opus-4.8",
    "anthropic/claude-sonnet-4.6",
    "deepseek/deepseek-v4-pro",
    "deepseek/deepseek-v4-flash",
    "google/gemini-2.5-flash",
    "google/gemini-2.5-flash-lite",
]
models += [
    "openai/gpt-5.5",
    "openai/gpt-5.2",
    "openai/gpt-5.1",
    "anthropic/claude-opus-4.5",
    "anthropic/claude-sonnet-4.5",
    "anthropic/claude-sonnet-5",
    "anthropic/claude-haiku-4.5",
    "deepseek/deepseek-v3.2",
    "google/gemini-3.1-flash-lite",
]
tasks = [
    "num10-random",
    "num100-random",
    "num-favorite",
    "letter-random",
    "word-random",
    "color-random",
    "color-favorite",
    "animal-random",
    "city-random",
    "coin-flip",
]
cells = list(itertools.product(tasks, ["en", "ru", "zh", "ar"]))


# The first 11 labels are enrolled. Other labels only appear at evaluation time.
N = 11
F = [s.split("/")[0] for s in models]
MATCHED = [0, 3, 4, 5, 6]


def read_samples(filename):
    archive = Path(filename)
    if (
        hashlib.sha256(archive.read_bytes()).hexdigest()
        != "160104321694472ba328d48de6f6b93ee962d0e97fb4d212a023efa5a2de9f7c"
    ):
        raise ValueError("Expected Zenodo 21278557 pamela-publish-data.zip")
    with zipfile.ZipFile(archive) as z:
        return read_records(z)


def read_records(z):
    D = collections.defaultdict(list)
    use = {}
    for line in z.open("data/derived/normalized.jsonl"):
        r = json.loads(line)
        if (
            r["model"] not in models
            or r["task_id"] not in tasks
            or r["temperature"] != 1
        ):
            continue
        a = (
            r["color_canon"] or r["normalized"]
            if r["answer_class"] == "valid"
            else None
        )
        key = (models.index(r["model"]), cells.index((r["task_id"], r["lang"])))
        D[key].append((r["rep"], a, r["key"]))
        use[r["key"]] = None
    for path in z.namelist():
        if not path.endswith("/responses.jsonl"):
            continue
        for line in z.open(path):
            r = json.loads(line)
            if r["key"] in use:
                use[r["key"]] = r["usage"]
    assert len(use) == len(models) * 40 * 30 and all(use.values())
    X = []
    U = []
    for i in range(len(models)):
        X.append([])
        U.append([])
        for c in range(40):
            items = sorted(D[i, c])
            assert len(set(r for r, a, k in items)) == 30
            X[-1].append([a for r, a, k in items])
            U[-1].append(
                [
                    [use[k]["prompt_tokens"], use[k]["completion_tokens"]]
                    for r, a, k in items
                ]
            )
    return np.array(X, dtype=object), np.array(U, dtype=float)


def distribution(arr, v):
    p = np.array([[sum(a == b for b in r) for a in v] for r in arr], dtype=float)
    return p / np.maximum(1, p.sum(axis=1, keepdims=True))


def H(p):
    return -(p * np.log2(np.maximum(1e-24, p))).sum(axis=-1)


def js(p, q):
    m = (
        H((p[:, None, :] + q[None, :, :]) / 2)
        - (H(p[:, None, :]) + H(q[None, :, :])) / 2
    )
    m[p.sum(1) == 0, :] = np.nan
    m[:, q.sum(1) == 0] = np.nan
    return m


def gap(dist):
    """Positive when another enrolled identity is closer than the claim."""
    order = np.sort(dist, axis=-1)
    return dist - np.where(dist == order[:, :, :1], order[:, :, 1:2], order[:, :, :1])


def pairs(S, ids):
    """Weight each ordered within-family substitution equally."""
    return np.mean(
        [S[:, i, j].mean() for i in ids for j in range(N) if j != i and F[i] == F[j]]
    )


def rates(B):
    return np.array(
        [
            B[:, range(N), range(N)].mean(),
            pairs(B, range(N)),
            pairs(B, range(N, len(F))),
        ]
    )


def simulate(fold, X, U):
    idx = np.roll(np.arange(30), -10 * fold)
    rng = np.random.default_rng(1213)
    c, t = [np.array([rng.permutation(40) for _ in range(500)]) for _ in range(2)]
    results = {}
    for n, w in [(3, 8), (3, 16), (5, 16), (10, 8), (5, 24), (10, 24)]:
        cal = []
        test = []
        for i in range(40):
            v = sorted({x for x in X[:, i].ravel() if x is not None})
            ref = distribution(X[:N, i, idx[:10]], v)
            cal.append(js(distribution(X[:N, i, idx[10 : 10 + n]], v), ref))
            test.append(js(distribution(X[:, i, idx[20 : 20 + n]], v), ref))
        rawcal = np.nanmean(np.array(cal)[c[:, :w]], axis=1)
        rawtest = np.nanmean(np.array(test)[t[:, :w]], axis=1)
        rawcut = np.quantile(rawcal[:, range(N), range(N)], 0.99, axis=0)
        far = rawtest > rawcut
        A, B = gap(rawcal), gap(rawtest)
        assert np.isfinite(A).all() and np.isfinite(B).all()
        usage = (
            U[:N, :, idx[20 : 20 + n]]
            .sum(axis=2)[:, t[:, :w], :]
            .sum(axis=2)
            .transpose(1, 0, 2)
        )
        cut = np.maximum(np.quantile(A[:, range(N), range(N)], 0.99, axis=0), 0)
        warn = B > cut
        # Raw distance baseline at the same calibration quantile.
        if (w, n) == (16, 5):
            results["raw16x5"] = np.r_[
                rates(rawtest > rawcut),
                usage.mean(axis=(0, 1)),
                [w * n] * 3,
                usage[:, MATCHED].mean(axis=(0, 1)),
            ]
        results[str(w) + "x" + str(n)] = np.r_[
            rates(warn),
            usage.mean(axis=(0, 1)),
            [w * n] * 3,
            usage[:, MATCHED].mean(axis=(0, 1)),
        ]
        if (n, w) == (3, 8):
            early_far = far
            early = B
            low = usage
        if (n, w) == (5, 16):
            # Continue on all ties, conflicts and low separation. Values are exploratory.
            for margin in (0, 0.03, 0.06, 0.1):
                more = early >= -margin
                use = np.where(more[:, range(N), range(N), None], usage, low)
                results["24->80@" + str(margin)] = np.r_[
                    rates(warn & more),
                    use.mean(axis=(0, 1)),
                    24 + 56 * rates(more),
                    use[:, MATCHED].mean(axis=(0, 1)),
                ]
            more = (early >= -0.06) | early_far
            use = np.where(more[:, range(N), range(N), None], usage, low)
            # If only the absolute distance is unusual, abstain without alleging a switch.
            for outcome, flag in [
                ("alert", more & warn),
                ("inconclusive", more & ~warn & far),
                ("no-alert", ~more | (~warn & ~far)),
            ]:
                results["adaptive-" + outcome] = np.r_[
                    rates(flag),
                    use.mean(axis=(0, 1)),
                    24 + 56 * rates(more),
                    use[:, MATCHED].mean(axis=(0, 1)),
                ]
            assert np.allclose(
                sum(
                    results["adaptive-" + label][:3]
                    for label in ("alert", "inconclusive", "no-alert")
                ),
                1,
            )
    return results


if __name__ == "__main__":
    np.set_printoptions(suppress=True, linewidth=180)
    X, U = read_samples(sys.argv[1])
    folds = [simulate(k, X, U) for k in range(3)]
    print(
        "policy | false positive %, known & unknown substitution recall % | genuine input & output tokens | calls (genuine, known, unknown) | matched genuine input & output | min & max rates across folds"
    )
    for name in folds[0]:
        values = np.stack([f[name] for f in folds])
        values[:, :3] *= 100
        print(
            name,
            "avg",
            np.round(values.mean(axis=0), 2),
            "min",
            np.round(values[:, :3].min(axis=0), 2),
            "max",
            np.round(values[:, :3].max(axis=0), 2),
        )
