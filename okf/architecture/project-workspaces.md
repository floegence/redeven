---
type: Product Architecture
title: Project workspaces and Flower scope
tags: [projects, flower, storage, scope]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

A Project is an Environment-owned workspace for metadata, versioned SOUL.md Flower roles, repository references, Materials, scoped Automation, project terminal groups/sessions, shared infrastructure references and installed-App entry references. It narrows navigation and context; it does not grant filesystem, process, network, provider or plugin authority. Floret remains the canonical owner of Flower conversations and execution.

# Contract

## Ownership and storage

Projects is keyed by the personal Environment owner tuple (namespace, environment, actor) and stable Project ID. Its store is `StateDir/apps/projects/projects.sqlite`; Materials content is owned below `StateDir/apps/projects/materials/<project-id>`. Repository paths are references to user-owned external directories, not copied Project data. Never infer Project membership from a path, name, cwd or Git remote.

The Project store owns metadata, immutable role versions, repository bindings, Materials metadata/content, installed-App entry bindings, shared infrastructure references, [encrypted connection profiles](project-sources.md#verified-connections), [encrypted channel accounts and routes](project-channels.md) and the mapping from an upstream Flower root thread to one Project role version. Automation owns its workflow, publication, schedule and run records; each record carries an explicit Project scope and uses the Environment-only default when unscoped. The terminal group catalog owns terminal groups and PTY sessions; group scope is an explicit Project ID and session scope follows its group. The Project store does not own conversation history, Automation runs, PTYs, plugin state, remote infrastructure, legacy callback files or Worker processes.

## Flower membership

Every Project has one [built-in manager](project-management.md). Its team membership, decisions and specialist assignments belong to that Project, not to an Environment-wide administrator. Project membership also excludes a root from ordinary direct reads by a different principal, even when the caller omits the Project selector.

The Environment session proxy forwards `X-Redeven-Project-ID` on requests, including Flower history, live observation and turns. The server checks Project membership against the authenticated session on every scoped request. A new role draft prepares its bound thread exactly once using the composer's original Floret logical request ID, including its `client_` prefix. A follow-up addresses the selected thread directly. A direct HTTP check alone does not qualify browser access through the proxy.

Creating a Project conversation requires an explicit Project scope, owner identity, role ID and role version. The thread freezes the role's SOUL.md, standalone skill IDs, MCP connection and Flower plugin revisions, and local Worker IDs. Role edits apply to new conversations. A selected plugin contributes its enabled skills and MCP tools at that revision. Skill activation checks the resolved source. MCP credentials, workspace validation and component revocation remain with their existing owners.

Schema 12 stores shared extension references separately. `PATCH /_redeven_proxy/api/projects/{id}/extensions` requires matching scope, current interactive read/write/execute access, a live local lease where applicable, a request ID and the Project revision. Validate against enabled Environment catalogs. Replace only supplied groups (`skills`, `mcp_connections`, `agent_plugins`). An empty array clears that group. Reject empty changes and Worker fields.

At ordinary turn resolution, merge current Project selections into the pinned role by ID. Role pins take precedence even when a newer revision exists. Removing a shared selection leaves independent role choices intact. This also applies to existing conversations without changing the role version. Archived Projects, disabled roles and restricted delivery conversations do not inherit. Selecting an extension does not grant permissions or install components.

Project thread listing pages through the Project membership index first, then reads each bounded page of root summaries through the released Floret Runtime API. It must not scan history bodies, issue per-thread summary reads or infer membership from directory metadata. The Environment Flower list excludes Project-owned roots. Project list, detail, live stream and mutation requests revalidate the Project ID and Environment owner; child threads inherit the root's product scope only after resolving the canonical owner root.

An Environment request without an explicit Project scope remains Environment-only. A Project request cannot read or mutate an Environment thread, another Project's thread or another actor's Project. Missing ownership data fails closed rather than widening results.

See [Project interaction](project-interaction.md) for entry and drafts, [reviewed work](project-management.md#reviewed-development) for local delivery, and [channels](project-channels.md) for external requests.

## Role delegation and receipts

A role owns durable goals, criteria and optional fixed repositories. Ordinary chat needs no item. Bind at most one per conversation; resume by ID with latest evidence, not other transcripts. History stays conversation-local. Opening never dispatches. See [routing and budgets](project-worker-development.md) and [coordinated work and reports](project-management.md#assignment-lifecycle).

Only a full-access role root with Environment read/write/execute and a Floret-authorized effect can delegate. Match caller, role, item, adapter and repository ID/path. No HTTP launch. Different items can run concurrently; a unique item/predecessor reservation fences competing continuations. Require the latest acknowledged terminal run; unknown state blocks redispatch. A stop request is not proof of exit.

Reserve `(thread, turn, tool call)` once, retaining role, repository, task, version and outcome. Floret owns invocation, output and original-thread continuation. Run outside the sending turn with workload admission, timeout and private scratch. Claude Code requires restricted file tools, safe mode, strict empty MCP and noninteractive prompt denial. Authentication and administrator policy stay with the CLI.

Codex 0.172.0 or 0.177.4, OpenCode 2.4.5 and Pi 1.6.0 support [single-repository development](project-worker-development.md) on qualified macOS hosts. Linux retains the supplied-text-only adapter. The picker distinguishes repository development, text-only operation, missing executables and unsupported versions. Failed native sandbox readiness disables development; the adapter never silently retries with a wider policy.

Persist the item receipt before Floret notification. Same-item conversations can inspect output and acknowledge; stopping needs full control. Readonly and approval-required conversations retain receipt-only access. Acceptance requires criteria evidence, latest completed attempt, reading the final chunk of its sealed complete output, and acknowledgment. Reading an earlier page alone never completes review. Incomplete capture fails the attempt. Record thread and run. Interrupted or unknown never means success. Schema 6 retains legacy runs in their source conversation without inferring items. Projects never edits Floret history or invents user messages.

## Archive and authoring

Archive preserves Project-owned data, role versions, Materials, App/resource references and external repository contents. It blocks new Project writes, Flower thread admission and Automation authoring/admission while allowing authorized reads and safe stop/pause actions for existing Automation work. Project terminal groups cannot be created while archived; existing terminals are not implicitly killed or deleted. It does not stop, delete, re-scope or claim settlement of other existing external work. Restore is an explicit revision-checked operation. Project deletion requires owner-specific preview and recovery contracts before it is exposed.

`project_automation_create` requires an interactive full-access role root, authorized write, Environment read/write/execute, active binding and eligible background model, not a Worker. Derive immutable Project, role version, thread and work item from the binding. A Project/role request key rejects changed input or origin. Manual, daily and weekly flows start as drafts: no grant, run, publication or activation. Background tasks inherit neither chat nor permissions.

## Domain boundaries

Automation has Project-aware owner scope across workflow authoring, publications, schedules, runs, files, artifacts, extensions and Flower designer threads. Environment requests without a Project header remain Environment-only. Terminal groups/sessions have an explicit Project scope in the terminal owner. The wire catalog must match the requested scope even when empty. Only the Environment has a default group. Ordinary new sessions use the active or first scoped group. A repository launch targets its own directory and group, never the Environment default.

See [Project sources](project-sources.md) for cloning and registering repositories, Materials, shared resources and App bindings.

# Boundaries

Provider-backed cloud discovery and platform connection selection are separate integrations. CLI feature probes do not attest a logged-in subscription or a vendor service's availability. Windows execution and Antigravity delegation are unavailable. Antigravity supports [headless execution](https://antigravity.google/docs/cli/headless/), but a sandboxed plan-mode run of 1.5.28 executed a configured global session-start hook despite deny rules for commands and files. The CLI returned exit code zero with a protocol-level error on timeout. Do not substitute a terminal or unattended approval.

# Evidence

- `internal/ai/project_role_provider_test.go` checks role and shared selections at the provider boundary, including skill activation, MCP results, plugin visibility, guide scope and removal. `internal/ai/project_role_extensions_test.go` checks source identity and revocation.
- `internal/projects/workers_test.go`, `internal/ai/project_worker_guard_test.go` and `internal/ai/project_worker_integration_test.go` check reservation, unauthorized dispatch, normal exit, errors, signals, stop, timeout, shutdown, recovery, paged output and low-permission acknowledgment. CLI fixtures do not use a vendor account.
- See the [development qualification](project-worker-development.md#evidence) for real CLI, repository isolation and recipient checks.

- `internal/projects/*_test.go` and `internal/ai/project_threads_test.go` cover storage, paged thread summaries, membership and Environment exclusion.
- `internal/codeapp/appserver/projects_api_test.go` and `automation_project_scope_test.go` cover HTTP ownership, resource reverse lookup, Materials, App references, scoped Automation and archive behavior.
- `internal/ai/project_role_provider_test.go` exercises the provider-visible role tool and its persisted draft and receipt.
- `internal/terminal/group_catalog_test.go` and `manager_test.go` cover group scope and working directory validation.
