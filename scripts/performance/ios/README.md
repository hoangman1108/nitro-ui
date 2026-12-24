# iOS Simulator performance

The [iOS Simulator performance workflow](../../../.github/workflows/ios-performance.yml) compares two Nitro UI commits on one standard GitHub-hosted Intel Mac (`macos-26-intel`). Start it manually with two full commit SHAs. Leave both blank to measure two builds of the same revision (A/A). Select the positive control with identical revisions to run a second comparison with eight extra layout passes in the candidate (+6.25% work).

While the repository variable `ENABLE_IOS_PERFORMANCE` is `true`, a comparison also runs on pull requests touching the Yoga provider, layout interface, or benchmark. Delete the variable to pause these runs. A newer push to the same pull request cancels the comparison still in progress. Changes elsewhere, such as the renderer, do not start a run because the fixture links only the two layout packages. A PR uses the fixture and driver from its base revision. Each revision supplies its own production layout library. The workflow has read-only repository access. A successful check means the two apps produced valid measurements. The job summary shows the estimated change and its uncertainty.

## What one launch measures

The fixture mounts 32 rows of eight UIKit views. On the main thread it warms up the layout, opens a `ThreadBenchmark` window, changes all 256 leaf widths, solves with Nitro UI's Yoga provider, and applies the resulting frames. One sample covers 128 of these passes. It verifies the final geometry and the number of frame updates after closing the measurement window. The fixture compiles the released iOS timing implementation from PerformanceAnalytics v0.2.1 using its pinned commit and SHA-256 digest.

Both apps are Release builds with different bundle IDs installed on one iPhone 17 simulator running iOS 26.5. The outputs are wall time and main-thread CPU time for the layout work. App launch, tree construction, and verification fall outside the timed section. The simulator executes on the Mac's CPU. Physical-iPhone frame pacing, GPU rendering, JavaScript, and hardware performance counters are outside this fixture's coverage.

## Reading the comparison

Each app writes its nonce and process ID with the result, then exits. The driver validates the result and waits for that process to exit before launching the next arm. A failed launch ends the experiment and leaves the completed samples in the artifact.

The driver discards two warmup pairs, randomizes which arm launches first, then alternates AB and BA. Each two-pair block yields an order-balanced log ratio. The report converts the median block ratio to a percentage change. Positive means the candidate took longer.

The job finishes the requested 16, 32, or 64 pairs. At each planned checkpoint it computes rank-based intervals with simultaneous 95% coverage across both metrics and all planned checkpoints, assuming independent blocks with a common median. It records when both intervals first fit within five percentage points of their respective estimated changes. That precision target is separate from the size of regression a maintainer considers acceptable. For example, an interval from −2% to +6% still allows a 5% slowdown.

The Actions artifact contains `session.json` with revisions, launch order, host and simulator details, `raw.jsonl` with each launch, and `results.json` and `summary.md` with the checkpoint estimates. Each calibration and positive control has its own directory. Reported checkpoint time covers measured launches. Build, simulator boot, installation, and warmup also count toward CI latency.

## Calibration

Both apps used Nitro UI commit `9c13ee891421`. The table shows the change at 32 pairs with simultaneous 95% intervals. Each positive control added 6.25% more layout passes.

| Host and experiment | Measured launches | Wall-time change | Main-thread CPU change |
| --- | ---: | ---: | ---: |
| GitHub Intel, identical builds | 4m06s | −1.11% [−20.02%, +15.65%] | −0.54% [−8.85%, +6.78%] |
| GitHub Intel, positive control | 4m38s | +4.63% [−7.62%, +21.48%] | +8.48% [−0.61%, +19.13%] |
| GitHub ARM, identical builds | 1m56s | −7.44% [−15.28%, +11.62%] | −7.46% [−15.07%, +11.45%] |
| GitHub ARM, positive control | 1m37s | +6.23% [−4.21%, +16.05%] | +6.30% [−3.83%, +15.97%] |
| Local M2 Pro, identical builds | 2m39s | −0.63% [−2.74%, +1.82%] | −0.64% [−2.70%, +1.80%] |
| Local M2 Pro, positive control | 2m25s | +6.43% [+5.07%, +8.79%] | +6.43% [+5.11%, +8.84%] |

