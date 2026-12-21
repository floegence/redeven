---
type: UI Contract
title: Redi setup and settings
tags: [ai, flower, settings, onboarding]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop and Environment share one canvas-level Redi welcome with mark, setup title, short explanation and available settings destinations. Use published Floe ink and Button interactions without cards, icon tiles, heavy headings or filled primary actions.

# Contract

## First-time setup

Welcome requires no selected thread, configured provider or usable model and Desktop source absent/`not_configured`/`empty`. Open local settings in place. Remote Desktop separates Desktop/Environment actions. Hide sync/starters until configured. Restore draft/composer on readiness. Recover configured models via settings/menu.

## Starter tasks
Offer editable drafts for current folder, connected computer, installed apps and folder organization. Names/dates alone never justify deletion. Omit grid in [companion](flower-activity-companion.md#companion).

## Settings composition
Redi includes Models (`ai`), Providers (`flower_providers`) and Permissions (`flower_permissions`). Environment/Desktop add Browser and desktop and Extensions. Route setup, models, credentials, recovery and valid legacy `ai` provider resources to Providers.

Share snapshot, drafts and pending saves. Separate personal defaults, suggestions and global rules from environment model even with Desktop source. Order Providers by Add, connections, catalog updates and model files. Permissions sets new-chat tools/approvals independently of Environment Permission Policy. Disclose inline, block duplicates and revert failed saves.

Admins manage [sandbox network](../ai/terminal-tool-runtime.md) separately in Environment Permissions. [Editor](../../internal/flower_ui/src/settings/FlowerNetworkSettings.tsx) uses `/_redeven_proxy/api/ai/sandbox_network` to GET redacted profile, POST isolated draft test (example.com:443) and PUT revision-checked save. Report isolation, virtual addresses, public resolution, CONNECT and HTTPS without chat grants. Endpoint/username changes require fresh credentials. Route terminal denials to workspace access/network settings.

## Provider configuration
[Providers](flower-provider-configuration.md#provider-configuration) owns authentication, layout and connection before model.

Preview affected models/default before removal. Preserve brand drafts, filtered batch scope and keyboard read-only inspection. Retry/discard failed edits explicitly. Confirm identity in place.

## Retained panels
Overlay global [Settings](runtime-settings.md#host-and-destinations) on retained chat, composer, thread and extensions or use bounded standalone modal. Suppress covered receipts through exit. Only FlowerSettingsPanel/FlowerSettingsSurface edits providers/defaults, accounts and secrets.

## Saving and ownership

Bind personal rules to namespace, Environment and user across hosts. Keep one private `AGENTS.md` per owner under `StateDir/flower-rules` (≤16 KiB UTF-8), outside profiles/preferences. Reads never write. Save explicitly (Ctrl/Cmd+S), empty clears. Retain conflicting draft for comparison. [Apply next submission](../ai/flower-prompt-and-rule-sources.md).

Save permissions, model profile and default separately. Coalesce permissions 700ms. Serialize writes, fence stale replies and restore confirmed value on failure. Computer switch reports error.

# Boundaries

Starters never submit.

Link external descriptions to one-line permission buttons. Preserve arrow selection and autosave.

# Evidence

- `redeven:internal/flower_ui/src/i18n/flowerSurfaceMessages.ts`
- `redeven:internal/flower_ui/src/chat/FlowerSetupWelcome.tsx` - Shared setup.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.setupGuide.browser.test.tsx` - Routing and draft retention.
