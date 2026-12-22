---
type: UI Contract
title: Redi decisions, approval presentation and secret drafts
tags: [ui, flower, approval, accessibility]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Floret's current view governs decisions and tool outcomes. Show canonical Activity and actual input/approval requests. Missing results and child attention alone cannot create parent confirmations. Verification activity requires real model-requested observation.

# Contract

## Approval presentation
### Reading and layout
Use one keyed list. Group Stop, permissions and decisions per request. Count queues only. Hover/focus/tap offers command copy or [workspace details](../ai/tool-permission-runtime.md#workspace-access). Expand long commands. Escape closes hints first. After input focus first enabled decision or Stop.

### Canonical decisions and drafts
Keep requests visible through handoff, consumption, generation changes and busy state. Explain disabled decisions for `can_approve=false`, immutable adapters, read-only threads or pending detail. Keep saved requests answerable.

### Safe presentation
One pure presenter uses trusted operation/title/description/command/target/risk with localized fallbacks. Hide internal names and encoding prefixes. Never parse translations.

## Input and context
### Answering questions
Show one Ask User question at a time. The default host uses the composer. [Projects](../architecture/project-interaction.md) mounts the same decision controls and an independent answer field inside the transcript. Keep chat, approval and input submission paths distinct. Multiple questions share the heading with previous, position and next controls. Activating a preset records it and advances one question. Arrow keys browse, Enter or Space confirms. The last choice stays editable. Replace the manual action with its editor in the same row. Keep per-question drafts through navigation and companion collapse. Only the active answer kind counts. A blank manual answer cannot reuse an earlier choice.

Enter in an editor advances after validation, respecting composition and Shift+Enter. At the end, offer a direct return to the first missing answer. Submit the complete set once on explicit confirmation. Keep passwords volatile until canonical resolution or cancellation. Only accepted input yields a receipt.

### Approving actions
[Redi approval surface](#approval-presentation) owns bounds, focus, disclosure and batch identity. Share reconciliation.

### Context and recovery
Recover silently after restart unless data is lost. Localize row Retry. Allow circle focus and Escape dismissal.

# Boundaries

[Input and context](#input-and-context) owns input/approval/chat priority and submission guard. UI owns drafts, disabled reasons, focus and row commands. Never grant rights, infer risk by name, persist secrets, settle locally, add lifecycle rows, block navigation or change typed Respond.

# Evidence

- `redeven:internal/flower_ui/src/FlowerSurface.tsx`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.decisionSurface.browser.test.tsx`
- `redeven:internal/envapp/ui_src/scripts/checkProjectWorkspace.mjs`

- `redeven:internal/envapp/ui_src/src/ui/InterfaceCoordination.browser.test.tsx`
