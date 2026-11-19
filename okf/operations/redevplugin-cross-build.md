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

The preparer selects builder/target, prepares Rust, downloads missing Zig over HTTPS with checksum and bounded retries, then probes C compilation/archiving, Rust linking and executable validity before packaging. Native Darwin uses Apple tools; native Linux uses its compiler/static libraries.

macOS maps Linux amd64/arm64 to x86_64/aarch64 musl. Target-specific cc-rs CC/AR settings use private wrappers; the CC wrapper removes only the exact Rust triple injected by cc-rs, supplies Zig's target, PIC and disables Zig's implicit undefined-behavior instrumentation. Rust LLD remains responsible for static PIE; existing ELF architecture, interpreter and dynamic dependency rejection stay authoritative. No ambient target GCC or installed PATH Zig is assumed.

Desktop preflights before copying source or building UI/Go. Staging independently invokes the same owner. Development Cargo identity binds exact published crate digest, compiler versions, Zig archive/binary, target flags, wrapper and validation inputs. Desktop package-cache v2 binds host, target, input inventory, release manifest and source identity; older disposable entries rebuild. `REDEVEN_REDEVPLUGIN_TOOLCHAIN_CACHE` selects an absolute tool cache; `REDEVEN_TOOLCHAIN_OFFLINE=1` requires cached tools. Rust's narrower offline setting remains available.

Startup/package pruning recognizes only release-source cache namespaces. It never traverses sibling toolchain, Cargo, source-package, plugin-manifest or unknown caches. Only toolchain preparation cleans its own download, extraction and probe directories after completion/cancellation; concurrent requests cannot unlink active inputs.

Localize distinct tool/cache, acquisition, compile and validation errors; retain raw diagnostics. Compiler errors never retry over network. Cancel/timeout stops the owned group, escalates after two seconds, waits for close and cleans state. Replace only after complete package preparation; uploads use the bounded transfer budget. Require checksums, signed release consumption, SBOM, provenance and product signing.

# Boundaries

Redeven owns compiler preparation, target packaging, cache isolation and product signing. Published ReDevPlugin owns execution, containment and Worker contracts; cross-compilation cannot qualify an upstream runtime defect. Native target execution and the production Desktop update path require separate acceptance; architecture emulation and main-process harnesses do not certify native containment or GUI interaction.

# Evidence

November4 three regressions reproduced pruning open Zig archives. Namespace-scoped repair preserved tool/Cargo/source/manifest/unknown owners. Actual Desktop methods built checksummed3.15.0 from empty target caches during100ms pruning,verified staticPIE/signatures,reached nativeAMD64Linux/ARM64Docker readiness,then reused cache;offline/refused/canceled retained installs and cleaned tools. These were not GUI clicks. Native I/O/isolation passed,but emulatedAMD64 containment failed and3.15.0 duplicateTCP-close remained unaccepted; [performance](redevplugin-performance-qualification.md) retains limits. prepare_redevplugin_build_toolchain.mjs,its tests and runtimePackageCache.test.ts own checks; Git retains timings/failures.
