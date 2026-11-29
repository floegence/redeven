---
type: Architecture Contract
title: Flower conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Published `agent.conversation` embeds official Flower or drives custom/headless UI. Redeven owns business bindings; ReDevPlugin owns SDK, Source, permissions and resources; Floret owns history and execution. Saved and temporary sessions share authorization but have different retention.

# Contract

## Development bindings and reply identity

Drafts use the same SDK with development resources. The host library in a draft contains only host conversations created within that binding, with stable IDs for create, list, reopen, read, send and manage. A user-selected ordinary conversation still needs the trusted picker. Installing a draft neither exposes preview conversations nor transfers authorization. Ordinary installed library access remains subject to installation grants.

For either lifetime, `client.read` operation `conversation.reply` reads one original send by request ID within the supplied conversation. Only completed results carry ordered final assistant text. Failed replies may carry a scoped `failure_code` from the original execution, never raw provider diagnostics. Pages do not execute the model. Observations may contain previews; they are not evidence of a complete answer.

Floret's canonical send lookup distinguishes a queued input, removal, redirection to another command and admission to its own turn. A removed input settles as cancelled. A redirected input has no independent answer; the reply is interrupted. Later work on the same thread cannot supply either result. The older receipt vocabulary projects interruption as failure.

## Public integration

Use the shipped [author recipes](../../internal/redevpluginintegration/authorreference/flower.md); `section: "sdk"` returns unmodified published SDK. `next_section` lists registered methods; request a method for declaration, permissions and confirmation. No host checkout required.

Register 1.4 and exact earlier pins. `createAgentClient(bridge, { capabilityBinding }).openAgent(id)` from `@floegence/redevplugin-ui/agent-conversation` reads verified `agents.json` without starting work. `bindAgent` checks revision. Use one authorized thread handle for list/open/create/pick and history/watch/body/attachment/send/findSend/result/cancel. Use a stable request ID before recoverable sends. Per-send model/effort do not change defaults. Mount is optional. Tool rows use `tool_status` with stable ID/order and empty preview in both history/watch; never a file or answer. Restart a cursor-conflicted read from page one, replacing old results; unavailable conversation needs fresh access. Neither justifies resending.

An explicit object key/profile may adopt a binding with history/preferences after exact-instance check under write lock; grants never transfer across versions. Open `{key, lifetime:"temporary"}` for window-scoped history; omit lifetime for saved. Temporary fork keeps source agent after source closes; different persona at same creation key conflicts.

Trusted picker owns search, paging and exact selection. Close returns `null`; platform-confirmed dispatch consumes preparation once. Read/continue grants bind fingerprint, installation, binding, namespace and ordinary root; reselect after revoke gives new handle. Library read covers existing/future ordinary conversations, not send/create/manage or original attachment bytes. Scope membership before search/page; window-local first. Recheck grants on each page and delayed return. Public views omit private tool/provider data; reading starts no model.

Temporary conversations bind live surface, installation and Agent; use in-memory Floret Host/product stores, disposable workspace and live authorization. Bounded reads carry updates, not platform subscriptions. Detach/stop preserves conversation; explicit close/retirement releases exact ID, another window cannot adopt it. External effects survive. Text-only synchronous `temporary.reply` via `agent.conversation.client.execute` uses optional view-held exchanges and request-local `storage.Memory()`, closed before return. No durable thread, scratch, history, tools or replay fallback. [Host guide](../../internal/redevpluginintegration/author_capabilities.go) owns limits.

`redeven.flower.client/1` is closed; JSON Base64 export supports empty/binary ≤16 MiB. Workspace read requires `file_read`; create requires `file_write`/`full_access` plus Git coordination. Creation freezes binding defaults; revision-check later preferences. For local picker use `binding.describe`/`preferences.patch`. `agent.reviewConfiguration` returns saved or canceled only on explicit pre-save dismissal. Owner loss/save error is failure; confirmation expiry and RPC timeout bound different waits, neither proves a submitted write absent. Trusted parent owns provider/connection, grants, mandatory approvals and computer settings. Lease only after permission check; recheck exact target after confirmation, hide credentials/confirmation IDs.

