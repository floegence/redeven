---
type: Runtime Build Contract
title: ReDevPlugin target build toolchain
tags: [plugins, desktop, runtime, packaging]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Redeven prepares target C compilation and archiving alongside Rust before building the exact published ReDevPlugin source crate. macOS builds Linux static PIE with pinned Zig and the existing Rust LLD wrapper. `scripts/redevplugin_build_toolchain.json` pins Rust 1.98.0, Zig 0.16.0, official archive checksums and build-input files.

# Contract

Prepare Rust and target C/archiver before building exact published crate; native Darwin uses Apple tools, Linux native compiler/static libraries. Fetch pinned Zig over HTTPS with bounded retries/checksum, then probe C compile/archive, Rust link and executable validity. On macOS cross-build Linux x86_64/aarch64 musl with private cc-rs CC/AR wrappers. Strip only cc-rs's injected Rust triple; set Zig target/PIC and disable implicit UB instrumentation. Rust LLD links static PIE. Reject wrong ELF architecture, interpreter or dynamic deps. No ambient GCC/Zig fallback.

Desktop preflights before copying source/building UI or Go; staging calls same owner. Bind development Cargo proof to crate digest, compilers, Zig archive/binary, target flags, wrappers and validation inputs. Package-cache v2 binds host/target, inputs, release manifest and source; old entries rebuild. `REDEVEN_REDEVPLUGIN_TOOLCHAIN_CACHE` is absolute; `REDEVEN_TOOLCHAIN_OFFLINE=1` requires complete cache. Rust-only offline remains available.

Prune only release-source package namespaces; tool preparation alone cleans its downloads/extraction/probes. Never unlink active inputs or traverse Cargo/tool/source/manifest/unknown caches. Separate tool, acquisition, compile and validation errors. No network retry on compiler failure. Cancel/timeout stops owned group, escalates after 2s, waits and cleans. Fully prepare before replacement; uploads use transfer budget. Require checksums, signed release, SBOM, provenance and product signing.

# Boundaries

Redeven owns compiler preparation, target packaging, cache isolation and product signing. Published ReDevPlugin owns execution, containment and Worker contracts; cross-compilation cannot qualify an upstream runtime defect. Native target execution and the production Desktop update path require separate acceptance; architecture emulation and main-process harnesses do not certify native containment or GUI interaction.

# Evidence

November4 three regressions reproduced pruning open Zig archives. Namespace-scoped repair preserved tool/Cargo/source/manifest/unknown owners. Actual Desktop methods built checksummed3.15.0 from empty target caches during100ms pruning,verified staticPIE/signatures,reached nativeAMD64Linux/ARM64Docker readiness,then reused cache;offline/refused/canceled retained installs and cleaned tools. These were not GUI clicks. Native I/O/isolation passed,but emulatedAMD64 containment failed and3.15.0 duplicateTCP-close remained unaccepted; [performance](redevplugin-performance-qualification.md) retains limits. prepare_redevplugin_build_toolchain.mjs,its tests and runtimePackageCache.test.ts own checks; Git retains timings/failures.
