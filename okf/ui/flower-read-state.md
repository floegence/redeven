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

Schema 5 records the maximum confirmed revision per endpoint and thread. Missing means zero. Retirement wins. Reject future revisions and ignore repeats. An advance notifies authorized subscribers in the thread namespace and binding, omitting reader identity. Cloud, direct and Gateway readers of shared workspace history use the same catalog watermark across list, detail, reconnect and live updates. Cloud-only history uses its own catalog scope.

The selected reader tracks the loaded-content revision independently. Once its prepared viewport is presented, check document visibility and content revision after layout for both selection telemetry and acknowledgement. Foreground return coalesces the existing loader refresh. Canceled or failed reads affect only their destination. Use the existing retry policy with one in-flight acknowledgement per thread. [Destination presentation](flower-thread-selection.md)

At a followed running tail, complete newly committed assistant prose establishes an activity lower bound from the last nonempty item's canonical creation time, including after an indexed sibling refresh. An adjacent empty tool row contributes no time. A newer receipt alone needs no history read while that tail is observed. Shared activity, settings, run changes and loss of observation retain their refresh behavior.

Embedded readers require host engagement, an exposed transcript and a visible viewport intersection. A landing composer can accept input before the transcript opens. A retained Studio preview tab, hidden automation workspace or closed canvas window can receive updates without acknowledging them. Present the latest loaded revision when the reader becomes visible again.

A private side panel confirms through its authorized parent and exact child. Require the current leaf, matching opening and snapshot activity revisions, and a settled user or assistant tail with all body bytes loaded. Its end marker must fit wholly in the focused, visible viewport after layout and pass hit testing. Recheck when an obstruction clears. Previews carry no receipt. Scope pending and confirmed reads to the host: a late receipt cannot suppress another workspace's confirmation, even for identical IDs. [Parent scope](../ai/flower-thread-fork-coordination.md#parent-scoped-membership)

# Boundaries

Read confirmation belongs to Redeven product state, not Floret execution or shared lifecycle summaries. The existing database and migrations remain authoritative. No additional read-specific interaction or transport is introduced.

# Evidence

- [Visibility regressions](../../internal/flower_ui/src/FlowerSurface.visibility.test.tsx)
  and [browser regressions](../../internal/envapp/ui_src/src/ui/FlowerSurface.finalArchitecture.browser.test.tsx)
  cover foreground/reselect/cache/cold-navigation races, late and failed refreshes,
  visible unread indicators and bounded read/acknowledgement counts.

- `redeven:internal/flower_ui/src/threadCache.ts` - Source.
