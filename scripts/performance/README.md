# Paired Release benchmarks on ADC

The workflow builds the example app from the PR base and head. Each APK embeds the same benchmark entry and workload, compiled with that revision's Android Release pipeline. React, its reconciler and the Nitro renderer run through Static Hermes. The benchmark app loads its optimized Hermes bytecode from the APK. It uses the existing Harness test collector, executor, assertions and render root. The regular functional E2E suite has its own entry.

## Choosing a benchmark

The repository has two kinds of benchmark. Use this harness for anything that involves native work, layout or presented frames. For the cost of framework JavaScript alone, such as a data structure or a comparison that runs per update, add a case to the [JS performance tests](js/README.md). They compile the code with Static Hermes and run on the CI runner without a device.

For the peak RSS of a full OTA download and a patch on a low-memory device, run the [OTA memory comparison](ota-memory/README.md). It uses a fresh Android process for each transfer.

## Running the comparison

The comparison runs automatically when a same-repository PR opens, reopens, or receives new commits. Each comparison runs on its own GitHub-hosted runner and leases its own phone, so comparisons of different PRs run in parallel. A newer push cancels the comparison still queued or running for the same PR. A manual workflow dispatch accepts two Git refs, a maximum pair count and a precision target. The npm SDK depends on `com.callstack:performance-analytics-android:0.2.1`. Gradle resolves it from Maven Central. ADC uses its own device credential. The run uploads its readings and SDK sessions as a workflow artifact that GitHub keeps for 30 days.

Both workflows lease the phone with `architecture: arm64`, because the comparison builds `arm64-v8a` only and ADC also runs x86_64 phones. The lease waits for an ARM64 phone, also while functional tests hold the only one. ADC ends a lease that is still queued after 15 minutes, so that is the longest a comparison waits before it fails.

