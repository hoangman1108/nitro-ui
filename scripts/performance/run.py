"""Install both instrumented APKs and run a paired Harness experiment on one ADC lease."""

import argparse
import hashlib
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
import subprocess
from zipfile import ZipFile

from install import install
from suite_sources import suite_digest
from precision import DEFAULT_MAX_PAIRS, PrecisionPlan, evaluate_precision


HERE = Path(__file__).resolve().parent
WORKLOAD = Path("apps/example/src/performance/workloads.tsx")
VARIANTS = ("baseline", "candidate")


def output(command):
    return subprocess.check_output(command, text=True, timeout=120).strip()


def now():
    return datetime.now(timezone.utc).isoformat()


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as data:
        for chunk in iter(lambda: data.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def describe_apks(builds, staged_fixture=None, *, suite=False):
    arms = {}
    for variant in VARIANTS:
        root, apk = builds[variant]
        if staged_fixture is None:
            fixture = root / WORKLOAD
            revision = output(["git", "-C", root, "rev-parse", "HEAD"])
        else:
            fixture = staged_fixture
            revision = str(root)
            if not re.fullmatch(r"[a-f0-9]{40}", revision):
                raise ValueError(f"Expected the immutable {variant} commit SHA for a prebuilt APK")
        arms[variant] = {
            "applicationId": f"com.margelo.nitroui.example.{variant}",
            "ref": revision,
            "apkSha256": sha256(apk),
            "fixtureSha256": sha256(fixture),
        }
        if suite:
            arms[variant]["suiteSha256"] = suite_digest(fixture)
    if suite and arms["baseline"]["suiteSha256"] != arms["candidate"]["suiteSha256"]:
        raise ValueError("The baseline and candidate must embed the same benchmark suite")
    same_workload = arms["baseline"]["fixtureSha256"] == arms["candidate"]["fixtureSha256"]
    if not same_workload:
        raise ValueError("The baseline and candidate must embed the same workload source")
    return arms


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for variant in VARIANTS:
        parser.add_argument(f"--{variant}", required=True, nargs=2, type=Path, metavar=("CHECKOUT_OR_SHA", "APK"))
    parser.add_argument("--staged-fixture", type=Path, help="Trusted fixture for prebuilt APKs, with a commit SHA per arm")
    parser.add_argument("--pairs", type=int, default=DEFAULT_MAX_PAIRS, help="Maximum number of measured pairs")
    parser.add_argument("--target-pp", type=float, default=5.0, help="Precision target in percentage points")
    parser.add_argument("--suite", action="store_true", help="Measure mount, updates, text input, scroll and photos at a fixed pair count")
    parser.add_argument("--thread-counters", action="store_true", help="Open PerformanceAnalytics thread windows in each workload")
    parser.add_argument("--fixed", action="store_true", help="Complete every pair for calibration")
    parser.add_argument("--candidate-read-passes", type=int, default=128, help="128 for ordinary PR comparisons")
    parser.add_argument("--first", choices=VARIANTS, default="baseline")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.suite and not args.fixed:
        parser.error("--suite requires --fixed")
    if args.pairs < 2 or args.pairs % 2:
        parser.error("--pairs must be a positive even number")
    if args.candidate_read_passes <= 0:
        parser.error("--candidate-read-passes must be positive")
    plan = None
    if not args.suite and (args.pairs >= 20 or not args.fixed):
        try:
            plan = PrecisionPlan(max_pairs=args.pairs, target_pp=args.target_pp)
        except ValueError as error:
            parser.error(str(error))
    serial = os.environ["ANDROID_SERIAL"]
    lease = os.environ["ADC_LEASE_ID"]
    builds = {variant: getattr(args, variant) for variant in VARIANTS}
    if args.suite and args.staged_fixture is None:
        # Both APKs must run the same workload, including when the base predates useViewSize.
        hook = Path("packages/nitro-ui-renderer/src/hooks/useViewSize.ts")
        if all((root / hook).is_file() for root, _ in builds.values()):
            os.environ["NITRO_BENCHMARK_VIEW_SIZE"] = "1"
    try:
        arms = describe_apks(builds, args.staged_fixture, suite=args.suite)
    except ValueError as error:
        parser.error(str(error))
    for variant, arm in arms.items():
        arm["readPasses"] = args.candidate_read_passes if variant == "candidate" else 128
    leases = json.loads(output(["adc", "leases"]))["leases"]
    device = next(item["device_id"] for item in leases if item["id"] == lease)
    apks = {variant: apk for variant, (_, apk) in builds.items()}
    run_experiment(arms, apks, serial=serial, session=lease, device=device, directory=args.output, first=args.first,
                   max_pairs=args.pairs, adaptive=not args.fixed, plan=plan, launcher=["bun", HERE / "launch.ts"],
                   thread_counters=args.thread_counters, suite=args.suite)


def run_experiment(arms, apks, *, serial, session, device, directory, first, max_pairs, adaptive, plan, launcher, thread_counters=False, suite=False):
    adb = ["adb", "-s", serial]
    directory.mkdir(parents=True, exist_ok=False)
    props = ("ro.build.fingerprint", "ro.product.cpu.abi", "ro.product.model", "ro.hardware", "ro.build.version.sdk")
    metadata = {
        "started": now(), "lease": session, "deviceId": device,
        "properties": {key: output([*adb, "shell", "getprop", key]) for key in props},
        "cpusOnline": output([*adb, "shell", "cat", "/sys/devices/system/cpu/online"]),
        "pairs": max_pairs, "first": first, "positiveControl": arms["candidate"]["readPasses"] != 128,
        "buildType": "release", "adaptive": adaptive, "threadCounters": thread_counters or suite, "suite": suite,
        "precisionPlan": plan.as_dict() if plan else None, "precisionLooks": [],
        "arms": arms,
    }
    if suite:
        metadata["paintBenchmarks"] = True
    write_json(directory / "session.json", metadata)

    device_abi = metadata["properties"]["ro.product.cpu.abi"]
    for variant, apk in apks.items():
        with ZipFile(apk) as archive:
            app_abis = {entry.split("/")[1] for entry in archive.namelist()
                        if entry.startswith("lib/") and entry.endswith(".so")}
        if device_abi not in app_abis:
            raise ValueError(f"{variant} provides {sorted(app_abis)}, device {device} has native ABI {device_abi}")

    for variant in VARIANTS:
        apk = apks[variant]
        install(adb, apk)
        package = arms[variant]["applicationId"]
        path = output([*adb, "shell", "pm", "path", package])
        if not path.startswith("package:") or "\n" in path:
            raise ValueError(f"APK did not install as {package}")
        installed_apk = path.removeprefix("package:")
        checksum = output([*adb, "shell", "sha256sum", installed_apk])
        if checksum.split()[0] != arms[variant]["apkSha256"]:
            raise ValueError(f"The installed {package} differs from {apk}")
        cleared = output([*adb, "shell", "pm", "clear", package])
        if cleared != "Success":
            raise ValueError(f"Could not clear {package} before warmup: {cleared}")

    first_order = VARIANTS if first == "baseline" else VARIANTS[::-1]
    raw_path = directory / "raw.jsonl"
    with raw_path.open("x") as raw:
        for pair in range(max_pairs + 1):
            # Pair zero warms both arms. Reverse the order for each subsequent pair.
            order = first_order if pair % 2 else first_order[::-1]
            for position, variant in enumerate(order, start=1):
                package = arms[variant]["applicationId"]
                name = f"pair-{pair:02d}-{position}-{variant}" if pair else f"warmup-{variant}"
                result_file = directory / f"{name}.json"
                passes = arms[variant]["readPasses"]
                command = [*launcher, serial, package, result_file.resolve(), str(passes)]
                if suite:
                    command.append("suite")
                elif thread_counters:
                    command.append("counters")
                started = now()
                print(f"{started} {name}", flush=True)
                try:
                    subprocess.run(command, check=True, timeout=180)
                finally:
                    subprocess.run([*adb, "shell", "am", "force-stop", package], check=True, timeout=30)
                result = json.loads(result_file.read_text())
                if result["fixtureSha256"] != arms[variant]["fixtureSha256"] or result["readPasses"] != passes:
                    raise ValueError(f"{name} ran a different workload from the planned one")
                if suite and result.get("suiteSha256") != arms[variant]["suiteSha256"]:
                    raise ValueError(f"{name} ran a different benchmark suite")
                if suite:
                    scheme = result["startupColorScheme"]
                    previous_scheme = metadata.setdefault("startupColorScheme", scheme)
                    if scheme != previous_scheme:
                        raise ValueError(f"{name} started in {scheme} mode, expected {previous_scheme}")
                if pair:
                    row = {
                        "session": session, "pair": pair, "position": position, "variant": variant,
                        "started": started, "finished": now(), "metrics": result["metrics"],
                    }
                    raw.write(json.dumps(row, allow_nan=False) + "\n")
                    raw.flush()
            if plan is not None and pair in plan.looks:
                decision = evaluate_precision(raw_path, plan)
                metadata["precisionLooks"].append(decision)
                write_json(directory / "session.json", metadata)
                print(f"After {pair} pairs: {decision['reason']}", flush=True)
                if metadata["adaptive"] and decision["stop"]:
                    break
    metadata["completedPairs"] = pair
    metadata["finished"] = now()
    write_json(directory / "session.json", metadata)


if __name__ == "__main__":
    main()
