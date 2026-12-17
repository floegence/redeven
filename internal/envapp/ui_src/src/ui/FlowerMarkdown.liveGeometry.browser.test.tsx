import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it } from 'vitest';
import { FlowerMarkdownBlock } from '../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';

it.each([325, 625])('keeps branded table links in place during streaming and publication at %ipx', async width => {
  const root = document.createElement('div');
  root.className = 'flower-message-bubble-assistant'; root.style.width = `${width}px`; document.body.append(root);
  const [text, setText] = createSignal('| Stage | Implementation |\n| --- | --- |\n');
  const [streaming, setStreaming] = createSignal(true);
  const dispose = render(() => <FlowerMarkdownBlock content={text()} streaming={streaming()} mediaEnabled copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
  const append = async (delta: string) => {
    setText(previous => previous + delta);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  };
  try {
    for (const chunk of '| Embeddings | Local models, e.g. [`multilingual-e5-small`](https://huggingface.co/'.match(/.{1,4}/g)!) setText(previous => previous + chunk);
    await append('intfloat/');
    const geometry = () => [...root.querySelectorAll('tbody a code')].map(code => [...code.getClientRects()].map(rect => [rect.left, rect.width]));
    const pending = root.querySelector('tbody a[data-flower-pending-link]');
    expect(pending).toBeTruthy();
    expect(pending?.hasAttribute('href')).toBe(false);
    const before = geometry();
    expect(before).toHaveLength(1);
    await append('multilingual-e5-small)');
    expect(root.querySelector('tbody a[data-flower-link-icon="color"]')).toBe(pending);
    expect(geometry()).toEqual(before);
    for (const chunk of ' |\n| Vectors | An embedded index with [`sqlite-vec`](https://github.com/asg017/sqlite-vec) |\n') setText(previous => previous + chunk);
    await append('\nVerified locally.');
    const marks = () => [...root.querySelectorAll('tbody a')].map(link => link.getAttribute('data-flower-link-icon'));
    const live = geometry();
    expect(marks()).toEqual(['color', 'mono']);
    expect(live).toHaveLength(2);
    setStreaming(false);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(marks()).toEqual(['color', 'mono']);
    expect(geometry()).toEqual(live);
  } finally { dispose(); root.remove(); }
});

it.each([180, 390, 760])('keeps the link label, table and selected row stable at %ipx', async width => {
  const root = document.createElement('div');
  root.className = 'flower-message-bubble-assistant'; root.style.width = `${width}px`; document.body.append(root);
  const [text, setText] = createSignal('Read ');
  const [streaming, setStreaming] = createSignal(true);
  const dispose = render(() => <FlowerMarkdownBlock content={text()} streaming={streaming()} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
  const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const append = async (delta: string) => { setText(previous => previous + delta); await paint(); };
  try {
    await append('[Google 发布公告](https://example.org/');
    const label = root.querySelector('a[data-flower-pending-link]')!;
    expect(label.textContent).toBe('Google 发布公告'); expect(label.hasAttribute('href')).toBe(false);
    const height = root.getBoundingClientRect().height;
    await append('long-destination/'.repeat(8)); await append(')');
    expect(root.querySelector('a[href]')).toBe(label);
    expect(Math.abs(root.getBoundingClientRect().height - height)).toBeLessThanOrEqual(1);
    await append('\n\n| Action | Description |\n|---|---|\n| **First** | Read the source |\n| Second | ');
    const table = root.querySelector('table')!, row = table.tBodies[0].rows[0], header = table.tHead!.rows[0].cells[0];
    const offset = header.getBoundingClientRect().width;
    const scroll = table.parentElement!; scroll.scrollLeft = 24;
    const left = scroll.scrollLeft;
    expect(left).toBe(width === 180 ? 24 : 0);
    expect(root.scrollWidth).toBe(root.clientWidth);
    const selection = document.getSelection()!, range = document.createRange();
    range.selectNodeContents(row.cells[0].querySelector('strong')!); selection.removeAllRanges(); selection.addRange(range);
    for (const delta of ['A long explanation ', '[Documentation](https://example.org/', 'guide)', ' |\n', '\nDone.']) {
      await append(delta);
      expect(root.querySelector('table')).toBe(table); expect(table.tBodies[0].rows[0]).toBe(row);
      expect(header.getBoundingClientRect().width).toBeCloseTo(offset, 0);
      expect(scroll.scrollLeft).toBe(left); expect(selection.toString()).toBe('First');
    }
    setStreaming(false); await paint();
    expect(table.tBodies[0].rows[0]).toBe(row); expect(selection.toString()).toBe('First');
    expect(table.querySelector('a')?.href).toBe('https://example.org/guide');
  } finally { document.getSelection()?.removeAllRanges(); dispose(); root.remove(); }
});

it('preserves authored escapes when punctuation arrives one character at a time', async () => {
  const root = document.createElement('div'); document.body.append(root);
  const [text, setText] = createSignal('');
  const [streaming, setStreaming] = createSignal(true);
  const dispose = render(() => <FlowerMarkdownBlock content={text()} streaming={streaming()} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
  try {
    const source = String.raw`\*\*Neon\*\* [Docs]\(https\://example.org\)\
\| Action | Tool |`;
    for (const char of source) setText(current => current + char);
    setStreaming(false);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(root.querySelector('strong,table,[data-flower-pending-link]')).toBeNull();
    expect(root.textContent).toContain('**Neon** [Docs](https://example.org)');
    expect(root.textContent).toContain('| Action | Tool |');
  } finally { dispose(); root.remove(); }
});
