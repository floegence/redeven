---
type: UI Contract
title: Web Services interface
tags: [architecture, ui, desktop, accessibility]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Activity/Workbench share service list/drawer: identity, state, action, facts. Template previews show source, version, access mode and disk requirements. A closed keyboard disclosure retains technical identity/endpoints/lifecycle/paths; commands and installation steps are never expanded by default.

# Contract

## Collection
Centered header/launcher/toolbar/list. Rows have minimum64px, never fixed height; narrow/localized text wraps. [Layout stability](../ui/page-loading-continuity.md#asynchronous-layout) owns async status.

## Opening restrictions
Unavailable Open retains ordinary icon/native disabled state; focusable wrapper explains why on keyboard/touch/hover. Name actual action/stage. Executable permitted Start becomes primary.

## Review and focus
One drawer presents conclusion, compact resources and actions. Known inventory may replace old inspection; unknown preserves facts. Older/unknown targets retain stop-first and explicit update; originally stopped services remain stopped.

## Templates and versions
Published Floe Tabs own colors, roving focus and labelled panels. Compact source-grouped rows lead to wider deployment/runtime/action details. Dropdown wrappers own the sole focus target/disabled state. Omit redundant available-success copy; retain installed/unavailable reasons. Return from review preserves selection/focus; template changes reset disclosure.

Host/Container/Compose details, install, editing, GitHub import and version review share a fixed desktop action edge: secondary/navigation then right-aligned bounded primary, published large36px buttons. Narrow layouts preserve reading/keyboard order, wrap whole controls, put secondary above full-width primary and use >=44px targets. More matches adjacent outline/radius. Title/categories replace instructions.

Template and installed versions share bounded directory/detail panes: version/state rows, selected trust/source/platform and expandable artifact identity, including current provenance. A selected row uses the theme selection fill and a trailing neutral check, distinct from installed status and keyboard focus. Selecting another version starts its review at the heading without moving directory focus. Narrow panes scroll separately; feedback/submission remain outside the list. Refresh/verification retain selection/focus/scroll/footer. Existing confirmation/stop-first/update authority remains; motion is brief/local or immediate when reduced.

## Installation feedback
Keep one service/environment header through source preparation and review. The complete wrapping workspace path and discoverable version are whole-row actions; a fixed version has no picker. Keep the rows in the same order while loading. Optional facts/access mode use a closed disclosure summarized by selected mode; required acknowledgements and custom-workspace warnings stay outside. Local motion must not delay focus or fade legible copy; reduced motion changes state immediately.

Show the assigned workspace independently of required inputs and consent. Completing them prepares the full plan; editing them invalidates admission without hiding the directory. Renew using the previous review, not the displayed path. A lost assignment requires explicit Retry, preserving form inputs. An unavailable custom directory calls for another accessible directory, not uninstall. Inline checking/errors retain the footer. Dismissal cancels preparation immediately and retains the current view until the drawer exits; only explicit Back navigates to the catalog. Close/reopen/identity/permission changes fence stale replies. Deployment needs a fresh click bound to the exact plan. Keep narrow Deploy after Back on its own row.

Final submission returns immediately to collection with appended accessible status row; admission proceeds independently. Accepted operation supplies validation/environment/deployment progress before inventory. Filters cannot hide it. Status explicitly opens details; completion opens nothing automatically. Rejection offers fresh review; uncertainty looks up the receipt; accepted failures use service recovery. [Progress](managed-service-operation-progress.md#install-admission-and-handoff) owns handoff.

## Execution feedback
One bounded command/output viewport retains earlier reader position. Unknown totals show transferred bytes and indeterminate bar; measured bytes enable speed, fully cached pulls show zero transfer. Layer counts remain separate.

# Boundaries

Map backend facts/capabilities into localized labels/icons. Entrance errors remain readable without blocking another attempt. Initial shell loads collection/loading styles only; management/version styles load with the page.

# Evidence

WebServicesPage.browser.test.tsx covers themes, localized paths, keyboard/accessibility/consent, preparation/retry/handoff and desktop/narrow layouts. managedServiceInstallPreparation.test.ts verifies exact inputs, stable paths, expiry/fencing/effect-free retry. ManagedServiceOperation.browser.test.tsx verifies fixed output using recorded Docker transfers.
