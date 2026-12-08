import { describe, expect, it, vi } from 'vitest';
import { resolveFileLinkTarget, selectFileLinkTarget } from './fileLinkTarget';

describe('file citation targets', () => {
  it.each([
    ['../a%20b.ts#L23-L30', { path: '/a b.ts', location: { line: 23, endLine: 30 } }],
    ['./src.ts:23:9', { path: '/work/src.ts', location: { line: 23, column: 9 }, literalPath: '/work/src.ts:23:9' }],
    ['./hello%3A23', { path: '/work/hello:23' }],
    ['%E6%96%87%23%25%3F.md#%E6%A0%87%E9%A2%98', { path: '/work/文#%?.md', location: { heading: '标题' } }],
    ['/dir/code.ts#L23C9', { path: '/dir/code.ts', location: { line: 23, column: 9 } }],
    ['./report%2520.txt', { path: '/work/report%20.txt' }],
  ])('resolves %s', (href, expected) => expect(resolveFileLinkTarget(String(href), '/work')).toEqual(expected));

  it.each(['%5cfoo', '%00', 'file:///a', '//host/a', '#local', '/a#L0', '/a#L12-L2', '/bad%ZZ', 'bad#%00'])('rejects %s', href => expect(resolveFileLinkTarget(href, '/work')).toBeUndefined());

  it('prefers the literal file and only interprets a legacy suffix after confirmed absence', async () => {
    const target = resolveFileLinkTarget('/a:23', '')!;
    const check = vi.fn(async (_path: string) => {});
    expect(await selectFileLinkTarget(target, check)).toEqual({ path: '/a:23' });
    expect(check).toHaveBeenCalledWith('/a:23');
    check.mockRejectedValueOnce(Object.assign(new Error(), { code: 404 }));
    expect(await selectFileLinkTarget(target, check)).toEqual({ path: '/a', location: { line: 23 } });
    for (const error of [new Error('not found'), Object.assign(new Error(), {status: 403}), new DOMException('Cancelled', 'AbortError')]) {
      check.mockRejectedValueOnce(error);
      await expect(selectFileLinkTarget(target, check)).rejects.toBe(error);
    }
  });
});
