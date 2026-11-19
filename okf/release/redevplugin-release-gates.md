---
type: Release Contract
title: ReDevPlugin release artifact gate
tags: [release, redevplugin, artifacts, signing]
lifecycle: contract
reviewed_at: "2026-11-03"
---
# Summary

Consume the coordinated published ReDevPlugin release with artifacts bound to tag, source, target, digest, signer and receipt. Exactly one platform-release-manifest.json binds tag/source/workflow/attestation. Independently verify Go proxy/SumDB h1/go.mod, two npm SHA512/provenance, runtime/worker crates checksums/Cargo VCS, manifest version/closed coordinate order/contract-set hash.

# Contract

## Publication

Pin coordinated Go/Env releases. Boundary scan rejects sibling/workspace/replace/npm links, copies, Rust paths and duplicate core; exclude generated/deps, fail on scan errors. No committed packages/parallel catalog. Validated latest-only metadata chooses immutable transport, not trust. Reject partial/local/mutable/mismatch before construction.

Verify HTTPS/redirects; initial + three network retries including handshake. Connect 15 s, transfer 60 s, retry-start 120 s; last transfer may finish later. Exhaustion clears partials and stops before Rust. No validation retries. `--manifest-file` same validation offline. Node CLI requires nonempty evidence through canonical/symlink paths.

## Native artifacts

Linux/Darwin amd64/arm64 exact published crate/lock and Rust 1.98.0. Check tools/targets first; reuse verified warm cache. Transient install retries default 3/max 5; integrity/signature/manifest stop. `REDEVEN_RUSTUP_OFFLINE=1` bounds Rustup, not manifest/Cargo checks. Honor proxies; no probe installs/TLS bypass. Recheck installed Cargo. Download 120 s, 2/4 s backoff capped 60 s; cancel cleans owned work.

Linux static PIE has no interpreter/dynamic libs. Darwin native 64-bit Mach-O: Developer ID/harden/timestamp (dev ad hoc). Only plugin runtime gets exactly `com.apple.security.cs.allow-unsigned-executable-memory=true` for Wasmtime; keep library validation, verify signed entitlement/hardened flag at stage/consume. Dev cache includes signing profile/verifier. Emit binary, SPDX, provenance, notices, signature, certificate. Sigstore binds tag workflow; ephemeral Ed25519 fails `--require-release`. Cosign 3 disables new bundle/signing config without dropping identity/transparency.

`redeven.redevplugin_runtime_build.v1` binds publication, files, target, tools/source/workflow/signer. Recheck descriptor/target/profile/signature, trust expected marker digest. Runtime archive is Redeven, plugin runtime, six evidence files and license/notices only.

## Desktop/collector

Validate name/closed flat inventory/targets before `.bundle/<target>` replace; Gateway separate. Exclude only separately signed plugin runtime from macOS signing, preserve its proof; sign Redeven/Computer/Sparkle/bridge. Copy Computer resources/licenses after assembly; verify startup before signing and after refreshing signer-visited Runtime/Computer descriptors before seal.

Inspect final DEB/RPM/read-only DMG and emit installer-bound v2 runtime/six-file receipts. Verify Apple Team/signature/hardening/updater/staple/distribution; `lipo` binary before `-verify_arch`. No rg requirement; pipefail fully consumed. Linux relink archives separate; derive epoch/windows and normalize feeds before signing. DEB ustar/GNU regular files/directories with bounded long names/metadata root; RPM no build-ID symlinks. Bounded no-follow snapshots reject unsafe paths, duplicates, links/devices/privileged modes, sparse/PAX, malformed/trailing/oversize data.

Collector needs four Runtime/Gateway, four Desktop and two Center dirs: four Redeven and four Gateway archives, two each DEB/RPM/DMG, six receipts, identical shared metadata and two Center archives/receipts per [CI](ci-and-release-gates.md). Installer jobs upload installer/receipt/latest-linux YAML only. Hash/copy same open descriptor, check inode/metadata, fsync/link without replacing; failure cleans partial output. Windows `managed_wsl_archive` validates one Linux amd64 archive by version/source/size/hash and rejects `redeven.exe`; formal release rejects Windows until certified.

Require release-only consumption, signed checksums, `safe_extract_tar.py`, complete draft name/size/hash readback. [Installer](self-contained-installer.md) owns activation/retention.

# Boundaries

[CI](ci-and-release-gates.md) owns scheduling/exact-tip; [integration](plugin-integration-gates.md) Host/market/UI. Local/unreleased/mutable/partial/Windows bytes establish no provenance. Packages prove neither execution nor physical-host acceptance.

# Evidence

- redeven:scripts/check_redevplugin_release_artifacts.sh
- redeven:scripts/stage_redevplugin_release_artifacts.sh
