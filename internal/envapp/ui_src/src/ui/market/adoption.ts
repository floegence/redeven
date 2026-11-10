import { createMemo, type Accessor } from 'solid-js';

export type AdoptionCount = Readonly<{ total: number; recent: number; started_at: number; sampled_at: number }>;
export type MarketSort = 'popular' | 'total' | 'updated' | 'name';
export type SortEvidence = { id: string; name: string; adoption?: AdoptionCount; updatedAt?: string };

export function compareMarketItems(a: SortEvidence, b: SortEvidence, sort: MarketSort): number {
  const metric = (item: SortEvidence) => sort === 'popular' ? item.adoption?.recent ?? -1
    : sort === 'total' ? item.adoption?.total ?? -1
    : Date.parse(item.updatedAt ?? '') || -1;
  return (sort === 'name' ? 0 : metric(b) - metric(a)) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

// Passive refresh can update numbers, never move the row beneath a pointer.
// Explicit sorting/filtering/refresh starts a new ordering snapshot.
export function createMarketOrder<T>(items: Accessor<readonly T[]>, evidence: (item: T) => SortEvidence, sort: Accessor<MarketSort>, revision: Accessor<string>, scope: Accessor<unknown>) {
  let snapshot = '';
  let owner: unknown;
  let ranks = new Map<string, number>();
  return createMemo(() => {
    const key = `${sort()}:${revision()}`;
    const current = items();
    const currentOwner = scope();
    if (currentOwner !== owner || key !== snapshot || ranks.size === 0) {
      owner = currentOwner;
      snapshot = key;
      ranks = new Map([...current]
        .sort((a, b) => compareMarketItems(evidence(a), evidence(b), sort()))
        .map((item, index) => [evidence(item).id, index]));
    }
    return [...current].sort((a, b) => (ranks.get(evidence(a).id) ?? Number.MAX_SAFE_INTEGER)
      - (ranks.get(evidence(b).id) ?? Number.MAX_SAFE_INTEGER) || evidence(a).id.localeCompare(evidence(b).id));
  });
}
