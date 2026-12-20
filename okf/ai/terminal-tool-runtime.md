---
type: AI Tool Contract
title: AI terminal tool runtime
tags: [ai, terminal, tools, runtime]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redeven owns PTYs and bounded output; Floret v7 owns canonical tool calls, interactions, effect attempts, results and Activity. [Task-file placement](flower-task-files.md) supplies thread scratch through the child-only `FLOWER_SCRATCH_DIR` environment variable while preserving project cwd and OS temporary path conventions.

# Contract

Choose by resource. `builtin.terminal` manages ordinary commands by `process_id`, including interactive commands. `builtin.floeterm` targets user-visible shared shells by `terminal_ref`. Never substitute a different shell or a new command for an identified session. The three historical shared spellings are read-only display keys. [Schema 26](tool-permission-runtime.md#model-visible-guidance) migrates product allowlists once.

## Shared interactive shells

Use `floeterm_create_session` to open a visible shell, `floeterm_observe_screen` to read its current semantic frame or authorized history page, and `floeterm_send_input` for one semantic input. Floeterm owns the PTY, parser, sequence and geometry. Tools cannot attach views or resize shells. Unviewed shells start at 80×24 and retain their last size on detach. Even without a client, execution requires a live Runtime, model source and authorization. Turn end releases control and leaves the shell available.

Desktop Quit closes windows and model bridges. The local Runtime can continue with its own model source. Desktop-only models need a live bridge. Never switch models or transfer credentials on exit.

A live Cloud Env App channel with RWX can submit an idle workspace turn from the composer. Retries preserve intent. Deny active steering across workspace endpoints. Once sharing starts, only the model and authorized observation and input on shared shells may continue in that turn after disconnect. Closing the last share ends this authority. A new channel can take over, return control or stop sharing but cannot transfer its authority to the old turn. Reconnected owners need current RWX and matching workspace and turn attribution to inspect their own confirmed shared-shell records.

The grant stays in memory. It expires at the earliest of login expiry, binding identity expiry and 12 hours from sharing. Login revocation, a reduced member grant, loss of the registered control connection, binding replacement, turn end and Runtime shutdown revoke it. The Runtime checks its local policy and known Cloud state on use. The Region does not supply continuous per-member authorization while a client is absent. Platform model entitlement remains separate.

The authenticated interactive Env App grants access for one personal owner, project, thread and turn. Idle steering preserves the live admission. Active steering keeps the original execution principal. Durable identity, a terminal reference or a model context item cannot authorize a session. Existing shells require explicit sharing and exclude scrollback. Read-only mode allows observation alone. Approval-required mode asks separately for creation and exact input. Workspace, automatic approval, delegated children and automated runs have no shared shell tools. Project shells require an existing group and an authorized directory.

[Ask Redi](../ui/flower-terminal-activity.md#shared-shell-controls) requests the maximum access the conversation and shell allow at submission. New ordinary drafts default to Full Access with an attached shell and use normal defaults otherwise. Explicit draft choices, existing thread policy and project roles take precedence.

On idle interactive submissions, explicit `terminal_share` freezes the terminal, project and requested input in the request identity. Reserve the live instance in memory, bind its turn during Agent preparation and consume the reservation at the first provider snapshot. Pending stops apply to the first grant. Handoffs invalidate its revision. Claiming a floating view advances the revision to reject late returns from the previous window. A receipt cannot restore access after cancellation, expiry, failure, lost authority or a target change.

Only eligible turns can control input. Users can type in writable shells even when Redi can only observe. Registered group agents allow observation only. Container exec and other program sessions are excluded.

A live observation is single-use for input and bound to the exact presentation and reservation. Reject stale, partial, graphics-omitted or historical input bases. A bounded wait can expire without completion. A successful write means PTY delivery. Uncertain delivery must never be replayed automatically. Takeover cancels pending reads under the previous revision and invalidates outstanding input. Stop revokes both capabilities. Reopening historical results never mints a grant.

[Human takeover](../../internal/ai/shared_terminal_handoff.go) releases the reservation, cancels the previous observation and holds the exact active Floret turn. Floret owns the pause count, settlement, pending interactions and wakeup. A human changing views adds no hold. Each terminal has an independent hold. Order takeover and release requests per thread through the entire Floret call. Never let a return or a decision about a closed shell overtake a pending pause. Invalidate model reads and input references on every sibling in the same turn while preserving user previews and keyboard ownership. The original shell continues running. Never replay delivered or uncertain input.

The last release permits a fresh provider request after settlement and any outstanding user question. Communicate the change in managed context and require a fresh observation before writing. Return checks both the active controller generation and foreground application under Floeterm's reservation lock. Read-only continuation keeps the keyboard with the human. Closing or revoking a held shell preserves an explicit choice to continue without it while authority remains. Block reattachment to that turn until the matching decision is resolved. Closing an unheld shell creates no wait. A 30-minute wait can be extended. Expiry, authority loss or failure to establish the hold retires the grants and requests cancellation of that exact turn. No pause handle survives Runtime shutdown.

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
