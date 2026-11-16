---
type: Development Contract
title: Desktop development sessions and bundles
tags: [desktop, development, storage, retention]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Development bundles bind source/dependencies/tools/target/settings and intact outputs; profiles bind physical checkout across branches. Drift rebuilds before launch,never silently reuses old bytes. Published packages remain authoritative. Launcher owns Desktop/Runtime/Gateway lifecycle and cleanup; shared tooling owns dependency preparation.

# Contract

## Source and tooling

scripts/dev_desktop.sh freezes HEAD/tracked/nonignored inputs (authored OKF/builders/embeds),rejects drift,verifies outputs; generated OKF/ignored assets are outputs. --rebuild forces; REDEVEN_AGENT_FORCE_INSTALL=1 installs3JS packages once. Manifests/locks choose managers,Rust pin from redevplugin_build_toolchain.json. Capture tool identity first,install only cache miss; invalid pins identify config. Resolve physical aliases; package-local links allowed,sibling/external sources forbidden. Node CLI uses main-module identity.

macOS infers static HTTP(S) proxy only absent explicit variables (even empty/lowercase) and opt-out; retain NO_PROXY/add loopback,explicit PAC/SOCKS policy. Preserve TLS/credentials/checksums; remove inferred proxy only before launch. Official Node transport/408/429/500/502/503/504 retries3times with1/2s backoff; permanent/cert stop. Preserve CONNECT/origin/URL/byte diagnostics,only owned partial resume,fresh checksum/cache verification,remove bad bytes. Cargo reuse restages exact locked public crates/regenerates proof; offline complete cache allowed,no corrupt/compiler fallback. Source change rebuilds whole product.

## Bundle

Ship Runtime/plugin runtime/standalone Computer Node/released SDK/UI; Chromium install explicit. PureJS/inlineCSS main,build-only frontends; native/updater unchanged. Allow main/4preloads/licenses/workers/fonts/Wasm,exclude tests/maps/demos/extraASAR,limit80MiB including unpacked; report Runtime/Electron separately. Preserve Computer release layout/licenses/binary/manifest. Mac verifies pre-signature/unsigned Mach-O,normalizes only signature-dependent LINKEDIT,derives signed record before seal,rejects drift;Linux manifest unchanged. Relocated offline helper qualification needs no source/global Node. Audit components/archive/cache,distinguish compressed/installed size.

## Build and lifecycle

Overlap preparation with owned worker outputs; Env typecheck/build share lock,Go waits embeds,dependency workers preserve serial digest/order. Publish complete unchanged inputs only,cancel/failure stops descendants/preserves error. Dev skips notice freshness,staged/main require,release after assets. Reuse compatible intact Gateway,never auto-upgrade drift;repair owned missing/corrupt packages,explicit Update selects. Dirty bytes/key generations,missing key session cache/archive owner validation. Startup/cleanup read schema5 connection_id/supported gateway_id,never trust_profile/changed-record/ledger paths;unsupported unchanged.

Dev gzip1/Brotli4/release-max are keyed profiles; exclude other worktree/native caches. Record prep/verify/build timing. Acceptance requires retained Gateway/exact Runtime/cleanup,not empty-profile speed. Resolver stdout path/stderr diagnostics;propagate failure/recheck executable. Signals stop owned services only.

## macOS identity

Launch profile Redeven Desktop Dev.app through Launch Services,separate signed Access Dev.app for input/capture. Resolve fingerprint before stop/input freeze: explicit identity,otherwise unique Apple Development,or unique Developer ID only if none. Deduplicate keychains;invalid/missing/ambiguous fails,no ad-hoc fallback;dry-run/stop-only no keychain. Certificate+bundleID preserves requirement,fingerprint in cache,revalidate before staging. Production identity/bundleID remain REDEVEN_DESKTOP_MAC_IDENTITY/com.floegence.redeven.desktop-access. Manifest inventories helpers/seal,outer signing preserves;reject incomplete/ambiguous inventory,relay explicit exclusionPID/media only.

## Profiles, storage and credentials

Checkout-stable profile,source-bound bundle. Newer stores require compatible reader or explicit isolated STATE_ROOT,never reset. [Storage](../architecture/storage-ownership.md) owns preflight/offline relocation before shutdown. Native acceptance requires public sources/retained data/real sandbox/Worker. Unpackaged dev AES256GCM uses retained random0600profile key (not same-user protection);other modes system storage,no constructor probes. Legacy Keychain recovery explicit;atomic migration preserves credentials/Retry/Quit,corruption never resets accounts/runtime/keychain. Publish complete bundles/<manifest-sha256>,retain newest3+selected/reused/live;bound verified inactive count,not bytes/unknown/active growth.

# Boundaries

Prune only selected-profile generated packages,never active builders/grants/unrelated processes.

# Evidence

dev_desktop.sh/cache tests and November4/8 ARM64 alias/rebuild/reuse/LaunchServices/seal/relocation qualification passed owned cleanup and retained Gateway/runtime. Original external-volume consent and signal failures remain in Git;internal checkout used no TCC change,invalid identity failed before staging. No grant reset.
