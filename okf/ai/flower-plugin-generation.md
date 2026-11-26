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

Only authenticated active creation threads discover `redeven-plugin-authoring` and `plugin_author_*`; ordinary requests omit both. Settings may browse/disable the skill. Enforce normal tool permissions. Use the imported version's guides and reports without requiring a host checkout. Preserve project identity and data; choose the smallest released template by technical requirements. Pure Web can use declared private resources without a Worker; WASM needs published tools and a verified runtime. Report missing capability, not assumptions about host behavior.

Upstream owns doctor/build/test/package, watch, development roots, candidates and sessions; do not duplicate validation or supervision. Keep good frames and drafts through builds. Roots survive restart; reset is destructive. Standalone CLI Apply is manual; connections require review.

Each draft binds one canonical [conversation](flower-plugin-conversations.md) and opaque workspace. Filter owned, deleting and deleted threads from ordinary inventory, paging past hidden entries. Empty reconnect baselines preserve embedded state. `/plugin` navigates before model setup; ordinary thread references attach only to first new-thread send, never adopt/delete. No synthetic prompt.

Resolve authenticated `plugin.author` into `work_binding` ModelContextSnapshot; Floret adopts chronological changes and retains history without duplicate refs. Continuations use authenticated Environment HTTP, not synthetic Local UI. Freeze create command, bind owner/user/Environment before root settings, reconcile interrupted settings with original request and no turn replay. Keep thread [working directory](flower-task-files.md) separate from platform-resolved source. Restrict tools to owned targets. Accepted builds/captures may finish under original owner and current policy after disconnect. Explicit retry preserves failed record/options, uses current authority; re-review session-bound install readiness. Names confer no authority.

## Capability references and preview facts

`plugin_author_get_status` returns released guide catalog and `author_preview`. `plugin_author_read_guide` requires owned thread/read permission and catalog ID. Return version, declarations, upstream reference and host integration notes; docs grant nothing.

Bind inspection to artifact, generation, instance, hash, auth revisions and time. Binding alone declares no method; declared development resources need no installation grant. Separate undeclared, denied, missing adapter, unavailable and unapplied. Filter exact matches; retain identity, blockers, counts and complete result behind bounded output. Historical rejections show method/reason/code/time, never private conversation or current authority. Use [preview checks](../ui/plugin-creation-interaction.md) and exercise the actual flow. Inspection has no effects; use released `agent.configure` for trusted configuration.

## Candidate and installation lifecycle

Same-version preview iteration is allowed; changed release bytes need higher source SemVer and stable identity. Released Host inspects builds/captures for formal installation. Keep `ready_for_install` and structured `installation_check` even when logs truncate. Distinguish passed/failed/interrupted/not-run; repair rejected packages. Readiness changes no frame or grant. Request useful runnable milestones, not stock demos, invented data or per-edit builds. [Live build visibility](../ui/plugin-build-visibility.md) remains unshipped.

Deletion freezes admission, reconciles pending create/install, cancels/deletes the owned thread, then removes its workspace. Resume interrupted cleanup by stage; unknown install must reconcile first. Installed instances survive. Legacy deletion uses the same review.

## Visual revision

[Visual comments](../ui/plugin-visual-comments.md) owns capture and review; [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted selection/coordinates. Freeze original, annotated PNG and text together outside composer. Upload failure sends nothing partial; unknown receipts reuse command/attachment IDs. Treat snapshot as evidence, not a current selector or installation grant.

## Delivery

Before first runnable milestone author a purpose-specific self-contained `ui/assets/plugin-icon.svg`. Locked build packages SVG and 256×256 PNG with `presentation.icon.path=ui/assets/plugin-icon.png`. Reject stock, invalid, active/external or disguised-raster SVG; inspect 16/24/32px in both themes. Preserve icon on unrelated edits. Platform PNG/WebP admission is unchanged.

Deliver sources/packages to the requested destination. Center reviews exact bytes; install approval, execution grants and auto-update eligibility are separate. Ordinary packages need no publisher signature; platform/runtime releases retain verification. Use canonical Floret approvals and reconcile uncertain effects. Verify actual sandbox content; fixture images qualify geometry only.

# Boundaries

No direct registry writes, minted tokens, product-route asset exposure, inspection/source-policy bypass, broker-external grants or business adapters before platform context. Fix shared mechanics upstream. Development runtime evidence cannot replace release signing/packaging.

# Evidence

`author_capabilities_test.go` checks that a declared method can run without stored grants and that an undeclared method is diagnosed correctly. Final-encoding tests preserve exact identity, partial markers and full output. Author browser acceptance covers first use with no grant prompts, formal install review and deterministic native execution.

`system_skills/redeven-plugin-authoring/SKILL.md` and AI authoring tests own guidance/scope. `author_icon_qualification_test.go` checks packaging, not aesthetics. `PluginFlowerAdmission` uses fixtures; `PluginCanvasWorkflow` verifies real WebGL annotation. `desktop/scripts/check-plugin-comment-capture.mjs` verifies post-query-navigation compositor capture excludes chrome. `plugin_comment_image_integration_test.go` verifies immutable image admission and restart bytes.
