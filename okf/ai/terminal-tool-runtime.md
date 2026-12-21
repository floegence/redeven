---
type: AI Tool Contract
title: AI terminal tool runtime
tags: [ai, terminal, tools, runtime]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Redeven owns PTYs and bounded output. Floret v7 owns canonical tool calls, interactions, effect attempts, results and Activity. [Thread scratch](flower-task-files.md) sets child-only `FLOWER_SCRATCH_DIR` without changing project cwd or OS temp conventions.

# Contract

Use `builtin.terminal` by `process_id` for ordinary commands (including interactive ones), `builtin.floeterm` by `terminal_ref` for visible shared shells. Never substitute shells or commands. [Schema 26](tool-permission-runtime.md#model-visible-guidance) migrates allowlists once. The three legacy names are display-only.

## Shared interactive shells

Open a visible shell with `floeterm_create_session`, read its frame or authorized history with `floeterm_observe_screen` and send one intent via `floeterm_send_input`. Floeterm owns PTY, parsing, sequence and geometry. Tools never attach or resize. Start at 80×24 and retain size on detach. Require Runtime, model source and authorization even offline. The shell outlives the turn.

Desktop Quit closes windows and model bridges. Only Runtime-local sources can continue without a bridge. Never switch models or transfer credentials on exit.

Live Cloud Env App channels with RWX may submit idle workspace turns via composer. Preserve retry intent. Deny cross-endpoint active steering. After disconnect, only model calls and authorized shared-shell observation/input may continue until the last share closes. A new channel may take over, return or stop sharing without transferring authority. Reconnecting owners need current RWX and matching workspace/turn to inspect their confirmed records.

In-memory access ends at login or identity expiry, or after 12 hours. Revoke on logout, reduced membership, control disconnect, binding change, turn end or shutdown. Recheck local policy and known Cloud state per use. Offline grants lack continuous Region membership updates. Platform model entitlement is separate.

The authenticated interactive [Env App](../ui/flower-terminal-activity.md#shared-shell-controls) grants access per personal owner, project, thread and turn. Idle steering preserves admission, active steering the execution principal. Identity, refs and context confer no authority. Existing shells require explicit sharing without scrollback. Read-only permits observation. Approval-required asks separately for creation and exact input. Exclude Workspace mode, automatic approval, delegated children and automation. Project shells need an existing group and authorized directory.

Idle submission binds the terminal, project and input choice to request identity. Reserve the instance in memory, bind the turn during preparation and admit at first provider snapshot. Honor pending stops. Handoffs rotate grant revision. No receipt restores lost authority or a changed target.

Registered group agents permit observation only. Exclude container exec and other program sessions. Authorized users can type throughout sharing. [User edits](../../internal/ai/shared_terminal_cooperation.go), including preedit and silent input, invalidate pending writes. Report `user_input` without an input reference. Other terminals proceed. After Enter or interrupt, require an authenticated shell prompt with no intervening edit, or explicit release for the same controller and edit revision.

Floeterm verifies application, frame and input revision at write. Only a complete live observation without omitted graphics grants one attempt. A timeout implies no completion. Success confirms PTY delivery only. Never replay uncertain input. Stop revokes both capabilities. Historical results grant nothing.

Explicit [takeover](../../internal/ai/shared_terminal_handoff.go) holds the Floret turn once per keyboard. Serialize take and return per thread. Invalidate pending reads and references across siblings, preserving viewers, controllers and shells. Floret owns settlement, interactions and wakeup. After the last release and pending questions, report changes and observe anew.

Floeterm checks controller and application under lock. A vacant controller permits exact-wait return. Read-only retains user control. Waits last 30 minutes unless extended. Expiry, lost authority or pause failure revoke grants and request cancellation. Shutdown ends holds.

Stop or exit releases only its hold, even during pause. Report the latest change per terminal this turn (up to 128) as `closed`, `sharing_stopped` or `shared_again`. Hide exits after Stop. Regrant excludes history. Refresh via Floret pause and release, preserving questions, approvals and other holds. The model chooses within remaining authority. Never infer outcomes or substitute targets.

## Command tools

Bind PTYs to Floret execution/effect identity. `terminal_exec` waits 5 seconds for omitted/zero `yield_ms`, at most 30 for positive values. Yield returns a live ID. Disclose the 30-minute lifetime.

Separate invocation success, running/exited/unconfirmed `status`, `exit_code` and output coverage. Foreground paging failures preserve confirmed cleanup/exit. Report unavailable output without substitution or replay. Reads report independent errors.

Prefer [file tools](tool-permission-runtime.md#file-inspection) for text, rules and discovery, shell for pipelines/special formats, managed discover/select/exec for previews. Guidance grants no access.

Prefer `cwd`. Resolve `workdir` equivalently, including symlinks. Run cwd anchors relative paths and defaults if both empty. Reject conflicting directories before admission with `INVALID_PATH`, `reason=conflicting_working_directories` and `process_started=false`.

On macOS/Linux one worker observes exit without reaping (pinning PID), kills the group, retires numeric signaling, checks survivors within 2 seconds, then reaps/drains. Preserve shell exit. Only confirmed Stop means cancellation. Use for Terminate, Stop, input failure, initial-wait cancellation, expiry and shutdown. Unconfirmed cleanup retains admission and reports runtime error. Settlement stops watchdog. Track foreground by ID. Backgrounding/nohup retain ownership. Group/session escape is unsupported. Independent services need managed lifecycle. Names, CPU and age prove nothing.

`terminal_read` waits ≤60 seconds after `after_seq` until output/exit. Normal expiry reports `wait_expired`/`wait_ms` and retains cursor/ID. Reserve `timed_out` for command timeout. Continue with `last_seq` without sleeps/restarts. Floret BoundedWait alone measures handler time and repeat limits, including immediate, failed, canceled or early reads and adjacent effects.

Confirm read cancellation after observation returns, preserving process and cursor. Execution and bounded `terminal_write` stdin retain uncertain-effect rules. Terminate awaits group reap/drain. Thread Stop owns cleanup. Model sees output, status, cursor, wait and exit without duplicating command, cwd or timing. Browser excludes local paths, stdin, proofs and effect internals.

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

- Build Env App. Run `REDEVEN_CLOUD_TERMINAL_ACCEPTANCE=1 go test -tags floeterm_native -count=1 -timeout 180s ./internal/agent -run '^TestCloudSharedTerminalClientExit$'` via project runner. [Cloud exit](../../internal/agent/shared_terminal_cloud_test.go) reopens two closed shells in fresh Chromium over encrypted channels. Reverse wait resolution must wake once.
- Add `REDEVEN_TERMINAL_STREAM_STRESS=1` to Cloud exit or [Desktop Quit](../../desktop/scripts/check-shared-terminal-quit.mjs) for [four panes](../../internal/envapp/ui_src/scripts/terminalStreamStability.mjs). Run two interactive `top` monitors, a 30 Hz Python 3 redraw and Redi streaming. Check frames, geometry, draft and keyboard through divider changes and recovery.
- [Shared PTY](../../internal/ai/shared_terminal_integration_test.go), [passive completion](../../internal/ai/terminal_delivery_integration_test.go), [provider reads](../../internal/ai/tool_evidence_integration_test.go) and [retention](../../internal/ai/terminal_output_retention_test.go). Outside push `FLORET_OUTPUT_QUALIFICATION=1` raises PTY size from 2 to 50 MiB.
- [cwd](../../internal/ai/local_tool_feedback_test.go) and [Service](../../internal/ai/local_tool_feedback_integration_test.go) verify pre-effect correction without replay. See `redeven:internal/ai/floret_effect_authorization.go`, [wait limits](../../internal/ai/terminal_wait_floret_integration_test.go) and [cleanup](../../internal/ai/terminal_process_cleanup_unix_test.go).
- [Native checks](../../internal/sandbox/policy_test.go) require isolation and `FLOWER_NATIVE_SANDBOX_TEST=1`. Optional `FLOWER_PUBLIC_CONNECT_TEST=1` needs public DNS and `example.com:443`.
