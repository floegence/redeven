---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-11-14"
---
# Summary

Automation owns definitions, control graphs, run context and files; ReDevPlugin owns durable scheduling and published agent.work. Canonical Floret owns admission, execution, approval and observation, with no second model runtime. Tessiven business linkage is deferred.

# Contract

## Definition and authorization

Ownership comes from the authenticated user and Environment, never request fields. Drafts grant no execution; incomplete drafts, including zero-node canvases, use revision compare-and-swap. Zero-node drafts persist and return `nodes: []`, including when a creation/save request omits nodes or supplies null; creation identity still hashes the original request. They can be saved and reopened; publication still requires a valid nonempty DAG. Publication validates the DAG, model, directory, tools and result schemas and requires an explicit expiring grant. Republishing retains prior run grants; revoke disables every version.

Designer reads expose the complete structured schema, definition and current publication validation issues at the model boundary. The schema declares each control kind's required configuration. Save acknowledgements report the exact new revision and remaining issues without echoing the definition; saving an incomplete draft is not evidence that the design is ready. Flower resolves reported issues before claiming readiness. Explicit reads retain complete definition content rather than a generic head/tail preview.

Runs pin publication, purpose, scheduled time and request identity. Repeated requests return their receipt; changed payloads conflict. Receipt reads authorize no new effects. Changed drafts require publication before Run or schedule enablement. Archive retains history and stops admission.

Before admission/effects, reconstruct authority from the versioned grant and current Environment cap. Channel-free effects require an owner-bound thread and current delegation, never just an automation label. Local UI grants retain its exact synthetic user/environment/namespace/app identity; that identity is distinct from the Runtime public ID. Background admission accepts that exact principal without carrying channel or admin authority, and still rechecks expiry, revocation and current policy caps. Interactive effects still require channels. Persist no bearer/admin/platform-model/Desktop authority; background models exclude interactive platform/Desktop sources. Revocation fences effects and requests canonical cancellation.

## Scheduling

Format 2 has explicit manual, schedule, event, call and completion triggers. A selected entry activates its reachable branch; alternate entries do not execute. Inputs follow a published JSON schema; scheduled triggers retain default input. Authenticated invocation uses the existing full-permission session boundary, not a public webhook or a reusable browser bearer.

Published scheduling owns interval/completion-relative/daily IANA-timezone cadence, missed/overlap policies, bounded queue, claim identity and recovery. Plans pin immutable publications. Preview uses the same calculation without enabling. Pause changes future scheduling independently of unsaved edits and retains admitted work. Concurrent unresolved runs, including unknown effects, consume bounded capacity. Queue admission preserves original input and FIFO order. Completion triggers have capacity one and pause on failure unless explicitly configured to continue; run-count and stop-time limits stop future admission. Republished trigger settings must be explicitly enabled.

Scheduler claim IDs are product run request IDs. Dispatch checks plan revision, publication and authority. Lost responses reconcile against retained admissions; known runs are never resubmitted. Only absence of that exact request in the exclusive workflow store proves not_committed. Unknown canonical effects remain unknown; error wording never establishes retry safety.

## Execution and context

Format 2 authoring has six types: trigger, task, parallel, condition, loop and wait. Business actions are instructions or exact authorized tools on tasks. Parallel/loop blocks contain nested DAGs with local node identities; an optional item list runs the entire subgraph for each stable item. An absent item list runs the subgraph once; an explicit empty list runs no work. Conditions have explicit true/false exits; downstream convergence ignores unselected paths while retaining failures. Loops preserve iterations and stop at a configured condition or count; unmet conditions at the limit fail visibly. Depth, node count, item count, concurrency and total expansion are bounded.

Time, event and approval waits persist without occupying a model slot. Repeated resume identities preserve the same input; changed input conflicts. Condition comparisons and resume identity preserve JSON number precision, including nested values. Retry preserves successful unchanged siblings and retries affected work, retiring stale child graphs when dependencies change. Unknown effects never replay. Admissions recheck cancellation/deadline/dependencies; cancellation stays monotonic through authorization.

One run-level context revision spans goal, pinned definition, scheduled time, findings, decisions, results, requirements and source uncertainty. Bounded briefs reference paged contributions/materials; format-2 configuration lives in captured material files. Control receipts retain bounded counts and gap IDs instead of copying child evidence; original task results remain in shared-context pages. The model receives the complete bounded page and its continuation cursor; external content grants no authority. Contributions name the actual attempt/read basis; changed content under repeated IDs conflicts. New requirements retain history, invalidate stale results/artifacts and fence late outputs.

Flower nodes use separate execution threads with shared workflow context. Canonical ThreadModelContext snapshots and UsedAt/UsedByRequestID prove loaded context; briefs alone do not. Mutation receipts are compact; evidence requires explicit reads. Results remain candidates until canonical success and output-schema validation.

