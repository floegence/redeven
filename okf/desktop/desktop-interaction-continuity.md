---
type: Interaction Contract
title: Desktop interaction continuity
tags: [desktop, interaction, accessibility, testing]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Welcome records attempts, closes menus and opens progress before async dispatch. Launcher and Runtime own operations. Closing a panel never cancels work. Test continuity with production snapshot subscriptions and observers in both state and component suites.

# Contract

## Ownership and observations
Library overlays, guidance, disclosures, Gateway actions and settings own fields. Retained cards display only. Submit current data once. Hide QR for unshareable addresses. Prefer menu selection over deferred focus.

Check affected staged sources at commit and base-to-tip paths at integration. Synthetic composition proves DOM continuity only.

## Native edit context menus
For unhandled Chromium requests use localized native roles and edit flags. Editors offer Undo, Redo, Cut, Copy, Paste and Select all. Reading selections offer Copy. Preserve frame, selection, undo and paste including Redi attachments without renderer clipboard reads. Respect custom conversation/file/terminal menus and browser-native editors. Dismiss on navigation/close.

# Boundaries

Bind settings to Environment ID and Runtime start per opening. Reject stopped/replaced/restarted targets before dispatch. Reads never start Runtime. Browser adapters recapture on reopening only.

## Layers, exit and recovery
Published overlays own input and exit. Preserve exit/recovery through failures, permission loss and missing progress.

# Evidence

- [Retained owners](../../desktop/src/welcome/EnvironmentCards.tsx)
- [Live presence and layers](../../desktop/src/welcome/DesktopActionPopover.tsx)
