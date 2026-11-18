---
type: Runtime Contract
title: Flower MCP runtime
tags: [ai, flower, mcp, permissions]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Official Go SDK sessions carry stdio/Streamable HTTP MCP. Floret owns invocation, approval, effects, history and recovery. [Agent Plugins](flower-agent-plugins.md) and [native plugin conversations](flower-plugin-conversations.md) project scoped connections through the same manager; neither creates another tool runtime.

# Contract

## Configuration and identity

`<stateDir>/ai/mcp.json` schema 5 stores nonsecret configuration with monotonic global/server revisions. Legacy 1/2 credentials migrate to SecretsStore before config references are published. Persistence failure leaves the catalog unchanged; unsupported input fails unchanged. Limits: 32 servers, 128 tools/server, 32 KiB/schema, 4 MiB configuration. Package/native projections cannot be edited as standalone connections.

Creation generates random mcp_ IDs independently of names/addresses; duplicate IDs conflict. Edits require exact ID/revision; missing IDs cannot become creates. Default names prefer initialize title/name over hostname/executable, trim to 120 UTF-8 bytes without controls/split characters. Explicit/edit names persist; Check never renames. Disabled connections do no server I/O; explicit Save may prepare their managed workspace. Failed discovery/persistence saves no connection identity and retains any prepared working files. Retry is explicit.

Save/Check read initialize icons. Unchanged disabled edits retain icons; connection changes clear discovery. Rejected icons use the shared UI generated identity.

## Working directory

All ordinary stdio launches (Save, Check, tools, Resources and Prompts) use the same manager resolver. New connections default to `<StateDir>/ai/mcp/servers/<MCPID>/work`; an explicit absolute external directory freezes its canonical path on selection and is reauthorized through the current filesystem scope on every launch. A replacement alias cannot silently retarget a saved directory. Managed ancestors must be real directories and `.mcp-owner` must match the exact ID. Save or one-time configuration migration initializes a newly selected managed directory; execution, restart and Check never recreate missing ready storage. Disconnect/delete retains files.

Schema 1–4 upgrades once to schema 5. An ordinary stdio connection without a recorded workspace receives its own managed directory before publishing the upgraded configuration. Preserve credentials, enablement, revisions and discovery; explicit workspace selections remain unchanged. No historical launch directory is inferred or scanned, and no external files move. A current record missing its workspace is invalid; Runtime has no unresolved-workspace compatibility state. Current startup never recreates a lost directory. Package MCP keeps its manifest-resolved cwd and native connectors remain upstream-owned. HTTP has no cwd.

The settings editor shows managed/explicit selection, retained actual path and localized recovery errors; toggles preserve the workspace. This is launch placement, not shell confinement.

## Credentials and content

Public views expose field names/status only. Immutable credential references hold manual headers/environment or OAuth tokens. Trusted parent management handles local system-browser OAuth with PKCE, exact state, loopback callback, bounded attempts and CAS refresh; remote-browser OAuth onboarding is not advertised. Credential replacement/clear invalidates discovery. Secrets never enter plugin/model payloads, logs or audit.

Tools, Resources, resource templates and Prompts use authenticated SDK sessions. Selection binds exact connection/revision and reviewed tool schema, URI/template parameters or prompt name. Content becomes official draft/reference/attachment data; reading a prompt never sends a turn. Captured insertions stay with the original draft and are single-use. Product capability discovery does not equate server claims with support: progress, catalog notifications, resource subscriptions, elicitation and sampling remain unavailable until end-to-end implementation.

## Execution

Enabled/discovered tools join the dynamic surface before permission filtering. Invocation identity binds configuration/schema; changed or disabled records cannot run under old names. Checked status is not a reachability or authorization promise. MCP tools are conservatively mutating/open-world regardless of annotations. Canonical invocation proof is required; a direct scoped plugin call additionally needs reviewed full_access. Exact-ID/slot dependencies never match display names. Native MCP uses upstream process/connector resources, independently granted and revoked, with minimal environment and host-resolved credentials.

Typed images/embedded blobs become immutable media before text limits, with ordered index/dimensions/locator placeholders. Text/JSON/links never trigger downloads. Limits: 10 MiB/32 megapixels per image, 64 images/32 MiB per result, 48 MiB HTTP SSE and published 16 MiB stdio frames. Follow [media policy](computer-use-media.md). Post-call retention failure records confirmed completion/unavailable output, preserving retained attachments even after cancellation; never replay.

# Boundaries

Tool errors, known connection failure and unknown effects remain distinct. No blind retry, annotation-based permission widening or replacement of selected targets. Scope expiry/revocation closes owned sessions/resources.

# Evidence

`mcp_manager.go`, `mcp_content.go`, `mcp_oauth.go`, `plugin_conversation_mcp*` and their tests cover SDK/content/authority. Installed tests exercise actual stdio processes and reviewed HTTP connectors. Browser tests cover OAuth return to the original grant draft and MCP content insertion. Fake servers supply protocol behavior, not admission authority.
