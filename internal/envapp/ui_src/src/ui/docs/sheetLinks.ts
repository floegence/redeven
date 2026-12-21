import { areaSize, parseArea } from './gridRules';
import { maxCells, type Worksheet } from './workbook';
import type { Label } from './workspace';
export const maxLiveCards = 12,
  maxLiveBooks = 4;
export type LiveKind = 'table' | 'chart' | 'pivot' | 'range' | 'insights';
export type SheetLink = { id: string; tab: string; kind: LiveKind; key: string };
export const refID = ({ id, tab, kind, key }: SheetLink) => [id, 'sheet', tab, kind, key].join('/');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function boardID(href: string) {
  const parts = href.split('/');
  if (parts.length === 3 && parts[0] === '#docs' && uuid.test(parts[1]) && parts[2] === 'dashboard') return parts[1];
}
export function parseSheetLink(href: string): SheetLink | undefined {
  const parts = href.split('/');
  if (parts.length !== 6) return;
  const [prefix, id, type, tab, kind, key] = parts;
  if (prefix !== '#docs' || !uuid.test(id) || type !== 'sheet' || !uuid.test(tab)) return;
  if (kind === 'range' || kind === 'insights') {
    const r = parseArea(key);
    if (r && areaSize(r) <= maxCells) return { id, tab, kind, key };
  } else if ((kind === 'table' || kind === 'chart' || kind === 'pivot') && uuid.test(key))
    return { id, tab, kind, key };
}
export const liveLabels = {
  table: 'sheetTable',
  chart: 'sheetChart',
  pivot: 'sheetPivot',
  range: 'sheetChartRange',
  insights: 'sheetProfile',
} as const;
export function reportItems(id: string, tab: Worksheet, area: string) {
  const list: (SheetLink & { name: string })[] = [];
  const add = (kind: LiveKind, key: string, name = key) => list.push({ id, tab: tab.id, kind, key, name });
  const r = parseArea(area);
  if (r && areaSize(r) <= maxCells) {
    if (r.bottom > r.top) add('insights', area);
    add('range', area);
  }
  for (const [key, p] of Object.entries(tab.pivots ?? {})) add('pivot', key, p.title);
  for (const [key, c] of Object.entries(tab.charts ?? {})) add('chart', key, c.title);
  for (const [key, t] of Object.entries(tab.tables ?? {})) add('table', key, t.name);
  return list;
}
// Never interpolate model prose as authored Markdown or save any displayed
// preview. Identifiers resolve independently for each reader.
export function reportMarkdown(items: SheetLink[], t: (k: Label) => string, notes: string, revision: number) {
  const escape = (s: string) => s.replace(/([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '\\$1');
  return (
    [
      notes && '## ' + t('sheetFromRevision') + ' ' + revision,
      notes &&
        notes
          .trim()
          .split(/\r?\n/)
          .map((s) =>
            s
              .trim()
              .split(/((?:https?:\/\/|www\.)[^\s`]+)/gi)
              .map((text, index) => (index % 2 ? '`' + text + '`' : escape(text)))
              .join(''),
          )
          .join('\n\n'),
      ...items.map((v) => '[' + t(liveLabels[v.kind]) + '](#docs/' + refID(v) + ')'),
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  );
}
