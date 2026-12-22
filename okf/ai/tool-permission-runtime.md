---
type: AI Tool Contract
title: AI tool permissions and dispatch
tags: [ai, tools, permissions, dispatch]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Redeven sets visibility, policy, prompts and approval rules. Floret owns invocation and bounded correction. Validate typed inputs before resolving resources or authorizing. Business, permission and storage errors never imply safe replay. Todo stays historical and Goals independent.

# Contract

Validate conditional inputs and media MIME, size and digest without tool-state bytes. No raw, status-only or name-only actions. Projection failures remain contract errors. Use published paired feedback and [child validation](subagent-runtime.md).

## Workspace access

Modes include `readonly`, `approval_required` (default), `workspace`, `auto_approval` (schema 25) and `full_access`. Preserve historical admissions, frozen settings and existing fixed workspaces. Floret handles approval.

Both [sandboxes](terminal-tool-runtime.md) limit access to bound cwd, private scratch, configured directories and authenticated active [draft source](flower-plugin-generation.md). Protect read-only roots, private files and repository metadata. Reject aliases, app state, home and broad system roots. Show model effective roots/network. Exclude unconfined integrations and hosted tools.

Only users change `workspace` access. Hide one-time grants, host execution and [MCP](mcp-runtime.md). Reject stale exceptions at preparation and execution. Offer settings/mode changes without replay.

Desktop/Env App `GET`/`PATCH` `threads/{id}/workspace-access` need a full-permission interactive parent. Add/remove/clear read/write roots and exact CONNECT targets per endpoint, namespace, user, channel, thread and cwd. Expire on mode change, deletion or restart. No Fork/Retry inheritance. [Transitions](../../internal/ai/workspace_transition.go) serialize with effects and expire decisions. Incompatible commands block entry or revocation until `stop_incompatible_processes` confirmation and verified group exit.

Preview via hover, focus or long press in More. Apply Auto approval immediately to chats/defaults. Sandbox gear opens live settings. Picker fills path for explicit Add. Network clears path. Refresh failed reads. Reconfirm failed changes.

### Auto approval

Only `auto_approval` sends interactive parents’ sandbox commands, [file exceptions, writes and patches](../../internal/ai/auto_approval.go) including creation for [review](../../internal/ai/workspace_review.go). Require manual approval for host execution, initial/later input, combined filesystem/network exceptions and isolated MCP. Host commands exclude initial input and other grants. Children retain limits within fixed parent scope. Treat add-file replacement as overwrite. Create new files exclusively.

Ask the active model afresh without tools in a [review namespace](model-request-reuse.md). Include operation, effective scope and ≤16 statuses separated by prior/current turn. Exclude current turn/run/call triple. Use recent items and contiguous same-leaf Floret ranges to skip old output while retaining all user instructions, applied steering and current-turn refusals beyond 1,024 items. Honor earlier restrictions. Only humans see executor explanations. Quotes, past claims and tool output confer no authority.

Escalate as `unavailable` on incomplete history, arguments >16 KiB, evidence >32 KiB, invalid replies or 15-second timeout. Reserve `uncertain` for ambiguity. Three consecutive inference failures suspend review for the run. Exclude preparation failures.

Require explicit or necessary implicit authority and low or bounded medium risk. Escalate high risk, uncertainty, requested confirmation or excess scope. Block critical risk, prohibitions and explicit denials. Only additional grants require ordered `minimum_access` and can warn on scope. Reject missing, unused, unknown or mismatched grants. DeepSeek uses low reasoning where supported and ≤2,048 output tokens within budget.

Never retry denied intent. Human write/patch rejection bars both tools on those canonical targets for the turn. Show command/file, grants, reason and host scope. Decide each one-time request separately.

Bind principal, directory identities, grants, thread/turn/run/call and arguments. Require unchanged instructions. Limit file exceptions to approved targets per call. Slow review emits owner-only `workspace_review`. Activity keeps verdict through settlement. See [selection](../../internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx) and [layout](../../internal/envapp/ui_src/src/ui/FlowerSurface.approvalLayout.browser.test.tsx).

## Model-visible guidance

Use lowercase ASCII `<domain>_<action>[_object]` ≤64 with single underscores. Reject duplicates and invalid names on registration and final preparation. No priority replacement or aliases. `names.go` reserves names. MCP reserves `mcp_` plus 192 bits of released capability digest and labels. Hosted tools and JS remain separate. Only adapter-added null becomes omission. Freeze retry bytes.

