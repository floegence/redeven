type Keyed = { readonly key: string };
export type HistoryProseWindow<Entry extends Keyed> = { thread?: string; entries: readonly Entry[]; before?: string; after?: string };

export function historyProseWindow<Entry extends Keyed>(thread: string | undefined, entries: readonly Entry[],
  previous: HistoryProseWindow<Entry>, pending: (entry: Entry) => string | undefined): HistoryProseWindow<Entry> {
  if (!thread || !entries.length) return { thread, entries };
  let first = entries.length - 1, last = first;
  if (thread === previous.thread && previous.entries.length) {
    const firstKey = previous.entries[0].key, lastKey = previous.entries.at(-1)!.key;
    first = entries[0].key === firstKey ? 0 : entries.findIndex(entry => entry.key === firstKey);
    while (last >= 0 && entries[last].key !== lastKey) last--;
    if (first < 0 || last < 0) {
      const retained = new Set(previous.entries.map(entry => entry.key));
      first = entries.findIndex(entry => retained.has(entry.key));
      last = entries.length - 1;
      while (last >= 0 && !retained.has(entries[last].key)) last--;
      if (first < 0) first = last = entries.length - 1;
    }
  }
  let before: string | undefined, after: string | undefined;
  while (first > 0 && !(before = pending(entries[first - 1]))) first--;
  while (last < entries.length - 1 && !(after = pending(entries[last + 1]))) last++;
  return { thread, entries: before || after ? entries.slice(first, last + 1) : entries, before, after };
}
