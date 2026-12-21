---
type: Release Contract
title: Automated service-template catalog updates
tags: [release, automation, templates, supply-chain]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Before publication a read-only runner tests changed Host recommendations against the staged spec and pinned Runtime. Redeven integrates official releases daily or manually. Use normal main integration for the Go module and generated artifacts. User previews stay independent.

# Contract

## Upstream publication
Use configured official npm `latest` and reviewed canonical OCI tags. Before tagging a new module run isolated generation, Registry preflight, contract verification, SDK acquisition tests and all upstream Go tests including frozen format history.

## Published dependency adoption
Use `https://proxy.golang.org` and `sum.golang.org` only for `github.com/floegence/redeven-service-templates`. Check module and go.mod against go.sum. For changes, provision pinned Corepack, run frozen pnpm in Env App and `npm ci` in Desktop and Code App. Refresh notices and OKF.

## Main integration and recovery
Refetch main and check recorded base before integration. Gate failures stay local. Inspect remote refs after uncertain push. Remove only this run's worktree and private branch.

# Boundaries

Desktop and Env App separately lock formal schema/acquisition npm SDK tarball and SHA-512. Imports need user [source review](../architecture/service-template-marketplace.md#acquisition-and-deployment). Market discovery, startup and refresh cannot accept sources or alter bindings. [Installed releases](../architecture/managed-service-release-discovery.md#release-discovery) retain user-selected upgrades independently of adoption, without rebuild or restart.

# Evidence

- `redeven:.github/workflows/update-service-template-dependency.yml` - Adoption and gates.
- `redeven:scripts/prepare_service_template_update.sh` - Package installs.
