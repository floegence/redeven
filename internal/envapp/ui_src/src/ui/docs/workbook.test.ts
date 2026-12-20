import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import init from '@ironcalc/wasm';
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
