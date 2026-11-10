---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Redeven allocates feature roots; published upstream owners retain opaque formats. Storage inspection completes each named location before publishing its measured bytes, never granting deletion authority or claiming backup success. Environment data, Desktop profiles and external projects have separate ownership; relocation requires an explicit offline operation with verified recovery state.

# Contract

`StateRoot` resolves from explicit input, `REDEVEN_STATE_ROOT`, then `~/.redeven`; `StateDir` is its `local-environment` child. Desktop credentials/preferences remain in Electron userData, environment registrations in StateRoot/catalog, independent Gateway and Center in their explicitly selected roots. An Environment backup is not a Desktop profile or external-project backup.

ReDevPlugin receives only `StateDir/apps/plugins/platform`, including its control/data/assets, host adapters and author workspaces. Host migrations, SQL and recovery remain upstream. Retired root-level plugin files block plugin admission unchanged. Product draft records remain in apps/plugin-creation; market snapshots and the product-owned `market-adoptions/` outbox in apps/plugins, outside the opaque platform root. Flower Agent Plugins remain separately owned under ai/agent-plugins.

Managed skills use `apps/skills/{packages,state.json,sources.json}` in the selected Environment. Explicit `.agents/skills` remains shared user content. Managed ancestors and metadata reject symlinks/non-directory placement. Disabled/source decisions follow managed files; retired metadata blocks Flower admission. No silent HOME-based fallback imports another Environment's managed skills.

Desktop business caches all use `REDEVEN_DESKTOP_CACHE_ROOT`, or `StateRoot/cache/desktop`. userData is never a disposable cache. Existing cache acquisition, verification and eviction belong to their original owners. Old userData caches are retained; new roots reacquire verified packages without treating userData as disposable.

Config remains one atomic identity/recovery envelope: settings, binding/outbox and one-shot control artifacts cannot be split across independent writes. Provider credentials remain in secrets.json. Neither filename implies export safety. Sanitize settings exports; never export this envelope as portable preferences.

Automation allocates apps/automation. Redeven owns workflows.sqlite definitions, grants, context and artifacts; the published ReDevPlugin scheduler owns opaque schedules.sqlite. Both open before workflow admission. [Workflow ownership](automation-workflows.md) defines recovery and migrations.

Template catalog entries have no instance ID and publish no invented data path. Existing service inspection exposes actual binding-derived resource identity. New Host allocations retain instances/<service-id>/{install,data,logs}; old resource locations remain their owner's concern.

The administrator-only no-store storage endpoint completes named Environment locations without arbitrary entry/time cutoffs. One cancellable scan per server bounds concurrent filesystem pressure; directory entries are read in batches. It never opens databases or traverses symlinks; nested links count only their own bytes, while symlinked owner roots/ancestors remain unavailable. Real read errors suppress that location’s partial bytes; canceled requests publish no inventory. Complete means a finished traversal, not a transactional snapshot of live files or physical disk allocation. Missing and unavailable locations remain distinct; no global total is inferred. Settings loads the overview on authorized presentation, sorts measured locations by bytes, and shows relative usage bars, not disk-capacity percentages. One rounded group aligns owner icons, labels, observed sizes and fixed navigation actions; missing locations and path details are collapsed. Only completed measurements have numeric sizes and usage bars; unavailable locations have an inline status, with no partial-statistics paragraph that shifts the overview. It preserves last successful rows on refresh failure and aborts/fences replies when hidden or on scope/access loss. Owner links open the corresponding feature; opaque caches and coordination stores without a management surface have no invented cleanup action. Plugin Center stays independent. Flower diagnostics is a separate diagnostic category. Retired snapshot locations do not link to an obsolete restore surface. No generic recursive deletion API exists.

# Pre-release relocation

`scripts/relocate_prerelease_storage.py --state-dir <absolute> [--skills-source <absolute>]` previews exact moves. `--apply` requires the stopped Runtime lease; conflicts, unsupported links, special files or changed fingerprints stop without replacing data. Only relative links inside the renamed author-workspaces tree may be retained: validate every target component and link chain inside that tree without reading through links, hash each link target as opaque evidence, and preserve the original entries by renaming the tree. Absolute, escaping, missing and cyclic targets remain rejected. Other plugin trees and shared skills still reject links. SQLite and sidecars move as opaque bytes; orphan sidecars fail before migration. Shared skills copy only from the explicit source and retain originals; only Redeven-owned path metadata is rewritten. A durable journal binds original product metadata bytes to source fingerprints and permits only the selected lexical/canonical prefix rewrite; external shared-scope decisions remain separate. Explicit source arguments must match the journal. It fences feature admission until verified completion and supports interrupted moves and metadata publication. Interrupted copy stages remain untouched: inspect the reported stage, move it outside the Environment without deletion, and rerun the same command; source fingerprints are checked again. This offline tool is never called by startup and is not a permanent compatibility reader. Do not remove its guard while pending local relocations exist.

`scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>`
previews the one-time host thread-directory repair after a completed relocation.
Export each workspace/source binding through the released owner-bound author API.
`--apply` holds Runtime and author locks, verifies exact host database kinds and
versions, and atomically updates only matching old-to-new directory settings.
Unknown state, unrelated paths and missing bindings are rejected unchanged.
Repeated repair is a no-op; frozen launch requests, other settings and opaque
upstream stores remain untouched. Normal startup does not invoke this tool.

## Upstream format boundary
Floret v7.108.3 owns the logical-version fence for its domain-37 store and migration from recognized logical-11 state. Redeven consumes the published module with `GOWORK=off`; it does not edit upstream schema or downgrade stores. A compatible build opens retained history before readiness; an old reader must report too-new rather than label valid newer state corrupt. Build-cache deletion cannot repair this mismatch.

## Development startup

`dev_desktop.sh` performs read-only plugin placement preflight before stopping an existing Desktop or building. A blocked profile receives the exact `REDEVEN_STATE_ROOT` recovery command. `--relocate-storage` explicitly previews the selected profile, stops its Runtime, invokes the existing offline transaction and verifies placement before launch. It rejects `--no-stop` and `--stop-only`; normal launch never applies relocation. Unsupported links, conflicting targets and opaque-state validation failures remain fail closed; confined relative author-workspace dependency links follow the explicit offline rule above. A recovery flag does not authorize bypassing those checks. Preview failure leaves the running profile untouched; apply revalidates under the owner locks.

# Boundaries

Flower recovery covers only its declared conversation/read-state/upload/media collection. Managed plugins, skills, task working files, user projects and Desktop state are not implicitly included. Existing owner-specific cleanup and recovery remain authoritative.

# Evidence

- internal/storagecontract: placement, rooted inventory and regression tests.
- scripts/check_storage_ownership.mjs: bounded source gate in quick CI.
- scripts/tests/test_plugin_thread_repair.py: exact bindings, atomic rollback, idempotence and schema/owner fences.
- scripts/tests/test_storage_relocation.py: offline lease, conflicts, interruption, opaque bytes and skill metadata.
- StorageSettings.browser.test.tsx: narrow layout, stale-response fencing and retained refresh failures.
