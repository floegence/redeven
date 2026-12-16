---
type: Runtime Build Contract
title: ReDevPlugin target build toolchain
tags: [plugins, desktop, runtime, packaging]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

For the exact published ReDevPlugin crate, prepare target C, archiver and Rust before Desktop source copy, UI or Go. Staging shares this preflight. `scripts/redevplugin_build_toolchain.json` pins Rust 1.98.0, Zig 0.16.0, official checksums and build inputs.

# Contract

Use Apple tools on Darwin and native compiler/static libs on Linux. On macOS cross-build x86_64/aarch64 musl with checksummed Zig over HTTPS and bounded retries. Private cc-rs CC/AR wrappers strip only injected Rust triple, select Zig target/PIC and disable implicit UB instrumentation. Rust LLD links static PIE. Probe C compile/archive, Rust link and executable. Reject wrong ELF arch, interpreter, dynamic deps or ambient GCC/Zig fallback.

Bind Cargo proof to crate digest, compilers, Zig archive/binary, flags, wrappers and validation inputs. Package-cache v2 binds host/target, inputs, manifest and source. Rebuild older entries. Use absolute `REDEVEN_REDEVPLUGIN_TOOLCHAIN_CACHE`. `REDEVEN_TOOLCHAIN_OFFLINE=1` needs complete cache. Support Rust-only offline.

Prune only inactive release-source packages. Leave Cargo/tool/source/manifest/unknown caches to owners. Preparation cleans its downloads, extraction and probes. Separate tool, acquisition, compile and validation errors. Never network-retry compiler failures. On cancel/timeout stop owned group, escalate after 2 s, wait and clean. Prepare before replacement. Budget uploads separately. Require checksums, signed release, SBOM, provenance and product signing.

# Boundaries

Redeven owns tooling, packaging, caches and signing. Published ReDevPlugin owns execution, containment and Worker. Qualify native execution and production Desktop updates independently of emulation or main-process harnesses.

# Evidence

November 4 reproduced three open Zig archive pruning failures. Namespace fix protected other owners. Real Desktop methods built verified 3.15.0 from empty target cache under 100 ms pruning. Static PIE, signatures, native Linux AMD64/ARM64 Docker readiness and reuse passed. Offline/refusal/cancel retained installs and cleaned tools. Native I/O/isolation passed. Emulated AMD64 containment failed and duplicate TCP close remained open. See [performance](redevplugin-performance-qualification.md), prepare_redevplugin_build_toolchain.mjs tests, runtimePackageCache.test.ts and Git for limits, timings and failures.
