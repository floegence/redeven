---
type: Build Contract
title: Portable native Runtime binaries
tags: [runtime, build, release, linux]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

The shared Runtime/Gateway builder links Linux binaries for glibc and musl without a host loader. Darwin requires the matching Apple builder. Every shipped Runtime uses cgo and terminal-go's `floeterm_native` tag. Redistributors preserve matching source and kit access.

# Contract

Select explicit `<arch>-linux-gnu` or `<arch>-unknown-linux-gnu` cross compilers. Verify compilers and static libraries before copying sources or generating assets.

# Boundaries

Missing tools fail preflight. Missing kit blocks publication.

# Evidence

- `scripts/build_runtime_binary.sh` and its tests: target selection, static preflight and build flags.

- `scripts/collect_runtime_relink.py` and its tests: relocatable object and native archive capture.
