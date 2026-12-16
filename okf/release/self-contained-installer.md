---
type: Release Contract
title: Self-contained installer distribution
tags: [release, installer, security, runtime]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Ship CGO-free self-contained macOS/Linux amd64/arm64 installers. Bootstrap pins exact binaries under signed SHA256SUMS. Receivers need only shell, HTTPS downloader and SHA256. Any verification failure blocks Runtime execution even with cached artifacts.

# Contract

## Trust and acquisition
Reviewed HTTPS bootstrap pins installer digest. Upstream Cosign Blob API verifies repository/workflow/OIDC/tag via authenticated TUF roots, certificate transparency and Rekor. Require detached.sig and PEM/base64PEM. Forbid guessing, trust overrides and bypass markers.

Bound cancellable TUF requests without user trust cache. Bound log replies and allow only detached X.509 hashedrekord/0.0.1 before SDK parsing. Preserve original crypto bytes.

Default GitHub latest. Honor exact overrides and existing self-upgrade environment. Explicit managed channel uses public manifest and GitHub first. Downgrade known versions only on explicit rollback.

## Activation transaction
No-follow nonblocking root lock and closed bounded archive reject links/duplicates/traversal/missing-extra members/trailers/changed bytes. Published artifact-cache owns verified acquisition.

Stage `.redeven-runtime-suites/<archive-sha256>`, sync and read back inventory, digests and version. Before atomic symlink switch verify pinned `InstallDir/tools/rg/<version>/<platform>` via execution and exact output. Activate `InstallDir/rg` respecting custom roots without extra `~/.redeven` writes. Linux uses musl ripgrep 15.2.0 on both architectures. Loader, timeout, output or version failures on new/reused binaries retain old activation. Detect races and restore/verify prior entry on post-switch failure. Distinguish unchanged from committed-unconfirmed.

Keep suites and legacy resources for live processes. Disclose growth and check use/rollback before deletion. Install without sudo in writable user directory. Add idempotent bash/zsh/fish PATH blocks for future shells and print current/direct guidance. Upgrade leaves profiles and service startup alone. Runtime owns maintenance/re-exec.

## Publication and promotion
Since 0.13.13 signed `redeven-installer-contract.json` binds minimum installer, closed targets and archive. Reject incompatibility before acquisition. One GitHub/Portal template uses four verified pins and signed checksums. Portal supports official mirror fallback.

Publish `--latest=false`. Before promotion `check-distribution` authenticates inventory, contract, bootstrap digest/tag/channel and four pins independently of default. Afterward `--check-active-entry` requires GitHub byte equality. Portal checks active bootstrap's signed release/candidate minimum, permitting older recommendations. Read default back separately.

README uses generated GitHub entry. Portal UI/endpoint redirect to generated channel without signing authority. Reject missing/placeholder assets. Deploy explicitly. Roll back only to compatible immutable signed releases without external-tool installers or duplicate shell logic. Qualify history, native and pages outside push.

## Dependency security
Verify published Cosign/Rekor, go-jose>=4.1.6 and gRPC1.83.1 fixes. Preserve identity, signing time, roots and transparency. Test official releases, tampering and cross-tag denial. Exclude legacy `golang.org/x/crypto/openpgp`. Report SDK OpenPGP GO-2026-5932 and reject its formats before parsing. Nonzero symbol scans preclude clean audits. Forbid blanket suppression. Retire the boundary only after upstream replacement review and fixtures.

# Boundaries

Online trust/transparency outage fails closed. Bootstrap cannot protect against original HTTPS script compromise. Cross-compilation proves no native execution. Preserve reviewed scanner limitation and exact accepted input format.

# Evidence

internal/installer/signature.go and install_test.go cover authentication/transaction boundaries; Git retains audit and release provenance.
