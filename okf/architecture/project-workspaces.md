---
type: Product Architecture
title: Project workspaces and Redi scope
tags: [projects, flower, storage, scope]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

An Environment owns each Project, which scopes metadata, versioned SOUL.md Redi roles, repository references, Materials, Automation, [terminal groups, sessions and views](../ui/terminal-session-groups.md#stores-and-authority), shared infrastructure references and installed-App entries. A Project narrows navigation and context without granting filesystem, process, network, provider or plugin authority. Floret remains the canonical owner of Redi conversations and execution.

# Contract

## Ownership and storage

Key by personal owner (namespace, Environment, actor) and stable Project ID. Keep projects.sqlite and materials/<project-id> under StateDir/apps/projects. Repositories are user-owned references. Never infer membership from path, name, cwd or remote.

Projects owns metadata, team, immutable role versions, work, assignments, decisions, [repositories and Materials](project-sources.md), App/resource references, encrypted connections and [channel accounts](project-channels.md), plus bindings between Redi roots and role versions. It does not own history, plugin state, remote infrastructure, callback files, Worker processes, Automation or PTYs.

## Redi membership

A Redi Worker uses a dedicated Floret host and persistent store per work item under apps/projects/worker-threads/{project}/{item}. Use only public runtime APIs. Bind continuation to a stable projection of owner, versioned role and grants, selected inputs, repository, working generation and effective model. Preserve the released key across conversation and display metadata changes. Only the current attempt may obtain an agent. Never recover unfinished effects by replaying the assignment. Worker threads have no Environment runtime entry, thread settings, observer or project role membership. Ordinary lists, search, events, unread counts and direct thread operations cannot reach them. Project runs expose the delegating thread, never the private thread ID.

Each Project has one [manager](project-management.md), not an Environment administrator. Forward X-Redeven-Project-ID through the Environment session proxy for history, live observation and turns. Authenticate owner and membership at list, detail, stream and mutation boundaries. An unscoped request sees only Environment roots. No cross-Project, cross-principal or missing-owner fallback. Resolve a child's canonical owner root first. Test browser proxy paths as well as HTTP.

Schema 26 maps one primary conversation per Project, role and role version. On upgrade pick the newest ordinary binding by creation time then ID. Never promote restricted work. The Project conversation endpoint returns only the authenticated owner’s current `role_homes` map, not paginated history. A role opens without creating a root. On first send POST `primary:true` with the original logical request ID, role and version. Serialize admission, validate settings on reuse, and bind uniquely in the intent transaction. Reject secondary creation, item-bound requests and answer forks. Keep prior versions and messages, not their revoked grants.

PATCH /_redeven_proxy/api/projects/{id}/extensions (schema 12) requires matching scope, interactive read/write/execute, current local lease where applicable, request ID and revision. Validate enabled Environment catalogs. Replace supplied skills, mcp_connections and agent_plugins groups only. Empty arrays clear; reject empty changes or Worker fields. Merge current selections by ID on every ordinary turn, including old chats. Independent role pins prevail even over newer shared revisions. Archived Projects, disabled roles and restricted deliveries do not inherit. Selection never installs or grants.

Before Floret activation, retire only untouched non-home Project drafts. Match owner, intent and local root. Exclude archived Projects, work links, decisions, assignments, deliveries, runs, modified settings, pins, upload references and child or side conversations. Require an idle initial Floret view without history, title, queue or interactions and an empty owned scratch directory. Use public Floret deletion before local cleanup; never infer deletion from a failed read. Keep request identities to reject replay. Preserve ordinary Redi, historical content and restricted execution.

Schema 28 stores optional role greetings separately from versioned instructions. Migrate existing teams without inventing greetings. A role change can set one line of up to 240 characters, clear it with an empty string or preserve it by omission. Display-only updates advance the Project revision without changing role version, primary binding or authority. Return greetings in the workspace, not in pinned role instructions.

## Role delegation and receipts

Project managers and specialists coordinate, not execute. Clarification, progress, decisions and project administration need no Worker. Delegate research, source analysis, writing, review, implementation and testing. If blocked, explain the missing authority or capability; never fall back to doing the task in the role. SOUL.md cannot override this policy.

Use one Projects binding for the role prompt, context and eligible functions, plus native input when permitted. [Business clarifications](project-questions.md) remain independent of the runtime wait. Authorize and execute the exact advertised name. Historical operations cannot be called. When reading older permission lists, worker_start requires both delegation and management. Recheck live authority at dispatch. Exclude generic agents, direct workspace and web tools, repository rules, skill activation and extensions, including on restored turns. This is a tool boundary, not a classifier of generated prose.

A role conversation coordinates requests over time. A thread is a Redi persistence identity, not a work item. Each outcome has its own goal, criteria and optional repository. Schema 25 moves ordinary links to project_conversation_work after the schema 24 grant migration. A conversation can coordinate many items and an item can span conversations. Keep reviewed deliveries and specialist assignments in dedicated single-item contexts. Never transfer their authority.

Use worker_start to record and delegate one new outcome under one effect. A later admission failure returns the recorded ID, not permission to replay. Use work_lookup for this role’s ordinary work or a linked item’s criteria. Use worker_control to open a parent, follow an existing ID, cancel or accept. Following neither launches work nor copies messages. Notes (up to eight, 512 characters each) reach review in worker_result, not a running process. Use worker_continue only after checking the exact item, scope, predecessor and evidence. See [routing](project-worker-routing.md) and [reports](project-management.md#assignment-lifecycle).

Only a full-access role root with Environment read/write/execute and a Floret-authorized effect can delegate. Match caller, role, item, adapter and any repository ID/path. No HTTP launch. Different items can run concurrently; a unique item/predecessor reservation fences competing continuations. Require the latest acknowledged terminal run; unknown state blocks redispatch. A stop request is not proof of exit.

Reserve `(thread, turn, tool call)` once, retaining role, repository, task, version and outcome. Floret owns invocation, output and original-thread continuation. Run outside the sending turn with workload admission and a timeout.

On macOS and Linux, built-in Redi, Codex, OpenCode, Pi, Claude Code and Antigravity CLI are available for [per-role Worker selection](project-worker-routing.md). The CLI owns [native permissions](project-worker-development.md). The picker reports availability and installed version. Do not infer tool or model support from version strings.

GET `/projects/{project}/work-items/{item}/runs` requires read, explicit Project scope and membership. Return newest first with model and admitted Redi tool names (schema 23). X-Redeven-Run-Revision waits up to ten seconds for progress or output. PID describes a live CLI only. Append /{run}/{afterSeq} for retained output on the bound thread. Recheck run and item. Inspection never invokes a role or changes review or receipt.

For live interactive owners with read/write/execute, include optional activity on the last page even at an unchanged cursor. Correlate updates within each attempt. Keep 96 steps with tool, status, basename or bounded command and output tail. Omit credential-shaped fields. Schema 27 saves one best-effort snapshot at settlement. A crash can lose live activity. Never use it for role context, receipt or verification.

Persist the item receipt before Floret notification. Check the latest attempt per item, not the newest run across a conversation. An eligible coordinator may follow and read a finished report in one turn; tool availability alone grants no access. A live read request must yield to notification without returning output. For a linked terminal run, worker_result records technical receipt on the final retained page, never by a separate model action. Record review and receipt atomically for completed nonempty output. Stopping requires full control. Readonly and approval-required conversations retain receipt-only access. Acceptance requires criteria evidence, latest completed attempt, reading the final chunk of its sealed complete output, and acknowledgment. Preserve each bounded output page and its next and final cursors in the role request. Reading an earlier page alone never completes review. Incomplete capture fails the attempt. Record thread and run. Interrupted or unknown never means success. Schema 6 retains legacy runs in their source conversation without inferring items. Projects never edits Floret history or invents user messages.

## Archive and authoring

Archive preserves data, bindings and user files. Block new writes, Redi admission, Automation authoring/admission and new terminal groups. Allow authorized reads, including structured POST history queries, and safe stop/pause of existing workflows. Do not kill, settle or transfer existing sessions or external work. Restore explicitly at the expected revision. Do not offer deletion without owner-specific preview and recovery.

`project_automation_create` requires an interactive full-access role root, authorized write, Environment read/write/execute, active binding and eligible background model, not a Worker. Derive immutable Project, role version, thread and work item from the binding. A Project/role request key rejects changed input or origin. Manual, daily and weekly flows start as drafts: no grant, run, publication or activation. Background tasks inherit neither chat nor permissions.

## Domain boundaries

Scope [Automation](automation-workflows.md) authoring, publications, schedules, runs, files, artifacts, extensions and designer threads. Project timers retain namespace and Project ID through admission and history. Match requests within that scope, not by bare occurrence ID. A revoked Project stops new admissions without erasing receipts.

Terminal owns scoped groups, PTYs and views. Even empty catalogs must match the scope. Only Environments have a default group. Use the active or first Project group for new shells and the exact repository path and group for repository launches.

# Boundaries

Provider-backed cloud discovery and platform connection selection are separate integrations. CLI version checks do not attest a logged-in subscription or service availability. Windows execution is unavailable. Do not substitute a terminal or unattended approval.

# Evidence

- internal/projects and internal/ai Project tests: ownership, mixed-scope upgrades (TestProjectConversationMigrationV24), draft retirement (TestProjectRetireUnusedRoleDraftsOnRestart), role tools, parallel receipts (TestConversationParallelWork), worker fencing and [delivery qualification](project-worker-development.md#evidence).
- App Server, terminal group catalog and TestProjectScheduleAtomicScopeAndRevocation: authenticated boundaries, scoped directories, occurrence replay and revocation.
