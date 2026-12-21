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

`scripts/dev_desktop.sh` freezes HEAD and tracked/nonignored inputs, including authored OKF/builders/embeds. Generated OKF/assets are verified outputs. Identify tools before cache lookup. Honor manifests, locks and `redevplugin_build_toolchain.json`. Resolve physical aliases and reject sibling/external links. Node CLI uses main-module identity. `--rebuild` forces a rebuild.

Use `.corepack-version` (cache locally if missing or mismatched) and each Desktop/Env `packageManager` pin. Keep Code on npm. Sync locked dependencies without prompts or update notices. Allow pnpm to repair incompatible `node_modules`. Reject linked roots and install errors. Reuse matches unless `REDEVEN_AGENT_FORCE_INSTALL=1` forces one install per package.

Infer macOS static HTTP(S) proxy only absent explicit variables (even empty/lowercase) and opt-out. Preserve NO_PROXY/loopback and explicit PAC/SOCKS; strip only inferred values before launch. Keep TLS and checksums. Retry official Node transient transport/408/429/500/502/503/504 at 1/2s, never certificate/permanent failures. Diagnose CONNECT/origin/URL/bytes; resume owned partials and discard corrupt bytes. Cargo uses locked public crates and proof; offline requires complete cache.

## Bundle

Ship Runtime/plugin runtime/standalone Computer Node/released SDK/UI; Chromium install is explicit. Main is JS/inline CSS; frontends are build-only. Allow main/four preloads/licenses/workers/fonts/Wasm, exclude tests/maps/demos/extra ASAR. Cap at 80 MiB including unpacked; report Runtime/Electron separately and distinguish compressed/installed size. Preserve Computer distribution layout. macOS verifies unsigned/pre-signature Mach-O, normalizes only signature-dependent LINKEDIT and records signed bytes before sealing; Linux manifest unchanged. Offline helper qualification needs no source/global Node.

## Build and lifecycle

Hold checkout lock through compile/typecheck. Go waits for verified renderer assets and fresh OKF, not no-emit TS. Reuse type DB only with matching successful digest. Publish after all workers succeed and inputs still match; cancel descendants on failure. Release checks/notices remain serial.

Receipt binds commit, dirty inputs and compiler settings, excluding Go scratch location. Report groups, not values. Backend-only changes may reuse independent byte-verified Desktop/Env renderer output; shared source, config, dependencies, damage or forced build invalidate it. Reuse compatible Cargo objects, but install each pinned crate in fresh verified root.

Retain intact compatible Gateway; repair owned corrupt/missing packages, select upgrades explicitly. Validate owner/key/session/archive; use schema-5 `connection_id`/supported `gateway_id`, never ledger paths or `trust_profile`. Unsupported state stays unchanged. Key development compression (gzip1/Brotli4) separately from release; exclude other checkout/native caches. Record prep/verify/build time with retained Gateway, exact Runtime and cleanup. Resolver emits path on stdout, diagnostics on stderr; recheck executable. Signals stop owned services only.

## macOS identity

Launch profile Redeven Desktop Dev.app through Launch Services,separate signed Access Dev.app for input/capture. Resolve fingerprint before stop/input freeze: explicit identity,otherwise unique Apple Development,or unique Developer ID only if none. Deduplicate keychains;invalid/missing/ambiguous fails,no ad-hoc fallback;dry-run/stop-only no keychain. Certificate+bundleID preserves requirement,fingerprint in cache,revalidate before staging. Production identity/bundleID remain REDEVEN_DESKTOP_MAC_IDENTITY/com.floegence.redeven.desktop-access. Manifest inventories helpers/seal,outer signing preserves;reject incomplete/ambiguous inventory,relay explicit exclusionPID/media only.

## Profiles, storage and credentials

Checkout-stable profile,source-bound bundle. Newer stores require compatible reader or explicit isolated STATE_ROOT,never reset. [Storage](../architecture/storage-ownership.md) owns preflight/offline relocation before shutdown. Native acceptance requires public sources/retained data/real sandbox/Worker. Unpackaged dev AES256GCM uses retained random0600profile key (not same-user protection);other modes system storage,no constructor probes. Legacy Keychain recovery explicit;atomic migration preserves credentials/Retry/Quit,corruption never resets accounts/runtime/keychain. Publish complete bundles/<manifest-sha256>,retain newest3+selected/reused/live;bound verified inactive count,not bytes/unknown/active growth.

# Boundaries

Prune selected-profile generated verified packages only. Keep newest three, selected/reused/live and active builders. If no candidates remain, skip process inventory. Otherwise any argv/env inventory failure prevents deletion; do not relax macOS sandbox for denied `ps`. `scripts/qualify_dev_bundle_inventory.sh` checks live references then reclamation in a private Linux PID namespace using authorized Docker volume and cached pinned `node:<.node-version>-bookworm`, without host processes/profiles.

# Evidence

Dev/cache tests and Nov 4/8 arm64 qualification covered alias, rebuild/reuse, sealing, relocation and owned cleanup with retained Gateway/Runtime. Git retains original external-volume consent/signal failures; internal checkout needed no TCC change and invalid identity failed before staging. No grant reset.
