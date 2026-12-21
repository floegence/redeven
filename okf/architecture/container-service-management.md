---
type: Architecture Contract
title: Container engine service management
tags: [architecture, containers, docker, podman, host-control]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

ContainerServiceController manages Docker/Podman. On known faults retain service ID, implementation, config sources and actions. Only health establishes running or stopped. Start only stopped services. Stop/Restart only running ones. Unknown state permits plain save only.

# Contract

## Identity/execution

Discover one service per engine in two seconds. Probe selected endpoint only, resources separately. Require selected `desktop-linux`/`desktop-windows` or exact alias. Check `docker desktop version --format json`, ignoring slow status and plugin presence. Resolve Podman Machine before health.

Budget two minutes per lifecycle, ten seconds per query. Honor caller deadlines/cancel. macOS Start runs `/usr/bin/open -g -b com.docker.docker` then polls. Restart stops first. Otherwise use official CLI. LaunchServices allows only identity, home, PATH, temp, shell, locale, timezone, proxy and certificates. Omit metadata, Electron/Node controls, overrides and secrets. Keep explicit empty env and CLI/probes. Verify under lock. Never elevate or change groups/socket modes.

Read-gated `GET /_redeven_proxy/api/container-resources/services` returns independent modes/source IDs. Map legacy `state` to `engine`, `client_proxy` to `docker_cli`.

Optional `diagnostic` holds discovery/management/health phase, code and time. Separate permission, missing CLI, timeout, unreachable and unknown from `guidance_code` ownership advice. Clear on successful refresh.

## Interaction

Preflight service, action, risk and impact once. Bind name, server identity, authority and request/plan hashes. Lock duplicates. Cancel before admission creates nothing. Refresh retains cards, diagnostics and localized guidance without hashes. Drive controls by live health. Show elapsed, cancel and optional history without percentage. Stop timing on completion/cancel. SSE/poll settlement reloads service/Runtime.

Keep historical result, error and duration. Clear live failure on observed target state. Retain recovery on unknown/config faults.

### Ask Redi

With readiness and Read offer anchored [Ask Redi](../ui/flower-activity-companion.md#shared-input-card) on permission, unreachable, error or stopped without Start. Preserve operations. Open blank with removable `container_services` `text_snapshot` of Environment, service, state, version, rootless/remote, capabilities, config-source IDs, diagnostic, summary, guidance and time. Exclude secrets, raw config and guesses. Send/effects require current target and server approval.

# Boundaries

`containerengine` validates, executes, observes and atomically replaces/rolls back. `containerresource` owns preflight, impact, locks and sanitized history. API enforces Read/RWX/Admin and no-store. Platform tools own settings. Admins install and grant OS access.

# Evidence

See `container_services.go`, AskFlower and EnvContainersPage tests. Opt-in `desktop_lifecycle_qualification_test.go` checks macOS. Docker 4.52.0 Start failed with app metadata despite shell success. Explicit env restored four containers. On Oct 27 Engine 29.0.1 took 10.290 s to stop, 12.111 s to start and 22.354 s to restart.
