import type { Rectangle } from './gridGeometry';
import type { Calculated } from './sheetEngine';
import { overlap } from './gridRules';
import { sources } from './sheetAnalysis';
import type { Worksheet } from './workbook';
export const comparators = {
  contains: 'sheetContains',
  equals: 'sheetEquals',
  excludes: 'sheetExcludes',
  above: 'sheetAbove',
  below: 'sheetBelow',
  blank: 'sheetEmpty',
  filled: 'sheetNonempty',
} as const;
export type SortKey = { column: number; descending: boolean };
export type Criterion = { column: number; op: keyof typeof comparators; text: string };
export type Filter = { area: Rectangle; header: boolean; any: boolean; conditions: Criterion[] };
export function validCriterion(c: Criterion) {
  return (
    c.op === 'blank' ||
    c.op === 'filled' ||
    (!!c.text.trim() && (!['above', 'below'].includes(c.op) || Number.isFinite(Number(c.text))))
  );
}
export function testCriterion(c: Criterion, shown: string, raw?: Calculated) {
  const a = shown.toLowerCase(),
    b = c.text.toLowerCase();
  switch (c.op) {
    case 'contains':
      return a.includes(b);
    case 'excludes':
      return !a.includes(b);
    case 'equals':
      return a === b;
    case 'blank':
      return !a;
    case 'filled':
      return !!a;
    case 'above':
    case 'below':
      return (
        raw?.number !== undefined && !raw.error && (c.op === 'above' ? raw.number > Number(b) : raw.number < Number(b))
      );
  }
}
export function matchRow(f: Filter, y: number, read: (x: number) => { shown: string; raw?: Calculated }) {
  if (y < f.area.top + Number(f.header) || y > f.area.bottom) return true;
  const check = (c: Criterion) => {
    const cell = read(c.column);
    return testCriterion(c, cell.shown, cell.raw);
  };
  return f.any ? f.conditions.some(check) : f.conditions.every(check);
}
export function partialTable(tab: Worksheet, r: Rectangle) {
  return sources(tab.tables).some(
    ({ rect: t }) => overlap(r, t) && (r.top <= t.top || r.bottom > t.bottom || r.left > t.left || r.right < t.right),
  );
}
// Sort numeric cells by their value, keep blanks last in either direction,
// and defer genuine ties to subsequent keys or original row order.
export function orderedRows(start: number, end: number, keys: SortKey[], read: (x: number, y: number) => Calculated) {
  const collate = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  const rows = Array.from({ length: end - start + 1 }, (_, i) => ({
    y: start + i,
    values: keys.map((k) => read(k.column, start + i)),
  }));
  return rows.sort((a, b) => {
    for (const [i, key] of keys.entries()) {
      const l = a.values[i],
        r = b.values[i];
      if (!l.value || !r.value) {
        if (l.value !== r.value) return Number(!l.value) - Number(!r.value);
        continue;
      }
      const cmp =
        l.number !== undefined && r.number !== undefined
          ? l.number - r.number
          : l.number !== undefined
            ? -1
            : r.number !== undefined
              ? 1
              : collate.compare(l.value, r.value);
      if (cmp) return key.descending ? -cmp : cmp;
    }
    return a.y - b.y;
  });
}
