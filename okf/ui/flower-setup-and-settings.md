---
type: UI Contract
title: Flower setup and settings
tags: [ai, flower, settings, onboarding]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Shared setup/settings serve both Flower carriers. The unconfigured surface is one open, canvas-level composition using published Floe ink and Button interaction, with no card, icon tile, heavy heading or filled call-to-action. It contains the Flower mark, setup title, one short explanation and the available settings destinations.

# Contract

## First-time setup

Show welcome only without selected thread, configured provider or usable model and with Desktop source absent/`not_configured`/`empty`. Local opens settings in *this* surface; remote Desktop offers distinct Desktop and Environment actions. No sync control/starters before configuration. When a model becomes usable, restore retained draft/composer. Configured-model failures belong in settings/menu recovery.

## Starter tasks
Four editable drafts cover current-folder understanding, connected computer, installed applications and folder organization. Names/dates alone never justify deletion. The [companion](flower-activity-companion.md#companion) omits the grid.

## Settings composition
Environment and Desktop list Models (`ai`), Providers (`flower_providers`), Permissions (`flower_permissions`), Browser and desktop and Extensions under Flower. Standalone Flower offers the first three. Setup, model management, credential storage and recovery open Providers. Valid legacy provider resources on `ai` open the same editor. Plain `ai` opens Models.

The three pages share one snapshot and preserve drafts and pending saves. Models separates personal defaults, suggestions and global rules from the environment model, even with a Desktop model source. Providers starts with Add and the connection list, followed by catalog updates and model files. Permissions controls default tool access and approvals for new conversations. Environment Permission Policy stays separate. Keep disclosure text inside each switch row. Immediate switches block duplicate edits and roll back on failure.

In Permissions, administrators can test and save the environment's [sandbox network](../ai/terminal-tool-runtime.md) independently. The shared [editor](../../internal/flower_ui/src/settings/FlowerNetworkSettings.tsx) uses GET for the redacted profile, POST for a fixed isolated example.com:443 check of the draft, and PUT for a revision-checked save at `/_redeven_proxy/api/ai/sandbox_network`. Test results show isolation, detected virtual addresses, public resolution, CONNECT and HTTPS. Testing creates no conversation grant. Endpoint or username changes require new credentials. A terminal denial links to workspace access or network settings according to the observed error.

## Provider configuration
[Provider configuration](flower-provider-configuration.md#provider-configuration) owns authentication, layout and connection-before-model sequencing.

Show the affected models and default before removing a provider. Preserve per-brand drafts for the lifetime of the editor and scope batch actions to the filtered models. Read-only users can inspect model details with the keyboard. Keep failed profile edits until retry or discard, and stop automatic resubmission. Confirm the saved provider identity in the retained view.

## Retained panels
Product settings commands enter the global [Settings host](runtime-settings.md#host-and-destinations), preserving Flower chat, composer, thread and extension owners. Standalone Flower retains its bounded fallback modal. Covered transcripts never acknowledge reads through modal exit. One canonical FlowerSettingsPanel/FlowerSettingsSurface owns provider/default edits; host adapters cannot duplicate its account or secret controller.

## Saving and ownership

Personal Markdown rules bind namespace, Environment and user across both hosts. Store one private `AGENTS.md` per owner under `StateDir/flower-rules`, never mirror to profiles/preferences. Max 16 KiB UTF-8. Read without writing; explicitly save (Ctrl/Cmd+S), empty clears. Revision conflict retains local draft for comparison. Apply on next submitted message; see [rule delivery](../ai/flower-prompt-and-rule-sources.md).

Save permissions, model profile and default independently. Coalesce permission changes for 700ms, serialize writes and fence stale responses. Failure restores confirmed value; computer switch also reports error.

# Boundaries

Starter-task selection creates an editable draft, never a turn.

Permission descriptions sit outside the single-line selection buttons and are linked through accessible descriptions; arrow-key selection and autosave retain their existing owner.

# Evidence

- `redeven:internal/flower_ui/src/i18n/flowerSurfaceMessages.ts` - Source.
- `redeven:internal/flower_ui/src/chat/FlowerSetupWelcome.tsx` - Shared setup composition.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.setupGuide.browser.test.tsx` - Settings routing and retained draft transition.
