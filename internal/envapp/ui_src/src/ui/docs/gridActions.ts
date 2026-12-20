import { address, columns, maxCells, safeText, type Worksheet, type Rectangle } from './workbook';
import { partialTable } from './sheetOrder';
import { areaSize, areas, overlap, layoutError } from './gridRules';
import type { Label } from './workspace';
export type CleanupKind = 'sheetTrim' | 'sheetUnique' | 'sheetSplit';
export type Preview = {
  error?: Label;
  patch?: Partial<Worksheet>;
  changes: { key: string; before: string; after: string }[];
  count: number;
};
// Compute a bounded preview from a single captured revision. Never rewrite
// formula references, collapse unrelated rows or overwrite adjacent data.
export function cleanRange(
  tab: Worksheet,
  r: Rectangle,
  kind: CleanupKind,
  header: boolean,
  separator: string,
): Preview {
  const changes: Preview['changes'] = [];
  const reject = (error: Label): Preview => ({ error, changes: [], count: 0 });
  const first = r.top + Number(header);
  if (first > r.bottom || areaSize(r) > maxCells) return reject('sheetLimit');
  if (kind === 'sheetUnique' && partialTable(tab, { ...r, top: first })) return reject('sheetTableOrder');
  const numbers = { ...tab.numbers };
  const merges = areas(tab.merges);
  if (merges.some((m) => overlap(m.rect, r))) return reject('sheetMergedBlocked');
  if (kind === 'sheetSplit' && (r.left !== r.right || !separator)) return reject('sheetSplitHint');
  const cells = { ...tab.cells },
    formats = { ...tab.formats };
  let count = 0,
    writeRow = first;
  const seen = new Set<string>();
  function put(key: string, after: string) {
    const before = tab.cells[key] ?? '';
    if (before === after) return;
    if (changes.length < 6) changes.push({ key, before, after });
    count++;
    if (after) cells[key] = after;
    else delete cells[key];
  }
  for (let y = first; y <= r.bottom; y++) {
    const values: string[] = [];
    for (let x = r.left; x <= r.right; x++) {
      const key = address({ x, y }),
        v = tab.cells[key] ?? '';
      if (kind === 'sheetTrim') {
        if (!v || v.startsWith('=')) continue;
        const raw = v.startsWith("'") ? v.slice(1) : v;
        const value = raw.trim().replace(/[ \t]+/g, ' ');
        if (value !== raw) put(key, value ? (v.startsWith("'") ? "'" + value : safeText(value)) : '');
      } else if (v.startsWith('=')) return reject('sheetKeepFormula');
      else if (kind === 'sheetSplit') {
        const raw = v.startsWith("'") ? v.slice(1) : v;
        const parts = raw.split(separator);
        if (parts.length < 2) continue;
        if (x + parts.length - 1 > columns) return reject('sheetLimit');
        if (merges.some((m) => overlap(m.rect, { left: x, right: x + parts.length - 1, top: y, bottom: y })))
          return reject('sheetMergedBlocked');
        for (const [i, part] of parts.entries()) {
          const dest = address({ x: x + i, y });
          if (i && tab.cells[dest]) return reject('sheetOccupied');
          put(dest, safeText(part.trim()));
        }
      } else values.push(v);
    }
    if (kind !== 'sheetUnique') continue;
    const key = JSON.stringify(values);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const [i, v] of values.entries()) {
      const source = address({ x: r.left + i, y }),
        dest = address({ x: r.left + i, y: writeRow });
      put(dest, v);
      if (tab.numbers?.[source]) numbers[dest] = tab.numbers[source];
      else delete numbers[dest];
      if (tab.formats?.[source]) formats[dest] = tab.formats[source];
      else delete formats[dest];
    }
    writeRow++;
  }
  if (kind === 'sheetUnique')
    for (let y = writeRow; y <= r.bottom; y++)
      for (let x = r.left; x <= r.right; x++) {
        const key = address({ x, y });
        put(key, '');
        delete numbers[key];
        delete formats[key];
      }
  const patch = kind === 'sheetUnique' ? { cells, formats, ...(tab.numbers ? { numbers } : {}) } : { cells };
  const problem = layoutError({ ...tab, ...patch });
  if (problem) return reject(problem);
  if (count > maxCells || Object.keys(cells).length > maxCells) return reject('sheetLimit');
  return { patch, count, changes };
}
export function paintRange(tab: Worksheet, r: Rectangle, source: number) {
  if (areaSize(r) > maxCells) return;
  const formats = { ...tab.formats };
  for (let y = r.top; y <= r.bottom; y++)
    for (let x = r.left; x <= r.right; x++) {
      const key = address({ x, y });
      if (source) formats[key] = source;
      else delete formats[key];
    }
  return formats;
}
