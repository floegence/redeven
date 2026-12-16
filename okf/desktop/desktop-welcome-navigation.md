---
type: UI Contract
title: Desktop Welcome navigation
tags: [desktop, welcome, flower, navigation]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Welcome selects destinations locally before IPC or Runtime preparation. Floe owns each popup's presence. Closing revokes input and accessibility immediately, freezes placement and retains DOM through exit. Reopen the same panel with drafts and selection intact.

# Contract

Main captures navigation after async reads so health/progress cannot override header, logo, sidebar or contextual selection. Render Environments, Redeven Cloud and Gateways immediately. Cancel hidden/disposed motion without replay. Persist Environments/Flower after first mount. Key filesystem by Environment, Runtime start and session. [Library](desktop-environment-library.md#library) owns cards.

Keep tabs and underlines fixed above title/actions through view changes, Gateway details and startup issues. Wrap filters independently. Retain global navigation context. All Gateways restores search/filter/scroll/focus from in-shell details. [Gateway interactions](../gateway/gateway-desktop-interactions.md) owns enrollment/recovery.

## Popup and dropdown ownership
Measure untransformed layout. Transform only the inner surface from resolved anchor and collision direction. Settle reduced motion immediately. Keep panels mounted for reversal. Observations cannot reopen dismissals or release newer sessions.

DesktopAnchoredOverlaySurface owns split actions and DesktopActionPopover. Shorten tooltip presence. Keep QR in EndpointsPopover. Use DesktopAnchoredListbox for options, published Dropdown for actions/saved pickers and Select for native semantics. Retain Flower/file disclosures, focus and context menus through exit. Keep compaction tooltips selectable and rate input outside drag.

With observeDialogHeight measure below outer height/material, clip inside and fix top trigger gap without scaling text. Freeze painted height on close, natural for reduced motion. Keep split anchors/buttons during recovery. StableText and published colors transition localized labels and inverse ink/fill in place.

Floe PromptCard owns contextual Ask Flower sizing, placement, input, focus and motion. Desktop supplies admission, content, models and attachments. Request-local models preserve defaults. Retain model and staged files on uncertain retry.

# Boundaries

Navigation grants no Runtime authority. [Ask Flower](../ui/flower-activity-companion.md#contextual-window) owns contextual placement.

# Evidence

App.tsx owns navigation. check-welcome-toolbar.mjs and check-gateway-visual-layout.mjs track tab positions. check-welcome-popup-motion.mjs samples direction, bounds, layers, exit/reversal and reduced motion at desktop/narrow light/dark. DesktopOverlayMotion.client.test.tsx verifies revocation/drafts/completion. check-office-preview.mjs verifies Electron file selection, nested dismissal, responsive controls and document continuity.
