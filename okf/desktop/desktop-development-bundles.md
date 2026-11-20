---
type: Development Contract
title: Desktop development sessions and bundles
tags: [desktop, development, storage, retention]
lifecycle: contract
reviewed_at: "2026-11-20"
---
# Summary

Development bundles bind source/dependencies/tools/target/settings and intact outputs; profiles bind physical checkout across branches. Drift rebuilds before launch,never silently reuses old bytes. Published packages remain authoritative. Launcher owns Desktop/Runtime/Gateway lifecycle and cleanup; shared tooling owns dependency preparation.

# Contract

## Source and tooling

`scripts/dev_desktop.sh` freezes HEAD/tracked/nonignored inputs and verifies outputs, rejecting drift. Authored OKF/builders/embeds are inputs; generated OKF/ignored assets are outputs. `--rebuild` forces; `REDEVEN_AGENT_FORCE_INSTALL=1` installs three JS packages once. Manifests/locks and `redevplugin_build_toolchain.json` pin tools. Identify tools before cache lookup and name invalid config. Resolve physical aliases and disallow sibling/external links. Node CLI uses main-module identity.

Infer macOS static HTTP(S) proxy only without explicit variables (including empty/lowercase) or opt-out. Keep NO_PROXY/loopback and explicit PAC/SOCKS policy; remove only inferred values before launch. Preserve TLS/credentials/checksums. Official Node retries transient transport/408/429/500/502/503/504 at 1/2s, not permanent/cert failures. Retain CONNECT/origin/URL/byte diagnostics, resume owned partials only, verify checksums and remove corrupt bytes. Cargo restages locked public crates/proof, offline only with complete cache; no fallback.

## Bundle

Ship Runtime/plugin runtime/standalone Computer Node/released SDK/UI; Chromium install is explicit. Main is JS/inline CSS; frontends are build-only. Allow main/four preloads/licenses/workers/fonts/Wasm, exclude tests/maps/demos/extra ASAR. Cap at 80 MiB including unpacked; report Runtime/Electron separately and distinguish compressed/installed size. Preserve Computer distribution layout. macOS verifies unsigned/pre-signature Mach-O, normalizes only signature-dependent LINKEDIT and records signed bytes before sealing; Linux manifest unchanged. Offline helper qualification needs no source/global Node.

## Build and lifecycle

For native development, Go waits for verified renderer assets and fresh knowledge, not for no-emit TypeScript. Hold the checkout lock through compilation and type checking. Only reuse a successful incremental type database with its matching digest. Publish only after all workers succeed and inputs still match; cancel descendants on failure. Release builds keep their serial checks and notice verification.

The full receipt binds the commit and dirty inputs. Exclude Go scratch location, not compiler settings. Report changed input groups without logging values. Desktop and embedded renderers may independently reuse byte-verified outputs across backend-only Go changes; shared frontend sources, dependencies, build configuration or damaged output invalidate reuse. Forced builds bypass both. Across published plugin versions, Cargo may reuse compatible dependency objects; each exact pinned crate is still installed into a fresh root and verified with its own proof.

Reuse compatible intact Gateway,never auto-upgrade drift;repair owned missing/corrupt packages,explicit Update selects. Dirty bytes/key generations,missing key session cache/archive owner validation. Startup/cleanup read schema5 connection_id/supported gateway_id,never trust_profile/changed-record/ledger paths;unsupported unchanged.

Dev gzip1/Brotli4/release-max are keyed profiles; exclude other worktree/native caches. Record prep/verify/build timing. Acceptance requires retained Gateway/exact Runtime/cleanup,not empty-profile speed. Resolver stdout path/stderr diagnostics;propagate failure/recheck executable. Signals stop owned services only.

## macOS identity

Launch profile Redeven Desktop Dev.app through Launch Services,separate signed Access Dev.app for input/capture. Resolve fingerprint before stop/input freeze: explicit identity,otherwise unique Apple Development,or unique Developer ID only if none. Deduplicate keychains;invalid/missing/ambiguous fails,no ad-hoc fallback;dry-run/stop-only no keychain. Certificate+bundleID preserves requirement,fingerprint in cache,revalidate before staging. Production identity/bundleID remain REDEVEN_DESKTOP_MAC_IDENTITY/com.floegence.redeven.desktop-access. Manifest inventories helpers/seal,outer signing preserves;reject incomplete/ambiguous inventory,relay explicit exclusionPID/media only.

## Profiles, storage and credentials

Checkout-stable profile,source-bound bundle. Newer stores require compatible reader or explicit isolated STATE_ROOT,never reset. [Storage](../architecture/storage-ownership.md) owns preflight/offline relocation before shutdown. Native acceptance requires public sources/retained data/real sandbox/Worker. Unpackaged dev AES256GCM uses retained random0600profile key (not same-user protection);other modes system storage,no constructor probes. Legacy Keychain recovery explicit;atomic migration preserves credentials/Retry/Quit,corruption never resets accounts/runtime/keychain. Publish complete bundles/<manifest-sha256>,retain newest3+selected/reused/live;bound verified inactive count,not bytes/unknown/active growth.

# Boundaries

Prune only selected-profile generated packages,never active builders/grants/unrelated processes.

Do not inspect processes when the newest three and selected bundle cover all verified packages. Otherwise, a failed arguments/environment inventory prevents all deletion. A macOS test sandbox can deny execution of the setuid `ps`; this is not a volume permission to relax. The native suite verifies preservation on actual denial. For positive acceptance, run `bash scripts/qualify_dev_bundle_inventory.sh` with Docker storage on the authorized test volume and the pinned `node:<.node-version>-bookworm` image already available. Its private Linux PID namespace tests live argument and environment references, then reclamation after exit, without access to host processes or profiles.

# Evidence

Dev/cache tests and Nov 4/8 arm64 qualification covered alias, rebuild/reuse, sealing, relocation and owned cleanup with retained Gateway/Runtime. Git retains original external-volume consent/signal failures; internal checkout needed no TCC change and invalid identity failed before staging. No grant reset.
