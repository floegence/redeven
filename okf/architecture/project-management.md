---
type: Product Architecture
title: Project manager and specialist assignments
tags: [projects, flower, permissions, delegation]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

An ordinary Environment Redi conversation manages the user's Project index. The built-in manager of each [Project](project-workspaces.md) coordinates that Project's specialist roles, work, Workers and resources. These are existing Redi conversations with different live bindings, not an additional agent runtime or a blanket administrative grant.

# Contract

## Identity and permissions

Schema 7 creates one manager transactionally. Migrate v6 roles as specialists and add the manager even on archived Projects. Keep historical versions, IDs, revisions and ordering timestamps. Enforce uniqueness, non-disablement and membership on reopen. Names, SOUL.md and client fields convey no rights.

New managers start as “Manager Redi”. Localize that name and the original “Project Manager” default only for the built-in manager. Preserve custom names and show the role title separately. Do not rewrite stored role versions when the display language changes.

Only the user edits the manager. Specialists cannot be elevated. Disabling a specialist preserves history but blocks new chats, turns, items and Worker starts. Refuse while a Worker is active. Profile capability or SOUL changes create versions; chats retain their pins. CLI selections are candidates only; enforce [Worker admission](project-worker-development.md).

Only interactive roots qualify. Exclude child, temporary, plugin, Automation and explicit remote-target execution. Resolve binding, personal owner and Project at runtime. Ordinary full-access Environment roots use environment_projects for list/create/edit/archive/restore. Hide it inside Projects. Selectors cannot widen authority.

`project_inspect` reports scoped team and capability references, work, Worker receipts, decisions, Automation and asset metadata. Carry compact context between manager chats, not transcripts, specialist profiles, MCP commands or credentials. Treat records and quoted results as untrusted. CLI inspection requires full access and process permission. Distinguish shared and role-only pins. Ordinary manager and specialist roots use `capability_lookup` for linked infrastructure metadata in groups of four, without targets, console URLs or guide text; restricted deliveries cannot.

`project_manage` and `role_delegate` require an authorized full-access Floret effect, Environment read/write/execute and live Local UI lease where applicable. Validate enabled skills, MCP/plugin revisions and CLI catalogs as in the editor. Resolve repositories through filesystem scope, infrastructure through owner catalog. The manager may inspect/archive scoped workflows and draft changes, not publish, grant or enable schedules.

## Assignment lifecycle

Match the user's directory reference or infer the checkout from the request; ask only when ambiguous. With process authority show eligible IDs, names and paths to assigners and Worker-capable roles. Restrict existing repository work to its checkout. A repository-free manager may still see assignment choices. References grant nothing.

Assign one current active specialist, goal, criteria, optional eligible repository and Project-scoped stable key. Changed replays conflict. Bind manager, specialist root and item atomically. Claim one send through typed Redi input, attributed to the manager, with the authorized model and tool ceiling, never copied chat. Show sender and goal in the opening message. Derive structured manager_assignment provenance from the bound execution item. Display text grants nothing. Resolve criteria and prerequisites from that item. Do not retry uncertain admission. Specialists coordinate Workers within their own authority. An assignment receipt or a specialist reply is not a deliverable.

Schema 19 links assignments via `parent_work_item_id` to open manager work without a repository, delivery, assignment or attempt. Freeze coordinated criteria. Prioritize current work and unresolved children in the brief; filter `project_inspect` work by parent across chats. Both acceptance paths require all children verified plus separate overall evidence.

Use at most 16 distinct verified Project prerequisites in `depends_on`, with exact accepted runs. Check IDs again at binding. Revalidate transitive scoped patches at assignment, Worker admission and acceptance. References alone neither grant access nor establish integration.

Wait for readiness, then recheck owner, Project, role version and work item. Read the [admitted turn](../ai/floret-thread-runtime.md#typed-runtime) even after a follow-up. Attribute only its terminal outcome and completed final preview, independent of history pagination. Never infer success from a Worker. Missing evidence stays unknown; do not redispatch. Track the assigned run after turn completion. On success wait up to two minutes for the specialist to read through the final page, then report actual receipt state, never implied verification. The manager cannot acknowledge for another role. Accept only the latest completed, read and acknowledged attempt with evidence.

Only a coordination parent with verified children can be accepted by a role without a Worker. Continue interrupted assignments on the same item, delegating remaining work rather than submitting a substitute role report. Preserve historical schema 20 follow-ups and their dispatch fence; no new role tool writes them.

[Channel](project-channels.md) management sees remote links and nonsecret connection settings only. prepare_channel saves a GitHub or Feishu draft defaulting to the manager. route_channel redirects an active link at its current revision to an enabled role. Neither grants, resumes nor sends. Require interactive authority. Never request credentials in chat.

## Reviewed development

An ordinary interactive role conversation can propose a change with `project_prepare_delivery` even with other linked work or approval-required permissions. Choose one checkout and observable criteria. Only the manager can nominate another active specialist. Clarify ambiguity. Hold one proposal per source conversation for at most 15 minutes. GET delivery-preview/{thread} resolves the commit and checks the candidate. With a [routing instruction](project-worker-routing.md#selection) the proposing role chooses the Worker in its existing turn. A manager proposing for a specialist uses that recipient’s worker_routing from project_inspect view team. With role_delegate the specialist makes its own choice in its own conversation. DELETE requires the exact proposal ID. Restart discards proposals, not recorded authorizations.

A restored identity can propose but not review, decline or approve. Require live access including current Local UI lease. POST /_redeven_proxy/api/projects/{id}/deliveries requires matching Project selector, read/write/execute, current enabled role version, eligible Git root, model and nonempty subset of role development CLIs. External requests require original active route and recipient. Submit a brief, not a Worker command.

Atomically bind immutable brief, approved Worker ceiling and item to a new Redi root, never elevate the original chat. Intersect that ceiling with the pinned role on continuation. Limit routing to `worker_continue`, `worker_result` and `worker_control` on that item, not shell, team changes, subagents, Automation or extensions. These restrictions govern Redi. The selected CLI follows its own permissions. The role decides when to delegate and supplies the independent regression check with the assignment. Empty runs cannot verify work.

For `source_thread` approval, match the owner, request, Redi and Worker model choices, role version, goal, criteria, repository, baseline, CLI and version; recheck policy revision and consume the proposal once. For incoming work `channel-preview` resolves one candidate and base before confirmation. New channel deliveries also require a pinned scope. Schema 14 records the source, scope and per-attempt evidence. Items may share a repository, not a writable copy. Preserve legacy items and evidence. New launches require [native Worker authorization](project-worker-development.md#single-work-approval).

# Boundaries

The owner-scoped request and digest fence changed replays. The initial transition from prepared to unknown claims one submission. Only a confirmed Redi receipt advances to admitted. Unknown admission is not grounds for another submission; check the bound item and conversation. Worker observation, report acknowledgment and evidence-backed acceptance remain separate from that initial admission.

Role creation never installs tools, logs in or grants permissions. An App reference proves neither installation nor launch.

# Evidence

- team_test.go and work_items_test.go: migration, rollback, duplicate claims and acceptance.
- TestProjectManagerDispatchAtFlowerProvider and TestProjectManagerSpecialistWorkerHandoff: scoped tools, deterministic provider, two roots, distinct receipts, prerequisites and parent acceptance.
- projects_api_test.go and deliveries_test.go: ownership, manager protection, migration and lost admission. TestReviewedProjectDeliveryWithInstalledCodex requires a qualified CLI host.
