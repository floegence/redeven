---
type: Architecture Contract
title: Plugin package and runtime lifecycle
tags: [architecture, plugins, release, runtime]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

ReDevPlugin owns package inspection, installation, source identity, durable receipts, runtime readiness and retained data. The Host validates ordinary package structure, hashes, manifest, capability contracts and source policy. Plugin signatures, publisher trust, signed release references, and official-only admission do not participate.

# Contract

## Inspection and installation

For a first market install, the user reviews the pinned release and selects optional grants before download. Install authorizes only that package and selection. A matching Host inspection proceeds to manual commit without another click, including while the dialog is hidden. A changed package or security digest fails inspection. A change in available grants requires review; new grants are never preselected. A bare URL, repository without market evidence, or upload still needs review after inspection. Multi-plugin repositories use `.redevplugin/index.json` for selection.

Closing the download dialog keeps the same active transfer on its card. During reconnection the UI retains the Host's byte count and shows a percentage only when the total is known. A replacement starts from zero. Explicit cancellation discards the partial transfer; restarting the Host does not recover it.

Review binds exact inspected bytes, intended instance/revision, owner and session. Submission uses one request ID and the released durable `StartInspectedInstall` API. A lost response queries that same request; it never invents a replacement operation. The Shell restores owner-scoped receipts, including first-install failures with no inventory row. Closing Plugin Center does not stop observation; changing the authenticated owner cancels and clears it.

Execution status and mutation outcome are distinct. A committed outcome requires inventory reconciliation even if final execution reports failure. Unknown outcomes stay read-only. A definite failure requires fresh review. The Host commits only the approved subset of the inspection's grantable permissions in the installation transaction. Empty selection installs without adding grants. The request ID binds the reviewed selection.

## Updates

Manual checks preview only metadata from the original source. GitHub supplies version and asset metadata; a direct URL alone establishes neither version nor size. Only an explicit download inspects the exact bytes for review. Remote installs show received bytes and a percentage only when the total is known. Closing the active download dialog keeps the transfer on its card; cancel stops it. GitHub provenance uses immutable repository identity. Source changes require explicit consent. Older versions use the separate downgrade lifecycle; same-version changed bytes are rejected. A market disappearance does not change installed authority.

Automatic updates are opt-in per installation. An active authorized session checks metadata at bounded intervals. Unknown, equal and older versions never trigger a package download. A newer release can enter the original-source download and durable installation path only under that preference. Automatic commit requires the matching release asset and Host eligibility: higher version, same source, unchanged security declarations. New capabilities require manual review. Uploaded packages have no remote update source. No synthetic session or unattended host scheduler is used.

Before automatic submission, owner-scoped durable receipts are reconciled. Pending or unknown operations prevent replay; a previous failed attempt at the same candidate requires review. Surface shutdown and inventory reconciliation use the existing placement coordinator. Updates preserve applicable grants, denials, policy and disabled state. Only manual review may select additional grants; automatic updates cannot add them.

## Retained data and downgrade

The released Host owns target-filtered retained-data discovery, exact inspection, one-shot recovery and read-only reconciliation. Recovery binds owner, publisher/plugin, data shape, generation, management revision and active fingerprint. Atomic generation swaps preserve prior data and do not restore grants, secrets or enabled state. Discovery/inspection/status require Read; commit requires Write; disable requires Admin.

Declared data conversion runs in isolated bounded generations. Failure/cancellation preserves old bytes; committed/unknown outcomes reconcile without replay. Downgrade restores the exact historical package's retained generation. Redeven never copies opaque data, interprets converter code, or implements platform-store migrations.

Review shows concise saved-data impact and expandable verified differences. Permission grants remain independent explicit choices. No duplicate install wizard, dispatcher, package parser, or destructive retry path exists.

# Boundaries

ReDevPlugin owns durable lifecycle and execution; Redeven owns presentation and authenticated product scheduling. Platform publication signatures, product runtime signing, runtime lease signatures, sandboxing, WASM containment, permission checks and revocation remain in force.

# Evidence

- `redeven:internal/redevpluginintegration/integration.go` - Host construction.
- `redeven:internal/envapp/ui_src/src/ui/plugins/pluginApi.ts` - Exact inspection and durable request recovery.
- `redeven:scripts/smoke_desktop_plugin_download_resume.mjs` - Attach to an isolated English dev Desktop with a trusted loopback test certificate and an unsigned Weather fixture larger than 8 MiB. Check that closing the dialog preserves the transfer, the second GET requests only the remainder, and verified package review appears without installing it.
