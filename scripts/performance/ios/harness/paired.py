"""Compare two staged Release Harness builds on one booted iOS simulator in successive AB/BA blocks."""

import argparse
from datetime import datetime, timezone
from http.server import HTTPServer
import json
import os
from pathlib import Path
import platform
import plistlib
import secrets
import statistics
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import compare as fixture
from run import ReportHandler, capture, verify

ARMS = fixture.ARMS


def identify_app(app, name):
    with (app / "Info.plist").open("rb") as stream:
        info = plistlib.load(stream)
    if "iPhoneSimulator" not in info["CFBundleSupportedPlatforms"]:
        raise ValueError(f"{app}: expected an iOS Simulator build")
    revision = info.get("NitroPerfRevision")
    benchmark = info.get("NitroPerfBenchmark")
    bundle = info["CFBundleIdentifier"]
    if not revision or not benchmark or not bundle.endswith("." + name):
        raise ValueError(f"{app}: expected a build staged with stage.py --arm {name}")
    if not (app / "main.hbc").is_file():
        raise ValueError(f"{app}: expected a Release build with compiled bytecode")
    return {"bundleID": bundle, "revision": revision, "benchmark": benchmark}


def launch_metrics(report):
    # Frame-paced workloads wait for the display, so only CPU time on the thread is compared.
    windows = report["windows"] + [interaction["window"] for interaction in report["interactions"]]
    return {f"{window['name']}.threadCpuNs": round(window["threadCpuMs"] * 1e6) for window in windows}


def typing_summary(rows):
    summary = {}
    for name in ARMS:
        readings = [reading for row in rows if row["variant"] == name for reading in row["report"]["interactions"]]
        late = [reading["lateFrames"] for reading in readings]
        summary[name] = {
            "launches": len(readings), "editFrames": sum(reading["editFrames"] for reading in readings),
            "lateFrames": sum(late), "lateFramesPerLaunch": [min(late), statistics.median(late), max(late)],
            "medianElapsedMs": statistics.median(reading["window"]["elapsedMs"] for reading in readings),
        }
    return summary


