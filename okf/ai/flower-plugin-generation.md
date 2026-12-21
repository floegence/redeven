---
type: AI Product Contract
title: Redi plugin generation
tags: [ai, flower, plugins, floret]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

App Center binds drafts to private Redi conversations. Use released ReDevPlugin CLI/SDK and matching guidance. Floret owns streaming, approvals and dispatch. Upstream validates candidates. Preserve valid previews on failure and explicitly save state before Apply.

# Contract

## Upstream workflow and authority

Limit `redeven-app-authoring` and `app_author_*` to authenticated active App creation threads under normal permissions. Settings may browse/disable. Use released guides without checkout. Preserve identity/data. Pick the smallest suitable template. Pure Web permits private resources without Worker. WASM needs published tools and verified runtime. Report gaps.

Upstream owns doctor/build/test/package, watch, roots, candidates and sessions. Retain drafts/frames across builds and roots across restart. Reset destroys data. Apply standalone manually. Review connections.

Bind one [private chat](flower-plugin-conversations.md) and opaque workspace per draft. Skip owned/deleting/deleted roots. Keep embed on empty reconnect. Route `/plugin` before model setup. Attach ordinary refs only on first send without adoption, deletion or synthetic prompts.

Map authenticated `app.author` to `work_binding` in Floret’s chronological ModelContextSnapshot. Continue via authenticated Environment HTTP. Freeze create and bind owner/user/Environment before settings. Reconcile original requests without replay. Default cwd to [scratch](flower-task-files.md). Both [sandboxes](tool-permission-runtime.md) permit current owner/thread read/write to active draft source. Resolve again at execution. Reject redirects and protect siblings/parent metadata. Admitted builds/captures may survive disconnect under original owner/current policy. Retry retains failures/options and rechecks authority and install readiness.

## Capability references and preview facts

`app_author_get_status` returns guides and `author_preview`. `app_author_read_guide` needs owner, read and catalog ID. Show version, declarations, upstream ref and notes. Bind read-only inspection to artifact/generation/instance/hash/auth revisions/time without grants. Declared dev resources need no install grant. Separate undeclared, denied, missing adapter, unavailable and unapplied. Filter exactly. Preserve identity, blockers, counts and result across truncation. Limit past rejections to method/reason/code/time. Use released `agent.configure` and [preview checks](../ui/plugin-creation-interaction.md).

## Candidate and installation lifecycle

Only previews may reuse versions. Changed releases need higher SemVer and stable identity. Inspect builds/captures. Retain `ready_for_install` and `installation_check` (passed, failed, interrupted, not run) across truncation. Repair without changing frames/grants. Build milestones with real data. [Live visibility](../ui/plugin-build-visibility.md) remains proposed.

Delete freezes admission, reconciles create/install unknowns, cancels/deletes owned thread then removes workspace. Resume by stage. Keep installs. Review legacy deletes equally.

## Visual revision

Freeze [reviewed](../ui/plugin-visual-comments.md) original, annotated PNG and text outside composer with [trusted geometry](../architecture/redevplugin-boundary.md#frozen-visual-comments). Require full upload. Keep command/file IDs on unknown ACK. Snapshots grant nothing.

## Delivery

Before first run create custom standalone `ui/assets/app-icon.svg`. Locked builds ship SVG and 256×256 PNG at `presentation.icon.path=ui/assets/app-icon.png`. Reject stock, invalid, active/external and disguised raster icons. Check 16/24/32px in both themes. Preserve unrelated icons and platform PNG/WebP rules.

Deliver source/package as requested. Center reviews exact bytes. Separate install, execution and auto-update grants. Only ordinary packages may omit publisher signatures. Use Floret approvals. Reconcile unknowns. Verify real sandbox content.

# Boundaries

No direct registry writes, minted tokens, product-route assets, inspection/source-policy bypass, broker-external grants or business adapters before platform context. Upstream owns shared mechanics. Dev evidence cannot sign/package releases.

# Evidence

`system_skills/redeven-app-authoring/SKILL.md`, `author_capabilities_test.go` and `author_icon_qualification_test.go` cover scope and packaging. Compare `AppFlowerAdmission` fixtures with `AppCanvasWorkflow` WebGL. `desktop/scripts/check-plugin-comment-capture.mjs` and `plugin_comment_image_integration_test.go` check chrome-free capture, admission and restart.
