---
type: AI Tool Contract
title: AI terminal tool runtime
tags: [ai, terminal, tools, runtime]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redeven owns PTYs and bounded output; Floret v7 owns canonical tool calls, interactions, effect attempts, results and Activity. [Task-file placement](flower-task-files.md) supplies thread scratch through the child-only `FLOWER_SCRATCH_DIR` environment variable while preserving project cwd and OS temporary path conventions.

# Contract

PTYs bind Floret execution/effect identity. `terminal_exec` defaults to 5 seconds for omitted/zero `yield_ms`, with positive waits capped at 30 seconds. Yield returns a live ID, not termination. Commands disclose a 30-minute lifetime. Terminate, initial-wait cancel and Service shutdown stop/reap owned processes; later read cancellation preserves them.

Invocation success does not prove exit, and exit does not prove all output was read. Project running/exited/unconfirmed facts through existing `status`/`exit_code`; read more only when needed. Keep bounded context and retained output separate.

A foreground exec whose process was reaped and cleanup confirmed keeps that exit status even when its output page cannot be read. It reports unavailable output without substituting cached text; explicit output reads still report their own errors. Missing output does not authorize another execution.

Simple text/rule reads and discovery use shared [file tools](tool-permission-runtime.md#file-inspection).
Shell remains available for pipelines/specialized formats; browser previews use
managed discover/select/exec. Guidance never changes ownership or permission.

`cwd` is preferred; `workdir` is equivalent. Both empty use run cwd; relative paths
resolve there. Two nonempty fields must resolve to the same authorized directory,
including symlinks. Neither wins. Conflict returns `INVALID_PATH`,
`reason=conflicting_working_directories`, `process_started=false` before admission
or process creation.

On macOS/Linux, one exit worker observes without reaping, kills the process group,
retires numeric signaling, verifies no members within 2 seconds, then reaps/drains.
The unreaped root pins PID through cleanup. Child cleanup preserves shell exit
codes; only confirmed Stop means cancellation. Stop/input failure/30-minute limit/
shutdown share this worker. Unconfirmed cleanup reports runtime error and retains
workload admission; settlement stops the watchdog. Foreground processes use their
returned ID. Backgrounding/nohup cannot transfer ownership; escaping PTY group or
session is unsupported. Independent services need managed lifecycle. Names, CPU
and age never prove ownership.

`terminal_read` returns bounded incremental output after `after_seq`, up to 60
seconds or earlier on output/exit. Normal expiry reports `wait_expired`/`wait_ms`
and retains ID/cursor; `timed_out` means command timeout. Continue with returned
`last_seq`, without sleeps/restarts. Published Floret BoundedWait measures handler
time and owns repeat protection; immediate/failed/canceled/early reads and nearby
effects get no exemption. No extra retry counters, clocks, wakes or durable ledger.

Read cancellation preserves process/cursor and confirms cancellation after
observation returns. Execution/input retain uncertain-effect rules. `terminal_write`
bounds stdin; terminate kills the group and waits for reap/drain. Thread Stop owns
cleanup policy. Model output carries output/status/cursor/wait/exit facts, without
repeating command/cwd/timing from canonical Activity. Browser payloads exclude
local paths, stdin, authorization proofs and effect internals.

Completion Activity previews whole UTF-8 chunks within 8,000 bytes. Full retained
chunks seal independently; preview truncation/watermarks describe only shown bytes.
Completion omits invocation-owned command/cwd. Persistence failures log bounded
identities immediately and remain shutdown errors, never trigger replay.

All terminal outcomes settle passively via `CompleteHostWork` with `Notify: false`. Update the original tool and retained output without a turn/provider call. Later ordinary preparation includes unobserved completion once; explicit observation suppresses it. Observe the existing process when completion matters. Historical continuation turns remain readable.

## Workspace launches

[Workspace access](tool-permission-runtime.md#workspace-access) uses a non-login shell, a minimal environment, private scratch for HOME and temporary files, and read-only platform tools. macOS uses Seatbelt via `sandbox-exec`. Linux amd64 and arm64 require `/usr/bin/bwrap` with user namespaces, descriptor binds and seccomp support. A fixed probe tests the policy before command admission. Missing isolation blocks launch. The runtime never retries the command outside isolation.

Default networking is offline. An authorized `host:port` enables an HTTPS CONNECT proxy with exact targets and public-address checks. Linux relays over a private namespace bridge. Direct outbound access stays blocked. The proxy closes when its command ends. A destination grant covers the TCP tunnel, including data sent to that destination.

The host [network profile](../../internal/sandbox/network.go) controls transport for sandboxed terminal commands. It grants no destinations. Each CONNECT checks the exact name and port before resolution. System DNS and host routing are the defaults. Fake IP compatibility uses the selected HTTPS resolver only for an all-virtual answer (198.18.0.0/15, 2001:2::/48 or configured pools). Explicit DoH skips system lookup for eligible domains. An optional exact domain list limits both modes. A named resolver requires a public bootstrap IP. [Resolution](../../internal/sandbox/resolver.go) checks A and AAAA, rejects mixed, private, reserved and virtual results and dials verified numeric addresses. The client retains origin TLS validation.

[Proxy routes](../../internal/sandbox/egress.go) require a trusted proxy that honors the numeric destination. Both DoH and origin TCP use that route. System routing uses static macOS HTTPS or SOCKS configuration, or HTTPS_PROXY / ALL_PROXY on Linux. PAC, discovery and unavailable proxies fail closed. Custom HTTP CONNECT, HTTPS CONNECT and SOCKS5 support credentials over TLS or loopback. Only the host authenticates. [SecretsStore](../../internal/settings/sandbox_network.go) schema 6 atomically stores profile, password and revision. Saving retires open tunnels, invalidates prior launch authority and keeps the old listener reserved until process exit. A terminal network error is an observation in the model result and Activity. It never triggers command replay.

Only interactive parent commands in Auto approval can request `read_dirs`, `write_dirs` or `connect` with `access_reason`. `host_execution` requests separate one-command host access with no initial input or other grant. Flower reviews eligible sandbox requests before Floret asks the user. Host execution always requires manual approval. Both forms disable subsequent input to that command. The approval shows the command and requested grants. The operation title reveals the reason, resolved working directory and scope on hover, focus or tap. The host decision names the host and its one-command lifetime. Running command metadata distinguishes `workspace`, `workspace_once` and `host_once`.

# Boundaries

Published Floret binds output atomically before dispatch. Repair UTF-8 and append chunks up to 4,000 bytes before cache eviction, without holding process state during I/O. Stop capture on uncertain append, never resend. Drain before master close. Floret owns byte counts, repaired-byte SHA-256, seal/completeness and quota/failure; none proves command success.

Model pages contain at most 8,000 bytes; UI process pages at most 256,000 bytes,
always whole contiguous append sequences. Initial/completion overviews show both
ends and an omitted-middle marker separately from pagination. `preview_omitted`
acknowledges no sequence; reading starts at `after_seq=0`. Fresh endpoint/thread/
namespace authorization precedes UI source reads. New streams survive restart;
historical snapshots keep their reader. Fork pins an immutable source watermark
without process control. Restart seals an interrupted prefix with unknown
execution, never replay or automatic wake.

No authority barriers, admission receipts, recovery handles or projection-cursor
waits. Reads never retry settlement. Detail polling refreshes bytes, never canonical
status or provider dispatch.

# Evidence

- [Passive completion](../../internal/ai/terminal_delivery_integration_test.go):
  real PTY success, failure, cancellation, runtime limit, explicit read, shutdown,
  large/synchronous output, original-tool Activity, restart and user follow-up.
- [Provider-boundary evidence](../../internal/ai/tool_evidence_integration_test.go):
  gated running process, truthful invocation details, incremental output through
  exit, and search/read of a retained middle omitted from the initial overview.
- [PTY retention](../../internal/ai/terminal_output_retention_test.go): exact
  hash, live/sealed pages, start/middle/end, model search, UI source, restart/Fork,
  lock responsiveness and pre-read authorization. `FLORET_OUTPUT_QUALIFICATION=1`
  raises the real PTY fixture from 2 MiB to 50 MiB; it is not a push gate.

- [Local feedback](../../internal/ai/local_tool_feedback_test.go): default/single/
  equivalent/symlink/conflicting cwd. [Service acceptance](../../internal/ai/local_tool_feedback_integration_test.go):
  pre-effect rejection, explicit correction with real PTY, HTTP, Activity and
  restart without replay on published Floret and synthetic providers.
- `redeven:internal/ai/floret_effect_authorization.go`: authorization owner.
- [Wait integration](../../internal/ai/terminal_wait_floret_integration_test.go):
  quiet repeated reads and mixed-effect repeat protection.
- [Cleanup](../../internal/ai/terminal_process_cleanup_unix_test.go): ignored-HUP
  children, exit codes, Stop/Close/cancellation/timeouts/input failures, pinned
  identity, failure admission and unrelated-process isolation.

[Native process and proxy checks](../../internal/sandbox/policy_test.go) require an isolated test host with `FLOWER_NATIVE_SANDBOX_TEST=1`. Optional `FLOWER_PUBLIC_CONNECT_TEST=1` additionally requires public DNS and reachability for `example.com:443`.
