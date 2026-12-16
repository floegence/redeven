---
type: UI Contract
title: Flower decisions, approval presentation and secret drafts
tags: [ui, flower, approval, accessibility]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Floret's current view governs decisions and tool outcomes. Show canonical Activity and actual input/approval requests. Missing results and child attention alone cannot create parent confirmations. Verification activity requires real model-requested observation.

# Contract

## Approval presentation
### Reading and layout
Use one keyed list. Group single-request Stop, permissions and decisions in one toolbar. Count queues only. On hover, focus or tap expose exact command copy or [workspace details](../ai/tool-permission-runtime.md#workspace-access). Expand long commands. Escape dismisses hints first. On input-to-approval transition focus the first enabled decision or Stop.

### Canonical decisions and drafts
Keep primary requests visible through `can_approve=false`, immutable adapters, read-only threads and pending detail. Disable all decisions with canonical/read-only reason. Local handoff, consumption, generations and busy state cannot hide them. Keep saved requests answerable.

### Safe presentation
One pure presenter uses trusted operation/title/description/command/target/risk fields and independent localized fallbacks. Hide internal names and encoding prefixes. Never parse translations.

## Input and context
### Answering questions
Ask User tracks choice/custom identity per question. Keep password-field answers only in volatile drafts until canonical resolution or cancellation. Only accepted input creates a user receipt.

### Approving actions
The [Flower approval surface](#approval-presentation) owns bounded list layout, disclosure, focus and exact batch membership. Share submission guard and canonical reconciliation.

### Context and recovery
Recover restart silently unless content is lost. Offer nonblocking row retry across locales. Allow keyboard focus on the circle and Escape to dismiss details.

# Boundaries

[Input and context](#input-and-context) owns input/approval/chat priority and submission guard. The UI owns drafts, disabled reasons, focus and row commands only. Never grant permission, infer risk from names, persist secrets, settle locally, create lifecycle rows, block navigation or change typed Respond.

# Evidence

- `redeven:internal/flower_ui/src/FlowerSurface.tsx` - Source.

- `redeven:internal/envapp/ui_src/src/ui/InterfaceCoordination.browser.test.tsx` - Tests.
