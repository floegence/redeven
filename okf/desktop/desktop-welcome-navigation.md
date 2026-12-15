---
type: UI Contract
title: Desktop Welcome navigation
tags: [desktop, welcome, flower, navigation]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Welcome navigation is local and immediate, independent of IPC/Runtime preparation. Each popup has one published Floe presence owner. Closing immediately revokes input/accessibility, freezes placement and retains DOM through exit. Async health updates cannot replace the user-selected destination. Reopening restores the same panel and its retained drafts and selection.

# Contract

Header/logo/sidebar/context actions select locally. Health/progress cannot override selection; Main captures navigation after async reads to fence stale destinations. Environments/Redeven Cloud/Gateways render immediately. Hiding/disposal cancels motion without replay; [library](desktop-environment-library.md#library) owns cards. Environments/Flower mount on first use and persist; filesystem identity uses environment ID, Runtime start identity and session key, never probe times.

Destination tabs precede the page title and actions. Filters wrap independently. Switching views, opening Gateway management and showing startup issues keep each tab and its underline at the same height.

Gateway management is an in-shell detail page; All Gateways restores search/filter/scroll/focus. Global navigation retains its context; [Gateway interactions](../gateway/gateway-desktop-interactions.md) owns enrollment/recovery.

## Popup and dropdown ownership
Measure untransformed layout; transform only the inner surface from its resolved anchor and collision direction. Reduced motion settles immediately. Do not use open-only Show blocks: reversal needs the existing panel, selection and draft. An observation cannot reopen a dismissed panel or release a newer session.

DesktopAnchoredOverlaySurface owns split actions and their DesktopActionPopover; tooltips use shorter shared presence. EndpointsPopover keeps QR inside the panel. Use DesktopAnchoredListbox for options, published Dropdown for actions and saved pickers, and Select for native form/listbox semantics. Flower and file adapters retain disclosure and focus through exit. Context menus stay present, compaction tooltips selectable, and rate input outside the drag target.

With observeDialogHeight, measure content below the outer height/material owner. Clip inside, keep the trigger gap fixed for top placement and never scale text. Freeze painted height on close; use natural size for reduced motion. Split actions retain button/anchor through recovery; StableText and published colors transition localized labels and inverse ink/fill without remounting controls.

Contextual Ask Flower uses Floe's content-sized PromptCard for placement, input, focus and motion. Desktop supplies admission, content, model directory and attachment transport. A request-local model cannot change defaults; an uncertain retry keeps its captured model and staged files.

# Boundaries

Navigation grants no Runtime authority. [Ask Flower](../ui/flower-activity-companion.md#contextual-window) owns contextual placement.

# Evidence

App.tsx owns navigation. check-welcome-toolbar.mjs and check-gateway-visual-layout.mjs compare tab positions across destinations and Gateway detail transitions. check-welcome-popup-motion.mjs samples directions, bounds, stable layers, entrance/exit/reversal and reduced motion at desktop/narrow light/dark. DesktopOverlayMotion.client.test.tsx covers input revocation/draft retention/completion. check-office-preview.mjs covers real Electron file-protocol selection, nested dismissal, responsive controls and retained document identity.
