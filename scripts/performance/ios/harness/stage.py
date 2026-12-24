"""Stage the shared renderer suite in an expendable example app checkout."""

import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
import subprocess

BUNDLE_SETTING = 'PRODUCT_BUNDLE_IDENTIFIER = "com.margelo.NitroUI-Example";'

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("checkout", type=Path)
parser.add_argument("--arm", choices=("baseline", "candidate"),
                    help="Give the build its own bundle identifier, so both arms of a paired run install side by side")
args = parser.parse_args()
harness = Path(__file__).resolve().parent
app = args.checkout / "apps/example"
destination = app / "src/performance"
destination.mkdir()
# Both arms of a paired run embed the benchmark of the revision that runs the comparison, like the Android suite.
scenario_sources = harness.parent.parent / "scenarios"
staged = []
for name in ("render.tsx", "listEquivalentUpdate.tsx", "text.tsx", "memoizedRerender.tsx", "symbols.tsx", "interactions.tsx", "interactionTypes.ts"):
    workload = destination / name
    shutil.copyfile(scenario_sources / name, workload)
    staged.append(workload)
entry = destination / "entry.tsx"
shutil.copyfile(harness / "entry.tsx", entry)
staged.append(entry)
# The native driver is a local module. The app's `Modules/*` pattern links it into this build only.
driver = app / "Modules/BenchmarkDriver"
shutil.copytree(harness / "BenchmarkDriver", driver)
staged.extend(sorted(path for path in driver.rglob("*") if path.is_file()))
digest = hashlib.sha256()
for path in staged:
    digest.update(path.read_bytes())
# The example Xcode target explicitly passes --entry src/index.tsx.
(app / "src/index.tsx").write_text("import './performance/entry'\n")
manifest = app / "package.json"
package = json.loads(manifest.read_text())
package["dependencies"]["@callstack/nitro-performance-analytics"] = "0.2.1"
package["dependencies"]["app-benchmarkdriver"] = "workspace:*"
contents = json.dumps(package, indent=2)
manifest.write_text(contents + "\n")
# A paired run reads these back from each built app to record what it compared.
revision = subprocess.check_output(["git", "-C", str(args.checkout), "rev-parse", "HEAD"], text=True).strip()
info_path = app / "NitroUI Example/Info.plist"
with info_path.open("rb") as stream:
    info = plistlib.load(stream)
info["NitroPerfRevision"] = revision
info["NitroPerfBenchmark"] = digest.hexdigest()
with info_path.open("wb") as stream:
    plistlib.dump(info, stream)
if args.arm:
    project = app / "NitroUI Example.xcodeproj/project.pbxproj"
    settings = project.read_text()
    if BUNDLE_SETTING not in settings:
        raise ValueError(f"{project} no longer sets the example bundle identifier")
    project.write_text(settings.replace(BUNDLE_SETTING, BUNDLE_SETTING.replace('";', f'.{args.arm}";')))
print(f"Staged renderer workloads SHA-256 {digest.hexdigest()}")
