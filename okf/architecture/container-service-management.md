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
One preflight confirmation names service/localized risk/impact/action,no retyped name/second review. Client binds name,server identity/authority/request+plan hashes. Cancel creates no operation;duplicates locked. Hide hashes/raw prose;history resolves names/localized errors.

Settings warns. Header aligns square outlined Back/title independently of description;touch>=44px. Refresh retains cards,animates indicator only,errors inline. Known Desktop/unknown health retains disabled Start/guidance until revalidated. Active divider replaces controls with elapsed/cancel/secondary history;no invented percent/auto-open history. Failure offers recovery;SSE/poll completion reloads service/Runtime.

Current health leads;active work retains locks/feedback. Terminal start/restart failure on running card and stop failure on stopped card clear live feedback;unknown/config failures retain recovery. Completed/canceled remains history. Current running cannot rewrite failed restart. History separates original result/error/duration from current state;no empty error or historical live timer.

### Ask Flower

Show actionable localized diagnostic before management guidance. Permission/unreachable/error or no available Start exposes one accessible Flower action in existing row, without replacing active operations. Read and ready resource suffice; Refresh removes it on verified recovery. [Launcher](../ui/flower-activity-companion.md#shared-input-card) opens anchored in Activity/Workbench with one removable reference and empty editor, no generated question or wizard.

`container_services` accepts only `text_snapshot`: exact Environment/service, observed state/version/rootless/remote/capabilities/config source IDs, diagnostic/summary/guidance/time. Missing remains unknown; no secrets/raw config. Current target and server admission govern effects, not snapshot facts. Send uses existing canonical reference/context; additive product response/UI needs no Runtime protocol, Desktop request or schema change.

# Boundaries

containerengine owns argv/validation/atomic replace-rollback/observation;containerresource preflight/impact/locks/sanitized durable state;API Read/RWX/Admin/no-store. Desktop/Machine/remote tools own private settings;admins installation/OS authority.

# Evidence

container_services diagnostics,AskFlower/context-action and EnvContainersPage tests cover exact immutable context,permissions,retained localized geometry;fixtures do not certify repair. Opt-in desktop_lifecycle_qualification_test.go exercises actual macOS operations. October27 Docker4.52.0 failed LaunchServices/CLI start with metadata (unexpected EOF);explicit app environment repaired it while retaining four containers. Stop/start/restart measured10.290/12.111/22.354s on engine29.0.1. Earlier shell-only pass missed failure. Git retains source/fixture details;container_services.go owns production behavior.