def typing_markdown(typing, loads):
    rows = [
        "", "### Typing into the self-sizing input", "",
        "| Arm | Launches | Frames that drew an edit | Drawn at the input's old size | Per launch (min, median, max) | Median window |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for name in ARMS:
        arm = typing[name]
        low, median, high = arm["lateFramesPerLaunch"]
        rows.append(f"| {name} | {arm['launches']} | {arm['editFrames']} | {arm['lateFrames']} | "
                    f"{low:g}, {median:g}, {high:g} | {arm['medianElapsedMs']:.0f} ms |")
    rows.extend(["", "A frame counts as drawn at the old size when the display phase of its commit finds new text in an input "
                 "that is no wider than before the edit. The window covers 29 edits and 29 frames, so its length shows the frame pacing.",
                 "", f"Host load average over one minute before each launch: min {min(loads):.1f}, "
                 f"median {statistics.median(loads):.1f}, max {max(loads):.1f} on {os.cpu_count()} logical CPUs."])
    return "\n".join(rows) + "\n"


def session_plan(args):
    arms = {name: identify_app(getattr(args, name), name) for name in ARMS}
    if arms["baseline"]["benchmark"] != arms["candidate"]["benchmark"]:
        raise ValueError("The two builds embed different benchmark sources. Stage both from one revision of stage.py.")
    comparing_revisions = arms["baseline"]["revision"] != arms["candidate"]["revision"]
    return {
        "mode": "Release Harness comparison" if comparing_revisions else "Release Harness A/A calibration",
        "thread": "main", "pairs": args.pairs, "looks": fixture.planned_looks(args.pairs), "warmupPairs": 2,
        "first": secrets.choice(ARMS), "arms": arms, "simulator": fixture.simulator_metadata(args.device),
        "host": {
            "arch": platform.machine(), "macOS": fixture.run("sw_vers", "-productVersion"),
            "hostBuild": fixture.run("sw_vers", "-buildVersion"), "xcode": fixture.run("xcodebuild", "-version"),
            "cpu": fixture.run("sysctl", "-n", "machdep.cpu.brand_string"), "logicalCPUs": os.cpu_count(),
        },
        "startedAt": datetime.now(timezone.utc).isoformat(), "completedPairs": 0, "status": "running",
    }


def compare(args):
    if args.pairs < 2 or args.pairs % 2:
        raise ValueError("Choose an even number of at least two measured pairs")
    session = session_plan(args)
    args.output.mkdir(parents=True, exist_ok=False)
    state_path = args.output / "session.json"
    fixture.write_json(state_path, session)
    log = args.output / "launch.log"
    measurements = []
    measured_rows = []
    summaries = []
    try:
        for name in ARMS:
            fixture.simctl("install", args.device, str(getattr(args, name)), timeout=180)
        first_order = ARMS if session["first"] == "baseline" else ARMS[::-1]
        with HTTPServer(("127.0.0.1", 19875), ReportHandler) as server, (args.output / "raw.jsonl").open("x") as raw:
            server.timeout = 1
            for phase, count in (("warmup", session["warmupPairs"]), ("measurement", args.pairs)):
                start = time.monotonic()
                for pair in range(1, count + 1):
                    order = first_order if pair % 2 else first_order[::-1]
                    metrics = {}
                    for position, name in enumerate(order, 1):
                        arm = session["arms"][name]
                        load = os.getloadavg()[0]
                        report = capture(server, args.device, arm["bundleID"], log)
                        verify(report)
                        if arm.setdefault("frameworkId", report["frameworkId"]) != report["frameworkId"]:
                            raise ValueError(f"The {name} build reported two compiled framework identities")
                        row = {"phase": phase, "pair": pair, "position": position, "variant": name,
                               "completedSeconds": time.monotonic() - start, "hostLoad1m": load, "report": report}
                        raw.write(json.dumps(row, allow_nan=False) + "\n")
                        raw.flush()
                        metrics[name] = launch_metrics(report)
                        if phase == "measurement":
                            measured_rows.append(row)
                    if phase == "measurement":
                        measurements.append(metrics)
                        session["completedPairs"] = pair
                        if pair in session["looks"]:
                            names = list(metrics["baseline"])
                            comparisons = len(names) * len(session["looks"])
                            summaries.append({
                                "pairs": pair, "elapsedSeconds": time.monotonic() - start,
                                "metrics": {name: fixture.metric_summary(measurements, name, comparisons) for name in names},
                            })
                            print(f"Completed {pair}/{args.pairs} pairs", flush=True)
        achieved = fixture.precision(summaries)
        typing = typing_summary(measured_rows)
        loads = [row["hostLoad1m"] for row in measured_rows]
        fixture.write_json(args.output / "results.json", {
            "familywiseConfidence": 0.95, "looks": summaries, "precision": achieved,
            "typing": typing, "hostLoad1m": [min(loads), statistics.median(loads), max(loads)],
        })
        summary = fixture.markdown(session, summaries, achieved) + typing_markdown(typing, loads)
        (args.output / "summary.md").write_text(summary)
        print(summary)
        session["status"] = "completed"
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, subprocess.SubprocessError) as error:
        session["status"] = "failed"
        session["error"] = str(error)
        raise
    finally:
        session["finishedAt"] = datetime.now(timezone.utc).isoformat()
        fixture.write_json(state_path, session)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", required=True, help="UDID of one booted simulator")
    for name in ARMS:
        parser.add_argument("--" + name, type=Path, required=True, help=f"Example .app staged with stage.py --arm {name}")
    parser.add_argument("--pairs", type=int, default=32)
    parser.add_argument("--output", type=Path, required=True, help="New directory for raw launches, session metadata and comparison")
    args = parser.parse_args()
    try:
        compare(args)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, subprocess.SubprocessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
