"""Report the fixed-endpoint comparison of Android feature scenarios."""

import argparse
import json
import math
from pathlib import Path
from statistics import median
import sys

performance_dir = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(performance_dir))
from precision import compare_margin, metric_interval, ordered_pairs, read_sessions


SCENARIOS = ("mount", "update", "imageCacheRebind", "textInput", "scroll", "images")
TIMINGS = tuple(scenario + "ElapsedMs" for scenario in SCENARIOS)
JANK = "scrollJankPct"
CPU_CASES = ("mmkv", "mount", "update", "textInput", "selfSizingInput", "panInScroll", "panWithScroll", "androidViewLayout", "imageCacheRebind", "listEquivalentUpdate",
             "scrollViewTextMount", "scrollViewContentUpdate", "memoizedRerender")
COUNTERS = tuple(case + suffix for case in CPU_CASES for suffix in ("Cycles", "Instructions"))
# Photos decode on worker threads and reach the GPU on others, so their CPU work is the whole process's CPU time.
IMAGE_CPU = "imagesProcessCpuMs"
PRIMARY = (*TIMINGS, JANK, *COUNTERS, IMAGE_CPU)
PAINT = ("startupFcpMs", "startupLcpMs", "themeFirstDrawMs", "themeReadyMs")
MARGIN = 5
# A green check also needs an upper bound within the margin, but only where 64 pairs can give one. For unchanged code
# the interval of these metrics reaches more than half the margin to either side, at least on some ADC devices, so their
# bound crosses it by chance. Like the paint timings they fail the check only on a confirmed regression. MMKV work stays
# bounded by its instruction count. README: "Which metrics must rule out a regression".
REGRESSION_ONLY = (
    "mountElapsedMs", "updateElapsedMs", "imageCacheRebindElapsedMs", "imagesElapsedMs",
    *(case + "Cycles" for case in CPU_CASES), IMAGE_CPU,
)
BOUNDED = tuple(name for name in PRIMARY if name not in REGRESSION_ONLY)
FRAME_SUFFIXES = ("TotalFrames", "JankyFrames", "DroppedReports", "TotalFrameTimeMs", "DeadlineOverrunMs")
DIAGNOSTICS = [case + "ThreadCpuMs" for case in ("mmkv", *SCENARIOS)]
DIAGNOSTICS += ["scrollCycles", "scrollInstructions", "androidViewLayoutElapsedMs", "androidViewLayoutThreadCpuMs"]
DIAGNOSTICS += ["listEquivalentUpdateElapsedMs", "listEquivalentUpdateThreadCpuMs"]
DIAGNOSTICS += ["selfSizingInputElapsedMs", "selfSizingInputThreadCpuMs"]
DIAGNOSTICS += [case + suffix for case in ("panInScroll", "panWithScroll") for suffix in ("ElapsedMs", "ThreadCpuMs")]
DIAGNOSTICS += ["boxShadowMount" + suffix for suffix in ("ElapsedMs", "ThreadCpuMs", "Cycles", "Instructions")]
DIAGNOSTICS += ["scrollViewTextMountElapsedMs", "scrollViewTextMountThreadCpuMs"]
DIAGNOSTICS += ["scrollViewContentUpdateElapsedMs", "scrollViewContentUpdateThreadCpuMs"]
DIAGNOSTICS += ["haptics" + suffix for suffix in ("ElapsedMs", "ThreadCpuMs", "Cycles", "Instructions")]
DIAGNOSTICS += ["memoizedRerenderElapsedMs", "memoizedRerenderThreadCpuMs"]
DIAGNOSTICS += ["viewSize" + suffix for suffix in ("ElapsedMs", "ThreadCpuMs", "Cycles", "Instructions")]
DIAGNOSTICS += ["imagesCycles", "imagesInstructions"]
DIAGNOSTICS += [case + suffix for case in ("textInput", "selfSizingInput", "scroll", "panInScroll", "panWithScroll", "images") for suffix in FRAME_SUFFIXES]
# Memory after the first workload, then with every decoded photo of the image scenario still loaded.
PHOTO_MEMORY = ("PssBytes", "NativeHeapBytes", "GraphicsBytes", "HardwareBitmaps")
DIAGNOSTICS += ["processPssBytes", *("images" + suffix for suffix in PHOTO_MEMORY)]
# The same photos with `androidEnableHardwareBitmap`. This trades memory against a CPU cost that depends on the
# device, so the readings describe the trade and do not decide the comparison.
DIAGNOSTICS += ["hardwareImages" + suffix for suffix in ("ElapsedMs", "ProcessCpuMs", "ThreadCpuMs", "Cycles", "Instructions")]
DIAGNOSTICS += ["hardwareImages" + suffix for suffix in (*FRAME_SUFFIXES, *PHOTO_MEMORY)]
DIAGNOSTICS += ["linkingCanOpenURL" + suffix for suffix in ("ElapsedMs", "ThreadCpuMs", "Cycles", "Instructions")]
DIAGNOSTICS += ["links" + suffix for suffix in ("ElapsedMs", "ThreadCpuMs", "Cycles", "Instructions", *FRAME_SUFFIXES)]


