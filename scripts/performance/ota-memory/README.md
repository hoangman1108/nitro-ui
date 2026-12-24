# Android Release OTA peak memory

Use a disposable checkout, the example app's Android build environment and a low-memory Android phone. Set `SERIAL` to the phone's ADB serial. The runner needs reverse port 9875 and clears the data of `com.margelo.nitroui.example.otamemory` before and after each measurement.

```sh
git submodule update --init --recursive
python3 scripts/performance/prepare.py . otamemory --workload scripts/performance/ota-memory/workloads.tsx
bun install
(cd apps/example && bun run android --release --build-only --abi arm64-v8a)
apk=$(jq -er '.elements[0].outputFile' apps/example/.nitro/android/apks/release.json)
adb -s "$SERIAL" install -r "$apk"
bun scripts/performance/ota-memory/run.ts "$SERIAL" 2 > ota-memory.jsonl
```

The last argument sets the number of pairs. Each pair compares a full gzip download with a zlib patch for the same 16 MiB Hermes bytecode. The order alternates. A separate process seeds the native store with an 8 MiB base before each launch. Half the target's payload matches the base, giving roughly 12 MiB and 6 MiB over the wire. The host verifies the patch before serving either case.

The Release workload calls `OTAClient.downloadAndStage` over loopback HTTP. Android reports process RSS and its high-water mark from `/proc/self/status` immediately before and after the call. This includes networking, JS and native buffers, file I/O and staging. The workload then verifies the transfer mode, byte count, stored object and staged release ID. It never launches the synthetic release.

Each JSON line records the transfer sizes, Android's `lowRamDevice` flag and both memory snapshots in KiB. Compare `after.peakKiB` for absolute peak RSS and `peakDeltaKiB` for the increase over pre-download RSS. The runner rejects samples when the process changed or the transfer never exceeded the previous peak. The high-water mark is process-wide, so other app work during the interval contributes too.
