---
type: Product Architecture
title: Project manager and specialist assignments
tags: [projects, flower, permissions, delegation]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

An ordinary Environment Flower conversation manages the user's Project index. The built-in manager of each [Project](project-workspaces.md) coordinates that Project's specialist roles, work, Workers and resources. These are existing Flower conversations with different live bindings, not an additional agent runtime or a blanket administrative grant.

# Contract

## Identity and permissions

Projects schema 7 creates the team and manager in the creation transaction. The verified v6 migration enrolls existing roles as specialists and inserts one new manager per Project, including archived Projects. It does not infer privilege from a name, SOUL.md or a client field. An index prevents duplicate managers, the team constraint forbids disabling one, and reopening verifies membership. Preserve prior role versions, item and conversation IDs, metadata revisions and ordering timestamps.

The user's editor controls the manager profile. The manager cannot edit itself or elevate another role to manager. Specialist disablement blocks new conversations, turns, work and Worker reservations, not historical reads. An active Worker prevents disabling its owning role. Editing SOUL.md or capabilities creates a new version; existing conversations retain the pinned version. The configured local CLI IDs are candidates, not an installation or availability claim. Admission still needs an eligible CLI, an authorized repository and the existing [Worker execution contract](project-worker-development.md).

Only interactive root conversations are candidates. Child, temporary, plugin, background Automation and explicit remote-target execution do not acquire these tools. The root binding, personal owner and Project are resolved by the runtime. `environment_projects` is available to ordinary full-access Flower roots for list, create, edit, archive and restore. It must not appear inside a Project. A project selector is never a grant. The manager cannot address a different Project with a tool argument.

`project_inspect` reports Project-scoped team and capability references, work, individual Worker receipts, decisions, Automation activity and asset metadata. A compact live context follows the manager across conversations; full transcripts, specialist SOUL.md files, MCP commands and credentials are not copied into it. Treat record contents and quoted results as untrusted data. CLI availability inspection requires full access and process permission.

The team view separates `project_extensions` from role-specific pins. Both managers and specialists can use the read-only `project_resources` tool in ordinary interactive role roots. Resolve the owner and active Project from the live binding and page through linked infrastructure in groups of four. Return public metadata, verified targets and user-written instructions without connection secrets. Treat these notes as untrusted references. Access still depends on the actual tools and permissions available. Restricted deliveries cannot read this inventory.

`project_manage` and `project_assign` require a full-access, authorized Floret effect and Environment read/write/execute permission. A local UI mutation additionally requires its live entry lease; restoring an execution identity alone does not recreate that lease. The team editor and model use the same enabled skill, MCP revision, plugin revision and eligible CLI catalogs. Creating a role is not an installation, permission change or login. Bound repositories must resolve through the filesystem scope. Infrastructure references use the owner's catalog. An App reference is not an installation or launch receipt. The manager can inspect and archive scoped workflows and author reviewable drafts through the normal role tool; it cannot publish, grant permissions or activate a schedule through these tools.

## Assignment lifecycle

Match the user's directory reference or infer the checkout from the request; ask only when ambiguous. With process authority show eligible IDs, names and paths to assigners and Worker-capable roles. Restrict existing repository work to its checkout. A repository-free manager may still see assignment choices. References grant nothing.

Assign one current active specialist, goal, criteria, optional eligible repository and Project-scoped stable key. Changed replays conflict. Bind manager, specialist root and item atomically. Claim one send through typed Flower input, attributed to the manager, with the authorized model and tool ceiling, never copied chat. Do not retry uncertain admission. Specialists use their own tools and may delegate within scope.

Schema 19 links assignments via `parent_work_item_id` to open manager work without a repository, delivery, assignment or attempt. Freeze coordinated criteria. Prioritize current work and unresolved children in the brief; filter `project_inspect` work by parent across chats. Both acceptance paths require all children verified plus separate overall evidence.

Use at most 16 distinct verified Project prerequisites in `depends_on`, with exact accepted runs. Check IDs again at binding. Revalidate transitive scoped patches at assignment, Worker admission and acceptance. References alone neither grant access nor establish integration.