A fixed-tool task executes through canonical Flower with an exact name/arguments constraint and at most one retained invocation identity. It still uses the configured model to invoke that tool; there is no alternate direct effect dispatcher. The retained canonical tool result, not model prose or a later response failure, determines success once the turn is terminal. Full tool receipts are retained atomically in run files; shared context holds their bounded identity/path and the original turn outcome. Confirmed success is never marked replayable because of result size or model-response failure. Its output schema is the tool receipt; user output schemas belong to Flower tasks. Changed arguments, second calls, missing results and uncertain effects fail closed.

Each run has a retained directory under its configured output root, independent of the project/source directory. `inputs/` retains input JSON, reference bytes and a digest/time/source manifest; `steps/<execution-node>/attempt-N/` isolates attempts; `shared/` is explicit collaboration and `outputs/` holds arbitrary files. These directories are not an OS sandbox. Fixed files are captured at publication; latest files are captured when the run workspace becomes ready, with scope revalidation. Text and locations are untrusted. URL/directory digests describe retained locations, not fetched remote contents. Nested scope IDs and hashed filenames prevent collisions. Missing/replaced roots block visibly; file browsing cannot traverse outside the identity-bound root. Existing format-0 publication history retains its original fixed read, escaped HTML and artifact semantics.

## Shared Flower execution

[Flower work profiles](flower-work-profiles.md) own the common owner/profile boundary and installed-plugin Agent capability. Automation reuses these contracts without introducing a Tessiven business link or a second Agent runtime.

## Persistence and lifecycle

Redeven owns/process-locks StateDir/apps/automation/workflows.sqlite. Atomic verified migration precedes readiness: 1→2 retains versioned grants; 2→3 recovers draft/publication revision from definitions; 3→4 converts only editable non-plugin drafts to generic tasks/blocks, removes structural joins, preserves templates as references and fences old grants. Old publications/results stay unchanged; active work requests cancellation under its original canonical identity. Converted drafts need review and explicit republication. Plugin analysis stays unchanged. Unsupported state stays unchanged. Published scheduling migrates opaque schedules.sqlite; Floret storage stays opaque.

Migration 4→5 repairs null/missing node collections in retained drafts to `[]`, including empty canvases converted by 3→4. It preserves revisions, timestamps, original creation request hashes, publications, grants, runs and work threads. Startup verifies the repaired collection contract before exposing workflows to the renderer.

Shutdown stops scheduling, drains the controller, stops AI execution, then closes product stores. Model-service generations are acquired through the existing readiness lease, not retained across replacement.

# Boundaries

[Automation interaction](automation-interaction.md) owns canvas, reference editing, run files, readiness and floating-surface behavior. The execution definition excludes viewport/layout state. UI drafts and offline intents grant no execution authority.

# Evidence

- internal/automation: recursive graphs, trigger admission/dedupe/queue/pause, condition convergence, retry siblings, loop limits, wait restart/input identity, empty collections, workspace snapshots/path isolation and migration tests. internal/codeapp/automation_migration_test.go covers real startup/restart from schemas 1/2/3, retained drafts/publications and fenced migrated grants and byte-identical unsupported-state rejection.
- internal/automation/blank_definition_test.go and internal/codeapp/appserver/automation_test.go cover empty draft write/list/detail/save responses, schema 3/4 repair, repeated restart and original-request retries. Electron qualification with actual Desktop-mode Runtime and a copied schema-4 database reproduces the old page boundary and verifies repaired library/editor/Flower startup through real HTTP and storage.
- internal/flowerwork, internal/ai/automation*: profiles, canonical isolation and real-provider qualification.
- internal/ai/automation_generic_test.go: real canonical tool execution, exact argument rejection, run files and final model-visible reference/context receipts using a local scripted provider.
- internal/ai/automation_test.go: incomplete triggers remain editable, model-visible reads retain schema and diagnostics, corrections return the new revision and clear issues without granting execution.
- internal/ai/flower_work_test.go and internal/automation/engine_test.go: declaration conformance, ordinary-chat isolation, required results and canonical publication failures.
- internal/codeapp/automation*: authority, fixed tools and scoped scheduled reports.
- internal/automation/plugin_result_test.go and internal/redevpluginintegration/agent_work*: submission/publication limits, persisted encoding, installed-host result delivery, model-visible correction, retained history and review/revocation. Bridge qualification uses a local scripted provider with real Floret and the installed host.
- internal/envapp/ui_src/src/ui/automation: API/localization and browser acceptance for editing, scheduling/grants, conflicts, read-only access, 500 parallel items, sandboxed reports and responsive themes. AutomationFlower.browser.test.tsx exercises canonical composition, retained drafts and dedicated-thread submission.
- internal/envapp/ui_src/src/ui/pages/EnvAutomationPage.readiness.browser.test.tsx: startup, reconnect, stale-read cancellation, API errors and header geometry through the real session binding. EnvAppShell.flowerCompanion.browser.test.tsx covers companion ownership on Automation/Tessiven.
