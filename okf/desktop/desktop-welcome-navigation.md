---
type: UI Contract
title: Desktop Welcome navigation
tags: [desktop, welcome, flower, navigation]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Welcome selects locally before IPC or Runtime preparation. Floe popups revoke input and accessibility on close, freeze placement through exit and retain drafts and selection on reopen. Main reads selection after async work so health/progress cannot override navigation.

# Contract

Render Environments, Redeven Cloud and Gateways immediately. Cancel hidden motion without replay. Retain mounted Environments/Redi and key filesystem by Environment, Runtime start and session. See [Library](desktop-environment-library.md#library).

Fix tabs/underlines above title/actions through view changes and startup issues. Wrap filters separately. All Gateways restores search, filters, scroll and focus from details. See [Gateways](../gateway/gateway-desktop-interactions.md).

## Popup and dropdown ownership
Measure untransformed layout. Transform inner surface from anchor/collision direction. Keep DOM for reversal. Settle reduced motion immediately. Observations cannot reopen dismissals or release newer sessions.

Use DesktopAnchoredOverlaySurface for split actions and DesktopActionPopover, DesktopAnchoredListbox for options, Dropdown for actions/pickers and Select for native semantics. Keep QR in EndpointsPopover, tooltips brief, compaction text selectable and rate input outside drag. Preserve disclosures, focus and menus through exit.

Measure inside the material with observeDialogHeight. Clip inside, fix trigger gap and avoid text scaling. Freeze closing height except under reduced motion. Preserve split controls through recovery. Transition labels and inverse colors in place.

# Boundaries

Navigation grants no Runtime authority. Floe PromptCard owns [Ask Redi](../ui/flower-activity-companion.md#contextual-window) presentation and input. Desktop owns admission, content, models and attachments. Preserve defaults and retain model/files on uncertain retry.

# Evidence

App.tsx, check-welcome-toolbar.mjs and check-gateway-visual-layout.mjs cover navigation. check-welcome-popup-motion.mjs and DesktopOverlayMotion.client.test.tsx cover motion, revocation and drafts. check-office-preview.mjs tests Electron selection and dismissal.
