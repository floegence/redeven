---
type: Development Contract
title: Desktop development sessions and bundles
tags: [desktop, development, storage, retention]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Development bundles bind source/dependencies/tools/target/settings and intact outputs; profiles bind physical checkout across branches. Rebuild on drift before launch. Published packages remain authoritative. Launcher owns Desktop/Runtime/Gateway lifecycle and cleanup; shared tooling owns dependency preparation.

# Contract

## Source and tooling

`scripts/dev_desktop.sh` freezes HEAD and tracked/nonignored inputs including authored OKF, builders and embeds. Verify generated outputs. Identify tools before cache lookup. Honor manifests, locks and `redevplugin_build_toolchain.json`. Resolve physical aliases. Reject external/sibling links. Use Node main-module identity. `--rebuild` bypasses reuse.

Use `.corepack-version` (cache locally if absent/mismatched) and Desktop/Env `packageManager` pins. Code stays on npm. Sync locked dependencies without prompts or notices. Allow pnpm to repair incompatible `node_modules`. Fail on linked roots or install errors. Reuse matches unless `REDEVEN_AGENT_FORCE_INSTALL=1` forces one install/package.

Infer macOS static HTTP(S) proxy only without explicit variables (even empty/lowercase) or opt-out. Preserve NO_PROXY/loopback and explicit PAC/SOCKS. Strip inferred values before launch. Keep TLS/checksums. Retry transient official Node transport or 408/429/500/502/503/504 after 1/2 s, never certificate/permanent errors. Report CONNECT/origin/URL/bytes. Resume owned partials, discard corrupt data. Cargo needs locked public crates and proof, offline a complete cache.

## Bundle

Ship Runtime/plugin runtime, standalone Computer Node, released SDK and UI. Chromium requires explicit install. Main uses JS/inline CSS. Frontends are build-only. Include main, four preloads, licenses, workers, fonts and Wasm. Exclude tests/maps/demos/extra ASAR. Limit to 80 MiB including unpacked. Report Runtime/Electron separately and compressed vs installed sizes. Preserve Computer layout. On macOS verify unsigned Mach-O, normalize signature-dependent LINKEDIT only and record signed bytes before sealing. Keep Linux manifest. Qualify helpers offline without source/global Node.

## Build and lifecycle

Lock checkout through compile/typecheck. Go waits for verified renderers and fresh OKF independently of no-emit TS. Reuse type DB by successful digest. Cancel descendants on failure. Publish after all workers pass and inputs match. Keep release checks/notices serial.

The profile receipt binds commit, checkout, dirty inputs, dependencies and compiler settings except Go scratch paths. Root README edits at the same commit remain frozen during preparation but do not invalidate the product. Independently check Desktop, Env App, Code App, OKF, Computer and plugin inputs and bytes. Keep shared and unknown inputs conservative. Plugin evidence binds commit and branch. Stage verified native files into a fresh bundle and retain consumption and signature checks. Reuse compatible Cargo objects with fresh verified crate roots.

On APFS reuse a dependency tree digest only after a full byte scan between matching inventories with nonzero file write generations. Include the verifier, file identities, sizes, modes, changes and contained links. Missing evidence falls back to bytes. Force a fresh scan on explicit rebuild. Recheck inputs and reused assets before publication. The receipt checksum detects damage within the trusted local profile and does not authenticate the user.

Prefetch missing locked Go versions in parallel with development builds, using the selected module cache and private manifest copies. Report observed progress and stop after 120 seconds without growth. Retry explicitly. Keep normal Go verification.

Record preparation phases separately from Electron handoff. Unpackaged dev writes elapsed milliseconds to profile `desktop/dev-startup.json`. Launcher readiness requires both a visible window and the mounted launcher after two animation frames. It does not measure Environment readiness or a completed click.

Keep intact compatible Gateway. Repair owned packages, upgrade explicitly. Verify owner/key/session/archive and schema-5 `connection_id`/supported `gateway_id`. Never trust ledger paths or `trust_profile`. Leave unsupported state intact. Separate development gzip1/Brotli4 keys from release, other checkouts and native caches. Record prep/verify/build times, retained Gateway, exact Runtime and cleanup. Resolve path on stdout, diagnostics on stderr. Recheck executable. Signal owned services only.

## macOS identity

Launch profile Redeven Desktop Dev.app via Launch Services. Sign Access Dev.app separately for input/capture. Before stop or input freeze resolve explicit identity, else unique Apple Development, else unique Developer ID only if none. Deduplicate keychains. Reject invalid, missing or ambiguous results. No ad hoc fallback or dry-run/stop-only keychain access. Cache fingerprint and recheck before staging. Preserve certificate/bundle ID requirement and production REDEVEN_DESKTOP_MAC_IDENTITY/com.floegence.redeven.desktop-access. Outer signing preserves helper inventory and seal. Reject incomplete/ambiguous inventory. Relay explicit exclusion PID/media only.

## Profiles, storage and credentials

Newer stores need compatible reader or isolated STATE_ROOT. Never reset. Follow [storage preflight](../architecture/storage-ownership.md) before shutdown/relocation. Native acceptance uses public sources, retained data, real sandbox and Worker.

Unpackaged dev uses AES-256-GCM with retained random 0600 profile key, without same-user protection. Other modes use system storage. No constructor probes. Legacy Keychain migration requires explicit atomic action preserving credentials, Retry and Quit. Corruption never resets accounts, Runtime or Keychain.

# Boundaries

Publish complete bundles/<manifest-sha256>. Prune only verified generated packages in selected profile. Keep newest three, selected/reused/live and active builders. Bound inactive count only. Inventory argv/env only with candidates. On failure skip deletion without relaxing macOS sandbox. `scripts/qualify_dev_bundle_inventory.sh` tests live references and reclamation in private Linux PID namespace on authorized Docker volume with cached `node:<.node-version>-bookworm` and no host processes/profiles.

# Evidence

Nov 4/8 arm64 dev/cache qualification covered alias, reuse/rebuild, sealing, relocation and owned cleanup with retained Gateway/Runtime. Git records external consent/signal failures. Internal checkout needed no TCC change. Invalid identity failed before staging. No grant reset.
