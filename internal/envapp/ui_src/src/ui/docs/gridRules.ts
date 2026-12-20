import { address, position, bounds, letter, maxCells, type Cell, type Rectangle } from './gridGeometry';
import type { Worksheet } from './workbook';
import type { Calculated } from './sheetEngine';
import type { Label } from './workspace';
export type GridRule = {
  kind: 'list' | 'check' | 'between' | 'above' | 'below' | 'contains';
  args?: string[];
  color?: number;
};
export const ruleLabels = {
  above: 'sheetAbove',
  below: 'sheetBelow',
  between: 'sheetBetween',
  contains: 'sheetContains',
  list: 'sheetList',
  check: 'sheetCheck',
} as const;
export const freezeRows = (s: Worksheet) => (s.frozen ? 1 : (s.freeze_rows ?? 0));
export const areaName = (r: Rectangle) => letter(r.left) + r.top + ':' + letter(r.right) + r.bottom;
export const areaSize = (r: Rectangle) => (r.right - r.left + 1) * (r.bottom - r.top + 1);
export const overlap = (a: Rectangle, b: Rectangle) =>
  a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
export const includesCell = (r: Rectangle, p: Cell) =>
  r.left <= p.x && p.x <= r.right && r.top <= p.y && p.y <= r.bottom;
export function parseArea(area: string) {
  const [a, b] = area.split(':').map(position);
  if (!a || !b) return;
  const r = bounds(a, b);
  if (areaName(r) === area) return r;
}
export function areas<T>(map: Record<string, T> = {}) {
  return Object.entries(map).map(([key, value]) => ({ key, value, rect: parseArea(key)! }));
}
export function sameRule(a?: GridRule, b?: GridRule) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.kind === b.kind &&
      a.color === b.color &&
      JSON.stringify(a.args ?? []) === JSON.stringify(b.args ?? []))
  );
}
const number = (s: string) =>
  s?.length <= 64 && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s) && Number.isFinite(Number(s));
const text = (s: string) => !!s.trim() && Array.from(s).length <= 80 && !/[\p{Cc}\p{Bidi_Control}]/u.test(s);
export function validRule(rule: GridRule, conditional: boolean) {
  const a = rule.args ?? [];
  if (conditional ? !(rule.color && Number.isInteger(rule.color) && rule.color >= 1 && rule.color <= 7) : !!rule.color)
    return false;
  switch (rule.kind) {
    case 'check':
      return !conditional && !a.length;
    case 'list':
      return (
        !conditional &&
        a.length > 0 &&
        a.length <= 50 &&
        new Set(a).size === a.length &&
        a.every((v) => text(v) && v === v.trim() && !/^[=']/.test(v))
      );
    case 'contains':
      return conditional && a.length === 1 && text(a[0]);
    case 'above':
    case 'below':
      return conditional && a.length === 1 && number(a[0]);
    case 'between':
      return a.length === 2 && a.every(number) && Number(a[0]) <= Number(a[1]);
    default:
      return false;
  }
}
export function accepts(rule: GridRule, v: string) {
  if (!v) return true;
  switch (rule.kind) {
    case 'check':
      return v === 'TRUE' || v === 'FALSE';
    case 'list':
      return rule.args!.includes(v);
    case 'between':
      return number(v) && Number(v) >= Number(rule.args![0]) && Number(v) <= Number(rule.args![1]);
    default:
      return false;
  }
}
export function matchesRule(rule: GridRule, c?: Calculated) {
  if (!c || c.error) return false;
  const args = rule.args!;
  if (rule.kind === 'contains') return c.value.toLowerCase().includes(args[0].toLowerCase());
  const n = c.number;
  if (n === undefined) return false;
  return rule.kind === 'above'
    ? n > Number(args[0])
    : rule.kind === 'below'
      ? n < Number(args[0])
      : n >= Number(args[0]) && n <= Number(args[1]);
}
export function layoutError(tab: Worksheet): Label | undefined {
  const fx = tab.freeze_cols ?? 0,
    fy = freezeRows(tab);
  if (
    !Number.isInteger(fx) ||
    !Number.isInteger(fy) ||
    fx < 0 ||
    fx > 12 ||
    fy < 0 ||
    fy > 20 ||
    (tab.frozen && tab.freeze_rows)
  )
    return 'sheetFreezeLimits';
  const merges = areas(tab.merges),
    validation = areas(tab.validation),
    conditions = areas(tab.conditions);
  if (merges.length > 128 || validation.length > 64 || conditions.length > 64) return 'sheetRulesLimit';
  for (const group of [merges, conditions, validation]) {
    for (const [i, { rect: r }] of group.entries()) {
      if (!r || group.slice(0, i).some((p) => overlap(p.rect, r))) return 'sheetOverlap';
    }
  }
  let covered = 0;
  for (const { rect: r, value } of merges) {
    if (!value || areaSize(r) < 2 || (r.left <= fx && fx < r.right) || (r.top <= fy && fy < r.bottom))
      return 'sheetMergeFreeze';
    covered += areaSize(r);
    if (covered > maxCells) return 'sheetLimit';
    for (let y = r.top; y <= r.bottom; y++)
      for (let x = r.left; x <= r.right; x++)
        if ((x !== r.left || y !== r.top) && tab.cells[address({ x, y })]) return 'sheetMergeContent';
  }
  if (
    conditions.some(({ value }) => !validRule(value, true)) ||
    validation.some(({ value }) => !validRule(value, false))
  )
    return 'sheetBadRule';
  if (!validation.length) return;
  if (validation.some((v) => merges.some((m) => overlap(v.rect, m.rect)))) return 'sheetOverlap';
  for (const [a, v] of Object.entries(tab.cells)) {
    const p = position(a)!;
    const match = validation.find((c) => includesCell(c.rect, p));
    if (match && !accepts(match.value, v)) return 'sheetRejected';
  }
}
export function mergePatch(tab: Worksheet, r: Rectangle) {
  const merges = { ...tab.merges };
  const intersections = areas(merges).filter((m) => overlap(m.rect, r));
  if (intersections.length) {
    for (const { key } of intersections) delete merges[key];
  } else if (areaSize(r) > 1) merges[areaName(r)] = true;
  return { merges };
}
export function expandedRange(selected: Rectangle, merges: ReturnType<typeof areas<boolean>>) {
  let r = selected;
  for (let i = 0; i < merges.length; i++) {
    const before = r;
    for (const { rect: m } of merges)
      if (overlap(m, r) && (m.left < r.left || m.right > r.right || m.top < r.top || m.bottom > r.bottom))
        r = {
          left: Math.min(m.left, r.left),
          top: Math.min(m.top, r.top),
          right: Math.max(m.right, r.right),
          bottom: Math.max(m.bottom, r.bottom),
        };
    if (before === r) break;
  }
  return r;
}
