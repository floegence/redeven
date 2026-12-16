---
type: Interaction Contract
title: Desktop interaction continuity
tags: [desktop, interaction, accessibility, testing]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Welcome owns interactions, Launcher and Runtime own operations. Before async submission, record the attempt, close the menu and open progress synchronously. Run interaction-continuity state and component suites with production snapshot subscription and observer.

# Contract

## Ownership and observations
Library overlays, guidance, lifecycle disclosures, Gateway actions and settings own their respective fields. Retained cards only display. Submit once against current data. Withdraw QR for unshareable addresses and respect menu selection over deferred focus.

Cached commit checks cover affected staged sources, bounded integration covers affected base-to-tip paths. Synthetic composition verifies DOM continuity only.

## Native edit context menus
For unhandled Chromium requests in Desktop BrowserWindows use localized native roles and edit flags. Offer Undo, Redo, Cut, Copy, Paste and Select all in editors, Copy for reading selections. Preserve frame, selection, undo and paste events including Flower attachments without renderer clipboard reads. Respect custom conversation/file/terminal menus and browser-native editors. Dismiss on navigation or close.

# Boundaries

Settings bind Environment ID and Runtime start time per opening. Reject stopped, replaced or restarted targets before dispatch. Reads never start Runtime. Browser adapters recapture only on reopening.

## Layers, exit and recovery
Published presence/overlay owns input and exit. Retain exit or recovery through failures, permission loss and missing progress. Closing implies no cancellation.

# Evidence

- [Retained owners](../../desktop/src/welcome/EnvironmentCards.tsx)

- [Live presence and layers](../../desktop/src/welcome/DesktopActionPopover.tsx)
