---
type: Release Contract
title: OKF release assets
tags: [release, security, supply-chain, okf]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

GitHub publishes the OKF manifest and digest alongside CLI and Desktop packages. Each platform stages the same verification assets. Check both files against signed `SHA256SUMS` before trusting their contents. Keep source provenance and checksum authentication independent.

# Contract

## Mechanism
Stage `okf_bundle.manifest.json` and `okf_bundle.sha256` per platform. Sign the release checksums with Cosign keyless OIDC.

# Boundaries

Neither file alone authenticates source or release.

# Evidence

- `redeven:.github/workflows/release.yml` - Collection, signing and publication.