def scroll_coverage(pairs):
    coverage = {"completeLaunches": 0, "emptyLaunches": 0, "droppedReports": 0}
    for number, launches in pairs.items():
        for position, (_, metrics) in launches.items():
            total = metrics["scrollTotalFrames"]
            janky = metrics["scrollJankyFrames"]
            dropped = metrics["scrollDroppedReports"]
            if any(value < 0 or int(value) != value for value in (total, janky, dropped)) or janky > total:
                raise ValueError(f"invalid scroll frame counts at pair {number}, position {position}")
            coverage["droppedReports"] += dropped
            if total == 0:
                coverage["emptyLaunches"] += 1
                continue
            if dropped == 0:
                coverage["completeLaunches"] += 1
            if JANK in metrics or dropped == 0:
                rate = metrics[JANK]
                expected = 100 * janky / total
                if not 0 <= rate <= 100 or not math.isclose(rate, expected, rel_tol=1e-9, abs_tol=1e-9):
                    raise ValueError(f"scroll jank percentage disagrees with frame counts at pair {number}, position {position}")
    return coverage


def descriptive_metrics(pairs):
    result = {}
    for name in DIAGNOSTICS:
        readings = {"baseline": [], "candidate": []}
        for launches in pairs.values():
            for arm, metrics in launches.values():
                if name in metrics:
                    readings[arm].append(metrics[name])
        if readings["baseline"] or readings["candidate"]:
            result[name] = {
                arm: {"median": median(values) if values else None, "samples": len(values)}
                for arm, values in readings.items()
            }
    return result


def analyze(folder):
    metadata = (folder / "session.json").read_text()
    session = json.loads(metadata)
    primary = (*PRIMARY, *PAINT) if session.get("paintBenchmarks") else PRIMARY
    count = session["pairs"]
    if type(count) is not int or session.get("adaptive") is not False:
        raise ValueError("expected a fixed pair count for the feature suite")
    if not session.get("finished") or session.get("completedPairs") != count:
        raise ValueError("feature suite ended before its fixed endpoint")

    raw = folder / "raw.jsonl"
    sessions = read_sessions([raw])
    lease = session["lease"]
    if set(sessions) != {lease}:
        raise ValueError("raw measurements must belong to the recorded lease")
    pairs = sessions[lease]
    coverage = scroll_coverage(pairs)
    launches = [metrics for pair in pairs.values() for _, metrics in pair.values()]
    counter_coverage = {name: sum(name in metrics for metrics in launches) for name in COUNTERS}
    unavailable = {}
    for name, complete in counter_coverage.items():
        if complete != 2 * count:
            unavailable[name] = f"complete PMU coverage on {complete}/{2 * count} launches"
    if coverage["completeLaunches"] != 2 * count:
        unavailable[JANK] = "incomplete scroll frame coverage"
    if session.get("paintBenchmarks"):
        for name in PAINT:
            complete = sum(name in metrics for metrics in launches)
            if complete != 2 * count:
                unavailable[name] = f"paint measurements on {complete}/{2 * count} launches"

    # Optional diagnostics and unavailable counters can differ between launches.
    # Keep all original pairs for every endpoint with complete evidence.
    measured = [name for name in primary if name not in unavailable]
    primary_pairs = {}
    for number, pair in pairs.items():
        primary_pairs[number] = {}
        for position, (arm, metrics) in pair.items():
            measurements = {name: metrics[name] for name in measured}
            primary_pairs[number][position] = (arm, measurements)
    samples = ordered_pairs(primary_pairs, count)
    if samples[0][0] != session["first"]:
        raise ValueError("first measured pair differs from the registered order")

    metrics = {}
    for name in primary:
        if name in unavailable:
            outcome = {
                "classification": "inconclusive", "changePct": None, "lowerPct": None, "upperPct": None,
                "radiusPp": None, "reason": unavailable[name],
            }
        else:
            outcome = metric_interval(samples, name, len(primary), MARGIN, absolute_pp=name == JANK)
        outcome["unit"] = "pp" if name == JANK else "%"
        metrics[name] = outcome
    diagnostics = descriptive_metrics(pairs)
    result = {
        "lease": lease, "pairs": count, "blocks": count // 2, "familywiseConfidence": 0.95,
        "margin": MARGIN, "metrics": metrics, "scrollFrameCoverage": coverage,
        "counterLaunches": counter_coverage, "completeCoverage": not unavailable, "diagnostics": diagnostics,
    }
    result["unresolved"] = unresolved(metrics)
    result["verdict"] = verdict(result)
    return result