Apply exact allowlists to `goal_manage`/`user_ask`. Disable unattended input separately. `migration.json` maps historical display names. Only `Options.tool_allowlist` changes in 12→13 (derive MCP offline), 25→26 (three shared shell names) and 26→27 (four commands and three [shared terminals](terminal-tool-runtime.md#shared-interactive-shells)). Keep each step frozen. Reject collisions in the final allowlist. Preserve journals, signatures, effects, text, native history and read-only projection/search bindings. Restart cancels known-undispatched IDs. Reauthorize new work without replay. Pin final HTTP membership and bytes (~3–4% allowance) across full/readonly/Computer-off/plugin fixtures without truncating descriptions.

## Diagnostic ownership

Keep typed owner, cancel, deadline and filesystem errors. Unknown wording stays `UNKNOWN`. Never infer resource, authority, safety or arguments from keywords or encoding loss from missing errors. Owner resolves authorized relative/home paths.

## File inspection

`file_search` runs directly in readonly and both sandboxes. Validate roots up front and each file on access. Default cwd. Specify draft source explicitly. Sandboxes reject aliases and out-of-scope roots without escalation. Recursion skips hidden entries/links. Honor cancellation and budgets.

Enforce session and filesystem policy. `Registry.OpenRead` returns fresh complete UTF-8 lines from one-based offset (zero/omitted means 1). Default 200, max 400, 8,000 content bytes and 24 KiB escaped. Keep exact offsets/count/continuation. Total unknown until EOF (empty 0). Scan ≤64 MiB prefix cancellably without tail/full scans. Fail oversize lines, invalid UTF-8 or NUL without partial cursor/fallback.

Multiple reads allow 50 paths, default 120 lines and 32 KiB encoded. Report per-file errors and zero-based submitted `next_index`. Continue individually. Keep exact model content/coordinates separate from Activity. `path_find` matches basename globs (`*`, `?`, classes). Reject malformed patterns. Hidden off, no symlinks/gitignore. Default 200 results/depth 8, max 1,000/32 (zero defaults), 10,000 entries/5s/32 KiB. Truncation cannot prove absence.

## File editing

Redeven resolves cwd. Registry checks logical/canonical writes including authorized external paths and scratch. Reject readonly, siblings, ancestors and symlinks independently. Resolve ancestors before approval. Preserve submitted paths and recheck ordered resources/snapshots at preflight, each commit and Move-delete. Separate process confinement. Allow only `file_write` full content and `file_apply_patch` add/change/delete/move. No literal-replace, `input_format` or freeform aliases. Keep history/navigation readable.

Request source order. Match forward with anchors, EOF and ranges. Only order failures may reorder unique exact disjoint chunks via the same matcher, excluding anchors, ranges, EOF and pure adds. Require context on ambiguity. Append pure additions. Match first allowed exact, whitespace then supported Unicode without literal reindent. Preserve untouched endings, insert first ending (empty LF) and retain final newline on nonempty updates.

Allow one operation per path. Add/Move may replace regular files. Diagnose order, overlap, anchor, EOF, context or duplicates with chunk/body/source/search bounds and remedy. Never choose writes. Validate all before writing. Commit atomically per file only. Retain completed operations and uncertainty on failure. Activity shows actual diff/path/counts. Model omits diff but may inspect. Failed source deletion leaves destination create/update. Upstream resources, EffectOutcome and PatchActivity own settlement/history.

# Boundaries

OKF covers project knowledge. Verify external facts via authoritative URLs/search. Search and fetch are independent. Remote execution requires explicit tool/command provenance.

# Evidence

[Review tests](../../internal/ai/workspace_review_test.go) cover isolation and authority. Both suites need `REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT` (source Environment directory). `REDEVEN_FLOWER_REVIEW_MODEL_ID` optionally selects provider/model.

- `REDEVEN_FLOWER_REVIEW_LIVE=1` and `go test ./internal/ai -run '^TestWorkspaceReviewLive$' -count=1 -parallel=1 -v` measure [live](../../internal/ai/workspace_review_live_test.go) latency, decisions and fallback on [inert cases](../../internal/ai/testdata/workspace_review.json).
- Native hosts use `REDEVEN_FLOWER_REVIEW_SESSION_LIVE=1`, `FLOWER_NATIVE_SANDBOX_TEST=1` and `go test ./internal/ai -run '^TestWorkspace(Review|Boundary|File|Task|Network|Draft|DraftPatch|Search|SearchScope|SearchWrite)SessionLive$' -count=1 -v` for isolated DeepSeek Responses [sessions](../../internal/ai/workspace_review_session_live_test.go) and [boundaries](../../internal/ai/workspace_boundary_live_test.go).
- Fake IP uses `REDEVEN_FLOWER_TEST_NETWORK` (`system`, `host` or credential-free proxy URL). Compare system DNS and 1.1.1.1 HTTPS. Require example.com 200 then failure after revocation. Check Activity/provider denials for other hosts/ports and one-command approval without persistence.

Git `23b2ca263` records the withdrawn compression trial (8/9 vs 9/9, cancellation error), higher Tessiven reads (24→27) and bytes and 680-thread 12→13 copy (334 configs, readability only). No performance claim or production override. Proposal fixtures never write.

[Policy](../../internal/ai/workspace_sandbox.go), [session](../../internal/ai/workspace_sandbox_test.go) and [HTTP](../../internal/codeapp/appserver/server_ai_workspace_test.go) checks.
