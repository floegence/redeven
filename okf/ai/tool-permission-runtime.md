---
type: AI Tool Contract
title: AI tool permissions and dispatch
tags: [ai, tools, permissions, dispatch]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Product owns visibility/policy/prompts/approval; Floret owns neutral invocation and bounded correction. Typed input validation precedes resource resolution/authorization. Business,permission and storage errors never imply safe replay. File tools share current scope; retired Todo remains readable but unavailable and Goals retain their owner.

# Contract

Validate conditional inputs/media MIME,size,digest without tool-state bytes;no raw/status/name-only affordances. Projector failures remain contract errors,typed correction uses published paired feedback/[child validation](subagent-runtime.md).

## Workspace access

`workspace` is an explicit thread permission. The default remains `approval_required`. Schema 22 adds the new value to execution authority while preserving prior admissions and frozen configuration. Floret retains the existing interaction and effect lifecycle. Redeven owns filesystem and process policy.

The effective directory is the bound working directory or thread scratch. Narrow the current filesystem registry to this scope, thread scratch and explicitly granted directories. Apply configured read-only roots and protect root-level private files and repository metadata. Reject aliases, runtime state, home and broad system directories as grants. File operations resolve logical and physical targets and pin parent directories during access. Model facts disclose active roots and network scope. Tool exposure excludes unconfined host integrations and provider-hosted tools. [Terminal](terminal-tool-runtime.md) and [MCP](mcp-runtime.md) describe execution boundaries.

Desktop and Env App expose `GET` and `PATCH` on `threads/{id}/workspace-access` for an interactive parent with full session permission. Add, remove or clear scoped read, write and exact DNS host/port grants. Runtime memory binds grants to endpoint, namespace, user, channel, thread and working directory. Changing mode, deleting the conversation or restarting discards grants. History, fork and retry never confer access. A command keeps its launch scope. Changed authority blocks further input. Users can inspect and terminate a running command.

Permission choices show icons, names and the current selection. Desktop hover and keyboard navigation reveal a tooltip. On mobile, the list replaces the controls inside More. Back restores the controls. A long press shows the description in the same panel and never selects a mode on release. On an existing workspace thread, the gear in the permission popup opens access settings without changing the permission mode. Show isolation and network scope from the live response. Picking a directory only fills the field. The user adds a grant explicitly and can revoke individual grants or clear the list. Read and write share a path field. Switching to a host and port clears that field. A failed status read offers a fresh read. A failed change never triggers automatic resubmission.

After deterministic checks and the sandbox probe, Flower can [review](../../internal/ai/workspace_review.go) an interactive parent’s one-command directory or CONNECT request before Floret creates an approval. Host execution, initial stdin, combined extra filesystem and network authority, and MCP retain manual consent. Review uses the active model and gateway with a fresh prompt scope, a dedicated system instruction, complete current-turn user text and applied steering, the proposed operation and effective scope. The executor’s description and access reason stay in the manual approval flow. Quoted instructions, prior claims and tool output confer no authority. Review has no tools, provider continuation or conversation of its own. A [review-only cache namespace](model-request-reuse.md) permits prefix reuse independently of the fresh request identity. Each decision applies only to the proposed invocation. A literal target nested below a child of a requested directory downgrades a model allow to human review. This conservative check cannot grant access.

The reviewer checks explicit prohibitions first, then intent and effects, then the minimum additional access. Only clearly supported, low-risk operations with matching grants qualify. Unclear effects, extra grants, requested confirmation and high-impact actions require a person. Missing or truncated intent, unavailable inference, a 15-second timeout, invalid output and `ask` use Floret’s existing interaction. `deny` reports that execution never started.

Before either review or manual consent, Flower binds a one-command sandbox exception to the principal, working directory, directory identities and effective grants. The binding is consumed once for the exact thread, turn, run, call and argument hash. Launch rechecks the live workspace permission and scope. Only a model `allow` can skip confirmation and it also requires unchanged user instructions. Replacing a directory while waiting invalidates the approval even if its path still matches. Slow reviews publish a transient `workspace_review` hint on the owner’s `thread.batch`. The canonical Activity shows automatic approval only for a started command and keeps it through terminal settlement.

Manual one-command requests show the command and every directory or network grant. The title hint contains the reason, working directory and scope. The primary host action explicitly authorizes one execution on the host. The temporary grants heading explains their lifetime on demand. When an approval queue includes a workspace exception, the composer offers individual decisions only. [Browser coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx) exercises permission selection and temporary grants. [Approval layouts](../../internal/envapp/ui_src/src/ui/FlowerSurface.approvalLayout.browser.test.tsx) cover command scope and host decisions.

## Model-visible guidance

Names lowercase ASCII <domain>_<action>[_object],single underscores,max64. Reject duplicates/invalid at registration/final preparation,no priority replacement/aliases. migration.json maps only released spellings,names.go reserves new names;MCP reserves mcp_ plus192bits released capability digest and labels. All layers share names,hosted tools/JS separate. Only adapter-added schema null becomes omission;frozen retries preserve bytes.

