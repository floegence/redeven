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

The [extension operation](../ui/flower-extensions.md) `mcp_save` writes nonsecret standalone connection fields; edits require ID and revision and cannot redirect saved credentials. Disable to save without probing. Enabling or `mcp_check` contacts the server and may launch stdio only with current write+execute. A saved entry, successful discovery, model visibility and a successful tool invocation are separate observations.

`<stateDir>/ai/mcp.json` schema 5 keeps nonsecret config and monotonic catalog/server revisions. Schema 1/2 credentials migrate to SecretsStore before references publish. Failed/unsupported input leaves config unchanged. Limits: 32 servers, 128 tools each, 32 KiB/schema, 4 MiB config. Package/native projections are read-only here.

Create random `mcp_` ID independent of address/name; duplicates conflict. Edit exact ID/revision, never create on miss. Default names prefer initialize title/name then host/executable, bounded to 120 UTF-8 bytes without control/split characters. Check never renames. Disabled has no server I/O; Save may prepare workspace, not publish identity after failure. Save/Check inspect icons, unchanged disabled edits keep them, changed connection clears discovery; rejected icon uses generated identity.

## Working directory

Ordinary stdio uses one resolver for Save/Check/invocation/content. Default `<StateDir>/ai/mcp/servers/<MCPID>/work`; explicit absolute path freezes canonical target and reauthorizes each launch, never retargets through replacement alias. Managed real ancestors and `.mcp-owner` must match. Save or one-time migration prepares; Check/execute/restart cannot repair missing ready workspace. Deletion/disconnect retain files.

Migrate schema 1–4 once, preparing a private workspace for ordinary stdio without one before publishing. Preserve explicit paths/credentials/revisions/enablement/discovery, no inference or moves. Missing current workspace invalid. Package uses manifest cwd, native upstream, HTTP none. Settings shows managed/explicit and actual path, localizes recovery and retains selection on toggles. The optional `workspace.sandbox` flag selects OS isolation for ordinary stdio during discovery, checks and calls. The server uses only its own writable directory as HOME and scratch, read-only system tools and no outbound network. Explicit environment values enter the server inside the sandbox. The fixed workspace sandbox excludes MCP. Only these isolated ordinary stdio tools can join the [auto approval](tool-permission-runtime.md#workspace-access) surface, with manual confirmation. Other modes keep ordinary stdio and HTTP behavior when the flag is absent.

## Credentials and content

Public field names/status only. Immutable secret refs hold manual headers/env or OAuth. Trusted local-browser flow uses PKCE, exact state, loopback, bounded attempts and CAS refresh; no remote onboarding. Replacement/clear invalidates discovery. No secret model/plugin/log/audit exposure.

Authenticated SDK Tools/Resources/templates/Prompts bind exact connection/revision and reviewed schema, URI/params or prompt. Content inserts into original draft once, without Send. Server claims do not imply progress, notifications, subscriptions, elicitation or sampling support.

## Execution

Enabled discovered tools join dynamic surface before filters. Bind config/schema, not names; checked status proves neither reachability nor authority. Treat as mutating regardless of annotations; canonical proof required and scoped direct plugin additionally needs reviewed `full_access`. Dependencies use exact ID/slot. Native resources have separate upstream grants/revoke, minimal env and host credential resolution.

Retain validated images/blobs before text limits with ordered dimensions/locators; text/JSON/links never download. Limits: 10 MiB/32 MP per image, 64 images/32 MiB result, 48 MiB SSE, 16 MiB stdio. See [media policy](computer-use-media.md). Retention failure records confirmed completion/unavailable output, keeps admitted attachments after cancellation and never replays.

# Boundaries

Tool errors, known connection failure and unknown effects remain distinct. No blind retry, annotation-based permission widening or replacement of selected targets. Scope expiry/revocation closes owned sessions/resources.

# Evidence

`mcp_manager.go`, `mcp_content.go`, `mcp_oauth.go`, `plugin_conversation_mcp*` and their tests cover SDK/content/authority. Installed tests exercise actual stdio processes and reviewed HTTP connectors. Browser tests cover OAuth return to the original grant draft and MCP content insertion. Fake servers supply protocol behavior, not admission authority.
