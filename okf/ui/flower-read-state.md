---
type: UI Contract
title: Redi read state
tags: [ui, flower, threads, read-state]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Redeven records one activity watermark per Redi thread in its environment. Every authorized reader sees the same unread indicator. The selected client confirms the displayed revision after presenting its content. Each client owns its scroll position, drafts and selection.

# Contract

Schema 5 stores max confirmed endpoint/thread revision (default zero). Retirement wins. Reject future revisions and ignore duplicates. Notify authorized namespace/binding subscribers anonymously. Share workspace watermark across Cloud/direct/Gateway lists, detail, reconnect and live changes. Separate Cloud-only history.

Track loaded revision separately. Verify visibility and [presentation](flower-thread-selection.md) after layout before telemetry or acknowledgement. Coalesce foreground refresh. Isolate destination failures/cancellations. Retry one acknowledgement at a time per thread.

On running follow after committed prose completes, activity cannot predate last nonempty item creation, even after indexed sibling refresh. Ignore empty tool timestamps. Refresh on shared activity, settings, run change or lost observation. New receipts alone need no read.

Require embedded engagement and exposed intersecting transcript. Composer input and hidden Studio/Automation/canvas updates never confirm. Present latest loaded revision on visibility.

Authorize private reads by [parent](../ai/flower-thread-fork-coordination.md#parent-scoped-membership) and exact child. Require current leaf, matching snapshot/opening activity revisions and loaded settled user/assistant tail. Hit-test entire end marker in focused visible viewport after layout and obstruction. Exclude previews. Scope pending/confirmed reads by host.

# Boundaries

Persist through Redeven database, migrations and transport independently of Floret execution/lifecycle.

# Evidence

- [Visibility](../../internal/flower_ui/src/FlowerSurface.visibility.test.tsx) and [browser](../../internal/envapp/ui_src/src/ui/FlowerSurface.finalArchitecture.browser.test.tsx) tests cover foreground/reselect/cache/cold races, late/failed refresh, unread state and bounded reads/acknowledgements.
- `redeven:internal/flower_ui/src/threadCache.ts` - Source.
