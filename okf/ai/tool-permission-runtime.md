---
type: AI Tool Contract
title: AI tool permissions and dispatch
tags: [ai, tools, permissions, dispatch]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Product owns visibility/policy/prompts/approval; Floret owns neutral invocation and bounded correction. Typed input validation precedes resource resolution/authorization. Business,permission and storage errors never imply safe replay. File tools share current scope; retired Todo remains readable but unavailable and Goals retain their owner.

# Contract

Validate conditional inputs/media MIME,size,digest without tool-state bytes;no raw/status/name-only affordances. Projector failures remain contract errors,typed correction uses published paired feedback/[child validation](subagent-runtime.md).

## Workspace access

Modes are `readonly`, `approval_required` (default), `workspace`, `auto_approval` and `full_access`. Product schema 25 adds Auto approval to execution authority. Preserve historical admissions and frozen settings. Existing workspace settings select fixed isolation. Floret owns invocation and approval, Redeven modes and limits.

Both sandboxes restrict the registry to bound cwd, private scratch and configured directories. An active [app draft](flower-plugin-generation.md) also includes its authenticated source directory. Protect read-only roots, private files and repository metadata. Reject aliases, app state, home and broad system roots. Disclose effective roots and network scope to the model. Exclude unconfined integrations and hosted tools. See [native isolation](terminal-tool-runtime.md).

Only users change `workspace` access. Hide one-time grants, host execution and [MCP](mcp-runtime.md). Reject stale exceptions at preparation and execution. Blocked file operations offer settings or mode change without replay.

Desktop and Env App `GET`/`PATCH` `threads/{id}/workspace-access` require a full-permission interactive parent. Add, remove or clear read/write roots and exact CONNECT targets. Bind grants to endpoint, namespace, user, channel, thread and cwd. Expire on mode change, deletion or restart. Fork/Retry inherit none. [Transitions](../../internal/ai/workspace_transition.go) serialize changes with effects and expire pending decisions. Incompatible commands block sandbox entry or revocation until explicit `stop_incompatible_processes` confirmation and verified group exit.

Preview modes on hover/focus or mobile long press in More. Auto approval applies immediately to conversations or defaults. Selected sandbox gear opens live settings. Picker fills path for explicit addition. Network view clears path. Refresh failed reads. Failed changes need a fresh decision.

### Auto approval

Only `auto_approval` routes interactive parents' sandbox commands, [file exceptions, writes and patches](../../internal/ai/auto_approval.go) including in-scope creation to [review](../../internal/ai/workspace_review.go). Require human approval for host execution, initial/follow-up input, combined filesystem/network exceptions and isolated MCP. Host commands exclude initial input and other grants. Children retain their limits inside fixed parent scope. Review replacement by add-file as overwrite. Publish new files exclusively against concurrent creation.

Give the active model a fresh tool-free request in a [review namespace](model-request-reuse.md) with canonical user instructions, applied steering, operation, effective scope and bounded tool status. Read recent items and use contiguous Floret ranges at the same leaf to skip older output. Retrieve all user instructions, applied steering and current-turn refusals even beyond 1,024 items. Keep up to 16 tool statuses, separating prior and current turns and excluding this call by turn/run/call. Honor earlier restrictions within scope. Reserve executor explanations for people. Quotes, historical claims and tool output confer no authority. Incomplete history, arguments over 16 KiB, evidence over 32 KiB, invalid replies and 15-second timeouts require manual review as `unavailable`. Reserve `uncertain` for genuine ambiguity. Three consecutive inference failures suspend automatic decisions for the run. Preparation failures do not count.

Require explicit or necessary implicit authorization and low or bounded medium risk. Escalate high risk, uncertainty, requested confirmation or excessive scope. Block critical risk, forbidden actions and explicit denials. Only additional grants require `minimum_access` in target order and can trigger a scope warning. Reject missing, unused, unknown or mismatched grants. DeepSeek uses low reasoning where supported and at most 2,048 output tokens within budget.

Block retries of denied operations under identical intent. Human write/patch rejection bars both tools from mutating those canonical targets for the turn. Show command/file, grants, reason and host scope. Decide one-time requests individually.

Bind principal, directory identities, grants, thread, turn, run, call and arguments. Automatic decisions require unchanged instructions. Scope file exceptions to invocation-local approved targets. Slow review emits owner-only `workspace_review`. Original Activity retains automatic verdict through settlement. See [selection](../../internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx) and [approval layouts](../../internal/envapp/ui_src/src/ui/FlowerSurface.approvalLayout.browser.test.tsx).

## Model-visible guidance

Names lowercase ASCII <domain>_<action>[_object],single underscores,max64. Reject duplicates/invalid at registration/final preparation,no priority replacement/aliases. migration.json maps historical spellings for display and versioned migration, names.go reserves new names;MCP reserves mcp_ plus192bits released capability digest and labels. All layers share names,hosted tools/JS separate. Only adapter-added schema null becomes omission;frozen retries preserve bytes.

