---
type: Desktop Contract
title: Desktop SSH runtime operations
tags: [desktop, ssh, runtime, process]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Desktop uses saved SSH connection/placement for host/container Runtime. Omitted password reuses exact private scope; changes fail during leases and never cross scopes. Explicit passwordless opens try configured keys/agent in batch mode even for password registrations; passive observations may defer.

# Contract

## Authentication and transport
Transport keys bind normalized destination/port/authentication/executable/credential scope. Preserve failure without substitution/replay. macOS/Linux use ControlMaster; Windows uses bounded native OpenSSH plus one child/private Bridge, never WSL/ControlMaster. Cancel owned children only.

No empty retry. Start/Restart/Update retain transient credentials through access/certificate/preparation/verification, never save; observations reject passwords. Probe/inventory/readiness use Connect Timeout, package/startup separate budgets. Windows x64 private-stdout askpass accepts passwords/passphrases, rejects host-key prompts and preserves trust; missing helper fails without secret args/files/logs. Bounded includes omit wildcard/negated picker aliases, not explicit destinations. Persist exact root/container engine+ID apart from label.

## Connection verification and opening

Probe at most eight reusable connections and concurrent asset reads. Each request 10 s including queue, HTML/assets 30 s together; caller cancellation/deadline apply. Stop after transport failure; all assets required. Close owned connections, not Gateway agents. Redact credentials; asset failure isn't missing Runtime.

Known placement remains dial hint if management stale, never lifecycle authority. Open starts cancelable operation before bridge/application checks. Preflight/retry/readiness share 30 s, bridge 15 s, package budget separate. Failed owned commands TERM then KILL after 1 s. Bridge/repeated stall coalesces 5 s exact-generation remote `true`; local `-O check` isn't peer proof. Preserve healthy transport, fence replacement, retire owned masters/children only; one canceled waiter doesn't cancel shared verification. No command replay/QoS changes.

## Execution

Reuse one transport/platform probe per operation. Only inventory/stop prepares small helper; Start/Stop never build. Update verifies package before mutation and reports build/acquisition/upload. Public deps; Desktop dependencies before Env assets. Validate archive once before writes, 256 MiB compressed/512 MiB expanded, including Runtime/Computer/signed plugin. Upload stall deadline separate from command timeout, resumes after final write; password prompt no upload deadline. Stall/cancel/loss kills owned command; pipe bytes not receipt.

Before uploading to an SSH host, Desktop checks available KiB in `${TMPDIR:-/tmp}` against the compressed package. A measured shortfall stops preparation and reports both sizes. Unknown capacity permits the usual upload. A broken upload pipe allows up to one second for SSH diagnostics and a nonzero exit. An incomplete write always fails.

Private managed dirs/bin/executables 0700, proof/stamps 0600; normalization failure retains live slot. Bind confirmed user/root or exact saved container ID. Start/Restart/Update/Reinstall may start container; Stop never, accepts empty. Signal verified scope and retain before/after. Wipe tolerates helper failure only if direct access isolates root. Bounded remote snippets; Desktop owns ordering/deadlines/cancel/retry, not a remote lock/heartbeat/supervisor.

## Progress and results

Generated signed GitHub installer at exact tag, no Portal duplicate. Launcher measures acquisition/transfer from complete `Downloading Redeven:N%` records; stderr diagnostic/stdout stage. Companion cannot reset Runtime progress; 100% isn't activation. Freeze cancel/failure; only activation changes slot. Operation exists before SSH. Distinguish connection/engine/prep/command/readiness. Empty success waits until deadline, nonzero command failure, valid blocked Runtime failure, nonempty malformed invalid. Shared across lifecycle.

# Boundaries

Only direct SSH registrations expose lifecycle; Gateway/Provider entries borrow none. Never signal unrelated processes, substitute containers, delete home or prune globally. Multiple Desktop owners of one target remain unsupported, not reason for remote coordination.

# Evidence

desktop/src/main/sshTransportManager.ts and adjacent tests own transport; runtimeProbeConnections.test.ts covers delayed batches, request/total deadlines, missing assets, cancellation and connection cleanup.
