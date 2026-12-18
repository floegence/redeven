---
type: Product Architecture
title: Project workspaces and Redi scope
tags: [projects, flower, storage, scope]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

A Project is an Environment-owned workspace for metadata, versioned SOUL.md Redi roles, repository references, Materials, scoped Automation, project terminal groups/sessions, shared infrastructure references and installed-App entry references. It narrows navigation and context; it does not grant filesystem, process, network, provider or plugin authority. Floret remains the canonical owner of Redi conversations and execution.

# Contract

## Ownership and storage

Key by personal owner (namespace, Environment, actor) and stable Project ID. Keep projects.sqlite and materials/<project-id> under StateDir/apps/projects. Repositories are user-owned references. Never infer membership from path, name, cwd or remote.

Projects owns metadata, team, immutable role versions, work, assignments, decisions, [repositories and Materials](project-sources.md), App/resource references, encrypted connections and [channel accounts](project-channels.md), plus bindings between Redi roots and role versions. It does not own history, plugin state, remote infrastructure, callback files, Worker processes, Automation or PTYs.

## Redi membership

Each Project has one [manager](project-management.md), not an Environment administrator. Forward X-Redeven-Project-ID through the Environment session proxy for history, live observation and turns. Authenticate owner and membership at list, detail, stream and mutation boundaries. An unscoped request sees only Environment roots. No cross-Project, cross-principal or missing-owner fallback. Resolve a child's canonical owner root first. Test browser proxy paths as well as HTTP.

Page membership before bounded root summaries via released Floret Runtime APIs. No history scans or per-thread summary reads. Prepare a [new draft](project-interaction.md) exactly once under the composer's original logical request ID including client_ prefix. Follow up on that thread. Require explicit Project, owner, role and version. Pin SOUL.md, standalone skills, MCP and plugin revisions, and Worker IDs. Role edits affect future conversations. Include enabled plugin skills and MCP tools at their revision. Validate skill source; credential, workspace and revocation checks stay with component owners.

PATCH /_redeven_proxy/api/projects/{id}/extensions (schema 12) requires matching scope, interactive read/write/execute, current local lease where applicable, request ID and revision. Validate enabled Environment catalogs. Replace supplied skills, mcp_connections and agent_plugins groups only. Empty arrays clear; reject empty changes or Worker fields. Merge current selections by ID on every ordinary turn, including old chats. Independent role pins prevail even over newer shared revisions. Archived Projects, disabled roles and restricted deliveries do not inherit. Selection never installs or grants.

Fork a role conversation only within its authenticated Project. Prepare the source thread, answer and title under the original request key. Bind the new root to the same role version and work item, if any, before publishing its settings. A retry reuses the destination. Forking never dispatches work.

## Role delegation and receipts

A role owns durable goals, criteria and optional fixed repositories. Ordinary chat needs no item. Bind at most one per conversation; resume by ID with latest evidence, not other transcripts. History stays conversation-local. Opening never dispatches. See [routing and budgets](project-worker-development.md) and [coordinated work and reports](project-management.md#assignment-lifecycle).

Only a full-access role root with Environment read/write/execute and a Floret-authorized effect can delegate. Match caller, role, item, adapter and repository ID/path. No HTTP launch. Different items can run concurrently; a unique item/predecessor reservation fences competing continuations. Require the latest acknowledged terminal run; unknown state blocks redispatch. A stop request is not proof of exit.

Reserve `(thread, turn, tool call)` once, retaining role, repository, task, version and outcome. Floret owns invocation, output and original-thread continuation. Run outside the sending turn with workload admission, timeout and private scratch. Claude Code requires restricted file tools, safe mode, strict empty MCP and noninteractive prompt denial. Authentication and administrator policy stay with the CLI.

Codex, OpenCode and Pi support [single-repository development](project-worker-development.md) on qualified macOS hosts. Linux retains the supplied-text-only adapter. The picker distinguishes repository development, text-only operation, missing executables and unavailable adapters. Record the installed version for approval and continuation. Do not infer tool or model support from version strings. Failed native sandbox readiness disables development; the adapter never silently retries with a wider policy.

GET `/projects/{project}/work-items/{item}/runs` requires read access, explicit Project scope and owner membership. Return attempts newest first. A matching X-Redeven-Run-Revision waits up to ten seconds for progress or retained output to change. A PID describes a live CLI, not a durable identity or control handle. Append /{run}/{afterSeq} to page through retained output on the bound source thread. Recheck the run and item; never invoke a role, mark a report reviewed or change acknowledgment for inspection.

Persist the item receipt before Floret notification. Expose the report tool when the latest attempt has ended, not as a polling tool. A live read request must yield to notification without returning output. Same-item conversations can inspect output and acknowledge; stopping needs full control. Readonly and approval-required conversations retain receipt-only access. Acceptance requires criteria evidence, latest completed attempt, reading the final chunk of its sealed complete output, and acknowledgment. Preserve each bounded output page and its next and final cursors in the role request. Reading an earlier page alone never completes review. Incomplete capture fails the attempt. Record thread and run. Interrupted or unknown never means success. Schema 6 retains legacy runs in their source conversation without inferring items. Projects never edits Floret history or invents user messages.

## Archive and authoring

Archive preserves data, bindings and user files. Block new writes, Redi admission, Automation authoring/admission and new terminal groups. Allow authorized reads, including structured POST history queries, and safe stop/pause of existing workflows. Do not kill, settle or transfer existing sessions or external work. Restore explicitly at the expected revision. Do not offer deletion without owner-specific preview and recovery.

`project_automation_create` requires an interactive full-access role root, authorized write, Environment read/write/execute, active binding and eligible background model, not a Worker. Derive immutable Project, role version, thread and work item from the binding. A Project/role request key rejects changed input or origin. Manual, daily and weekly flows start as drafts: no grant, run, publication or activation. Background tasks inherit neither chat nor permissions.

## Domain boundaries

Scope [Automation](automation-workflows.md) authoring, publications, schedules, runs, files, artifacts, extensions and designer threads. Project timers retain namespace and Project ID through admission and history. Match requests within that scope, not by bare occurrence ID. A revoked Project stops new admissions without erasing receipts.

Terminal owns scoped groups and PTYs. Match the requested scope even for an empty catalog. Only the Environment has a default group. New sessions use the active or first scoped group. Launch a repository at its exact path and group, never the Environment default.

# Boundaries

Provider-backed cloud discovery and platform connection selection are separate integrations. CLI feature probes do not attest a logged-in subscription or a vendor service's availability. Windows execution and Antigravity delegation are unavailable. Antigravity supports [headless execution](https://antigravity.google/docs/cli/headless/), but a sandboxed plan-mode run of 1.5.28 executed a configured global session-start hook despite deny rules for commands and files. The CLI returned exit code zero with a protocol-level error on timeout. Do not substitute a terminal or unattended approval.

# Evidence

- internal/projects and internal/ai Project tests: ownership, migrations, role tools, membership, worker fencing and [delivery qualification](project-worker-development.md#evidence).
- App Server, terminal group catalog and TestProjectScheduleAtomicScopeAndRevocation: authenticated boundaries, scoped directories, occurrence replay and revocation.