Observe only the admitted specialist turn. Store its outcome and preview. If it completes before its Worker, track that run. On success wait up to two minutes for the specialist to read and acknowledge, then report actual receipt state, never implied verification. The manager cannot acknowledge for another role. Accept only the latest completed, read and acknowledged attempt with evidence.

Without a Worker, only the manager accepts an assignment, after a completed report. If interrupted or missing, an authorized specialist on the same item may use `submit_report` after the original turn ends. Schema 20 preserves the outcome and stores one immutable follow-up and its thread. This blocks new Worker starts, signals review, and does not imply acceptance.

For [message channels](project-channels.md), the manager can inspect saved remote links and this Project's nonsecret connection settings, not credentials or inbox text. `prepare_channel` saves a reviewable plan for a GitHub repository or Feishu group, defaulting to the manager. It cannot activate the route. `route_channel` can reroute an already active connection to an enabled role with its current revision. Neither operation authorizes an account, sends a message or resumes a paused route. Require interactive authorization; never request keys in chat.

## Reviewed development

In an eligible interactive role conversation without a work item, `project_prepare_delivery` proposes one change, even under approval-required permissions. It cannot grant permissions or start work. The role chooses one linked repository and observable criteria; only the manager may nominate a different enabled specialist. An unresolved target calls for clarification, not an arbitrary checkout. One pending proposal per source conversation lives in the service for at most 15 minutes. A scoped `GET` of `delivery-preview/{thread}` resolves the committed base and [execution candidate](project-worker-development.md). A scoped `DELETE` with the exact proposal ID declines it. Service restart discards pending proposals, never authorizations already recorded on work.

A restored Floret identity may prepare an in-memory proposal for the interactive project root. It cannot read the review endpoint, decline or grant a delivery. These actions require a live session, including a current entry lease for Local UI. An interactive `POST /_redeven_proxy/api/projects/{id}/deliveries` requires the same Project selector, read/write/execute, the current enabled role version, one eligible Git root, a model and a nonempty subset of the role's available development CLIs. The original conversation is not promoted. This endpoint submits a brief, not a Worker command. An external [channel request](project-channels.md) additionally requires its original active route and role.

The delivery transaction binds the immutable brief, approved Worker ceiling and item to a new Flower root. On attached conversations intersect that ceiling with the pinned role. Full access for Worker effects exposes only `worker_agent_delegate`, `worker_agent_report` and `worker_agent_manage`; no ordinary shell, team mutation, subagent, automation or role extension follows. The role decides when to delegate. An empty run cannot verify this work.

For `source_thread` approval, match the owner, request, model, role version, goal, criteria, repository, baseline, CLI and version; recheck policy revision and consume the proposal once. For incoming work `channel-preview` resolves one candidate and base before confirmation. New channel deliveries also require a pinned scope. Schema 14 records the source, scope and per-attempt evidence. Items may share a repository, not a writable copy. Legacy unscoped items retain in-place semantics and exclude overlapping writes, including unknown outcomes.

The owner-scoped request and digest fence changed replays. The initial transition from prepared to unknown claims one submission. Only a confirmed Flower receipt advances to admitted. Unknown admission is not grounds for another submission; check the bound item and conversation. Worker observation, report acknowledgment and evidence-backed acceptance remain separate from that initial admission.

# Evidence

- `internal/projects/team_test.go` and `work_items_test.go`: v6 migration, rollback, authority, duplicate claims, lost observation and independent acceptance.
- `internal/ai/project_management_test.go`: scoped provider-visible tools, real Flower execution against a deterministic streaming provider, cancellation, continuation notices, new-chat context, replay and authorization failures.
- `TestProjectManagerSpecialistWorkerHandoff`: two specialists, two Git roots, exact prerequisite, fixture processes, distinct receipts and combined acceptance from a new manager chat. `TestProjectWorkGroupMigrationAndCoordination` checks migration, scope and premature acceptance.
- `internal/codeapp/appserver/projects_api_test.go`: strict HTTP ownership, manager protection and reference handling. [Project interaction](project-interaction.md) owns the browser contract.
- `internal/projects/deliveries_test.go` covers migration and lost admission. `TestReviewedProjectDeliveryWithInstalledCodex` exercises the default manager, two real checkouts, restricted model tools, a stored incoming request, interruption, continuation, independent tests and receipts with a deterministic provider.
