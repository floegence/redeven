---
type: Architecture Contract
title: Container engine service management
tags: [architecture, containers, docker, podman, host-control]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

One ContainerServiceController owns Docker/Podman discovery, lifecycle, configuration, preflight identity and reconciliation. Known management/health faults retain ID/implementation/config sources/actions. Missing CLI/permission/timeout/unknown is not stopped.

# Contract

## Identity/execution
Discover one service per engine independently. Never scan or substitute inactive contexts. Share two seconds per engine. Probe selected endpoint for health, resources separately. Desktop requires selected `desktop-linux`/`desktop-windows` or exact endpoint alias. Check `docker desktop version --format json`, bypass slow status and ignore plugin presence. Resolve Podman Machine before health.

Start requires stopped. Stop/Restart require running. Save-and-restart needs known state before write. Plain save remains available.

Share two minutes per lifecycle, ten seconds per query. Honor caller cancellation/deadline. macOS Start runs `/usr/bin/open -g -b com.docker.docker` then bounded poll. Restart stops first. Use official CLI elsewhere and for Stop. LaunchServices allows only identity, home, PATH, temp, shell, locale, timezone, proxy and certificates. Exclude product metadata, Electron/Node controls, CLI overrides and secrets. Preserve explicit empty env and existing CLI/probes. Verify final state under lock. Never elevate or change groups/socket modes.

Read-gated `GET /_redeven_proxy/api/container-resources/services` returns independent modes/source IDs. Map legacy `state` to `engine`, `client_proxy` to `docker_cli`.

Optional `diagnostic` contains discovery/management/health phase, code and time only. Separate permission, missing CLI, timeout, unreachable and unknown from `guidance_code` ownership advice. Only health establishes running/stopped. Clear on successful refresh.

## Interaction

One preflight names service, action, risk and impact. Bind name, server identity, authority and request/plan hashes. Lock duplicates. Cancel before admission creates nothing. Retain cards, diagnostics and localized guidance across refresh without hashes. Disable Start on unknown health. Show elapsed, cancel and optional history without percentage. SSE/poll settlement reloads service/Runtime.

Drive controls by current health. Preserve historical result, error and duration. Clear live failure after observed target state. Retain recovery on unknown/config faults. Stop timer at completion or cancellation.

### Ask Flower

With readiness and Read offer anchored [Ask Flower](../ui/flower-activity-companion.md#shared-input-card) on permission, unreachable, error or stopped without Start. Preserve active operations. Open blank with removable `container_services` `text_snapshot` of Environment, service, state, version, rootless/remote, capabilities, config-source IDs, diagnostic, summary, guidance and time. Exclude secrets, raw config and guesses. Verified recovery clears fault. Send and effects require current target and server approval.

# Boundaries

`containerengine` validates, executes, observes and replaces/rolls back atomically. `containerresource` owns preflight, impact, locks and sanitized history. API enforces Read/RWX/Admin and no-store. Platform tools own settings. Admins install and grant OS access.

# Evidence

`container_services.go`, diagnostics, AskFlower/context-action and EnvContainersPage tests cover immutable context, permission and localized geometry. Fixtures miss native repair. Opt-in `desktop_lifecycle_qualification_test.go` covers macOS. Oct 27 Docker 4.52.0 failed LaunchServices/CLI start with metadata (unexpected EOF) despite shell pass. Explicit app env restored four containers. Engine 29.0.1 Stop/Start/Restart took 10.290/12.111/22.354s.
