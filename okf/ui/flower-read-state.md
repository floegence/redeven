---
type: UI Contract
title: Flower read state
tags: [ui, flower, threads, read-state]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Redeven records one activity watermark per Flower thread in its environment. Every authorized reader sees the same unread indicator. The selected client confirms the displayed revision after presenting its content. Each client owns its scroll position, drafts and selection.

# Contract

Schema 5 stores maximum confirmed revision per endpoint/thread (default zero). Retirement wins. Reject future and ignore duplicate revisions. Notify authorized namespace/binding subscribers of advances without reader identity. Cloud, direct and Gateway share one workspace watermark across lists, detail, reconnect and live changes. Scope Cloud-only history separately.

Track loaded revision separately. After layout verify visible document and presented revision before telemetry or acknowledgement. Coalesce foreground refresh. Isolate cancellations/failures by destination. Retry with one in-flight acknowledgement per thread. [Destination presentation](flower-thread-selection.md)

While following a running tail, use the last nonempty item’s canonical creation time as the lower bound for activity once committed assistant prose is complete, including after indexed sibling refresh. Ignore empty tool timestamps. Newer receipts alone require no history read. Shared activity, settings, run changes and lost observation retain refresh.

Require embedded host engagement and exposed intersecting transcript. Composer input and hidden Studio, Automation or canvas updates cannot confirm. Present latest loaded revision on visibility.

Confirm private reads via authorized parent and exact child. Require current leaf, matching snapshot/opening activity revisions and fully loaded settled user/assistant tail. After layout hit-test entire end marker in focused visible viewport. Recheck after obstruction. Exclude previews. Scope pending/confirmed reads by host even for identical IDs. [Parent scope](../ai/flower-thread-fork-coordination.md#parent-scoped-membership)

# Boundaries

Redeven stores confirmation through existing database, migrations and transport, independently of Floret execution and lifecycle summaries.

# Evidence

- [Visibility regressions](../../internal/flower_ui/src/FlowerSurface.visibility.test.tsx)
  and [browser regressions](../../internal/envapp/ui_src/src/ui/FlowerSurface.finalArchitecture.browser.test.tsx)
  cover foreground/reselect/cache/cold-navigation races, late and failed refreshes,
  visible unread indicators and bounded read/acknowledgement counts.

- `redeven:internal/flower_ui/src/threadCache.ts` - Source.
