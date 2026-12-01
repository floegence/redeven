---
type: UI Contract
title: Flower read state
tags: [ui, flower, threads, read-state]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Redeven records one activity watermark per Flower thread in its environment. Every authorized reader sees the same unread indicator. The selected client confirms the displayed revision after presenting its content. Each client owns its scroll position, drafts and selection.

# Contract

Only actual presentation confirms the displayed activity revision. Listing, loading and reconnecting do not seed receipts. A missing receipt means zero. A separate loaded-content revision prevents metadata or shared confirmations from qualifying stale local content as current.

Schema 5 merges confirmed revisions by maximum within each endpoint and thread. Retirement wins. Repeated or lower confirmations do not write or fan out; future versions are rejected. A higher revision notifies authorized subscribers in the thread namespace and binding, without a reader identity. This changes no Floret data.

For shared workspace history, the thread's catalog row owns this watermark. An authorized environment reader receives the same receipt in list, detail, reconnect and live updates via Cloud, direct or Gateway. Cloud-only history retains its own catalog scope. Personal scroll position and draft state have separate lifetimes.

For the selected observation, newly committed, fully loaded assistant text at the
growing tail also proves a lower bound on activity: its canonical creation time
is the last nonempty item's time, even if the same batch adds an adjacent empty
tool row. Neither a tool timestamp, a partial body, a history page, nor an actor
version is a read watermark. The normal presentation check still precedes a write.
In the indexed reader, an accepted refresh of a followed tail can establish the
same lower bound from complete new assistant prose in its loaded siblings.
The selected thread's presentation check consumes this revision after layout.
While that same running tail is observed, a newer viewer receipt alone does not
request another history window. Shared activity, settings, run changes and loss
of observation retain their normal refresh behavior. Duplicate receipts are inert.

Neither a detail response nor a hidden measuring transcript qualifies as
presentation. Selection telemetry and read acknowledgement wait until the
[destination presentation boundary](flower-thread-selection.md) releases its
prepared viewport, then retain the existing visible-document and content-revision
checks.

Foreground visibility is an input, not a second asynchronous readiness lifecycle.
The selected detail loader and destination presentation boundary own readiness;
returning to the foreground only requests their existing coalesced refresh.
Navigation, reselect, canceled reads and failed refreshes must not strand a
surface-wide readiness flag or prevent another presented thread from confirming
its content revision. Hidden, covered, loading and failed content remains
unacknowledged through the presentation checks themselves.

This boundary adds no polling, detail payload, list refresh, or backend storage.
Acknowledgements retain one in-flight request per thread, monotonic confirmation
and the existing retry policy. Repeated presentation of the same confirmed
revision sends no additional acknowledgement.

# Boundaries

Read confirmation belongs to Redeven product state, not Floret execution or shared lifecycle summaries. The existing database and migrations remain authoritative. No additional read-specific interaction or transport is introduced.

# Evidence

- [Visibility regressions](../../internal/flower_ui/src/FlowerSurface.visibility.test.tsx)
  and [browser regressions](../../internal/envapp/ui_src/src/ui/FlowerSurface.finalArchitecture.browser.test.tsx)
  cover foreground/reselect/cache/cold-navigation races, late and failed refreshes,
  visible unread indicators and bounded read/acknowledgement counts.

- `redeven:internal/flower_ui/src/threadCache.ts` - Source.
