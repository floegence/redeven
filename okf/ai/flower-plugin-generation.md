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

Only authenticated active creation threads discover `redeven-plugin-authoring` and `plugin_author_*`; ordinary threads see neither. Settings can browse/disable skill. Enforce normal permissions. Use released version's guides and reports, no host checkout. Preserve project identity/data; choose smallest technically suitable template. Pure Web can use declared private resources without Worker; WASM needs published tools and verified runtime. Report missing capability, never guess.

Upstream owns doctor/build/test/package, watch, roots, candidates and sessions. Preserve valid frames/drafts across builds and roots across restart. Reset is destructive; standalone CLI Apply manual, connections reviewed.

Bind each draft to one [private conversation](flower-plugin-conversations.md) and opaque workspace. Page past owned/deleting/deleted roots in ordinary inventory. Empty reconnect baseline preserves embed. `/plugin` navigates before model setup; ordinary thread ref attaches only on first new-thread send. Never adopt/delete or synthesize prompt.

Authenticated `plugin.author` → `work_binding` ModelContextSnapshot. Floret owns chronological context changes/history. Continue via authenticated Environment HTTP, not synthetic Local UI. Freeze create and bind owner/user/Environment before root settings. Reconcile interrupted settings by original request, never turn replay. Separate [thread cwd](flower-task-files.md) from platform source. Tools stay owner-scoped. Admitted build/capture can finish after disconnect under original owner/current policy. Explicit Retry keeps failed record/options, authorizes anew; re-review session-bound install readiness. Names confer no grants.

## Capability references and preview facts

`plugin_author_get_status` returns released guide catalog and `author_preview`; `plugin_author_read_guide` requires owned thread/read permission/catalog ID. Report version/declarations/upstream ref/host notes, not grants. Inspection binds artifact/generation/instance/hash/auth revisions/time. Binding does not declare methods; declared development resources need no install grant. Distinguish undeclared, denied, missing adapter, unavailable and unapplied. Filter exact matches. Keep identity/blockers/counts and full result behind bounded output. Historical rejections show method/reason/code/time only, no private chat or current authority. [Preview checks](../ui/plugin-creation-interaction.md) exercise actual flow. Inspection is effect-free; use released `agent.configure` for trusted configuration.

## Candidate and installation lifecycle

Preview may iterate at same version; changed release bytes require higher source SemVer and stable identity. Released Host inspects builds/captures. Retain `ready_for_install` and structured `installation_check` even in truncated logs. Passed/failed/interrupted/not-run differ. Repair rejected packages; readiness changes neither frame nor grants. Build useful milestones, not demos, invented data or every edit. [Live build visibility](../ui/plugin-build-visibility.md) remains unshipped.

Delete freezes admission, reconciles pending create/install, cancels/deletes owned thread then removes workspace. Resume by stage; unknown install reconciles first. Preserve installed instances. Same review for legacy deletion.

## Visual revision

[Visual comments](../ui/plugin-visual-comments.md) owns capture/review; [host](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted target/coordinates. Freeze original, annotated PNG and text together outside composer. No partial send on upload failure; unknown ACK retains command and file IDs. Snapshot is not a live selector or grant.

## Delivery

Before first runnable milestone create purpose-specific standalone `ui/assets/plugin-icon.svg`. Locked build ships SVG and 256×256 PNG at `presentation.icon.path=ui/assets/plugin-icon.png`. Reject stock, invalid, active/external or disguised raster. Inspect 16/24/32px in both themes. Preserve unrelated icon. Platform PNG/WebP rules unchanged.

Deliver source/package at requested destination. Center reviews exact bytes; install approval, execution grants and auto-update eligibility are independent. Ordinary packages need no publisher signature; platform/runtime releases remain verified. Use canonical Floret approvals; reconcile uncertainty. Check real sandbox content, not fixture geometry.

# Boundaries

No direct registry writes, minted tokens, product-route assets, inspection/source-policy bypass, broker-external grants or business adapters before platform context. Shared mechanics belong upstream. Development evidence is not release signing/packaging.

# Evidence

`author_capabilities_test.go` checks that a declared method can run without stored grants and that an undeclared method is diagnosed correctly. Final-encoding tests preserve exact identity, partial markers and full output. Author browser acceptance covers first use with no grant prompts, formal install review and deterministic native execution.

`system_skills/redeven-plugin-authoring/SKILL.md` and AI authoring tests own guidance/scope. `author_icon_qualification_test.go` checks packaging, not aesthetics. `PluginFlowerAdmission` uses fixtures; `PluginCanvasWorkflow` verifies real WebGL annotation. `desktop/scripts/check-plugin-comment-capture.mjs` verifies post-query-navigation compositor capture excludes chrome. `plugin_comment_image_integration_test.go` verifies immutable image admission and restart bytes.
