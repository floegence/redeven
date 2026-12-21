---
type: AI Tool Contract
title: AI tool runtime and canonical interaction ownership
tags: [ai, tools, runtime, floret]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redeven supplies typed product tools, policies, effects and presentation; Floret owns invocation, irreversible intent, approvals and admitted history. Lease release follows the canonical terminal view, not the HTTP response or Desktop connection lifetime, so an existing session cannot admit hidden work after the final lifecycle snapshot.

# Contract

## Runtime
Floret orders reference displays and snapshots across follow-ups, execution and compaction.

## Interactions
Bind each interaction to a thread and tool call or input request. Commit resolution before publishing pending interaction and active projection atomically. Waiting clears `run_progress`. Persistence errors stay unresolved. Keep rejection/cancellation row-local.

Record intent before irreversible effects. Return typed terminal state immediately, independently of provider continuation, observation or lease release.

[Docs collaboration](../architecture/documents.md#conversation-tools-and-review) uses the admitted interactive root and the current personal principal. Tool approval can authorize document creation, [private spreadsheet creation](../architecture/sheets.md#redi-creation) or a private suggestion. Only an authenticated Docs action publishes a suggested change to an existing document.

# Boundaries

Use published Floret for canonical identity, atomic settlement, attempts, cancellation and unknown outcomes. Never mirror its stores or infer provenance. Browser presentation cannot authorize, settle or replay effects.

# Evidence

- `redeven:internal/ai/tools/registry.go:98` - Source.

- `redeven:go.mod` - Pins the published Floret dependency.
