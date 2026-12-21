// @vitest-environment jsdom
import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docsTeams } from '../i18n/locales/docsTeams';
import { SUPPORTED_LOCALES } from '../i18n/localeMeta';
import { marked } from 'marked';
import { internalLink, linkID, referenceMarkdown, mentionBoundary } from './References';
import { createSearch, literalPattern } from './search';
import type { DocsWorkspace } from './workspace';

describe('Team translations', () => {
  it.each(SUPPORTED_LOCALES)('defines every team label for %s', (locale) => {
    expect(Object.keys(docsTeams[locale]).sort()).toEqual(Object.keys(docsTeams['en-US']).sort());
    expect(Object.values(docsTeams[locale]).every((value) => value.trim().length > 0)).toBe(true);
  });
});

describe('Document references', () => {
  const id = '6c636da2-3fce-4a80-82fb-65296eac8dc7';
  it('round-trips an escaped label as one stable local destination', () => {
    const source = referenceMarkdown('](/other) [a*](https://example.org)', id);
    const links: string[] = [];
    marked.walkTokens(marked.lexer(source), (token) => {
      if (token.type === 'link') links.push(token.href);
    });
    expect(links).toEqual([internalLink(id)]);
    expect(linkID(links[0])).toBe(id);
    for (const prefix of ['https://example.org/', '/#', ' ']) expect(linkID(prefix + links[0])).toBeUndefined();
    expect(linkID(links[0] + '?other')).toBeUndefined();
  });
  it('keeps email input literal', () => {
    expect(mentionBoundary('name+tag')).toBe(false);
    expect(mentionBoundary('See ')).toBe(true);
  });
});

describe('Document search', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it('marks literal punctuation, repeated matches and Unicode', () => {
    const value = 'A+B [x] a+b';
    expect(value.match(literalPattern('a+b'))).toEqual(['A+B', 'a+b']);
    expect(value.match(literalPattern('[x]'))).toEqual(['[x]']);
    expect('a. b.'.match(literalPattern('.'))).toEqual(['.', '.']);
    expect('\u6307\u6807'.match(literalPattern('\u6807'))).toEqual(['\u6807']);
  });
  it('discards late pages and cancels in-flight queries on scope disposal', async () => {
    vi.useFakeTimers();
    const [term, setTerm] = createSignal('old');
    const [filter, setFilter] = createSignal('all');
    const [kind, setKind] = createSignal<'' | 'dashboard'>('');
    const requests: Array<{ resolve: (p: unknown) => void; signal: AbortSignal }> = [];
    const request = vi.fn(
      (_url: string, _method: string, _body: unknown, signal: AbortSignal) =>
        new Promise((resolve) => requests.push({ resolve, signal })),
    );
    let stop!: () => void;
    const search = createRoot((dispose) => {
      stop = dispose;
      return createSearch({ request, library: () => [] } as unknown as DocsWorkspace, term, filter, kind);
    });
    await vi.advanceTimersByTimeAsync(200);
    setTerm('current');
    setFilter('favorites');
    await vi.advanceTimersByTimeAsync(200);
    expect(requests[0].signal.aborted).toBe(true);
    expect(request).toHaveBeenLastCalledWith(
      '/search',
      'POST',
      { query: 'current', filter: 'favorites', offset: 0 },
      expect.anything(),
    );
    requests[1].resolve({ items: [{ id: 'one' }], more: true });
    await Promise.resolve();
    requests[0].resolve({ items: [{ id: 'outdated' }], more: false });
    await Promise.resolve();
    expect(Array.from(search.hits().keys())).toEqual(['one']);
    search.next();
    expect(request.mock.calls[2][2]).toMatchObject({ offset: 1 });
    setKind('dashboard');
    expect(requests[2].signal.aborted).toBe(true);
    expect(search.hits().size).toBe(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(request.mock.calls[3][2]).toEqual({ query: 'current', filter: 'favorites', kind: 'dashboard', offset: 0 });
    stop();
    expect(requests[3].signal.aborted).toBe(true);
  });
});