Floret goal_manage/user_ask obey exact allowlists,unattended input separately off. Schema12→13 migrates only Options.tool_allowlist,derives MCP without live config;journals/signatures/effects/user text/native history unchanged. Read-only historical projection/search bindings retained. Restart cancels known-undispatched original IDs,new work reauthorizes,never replay. Budget tests pin final HTTP membership/bytes(~3–4% allowance),no truncated descriptions;full/readonly/Computer-off/plugin fixtures include attachments/control/Goal,unconfigured search/MCP,three default Computer tools.

## Diagnostic ownership

Keep typed owner/cancel/deadline/filesystem,unknown wording UNKNOWN. No keyword-derived resource/authority/safety/arguments;missing error is not encoding loss. Owner resolves authorized relative/home paths. Removing heuristics proves no quality gain.

## File inspection

file_read/many/path_find read-only across modes with session/filesystem policy;file_search readonly-only. Registry.OpenRead supplies complete UTF8 lines:offset1based,0/omitted=1,default200/max400,8000content bytes/24KiB escaped. Exact offsets/count/continuation,total unknown until EOF(empty0). No tail/full-file scan;prefix cap64MiB,cancellable. Oversize line/invalidUTF8/NUL fails without partial cursor/fallback;fresh bytes each call. Many:max50paths/default120lines/32KiB encoded,per-file errors,next_index submitted0based,individual continuation via read. Model retains exact executor content/coordinates,Activity separate. Find basename glob(*,?,classes),reject malformed,hidden off,no symlink/gitignore;default200/max1000results,depth8/max32(0default),10000entries/5s/32KiB. Truncation cannot prove absence.

## File editing

Product resolves cwd,registry enforces logical/canonical write including authorized external/scratch. Reject readonly/sibling/ancestor/symlink independently;resolve existing/new ancestors before approval. Preserve submitted paths,ordered canonical resources/snapshots recheck preflight/every commit/Move-delete. Process confinement is a separate control. Only file_write full content/file_apply_patch add/change/delete/move,no literal-replace/input_format/freeform alias;history/navigation readable.

Forward anchors/EOF/ranges;only order failures may reorder unique exact nonoverlapping chunks without anchors/ranges/EOF/pure-add through same matcher. Ambiguity requires context,providers request source order,pure add appends. Preserve untouched endings,insert first ending(emptyLF),nonempty update retains final newline. Match exact→whitespace→supportedUnicode at first allowed,no literal reindent. Add/Move may replace regular files,one op/path. Diagnostics retain order/overlap/anchor/EOF/context/duplicate,chunk/body/source/search bounds/remedy,never choose writes. Validate all before write,check snapshot per commit;validation no effects,failure retains completed operations/uncertainty. Actual Activity diff/path/counts,model may inspect but omits diff. Destination success/source-delete failure=create/update,not rename. Atomic per-file,not patch/Move. Upstream resources/EffectOutcome/PatchActivity own settlement/history.

# Boundaries

OKF is project knowledge,not current internet;external facts need authoritative URLs/search. Search/fetch independent,known URL no search inference. Remote execution needs explicit tool/command provenance,not thread context.

# Evidence

[Review tests](../../internal/ai/workspace_review_test.go) cover request isolation, cancellation and authority changes. The opt-in [live qualification](../../internal/ai/workspace_review_live_test.go) uses the configured model on [synthetic cases](../../internal/ai/testdata/workspace_review.json) without running commands. It records latency and separates explicit decisions from fallback. Set `REDEVEN_FLOWER_REVIEW_LIVE=1` and `REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT` to the source environment directory for `go test ./internal/ai -run '^TestWorkspaceReviewLive$' -count=1 -parallel=1 -v`.

The [live session test](../../internal/ai/workspace_review_session_live_test.go) uses the current DeepSeek Responses profile and an isolated Flower service. Set the same source root, `REDEVEN_FLOWER_REVIEW_SESSION_LIVE=1` and `FLOWER_NATIVE_SANDBOX_TEST=1` for `go test ./internal/ai -run '^TestWorkspaceReviewSessionLive$' -count=1 -v` on a native sandbox host. It checks generated commands, manual decisions through the approval API, session grant revocation, stale approvals, untrusted reports and actual filesystem effects. One case interrupts a real review response to check manual fallback.

File-window/Service/patch/scope/naming/history tests cover final provider wire,correction,partial writes,restart/Fork/Retry;proposal fixtures never write. November8 smaller37-toolJSON candidate8/9 vs baseline9/9 retained cancellation error;child compression withdrawn,no quality/token/latency claim. Tessiven reads24→27 increased bytes.680-thread schema12→13 public-API copy retained334configs;source not upgraded and original timeout admitted execution before repair,so readability not byte-preservation evidence. Git retains counts/identities;qualification profile override grants no production behavior.

[Workspace policy](../../internal/ai/workspace_sandbox.go), [conversation and input checks](../../internal/ai/workspace_sandbox_test.go) and [HTTP boundary](../../internal/codeapp/appserver/server_ai_workspace_test.go) cover scope, approval, expiry and identity.
