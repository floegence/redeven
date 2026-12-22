---
type: Desktop Contract
title: Environment library, registrations and card presentation
tags: [desktop, environment, cloud, welcome]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Welcome keeps Environment cards stable. The destination tab controls title, description, search, refresh and creation. Show counts, Runtime/window state and actual snapshot errors. Registration owns edits and removal regardless of where the card appears.

# Contract

## Library

Pair Local/SSH/WSL with Cloud by Runtime ID, Cloud origin/ID and ENV ID. Access points only route. Fresh health supersedes stale reports without granting authority. Preserve selection on search/equal snapshots. Apply defaults once.

While Local lacks a Runtime report, place the Cloud tab matching its saved `current_cloud_binding` on the Local card from first render. This leaves connection status unverified and grants no occupancy or management rights. Observed unlinks, changed bindings and other Runtime owners take precedence.

Show trusted Gateway identity, endpoints, attachment and egress. Omit single-member selectors. Preserve menu order/capabilities. Refresh cannot restore retired choices, switch members or imply confirmation. Group Cloud by account. Offer Refresh for sync failure and Sign in again on expiry. Either pin groups the card in Pinned. Edit active owner's pin and explain the other.

## Adding an environment

Open the requested type with fixed picker/actions and scrolling form. Default names to URL host:port, SSH destination or running container label. Keep drafts per type until close. Clear passwords on switch and container results on SSH host change.

Collapsed Advanced summarizes checks, Runtime and optional Gateway. Use managed save's returned ID for opted-in Gateway setup. Focus invalid fields. Pickers handle Enter/Escape first. Provide keyboard default and four shortcuts.

## Registration ownership

Local permits `current_cloud_binding`. Accept `current_provider_binding` only in complete schema-1 agent-owned `local` Cloud snapshots. Reject conflicts/retired providers. Canonicalize next write without changing credentials, enrollment or access.

EnvironmentRegistrationRef binds mutations to Local, Runtime target, URL or Gateway member. Main serializes writes, publishes commits and blocks late probes/Open after removal. First WSL fills missing default. Selection replaces and deletion clears atomically.

Migrate SSH by destination/port/normalized root. Transfer credentials/settings, preserve names and deduplicate built-in Local without remote edits. Retain decoder/journal until catalog minimum excludes legacy data. Launcher alone sets `active_progress_surface` (open/runtime_lifecycle/reinstall/gateway).

## Card presentation

Open launches. Show focuses without admission. Keep hover/touch actions stable, wrap localized progress, block duplicates and retain log/close. Header awaits all independent probes. Align Runtime, Cloud and Gateway badges with independent readiness. See [Navigation](desktop-welcome-navigation.md).

Order pin sections by primary registration. Reserve access strip and three shared facts. Place Cloud source beside status. Preserve geometry, labels, icons and focus through sync/recovery. Avoid scrolling for offscreen associations. Restore focus within surviving card.

Use Floe Tabs with inert retained panels. Fade values in place. Animate natural rows with aligned footers. Reverse from current geometry. Reset on filter/resize/hide. Settle reduced motion immediately.

Open exact Runtime drawer from one Cloud row. Separate connection, route and approval. Explain routes on focus/hover in overview and picker. Confirm disconnect. Keep verification and receipt on reroute, perspective through close and split menu anchored. Manage approval needs Cloud origin and ENV ID for `/environments/{env_public_id}/access`.

## Platform presentation

Main retains `runtime_platform`/`runtime_linux_distribution` per Environment from trusted startup, attach, health, management or hello. Match marks by exact distro ID only, defaulting to Tux on Linux or device mark elsewhere. Preserve slot and localized accessible name through disconnect/restart. Renderers cannot write facts or infer access/health.

# Boundaries

Registration edits preserve resources and policy. Keep diagnostics transient. See [Readiness](desktop-runtime-process-lifecycle.md#readiness), [continuity](desktop-interaction-continuity.md), [SSH](desktop-ssh-environment-settings.md) and [WSL](desktop-wsl-runtime-operations.md).

# Evidence

- `redeven:desktop/scripts/check-welcome-card-stability.mjs` - Cloud transitions, scroll and motion.
- `redeven:desktop/scripts/check-environment-card-tabs.mjs` - Localized selection and actions.
- `redeven:desktop/scripts/check-welcome-form-alignment.mjs` - Creation, targets and validation.
- `desktop/src/main/environmentAccess.ts` and `runtimeConnectionProjection.test.ts` cover projection.
