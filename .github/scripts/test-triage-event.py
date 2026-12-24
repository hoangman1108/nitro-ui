"""Run with uv run --with pyyaml python .github/scripts/test-triage-event.py."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml


WORKFLOWS = Path(__file__).parents[1] / "workflows"


def workflow(name):
    path = WORKFLOWS / name
    source = path.read_text()
    return yaml.load(source, Loader=yaml.BaseLoader)


class TriageEventTests(unittest.TestCase):
    def setUp(self):
        self.relay = workflow("triage-event.yml")
        self.job = self.relay["jobs"]["dispatch"]

    def test_each_pull_request_check_can_wake_triage_when_it_finishes_last(self):
        watched = self.relay["on"]["workflow_run"]["workflows"]
        for path in WORKFLOWS.glob("*.yml"):
            check = workflow(path.name)
            if "pull_request" in check["on"]:
                self.assertIn(check["name"], watched)
                self.assertIn(f".github/workflows/{path.name}", self.job["if"])
        self.assertNotIn("Notify NitroUI triage about a PR", watched)

    def test_resolve_only_the_current_fork_head_after_every_check_finishes(self):
        script = self.job["steps"][0]["run"]
        sha = "a" * 40
        head = {"sha": sha, "ref": "fix", "repo": {"full_name": "contributor/nitro-ui"}}
        pulls = json.dumps([[{"number": 123, "head": head}]])
        stub = """
gh() {
  case "$*" in
    *actions/runs*) printf '%s' "$RUNS" ;;
    *pulls*) printf '%s' "$PULLS" ;;
    *) exit 1 ;;
  esac
}
"""
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "output"
            env = {
                "PATH": os.environ["PATH"], "GITHUB_REPOSITORY": "margelo/nitro-ui",
                "GITHUB_OUTPUT": str(output), "SOURCE_EVENT": "pull_request", "ISSUE_NUMBER": "",
                "HEAD_REPO": head["repo"]["full_name"], "HEAD_BRANCH": "fix", "PULLS": pulls,
                "RUN_TITLE": "Triage PR 999",
            }
            for status, revision, expected in [
                ("in_progress", sha, ""),
                ("completed", "b" * 40, ""),
                ("completed", sha, "number=123\n"),
            ]:
                env["RUNS"] = json.dumps([{"workflow_runs": [{"status": status}]}])
                env["HEAD_SHA"] = revision
                output.write_text("")
                subprocess.run(["bash", "-c", stub + script], env=env, check=True)
                result = output.read_text()
                self.assertEqual(result, expected)


if __name__ == "__main__":
    unittest.main()
