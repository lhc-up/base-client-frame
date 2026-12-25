# Effective electron-builder metadata injection discussion

**Date:** 2026-09-25

**Status:** Pending discussion; do not implement as part of the current business migration.

## Confirmed understanding

- `electron-builder` intentionally resolves `productName` in this order:
  1. `productName` in build configuration;
  2. top-level `package.json.productName`;
  3. top-level `package.json.name`.
- Allowing `electron-builder.config.js` to override the package value is therefore standard electron-builder behavior, not a frame configuration defect.
- Frame should continue to merge user builder configuration normally. The previously considered package-identity ownership guard is not approved and must not be implemented without a new decision.
- The current business project still moves `productName` to `package.json` and removes the duplicate builder value as a local cleanup; this does not establish a universal frame restriction.

## Preferred direction to investigate

`__BC_BUILD__` should expose the metadata that is finally effective for the current command. For `productName`, a packaged app should ideally observe the same value in `__BC_BUILD__.productName` that electron-builder uses after applying its documented resolution order.

The same principle may apply to other build metadata if frame and electron-builder can currently resolve different effective values.

## Current sequencing problem

The pack command currently derives `buildInfo` from `package.json` before resolving and merging `electron-builder.config.js`. As a result, a builder-level `productName` override affects packaging but cannot flow back into the already-derived `__BC_BUILD__` value.

Any solution must account for these command differences:

- `pack` loads builder configuration and compiles application bundles.
- `build`, `dev:web`, `dev:app`, and `child` derive build metadata without loading builder configuration.
- `installer` loads builder configuration but reuses an existing prepackaged application and does not derive new `__BC_BUILD__` values.

## Open questions

1. Should effective builder metadata apply only to `pack`, or must `build`/`dev:app` expose the same values?
2. Should frame resolve a small metadata projection before deriving build info, or reorder the full builder-config resolution during `pack`?
3. Which builder fields are allowed to influence `__BC_BUILD__` beyond `productName`?
4. How should function-style builder configuration and command-specific values participate without evaluating user configuration twice?
5. What invariant should hold between `pack --dir` and the later `installer` command?

## Acceptance criteria for a future design

- Preserve electron-builder's documented override semantics.
- Evaluate user builder configuration at most once per command.
- Keep Web-only commands independent from electron-builder configuration unless explicitly justified.
- Ensure packaged code and packaging artifacts agree on effective metadata.
- Add regression coverage for package fallback, builder override, function-style configuration, and `pack --dir` followed by `installer`.
