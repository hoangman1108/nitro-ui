"""Stage the benchmark in an expendable checkout of the revision being measured."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from suite_sources import suite_digest


SDK_VERSION = "0.2.1"

APP_ID = """
android.defaultConfig {
  val arm = rootProject.file("../.nitro/performance/arm").readText().trim()
  applicationIdSuffix = ".$arm"
}

dependencies {
  releaseImplementation("com.callstack:performance-analytics-android:SDK_VERSION")
  releaseImplementation("com.google.android.material:material:1.14.0")
}
"""


def append_once(path, addition):
    contents = path.read_text()
    if addition not in contents:
        path.write_text(contents + addition)


sources = Path(__file__).resolve().parent
default_workload = sources / "workloads.tsx"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("checkout", type=Path)
parser.add_argument("arm", choices=("baseline", "candidate", "otamemory"))
parser.add_argument("--workload", type=Path, default=default_workload,
                    help="Harness workload to embed in both APKs")
args = parser.parse_args()

checkout = args.checkout.resolve()
app = checkout / "apps/example"
package = app / "package.json"
manifest = json.loads(package.read_text())
manifest["dependencies"]["@callstack/nitro-performance-analytics"] = SDK_VERSION
package.write_text(json.dumps(manifest, indent=2) + "\n")
append_once(app / "android/app/build.gradle.kts", APP_ID.replace("SDK_VERSION", SDK_VERSION))
stage = app / ".nitro/performance"
stage.mkdir(parents=True, exist_ok=True)
(stage / "arm").write_text(args.arm + "\n")
benchmark = app / "src/performance"
benchmark.mkdir(parents=True, exist_ok=True)
shutil.copyfile(sources / "entry.tsx", benchmark / "entry.tsx")
workload = benchmark / "workloads.tsx"
shutil.copyfile(args.workload, workload)
digest = hashlib.sha256(workload.read_bytes()).hexdigest()
for source in (sources / "scenarios").glob("*.ts*"):
    destination = benchmark / "scenarios" / source.name
    destination.parent.mkdir(exist_ok=True)
    shutil.copyfile(source, destination)
shutil.copytree(sources / "assets", benchmark / "assets", dirs_exist_ok=True)
config_path = app / "app.json"
config = json.loads(config_path.read_text())
config["entry"] = "src/performance/entry.tsx"
if "nitro-ota" in manifest["dependencies"]:
    config["ota"] = {"enabled": True}
config_path.write_text(json.dumps(config, indent=2) + "\n")

release = app / "android/app/src/release"
kotlin = release / "java/com/margelo/nitroui/example"
kotlin.mkdir(parents=True, exist_ok=True)
shutil.copyfile(sources / "BenchmarkSnapshot.kt", kotlin / "BenchmarkSnapshot.kt")
shutil.copyfile(sources / "BenchmarkInteraction.kt", kotlin / "BenchmarkInteraction.kt")
shutil.copyfile(sources / "BenchmarkPaintActivity.kt", kotlin / "BenchmarkPaintActivity.kt")
suite_sha = suite_digest(workload)
(benchmark / "provenance.ts").write_text(
    f"export const fixtureSha256 = '{digest}'\nexport const suiteSha256 = '{suite_sha}'\n"
)
xml = release / "res/xml"
xml.mkdir(parents=True, exist_ok=True)
(xml / "benchmark_network.xml").write_text("""<network-security-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
""")
(release / "AndroidManifest.xml").write_text("""<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/benchmark_network">
    <activity android:name=".BenchmarkPaintActivity" android:exported="true" android:permission="android.permission.DUMP"
      android:theme="@style/NitroUIExampleLaunchTheme" />
    <receiver android:name=".BenchmarkInteraction" android:exported="true" android:permission="android.permission.DUMP" />
    <receiver android:name=".BenchmarkSnapshot" android:exported="true" android:permission="android.permission.DUMP" />
  </application>
</manifest>
""")
