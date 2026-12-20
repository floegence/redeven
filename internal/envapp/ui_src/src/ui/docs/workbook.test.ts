import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import init from '@ironcalc/wasm';
import { previewBook } from './sheetPreview';
import { canShift, replaceInputs } from './sheetOperations';
import { evaluate } from './sheetEngine';
import { sheets } from '../i18n/locales/docsSheets';
import { SUPPORTED_LOCALES } from '../i18n/localeMeta';
import {
  address,
  position,
  delimited,
  encodeRows,
  safeText,
  mergeBooks,
  validSheet,
  validSize,
  type Workbook,
} from './workbook';

function sample(): Workbook {
  return {
    version: 1,
    sheets: [
      {
        id: 'first',
        name: 'Budget',
        cells: {
          A1: '10',
          B1: '=A1*$A$2',
          A2: '5',
          C1: '001643',
          D1: '=1/0',
          E1: '=IFERROR(D1,42)',
          F1: '=SUM(A1:A2)',
        },
      },
      { id: 'next', name: 'Totals', cells: { A1: '=Budget!B1+Budget!A1' } },
    ],
  };
}

describe('Sheets calculations in the published headless engine', () => {
  beforeAll(async () => {
    const path = createRequire(import.meta.url).resolve('@ironcalc/wasm');
    const bytes = await readFile(join(dirname(path), 'wasm_bg.wasm'));
    await init({ module_or_path: Uint8Array.from(bytes) });
  });
  it('evaluates cross-tab dependencies with errors and leading zeros', () => {
    const book = sample(),
      result = evaluate(book);
    expect(result.values[0]).toMatchObject({
      B1: { number: 50 },
      C1: { value: '001643' },
      D1: { error: true },
      E1: { number: 42 },
      F1: { number: 15 },
    });
    expect(result.values[1].A1.number).toBe(60);
    book.sheets[0].cells.A1 = '20';
    expect(evaluate(book).values[1].A1.number).toBe(120);
  });
  it('renames references, keeps absolute coordinates when filling and preserves source', () => {
    const book = sample();
    const renamed = evaluate(book, { sheet: 0, rename: 'New budget' }).updated!;
    expect(renamed.sheets[1].cells.A1).toContain("'New budget'!");
    expect(evaluate(renamed).values[1].A1.number).toBe(60);
    const next = evaluate(book, { sheet: 0, top: 1, bottom: 2, left: 2, right: 2 }).updated!;
    expect(next.sheets[0].cells.B2).toBe('=A2*$A$2');
    expect(evaluate(next).values[0].B2.number).toBe(25);
    expect(book).toEqual(sample());
  });
  it('moves cells, width and formatting with inserted columns and updates cross-tab references', () => {
    const b = sample();
    b.sheets[0].widths = { B: 140 };
    b.sheets[0].formats = { B1: 3 };
    const insert = evaluate(b, { kind: 'axis', sheet: 0, axis: 'x', at: 1, count: 1, remove: false }).updated!;
    expect(insert.sheets[0].cells.C1).toBe('=B1*$B$2');
    expect(insert.sheets[0].widths?.C).toBe(140);
    expect(insert.sheets[0].formats?.C1).toBe(3);
    expect(evaluate(insert).values[1].A1.number).toBe(60);
    const del = evaluate(insert, { kind: 'axis', sheet: 0, axis: 'y', at: 2, count: 1, remove: true }).updated!;
    expect(del.sheets[0].cells.C1).toContain('#REF!');
    expect(() => evaluate(insert, { kind: 'deleteTab', sheet: 0 })).toThrow();
    expect(evaluate(insert, { kind: 'deleteTab', sheet: 1 }).updated!.sheets).toHaveLength(1);
  });
  it('orders complete ranges with formats and mixed formula references', () => {
    const b = sample();
    b.sheets[0].cells = { A1: '2', A2: '1', B1: '=A1*$C$1', B2: '=A2*$C$1', C1: '3' };
    b.sheets[0].formats = { B2: 4 };
    const sorted = evaluate(b, {
      kind: 'sort',
      sheet: 0,
      area: { top: 1, bottom: 2, left: 1, right: 2 },
      column: 1,
      descending: false,
    }).updated!;
    expect(sorted.sheets[0].cells).toMatchObject({ A1: '1', A2: '2', B1: '=A1*$C$1', B2: '=A2*$C$1' });
    expect(sorted.sheets[0].formats).toEqual({ B1: 4 });
  });
  it('previews only checked inputs, recalculates dependencies and leaves source unchanged', () => {
    const base = sample();
    const updated = previewBook(
      base,
      0,
      [
        ['A1', '20'],
        ['A2', '4'],
        ['C1', ''],
      ],
      [0, 2],
    );
    expect(evaluate(updated).values[1].A1.number).toBe(120);
    expect(updated.sheets[0].cells.C1).toBeUndefined();
    expect(base).toEqual(sample());
  });
  it('never shifts past bounds or treats replacement characters as patterns', () => {
    const s = sample().sheets[0];
    s.cells.CZ10000 = 'Exact $1';
    expect(canShift(s, { kind: 'axis', sheet: 0, axis: 'x', at: 4, count: 1, remove: false })).toBe(false);
    expect(canShift(s, { kind: 'axis', sheet: 0, axis: 'y', at: 1, count: 1, remove: false })).toBe(false);
    expect(replaceInputs(s, [{ x: 104, y: 10000 }], '$1', '$&')?.CZ10000).toBe('Exact $&');
  });
  it('preserves sheet permutations and supports Unicode names', () => {
    const book = sample();
    book.sheets[0].name = 'Sheet2';
    book.sheets[1].name = 'Sheet1';
    book.sheets[1].cells.A1 = '=Sheet2!A1';
    expect(evaluate(book).values[1].A1.number).toBe(10);
    const next = evaluate(book, { sheet: 0, rename: '预算' }).updated!;
    expect(evaluate(next).values[1].A1.number).toBe(10);
  });
});

