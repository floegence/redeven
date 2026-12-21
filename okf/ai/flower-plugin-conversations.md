---
type: Architecture Contract
title: Redi conversations embedded in user plugins
tags: [flower, plugins, capabilities, isolation]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Published `agent.conversation` embeds Redi or supports custom/headless UI. Redeven owns bindings, ReDevPlugin the SDK, Source, permissions and resources, Floret history and execution. Saved and temporary sessions share authorization but differ in retention.

# Contract

## Development bindings and reply identity

Scope SDK resources and stable CRUD/send IDs per draft binding. Ordinary chats require trusted selection. Installs inherit no history or grants.

`client.read` → `conversation.reply` resolves sends by conversation/request ID. Only completion returns ordered final text. Limit failure to scoped `failure_code`. Pages never execute. Previews can truncate. Floret separates queued, admitted, removed (canceled) and redirected (interrupted, legacy failure). Later turns cannot satisfy removed/redirected input.

## Public integration

[Author recipes](../../internal/redevpluginintegration/authorreference/flower.md) cover SDK use and recovery without checkout. `section:"sdk"` returns published SDK, `next_section` declarations, grants and confirmation. Register 1.4 and exact earlier pins.

`@floegence/redevplugin-ui/agent-conversation` exposes `createAgentClient(bridge, { capabilityBinding }).openAgent(id)` for verified `agents.json` reads without execution. Revision-check `bindAgent`. One handle serves selection, history/watch/body, attachments and send/findSend/result/cancel. Persist ID before send. Recover via `findSend`. Watch/history use `tool_status`, stable ID/order and empty preview. Restart cursor conflicts at page one. Reauthorize unavailable chats. Never resend on either.

Adopt key/profile under write lock after instance check. Retain history/preferences without version grants. Reject persona changes at a key. Default saved. Window-scoped `{key,lifetime:"temporary"}` forks retain their agent after source closes.

Trusted picker scopes search/pages before selection, local window first. Recheck pages and delayed returns. Close returns `null`. Consume confirmation once. Bind read/continue to fingerprint, installation, binding, namespace and ordinary root. Reselect on revoke. Library read covers current/future ordinary chats only. Exclude writes, management, original bytes and private tool/provider data.

Bind temporary sessions to live surface/installation/Agent with memory stores, disposable workspace and bounded updates. Retain on detach/stop. Close/retire only that ID without undoing effects. No cross-window adoption or platform subscription. [Text-only](../../internal/redevpluginintegration/author_capabilities.go) `temporary.reply` (`agent.conversation.client.execute`) accepts view-held exchanges. Close local `storage.Memory()` before return. No durable thread, scratch, history, tools or replay.

Keep `redeven.flower.client/1` closed. JSON Base64 accepts empty/binary exports ≤16 MiB. Workspace reads need `file_read`, creates `file_write`/`full_access` and Git coordination. Trusted parent controls providers, grants, approvals and computer settings. Check before lease and after confirmation. Hide secrets/confirmation IDs.

## Isolation and lifetime

Custom UI uses one role picker. Embed puts models in composer, tools/access in settings. Freeze defaults on create. Revision-check `preferences.patch` against `binding.describe`. Empty resets to `binding.describe.default_model_id`. Omission and per-send choices preserve defaults. Existing-chat `agent.reviewConfiguration` needs chat identity. Separate saved, dismissed before save and owner/save failure. Expiry/timeout cannot exclude writes.

`pluginflower` binds immutable membership before visibility and owns drafts/outbox and lifecycle receipts only. Hide tree from ordinary inventory, reads, events, files, computer and orphan handling. Scope paging, cursors and live updates by authenticated endpoint/namespace then installation. Record root on create/adoption. Children inherit in-domain. Check binding/deletion and required current root binding with bounded lookup across nesting/deletion.

Register each `authoring.Environment` capability/view with its Host, grants and session/instance checks. Rebuild with Host. Route native/approval/MCP only to current preview. No automation. Bind receipts to instance/audit ID. Draft deletion needs owner RWX and preview `DeleteData` before workspace removal. Uninstall needs admin. Resume by audit without reinstalling.

`Integration.Close` owns observation/reconciliation beyond construction deadline. Flush drafts/files first. Retain cross-origin conflicts. Reconnect resets scoped state only. Retain uninstall seals history and clears grants. Purge records before canonical deletion. Exchange opaque datasets once per verified recovery plan hash. Seal binding IDs on uncertainty until exact plan status/commit regardless of event order. Resume cleanup before Floret activation.

## Execution

Freeze and recheck Source/profile/grants before model, effects and delayed reads. Revoke/expiry cancels only exact turn/run and descendants. Renewal cannot revive. Native approval remains single-use even with `full_access`. Preserve unknowns. Profiles declare methods, skills and role-selected user skills. Bind MCP ID/slot/revision/schema/content scope. Native uses released processes, separate grants, minimal environment and host credential resolution outside global registry/default vault. [MCP](mcp-runtime.md) handles ordinary credentials/OAuth. Scheduling needs separate authorization without retained browser sessions.

# Boundaries

Isolate previews and installations. Roles/lifetimes grant no ordinary history. Shared turns combine native persona and initiating plugin grants without native approvals. Private chats never cross installations.

# Evidence

Browser checks use published SDK and deterministic provider.

- `REDEVEN_PLUGIN_UNIFIED_FLOWER_BROWSER=1` runs `TestInstalledUnifiedFlowerConsumers` for history, recovery and private results. See `TestInstalledPluginFlowerLibraryHonorsActualGrantsAndTrustedPick`.
- [Preview](../../internal/redevpluginintegration/author_flower_test.go) `REDEVEN_AUTHOR_FLOWER_BROWSER=1` runs isolated `TestAuthorFlowerBrowser` for grant-free startup, review, timeout, native approval, reload and 390 px layout. Reports use `REDEVEN_AUTHOR_FLOWER_REPORT_DIR`.
- `plugin_conversation_*`, `pluginflower`, `TestInstalledPluginFlowerRealDeepSeek`, `check_plugin_flower_product.mjs` and separate [long-thread gate](../operations/flower-long-thread-gate.md).
