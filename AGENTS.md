# Repository preferences

- Publish this project's npm packages without personal account scopes.
- Include a real caller with a new API when practical. A narrow throwing stub is fine when another part is not implemented yet; keep prerequisite PRs buildable.
- Apply review feedback to equivalent code throughout the affected PR stack.
- Workarounds for upstream bugs must have an upstream issue report, ideally also a PR fixing the issue. Add a nearby `// TODO:` comment linking the issue and any fix PR, and stating when to remove the workaround after the fix is released. For Swift compiler or Swift/C++ interop bugs, use `swiftlang/swift`.
- Weigh recovery complexity against practical benefit. Propagation or a runtime assertion can be acceptable for unexpected failures with no useful recovery, e.g. allocation failures in otherwise valid conversions. Check failure modes and caller behavior first; preserve errors for normal fallible calls instead of forcing success.
- Put extra diagnostics for programming mistakes behind `NITRO_DEBUG`, including helpful assertions and early checks. Keep validation and error handling needed for release correctness or normal invalid input.
- Add or extend a paired Android Release performance scenario for new runtime features and changes to features without performance coverage. Exercise the public entry point and check the native result outside the measured window. See [contributing performance coverage](CONTRIBUTING.md#contributing-performance-coverage).
- Commit benchmarks for performance work to the repo, on each platform the change affects, in the same PR or a stacked PR on top. Follow the existing guidelines and examples. Use a [JS performance test](scripts/performance/js/README.md) for the cost of framework JavaScript alone, and a [Release harness scenario](scripts/performance/README.md) for anything that involves native work, layout or frames, with `scripts/performance/scenarios/` as examples.
- Add tests for bug fixes and new behavior to the repo, in the same PR. Do not remove existing tests.
- Use the user's Git identity; no AI author or co-author.
- Use Humanizer for public prose when available. Keep PR descriptions short and concrete. Never use em dashes.

Use the relevant skill:

- [TypeScript](.agents/skills/nitro-ui-typescript/SKILL.md) for all TypeScript and TSX changes, including Nitrogen and generated TypeScript.
- [Nitrogen](.agents/skills/nitro-ui-nitrogen/SKILL.md) for generator changes.
- [Swift/C++](.agents/skills/nitro-ui-swift-cxx/SKILL.md) for converters and bridge changes.
- [Renderer ownership](.agents/skills/nitro-ui-renderer-ownership/SKILL.md) for renderer or navigation view, gesture, callback, and mount/unmount lifecycle changes.

## Pull request titles

Keep the existing Conventional Commits prefix, such as `fix(renderer):`. When a change belongs to one component of an area, add it as a subscope, such as `feat(renderer/list):` or `perf(renderer/image):`. Release notes group commits by area, then by subscope. Use the plain area scope for changes across the area. For bug fixes, name the observable symptom. Include the platform or trigger if it helps readers recognize the bug. Use the PR description to explain how the fix works. For other PRs, name the outcome for users or contributors.

- Original title `fix(renderer): keep a covered Android screen's safe area insets across a resize`
- Symptom-first title `fix(renderer): prevent blank Android screens on back navigation after a window resize`
