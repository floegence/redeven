---
type: Runtime Contract
title: Flower MCP runtime
tags: [ai, flower, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Official Go SDK sessions carry stdio/Streamable HTTP MCP. Floret owns invocation, approval, effects, history and recovery. [Agent Plugins](flower-agent-plugins.md) and [native plugin conversations](flower-plugin-conversations.md) project scoped connections through the same manager; neither creates another tool runtime.

# Contract

## Configuration and identity

[Extension](../ui/flower-extensions.md) `mcp_save` writes nonsecret standalone fields. Disabled saves skip probing. Enable and `mcp_check` contact the server. Stdio launch requires current write+execute. Distinguish save, discovery, visibility and invocation.

`<stateDir>/ai/mcp.json` schema 5 stores monotonic catalog/server revisions. Migrate schema 1/2 credentials to SecretsStore before publishing references. Preserve config on failure or unsupported input. Limit to 32 servers, 128 tools each, 32 KiB/schema and 4 MiB config. Package/native projections stay read-only.

Generate random `mcp_` IDs independent of address/name. Reject duplicates. Edit exact ID/revision only, without credential redirection. Default to initialize title/name then host/executable within 120 whole UTF-8 bytes excluding controls. Check never renames. Failed saves publish no identity. Save/Check inspect icons with generated fallback. Preserve on unchanged disabled edits. Connection changes clear discovery.

## Working directory

Resolve ordinary stdio consistently across Save/Check, calls and content. Default `<StateDir>/ai/mcp/servers/<MCPID>/work` requires real ancestors and matching `.mcp-owner`. Freeze explicit absolute canonical targets and reauthorize each launch without alias retargeting. Only Save or migration prepares workspaces. Fail missing ready paths even on restart. Retain files after deletion/disconnect.

Migrate schema 1–4 once before publishing, preparing absent private workspaces without moves or inference. Preserve explicit paths, credentials, revisions, enablement and discovery. Package uses manifest cwd, native upstream, HTTP none. Show managed/explicit path, localize recovery and retain selection on toggles.

`workspace.sandbox` isolates ordinary stdio discovery, checks and calls. Allow its own writable HOME/scratch, explicit environment, read-only system tools and no outbound network. Fixed workspace excludes MCP. Only isolated ordinary stdio qualifies for [Auto approval](tool-permission-runtime.md#workspace-access), still with manual confirmation. Other modes preserve ordinary stdio/HTTP defaults without the flag.

## Credentials and content

Expose names/status only. Immutable refs hold headers, environment secrets or OAuth. Trusted local browser only, with PKCE, exact state, loopback, bounded attempts and CAS refresh. Replace/clear invalidates discovery. Never expose secrets to model, plugins, logs or audit.

Bind authenticated SDK Tools/Resources/templates/Prompts to connection, revision and reviewed schema, URI/parameters or prompt. Insert once into original draft without Send. Server claims confer no progress, notification, subscription, elicitation or sampling support.

## Execution

Filter enabled discovered tools after surface assembly. Bind config/schema over names. Require canonical mutation proof regardless of status or annotations. Scoped direct plugins additionally need reviewed `full_access`. Match dependencies by ID/slot. Upstream grants/revokes native resources with minimal environment and host credential resolution.

Retain verified images/blobs in order with dimensions/locators before text limits. Text, JSON and links trigger no downloads. [Limits](computer-use-media.md) are 10 MiB/32 MP per image, 64 images/32 MiB per result, 48 MiB SSE and 16 MiB stdio. Retention failure marks confirmed completion with unavailable output. Keep admitted attachments on cancellation.

# Boundaries

Distinguish tool errors, known connection failure and unknown effects. Never blindly retry or substitute targets. Close owned sessions/resources on expiry or revocation.

# Evidence

`mcp_manager.go`, `mcp_content.go`, `mcp_oauth.go`, `plugin_conversation_mcp*` and their tests cover SDK/content/authority. Installed tests exercise actual stdio processes and reviewed HTTP connectors. Browser tests cover OAuth return to the original grant draft and MCP content insertion. Fake servers supply protocol behavior, not admission authority.
