---
type: Release Contract
title: OKF release assets
tags: [release, security, supply-chain, okf]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Releases distribute OKF manifest and SHA256 verification assets alongside CLI/Desktop packages and signed SHA256SUMS. The signed aggregate remains their public integrity anchor; standalone verification files never replace authenticated release checksums or source provenance.

# Contract

## Mechanism
Build jobs stage verification files per platform. Release collects them into `SHA256SUMS`, signs with Cosign keyless OIDC and publishes standalone GitHub assets.

# Boundaries

Verify standalone assets against the signed aggregate.

# Evidence

- `redeven:.github/workflows/release.yml:51` - Source.
