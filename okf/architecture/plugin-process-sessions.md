---
type: Architecture Contract
title: Plugin process sessions
tags: [architecture, plugins, processes, redevplugin]
lifecycle: contract
reviewed_at: "2026-10-27"
---
# Summary

ReDevPlugin Process Broker owns processes; Redeven supplies authenticated scope/permission/minimal environment/secrets/state/audit. Opaque handles expose bounded binary stdio, no second protocol. Overflow may lose output; close/disable/uninstall/revoke/owner teardown stops owned work.

# Contract

## Ownership and isolation
Bind each launch to instance, user, environment, invocation/session and client key. Require executable and argv without implicit shell parsing.

Host resolves secrets privately. Exclude values from UI, errors, audit and diagnostics.

ReDevPlugin snapshots argv and environment before launch. Reuse under the same owner and key requires field equality, otherwise return launch conflict even during startup.

## Streams and lifecycle
Non-PTY stdin, stdout and stderr only. Each output has its own cursor and bounded ring.

Close removes the session. Revocation blocks access.

# Boundaries

See [background lifecycle](plugin-background-entries.md) and [integration](plugin-platform-integration.md) for installation review and presentation.

# Evidence

- ReDevPlugin `pkg/process/supervisor.go`, `pkg/process/supervisor_unix.go` and `pkg/process/supervisor_windows.go` manage streams and process trees. `supervisor_test.go` checks collection boundaries, copies and pending conflicts.

- `pkg/host/runtime_io.go` checks method access and redacts diagnostics.

- Redeven `internal/redevpluginintegration/process_adapter.go` supplies authorization, base environment and secrets.
