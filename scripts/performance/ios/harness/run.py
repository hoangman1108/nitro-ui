"""Launch an installed Release benchmark three times and save its Harness results."""

import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import subprocess
import time

WORKLOADS = ["mount", "update", "list-equivalent-update", "text-update-label", "text-update-core-text", "memoized-rerender", "symbol-update"]
INTERACTIONS = ["self-sizing-input"]
# The commit after each display link callback draws that callback's edit. A frame that draws two edits counts once.
TYPED_CHARACTERS = 29


class ReportHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/report":
            self.send_error(404)
            return
        length = int(self.headers["Content-Length"])
        if length < 1 or length > 65536:
            self.send_error(400)
            return
        payload = self.rfile.read(length)
        self.server.result = json.loads(payload)
        self.send_response(200)
        self.end_headers()


def capture(server, device, bundle, log):
    command = ["xcrun", "simctl", "launch", "--terminate-running-process", "--console", device, bundle]
    server.result = None
    with log.open("wb") as stream:
        process = subprocess.Popen(command, stdout=stream, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 150
            while server.result is None and time.monotonic() < deadline and process.poll() is None:
                server.handle_request()
        finally:
            subprocess.run(["xcrun", "simctl", "terminate", device, bundle], check=False, timeout=60)
            process.wait(timeout=30)
    if server.result is None:
        raise RuntimeError(f"No report from {bundle}. See {log}.")
    return server.result


def verify(report):
    if report.get("error") or report["errors"]:
        raise ValueError(f"Harness reported an error: {report}")
    framework = report["frameworkId"]
    if len(framework) != 64:
        raise ValueError("Missing compiled Static Hermes framework identity")
    tests = [(test["name"], test["status"], test["errors"]) for test in report["tests"]]
    if tests != [([name], "passed", []) for name in WORKLOADS + INTERACTIONS]:
        raise ValueError(f"Expected all renderer workloads to pass: {tests}")
    windows = report["windows"]
    if [window["name"] for window in windows] != WORKLOADS:
        raise ValueError("Missing or unexpected SDK timing windows")
    interactions = report["interactions"]
    if [interaction["window"]["name"] for interaction in interactions] != INTERACTIONS:
        raise ValueError("Missing or unexpected native interaction windows")
    for interaction in interactions:
        edit_frames = interaction["editFrames"]
        late_frames = interaction["lateFrames"]
        # A late frame is a reading, not a failure, so a paired run completes and shows it for both arms.
        if not 1 <= edit_frames <= TYPED_CHARACTERS or not 0 <= late_frames <= edit_frames:
            raise ValueError(f"Invalid frame counts for the typed edits: {interaction}")
    # iOS runs JavaScript on the main thread, where the native driver also measures.
    windows = windows + [interaction["window"] for interaction in interactions]
    if len({window["threadId"] for window in windows}) != 1:
        raise ValueError("The workloads ran on different threads")
    for window in windows:
        if window["threadId"] <= 0 or window["elapsedMs"] <= 0 or window["threadCpuMs"] <= 0:
            raise ValueError(f"Missing SDK thread timing: {window}")
        if window["countersAvailable"] is not False:
            raise ValueError(f"Unexpected simulator hardware counter availability: {window}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("device", help="UDID of one booted simulator")
    parser.add_argument("bundle", help="Installed example bundle identifier")
    parser.add_argument("output", type=Path, help="New directory for launch logs and raw measurements")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    with HTTPServer(("127.0.0.1", 19875), ReportHandler) as server:
        server.timeout = 1
        for launch in range(1, 4):
            log = args.output / f"launch-{launch}.log"
            report = capture(server, args.device, args.bundle, log)
            contents = json.dumps(report, indent=2, allow_nan=False)
            (args.output / f"launch-{launch}.json").write_text(contents + "\n")
            verify(report)
            print(f"Launch {launch}: {report['windows']} {report['interactions']}", flush=True)


if __name__ == "__main__":
    main()
