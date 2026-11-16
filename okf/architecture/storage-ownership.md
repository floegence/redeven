---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven allocates feature roots; published upstream owners retain opaque formats. Inspection publishes completed location measurements separately from OS disk capacity. Environment, Desktop and external projects have distinct backup ownership. Relocation is explicit and offline with verified recovery; inspection grants neither deletion nor backup-success authority.

# Contract

`StateRoot` resolves from explicit input, `REDEVEN_STATE_ROOT`, then `~/.redeven`; `StateDir` is its `local-environment` child. Electron userData holds Desktop credentials/preferences, StateRoot/catalog holds registrations, and independent Gateway/Center use explicit roots. An Environment backup excludes Desktop profiles and external projects.

ReDevPlugin receives only `apps/plugins/platform`, including control/data/assets, adapters and author workspaces. Migrations, SQL and recovery remain upstream. Retired root-level files block plugin admission unchanged. Product drafts live in apps/plugin-creation; market snapshots and the market-adoptions outbox in apps/plugins, outside the opaque platform root. Flower Agent Plugins remain under ai/agent-plugins.

Managed skills use `apps/skills/{packages,state.json,sources.json}`; explicit `.agents/skills` remains shared user content. Managed ancestors and metadata reject symlinks/non-directory placement. Disabled/source decisions follow managed files; retired metadata blocks Flower admission. No HOME fallback imports another Environment's skills.

Desktop caches use `REDEVEN_DESKTOP_CACHE_ROOT` or StateRoot/cache/desktop. userData is never disposable. Keep old caches; original owners reacquire, verify and evict packages. Config remains one atomic identity/recovery envelope containing settings, binding/outbox and one-shot controls. Credentials remain in secrets.json. Neither file is portable preferences: sanitize settings exports.

Automation's product workflows.sqlite and upstream schedules.sqlite open before admission under apps/automation; [workflows](automation-workflows.md) owns migration. Catalog templates have no instance/data path; service inspection uses actual bindings. New Host allocations retain `instances/<service-id>/{install,data,logs}`; old locations remain owner-managed.

## Storage inspection

The administrator-only, no-store endpoint returns a server-memory snapshot immediately. The first authorized read starts one cancellable scan; concurrent reads and `refresh=1` share it. Completed snapshots remain fresh for five minutes; stale reads retain measurements while updating. Hiding stops UI requests/polling, while the shared server scan finishes for later reads. Shutdown cancels and joins the scan; a replacement listener resets the inspector. Canceled requests publish no inventory. There is no startup traversal, durable cache or upstream database read.

Complete each location without a time/entry cutoff. Read metadata in batches relative to opened directories, avoiding repeated ancestor resolution. Never traverse symlinks: nested links count only their own bytes/files, while linked roots/ancestors remain unavailable. Read errors suppress all measurements for that location. Pending, missing and unavailable are distinct. Completion means finished observation, not a transactional snapshot or physical disk allocation.

The same traversal yields file/directory counts, sample time and the twelve largest immediate children plus exact remainder totals. Opening details never scans. No global Environment total is inferred. OS counters independently report the containing disk's total/free/used capacity, including unrelated content.

Settings shows disk capacity above locations; only completed measurements have numeric sizes and relative usage bars. Progress counts completed locations. Scans and expanded details preserve order/focus. Every row expands counts, breakdown, time and a copyable path, including unavailable/opaque entries; only Open navigates to the declared owner. Collapse missing locations. Failed reads retain snapshot/expansion with Retry. Scope/access loss clears sensitive data; hiding fences replies. Support narrow layouts, both themes and all locales.

Plugin Center remains independent; Flower diagnostics remains a separate diagnostic category. Retired snapshots have no obsolete restore link. Opaque stores never route to a generic editor, and inspection provides no generic recursive deletion API.

# Pre-release relocation

`scripts/relocate_prerelease_storage.py --state-dir <absolute> [--skills-source <absolute>]` previews exact moves. `--apply` requires the stopped Runtime lease. Conflicts, special files, changed fingerprints and unsupported links fail without replacing data. Only relative links inside the renamed author-workspaces tree may survive: validate every target component/chain inside the tree without following links, hash targets as opaque evidence and preserve entries by rename. Absolute, escaping, missing and cyclic links remain rejected; other plugin trees and shared skills reject links.

Move SQLite and sidecars opaquely; orphan sidecars fail before migration. Explicit shared-skills copies retain originals; rewrite only product-owned path metadata. The durable journal binds original metadata bytes to source fingerprints and the selected lexical/canonical prefix rewrite. External shared-scope decisions remain separate, and source arguments must match the journal. Admission stays fenced until verified completion; interrupted moves and metadata publication can resume. Interrupted copy stages remain untouched: inspect the reported stage, move it outside the Environment without deletion, and rerun the same command with fingerprint revalidation. Startup never invokes this tool; retain its guard while relocations remain pending.

`scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>` previews one-time repair after relocation. Export bindings through the released owner-bound author API. Apply holds Runtime/author locks, checks exact host database kinds/versions and atomically updates only matching old-to-new directory settings. Unknown state, unrelated paths and missing bindings fail unchanged; repeated repair is a no-op. Frozen launches, other settings and upstream stores remain untouched. Startup never invokes it.

## Upstream format boundary

Floret v7.108.3 owns the domain-37 logical-version fence and migration from recognized logical-11 state. Consume the published module with `GOWORK=off`; never edit upstream schema or downgrade stores. Compatible builds open retained history before readiness; old readers report too-new rather than corrupt. Build-cache deletion cannot repair a format mismatch.

## Development startup

`dev_desktop.sh` performs read-only placement preflight before stopping Desktop or building. A blocked profile receives the exact `REDEVEN_STATE_ROOT` recovery command. Explicit `--relocate-storage` previews the selected profile, stops its Runtime, applies the offline transaction and verifies placement before launch. It rejects `--no-stop` and `--stop-only`; normal launch never relocates. Preview failure preserves the running profile. Apply revalidates under owner locks; the recovery flag never bypasses link, target or opaque-state checks.

# Boundaries

Flower recovery covers only its declared conversation/read-state/upload/media collection. Plugins, skills, task files, user projects and Desktop state are excluded. Existing owner-specific cleanup and recovery remain authoritative.

# Evidence

Storagecontract/appserver tests cover accounting, links, failures, shared scans, cache, cancellation, authorization and wire breakdown. StorageSettings/EnvSettingsDialog suites cover modal interaction, four locales, 320–1280px layouts, themes and accessibility. Ownership/relocation/thread-repair checks protect offline identity and atomicity.

The 20,000-file dependency-tree benchmark on macOS arm64 (three iterations, 2026-11-16) measured the previous traversal at 1.555s and the new traversal at 64.8ms. This is fixture evidence, not universal latency.