## Isolation and lifetime

Use one role picker in custom UI. Official embed selects current model in composer; settings control tools/access, not providers or duplicate defaults. Trusted model review for an existing conversation requires its identity. `binding.describe.default_model_id` is base model. An explicit empty preference clears override, omission preserves it; resolve fresh for next conversation, not existing turn.

`pluginflower` owns immutable membership, drafts/outbox and lifecycle receipts, not messages. Bind before visibility. Exclude plugin roots/descendants from ordinary inventory, direct reads, events, files, computer and orphan handling. Scope root list and cursor to authenticated endpoint/namespace before paging; apply same scope to live baseline and updates. Installation binding narrows further.

Product settings record the ownership root when the thread is created or adopted. A child inherits this ID from its parent in the same endpoint and namespace. Each read checks the requested thread's current binding or deletion record, then its recorded root's current binding when needed. This keeps descendant privacy intact during deletion and bounds the number of lookups at every nesting depth.

Each `authoring.Environment` registers capability/view with its own Host, grants and session/instance checks. Route native/approval/MCP to current preview only. Registration retires/rebuilds with Host; no preview automation authority. Preview receipts bind instance plus local audit ID. Draft deletion needs owner RWX and preview-only `DeleteData` before workspace removal; formal uninstall requires admin. Resume canonical cleanup from actual audit without reinstall.

`Integration.Close` owns observation/reconciliation past construction deadline. Detach is not cancellation. Flush drafts/files before close, preserve cross-origin conflict. Unknown send looks up exact request; scoped reconnect resets state, not journal. Retain uninstall seals history and clears grants; purge records before canonical deletion. Exchange both datasets once by verified recovery plan hash. Unknown seals binding IDs until exact-plan status/commit resolves regardless of event order, not by reinstall. Resume cleanup before Floret activation; keep stores opaque.

## Execution

Freeze/recheck Source, profile and grants before model/effect/delayed disclosure. Expiry/revoke cancels exact turn/run and descendants; grant renewal cannot revive them. Mandatory native approval survives `full_access`; one-use review and unknown lost replies. Profiles declare methods/skills and role-selected user skills. MCP binds exact ID/slot/revision/schema/content scope. Native uses released processes, independent grants, minimal env and host credential resolver, never global registry/default vault. Ordinary credentials and OAuth use trusted [MCP management](mcp-runtime.md). Scheduling is separately authorized with no retained browser session.

# Boundaries

An authored preview and an installed instance do not share authority. A role binding or temporary lifetime alone does not grant access to ordinary Flower history. Shared turns use the native persona and the initiating plugin's current authorization, without borrowing native tool approvals. Revoking a grant must not stop a different client's turn. No plugin grant opens another installation's private conversation.

# Evidence

`REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER=1` enables `TestInstalledUnifiedFlowerConsumers` with the published SDK and a deterministic provider. The independent plugin renders a native thread, recovers its original send, and obtains a private business result. The host compares the displayed item with native history. `TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick` checks selected and whole-library authorization through installed bridge routes.

[Author preview regressions](../../internal/redevpluginintegration/author_flower_test.go) cover isolation, revocation, reopen and deletion. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs `TestAuthorFlowerBrowser` with published Host/SDK, zero initial grants, exact-instance review, model-panel dismissal before/after bridge timeout, verified save, native method/approval, reload and 390 px layout. Uses a deterministic provider and no user state; report via `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.

`plugin_conversation_*` and `pluginflower` cover authority, MCP, legacy contracts and uncertain effects. `TestInstalledPluginFlowerRealDeepSeek` uses a fixture parent and checks source-profile hashes, actual SDK, approval, lost receipt and fresh-origin drafts. `check_plugin_flower_product.mjs` separately verifies actual installed package approval, hidden history and restart. [Long-thread qualification](../operations/flower-long-thread-gate.md) is independent.
