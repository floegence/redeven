// Each replacement publishes a new reading page. Only streaming drafts remain
// in current.items, and append deltas keep the existing draft and its canvas.
export function mediaReadingView(current) {
  const { thread_id, view_version: generation, items } = current;
  const leaf_id = `media-${generation}`;
  const nodes = items.filter(row => !row.live).map(row => ({
    key: { kind: 'item', id: row.id }, turn_id: row.turn_id, run_id: row.run_id,
    revision: generation, created_at: '2026-10-23T12:00:00Z',
    item: { canonical_ordinal: row.ordinal, kind: row.kind, text: row.text, final: row.kind === 'assistant' },
  }));
  return {
    ...current, items: items.filter(row => row.live),
    window: {
      has_before: false, has_after: false, leaf_id, reading_generation: generation,
      reading_page: { parent: { kind: '', id: '' }, thread_id, generation, leaf_id, nodes },
    },
  };
}
