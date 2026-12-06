---
type: Desktop Contract
title: Environment library, registrations and card presentation
tags: [desktop, environment, cloud, welcome]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Welcome projects registration owners into stable Environment cards. Title/description/search/refresh/create lead; categories carry counts, cards Runtime/window state. Snapshot errors appear only when present, without empty reserved rows. Current runtime health takes precedence over stale window reports. Registration identity owns edits and removal independently of current visual placement.

# Contract

## Library
Pair Local/SSH/WSL with Cloud only when Runtime ID, Cloud origin/ID and ENV ID agree; access-point origin is routing. Current health outranks old window reports; display grants no control. Search/equal snapshots preserve selection; source defaults apply once. Gateway summaries retain trusted identity/endpoints/attachment/egress. One member needs no selector; refresh cannot restore retired choices or substitute missing members/confirmation. Keep menu order/capabilities.

Cloud groups by signed-in account in a shared grid. Refresh serves normal/sync-failure states; expiry offers Sign in again. Either owner's pin makes the group Pinned; controls affect active owner only and explain another pin.

## Registration ownership
Runtime and Desktop write the local catalog's optional Cloud display snapshot as `current_cloud_binding`. Both readers recognize the previous Go writer's `current_provider_binding` only on its schema-1, agent-owned `local` record with the complete Cloud snapshot. Reads keep the file intact and the next normal catalog write uses the canonical spelling. Conflicting keys and retired provider records remain unsupported. This correction preserves account credentials and confers no enrollment or access authority.

Actions identify Local/Runtime target/URL/Gateway-member storage. Main serializes writes, immediately publishes committed snapshots and fences late probes/Open after removal. Explicit EnvironmentRegistrationRef, never renderer/placement inference, owns create/edit/rename/pin/remove. First WSL fills empty default; selection replaces, deletion clears atomically.

Retired SSH-catalog migration matches destination/port/normalized root, transfers credentials/settings, retains target names and removes duplicate built-in Local projections without remote mutation. Remove decoder/journal only when catalog minimum excludes it. Launcher declares active_progress_surface(open/runtime_lifecycle/reinstall/gateway); Main/renderer consume it without another timeline.

## Card presentation

Open launches a window; Show focuses an existing one. Neither changes admission. Use one stable plane, reversible hover, localized wrapping progress and touch/reduced-motion states. Busy blocks duplicates without shifting primary action; keep log/close reachable in long locales.

Header batch refresh ends when all probes settle; each card owns its own probe. Observation never implies a pending action, and neither completion clears the other. Runtime/Cloud/paired Gateway status share badge placement but independent readiness. [Navigation](desktop-welcome-navigation.md) owns retained layout.

A reported Runtime Cloud association occupies one actionable fact row. The row opens a right-side drawer for the exact Runtime, with connection, selected route and approval shown separately. In the overview and route picker, the info button beside the route label explains on hover or focus that the Environment connects to Redeven Cloud directly or through a Gateway. Disconnect requires confirmation. Route changes retain their verification and operation receipt. The top Local/Cloud tabs own the active perspective, and the split-button arrow opens its anchored action menu. Closing the drawer preserves the selected tab.

Manage approval opens the bound Environment’s Access tab at `/environments/{env_public_id}/access` on its Cloud origin. The action requires both the Cloud origin and the Cloud Environment ID.

## Platform presentation

Use only trusted startup/attach/health/management/hello `runtime_platform` and `runtime_linux_distribution`. Match bundled mark by exact distribution ID, never ID_LIKE, name, WSL or image. Unknown Linux uses Tux, other unknowns device mark. Main persists last facts by stable Environment identity; renderer cannot write them or infer health/access. Keep the same icon slot/accessible localized name across disconnect and restart.

# Boundaries

Registration edits never remove Runtime/Gateway/WSL/remote resources or change policy. Diagnostics are transient; platform display grants no capabilities. [Readiness](desktop-runtime-process-lifecycle.md#readiness) owns admission, [continuity](desktop-interaction-continuity.md) drafts/authority/fencing, [SSH settings](desktop-ssh-environment-settings.md)/[WSL operations](desktop-wsl-runtime-operations.md) their fields/lifecycle.

# Evidence

 desktop/src/main/environmentAccess.ts and runtimeConnectionProjection.test.ts own projection/regressions.
