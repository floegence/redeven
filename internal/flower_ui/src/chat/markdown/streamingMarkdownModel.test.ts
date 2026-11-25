// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createMarkdownParser } from '@floegence/floe-webapp-core/markdown';
import { createMarkdownRenderModel } from './streamingMarkdownModel';
import { createIncrementalMarkdownDOM } from './incrementalMarkdownDOM';
import { createFlowerMarkdownRenderer } from './markedConfig';
import { createIncrementalCitations } from './incrementalCitations';
import { createMessageTextSource } from '../../messageTextSource';

function fixture(initial = '', citationSources: readonly import('../../contracts/flowerSurfaceContracts').FlowerCitationSource[] = []) {
  const markdown = createMarkdownParser({ breaks: false });
  markdown.use({ renderer: createFlowerMarkdownRenderer() });
  let streaming = true;
  const citations = createIncrementalCitations(markdown, { sources: () => citationSources, unavailable: () => 'Unavailable', streaming: () => streaming });
  citations.sources();
  const root = document.createElement('div'); document.body.appendChild(root);
  const dispose = vi.fn();
  const dom = createIncrementalMarkdownDOM(markdown, root, () => ({ dispose }), citations.locate, undefined, citations.forget);
  const model = createMarkdownRenderModel(markdown, (update, live, reset) => dom.apply(update, live, reset), { reset: citations.reset, append: citations.index.append });
  let text = initial; const chunks: string[] = [];
  const source = { get length() { return chunks.length; }, get revision() { return chunks.length; }, read: (from: number) => chunks.slice(from) };
  model.update(() => text, true, source);
  return { root, model, markdown, source, dispose, dom, citations,
    append(delta: string) { text += delta; chunks.push(delta); model.update(() => { throw new Error('full source read during append'); }, true, source); },
    finish() { streaming = false; model.update(() => text, false, source); },
    replace(next: string) { text = next; model.update(() => text, false, undefined); },
  };
}
function normalizeHTML(html: string) { const element = document.createElement('div'); element.innerHTML = html; return element.innerHTML; }
function canonicalHTML(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const span of [...copy.querySelectorAll('span:not([class])')].reverse()) span.replaceWith(...span.childNodes);
  return [...copy.children].map(node => node.innerHTML).join('');
}
describe('incremental Markdown DOM', () => {
  it('validates identical source handoff once and parses cold final content only once', () => {
    const markdown = createMarkdownParser();
    const model = createMarkdownRenderModel(markdown, () => {}, { reset() {}, append() {} });
    const source = createMessageTextSource(() => 0, () => {});
    source.append('complete');
    model.update(() => 'complete', true, source.source);
    model.update(() => 'complete', false);
    expect(model.diagnostics().fullParses).toBe(2);
    const history = createMarkdownRenderModel(markdown, () => {}, { reset() {}, append() {} });
    history.update(() => 'complete', false);
    expect(history.diagnostics().fullParses).toBe(1);
  });
  it('catches up a paused consumer after append log eviction without losing text or stable nodes', () => {
    const markdown = createMarkdownParser({ breaks: false });
    const log = createMessageTextSource(() => 0, () => {});
    let text = 'Initial';
    let assembled = '';
    const apply = vi.fn();
    const model = createMarkdownRenderModel(markdown, apply, { reset() { assembled = ''; }, append(value) { assembled += value; } });
    model.update(() => text, true, log.source);
    for (let index = 0; index < 1000; index++) { text += 'x'; log.append('x'); }
    expect(log.source.start).toBeGreaterThan(0);
    model.update(() => text, true, log.source);
    expect(assembled).toBe(text);
    expect(model.diagnostics().fullParses).toBe(1);
    log.append('!'); text += '!';
    model.update(() => { throw new Error('unnecessary complete read'); }, true, log.source);
    expect(assembled).toBe(text);
  });

  it.each([1, 3, 11])('retains the complete billing list across %i-character deltas and snapshot correction', size => {
    const source = 'Added `api/internal/billing/limits_test.go`:\n\n'
      + '- **Under the limit** — 80 units are recorded normally.\n'
      + '- **Over the limit** — the next 30 units return `ErrLimitExceeded`.\n'
      + '- **No partial writes** — the bucket stays at 80 after a rejection.\n\n'
      + 'One follow-up: `NewMeter` never initializes `limits`, so limits only apply when set explicitly. Want me to load them from config next?';
    const streamed = source.replace(':\n\n', ':\n\n\n');
    const f = fixture();
    try {
      for (let at = 0; at < streamed.length; at += size) f.append(streamed.slice(at, at + size));
      expect(f.root.querySelectorAll('ul > li')).toHaveLength(3);
      f.finish();
      f.replace(source);
      expect(f.root.querySelectorAll('ul > li')).toHaveLength(3);
      expect(canonicalHTML(f.root)).toBe(normalizeHTML(String(f.markdown.parse(source))));
      f.replace('Replacement paragraph.');
      expect(f.root.querySelector('ul')).toBeNull();
      expect(f.root.textContent).toBe('Replacement paragraph.\n');
    } finally {
      f.dom.dispose();
      f.root.remove();
    }
  });
  it('keeps stable blocks, active text nodes, selection, and copy targets through ordinary appends', () => {
    const f = fixture('Stable\n\nTail');
    const stable = f.root.firstChild; const tail = f.root.lastChild; const text = tail!.firstChild!.firstChild!.firstChild!;
    const selection = window.getSelection()!; const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 4); selection.addRange(range);
    for (let i = 0; i < 1000; i++) f.append('x');
    expect(f.root.firstChild).toBe(stable); expect(f.root.lastChild).toBe(tail);
    expect(tail!.firstChild!.firstChild!.firstChild).toBe(text); expect(selection.toString()).toBe('Tail');
    expect(f.root.textContent).toBe('Stable\nTail' + 'x'.repeat(1000) + '\n'); expect(f.model.diagnostics().fullParses).toBe(1);
    f.dom.dispose(); expect(f.root.children).toHaveLength(0);
  });
  it.each(['x'.repeat(1 << 20), '\x60\x60\x60text\n' + 'x'.repeat(1 << 20)])('appends long text/code without full source access, parsing, or replacement', initial => {
    const f = fixture(initial); const node = f.root.firstChild; const before = f.model.diagnostics();
    for (let i = 0; i < 200; i++) f.append(' additional text');
    expect(f.root.firstChild).toBe(node); expect(f.model.diagnostics().parsedCharacters).toBe(before.parsedCharacters);
    expect(f.root.textContent!.length).toBe((initial.startsWith('\x60') ? initial.length - 8 : initial.length + 1) + 200 * 16);
  });
  it('preserves an unchanged code control when a snapshot removes later blocks', () => {
    const prefix = '\x60\x60\x60text\nstable code\n\x60\x60\x60\n\n';
    const f = fixture(prefix + 'First paragraph.\n\nSecond paragraph.');
    const code = f.root.querySelector('code');
    f.replace(prefix + 'First paragraph.');
    expect(f.root.querySelector('code')).toBe(code);
    f.dom.dispose();
  });
  it('replaces appended inline text when a snapshot restores the original paragraph', () => {
    const f = fixture('Original');
    f.append(' appended');
    f.replace('Original\n\nNew tail');
    expect(canonicalHTML(f.root)).toBe(normalizeHTML(String(f.markdown.parse('Original\n\nNew tail'))));
    f.dom.dispose();
  });
  it('matches authoritative semantics at every random chunk boundary and after completion', () => {
    const cases = [
      '# Title\n\n中文🌸 **bold** [guide][ref]\n\n[ref]: /path\n\nEnd',
      'heading\n===\n\n| a | b |\n| --- | --- |\n| c | d |\n\nDone',
      '- one\n- two\n  - nested\n\n> quote\n> **bold**\n\nEnd',
      '\x60\x60\x60ts\nconst x = 1;\n\x60\x60\x60\n\n![image](/a.png)',
      'plain &amp; <script>alert(1)</script> [link](javascript:alert(1))',
    ];
    for (const source of cases) for (const size of [1, 3, 11]) {
      const f = fixture(); let prefix = '';
      for (let at = 0; at < source.length; at += size) {
        const delta = source.slice(at, at + size); prefix += delta; f.append(delta);
        if (source.startsWith('plain &amp;') && /^.*\[link\]\([^)]*(?:\(1\)?)?$/.test(prefix) && f.root.querySelector('[data-flower-pending-link]')) {
          expect(f.root.querySelector('[data-flower-pending-link]')?.textContent).toBe('link');
          expect(f.root.querySelector('a[href]')).toBeNull();
        } else expect(canonicalHTML(f.root), JSON.stringify({ prefix, size })).toBe(normalizeHTML(String(f.markdown.parse(prefix))));
      }
      f.finish(); expect(canonicalHTML(f.root)).toBe(normalizeHTML(String(f.markdown.parse(source)))); f.dom.dispose();
    }
  });
  it('resolves exact Unicode citation ranges from the same parse and leaves code and escapes literal', () => {
    const marker = '\uE200cite\uE202ref\uE201';
    const f = fixture('', [{ url: 'https://example.com/', title: 'Docs', start_index: 4, end_index: 4 + [...marker].length }]);
    for (const delta of ['你好😀 ', '\uE200', 'cite', '\uE202ref', '\uE201', ' done']) f.append(delta);
    expect(f.root.querySelector('a.flower-chat-citation')?.textContent).toBe('Docs');
    expect(f.citations.remaining()).toEqual([]); expect(f.root.textContent).toBe('你好😀 Docs done\n');
    f.finish(); expect(f.root.textContent).toBe('你好😀 Docs done\n');
    const code = fixture('\x60' + marker + '\x60 \\' + marker);
    expect(code.root.textContent).toContain(marker); expect(code.root.querySelector('.flower-chat-citation-unavailable')).toBeNull();
  });
  it('releases used citation positions when a block is removed or becomes literal code', () => {
    const marker = '\uE200cite\uE202ref\uE201';
    const source = { url: 'https://example.com/', title: 'Docs', start_index: 0, end_index: [...marker].length };
    const f = fixture(marker, [source]);
    expect(f.citations.remaining()).toEqual([]);
    f.replace('plain');
    expect(f.citations.remaining()).toEqual([source]);
    f.dom.dispose();
  });
  it('keeps retained citations used when a completed snapshot changes later prose', () => {
    const marker = '\uE200cite\uE202ref\uE201';
    const f = fixture(marker + '\n\nOld tail', [{ url: 'https://example.com/', title: 'Docs', start_index: 0, end_index: [...marker].length }]);
    f.finish();
    f.replace(marker + '\n\nNew tail');
    expect(f.root.querySelector('a.flower-chat-citation')?.textContent).toBe('Docs');
    expect(f.citations.remaining()).toEqual([]);
    f.dom.dispose();
  });
  it('handles source replacement, deletion, completion, and normalization without stale blocks', () => {
    const f = fixture('old\r'); f.append('\nnew'); f.finish(); expect(f.root.textContent).toBe('old\nnew\n');
    f.replace('changed'); expect(f.root.textContent).toBe('changed\n'); f.replace(''); expect(f.root.textContent).toBe('');
  });
  it.each([
    '> first line\n> second marker MARK\n',
    '| Header | Source |\n| --- | --- |\n| value | MARK |\n',
    '- first\n  - nested MARK\n',
    '> repeated repeated\n> 你好😀 MARK\n',
    '| Source | Literal |\n| --- | --- |\n| MARK | escaped \\| pipe |\n',
  ])('locates citations in nested syntax without a second full lexer: %s', template => {
    const marker = '\uE200cite\uE202nested\uE201';
    const text = template.replace('MARK', marker);
    const start = [...text.slice(0, text.indexOf(marker))].length;
    const f = fixture('', [{ url: 'https://example.com/', title: 'Nested', start_index: start, end_index: start + [...marker].length }]);
    for (const char of text) f.append(char);
    f.finish();
    expect(f.root.querySelector('a.flower-chat-citation')?.textContent).toBe('Nested');
    expect(f.citations.remaining()).toEqual([]);
    f.dom.dispose();
  });
});
