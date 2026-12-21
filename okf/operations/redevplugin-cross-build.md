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

Darwin uses Apple tools, Linux native static libraries. For macOS→x86_64/aarch64 musl, fetch verified Zig over HTTPS with bounded retries. Private cc-rs CC/AR wrappers strip only injected Rust triple, select Zig target/PIC and disable implicit UB instrumentation. Rust LLD links static PIE. Probe C compile/archive, Rust link and execution. Reject wrong ELF architecture, interpreter, dynamic dependencies and ambient GCC/Zig fallback.

Cargo proof covers crate digest, compilers, Zig archive/binary, flags, wrappers and validation inputs. Package-cache v2 binds host/target, inputs, manifest and source. Rebuild older entries. Use absolute `REDEVEN_REDEVPLUGIN_TOOLCHAIN_CACHE`. `REDEVEN_TOOLCHAIN_OFFLINE=1` requires complete cache, including Rust-only builds.

Prune inactive release-source packages only. Clean owned downloads, extraction and probes. Separate tool/acquisition/compile/validation errors. Never retry compiler failures as network errors. On cancel/timeout stop owned group, escalate after 2 s, wait and clean. Prepare before replacement. Budget uploads separately. Require checksums, signed release, SBOM, provenance and product signing.

# Boundaries

Redeven owns builds and signing, published ReDevPlugin execution and containment. Qualify native execution and Desktop updates separately from emulation/harnesses.

# Evidence

November 4 namespace fix resolved three open Zig archive pruning failures. Desktop built verified 3.15.0 from empty target cache during 100 ms pruning. Static PIE, signatures, native Linux AMD64/ARM64 Docker readiness, reuse, offline/refusal/cancel cleanup and native I/O/isolation passed. Emulated AMD64 containment failed. Duplicate TCP close remained open. See [performance](redevplugin-performance-qualification.md), prepare_redevplugin_build_toolchain.mjs tests, runtimePackageCache.test.ts and Git.
