---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Automation owns definitions, context and artifacts; ReDevPlugin owns durable scheduling and published agent.work. Canonical Floret owns admission, execution, approval and observation, with no second model runtime. Tessiven business linkage is deferred.

# Contract

## Definition and authorization

Ownership comes from the authenticated user and Environment, never request fields. Drafts grant no execution; incomplete drafts, including zero-node canvases, use revision compare-and-swap. Zero-node drafts can be saved and reopened; publication still requires a valid nonempty DAG. Publication validates the DAG, model, directory, tools and result schemas and requires an explicit expiring grant. Republishing retains prior run grants; revoke disables every version.

Runs pin publication, purpose, scheduled time and request identity. Repeated requests return their receipt; changed payloads conflict. Receipt reads authorize no new effects. Changed drafts require publication before Run or schedule enablement. Archive retains history and stops admission.

Before admission/effects, reconstruct authority from the versioned grant and current Environment cap. Channel-free effects require an owner-bound thread and current delegation, never just an automation label. Interactive effects still require channels. Persist no bearer/admin/platform-model/Desktop authority; background models exclude interactive platform/Desktop sources. Revocation fences effects and requests canonical cancellation.

## Scheduling

Published scheduling owns interval/completion-relative/daily IANA-timezone cadence, missed/overlap policies, bounded queue, claim identity and recovery. Plans pin immutable publications. Preview uses the same calculation without enabling. Pause changes future scheduling independently of unsaved edits and retains admitted work.

Scheduler claim IDs are product run request IDs. Dispatch checks plan revision, publication and authority. Lost responses reconcile against retained admissions; known runs are never resubmitted. Only absence of that exact request in the exclusive workflow store proves not_committed. Unknown canonical effects remain unknown; error wording never establishes retry safety.

## Execution and context

Nodes support fixed tools, Flower, bounded parallel items, conditions, joins, HTML and local artifacts. Structured results expand stable item IDs. Partial joins require minimum success and retain gaps. Retry preserves successful siblings, invalidates descendants and never replays unknown effects without reconciliation. Admissions recheck cancellation/deadline/dependencies; cancellation stays monotonic through authorization.

One run-level context revision spans goal, pinned definition, scheduled time, findings, decisions, results, requirements and source uncertainty. Bounded briefs reference paged contributions/materials; external content grants no authority. Contributions name the actual attempt/read basis; changed content under repeated IDs conflicts. New requirements retain history, invalidate stale results/artifacts and fence late outputs.

Flower nodes use separate execution threads with shared workflow context. Canonical ThreadModelContext snapshots and UsedAt/UsedByRequestID prove loaded context; briefs alone do not. Mutation receipts are compact; evidence requires explicit reads. Results remain candidates until canonical success and output-schema validation.

Fixed HTTP reads use the existing host transport, no ambient headers, no redirects, a 25-second deadline and a 48-KiB body bound. Container reads use the existing product resource adapter. HTML rendering uses escaped Go templates with an enforced 2-MiB output bound. Artifacts retain content, digest and context revision; previews use sandboxed frames with restrictive document policy. Delivery currently saves a local retained artifact, not email or remote publication.

## Unified Flower profiles and plugin work

flowerwork resolves one owner-bound thread profile: plugin authoring, Tessiven design, workflow design/execution or plugin analysis. Profiles supply guidance, tools, skills, result contracts and context references. Product stores retain lifecycle; Floret retains history, without a parallel ledger. Ordinary chats expose no owner-specific tools.

One profile catalog drives tool scoping, model-visible skill discovery and explicit skill activation. A new declared capability needs no business-name branch in these selectors. Owner adapters still validate live domain ownership; declarations never grant permission. Resolve work once when collecting a model-context snapshot and fail closed on an unavailable or conflicting owner.

Typed result contracts declare kind, requirement, submission tool and domain guidance in canonical model context. Interactive discussion may finish without an artifact; existing Tessiven and ReDevPlugin owners validate their own versions/packages. Automated node results are required: the existing publication boundary validates the submitted candidate against the pinned node schema after canonical completion. Missing/invalid results fail; failed or unknown canonical turns never publish a candidate as successful. No extra turn lifecycle or artifact database is introduced.

Design reads/saves drafts without enabling execution. Workflow controls own run threads, rejecting ordinary chat mutation/fork/retry/queue/goal/subagent/computer/upload takeover. Tools recheck permissions and the original grant. Unattended Floret disables user input; optional Goal and all built-ins obey the exact final allowlist.

Installed plugins use published agent.work through the platform bridge. Retain its exact binding; revalidate instance/fingerprint/revisions/permissions/expiry before continuation. Plugin owner fields/new bindings cannot renew authority. Each request creates visible host review and permits at most one run after user model/directory selection and authorization. Analysis uses provided materials without arbitrary tool grants; author preview cannot borrow installed-host authority.

