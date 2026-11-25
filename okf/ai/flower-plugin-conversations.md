---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Published `agent.conversation` embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK, Source, permissions and resources; Floret owns history and execution. Saved and temporary sessions share authorization but have different retention.

# Contract

## Development bindings and reply identity

Drafts use the same SDK with development resources. The host library in a draft contains only host conversations created within that binding, with stable IDs for create, list, reopen, read, send and manage. A user-selected ordinary conversation still needs the trusted picker. Installing a draft neither exposes preview conversations nor transfers authorization. Ordinary installed library access remains subject to installation grants.

For either lifetime, `client.read` operation `conversation.reply` reads one original send by request ID within the supplied conversation. Only completed results carry ordered final assistant text. Failed replies may carry a scoped `failure_code` from the original execution, never raw provider diagnostics. Pages do not execute the model. Observations may contain previews; they are not evidence of a complete answer.

Floret's canonical send lookup distinguishes a queued input, removal, redirection to another command and admission to its own turn. A removed input settles as cancelled. A redirected input has no independent answer; the reply is interrupted. Later work on the same thread cannot supply either result. The older receipt vocabulary projects interruption as failure.

## Public integration

The author guide overview ships [Redeven's recipes](../../internal/redevpluginintegration/authorreference/flower.md) with the product. `section: "sdk"` returns the unmodified published SDK reference. `next_section` lists registered methods; request one `method` for its exact declaration, permissions and confirmation requirement. No host source is required in the author's workspace.

Render a `role: "tool"` row from `tool_status` in both `history()` and `watch()`. Its ID and order are stable; its preview is empty. Never treat a tool row as a downloadable result or assistant reply. A temporary fork keeps its source agent after the source closes. Opening its creation key with a different persona returns a conflict.

A paginated read that returns `CONVERSATION_CONFLICT` with a cursor should restart at the first page and replace the old list. An unavailable conversation requires fresh access. Neither condition is a reason to replay a send.

Register 1.4 and exact earlier pins. Use `createAgentClient(bridge, { capabilityBinding }).openAgent(id)` from `@floegence/redevplugin-ui/agent-conversation`. This reads verified `agents.json` without starting work; revision-checked `bindAgent` remains dynamic. `threads.list/open/create/pick` return authorized resources; `history`, `watch`, `body`, `attachment`, `send`, `findSend` and per-send `result/cancel` use the same thread handle across origins. Supply a stable request ID before sending when recovery matters. Per-send model and effort overrides do not alter defaults. The embedded view remains optional.

An explicit object key and profile ID can adopt an existing binding with its preferences and history. Recheck the instance under the write lock; retired grants never cross versions. `conversations.open({ key, lifetime: "temporary" })` scopes multi-turn history to the window; omit lifetime for saved conversations. Both support a custom UI or `agent.mount`.

The host picker owns candidate titles, search, paging and review. Closing it returns `null`. The host prepares the user's exact selection, then the platform-confirmed dispatch consumes it once. Read and continue grants bind the package fingerprint, installation, binding, namespace and ordinary root. Revoking and selecting again produces a new handle. Broad library read covers existing and future ordinary conversations in that environment; send, create, manage and original attachment bytes have independent grants. Lists scope membership before matching or paging. Window-local conversations appear first. Recheck grants on every page and before returning delayed content. Public windows omit private tool and provider data. Reading never starts a provider turn.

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

An authored preview and an installed instance do not share authority. A role binding or temporary lifetime alone does not grant access to ordinary Flower history. Shared turns use the native persona and the initiating plugin's current authorization, without borrowing native tool approvals. Revoking a grant must not stop a different client's turn. No plugin grant opens another installation's private conversation.

# Evidence

`REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER=1` enables `TestInstalledUnifiedFlowerConsumers` with the published SDK and a deterministic provider. The independent plugin renders a native thread, recovers its original send, and obtains a private business result. The host compares the displayed item with native history. `TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick` checks selected and whole-library authorization through installed bridge routes.

[Author preview regressions](../../internal/redevpluginintegration/author_flower_test.go) cover isolation, revocation, reopen and deletion. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs `TestAuthorFlowerBrowser` with published Host/SDK, zero initial grants, exact-instance review, model-panel dismissal before/after bridge timeout, verified save, native method/approval, reload and 390 px layout. Uses a deterministic provider and no user state; report via `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.

`plugin_conversation_*` and `pluginflower` cover authority, MCP, legacy contracts and uncertain effects. `TestInstalledPluginFlowerRealDeepSeek` uses a fixture parent and checks source-profile hashes, actual SDK, approval, lost receipt and fresh-origin drafts. `check_plugin_flower_product.mjs` separately verifies actual installed package approval, hidden history and restart. [Long-thread qualification](../operations/flower-long-thread-gate.md) is independent.
