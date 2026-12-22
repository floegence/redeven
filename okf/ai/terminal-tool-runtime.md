---
type: AI Tool Contract
title: AI terminal tool runtime
tags: [ai, terminal, tools, runtime]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Redeven owns PTYs and bounded output. Floret v7 owns canonical tool calls, interactions, effect attempts, results and Activity. [Thread scratch](flower-task-files.md) sets child-only `FLOWER_SCRATCH_DIR` without changing project cwd or OS temp conventions.

# Contract

Use `builtin.command` by `process_id` for ordinary commands (including interactive ones), `builtin.shared_terminal` by `terminal_ref` for visible shared shells. Never substitute shells or commands. [Schema 27](tool-permission-runtime.md#model-visible-guidance) migrates allowlists once. Past calls keep their recorded names. Only the four command tools and three shared terminal tools use the new names for dispatch. A snapshot grants no access.

## Shared interactive shells

Open a visible shell with `shared_terminal_create`, read its frame or authorized history with `shared_terminal_observe_screen` and send one intent via `shared_terminal_send_input`. Floeterm owns PTY, parsing, sequence and geometry. Tools never attach or resize. Start at 80×24 and retain size on detach. Require Runtime, model source and authorization even offline. The shell outlives the turn.

Desktop Quit closes windows and model bridges. Runtime-hosted models can continue. Desktop-only models need a live bridge. Keep the original live local login for the exact turn through questions and approvals. Recheck it on admission and retire waiting work on revocation. Never switch models or transfer credentials.

A live RWX Cloud Env App can submit an idle root turn. [Turn authority](../../internal/ai/interactive_turn.go) survives viewer exit and zero shells. A stopped share or exit removes only that resource. The original owner can answer a pending question, approve a single call or cancel an exact execution on a newly verified channel. Keep queues, past decisions and other members' prompts private. Deny active cross-endpoint steering.

[Runtime](../../internal/agent/cloud_turn.go) checks local policy and renews membership through the registered Region connection (41008). Region identifies the originating member and asks Meta to check the binding and permissions. Deploy Meta, Region, then Runtime. Require positive confirmation. Revoke on denial, missed deadline (at most 30 seconds), control loss, logout, binding loss, turn end or shutdown. Login expiry, binding expiry and 12 hours bound execution. Keep grants in memory. Model entitlement remains separate.

The authenticated interactive [Env App](../ui/flower-terminal-activity.md#shared-shell-controls) grants access per personal owner, project, thread and turn. Idle steering preserves admission, active steering the execution principal. Identity, refs and context confer no authority. Existing shells require explicit sharing without scrollback. Read-only permits observation. Approval-required asks separately for creation and exact input. Exclude Workspace mode, automatic approval, delegated children and automation. Project shells need an existing group and authorized directory.

Idle submission binds terminal, project and requested access to the request identity. Reserve the instance in memory, bind the turn during preparation and admit at first provider snapshot. Honor pending stops. No receipt restores lost authority or a changed target.

A [conversation share](../../internal/ai/shared_terminal_start.go) records consent in memory for one owner, project, thread and live shell instance. Creation or explicit sharing establishes it. On a fresh interactive message, recheck each shell against current permissions and the consent revision before issuing a new turn grant. Carry no input handle, observation or history permission forward. A failed check affects only that shell. Links and old messages never recreate consent. Retry, fork, automation and resume cannot inherit it. Stop, transfer, deletion, shell loss and shutdown retire the association. Refuse transfer over active or pending use.

Ordinary shells and registered group agents support shared input. Exclude container exec and other program sessions. People and Redi may type into the same PTY, even mid-line or in full-screen programs. Each input and optional Enter form one write. Output, focus and typing do not revoke access. The model checks the live screen, accounts for concurrent edits and observes effects before acting further. A timeout implies no completion. Success confirms PTY delivery only. Never replay uncertain input.

[Screen projection](../../internal/ai/shared_terminal_screen.go) budgets escaped text before styling. Keep physical rows and cursor coordinates. Use a palette and spans or contiguous RGB values. Report text coverage and style fidelity separately. On overflow prefer the cursor and footer. Hold one frozen frame per grant for exact zero-based row reads with the same tool. Follow `screen_ref` and `next_row` until complete. A fresh observation replaces the review. Only full lossless coverage of a live frame without omitted graphics permits one input attempt. Recheck the sequence on page completion. History, incomplete reads and stale pages cannot authorize input.

Stop or exit revokes access and outstanding references. Report the latest [change](../../internal/ai/shared_terminal_changes.go) per terminal this turn (up to 128) as `closed`, `sharing_stopped` or `shared_again`. Hide exits after Stop. Regrant excludes history. Refresh via Floret pause and release only for access changes, preserving questions, approvals and other holds. Never infer outcomes or substitute targets.

## Command tools

Bind PTYs to Floret execution/effect identity. `command_run` waits 5 seconds for omitted/zero `yield_ms`, at most 30 for positive values. Yield returns a live ID. Disclose the 30-minute lifetime.

Separate invocation success, running/exited/unconfirmed `status`, `exit_code` and output coverage. Foreground paging failures preserve confirmed cleanup/exit. Report unavailable output without substitution or replay. Reads report independent errors.

Prefer [file tools](tool-permission-runtime.md#file-inspection) for text, rules and discovery, shell for pipelines/special formats, managed discover/select/exec for previews. Guidance grants no access.

Prefer `cwd`. Resolve `workdir` equivalently, including symlinks. Run cwd anchors relative paths and defaults if both empty. Reject conflicting directories before admission with `INVALID_PATH`, `reason=conflicting_working_directories` and `process_started=false`.

On macOS/Linux one worker observes exit without reaping (pinning PID), kills the group, retires numeric signaling, checks survivors within 2 seconds, then reaps/drains. Preserve shell exit. Only confirmed Stop means cancellation. Use for Terminate, Stop, input failure, initial-wait cancellation, expiry and shutdown. Unconfirmed cleanup retains admission and reports runtime error. Settlement stops watchdog. Track foreground by ID. Backgrounding/nohup retain ownership. Group/session escape is unsupported. Independent services need managed lifecycle. Names, CPU and age prove nothing.

`command_read_output` waits ≤60 seconds after `after_seq` until output/exit. Normal expiry reports `wait_expired`/`wait_ms` and retains cursor/ID. Reserve `timed_out` for command timeout. Continue with `last_seq` without sleeps/restarts. Floret BoundedWait alone measures handler time and repeat limits, including immediate, failed, canceled or early reads and adjacent effects.

Confirm read cancellation after observation returns, preserving process and cursor. Execution and bounded `command_write_stdin` stdin retain uncertain-effect rules. Terminate awaits group reap/drain. Thread Stop owns cleanup. Model sees output, status, cursor, wait and exit without duplicating command, cwd or timing. Browser excludes local paths, stdin, proofs and effect internals.

Completion Activity previews whole UTF-8 chunks ≤8,000 bytes total without invocation command/cwd. Truncation and watermarks cover displayed bytes only. Seal independently. Log bounded persistence failures immediately and surface at shutdown without replay.

All outcomes passively update original tool/output via `CompleteHostWork` with `Notify: false`. Ordinary preparation includes unobserved completion once. Observe existing processes as needed. Preserve historical continuations.

## Workspace launches

[Sandbox commands](tool-permission-runtime.md#workspace-access) use non-login shell, minimal environment, private HOME/temp scratch and read-only system tools. Require macOS Seatbelt via `sandbox-exec` or Linux amd64/arm64 `/usr/bin/bwrap` with user namespaces, descriptor binds and seccomp. Probe fixed policy before admission. Fail closed without host retry.

Default offline. Authorized `host:port` permits a command-scoped HTTPS CONNECT proxy covering all tunnel data. Linux uses a private namespace bridge. Block direct traffic. Check exact name/port before resolution and public IP before dial.

Host [profile](../../internal/sandbox/network.go) selects transport only. Default system DNS and host routing. Fake IP uses HTTPS resolution only for all-virtual answers (198.18.0.0/15, 2001:2::/48 or configured pools). Explicit DoH skips system lookup. Exact domain filters restrict both. Named resolvers need public bootstrap IPs. [Reject](../../internal/sandbox/resolver.go) mixed, private, reserved or virtual A/AAAA. Dial verified numeric IPs. Client validates TLS.

[Proxies](../../internal/sandbox/egress.go) must honor numeric DoH/origin targets. Use static macOS HTTPS/SOCKS or Linux HTTPS_PROXY / ALL_PROXY. Fail on PAC, discovery or unavailable proxy. Custom HTTP(S) CONNECT/SOCKS5 allow host-only auth via TLS or loopback. [SecretsStore](../../internal/settings/sandbox_network.go) schema 6 atomically saves profile/password/revision and retires tunnels/launch authority. Reserve old listener until process exit. Report network failures to model and Activity without replay.

Interactive Auto approval parents alone request `read_dirs`, `write_dirs` or `connect` with `access_reason`. Redi reviews eligible requests before Floret asks. Separate `host_execution` needs manual per-command approval without input or grants. Both disable later input. Show command, grants and host/duration for host decisions. Hover/focus/tap title for reason, cwd and scope. Label running commands `workspace`, `workspace_once` or `host_once`.

# Boundaries

Floret binds output atomically before dispatch. Append repaired UTF-8 chunks ≤4,000 bytes before eviction. Release process state during I/O. Stop on uncertain append without resend. Drain before master close. Byte counts, repaired SHA-256, seal, completeness, quota and failures stay independent of exit.

Page contiguous whole sequences from `after_seq=0` (model ≤8,000 bytes, UI ≤256,000). Initial/completion overviews show ends and gaps separately. `preview_omitted` acknowledges nothing. Reauthorize endpoint/thread/namespace for UI. Fork pins immutable watermark without control. Restart preserves snapshot readers and streams, sealing interrupted prefixes as unknown without replay or wake.

No authority barriers, admission receipts, recovery handles or projection-cursor waits. Polling refreshes bytes only.

# Evidence

- [Cloud client exit](../../internal/agent/shared_terminal_cloud_test.go) uses the remote Env App, separate encrypted proxy and RPC channels, fresh Chromium launches and real shells. Verify offline commands before and after the last PTY, interleaved input, private and shared exits, reconnect decisions, cross-member denial and cancellation. The local fixture supplies Region acquisition, a controlling worker and scripted model replies. Build Env App first. Run `REDEVEN_CLOUD_TERMINAL_ACCEPTANCE=1 go test -tags floeterm_native -count=1 -timeout 240s ./internal/agent -run '^TestCloudSharedTerminalClientExit$'` with the project runner.
- Add `REDEVEN_TERMINAL_STREAM_STRESS=1` to Cloud exit or [Desktop Quit](../../desktop/scripts/check-shared-terminal-quit.mjs) for [four panes](../../internal/envapp/ui_src/scripts/terminalStreamStability.mjs). Run two interactive `top` monitors, a 30 Hz Python 3 redraw and Redi streaming. Check frames, geometry, draft and keyboard through divider changes and recovery.
- [Shared PTY](../../internal/ai/shared_terminal_integration_test.go), [passive completion](../../internal/ai/command_delivery_integration_test.go), [provider reads](../../internal/ai/tool_evidence_integration_test.go) and [retention](../../internal/ai/command_output_retention_test.go). Outside push `FLORET_OUTPUT_QUALIFICATION=1` raises PTY size from 2 to 50 MiB.
- [cwd](../../internal/ai/local_tool_feedback_test.go) and [Service](../../internal/ai/local_tool_feedback_integration_test.go) verify pre-effect correction without replay. See `redeven:internal/ai/floret_effect_authorization.go`, [wait limits](../../internal/ai/command_wait_floret_integration_test.go) and [cleanup](../../internal/ai/command_process_cleanup_unix_test.go).
- [Native checks](../../internal/sandbox/policy_test.go) require isolation and `FLOWER_NATIVE_SANDBOX_TEST=1`. Optional `FLOWER_PUBLIC_CONNECT_TEST=1` needs public DNS and `example.com:443`.
