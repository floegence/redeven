---
type: AI Tool Contract
title: AI tool permissions and dispatch
tags: [ai, tools, permissions, dispatch]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Product owns visibility/policy/prompts/approval; Floret owns neutral invocation and bounded correction. Typed input validation precedes resource resolution/authorization. Business,permission and storage errors never imply safe replay. File tools share current scope; retired Todo remains readable but unavailable and Goals retain their owner.

# Contract

Validate conditional inputs/media MIME,size,digest without tool-state bytes;no raw/status/name-only affordances. Projector failures remain contract errors,typed correction uses published paired feedback/[child validation](subagent-runtime.md).

## Model-visible guidance

Names lowercase ASCII <domain>_<action>[_object],single underscores,max64. Reject duplicates/invalid at registration/final preparation,no priority replacement/aliases. migration.json maps only released spellings,names.go reserves new names;MCP reserves mcp_ plus192bits released capability digest and labels. All layers share names,hosted tools/JS separate. Only adapter-added schema null becomes omission;frozen retries preserve bytes.

Floret goal_manage/user_ask obey exact allowlists,unattended input separately off. Schema12→13 migrates only Options.tool_allowlist,derives MCP without live config;journals/signatures/effects/user text/native history unchanged. Read-only historical projection/search bindings retained. Restart cancels known-undispatched original IDs,new work reauthorizes,never replay. Budget tests pin final HTTP membership/bytes(~3–4% allowance),no truncated descriptions;full/readonly/Computer-off/plugin fixtures include attachments/control/Goal,unconfigured search/MCP,three default Computer tools.

## Diagnostic ownership

Keep typed owner/cancel/deadline/filesystem,unknown wording UNKNOWN. No keyword-derived resource/authority/safety/arguments;missing error is not encoding loss. Owner resolves authorized relative/home paths. Removing heuristics proves no quality gain.

## File inspection

file_read/many/path_find read-only across modes with session/filesystem policy;file_search readonly-only. Registry.OpenRead supplies complete UTF8 lines:offset1based,0/omitted=1,default200/max400,8000content bytes/24KiB escaped. Exact offsets/count/continuation,total unknown until EOF(empty0). No tail/full-file scan;prefix cap64MiB,cancellable. Oversize line/invalidUTF8/NUL fails without partial cursor/fallback;fresh bytes each call. Many:max50paths/default120lines/32KiB encoded,per-file errors,next_index submitted0based,individual continuation via read. Model retains exact executor content/coordinates,Activity separate. Find basename glob(*,?,classes),reject malformed,hidden off,no symlink/gitignore;default200/max1000results,depth8/max32(0default),10000entries/5s/32KiB. Truncation cannot prove absence.

## File editing

Product resolves cwd,registry enforces logical/canonical write including authorized external/scratch. Reject readonly/sibling/ancestor/symlink independently;resolve existing/new ancestors before approval. Preserve submitted paths,ordered canonical resources/snapshots recheck preflight/every commit/Move-delete;not OS sandbox/TOCTOU elimination. Only file_write full content/file_apply_patch add/change/delete/move,no literal-replace/input_format/freeform alias;history/navigation readable.

Forward anchors/EOF/ranges;only order failures may reorder unique exact nonoverlapping chunks without anchors/ranges/EOF/pure-add through same matcher. Ambiguity requires context,providers request source order,pure add appends. Preserve untouched endings,insert first ending(emptyLF),nonempty update retains final newline. Match exact→whitespace→supportedUnicode at first allowed,no literal reindent. Add/Move may replace regular files,one op/path. Diagnostics retain order/overlap/anchor/EOF/context/duplicate,chunk/body/source/search bounds/remedy,never choose writes. Validate all before write,check snapshot per commit;validation no effects,failure retains completed operations/uncertainty. Actual Activity diff/path/counts,model may inspect but omits diff. Destination success/source-delete failure=create/update,not rename. Atomic per-file,not patch/Move. Upstream resources/EffectOutcome/PatchActivity own settlement/history.

# Boundaries

OKF is project knowledge,not current internet;external facts need authoritative URLs/search. Search/fetch independent,known URL no search inference. Remote execution needs explicit tool/command provenance,not thread context.

# Evidence

File-window/Service/patch/scope/naming/history tests cover final provider wire,correction,partial writes,restart/Fork/Retry;proposal fixtures never write. November8 smaller37-toolJSON candidate8/9 vs baseline9/9 retained cancellation error;child compression withdrawn,no quality/token/latency claim. Tessiven reads24→27 increased bytes.680-thread schema12→13 public-API copy retained334configs;source not upgraded and original timeout admitted execution before repair,so readability not byte-preservation evidence. Git retains counts/identities;qualification profile override grants no production behavior.
