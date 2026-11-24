import { createMemo, createSignal, onCleanup } from 'solid-js';
import type { FlowerThreadListItem } from '../contracts/flowerSurfaceContracts';
import type { FlowerDirectoryPreferenceStorage } from './directoryPreferences';
import { FLOWER_DIRECTORY_PAGE_SIZE, filterFlowerThreadItems, groupFlowerThreadItems, groupFlowerThreadsByDirectory, type FlowerFrontRows } from './threadListModel';

export function createFlowerFrontRows(items: () => readonly FlowerThreadListItem[], scope: () => string,
  storage: () => FlowerDirectoryPreferenceStorage | undefined, complete: () => boolean) {
  const [today, setToday] = createSignal(new Date());
  let timer: ReturnType<typeof setTimeout>;
  function nextDay() {
    const now = new Date();
    setToday(now);
    timer = setTimeout(nextDay, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime());
  }
  nextDay();
  onCleanup(() => clearTimeout(timer));
  let activeKey = '', saved = '';
  let fronts: FlowerFrontRows = new Map();
  return createMemo(() => {
    const key = `redeven.flower.frontRows.${encodeURIComponent(scope())}`;
    const host = storage();
    if (activeKey !== key) {
      activeKey = key;
      fronts = new Map();
      saved = '';
      try {
        saved = (host ?? window.localStorage).getItem(key) ?? '';
        const entries: unknown = JSON.parse(saved || '[]');
        if (Array.isArray(entries)) fronts = new Map(entries.filter(entry => Array.isArray(entry) && typeof entry[0] === 'string' && Array.isArray(entry[1]) && entry[1].length <= FLOWER_DIRECTORY_PAGE_SIZE && entry[1].every((id: unknown) => typeof id === 'string')));
      } catch { fronts = new Map(); }
    }
    const now = today();
    if (!complete()) return { fronts, now };
    const rows = filterFlowerThreadItems(items(), '');
    const next = new Map<string, string[]>();
    const keep = (key: string, list: FlowerThreadListItem[]) => {
      if (list.length) next.set(key, list.slice(0, FLOWER_DIRECTORY_PAGE_SIZE).map(item => item.thread_id));
    };
    for (const group of groupFlowerThreadItems(rows, fronts, now)) {
      if (group.kind === 'time' && group.group === 'today') keep(`today:${now.toDateString()}`, group.threads);
    }
    for (const group of groupFlowerThreadsByDirectory(rows, [], fronts)) keep(`directory:${group.path}`, group.threads);
    const value = JSON.stringify([...next]);
    if (value !== saved) {
      fronts = next;
      saved = value;
      try { (host ?? window.localStorage).setItem(key, value); } catch { /* Retain this session's ordering. */ }
    }
    return { fronts, now };
  });
}

export type FlowerFrontPresentation = ReturnType<ReturnType<typeof createFlowerFrontRows>>;