describe('Workbook data contract', () => {
  it.each(SUPPORTED_LOCALES)('has a complete catalog for %s', (lang) => {
    expect(Object.keys(sheets[lang]).sort()).toEqual(Object.keys(sheets['en-US']).sort());
    expect(Object.values(sheets[lang]).every((x) => x.trim())).toBe(true);
  });
  it('round trips cell addresses and enforces input bounds', () => {
    for (let x = 1; x <= 104; x++) expect(position(address({ x, y: 10000 }))).toEqual({ x, y: 10000 });
    for (const a of ['DA1', 'X0', '_', 'A10001', 'A01']) expect(position(a)).toBeUndefined();
    expect(validSheet('BUDGET', sample().sheets)).toBe(false);
    expect(validSheet('Data?', [])).toBe(false);
    expect(validSize(sample())).toBe(true);
  });
  it('merges only independent edits on unchanged structure', () => {
    const base = sample(),
      left = sample(),
      right = sample();
    delete left.sheets[0].cells.B1;
    right.sheets[0].cells.A1 = '17';
    const merged = mergeBooks(base, left, right)!;
    expect(merged.sheets[0].cells.A1).toBe('17');
    expect(merged.sheets[0].cells.B1).toBeUndefined();
    right.sheets[0].cells.B1 = 'new';
    expect(mergeBooks(base, left, right)).toBeUndefined();
    right.sheets[0].name = 'A';
    expect(mergeBooks(base, left, right)).toBeUndefined();
  });
  it('keeps CSV and TSV strings, escapes formula-like imports and rejects invalid input', () => {
    const row = ['Alpha', 'quoted "data"', 'two\nlines', 'comma,tab\t', ''];
    for (const sep of [',', '\t']) expect(delimited(encodeRows([row, row], sep), sep)).toEqual([row, row]);
    expect(delimited('"ab', ',')).toBeUndefined();
    expect(delimited('x,'.repeat(105), ',')).toBeUndefined();
    expect(safeText(' =2+2')).toBe("' =2+2");
    expect(safeText('-17')).toBe('-17');
    expect(safeText('00127')).toBe("'00127");
  });
});