Plugin analysis results must also fit the published agent.work response schema. Submission and canonical publication validate the stored JSON representation, including persistence escaping, through the upstream validator; maxLength counts Unicode characters, not UTF-8 bytes. Rejected submissions retain no candidate and return schema feedback for correction. Ordinary workflow submission keeps its 65,536-byte limit. Reads deliver valid retained results intact; a completed historical run with an undeliverable or missing result returns WORK_UNAVAILABLE without rewriting history or replaying work.

## Persistence and lifecycle

Redeven owns/process-locks StateDir/apps/automation/workflows.sqlite. Atomic verified migration precedes readiness: 1→2 retains versioned grants; 2→3 recovers draft/publication revision from definitions, keeping changed drafts unpublished. Unsupported state stays unchanged. Published scheduling migrates opaque schedules.sqlite; Floret storage stays opaque.

Shutdown stops scheduling, drains the controller, stops AI execution, then closes product stores. Model-service generations are acquired through the existing readiness lease, not retained across replacement.

# Boundaries

The library uses the shared resource header above scrolling starters, search, filters and graph previews. Reads/polling wait for authenticated Environment readiness; disconnect cancels observations and fences late results without unmounting the editor. Recovery reloads data without replaying mutations. Loading never claims an empty collection; read failures offer explicit retry. The editor uses published Floe InfiniteCanvas, FloatingWindow and SurfaceFloatingLayer. A scheduler clock identifies Automation; work types use distinct colored glyphs. A typed bottom dock supports click/drop placement; nodes support dragging, keyboard movement, accessible context actions and cycle-safe dependency connections. Viewport and node positions live in owner/environment/workflow-scoped UI storage, not the execution definition. Definition and layout edits share bounded undo/redo; tab changes retain the canvas and history.

Separate floating inspectors own nodes and workflow settings. Titles edit inline, types use the titlebar and dependencies use node chips. Starters use the user's language; schema fields retain machine names. Typed tool/parallel/condition fields synchronize JSON; removing nodes/items clears only obsolete validation. JSON, schemas and execution limits expand on demand; workflow settings prioritize goal, model and directory.

Blank workflows show name, settings, a centered Flower composer and a secondary dock; execution controls appear when steps exist. First submission moves the same composer into a floating conversation; existing history restores the transcript. Manual placement dismisses the entry without losing drafts. Flower owns content/draft identity; Floe owns presence, interrupted transitions and reduced motion. Closing retains content beyond exit; initial entry follows the canvas tab. The global companion yields as on Tessiven while ordinary chat drafts remain mounted.

Artifact review offers selectable documents, sandboxed preview and authenticated download; selection survives polls but resets across runs. Empty delivery omits unavailable controls. Schedule, authorization and conflict windows keep actions in fixed footers. Windows retain presentation through exit/reopening; closed layers stay inert. Pickers/checkboxes use published Floe controls. Cadence edits invalidate even late previews. Authorization separates routine configuration from workflow management; deletion requires global modal confirmation. Conflict review compares properties/steps, with full definitions on demand. History uses compact rows with expandable results. Scheduling, grants, history, context and artifacts remain distinct, responsive, localized actions.

Conflicts retain drafts; rebasing requires saved-version review, replacement is undoable and concurrent writes still conflict. Late loads/saves preserve edits; polls cannot regress run revision. Local drafts, layouts and offline intents grant no execution authority.

# Evidence

- internal/automation: definition/context/grant/engine/migration tests. internal/codeapp/automation_migration_test.go covers real startup/restart from schemas 1/2, retained drafts/publications/grants and byte-identical unsupported-state rejection.
- internal/flowerwork, internal/ai/automation*: profiles, canonical isolation and real-provider qualification.
- internal/ai/flower_work_test.go and internal/automation/engine_test.go: declaration conformance, ordinary-chat isolation, required results and canonical publication failures.
- internal/codeapp/automation*: authority, fixed tools and scoped scheduled reports.
- internal/automation/plugin_result_test.go and internal/redevpluginintegration/agent_work*: submission/publication limits, persisted encoding, installed-host result delivery, model-visible correction, retained history and review/revocation. Bridge qualification uses a local scripted provider with real Floret and the installed host.
- internal/envapp/ui_src/src/ui/automation: API/localization and browser acceptance for editing, scheduling/grants, conflicts, read-only access, 500 parallel items, sandboxed reports and responsive themes. AutomationFlower.browser.test.tsx exercises canonical composition, retained drafts and dedicated-thread submission.
- internal/envapp/ui_src/src/ui/pages/EnvAutomationPage.readiness.browser.test.tsx: startup, reconnect, stale-read cancellation, API errors and header geometry through the real session binding. EnvAppShell.flowerCompanion.browser.test.tsx covers companion ownership on Automation/Tessiven.
