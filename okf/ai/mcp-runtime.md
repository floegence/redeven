---
type: Runtime Contract
title: Redi MCP runtime
tags: [ai, flower, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

The official Go SDK manages scoped MCP connections over stdio/Streamable HTTP for standalone MCP, [Agent Plugins](flower-agent-plugins.md) and [native conversations](flower-plugin-conversations.md). Floret owns invocation, approval, effects, history and recovery.

# Contract

## Configuration and identity

[Extension](../ui/flower-extensions.md) `mcp_save` stores nonsecret standalone fields. Probe on enable or `mcp_check`, never disabled save. Stdio needs current write+execute. Separate save, discovery, visibility and invocation.

`<stateDir>/ai/mcp.json` schema 5 tracks monotonic catalog/server revisions. Move schema 1/2 credentials to SecretsStore before publishing refs. Preserve invalid/failed config. Limit 32 servers, 128 tools each, 32 KiB/schema, 4 MiB config. Package/native projections are read-only.

Generate random unique `mcp_` IDs. Edit exact ID/revision without redirecting credentials. Default name to initialize title/name then host/executable (≤120 whole UTF-8 bytes, no controls). Check never renames. Failed saves publish no identity. Save/Check inspect icons with generated fallback. Preserve unchanged disabled icons. Connection changes clear discovery.

## Working directory

Ordinary stdio uses one cwd across Save/Check, calls and content. Default `<StateDir>/ai/mcp/servers/<MCPID>/work` needs real ancestors and matching `.mcp-owner`. Freeze explicit absolute canonical paths. Reauthorize every launch without retargeting. Only Save/migration prepare workspaces. Reject missing ready paths even on restart. Retain files after deletion/disconnect.

Migrate schema 1–4 once before publication, preparing missing workspaces without moves or inference. Preserve paths, credentials, revisions, enablement and discovery. Package cwd follows manifest, native follows upstream, HTTP has none. Show path type, localize recovery and retain selection across toggles.

`workspace.sandbox` isolates ordinary stdio discovery, checks and calls with private writable HOME/scratch, explicit environment, read-only system tools and no egress. Fixed workspace excludes MCP. [Auto approval](tool-permission-runtime.md#workspace-access) permits only isolated ordinary stdio with manual confirmation. Other modes retain unflagged stdio/HTTP defaults.

## Credentials and content

Expose names/status only. Immutable refs hold headers, environment secrets or OAuth. Require trusted local browser, PKCE, exact state, loopback, bounded attempts and CAS refresh. Replace/clear invalidates discovery. Exclude secrets from model, plugins, logs and audit.

Bind authenticated SDK Tools/Resources/templates/Prompts to connection, revision and reviewed schema, URI/parameters or prompt. Insert once into original draft without Send. Server claims confer no progress, notification, subscription, elicitation or sampling support.

## Execution

Filter enabled discovered tools after surface assembly. Bind config/schema over names. Require canonical mutation proof regardless of status or annotations. Scoped direct plugins additionally need reviewed `full_access`. Match dependencies by ID/slot. Upstream grants/revokes native resources with minimal environment and host credential resolution.

Retain verified images/blobs in order with dimensions/locators before text limits. Text, JSON and links trigger no downloads. [Limits](computer-use-media.md) are 10 MiB/32 MP per image, 64 images/32 MiB per result, 48 MiB SSE and 16 MiB stdio. Retention failure marks confirmed completion with unavailable output. Keep admitted attachments on cancellation.

# Boundaries

Distinguish tool errors, known connection failure and unknown effects. Never blindly retry or substitute targets. Close owned sessions/resources on expiry or revocation.

# Evidence

`mcp_manager.go`, `mcp_content.go`, `mcp_oauth.go`, `plugin_conversation_mcp*` tests exercise authority, real stdio and reviewed HTTP. Fake servers supply protocol only. Browser tests check OAuth draft return and content insertion.