Each automatic run measures 64 pairs for the renderer suite. For a manual run select `renderer_suite`. It measures cold startup and a color-scheme change, then exercises the standard MMKV workload, a renderer mount, retained updates, repeated native view frame writes, warm image rebinds, native IME text editing, a touch-driven scroll, a sideways pan inside a scroll view, a pan that recognizes simultaneously with scrolling and photo mounting with and without hardware bitmaps. The interaction driver reads Android frame-deadline counts from PerformanceAnalytics for the tagged gesture. Its ratio of janky frames to total frames measures missed deadlines. The host records dropped reports and checks counter coverage. A green comparison requires complete coverage and no confirmed regressions. For instruction counts, the text input and scroll durations and scroll jank, an interval that still reaches above the limit also triggers **needs review**. The other durations, the cycle counts and photo process CPU time are too noisy on ADC to rule out a regression at 64 pairs. [Calibration](#which-metrics-must-rule-out-a-regression) · [Benchmark definitions and contribution guide](../../CONTRIBUTING.md#contributing-performance-coverage)

The equivalent list update scenario replaces 1,024 rows with equivalent data once per frame for 24 frames. After measurement it verifies that the visible native label was retained and that a real text and height change still reaches the cell. Cycles and instructions participate in the regression check. Frame-paced elapsed time is reported separately.

The `view-size` scenario changes the width of a parent 31 times. Each of 64 rows uses `useViewSize()` to draw a bar at half the available width. After measurement it checks the native bars kept their identities and reached the final width. The timings and counters are diagnostics. The suite includes this scenario when both checkouts have the hook. For prebuilt APKs that both support it, set `NITRO_BENCHMARK_VIEW_SIZE=1`.

The `self-sizing-input` scenario types 29 characters, one per frame, into a `TextInput` that takes its width from its text, above a list of 64 rows. No React state changes on an edit, so the measured work is the edit and the layout pass the input requests for itself. Each edit arrives as a main looper message between two frames, the way an IME delivers it, so that layout pass runs in the frame that draws the edit. The `text-input` scenario still makes its edits inside a frame callback. After measurement it verifies the text and that no frame drew new text at the native editor's old width. Cycles and instructions participate in the regression check. Frame-paced elapsed time and frame counts are reported separately. The iOS Release Harness types into the same screen with its own native driver and reports such frames as a count. [iOS typing scenario](ios/README.md#typing-into-a-self-sizing-input)

The `pan-in-scroll` scenario drags sideways across a pan that covers the content of a vertical scroll view, one move per frame for 48 frames. The pan takes every move, so each one goes through the gesture dispatch of a pan inside a scroll view on Android. The native driver checks that the scroll view kept its offset, and the scenario checks that the pan began, changed and ended with the drag. Cycles and instructions participate in the regression check. Frame-paced elapsed time and frame counts are reported separately.

The `pan-with-scroll` scenario drags up across a pan that covers the content of a vertical scroll view, one move per frame for 48 frames. The pan's `shouldRecognizeSimultaneouslyWith` accepts the scroll view's `panGestureRecognizer`, so on Android the scroll view takes the drag and the pan keeps getting every move from the gesture arbiter. The native driver checks that the scroll view moved, and the scenario checks that the pan began, changed and ended with the drag and that the relation was asked. Cycles and instructions participate in the regression check. Frame-paced elapsed time and frame counts are reported separately.

The `box-shadow-mount` scenario mounts 48 views across four widths using the default Android outset renderer. It checks the native view geometry after measurement and reports the timings and counters as diagnostics. To compare the default shared, bilinearly filtered masks with the previous renderer in a visual or app benchmark, set `style.androidBoxShadowRenderer` to `'renderEffect'` on the views being measured. Keep the shadow geometry and workload the same across modes. [Android box shadows](../../docs/content/docs/components/view/index.mdx#android-box-shadows)

The `scroll-view-text-mount` scenario mounts a scroll view around four paragraphs of 2,880 characters each. The scroll view gets its frame before the text below it, so the scenario covers the first layout of content that has no frame of its own yet. It checks afterwards that every paragraph has a width and wraps at words. Its cycle and instruction counts are primary metrics. Its timings are diagnostics.

The `scroll-view-content-update` scenario adds two rows to a scroll view in each of 24 updates, one per frame. Every update also gives the view around the scroll view a new frame, while the scroll view keeps its own. Afterwards the host asks the app whether the native scroll view scrolls over all 56 rows. Its cycle and instruction counts are primary metrics. Its timings are diagnostics.

The `haptics` scenario calls every `Haptics.impact` style, every `Haptics.notification` type and `Haptics.selection` twice. Afterwards the host reads the vibrator service's history and checks that it recorded the expected `HapticFeedbackConstants` for this app. The service records a vibration when it ends, so the check ignores the order. Its timings and counters are diagnostics until a calibration shows which of them are precise enough to decide a comparison.

The `memoized-rerender` scenario renders 256 mounted cells 64 times with a prop that changes nothing they show. The React Compiler memoizes each cell, so every render reads the component's memo cache and returns the elements of the render before, and no native view receives a property. It measures what React spends on a render of memoized components. Afterwards it checks that a revision the cells do show reaches every native view, and that the compiler kept the cells' children from rendering again. Its cycle and instruction counts are primary metrics. Its timings are diagnostics.

The manual `thread_counters` option runs the standard fixture for exactly 64 pairs and reports CPU cycles, retired instructions, thread CPU time and elapsed time for both workloads. The runner checks that each APK contains native libraries for the device ABI before installation. ADC assigns ARM64 or x86_64 for the same phone and API-level request unless the lease requires an architecture. [Hardware counter setup](thread-counters/README.md)

The optional `workload` dispatch input selects a repository-relative fixture from the workflow revision for both builds. Locally, pass the same `--workload path/to/workloads.tsx` to both invocations of `prepare.py`. The driver checks the fixture digest on every launch. The default fixture shows the Harness registration and the two timing fields used by the stopping rule. Custom fixtures that send loopback requests must consume the response body after each acknowledgement so Cronet can reuse the connection.

For a local run, use expendable baseline and candidate checkouts next to the prototype checkout. Preparation stages the SDK, app entry and benchmark-only Android receiver in each checkout. Use the same Android toolchain as example CI.

```sh
for arm in baseline candidate; do
  root="../$arm"
  git -C "$root" submodule update --init --recursive
  python3 scripts/performance/prepare.py "$root" "$arm"
  (cd "$root" && bun install && cd apps/example && bun run android --release --build-only --abi arm64-v8a)
  metadata="$root/apps/example/.nitro/android/apks/release.json"
  cp "$(jq -er '.elements[0].outputFile' "$metadata")" "../$arm.apk"
done
bun install --frozen-lockfile --ignore-scripts
adc run --purpose ci --form-factor phone --api-level 35 --architecture arm64 --width 720 --height 1600 --dpi 320 -- \
  python3 scripts/performance/run.py --pairs 256 --target-pp 5 --output ../performance-run \
    --baseline ../baseline ../baseline.apk --candidate ../candidate ../candidate.apk
python3 scripts/performance/analyze.py --session ../performance-run/session.json ../performance-run/raw.jsonl
```

For a local comparison of scene URL delivery, set `NITRO_BENCHMARK_SCENE_URLS=1` when running `run.py --suite` below. Both APKs must support `WindowScene.addOnOpenURLListener`. For the first A/A run, build both from the revision that introduces it. The driver sends 24 intents to the Activity, one per frame, then checks the rendered URL and the number of deliveries.

Use the same APKs for the fixed renderer comparison that CI runs.

```sh
adc run --purpose ci --form-factor phone --api-level 35 --architecture arm64 --width 720 --height 1600 --dpi 320 -- \
  python3 scripts/performance/run.py --fixed --pairs 64 --suite --output ../renderer-run \
    --baseline ../baseline ../baseline.apk --candidate ../candidate ../candidate.apk
python3 scripts/performance/scenarios/report.py --markdown --require-non-regression ../renderer-run
```

## Running a fork PR with /check

A maintainer with repository write access can comment `/check <full commit SHA>` on an open fork PR after reviewing that revision. A bare `/check` uses the commenter's latest approved review if it matches the current head. A push between review and authorization requires a new approval or command. The workflow receives comments after it lands on the default branch. The `ADC /check` status on the reviewed SHA links to the run summary. The summary gives the path to the raw readings in private CI storage, where run artifacts expire after one day. Startup and theme timings fail the check for confirmed regressions or missing readings. The status distinguishes a confirmed regression, incomplete measurements and an inconclusive result that needs review.

The private `hetzner-cx23` runners authorize the request, supervise the builds and run the comparison. Builds share one queue across PRs so only one disposable VM is needed at a time. Each build gets a fresh Hetzner CX33 (4 shared vCPUs, 8 GB RAM) in Falkenstein in the `HetznerDefault` project. The supervisor registers the VM with GitHub for one job and calls the worker workflow with a unique label. The worker builds the reviewed commit in a container, validates the APK and applies a fresh signing key. The supervisor verifies which runner finished the job, collects the APK over SSH, uploads it to private CI storage and deletes the VM. An hourly cleanup removes abandoned project VMs older than 3½ hours after checking their repository label, name and ownership.

One cold ARM64 candidate build took 15 min 38 s in GitHub Actions and 17 min 17 s from provisioning through cleanup. The resulting APK passed signature verification with debugging disabled. [CX33 Release build](https://github.com/margelo/nitro-ui/actions/runs/46461949749)

Only the persistent supervisors have access to the cloud and runner-management credentials. The worker has read access to the source repository for checkout. The fork's build container mounts the source tree, trusted benchmark and build tools. It has public network access for dependencies and submodules. The trusted upstream driver runs the signed apps on ADC. Fork code can misrepresent its timings, so review the implementation before relying on the measurements. The fork check runs the suite from the upstream default branch. A proposed benchmark in a fork receives maintainer review before it becomes part of that suite.

#### Credentials for the supervisors

Use a GitHub Environment named `nitro-fork-infrastructure` restricted to the default branch. Store a dedicated read/write API token for the intended Hetzner project as `HETZNER_FORK_TOKEN`. Store a GitHub fine-grained access token scoped to this repository with the **Administration: write** permission as `FORK_RUNNER_ADMIN_TOKEN`. GitHub requires this permission to issue single-job runner registrations. The fork build container resolves PerformanceAnalytics directly from Maven Central. ADC and private CI storage credentials stay in their respective upstream steps. [GitHub runner registration](https://docs.github.com/en/rest/actions/self-hosted-runners#create-configuration-for-a-just-in-time-runner-for-a-repository)

On this public repository, restrict access to persistent self-hosted runners to trusted workflow refs. Run fork code on disposable workers. A condition inside a fork-editable workflow cannot enforce that runner policy. [GitHub Actions security guidance](https://docs.github.com/en/actions/reference/security/secure-use)

## AWS Device Farm physical calibration

Build both package IDs from the same Git revision with the Release steps above. The physical calibration runs A/A first and then increases candidate MMKV read passes from 128 to 141. Each comparison gets its own warmups and stopping decisions on the same phone. The test package contains both signed APKs, the compiled Linux launcher and the Python wheels for an offline test host.

```sh
python3 scripts/performance/pack_devicefarm.py \
  --baseline ../baseline ../baseline.apk --candidate ../candidate ../candidate.apk \
  --output ../paired-tests.zip
```

The package records Git refs, fixture and APK hashes, and the checkpoint schedule from `devicefarm/study.json`. Supply `--study path/to/study.json` to use a different registered calibration. A supplied `apkSHA256` pins both artifacts before packaging.

Upload the baseline APK as `ANDROID_APP`, `paired-tests.zip` as `APPIUM_PYTHON_TEST_PACKAGE`, and `devicefarm/test-spec.yml` as `APPIUM_PYTHON_TEST_SPEC` in one Oregon Device Farm project. Set the three upload ARNs below after their status is `SUCCEEDED`. Set `PROJECT_ARN` to the project and `DEVICE_ARN` to one physical ARM64 Android handset, preferably Android 15 for comparison with ADC. The following command schedules one job on an existing unmetered Android automated-testing slot. [AWS upload instructions](https://docs.aws.amazon.com/devicefarm/latest/developerguide/how-to-create-test-run.html) · [AWS device slots](https://docs.aws.amazon.com/devicefarm/latest/developerguide/how-to-purchase-device-slots.html)

```sh
export AWS_REGION=us-west-2
settings=$(aws devicefarm get-account-settings --output json) &&
  jq -e '.accountSettings.unmeteredDevices.ANDROID > 0' <<<"$settings" >/dev/null &&
  aws devicefarm schedule-run --project-arn "$PROJECT_ARN" --app-arn "$APP_ARN" \
    --device-selection-configuration "maxDevices=1,filters=[{attribute=ARN,operator=EQUALS,values=[$DEVICE_ARN]}]" \
    --test "type=APPIUM_PYTHON,testPackageArn=$TEST_PACKAGE_ARN,testSpecArn=$TEST_SPEC_ARN" \
    --configuration billingMethod=UNMETERED \
    --execution-configuration jobTimeoutMinutes=120,videoCapture=false,skipAppResign=true
```

Download the job's customer artifacts. Under `performance/`, `device.json` records the AWS job and physical device identity, and `aa.zip` and `control.zip` contain each comparison's raw timings, SDK sessions and report. Each test archives its available files when it exits, including after a failed launch.

## Measurements

Both package IDs stay installed on one leased VM. The driver checks the installed APK hashes, clears both packages, warms up each arm and starts a fresh process for every measurement. Each adjacent pair of launches alternates AB, BA. The default sustained workload times 262,144 MMKV reads and 96 React commits updating 48 rows on the device. React timing ends at commit. Display presentation is a different measurement.

For each launch, the CI host forwards a loopback port with ADB. The app returns a unique launch nonce, the embedded workload digest, the compiled Static Hermes framework ID and the actual read count. A benchmark-only broadcast receiver restricted to Android's DUMP permission reads the SDK's current session through its native API. The host acknowledges SDK CPU snapshots bracketing the workload and saves the final PSS sample. The process CPU delta also includes work between those samples outside the two timed sections. The APK can run with the debuggable flag disabled.

The renderer suite's startup and theme fixture shows a native stack and bottom tabs. `startupFcpMs` comes from PerformanceAnalytics' cold `app.fcp` sample. `startupLcpMs` uses the same SDK launch anchor and marks the first draw with the header insets, tab bar insets, and selected tab indicator in place. The fixture then calls `Appearance.setColorScheme` and measures from the recreated Activity's `onCreate` to the first content draw and the first correctly laid-out draw. The driver requires the new color scheme and the same SDK session before starting the other scenarios. Raw SDK samples are saved in the per-launch JSON.

The image scenario mounts six photos per native tap, six times. Each photo has its own `ImageLoader` over the same encoded 1200×1500 JPEG and decodes at the size of its view. A round ends once every image view holds its bitmap and the render thread has drawn that frame. `imagesElapsedMs` covers the six rounds. `imagesProcessCpuMs` is the process CPU time over them, because photos decode on worker threads and reach the GPU on others. Afterwards the driver checks the size of each displayed bitmap and reads process PSS, native heap and graphics memory while every round's decoded photo is still held by its loader. The report lists these next to `processPssBytes`, which the SDK samples after the first workload.

The hardware image scenario repeats those rounds with `androidEnableHardwareBitmap` on every photo. The host checks that the image views of the last round draw hardware bitmaps, and that the default scenario shows none. Its `hardwareImages` readings are descriptive: the prop trades memory against a CPU cost that depends on the device, so they do not decide the comparison. Next to the `images` readings of the same arm they show the trade on that device. The scenario runs second in the same process, so a small timing difference between the two is not evidence.

To smoke-test just these endpoints on a booted local device with a staged Release benchmark APK installed, use the same driver with the `paint` mode.

```sh
bun scripts/performance/launch.ts "$ANDROID_SERIAL" com.margelo.nitroui.example.baseline /tmp/paint.json 128 paint
```

During an earlier Debug calibration on macOS, another service answered the shared Harness host's IPv4 request for `/client.js` with HTTP 404. That run ended after 23 of 40 planned launches. The Release prototype binds its CI receiver directly to `127.0.0.1:0` and forwards the port assigned to that open socket.

Set both refs to the same commit for an A/A calibration. For a positive control, add `--candidate-read-passes 141` to increase the candidate's reads from 262,144 to 288,768 (10.15625% more reads) with the same APK and bytecode. Use `--fixed` to collect every planned pair and replay earlier decisions. Keep interrupted series separate and restart a complete campaign on a fresh lease.

## Precision and stopping

The default maximum is 256 measured pairs, plus one warmup per arm. The runner estimates the two timing changes after 20, 24, 32, 48, 64, 96, 128, 192 and 256 pairs. Each AB/BA block contributes one average log ratio. The estimate is the median of those blocks, expressed as a percent change. An even ceiling of at least 20 includes the preceding looks and the chosen ceiling. The interval calculation uses the entire selected schedule from the start.

A two-sided order-statistic interval uses the binomial sign distribution. The total error budget is 5% per lease across the two primary metrics and all planned looks (Bonferroni). The rule assumes independent blocks with a common median effect within the lease. Both endpoints must be within the requested number of percentage points of the estimate for both timings before the run may stop early. At the cap the run reports any remaining uncertainty. Serial correlation, device drift and differences between host days limit transfer of an interval to future leases. [Median confidence limits](https://itl.nist.gov/div898/software/dataplot/refman1/auxillar/mediancl.htm) · [Simultaneous confidence intervals](https://online.stat.psu.edu/stat505/Lesson05)

The practical comparison band is ±5%. An interval wholly above +5% signals a regression, wholly below −5% signals an improvement, and wholly inside the band supports practical equivalence. Crossing a boundary leaves that decision open even if the estimate is precise. SDK CPU and PSS are secondary observations. The job publishes the result in the GitHub summary and writes per-launch JSON, SDK data and checkpoint decisions to the private CI bucket. The adaptive two-timing calibration is advisory. The renderer suite uses the fixed-endpoint PR decision described above. Build errors, failed Harness tests and incomplete sessions fail the job.

## ADC Release calibration

On November 29, 2026, three A/A comparisons and two MMKV positive controls each completed 64 pairs on separate Android 15 ARM64 ADC VMs. The original workload of 32,768 MMKV reads and twelve React commits took about four minutes of measurement per lease. No calibration run reached joint precision of ±10 percentage points at any planned look. Extending the short A/A series to 256 pairs still left a 12.5-point radius for the less precise metric.

The default uses eight times as much timed work per launch. Two subsequent adaptive comparisons ran with a 256-pair ceiling and a ±5-point target. One measured identical code, the other added 10.15625% more MMKV operations to the candidate. A pair is two measured app starts. The times below exclude installation and warmup.

| Sustained workload | First jointly precise look | Measurement time | MMKV change and interval | React change and interval |
|---|---:|---:|---:|---:|
| Identical code | 256 pairs | 16 min 46 s | 0.00% [−4.74%, +4.35%] | +0.30% [−0.84%, +1.37%] |
| Extra MMKV reads | 192 pairs | 12 min 50 s | +7.45% [+2.90%, +12.22%] | −0.86% [−2.35%, +0.58%] |

React alone first reached the precision target at 48 pairs in both adaptive runs, about 3 min 13 s of measured launches. The positive control's MMKV interval supports a slowdown and overlaps the practical +5% threshold. Hardware scheduling, workload and testing day can change the required pair count. Keep classifications advisory when setting up a new workload. These observations describe throughput across many operations. Use a dedicated short fixture to measure a single interaction.

## Renderer suite calibration on ADC

On November 30, 2026, two non-debuggable Android 15 ARM64 APKs built from `b4d118ea` ran identical workloads under separate package IDs on one two-vCPU ADC device. The 64 alternating pairs took 13 min 23 s of measurement, or 14 min 7 s including setup and two warmup launches. All 640 measured Harness tests passed. Every one of the 768 thread windows had full hardware-counter coverage.

The fixed-endpoint check ruled out the specified regression margin for 11 of its 13 primary metrics. Update elapsed time and text input cycles still admitted a slowdown above 5%, so the overall result was **needs review**.

| Primary metric | Candidate change | Simultaneous 95% interval |
|---|---:|---:|
| Update elapsed time | +2.45% | [−7.46%, +13.78%] |
| Text input cycles | +2.05% | [−0.55%, +6.63%] |
| Mount elapsed time | +0.54% | [−1.89%, +4.97%] |
| Update instructions | +0.00% | [−0.01%, +0.12%] |
| Scroll jank | 0.00 pp | [0.00, 0.00] pp |

Each arm reported 3,136 scroll frames with no missed deadlines or dropped reports. The jank interval describes the median paired change on this VM during these scripted drags.

A positive control on a fresh lease of the same host added a 35 ms wait for each native scroll move in the candidate's Android main thread. Both APKs embedded identical benchmark sources and Hermes bytecode. Each arm received its own temporary signing key and ran through the fork workflow's prebuilt-APK entry point. The run collected 24 pairs in 5 min 7 s of measurement, or 6 min 3 s including setup and warmups.

| Primary metric | Candidate change | Simultaneous 95% interval |
|---|---:|---:|
| Scroll jank | +29.59 pp | [+26.53, +35.71] pp |
| Scroll elapsed time | +10.55% | [+9.96%, +12.13%] |

The candidate missed 355 of 1,176 scroll frame deadlines. The baseline missed 0 of 1,176. No frame reports were dropped. The check classified both scroll metrics as regressions and exited with status 2. These durations describe one host and the injected delay.

### Which metrics must rule out a regression

Since December 11, 2026, every comparison leases its own ADC device, so comparisons of different pull requests run in parallel. From December 11 to 13, 53 comparisons measured the suite to its fixed endpoint of 64 pairs on ARM64 ADC devices: 48 runs for 38 pull requests and 5 manual runs, each with 32 to 40 primary outcomes. With the lists the report had then, 40 came out green and 9 confirmed a regression in an instruction count. The other 4 ended **needs review** only because the upper bound of `mmkvCycles` or `imagesElapsedMs` was above +5%. None of those four pull requests changed MMKV, and `mmkvInstructions` stayed within 0.01% in all 53 comparisons. Of the two that crossed on `imagesElapsedMs`, one changed only the Android list and the other measured a change of +0.01%.

The table gives the median half-width of the simultaneous interval over these runs, in percentage points, and how often its upper bound was above the limit. A confirmed regression has its whole interval above +5%.

| Primary metric | Median half-width | Upper bound above +5% |
|---|---:|---:|
| `imageCacheRebindElapsedMs` | 8.5 | 43 of 53 |
| `updateElapsedMs` | 7.7 | 39 of 53 |
| `androidViewLayoutCycles` | 6.1 | 37 of 53, 2 confirmed regressions |
| `mountElapsedMs` | 5.3 | 32 of 53 |
| `scrollViewContentUpdateCycles` | 5.1 | 29 of 53 |
| `selfSizingInputCycles` | 4.5 | 20 of 53 |
| `textInputCycles` | 4.1 | 24 of 53 |
| `listEquivalentUpdateCycles` | 3.5 | 18 of 53 |
| `imageCacheRebindCycles` | 3.1 | 13 of 53 |
| `updateCycles` | 3.0 | 11 of 53, 1 confirmed regression |
| `mountCycles` | 2.5 | 7 of 53 |
| `imagesProcessCpuMs` | 2.5 | 5 of 53 |
| `scrollViewTextMountCycles` | 2.4 | 2 of 53 |
| `mmkvCycles` | 2.3 | 3 of 53 |
| `imagesElapsedMs` | 2.1 | 2 of 53 |
| `androidViewLayoutInstructions` | 0.5 | 8 of 53, all confirmed regressions |
| The other nine instruction counts | 0.3 or less | 3 of 53, all confirmed regressions |
| `textInputElapsedMs`, `scrollElapsedMs` | 0.2 or less | 0 of 53 |
| `scrollJankPct` | 0.0 | 0 of 53 |

The `memoizedRerender` counts were added on December 13 and ran in only two of these comparisons.

A median half-width hides how wide the interval gets on a noisy device. `mmkvCycles` and `imagesElapsedMs` stayed near 2 points in most comparisons but reached 4.5 and 4.9 points in some, and each of their crossings came from a comparison whose half-width was above 3 points. The width follows the device, not the number of comparisons running at once. Over nine comparisons on one device the median half-width of `mmkvCycles` was 4.0 points, over eleven on another 1.8 points. It was 2.1 points in comparisons that overlapped ten or more others and 2.6 points in those that ran alone. `imagesElapsedMs` falls on a grid of 33 ms steps from 800 ms, about 4.2% each. One extra step in one launch moves its block by about 2.1%, so the interval is about 2.1 points to either side on a device that rarely misses a step and grows by whole steps on one that misses them more often. On December 9 and 10, sixteen comparisons that ran one at a time had a median half-width of 2.0 points for both metrics and no crossing.

The check therefore requires an upper bound within the margin only for metrics whose bound stayed within +5% in this sample except in a confirmed regression: the instruction counts, the text input and scroll durations and scroll jank. Outside a confirmed regression their half-width stayed at 2.7 points or less. The other durations, including photo mount time, the cycle counts and photo process CPU time fail the check only when their whole interval is above +5%, like the startup and theme timings. MMKV work stays bounded by `mmkvInstructions`. Under this rule the 53 comparisons give 44 green results and the 9 confirmed regressions.

The three comparisons of December 4 were green with 13 primary metrics. From 24 outcomes on, the shared error budget moves each bound out by one block, from the 8th and 25th of the 32 ordered blocks to the 7th and 26th. Halving an interval takes about four times the pairs. Bringing `imageCacheRebindElapsedMs` to 2.5 points would take about 750 pairs, almost twelve times the current endpoint.

List a new duration or cycle count in `REGRESSION_ONLY` in the report. Remove it from there once a sample of comparisons on ADC like this one shows its upper bound above +5% only with a confirmed regression. A low median half-width is not enough: `scrollViewTextMountCycles` had 2.4 points and still crossed twice.

## Physical Android Release calibration

On November 30, 2026, one Samsung Galaxy S25 Ultra (Android 15) ran both comparisons with the same APKs, workload and stopping rule as the sustained ADC runs. The times cover measured app launches. Both tests, including installation and warmup, took 2 min 27 s together. The Device Farm run took 5 min 17 s from creation to completion. [AWS Device Farm run](https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2#/mobile/projects/d2b6a358-e6bb-48fb-9d4a-1a3ccfc727a4/runs/dc479bbc-74e3-4762-96a3-f6bee5c9c04b)

| Sustained workload | First jointly precise look | Measurement time | MMKV change and interval | React change and interval |
|---|---:|---:|---:|---:|
| Identical code | 32 pairs | 1 min 21 s | +0.16% [−3.76%, +3.89%] | +0.34% [−0.82%, +1.36%] |
| Extra MMKV reads | 20 pairs | 51 s | +9.10% [+7.58%, +13.12%] | +0.36% [−1.80%, +1.71%] |

On the phone, the positive control's entire MMKV interval cleared the +5% regression threshold. The matched ADC interval crossed that threshold. These observations cover one handset on one day and one run per condition.

## ADC hardware counters in the Release app

The original PoC used benchmark-only native bindings for the calibration below. The current harness obtains the same per-thread metrics from PerformanceAnalytics 0.2.1. On November 30, 2026, the instrumented fixture ran twice on one native ARM64 Android 15 ADC VM in separate leases. Each comparison ran 64 pairs in alternating order. All 512 measured MMKV and React windows had full hardware-counter coverage. ADC also assigned an x86_64 VM for the same device request. Its native loader failed before the first warmup completed, so that attempt contributed no observations.

| MMKV metric | Identical code | Candidate doing 10.15625% more reads |
|---|---:|---:|
| Elapsed time | +1.35% [−8.42%, +10.34%] | +8.87% [−2.27%, +23.41%] |
| Thread CPU time | +0.82% [−2.99%, +3.11%] | +10.08% [+5.93%, +16.58%] |
| CPU cycles | +0.25% [−1.39%, +1.28%] | +10.55% [+9.37%, +13.14%] |
| Retired instructions | 0.00% [0.00%, 0.00%] | +10.1561% [+10.1561%, +10.1561%] |

The intervals account for all eight outcomes at one fixed endpoint per lease. In the A/A trial, all 128 measured launches retired exactly 631,522,940 instructions in the MMKV section. Extra MMKV reads cleared the +5% regression threshold in cycles and thread CPU time. The React workload stayed the same. Its cycle interval was [−4.21%, +3.64%] in A/A and [−3.55%, +1.63%] in the positive control.

A separate replay checked 20, 24, 32, 48 and 64 pairs, correcting for all eight outcomes and five looks. For both workloads together, instruction counts first reached a five-percentage-point radius after 24 pairs (2 min 14 s in A/A and 2 min 13 s with extra reads). Cycles reached it after 64 pairs (5 min 36 s and 5 min 29 s). Elapsed time and thread CPU time did not reach that joint precision in either series. These times cover measured launches and describe this VM and fixture.

Instructions quantify executed work. Cycles also reflect stalls and can vary with CPU frequency. Both counters here cover user-space execution on the Hermes thread. Elapsed time to React commit also includes waits and scheduling delays. [Linux performance event definitions](https://man7.org/linux/man-pages/man2/perf_event_open.2.html)
