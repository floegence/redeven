---
type: Architecture Contract
title: Plugin package and runtime lifecycle
tags: [architecture, plugins, release, runtime]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

ReDevPlugin owns package inspection, installation, source identity, durable receipts, runtime readiness and retained data. The Host validates ordinary package structure, hashes, manifest, capability contracts and source policy. Plugin signatures, publisher trust, signed release references, and official-only admission do not participate.

# Contract

## Inspection and installation

First market install reviews the pinned release and optional grants *before* download. Matching Host inspection can commit that manual selection even while hidden, without another click. Changed package/security digest fails; changed grant choices need review, new grants unchecked. Bare URL, upload or repository without market evidence instead reviews after inspection. Multi-plugin repos use `.redevplugin/index.json`.

Hide preserves same active transfer and Host byte count; show percent only with known total. Replacement starts at zero, cancel discards partial, Host restart cannot recover it. Bind inspected bytes, intended instance/revision, session, owner and selected subset to one `StartInspectedInstall` request. Commit grants in installation transaction; empty selection adds none. Shell restores durable receipts even before inventory exists and queries exact request after lost reply. Owner change clears observation; closing Center does not.

Execution status is separate from mutation outcome: committed needs inventory reconciliation despite later failure; unknown remains read-only; definite failure needs fresh review.

## Updates

Only Host `action_state.can_check_for_update` authorizes an original-source check. It requires a reusable HTTPS source or a verified GitHub repository identity. Upload provenance is not a download address. A newer catalog version does not enable the installation or change launch authority.

Manual check reads original-source metadata only. GitHub identifies immutable repository/version/asset; direct URL alone proves neither size nor version. Download explicitly for exact inspection. New source needs consent; changed bytes at same version rejected, older versions use downgrade. Disappearance from market never revokes installed authority.

Per-installation opt-in enables bounded checks only in an active authorized session. Only a newer version may download. Auto-commit needs matching original-source asset, higher version and unchanged security declarations. Reconcile owner-scoped receipts first: pending/unknown blocks replay; same-candidate failure or new capability requires manual review. No remote update for uploads, synthetic session or unattended scheduler. Preserve applicable grants, denials, policy, disablement and layout via the placement coordinator. Automatic updates never add grants.

## Retained data and downgrade

The released Host owns target-filtered retained-data discovery, exact inspection, one-shot recovery and read-only reconciliation. Recovery binds owner, publisher/plugin, data shape, generation, management revision and active fingerprint. Atomic generation swaps preserve prior data and do not restore grants, secrets or enabled state. Discovery/inspection/status require Read; commit requires Write; disable requires Admin.

Declared data conversion runs in isolated bounded generations. Failure/cancellation preserves old bytes; committed/unknown outcomes reconcile without replay. Downgrade restores the exact historical package's retained generation. Redeven never copies opaque data, interprets converter code, or implements platform-store migrations.

Review shows concise saved-data impact and expandable verified differences. Permission grants remain independent explicit choices. No duplicate install wizard, dispatcher, package parser, or destructive retry path exists.

# Boundaries

ReDevPlugin owns durable lifecycle and execution; Redeven owns presentation and authenticated product scheduling. Platform publication signatures, product runtime signing, runtime lease signatures, sandboxing, WASM containment, permission checks and revocation remain in force.

# Evidence

- `redeven:internal/redevpluginintegration/integration.go` - Host construction.
- `redeven:internal/envapp/ui_src/src/ui/apps/appApi.ts` - Exact inspection and durable request recovery.
- `redeven:scripts/smoke_desktop_plugin_download_resume.mjs` - Attach to an isolated English dev Desktop with a trusted loopback test certificate and an unsigned Weather fixture larger than 8 MiB. Check that closing the dialog preserves the transfer, the second GET requests only the remainder, and verified package review appears without installing it.
