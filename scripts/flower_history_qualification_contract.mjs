import assert from 'node:assert/strict';

export function readingOrdinals(threadID) {
  const ordinals = new Map();
  let generation, leaf;
  return {
    observe(page) {
      assert.equal(page?.thread_id, threadID, 'Reading page belongs to another thread.');
      assert.ok(Number.isSafeInteger(page.generation) && page.generation > 0 && page.leaf_id && Array.isArray(page.nodes), 'Missing canonical reading page.');
      generation ??= page.generation;
      leaf ??= page.leaf_id;
      assert.ok(page.generation === generation && page.leaf_id === leaf, 'Static reading snapshot changed.');
      for (const { key, item, tool } of page.nodes) {
        if (key.kind !== 'item' || tool && !item) continue;
        const ordinal = item?.canonical_ordinal;
        assert.ok(typeof key.id === 'string' && key.id && Number.isSafeInteger(ordinal) && ordinal > 0, 'Missing canonical reading identity.');
        if (ordinals.has(key.id)) assert.equal(ordinals.get(key.id), ordinal, 'Canonical reading ordinal changed.');
        ordinals.set(key.id, ordinal);
      }
    },
    resolve(visible) {
      assert.ok(visible.length && new Set(visible).size === visible.length, 'Missing or duplicate visible reading identity.');
      return visible.map(id => {
        assert.ok(ordinals.has(id), `No canonical reading ordinal for visible message ${id}.`);
        return ordinals.get(id);
      });
    },
  };
}

export function historyGapCoverage(frames) {
  let peak = 0, since, longestMs = 0;
  assert.ok(frames.length, 'History frame evidence is required.');
  for (const { at, height, gaps } of frames) {
    assert.ok(Number.isFinite(at) && height > 0 && Array.isArray(gaps));
    let start = 0, end = 0, band = 0;
    for (const [top, bottom] of [...gaps].sort((a, b) => a[0] - b[0])) {
      const from = Math.max(0, top), to = Math.min(height, bottom);
      if (to <= from) continue;
      if (from > end + 1) start = from;
      end = Math.max(end, to);
      band = Math.max(band, end - start);
    }
    peak = Math.max(peak, band / height);
    since = band >= height / 2 ? since ?? at : undefined;
    if (since !== undefined) longestMs = Math.max(longestMs, at - since);
  }
  return { peak, longestMs };
}

export function assertHistoryTraversal(steps, direction, expectedSteps) {
  assert.ok(direction === -1 || direction === 1, 'History direction must be explicit.');
  assert.equal(steps.length, expectedSteps, 'Every requested reading step must be sampled.');
  const travel = steps.map(step => step.ordinal);
  assert.ok(steps.every(step => step.visibleOrdinals?.length && step.ordinal === step.visibleOrdinals[0]
    && step.visibleOrdinals.every(value => Number.isSafeInteger(value) && value > 0)), 'Every reading position must retain canonical identity.');
  // Several short items can share a viewport; only counting its first item
  // discards real traversal when a short item never reaches the upper edge.
  const visible = new Set(steps.flatMap(step => step.visibleOrdinals));
  if (expectedSteps >= 20) {
    assert.ok(visible.size >= 8, 'Scrolling must advance beyond a few alternating windows.');
    assert.ok(direction < 0 ? travel.at(-1) < travel[0] : travel.at(-1) > travel[0], 'Reading must advance in the requested direction.');
  }
  return { positions: steps.length, distinctVisibleItems: visible.size, first: travel[0], last: travel.at(-1) };
}
