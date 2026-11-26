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
Discover engines independently,one service each,no inactive-context scan/fallback. Share two-second command budget per engine; health reuses selected endpoint. Resource readiness separately bounded. Desktop requires selected desktop-linux/desktop-windows or exact endpoint alias; installed plugin proves no ownership. Use docker desktop version --format json,not slow status. Resolve Podman Machine before health.

Start needs stopped;Stop/Restart running;save-and-restart needs known state before write,plain save remains.

Lifecycle shares two minutes across steps vs ten-second queries/two-second discovery,parent deadline/cancel honored. macOS Start uses /usr/bin/open -g -b com.docker.docker then bounded poll;Restart stops first. Other platforms/Stop use official CLI. LaunchServices allowlists identity/home/PATH/temp/shell/locale/timezone/proxy/certificates,excluding Redeven metadata,Electron/Node controls,CLI overrides,secrets. Explicit empty env stays empty;CLI/probes unchanged. Launch acceptance is not completion;reload final state under lock. Never sudo/pkexec/polkit/elevate/change groups or socket modes.

Read-gated GET /_redeven_proxy/api/container-resources/services returns modes/source IDs;one engine failure cannot hide another. Legacy state→engine,client_proxy→docker_cli.

Optional `diagnostic` separates observed discovery/management/health faults from `guidance_code` ownership advice. It contains only phase, typed code and observation time; never stderr, paths, endpoints or credentials. Permission, missing CLI, timeout, unreachable and unknown are distinct. Only a health probe can report stopped; management failure cannot establish running state. Successful refresh removes the previous diagnostic.

## Interaction

One preflight names service/action/risk/impact; bind client name and server identity, authority, request/plan hashes. Cancel creates no operation; lock duplicates. Show localized guidance, not hashes. Refresh retains cards and separate diagnostic/management guidance. Unknown health disables Start. While active show elapsed/cancel/history; never infer percent or open history automatically. SSE/poll settlement reloads service/Runtime.

Current health drives controls, history retains original result/error/duration. A running card can clear live feedback after failed start/restart, a stopped card after failed stop; neither rewrites failure. Unknown/config faults keep recovery. Completed/canceled remain history without live timer.

### Ask Flower

With ready resource and Read, offer one [Ask Flower](../ui/flower-activity-companion.md#shared-input-card) action for actionable diagnostic/no Start, never replacing active operations. Open anchored with empty editor and removable `container_services` `text_snapshot`. Capture exact Environment/service, observed state/version, rootless/remote, capabilities/config-source IDs, diagnostic/summary/guidance/time. No raw config/secrets or inferred missing facts. Verified refresh clears recovered fault. Snapshot grants nothing; current target and server admission govern Send/effects.

# Boundaries

containerengine owns argv/validation/atomic replace-rollback/observation;containerresource preflight/impact/locks/sanitized durable state;API Read/RWX/Admin/no-store. Desktop/Machine/remote tools own private settings;admins installation/OS authority.

# Evidence

container_services diagnostics,AskFlower/context-action and EnvContainersPage tests cover exact immutable context,permissions,retained localized geometry;fixtures do not certify repair. Opt-in desktop_lifecycle_qualification_test.go exercises actual macOS operations. October27 Docker4.52.0 failed LaunchServices/CLI start with metadata (unexpected EOF);explicit app environment repaired it while retaining four containers. Stop/start/restart measured10.290/12.111/22.354s on engine29.0.1. Earlier shell-only pass missed failure. Git retains source/fixture details;container_services.go owns production behavior.
