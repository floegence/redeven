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

Drafts use the published SDK with development resources. Their library lists only conversations created in that binding, with stable IDs for create/list/reopen/read/send/manage. Picking an ordinary conversation requires trusted selection. Installation transfers neither preview history nor grants.

For saved and temporary sessions, `client.read` → `conversation.reply` resolves the original send by conversation and request ID. Only a completed result carries ordered final assistant text; failure may expose its scoped `failure_code`, never provider diagnostics. Read pages do not execute. Observation previews cannot prove completeness. Floret distinguishes queued, removed (cancelled), redirected (interrupted; failure in older receipts) and admitted inputs. Later turns cannot answer removed or redirected sends.

## Public integration

Use [author recipes](../../internal/redevpluginintegration/authorreference/flower.md). `section:"sdk"` returns the published SDK; `next_section` lists methods with declarations, permissions and confirmation. No checkout needed. Register 1.4 and exact earlier pins. `createAgentClient(bridge, { capabilityBinding }).openAgent(id)` from `@floegence/redevplugin-ui/agent-conversation` reads verified `agents.json` without execution; `bindAgent` checks revision. One authorized handle drives selection, history/watch/body/attachments and send/findSend/result/cancel, with or without a mounted UI. Assign a stable request ID before sending. Per-send model/effort leave defaults unchanged. History/watch tool rows use `tool_status`, stable ID/order and empty preview, not answer/file. Cursor conflict replaces all pages from page one; unavailable conversation requires fresh access. Neither permits resending.

Explicit object key/profile adoption preserves history/preferences only after exact-instance check under write lock. Grants do not transfer across versions. `{key,lifetime:"temporary"}` is window-scoped; omitted lifetime is saved. Temporary forks keep their agent after source closure. A different persona at the same key conflicts.

Trusted picker owns search/paging/selection. Close returns `null`; confirmed dispatch consumes preparation once. Read/continue grants bind fingerprint, installation, binding, namespace and ordinary root; reselect after revoke for a fresh handle. Library read covers existing/future ordinary chats, not sends, creation, management or original bytes. Scope before search/paging, window-local first. Recheck each page and delayed return. Public views omit private tool/provider data.

Temporary history uses a live surface/installation/Agent, in-memory Floret and product stores, disposable workspace and bounded update reads, not platform subscriptions. Detach/stop retains it; close/retirement releases only its ID. No adoption by another window or undo of external effects. Synchronous text-only `temporary.reply` via `agent.conversation.client.execute` uses optional view-held exchanges and request-local `storage.Memory()` closed before return: no durable thread, scratch, history, tools or replay fallback. [Host limits](../../internal/redevpluginintegration/author_capabilities.go)

`redeven.flower.client/1` is closed. JSON Base64 export supports empty/binary ≤16 MiB. Workspace read needs `file_read`; create needs `file_write`/`full_access` and Git coordination. Freeze binding defaults on creation; revision-check later preferences. Use `binding.describe`/`preferences.patch` for local model choice. `agent.reviewConfiguration` reports saved or explicitly dismissed before save. Owner loss/save error fails. Confirmation expiry and RPC timeout bound different waits, neither disproves a write. Trusted parent owns providers/connections, grants, mandatory approvals and computer settings. Authorize before leasing and recheck target after confirmation; hide credentials/confirmation IDs.

## Isolation and lifetime

Custom UI has one role picker; official embed selects model in composer and tools/access in settings. Existing model review requires conversation identity. `binding.describe.default_model_id` is base; empty preference clears override, omission retains. Resolve for next conversation, not an existing turn.

`pluginflower` owns immutable membership, drafts/outbox and lifecycle receipts, not messages. Bind before visibility. Exclude its whole tree from ordinary inventory, direct reads, events, files, computer and orphan handling. Scope root list/cursor before paging and live baseline/updates by authenticated endpoint/namespace, then installation. Record ownership root on create/adoption; children inherit within that domain. Check thread binding/deletion record and, when needed, recorded root's current binding. Lookup remains bounded through nesting and deletion.

Each `authoring.Environment` registers its capability/view with its own Host, grants and session/instance checks. Route native/approval/MCP only to current preview. Rebuild registration with Host; no preview automation. Bind receipts to instance and audit ID. Draft deletion requires owner RWX and preview-only `DeleteData` before workspace removal; uninstall requires admin. Resume from actual audit, never reinstall to clean.

`Integration.Close` owns observation/reconciliation past construction deadline. Flush drafts/files before close; preserve cross-origin conflict. Unknown send looks up exact request; scoped reconnect resets state, not journal. Retain uninstall seals history and clears grants; purge records before canonical deletion. Exchange both datasets once per verified recovery plan hash. Unknown seals binding IDs until exact plan status/commit, regardless of event order. Resume cleanup before Floret activation; stores stay opaque.

## Execution

Freeze and recheck Source/profile/grants before model, effect and delayed disclosure. Revoke/expiry cancels exact turn/run and descendants, never another client's turn. Renewal cannot revive. Mandatory native approval survives `full_access`; use one-use review and preserve unknown outcomes. Profiles declare methods/skills and role-selected user skills. Bind MCP ID/slot/revision/schema/content scope. Native uses released processes, independent grants, minimal env and host credential resolver, not global registry/default vault. Ordinary credentials/OAuth use [MCP management](mcp-runtime.md). Scheduling requires separate authorization without retained browser session.

# Boundaries

Preview and installation never share authority. A role or lifetime grants no ordinary history. Shared turns use the native persona and initiating plugin's current grants, not native tool approvals. No grant opens another installation's private conversation.

# Evidence

`REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER=1` enables `TestInstalledUnifiedFlowerConsumers` with the published SDK and a deterministic provider. The independent plugin renders a native thread, recovers its original send, and obtains a private business result. The host compares the displayed item with native history. `TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick` checks selected and whole-library authorization through installed bridge routes.

[Author preview regressions](../../internal/redevpluginintegration/author_flower_test.go) cover isolation, revocation, reopen and deletion. `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs `TestAuthorFlowerBrowser` with published Host/SDK, zero initial grants, exact-instance review, model-panel dismissal before/after bridge timeout, verified save, native method/approval, reload and 390 px layout. Uses a deterministic provider and no user state; report via `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.

`plugin_conversation_*` and `pluginflower` cover authority, MCP, legacy contracts and uncertain effects. `TestInstalledPluginFlowerRealDeepSeek` uses a fixture parent and checks source-profile hashes, actual SDK, approval, lost receipt and fresh-origin drafts. `check_plugin_flower_product.mjs` separately verifies actual installed package approval, hidden history and restart. [Long-thread qualification](../operations/flower-long-thread-gate.md) is independent.
