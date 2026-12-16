---
type: Release Contract
title: Automated service-template catalog updates
tags: [release, automation, templates, supply-chain]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

A read-only runner qualifies changed Host recommendations against the exact staged spec and pinned compatible Runtime before immutable upstream publication. User-selected previews remain independent. Redeven follows official releases daily or manually through normal integration.

# Contract

## Upstream publication
Use configured official npm `latest` and reviewed canonical OCI tags. Before tagging a new module run isolated generation, Registry preflight, contract verification, SDK acquisition tests and all upstream Go tests including frozen format history.

## Published dependency adoption
Use `https://proxy.golang.org` and `sum.golang.org` only for `github.com/floegence/redeven-service-templates`. Verify module and go.mod against go.sum. Regenerate notices and OKF. Document stable boundaries.

## Main integration and recovery
Refetch main and check recorded base before integration. Gate failures stay local. Inspect remote refs after uncertain push. Remove only this run's worktree and private branch.

# Boundaries

Desktop and Env App separately lock formal schema/acquisition npm SDK tarball and SHA-512. Imports need user [source review](../architecture/service-template-marketplace.md#acquisition-and-deployment). Market discovery, startup and refresh cannot accept sources or alter bindings. [Installed releases](../architecture/managed-service-release-discovery.md#release-discovery) retain user-selected upgrades independently of adoption, without rebuild or restart.

# Evidence

- `redeven:.github/workflows/update-service-template-dependency.yml` - Source.
