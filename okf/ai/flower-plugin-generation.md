---
type: AI Product Contract
title: Flower plugin generation
tags: [ai, flower, plugins, floret]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Flower authors through released ReDevPlugin CLI/SDK and matching guidance. Plugin Center owns dedicated conversations, while Floret retains canonical streaming, approvals and dispatch. Verified reports publish candidates without replacing a valid preview on failure. Upstream tooling owns validation/development lifecycle; applying candidates requires explicitly saved application state.

# Contract

## Upstream workflow and authority

Only authenticated active creation conversations discover/activate `redeven-plugin-authoring` and `plugin_author_*`; ordinary model requests omit both, while Settings may browse/disable the skill. Activation/dispatch use normal permissions. Installation coordinates derive from imported ReDevPlugin, without a second pin. Preserve project identity/data; new work chooses the smallest released template. Pure Web may use declared private resources without Worker; Workers require published WASM tooling/verified runtime. Missing capability stays explicit.

Author guidance must work with only the managed plugin project, published SDK, versioned tool guides and observed workspace reports. Describe capability choices by their technical requirements, never by a particular application's domain or workflow. Diagnose build stages and exact-preview observations before proposing a fix; unknown host behavior stays unknown. A source checkout is optional when investigating the host implementation.

Released tooling owns doctor, build/test/package, watching, persistent roots/candidates, fresh sessions, connection review and runtime preparation. Consume its reports rather than duplicating validators or supervisors. Qualify requested browser/WASM/business behavior separately. Build retains current drafts/frame; standalone CLI keeps manual Apply. Roots survive restart, reset is destructive, and connections retain review/grants/revocation.

One canonical [conversation](flower-plugin-conversations.md) and opaque workspace per draft. Exclude owned/deleting/deleted threads from ordinary pages and live inventory; advance past hidden pages. Empty reconnect baselines preserve embedded state. Ordinary thread references never adopt/delete; initial reference attaches only to first new-thread submission and clears on acceptance. Use ordinary Send/resources/approval/streaming; no fallback prompt. `/plugin` navigates before model configuration and never becomes a turn.

Authenticated runs resolve `plugin.author` into shared `work_binding` ModelContextSnapshot; Floret chronologically compares/adopts it. Unchanged guidance adds no reference, ordinary threads omit it, and history persists. Turns/input/approval/compaction/Goal continuations use authenticated environment HTTP, never synthetic Local UI authority. Freeze exact canonical create command before thread creation, bind owner/user/environment before root settings; reused IDs cannot adopt unrelated work. Reopen/delete reconciles interrupted settings admission under the same request without replaying a turn.

Keep each thread's [working directory](flower-task-files.md) separate from the explicit platform-resolved source target. Exclude other projects/platform state/task directories; ordinary effect approval applies. Admitted builds/capture may finish after disconnect under original user/environment and current policy, without reviving expired sessions. Explicit Retry uses current authority and preserves options/failed record. Re-review session-bound install readiness after reconnect. Status/initialize/rename/build/capture require the owned thread; names confer no installed authority.

## Capability references and preview facts

`plugin_author_get_status` returns released guide catalog and exact `author_preview`. `plugin_author_read_guide` requires owned thread/read permission, accepts only catalog ID, returns imported version/reference, declarations and Redeven notes for trusted settings. Generic SDK guidance remains upstream. Docs are context, not requests or grants.

Inspection binds artifact/generation/instance/hash/auth revisions/time. Binding alone declares no method. A declared method backed by a development resource needs no installation grant. Distinguish `method_not_declared`, policy denial, absent adapter, `unavailable` inspection and `not_applied`. Filters report exact matches; partial output retains identity, blockers, counts and full result. Historical rejections include method/reason/time/validated error code, not prompt/reply, and do not decide current admission. Use [preview checks](../ui/plugin-creation-interaction.md) then exercise the real flow; neither inspection nor `ready_for_install` proves completion. Configuration uses released `agent.configure` and trusted review/save. Inspection has no side effects.

## Candidate and installation lifecycle

Changed release bytes require higher source SemVer with stable identity; same-version preview iteration is allowed. Build/capture use released Host inspection against formal installation, retaining `ready_for_install`/structured `installation_check` even with truncated logs. Rejected packages require repair. Readiness cannot install/grant/change frames. Build is an ordinary Floret effect; stages distinguish passed/failed/interrupted/not-run. Packaging proves no business/browser correctness.

Request a small useful runnable version and early validated build, not guaranteed latency. Untouched templates, unrelated demos and unlabeled fabricated data are not progress. Simple changes need no milestone; preview never replaces acceptance. [Build visibility](../ui/plugin-build-visibility.md) remains unshipped.

Deletion durably freezes admission, reconciles pending create, cancels/deletes owned thread, then closes/removes workspace; interrupted cleanup resumes stage. Unknown formal install outcomes reconcile before removal; installed instances remain. Legacy direct deletion follows the same review.

## Visual revision

[Visual comments](../ui/plugin-visual-comments.md) owns capture, restore and review; the [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted selection and coordinates. Admit original, annotated PNG and text together in the immutable comment outbox, independent of composer. Unknown receipts reuse command/attachment IDs; upload failure sends no partial text. Ordinary image preparation presents matching annotation, original and bounded metadata as historical evidence, never current selectors or authority. Installation remains separate; repair uses no synthetic workspace reference.

## Delivery

Before first runnable milestone, author purpose-specific self-contained `ui/assets/plugin-icon.svg`; locked build renders/packages 256×256 PNG and SVG with `presentation.icon.path=ui/assets/plugin-icon.png`. Tests verify alignment; missing/invalid/stock/disguised-raster icons fail delivery. Inspect 16/24/32px in both themes, forbid active/external SVG resources and preserve icon identity on unrelated edits. This Flower policy does not change platform PNG/WebP admission or its rejection of SVG surface icons; shared conversion/admission changes require upstream release.

Ordinary tools perform authorized local work; deliver sources/packages to the user's destination. Center inspects exact bytes for installation review. Install approval, execution grants and auto-update eligibility are separate. Ordinary packages require no publisher-signature admission; platform/runtime releases retain verification. No second approval wait, Floret bypass, timeline edits or audit-to-activity conversion. Reconcile uncertain effects; approvals await canonical resolution. Host skill requires compact theme-aware content-first UI without duplicate chrome/cards. State visible results/checks, with identities/stages inspectable; inspect real sandbox content because fixture screenshots establish geometry only.

# Boundaries

No direct registry writes, minted tokens, product-route asset exposure, inspection/source-policy bypass, broker-external grants or business adapters before platform context. Fix shared mechanics upstream. Development runtime evidence cannot replace release signing/packaging.

# Evidence

`author_capabilities_test.go` checks that a declared method can run without stored grants and that an undeclared method is diagnosed correctly. Final-encoding tests preserve exact identity, partial markers and full output. Author browser acceptance covers first use with no grant prompts, formal install review and deterministic native execution.

`system_skills/redeven-plugin-authoring/SKILL.md` and AI authoring tests own guidance/scope. `author_icon_qualification_test.go` checks packaging, not aesthetics. `PluginFlowerAdmission` uses fixtures; `PluginCanvasWorkflow` verifies real WebGL annotation. `desktop/scripts/check-plugin-comment-capture.mjs` verifies post-query-navigation compositor capture excludes chrome. `plugin_comment_image_integration_test.go` verifies immutable image admission and restart bytes.
