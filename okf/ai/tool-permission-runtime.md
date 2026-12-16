---
type: AI Tool Contract
title: AI tool permissions and dispatch
tags: [ai, tools, permissions, dispatch]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Product owns visibility/policy/prompts/approval; Floret owns neutral invocation and bounded correction. Typed input validation precedes resource resolution/authorization. Business,permission and storage errors never imply safe replay. File tools share current scope; retired Todo remains readable but unavailable and Goals retain their owner.

# Contract

Validate conditional inputs/media MIME,size,digest without tool-state bytes;no raw/status/name-only affordances. Projector failures remain contract errors,typed correction uses published paired feedback/[child validation](subagent-runtime.md).

## Workspace access

The permission selector offers `readonly`, `approval_required` (default), `workspace`, `auto_approval` and `full_access`. Product schema 25 adds `auto_approval` to execution authority. Existing workspace settings select the fixed sandbox. Historical admissions and frozen configurations retain their original values. Floret owns the invocation and approval lifecycle. Redeven owns the modes and execution limits.

Both sandbox modes restrict the current registry to the bound working directory, private scratch and configured directories. Preserve read-only roots, private file and repository metadata protections. Reject aliases, application state, home and broad system directories as grants. Model facts disclose effective roots and network scope. Both modes exclude unconfined integrations and hosted tools. [Terminal](terminal-tool-runtime.md) describes native isolation.

In `workspace` only the user can change access. The tool surface omits one-time permissions, host execution and [MCP](mcp-runtime.md). Preparation and execution also reject stale exception requests. A blocked file operation can open access settings or switch modes without replaying the action.

Desktop and Env App expose `GET` and `PATCH` on `threads/{id}/workspace-access` for an interactive parent with full session permission. Add, remove or clear read, write and exact CONNECT destinations. Grants belong to the endpoint, namespace, user, channel, thread and working directory. Mode changes, deletion and restart discard them. Fork and retry confer no access. [Transitions](../../internal/ai/workspace_transition.go) serialize scope changes with effects and expire pending decisions. Incompatible running commands block entry into a sandbox or revocation. Explicit confirmation sets `stop_incompatible_processes`. Completion requires verified process group exit before applying the change.

Desktop hover and keyboard focus show mode descriptions. Mobile long press previews the choice in More. Selecting Auto approval applies it directly in conversations and default permissions. A gear on either selected sandbox mode opens the live access settings. The directory picker fills the field for explicit addition. Switching to network access clears the path. Failed reads offer refresh. A failed change requires a new decision.

### Auto approval

Only `auto_approval` sends an interactive parent’s sandboxed commands, [file exceptions, writes and patches](../../internal/ai/auto_approval.go), including in-scope creation, for [review](../../internal/ai/workspace_review.go). Host execution, initial or follow-up command input, combined extra filesystem and network authority and isolated MCP require manual approval. Host commands exclude initial input and additional grants. Child tools retain their own limits within a sandboxed parent’s fixed scope. An add-file patch replacing an existing destination needs overwrite review. Publish new files exclusively so a concurrent creation cannot become an unreviewed overwrite.

The active model receives a fresh tool-free request with a [review-only cache namespace](model-request-reuse.md), canonical user instructions, applied steering, bounded tool status facts, operation and effective scope. Status facts distinguish earlier turns from this turn and exclude the invocation under review by turn, run and call identity. Earlier restrictions apply within their stated scope. The executor’s explanation is reserved for human review. Quoted instructions, historical claims and tool output confer no authority. Incomplete history, invalid replies and the 15-second timeout require manual review. Three consecutive inference failures suspend further automatic decisions for that run.

Only explicit or necessary implicit authorization and low or bounded medium risk can qualify. High risk, uncertain effects, confirmation requests or excessive scope require a person. Critical risk, forbidden actions and explicit denials block execution. The runtime compares the reported minimum permission for each requested target in order. Missing, unused, unknown or mismatched permissions cannot authorize execution. DeepSeek reviews use low reasoning where supported and at most 2,048 output tokens within the configured budget. A repeated denied operation under the same intent is blocked. After a human rejects a write or patch, the same turn cannot resubmit a mutation to those canonical file targets through either file tool. Human review shows the command or file, grants, reason and host scope. One-time access requires individual decisions.

The binding covers principal, directory identities, effective grants, thread, turn, run, call and arguments. Automatic decisions require unchanged user instructions. Each file exception uses an invocation-local registry with approved targets. Slow reviews publish an owner-only `workspace_review` hint. The original Activity records automatic approval and retains the verdict through terminal settlement. [Selection tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx) and [approval layouts](../../internal/envapp/ui_src/src/ui/FlowerSurface.approvalLayout.browser.test.tsx) exercise user decisions.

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

The [live sessions](../../internal/ai/workspace_review_session_live_test.go) and [boundary checks](../../internal/ai/workspace_boundary_live_test.go) use DeepSeek Responses with an isolated service. Both live suites accept `REDEVEN_FLOWER_REVIEW_MODEL_ID` for a configured provider/model ID. With the same source root, `REDEVEN_FLOWER_REVIEW_SESSION_LIVE=1` and `FLOWER_NATIVE_SANDBOX_TEST=1`, run `go test ./internal/ai -run '^TestWorkspace(Review|Boundary|File|Task|Network)SessionLive$' -count=1 -v` on a native sandbox host. Checks cover real effects, consent, expiry, untrusted reports, interrupted review, revocation and HTTPS scope. For Fake IP qualification, set `REDEVEN_FLOWER_TEST_NETWORK` to `system`, `host` or a credential-free proxy URL. The isolated profile compares system DNS against the HTTPS resolver at 1.1.1.1, checks origin HTTP 200 for example.com, revokes the grant and verifies the next failure. The suite checks denial evidence in Activity and provider input for other hosts and ports, and one-command Auto approval without a retained grant.

File-window/Service/patch/scope/naming/history tests cover final provider wire,correction,partial writes,restart/Fork/Retry;proposal fixtures never write. November8 smaller37-toolJSON candidate8/9 vs baseline9/9 retained cancellation error;child compression withdrawn,no quality/token/latency claim. Tessiven reads24→27 increased bytes.680-thread schema12→13 public-API copy retained334configs;source not upgraded and original timeout admitted execution before repair,so readability not byte-preservation evidence. Git retains counts/identities;qualification profile override grants no production behavior.

[Workspace policy](../../internal/ai/workspace_sandbox.go), [conversation and input checks](../../internal/ai/workspace_sandbox_test.go) and [HTTP boundary](../../internal/codeapp/appserver/server_ai_workspace_test.go) cover scope, approval, expiry and identity.