The Intel job waited 36m46s and took 24m21s to run both experiments. The ARM job used an iPhone 17 simulator on iOS 27.0, waited 1h43m for a runner and took 11m48s to run. At 32 pairs the hosted intervals still allowed both zero change and a 5% slowdown. The local simulator used iOS 27.0 on an iPhone 18 Pro device model. Both local comparisons reached the five-point precision target by 16 pairs. [Intel run](https://github.com/margelo/nitro-ui/actions/runs/47147452527) · [ARM run](https://github.com/margelo/nitro-ui/actions/runs/47147360586)

A second completed Intel comparison ran identical builds for 64 pairs in 9m01s of measured launches. Wall time was −1.78% [−15.25%, +4.23%]. Main-thread CPU time was +1.29% [−7.47%, +7.47%]. Wall time ruled out a 5% slowdown in that run. CPU time still allowed one, and neither metric reached a five-point interval radius. One earlier attempt stopped after three complete pairs when CoreSimulator exceeded its 60-second launch timeout. The repeat allowed 180 seconds for the launch command. No failed samples were retried or pooled. [64-pair result](https://github.com/margelo/nitro-ui/actions/runs/47164590706) · [Incomplete attempt](https://github.com/margelo/nitro-ui/actions/runs/47157888129)

## Release Harness renderer smoke

The manual **iOS Release Harness smoke** workflow launches the full example app three times on the same iPhone 17 simulator. Each fresh process runs the [same React workloads as Android](../scenarios/render.tsx) and a few iOS-only ones. The first mounts 256 rows and checks every native label. The second keeps 64 views mounted through 31 renders and checks their identities and final properties. The third exercises equivalent List data replacements and checks the retained native row and a later text and height change. Two [text workloads](../scenarios/text.tsx) change the text of 128 mounted one-line labels 31 times, first with the default `label` renderer and then with `core-text`. They check each label's identity, final text and frame, so one launch shows what `core-text` saves. The [`memoized-rerender` workload](../scenarios/memoizedRerender.tsx) renders 256 mounted cells 64 times with a prop that changes nothing they show, and checks that the React Compiler memoized them. The [symbol workload](../scenarios/symbols.tsx) changes the SF Symbol of 128 mounted image views 31 times, passing a new source object each render, and checks that rows showing the same symbol share one native image. PerformanceAnalytics 0.2.1 measures elapsed time and CPU time on the Hermes thread. Each launch produces a JSON report with its assertions, timings and compiled framework ID.

The staging script copies the shared workloads into the example app and selects them through the example Xcode target's entry. Three launches verify the integration. A regression estimate requires [paired runs of two builds](#comparing-two-harness-builds).

### Typing into a self-sizing input

The last workload is the iOS counterpart of Android's `self-sizing-input`. It mounts the [same screen](../scenarios/interactions.tsx): a `TextInput` that takes its width from its text, above a List of 64 rows. No React state changes on an edit, so the measured work is the edit and the layout pass that resizes the input.

A [native driver](harness/BenchmarkDriver/ios/HybridBenchmarkInteraction.swift) types the 29 characters, one per frame. It is a local Nitro module that the staging script copies into the example app's `Modules` folder, so only the staged build links it. The driver focuses the mounted `UITextField` and waits until a keyboard that began to show has finished. It then opens a `ThreadBenchmark` window on the main thread and makes one edit in each display link callback. An edit calls `insertText(_:)`, the `UIKeyInput` method the keyboard calls for a typed character. The window closes in the callback after the last edit, so it covers 29 edits and the 29 frames that draw them. No key is tapped. The keyboard is on screen, but the edits do not pass through it.

A display link callback runs inside UIKit's update sequence, and the commit of the same sequence draws the edit with no turn of the run loop in between. This is the strictest place for an edit to arrive: only a layout pass that runs inside the edit or in that commit's layout phase resizes the input in the frame that draws the text. Android's driver posts each edit between two frames instead, because that is where an edit's layout pass can still reach the frame on Android. On iOS that delivery leaves the run loop one idle turn before the next frame. A build that ran the layout pass from a run loop observer read as late on 1 edit of 174 that way, and on every edit with this delivery.

JavaScript runs on the main thread on iOS, so the window's CPU time covers the native edit, layout and drawing work, and any JavaScript an edit runs. Elapsed time follows the display's frame pacing and is not a measure of work.

After the window the driver checks the final text, that the input grew, and that a frame drew the last edit. The scenario checks the text and the frame again through the renderer.

The driver also counts the frames that drew new text while the input still had its old size. A small probe view is marked for display with every edit. Its `draw(_:)` runs in the display phase of the commit that draws the edit, after the layout phase, and compares the input's width with its width when the edit reached it. The count is a reading and not an assertion, so a paired run completes and shows it for each arm.

### Comparing two Harness builds

`harness/paired.py` measures two staged builds of the example app on one simulator with the same AB/BA design as the layout fixture. Stage each checkout with its arm, which gives the build its own bundle identifier and records the revision and a digest of the staged benchmark in the app. Both arms embed the workloads, entry and driver of the revision that runs `stage.py`.

```sh
export XCODE_XCCONFIG_FILE="$(cd .. && pwd)/simulator.xcconfig"
echo 'ARCHS = arm64' > "$XCODE_XCCONFIG_FILE"
for arm in baseline candidate; do
  root="../$arm"
  git -C "$root" submodule update --init --recursive
  python3 scripts/performance/ios/harness/stage.py "$root" --arm "$arm"
  (cd "$root" && bun install && cd apps/example && bun run nitro-ui ios --release --build-only)
done
device=$(xcrun simctl create "Nitro UI Harness" com.apple.CoreSimulator.SimDeviceType.iPhone-17 com.apple.CoreSimulator.SimRuntime.iOS-27-0)
xcrun simctl bootstatus "$device" -b
app="apps/example/.nitro/build/Build/Products/Release-iphonesimulator/NitroUI Example.app"
python3 scripts/performance/ios/harness/paired.py --device "$device" --pairs 32 \
  --baseline "../baseline/$app" --candidate "../candidate/$app" --output ../harness-run
xcrun simctl delete "$device"
```

Every launch runs all workloads in a fresh process and posts one report. The driver discards two warmup pairs, picks the first arm at random and alternates AB and BA. It compares the CPU time of each workload's thread window, with simultaneous 95% intervals across the workloads and the planned looks. `summary.md` also lists, per arm, the frames that drew an edit, how many of them drew it at the input's old size, the median length of the typing window and the host's load average. `raw.jsonl` keeps every report.

Typing is paced by the display link. Keep the Mac's display on and the Mac otherwise idle during a run. A typing window much longer than 29 frames means the simulator did not get its frames, and the CPU times of such a run are not comparable.

A local M2 Pro run compared `main` at `242177f76` with native layout requests ([#1268](https://github.com/margelo/nitro-ui/pull/1268)) for 64 pairs, in 7m05s of measured launches on an iPhone 17 simulator with iOS 27.0. The typing window's main-thread CPU time was 127.6 ms against 127.8 ms, a change of +1.71% [−3.70%, +14.82%]. That is no detectable difference, and 64 pairs do not resolve a change of a few percent in this workload. Neither build drew an edit at the input's old size in 1856 frames.
