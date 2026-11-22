---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Published `agent.conversation` embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK, Source, permissions and resources; Floret owns history and execution. Saved and temporary sessions share authorization but have different retention.

For either lifetime, `client.read` operation `conversation.reply` reads one original send by request ID within the supplied conversation. Only completed results carry ordered final assistant text. Failed replies may carry a scoped `failure_code` from the original execution, never raw provider diagnostics. Pages do not execute the model. Observations may contain previews; they are not evidence of a complete answer.

Floret's canonical send lookup distinguishes a queued input, removal, redirection to another command and admission to its own turn. A removed input settles as cancelled. A redirected input has no independent answer; the reply is interrupted. Later work on the same thread cannot supply either result. The older receipt vocabulary projects interruption as failure.

# Contract

## Public integration

The author guide overview preserves the published SDK examples. Its `next_section` points to the method declarations, permissions and confirmation requirements of Redeven's registered contract, not the latest upstream contract.

Register 1.3 and exact earlier pins. `client.openAgent(id)` reads verified `agents.json` without starting work; optional `object_key` and profile ID may explicitly adopt a binding with preferences/history. Recheck instance under write lock; retired grants never cross versions. Revision-checked `bindAgent` remains dynamic. `conversations.open({ key, lifetime: "temporary" })` scopes multi-turn history to the window; omit lifetime for saved. Both allow custom UI or `agent.mount`.

Temporary conversations bind a live surface, installation and Agent. Ordinary Flower runs on a memory Floret Host and memory product stores with disposable workspace and live authorization. Bounded reads carry updates; platform subscriptions contain no chat. Detach view or stop turn without deleting conversation; explicit close invalidates exact ID. Surface retirement releases it; another window cannot adopt it. External effects survive. For text-only `temporary.reply`, released synchronous `agent.conversation.client.execute` uses optional view-held prior exchanges and request-local `storage.Memory()`, shutting down before return. No product thread/scratch/history/tools/replay/durable fallback. Model/binding prefs are separate. [Host guide](../../internal/redevpluginintegration/author_capabilities.go) specifies limits for preview and installed calls.

Closed `redeven.flower.client/1` covers canonical history, model/reasoning, pins, queue/edit/fork, Goal/compaction, files, input/approval, live and computer. JSON Base64; export empty/binary up to 16 MiB. Workspace read needs `file_read`; create needs `file_write`/`full_access` and Git coordination. Revision-check binding preferences; creation freezes binding defaults only.

Use `binding.describe`/`preferences.patch` for local picker. `agent.reviewConfiguration` returns saved or cancelled; only explicit dismissal before save attempt cancels. Owner loss/save failure remains failure. Confirmation expiry bounds review, ordinary RPC timeout bounds transport; neither proves a submitted write absent. Trusted parent owns grants, provider/connection, mandatory approvals and computer settings; lease after permission checks. Show cancellable load failure; hide credentials/confirmation IDs. Recheck exact conversation/target after confirmation.

## Isolation and lifetime

A custom UI offers one role picker without duplicating it with host model review. The official embedded view selects the current conversation's model in its composer. Its settings menu controls tools and access, not a second model default or provider management. A plugin opening trusted model review for an existing conversation supplies its exact identity. `binding.describe.default_model_id` identifies the model used without a preference override. An explicitly empty model ID in a binding preference patch clears the override; omission leaves it unchanged. Resolve fresh preferences for the next conversation, not retroactively for an existing turn.

`pluginflower` owns immutable membership, drafts/outbox and lifecycle receipts, not messages. Bind before visibility. Ordinary list/search/direct/history/event/file/computer/orphan paths exclude plugin roots and descendants. Guessed IDs confer no access.

Ordinary root listings filter the authenticated endpoint and namespace before pagination and validate the cursor anchor in that scope. The live sidebar applies the same namespace to its initial inventory and subsequent summaries and updates. Installation bindings further narrow this audience.

Each `authoring.Environment` registers the same capability and official view with its own Host, grants, instance and session validation. Adapter routes native methods/approval/MCP to current preview, never installed fallback. In-memory registration retires with Host and rebuilds on reopen. No preview automation authority. Preview receipt binds instance plus local audit ID; installed identities unchanged. Draft deletion requires owner RWX, uses preview-only `DeleteData` then closes/removes workspace. Formal uninstall requires admin. Canonical cleanup follows actual audit, resuming without reinstall or installed effects.

`Integration.Close` owns observation/reconciliation beyond construction deadline. View detach does not cancel. Flush drafts/files before close, preserve conflict across origins. Unknown sends look up exact request, no replay/replacement. Scoped reconnect resets current state, not journal. Retain uninstall seals history/clears grants; purge records before canonical delete. Recovery exchanges both datasets once by verified plan hash. Unknown seals binding IDs; exact-plan commit/status reconciles regardless of event order. Reinstall cannot resolve it. Resume cleanup before Floret activation; stores stay opaque.

## Execution

Freeze/recheck Source, profile and grants before model/effect/delayed disclosure. Expiry/revoke cancels exact turn/run and descendants; grant renewal cannot revive them. Mandatory native approval survives `full_access`; one-use review and unknown lost replies. Profiles declare methods/skills and role-selected user skills. MCP binds exact ID/slot/revision/schema/content scope. Native uses released processes, independent grants, minimal env and host credential resolver, never global registry/default vault. Ordinary credentials and OAuth use trusted [MCP management](mcp-runtime.md). Scheduling is separately authorized with no retained browser session.

# Boundaries

An authored preview and an installed instance do not share authority. A scoped binding, temporary lifetime or trusted review never grants access to ordinary Flower history or other installations.

# Evidence

[Author preview regressions](../../internal/redevpluginintegration/author_flower_test.go) cover isolation, revocation, reopen and deletion. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs `TestAuthorFlowerBrowser` with published Host/SDK, zero initial grants, exact-instance review, model-panel dismissal before/after bridge timeout, verified save, native method/approval, reload and 390 px layout. Uses a deterministic provider and no user state; report via `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.

`plugin_conversation_*` and `pluginflower` cover authority, MCP, legacy contracts and uncertain effects. `TestInstalledPluginFlowerRealDeepSeek` uses a fixture parent and checks source-profile hashes, actual SDK, approval, lost receipt and fresh-origin drafts. `check_plugin_flower_product.mjs` separately verifies actual installed package approval, hidden history and restart. [Long-thread qualification](../operations/flower-long-thread-gate.md) is independent.
