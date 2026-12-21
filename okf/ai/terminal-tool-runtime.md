---
type: AI Tool Contract
title: AI terminal tool runtime
tags: [ai, terminal, tools, runtime]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Redeven owns PTYs and bounded output; Floret v7 owns canonical tool calls, interactions, effect attempts, results and Activity. [Task-file placement](flower-task-files.md) supplies thread scratch through the child-only `FLOWER_SCRATCH_DIR` environment variable while preserving project cwd and OS temporary path conventions.

# Contract

Choose by resource. `builtin.terminal` manages ordinary commands by `process_id`, including interactive commands. `builtin.floeterm` targets user-visible shared shells by `terminal_ref`. Never substitute a different shell or a new command for an identified session. The three historical shared spellings are read-only display keys. [Schema 26](tool-permission-runtime.md#model-visible-guidance) migrates product allowlists once.

## Shared interactive shells

Open a visible shell with `floeterm_create_session`, read its frame or authorized history with `floeterm_observe_screen` and send one intent via `floeterm_send_input`. Floeterm owns PTY, parsing, sequence and geometry. Tools never attach or resize. Start at 80×24 and retain size on detach. Require Runtime, model source and authorization even offline. The shell outlives the turn.

Desktop Quit closes windows and model bridges. The local Runtime can continue with its own model source. Desktop-only models need a live bridge. Never switch models or transfer credentials on exit.

A live Cloud Env App channel with RWX can submit an idle workspace turn from the composer. Retries preserve intent. Deny active steering across workspace endpoints. Once sharing starts, only the model and authorized observation and input on shared shells may continue in that turn after disconnect. Closing the last share ends this authority. A new channel can take over, return control or stop sharing but cannot transfer its authority to the old turn. Reconnected owners need current RWX and matching workspace and turn attribution to inspect their own confirmed shared-shell records.

In-memory access ends at login or identity expiry, or after 12 hours. Revoke on logout, reduced membership, control disconnect, binding change, turn end or shutdown. Recheck local policy and known Cloud state per use. Offline grants lack continuous Region membership updates. Platform model entitlement is separate.

The authenticated interactive [Env App](../ui/flower-terminal-activity.md#shared-shell-controls) grants access for one personal owner, project, thread and turn. Idle steering preserves admission; active steering retains the original execution principal. Identity, terminal references and model context cannot authorize a session. Existing shells require explicit sharing and exclude scrollback. Read-only permits observation alone. Approval-required mode asks separately for creation and exact input. Workspace, automatic approval, delegated children and automated runs have no shared shell tools. Project shells require an existing group and an authorized directory.

Idle submission binds the terminal, project and input choice to request identity. Reserve the instance in memory, bind the turn during preparation and admit at first provider snapshot. Honor pending stops. Handoffs rotate grant revision. No receipt restores lost authority or a changed target.

Registered group agents permit observation only. Exclude container exec and other program sessions. Authorized users can type throughout sharing. [User edits](../../internal/ai/shared_terminal_cooperation.go), including preedit and silent input, invalidate pending writes. Report `user_input` without an input reference. Other terminals proceed. After Enter or interrupt, require an authenticated shell prompt with no intervening edit, or explicit release for the same controller and edit revision.

Floeterm verifies application, frame and input revision at write. Only a complete live observation without omitted graphics grants one attempt. A timeout implies no completion. Success confirms PTY delivery only. Never replay uncertain input. Stop revokes both capabilities. Historical results grant nothing.

Explicit [takeover](../../internal/ai/shared_terminal_handoff.go) holds the Floret turn once per keyboard. Serialize take and return per thread. Invalidate pending reads and references across siblings, preserving viewers, controllers and shells. Floret owns settlement, interactions and wakeup. After the last release and pending questions, report changes and observe anew.

Floeterm checks controller and application under lock. A vacant controller permits return for the exact wait. Read-only mode leaves the user in control. Waits last 30 minutes unless extended. Expiry, lost authority or pause failure revokes grants and requests turn cancellation. Runtime shutdown ends holds.

Stop or exit releases only its hold, even during pause. Report the latest change per terminal this turn (up to 128) as `closed`, `sharing_stopped` or `shared_again`. Hide exits after Stop. Regrant excludes history. Refresh via Floret pause and release, preserving questions, approvals and other holds. The model chooses within remaining authority. Never infer outcomes or substitute targets.

## Command tools

Command PTYs bind Floret execution/effect identity. `terminal_exec` waits 5 seconds for omitted/zero `yield_ms`, at most 30 for positive values. Yield returns a live ID. Disclose the 30-minute command lifetime.

Distinguish invocation success, running/exited/unconfirmed `status` and `exit_code`, and output coverage. Foreground exec preserves confirmed cleanup and exit when a page fails. Report unavailable output without cached substitution or replay. Explicit reads report independent errors.

Prefer [file tools](tool-permission-runtime.md#file-inspection) for text, rules and discovery, shell for pipelines/special formats, managed discover/select/exec for previews. Guidance grants no access.

Prefer `cwd`. Equivalent `workdir` must resolve to the same authorized directory including symlinks. Resolve relative paths against run cwd, also the default if both are empty. If both supplied paths conflict, reject before admission with `INVALID_PATH`, `reason=conflicting_working_directories` and `process_started=false`.

On macOS/Linux one exit worker observes exit without reaping, kills the group, retires numeric signaling, checks for remaining members within 2 seconds, then reaps/drains. Unreaped root pins PID. Preserve shell exit through child cleanup. Only confirmed Stop means cancellation. Terminate, Stop, input failure, initial-wait cancellation, lifetime and shutdown use this worker. Unconfirmed cleanup retains admission and reports runtime error. Settlement stops the watchdog. Track foreground by ID. Backgrounding/nohup retain ownership. Escaping PTY group/session is unsupported. Independent services need managed lifecycle. Names, CPU and age prove nothing.

`terminal_read` waits up to 60 seconds after `after_seq`, returning early on output/exit. Normal expiry reports `wait_expired`/`wait_ms` and retains cursor/ID. Reserve `timed_out` for command timeout. Continue with `last_seq` without sleeps/restarts. Floret BoundedWait alone measures handler time and repeat limits. Immediate, failed, canceled or early reads and adjacent effects remain subject to limits.

Read cancellation preserves process and cursor. Confirm cancellation after observation returns. Execution and bounded `terminal_write` stdin retain uncertain-effect rules. Terminate waits for group reap/drain. Thread Stop owns cleanup. Model gets output, status, cursor, wait and exit without canonical command, cwd or timing duplication. Exclude local paths, stdin, proofs and effect internals from browser payloads.

Completion Activity previews whole UTF-8 chunks within 8,000 bytes. Truncation and watermarks cover shown bytes only. Seal full chunks independently. Omit invocation-owned command and cwd. Log bounded persistence failures immediately and surface at shutdown without replay.

All outcomes use `CompleteHostWork` with `Notify: false` to update original tool and output passively. Ordinary preparation includes unobserved completion once. Explicit observation suppresses it. Observe existing process when needed. Preserve historical continuation turns.

## Workspace launches

[Sandbox commands](tool-permission-runtime.md#workspace-access) use non-login shell, minimal environment, private HOME/temp scratch and read-only system tools. Require macOS Seatbelt via `sandbox-exec` or Linux amd64/arm64 `/usr/bin/bwrap` with user namespaces, descriptor binds and seccomp. Probe fixed policy before admission. Fail closed without host retry.

Default offline. An authorized `host:port` permits an HTTPS CONNECT proxy for that command, covering all data in the TCP tunnel. Linux uses a private namespace bridge. Block direct outbound traffic. Check exact name/port before resolution and public IP before dial.

The host [profile](../../internal/sandbox/network.go) selects transport only. Default to system DNS and host routing. Fake IP uses HTTPS resolution only for all-virtual answers (198.18.0.0/15, 2001:2::/48 or configured pools). Explicit DoH skips system lookup for eligible domains. Optional exact domain list restricts both. Named resolvers need public bootstrap IPs. [Check](../../internal/sandbox/resolver.go) A and AAAA, reject mixed, private, reserved or virtual results. Dial verified numeric addresses. Client validates origin TLS.

[Proxies](../../internal/sandbox/egress.go) must honor numeric targets for DoH and origin TCP. System route uses static macOS HTTPS/SOCKS or Linux HTTPS_PROXY / ALL_PROXY. Fail closed on PAC, discovery or unavailable proxy. Custom HTTP CONNECT, HTTPS CONNECT and SOCKS5 allow host-only authentication over TLS or loopback. [SecretsStore](../../internal/settings/sandbox_network.go) schema 6 atomically saves profile, password and revision, retiring tunnels and launch authority while reserving the old listener until process exit. Report network errors to model and Activity without replay.

Only interactive Auto approval parents can request `read_dirs`, `write_dirs` or `connect` with `access_reason`. Separate `host_execution` requires manual approval per command without initial input or other grants. Redi reviews eligible sandbox requests before Floret asks. Both forms disable later input. Show command and grants, plus host and duration for host decisions. Hover, focus or tap operation title for reason, resolved cwd and scope. Mark running commands `workspace`, `workspace_once` or `host_once`.

# Boundaries

Floret binds output atomically before dispatch. Repair UTF-8 and append chunks up to 4,000 bytes before cache eviction. Release process state during I/O. Stop on uncertain append without resend. Drain before master close. Floret owns byte counts, repaired-byte SHA-256, seal, completeness, quota and failures independently of exit.

Page whole contiguous sequences up to 8,000 bytes for model or 256,000 for UI. Initial/completion overviews show ends and omitted middle outside pagination. `preview_omitted` acknowledges nothing. Start at `after_seq=0`. Reauthorize endpoint/thread/namespace before UI reads. Preserve old snapshot readers and new streams on restart. Fork pins immutable watermark without control. Restart seals interrupted prefix with unknown execution, no replay or wake.

No authority barriers, admission receipts, recovery handles or projection-cursor waits. Read polling refreshes bytes only, never retries settlement or dispatch.

# Evidence

- [Cloud client exit](../../internal/agent/shared_terminal_cloud_test.go) uses the remote Env App, separate encrypted proxy and RPC channels, fresh Chromium launches and real shells. It reopens with two closed terminals, resolves their waits in reverse order and verifies a single wakeup. The local fixture supplies Region acquisition, a controlling worker and scripted model replies. Build Env App first. Run `REDEVEN_CLOUD_TERMINAL_ACCEPTANCE=1 go test -tags floeterm_native -count=1 -timeout 180s ./internal/agent -run '^TestCloudSharedTerminalClientExit$'` with the project runner.
- Set `REDEVEN_TERMINAL_STREAM_STRESS=1` for Cloud client exit or [Desktop Quit](../../desktop/scripts/check-shared-terminal-quit.mjs) to add [four-pane streaming](../../internal/envapp/ui_src/scripts/terminalStreamStability.mjs). Requires interactive `top` and Python 3 on the PTY host. Two process monitors, a 30 Hz redraw loop and streamed Redi text run together. The probe samples canvas pixels, exposure, geometry, draft and keyboard routing through both divider axes and completion. Readiness fires on load and recovery. Live previews receive all advancing frames independently.
- [Shared shell integration](../../internal/ai/shared_terminal_integration_test.go) checks the real PTY, provider wire, approval, takeover and revocation.

- [Passive completion](../../internal/ai/terminal_delivery_integration_test.go) covers real PTY success/failure, cancellation, timeout, read, shutdown, large/synchronous output, Activity, restart and follow-up.
- [Provider](../../internal/ai/tool_evidence_integration_test.go) checks running status, invocation, incremental exit and omitted-middle search/read.
- [Retention](../../internal/ai/terminal_output_retention_test.go) covers hash, live/sealed pages, model search, UI authorization, restart/Fork and locks. `FLORET_OUTPUT_QUALIFICATION=1` raises opt-in PTY size from 2 to 50 MiB outside push.
- [Feedback](../../internal/ai/local_tool_feedback_test.go) checks default, single, equivalent, symlink and conflicting cwd. [Service](../../internal/ai/local_tool_feedback_integration_test.go) verifies pre-effect correction through real PTY, HTTP, Activity and restart without replay using published Floret and synthetic providers.
- `redeven:internal/ai/floret_effect_authorization.go` owns authorization. [Wait](../../internal/ai/terminal_wait_floret_integration_test.go) checks repeat limits across quiet reads and mixed effects.
- [Cleanup](../../internal/ai/terminal_process_cleanup_unix_test.go) covers ignored HUP, exits, Stop/Close, cancellation, timeout, input failures, pinned identity, admission and isolation.
- [Native checks](../../internal/sandbox/policy_test.go) require isolated host and `FLOWER_NATIVE_SANDBOX_TEST=1`. Optional `FLOWER_PUBLIC_CONNECT_TEST=1` needs public DNS and `example.com:443` access.
