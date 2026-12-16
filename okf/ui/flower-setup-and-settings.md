---
type: UI Contract
title: Flower setup and settings
tags: [ai, flower, settings, onboarding]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop and Environment share one canvas-level Flower welcome with mark, setup title, short explanation and available settings destinations. Use published Floe ink and Button interactions without cards, icon tiles, heavy headings or filled primary actions.

# Contract

## First-time setup

Show welcome only without selected thread, configured provider or usable model and with Desktop source absent/`not_configured`/`empty`. Local opens settings in *this* surface; remote Desktop offers distinct Desktop and Environment actions. No sync control/starters before configuration. When a model becomes usable, restore retained draft/composer. Configured-model failures belong in settings/menu recovery.

## Starter tasks
Four editable drafts cover current-folder understanding, connected computer, installed applications and folder organization. Names/dates alone never justify deletion. The [companion](flower-activity-companion.md#companion) omits the grid.

## Settings composition
Flower settings include Models (`ai`), Providers (`flower_providers`) and Permissions (`flower_permissions`). Environment/Desktop add Browser and desktop and Extensions. Route setup, model management, credentials, recovery and valid legacy `ai` provider resources to Providers.

Share snapshot, drafts and pending saves. Separate personal defaults, suggestions and global rules from environment model even with Desktop source. Order Providers by Add, connections, catalog updates and model files. Permissions sets new-chat tools/approvals independently of Environment Permission Policy. Keep disclosure in switch rows, block duplicate changes and revert failed immediate saves.

Admins manage Environment [sandbox network](../ai/terminal-tool-runtime.md) independently in Permissions. The [editor](../../internal/flower_ui/src/settings/FlowerNetworkSettings.tsx) uses `/_redeven_proxy/api/ai/sandbox_network` for GET redacted profile, POST fixed isolated draft test (example.com:443), PUT revision-checked save. Report isolation, virtual addresses, public resolution, CONNECT and HTTPS without conversation grants. Require fresh credentials on endpoint/username change. Route observed terminal denials to workspace access or network settings.

## Provider configuration
[Provider configuration](flower-provider-configuration.md#provider-configuration) owns authentication, layout and connection-before-model sequencing.

Preview affected models/default before removal. Keep per-brand editor drafts, filtered batch scope and keyboard read-only inspection. Retain failed edits for explicit retry/discard. Confirm saved identity in place.

## Retained panels
Use global [Settings host](runtime-settings.md#host-and-destinations) over retained chat, composer, thread and extensions or bounded standalone modal. Suppress covered read receipts through exit. FlowerSettingsPanel/FlowerSettingsSurface alone owns provider/default edits including accounts and secrets.

## Saving and ownership

Personal Markdown rules bind namespace, Environment and user across both hosts. Store one private `AGENTS.md` per owner under `StateDir/flower-rules`, never mirror to profiles/preferences. Max 16 KiB UTF-8. Read without writing; explicitly save (Ctrl/Cmd+S), empty clears. Revision conflict retains local draft for comparison. Apply on next submitted message; see [rule delivery](../ai/flower-prompt-and-rule-sources.md).

Save permissions, model profile and default independently. Coalesce permission changes for 700ms, serialize writes and fence stale responses. Failure restores confirmed value; computer switch also reports error.

# Boundaries

Starter-task selection creates an editable draft, never a turn.

Link external descriptions to single-line permission buttons. Preserve arrow selection and autosave.

# Evidence

- `redeven:internal/flower_ui/src/i18n/flowerSurfaceMessages.ts` - Source.
- `redeven:internal/flower_ui/src/chat/FlowerSetupWelcome.tsx` - Shared setup composition.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.setupGuide.browser.test.tsx` - Settings routing and retained draft transition.