def unresolved(metrics):
    # The bounded metrics whose interval still allows a regression above the margin.
    names = []
    for name in BOUNDED:
        upper = metrics[name]["upperPct"]
        if upper is None or compare_margin(upper, MARGIN) > 0:
            names.append(name)
    return names


def verdict(result):
    metrics = result["metrics"]
    if any(metric["classification"] == "regression" for metric in metrics.values()):
        return "regression"
    if not result["completeCoverage"]:
        return "incomplete coverage"
    if result["unresolved"]:
        return "needs review"
    return "within regression limits"


def markdown(result):
    lines = ["## Paired Android feature benchmarks", "", f"**Result:** {result['verdict']}.", ""]
    if result["verdict"] == "needs review":
        lines.extend(["Still allows a regression above the limit: " + ", ".join(result["unresolved"]) + ".", ""])
    lines.extend([
        "| Primary metric | Candidate change | Simultaneous 95% interval | Decision |",
        "|---|---:|---:|---|",
    ])
    for name, metric in result["metrics"].items():
        unit = metric["unit"]
        estimate = metric["changePct"]
        change = f"{estimate:+.2f} {unit}" if estimate is not None else "unavailable"
        low = metric["lowerPct"]
        high = metric["upperPct"]
        interval = f"[{low:+.2f}, {high:+.2f}] {unit}" if low is not None else "unavailable"
        decision = metric["classification"]
        if "reason" in metric:
            decision += " (" + metric["reason"] + ")"
        lines.append(f"| {name} | {change} | {interval} | {decision} |")
    lines.extend([
        "", "Every primary metric fails the check on a confirmed regression or missing readings. "
        "These also require an upper bound within the regression margin: " + ", ".join(BOUNDED) + ". "
        "The intervals of the others are too wide at this endpoint to give one.",
    ])
    coverage = result["scrollFrameCoverage"]
    launches = 2 * result["pairs"]
    lines.extend([
        "", f"At the fixed endpoint of {result['pairs']} pairs, each of {result['blocks']} AB/BA blocks "
        "contributes a mean log ratio for durations and hardware counters and a mean candidate-minus-baseline difference for scroll jank. "
        f"Median rank intervals share the 5% error budget across {len(result['metrics'])} primary outcomes on this device, "
        "assuming independent blocks with a common median effect. Regression requires the entire interval "
        "to exceed +5% time or CPU work, or +5 percentage points of janky frames.",
        "", "Scroll jank is the percentage of reported frames in the scroll interaction that exceeded their Android frame deadline.",
        f"Scroll frame reports covered {coverage['completeLaunches']}/{launches} launches in full. "
        f"{coverage['emptyLaunches']} launches had zero frames and the collector dropped {coverage['droppedReports']} reports.",
    ])
    if result["diagnostics"]:
        lines.extend(["", "### Descriptive readings", "",
                      "| Metric | Baseline median (samples) | Candidate median (samples) |", "|---|---:|---:|"])
        for name, readings in result["diagnostics"].items():
            cells = []
            for arm in ("baseline", "candidate"):
                entry = readings[arm]
                value = entry["median"]
                cells.append(f"{value:.5g} ({entry['samples']})" if value is not None else "unavailable (0)")
            lines.append(f"| {name} | {cells[0]} | {cells[1]} |")
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="directory containing session.json and raw.jsonl")
    parser.add_argument("--markdown", action="store_true", help="write a GitHub Markdown report")
    parser.add_argument("--fail-on-regression", action="store_true", help="exit 2 for a primary regression, 3 for incomplete coverage")
    parser.add_argument("--require-non-regression", action="store_true",
                        help="also exit 4 when a primary interval still allows a meaningful regression")
    args = parser.parse_args()
    try:
        result = analyze(args.folder)
    except (KeyError, ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")
    if args.markdown:
        print(markdown(result))
    else:
        print(json.dumps(result, indent=2, allow_nan=False))
    if args.fail_on_regression or args.require_non_regression:
        if result["verdict"] == "regression":
            sys.exit(2)
        if result["verdict"] == "incomplete coverage":
            sys.exit(3)
        if args.require_non_regression and result["verdict"] == "needs review":
            sys.exit(4)