Floret goal_manage/user_ask obey exact allowlists,unattended input separately off. Schema12→13 migrates only Options.tool_allowlist,derives MCP without live config;journals/signatures/effects/user text/native history unchanged. Schema 25→26 changes only the three [shared terminal](terminal-tool-runtime.md#shared-interactive-shells) names in saved `Options.tool_allowlist`. New requests use exact names with no aliases. Read-only historical projection/search bindings retained. Restart cancels known-undispatched original IDs,new work reauthorizes,never replay. Budget tests pin final HTTP membership/bytes(~3–4% allowance),no truncated descriptions;full/readonly/Computer-off/plugin fixtures include attachments/control/Goal,unconfigured search/MCP,three default Computer tools.

## Diagnostic ownership

Keep typed owner/cancel/deadline/filesystem,unknown wording UNKNOWN. No keyword-derived resource/authority/safety/arguments;missing error is not encoding loss. Owner resolves authorized relative/home paths. Removing heuristics proves no quality gain.

## File inspection

`file_search` runs directly in readonly and both sandbox modes. Validate all roots before scanning and recheck each file. Omitted paths use cwd. Specify draft source explicitly. Sandbox searches reject aliases and out-of-scope roots without requesting access. Recursive scans skip hidden entries and links. Respect cancellation and scan budgets.

File reads and path_find follow session and filesystem policy. Registry.OpenRead supplies complete UTF8 lines:offset1based,0/omitted=1,default200/max400,8000content bytes/24KiB escaped. Exact offsets/count/continuation,total unknown until EOF(empty0). No tail/full-file scan;prefix cap64MiB,cancellable. Oversize line/invalidUTF8/NUL fails without partial cursor/fallback;fresh bytes each call. Many:max50paths/default120lines/32KiB encoded,per-file errors,next_index submitted0based,individual continuation via read. Model retains exact executor content/coordinates,Activity separate. Find basename glob(*,?,classes),reject malformed,hidden off,no symlink/gitignore;default200/max1000results,depth8/max32(0default),10000entries/5s/32KiB. Truncation cannot prove absence.

## File editing

Product resolves cwd,registry enforces logical/canonical write including authorized external/scratch. Reject readonly/sibling/ancestor/symlink independently;resolve existing/new ancestors before approval. Preserve submitted paths,ordered canonical resources/snapshots recheck preflight/every commit/Move-delete. Process confinement is a separate control. Only file_write full content/file_apply_patch add/change/delete/move,no literal-replace/input_format/freeform alias;history/navigation readable.

Forward anchors/EOF/ranges;only order failures may reorder unique exact nonoverlapping chunks without anchors/ranges/EOF/pure-add through same matcher. Ambiguity requires context,providers request source order,pure add appends. Preserve untouched endings,insert first ending(emptyLF),nonempty update retains final newline. Match exact→whitespace→supportedUnicode at first allowed,no literal reindent. Add/Move may replace regular files,one op/path. Diagnostics retain order/overlap/anchor/EOF/context/duplicate,chunk/body/source/search bounds/remedy,never choose writes. Validate all before write,check snapshot per commit;validation no effects,failure retains completed operations/uncertainty. Actual Activity diff/path/counts,model may inspect but omits diff. Destination success/source-delete failure=create/update,not rename. Atomic per-file,not patch/Move. Upstream resources/EffectOutcome/PatchActivity own settlement/history.

# Boundaries

OKF is project knowledge,not current internet;external facts need authoritative URLs/search. Search/fetch independent,known URL no search inference. Remote execution needs explicit tool/command provenance,not thread context.

# Evidence

[Review tests](../../internal/ai/workspace_review_test.go) cover isolation, cancellation and authority changes. For both opt-in suites set `REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT` to source Environment directory and optionally `REDEVEN_FLOWER_REVIEW_MODEL_ID` to a configured provider/model ID.

- `REDEVEN_FLOWER_REVIEW_LIVE=1` and `go test ./internal/ai -run '^TestWorkspaceReviewLive$' -count=1 -parallel=1 -v` measure [live](../../internal/ai/workspace_review_live_test.go) latency, decisions and fallback on [synthetic cases](../../internal/ai/testdata/workspace_review.json) without execution.
- On native sandbox hosts set `REDEVEN_FLOWER_REVIEW_SESSION_LIVE=1` and `FLOWER_NATIVE_SANDBOX_TEST=1`. Run `go test ./internal/ai -run '^TestWorkspace(Review|Boundary|File|Task|Network|Draft|DraftPatch|Search|SearchScope|SearchWrite)SessionLive$' -count=1 -v` for isolated DeepSeek Responses [sessions](../../internal/ai/workspace_review_session_live_test.go) and [boundaries](../../internal/ai/workspace_boundary_live_test.go). Verify scope, effects, consent, expiry, untrusted reports, interruption, revocation, HTTPS and short/long draft search.
- For Fake IP set `REDEVEN_FLOWER_TEST_NETWORK` to `system`, `host` or a credential-free proxy URL. Compare system DNS and 1.1.1.1 HTTPS resolver, require example.com origin 200 then failure after revocation. Verify Activity and provider denial for other hosts/ports and one-command Auto approval without retained access.

File-window/Service/patch/scope/naming/history tests cover final provider wire,correction,partial writes,restart/Fork/Retry;proposal fixtures never write. November8 smaller37-toolJSON candidate8/9 vs baseline9/9 retained cancellation error;child compression withdrawn,no quality/token/latency claim. Tessiven reads24→27 increased bytes.680-thread schema12→13 public-API copy retained334configs;source not upgraded and original timeout admitted execution before repair,so readability not byte-preservation evidence. Git retains counts/identities;qualification profile override grants no production behavior.

[Workspace policy](../../internal/ai/workspace_sandbox.go), [conversation and input checks](../../internal/ai/workspace_sandbox_test.go) and [HTTP boundary](../../internal/codeapp/appserver/server_ai_workspace_test.go) cover scope, approval, expiry and identity.
