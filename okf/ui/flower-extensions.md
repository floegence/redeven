---
type: UI Contract
title: Redi extensions
tags: [ui, flower, skills, mcp, plugins]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Typed authenticated Redi adapters manage Skills, MCP and Plugins. Edit HTTP endpoints or local executables with one argument per line. Never prefill secrets. Omission preserves, empty object clears. Retain search, enabled filter, tools, checks and confirmed removal.

# Contract

## Navigation

Only interactive Env App roots with fresh entry authority may use `extension_query`/`extension_change`. Exclude children, specialized work and plugin threads. Changes require current channel management rights and per-call approval even at full access. Verify on next model request. Settings alone handles credentials, OAuth and destructive removal.

`redeven redi ext query|change --origin ORIGIN --target RUNTIME_ID` sends one stdin JSON action over the authenticated global Env App route. Require persistent Local Environment ID and, for Cloud, active binding/namespace. Bind optional private `--session-file` cookie to exact origin. Require HTTPS except explicit loopback. Reject redirects and wrong targets before dispatch. `flower.extensions.v1` identifies target/action. Check original operation on uncertainty. App Center installs native `.redevplugin`.

Use host title or standalone title/Back. Default to Plugins, followed by Skills and MCP. Respect destinations, focus Settings matches and follow tab order for Arrow/Home/End. Lazy-mount panels, retaining drafts/filters. Lead with filters/actions. Move timestamps to details. Pair decorative 32px icons with stable name rows. Exclude untrusted SVG and icon-only actions. [MCP configuration](../ai/mcp-runtime.md#configuration-and-identity) owns icons.

## Skills and MCP

Chat/CLI writes only the managed Environment user root, excluding `~/.agents`. Require whole-file digests for manual edits. Imported/system/plugin Skills stay immutable. Bound public GitHub directory snapshots by commit. No Git fallback, ambient credentials or overwrite. Load metadata on usable connections, reject stale refreshes and browse without installing.

Group Skills by scope and MCP by transport. Show filtered counts and controls. Use two columns for wide multi-item groups. Prefer supplied icons to local art. Localize system Skills by scope/name and bundled CLI Skill by builtin installation ID. Keep original instructions and IDs searchable and visible in details. Preserve model inputs.

Count tools. Search server/tool names. Expand connection details, last check and tool descriptions. Advanced name/ID defaults to Runtime Automatic. Existing ID stays selectable read-only. Add creates, Save edits. Explain local execution once. Retain failed drafts. Reset disclosure on reopen.

## Agent Plugins

Default to offline Official for bundled packages. Readers can preview. One admin action installs/enables only the approved bundled Skill via plugin manager. Show state and Manage. cli-agents 1.1.0 examples only copy localized text. Match installed details to version. Review updates with current enable choices. Require catalogs for Discover and fetch only there. Fence replies on switch/exit.

Separate accessible installed/discovery views, search and sources. Distinguish primary/local tabs. Responsive themed cards prioritize description, enable state and components. Disclose hashes, configuration and consequences. Omit raw Environment IDs, duplicate headings/actions and dashed empty frames. Show factual empty title/action. Hide empty installed search, retain loading discovery search and offer Clear filters on misses.

Refresh retains cards/filters. Source or authority changes clear stale results. Preparation is inert. Retry status on original operation. Close stops polling, allowing resume. Review explicit components/enablement before commit. Keep failed input. Named password fields only replace/clear. Confirm uninstall separately, retaining data by default. Link owned Skills/MCP to management. Invalidate catalogs in place. Separate reader/admin/process rights.

Only admins edit sources. Retain failed input and protect Runtime-managed sources. Last removal returns to installed. Unreachable catalogs offer quiet Retry. Invalid ones show errors. Preserve Official and installed. Prepare/review community cards. [Catalogs](../ai/flower-plugin-catalogs.md) owns metadata and activation. [Agent Plugins](../ai/flower-agent-plugins.md) owns format, storage, updates and permissions.

# Boundaries

Nested editors/confirmations follow host and category/tab. Hidden portals retain drafts. Invalid targets lose active editor. Visibility grants nothing. [MCP runtime](../ai/mcp-runtime.md) owns persistence, wire, dependencies and execution.

# Evidence

- `internal/ai/extension_operations.go`, `internal/ai/extension_runtime_test.go`, `cmd/redeven/flower_ext.go`

- `internal/flower_ui/src/FlowerSurface.tsx`
- `internal/flower_ui/src/extensions/FlowerExtensionsSurface.tsx`
- `internal/envapp/ui_src/src/ui/flower/FlowerExtensions.browser.test.tsx`
