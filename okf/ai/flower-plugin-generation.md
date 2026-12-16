---
type: AI Product Contract
title: Flower plugin generation
tags: [ai, flower, plugins, floret]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

App Center binds drafts to private Flower conversations. Use released ReDevPlugin CLI/SDK and matching guidance. Floret owns streaming, approvals and dispatch. Upstream validates candidates. Preserve valid previews on failure and explicitly save state before Apply.

# Contract

## Upstream workflow and authority

Restrict `redeven-app-authoring` and `app_author_*` to authenticated active App creation threads under normal permissions. Settings may browse/disable the skill. Use released guides without host checkout. Preserve identity/data and choose the smallest suitable template. Pure Web supports private resources without Worker. WASM needs published tools and verified runtime. Report missing capabilities.

Upstream owns doctor/build/test/package, watch, roots, candidates and sessions. Preserve drafts/frames through builds and roots across restart. Reset destroys data. Standalone Apply is manual. Review connections.

Bind one [private conversation](flower-plugin-conversations.md) and opaque workspace per draft. Page past owned/deleting/deleted roots. Preserve embed on empty reconnect. Route `/plugin` before model setup. Attach ordinary refs only to new first sends without adoption, deletion or synthetic prompts.

Map authenticated `app.author` to `work_binding` ModelContextSnapshot. Floret tracks chronology. Continue over authenticated Environment HTTP. Freeze create and bind owner/user/Environment before settings. Reconcile by original request without turn replay. Keep [scratch](flower-task-files.md) as the default cwd. Both [sandbox modes](tool-permission-runtime.md) allow read/write access to the active draft’s source through the current owner and thread binding. Resolve the source again at execution and reject redirects inside the private workspace. Keep siblings and parent metadata private. Admitted builds/captures can outlive disconnect under original owner/current policy. Retry preserves failed records/options and rechecks authorization and session install readiness.

## Capability references and preview facts

`app_author_get_status` returns released guides and `author_preview`. `app_author_read_guide` requires owner, read and catalog ID. Show version, declarations, upstream ref and host notes. Bind inspection to artifact/generation/instance/hash/auth revisions/time. Bindings grant nothing. Declared development resources need no install grant. Distinguish undeclared, denied, missing adapter, unavailable and unapplied. Filter exact matches. Retain identity, blockers, counts and full result despite truncation. Past rejections show only method/reason/code/time. Inspection has no effects. Use released `agent.configure` and [preview checks](../ui/plugin-creation-interaction.md).

## Candidate and installation lifecycle

Preview may reuse versions. Changed releases require higher SemVer with stable identity. Host inspects builds/captures. Preserve `ready_for_install` and structured `installation_check` (passed, failed, interrupted, not run) through log truncation. Repair rejections without changing frames/grants. Build meaningful milestones with real data. [Live build visibility](../ui/plugin-build-visibility.md) remains proposed.

Delete freezes admission, reconciles create/install including unknowns, cancels/deletes owned thread then removes workspace. Resume by stage. Preserve installations and review legacy deletion equally.

## Visual revision

Freeze [reviewed](../ui/plugin-visual-comments.md) original, annotated PNG and text outside composer with [trusted geometry](../architecture/redevplugin-boundary.md#frozen-visual-comments). Never send on partial upload. Retain command/file IDs on unknown ACK. Snapshots grant no authority.

## Delivery

Before first runnable milestone create purpose-specific standalone `ui/assets/app-icon.svg`. Locked build ships SVG and 256×256 PNG at `presentation.icon.path=ui/assets/app-icon.png`. Reject stock, invalid, active/external or disguised raster. Inspect 16/24/32px in both themes. Preserve unrelated icon. Platform PNG/WebP rules unchanged.

Deliver source/package at requested destination. Center reviews exact bytes; install approval, execution grants and auto-update eligibility are independent. Ordinary packages need no publisher signature; platform/runtime releases remain verified. Use canonical Floret approvals; reconcile uncertainty. Check real sandbox content, not fixture geometry.

# Boundaries

No direct registry writes, minted tokens, product-route assets, inspection/source-policy bypass, broker-external grants or business adapters before platform context. Shared mechanics belong upstream. Development evidence is not release signing/packaging.

# Evidence

`author_capabilities_test.go` covers declared access and undeclared diagnostics. Encoding tests verify identity, partial markers and full output. Browser acceptance covers grant-free preview, install review and deterministic native execution.

`system_skills/redeven-app-authoring/SKILL.md` and authoring tests govern scope. `author_icon_qualification_test.go` checks packaging. `AppFlowerAdmission` uses fixtures, `AppCanvasWorkflow` real WebGL. `desktop/scripts/check-plugin-comment-capture.mjs` checks chrome-free capture after query navigation. `plugin_comment_image_integration_test.go` verifies immutable admission and restart.
