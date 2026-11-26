import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import brandCatalog from '../../../../../assets/flower_source_icons.json';
import '../index.css';
import { FlowerMarkdownBlock } from '../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { createFlowerSourceIconResolver, type FlowerSourceIcon } from '../../../../flower_ui/src/chat/markdown/flowerSourceIcons';
import type { FlowerCitationSource } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import '../../../../flower_ui/src/styles/flower.css';

let dispose: (() => void) | undefined;
let root: HTMLDivElement;
afterEach(async () => {
  dispose?.(); root?.remove(); vi.restoreAllMocks();
  document.documentElement.classList.remove('dark');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  await page.viewport(1280, 720);
});
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const marker = '\uE200cite\uE202turn1view5\uE201';
const prefix = '你好😀 ';
const source = { title: 'Official source', url: 'https://example.com/docs', start_index: 4, end_index: 4 + [...marker].length };

describe('Flower canonical citations in Chromium', () => {
  it('renders and decodes every bundled website mark locally in Markdown', async () => {
    const request = vi.fn();
    const links = brandCatalog.assets.map(({ label, domains }) => `[${label}](https://${domains[0]}/docs)`);
    root = document.createElement('div'); root.className = 'flower-message-bubble flower-message-bubble-assistant'; document.body.append(root);
    dispose = render(() => <FlowerMarkdownBlock content={links.join(' · ')} resolveSourceIcon={request} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    const anchors = Array.from(root.querySelectorAll('a[data-flower-link-icon]'));
    expect(anchors).toHaveLength(200);
    await Promise.all(anchors.map(async (anchor, index) => {
      const { label, domains, monochrome } = brandCatalog.assets[index];
      expect(anchor.textContent).toBe(label);
      expect(anchor.getAttribute('href')).toBe(`https://${domains[0]}/docs`);
      const style = getComputedStyle(anchor, '::before');
      const url = /^url\("(.*)"\)$/.exec(monochrome ? style.maskImage : style.backgroundImage)?.[1];
      expect(url, label).toBeTruthy();
      expect(new URL(url!).origin).toBe(location.origin);
      const image = new Image(); image.src = url!; await image.decode();
      expect(image.naturalWidth, label).toBeGreaterThan(0);
    }));
    expect(request).not.toHaveBeenCalled();
    await page.viewport(1000, 1000);
    root.style.width = '900px';
    for (const theme of ['classic-light', 'classic-dark']) {
      document.documentElement.classList.toggle('dark', theme === 'classic-dark');
      document.documentElement.dataset.floeShellTheme = theme;
      for (const host of ['go.dev', 'mysql.com', 'tensorflow.org']) {
        const link = root.querySelector(`a[href="https://${host}/docs"]`)!;
        const mark = getComputedStyle(link, '::before');
        expect(mark.maskImage, host).not.toBe('none');
        expect(mark.backgroundColor, host).toBe(getComputedStyle(link).color);
      }
      await page.screenshot({ element: root, path: `__screenshots__/flower-website-brands-${theme}.png` });
    }
  });

  it('uses the Coder mark and the file browser artwork for local references, including line numbers', async () => {
    const article = 'https://coder.com/docs/code-server/install/#docker';
    const runner = '/project/internal/codeapp/codeserver/runner.go:295';
    const [content, setContent] = createSignal(`现有 [启动实现](${runner}`);
    const [streaming, setStreaming] = createSignal(true);
    const open = vi.fn();
    root = document.createElement('div'); root.className = 'flower-message-bubble flower-message-bubble-assistant'; document.body.append(root);
    dispose = render(() => <FlowerMarkdownBlock content={content()} streaming={streaming()} mediaEnabled onOpenMediaLink={open} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    const pending = root.querySelector('a')!;
    expect(pending.querySelector('svg')).toBeNull();
    const selection = document.getSelection()!, range = document.createRange();
    range.selectNodeContents(pending); selection.removeAllRanges(); selection.addRange(range);
    expect(selection.toString(), pending.outerHTML).toBe('启动实现');
    setContent(text => text + ')'); await frame();
    expect(root.querySelector('a')).toBe(pending);
    expect(selection.toString()).toBe('启动实现'); selection.removeAllRanges();
    const cases = [
      [runner, 'runner.go'], ['./docs/browser-editor-runtime.md', 'browser-editor-runtime.md'],
      ['/project/backend.go:55:2', 'backend.go'], ['./Dockerfile', 'Dockerfile'], ['./a%20b.ts#L3', 'a b.ts'],
    ];
    setContent(text => text + ` · [Browser Editor 架构](${cases[1][0]}) · [code-server 安装文档](${article})\n\n| File |\n| --- |\n` + cases.slice(2).map(([href, name]) => `| [${name}](${href}) |`).join('\n') + '\n\n[Unknown site](https://unknown.example/runner.go) · [Fragment](#local)');
    setStreaming(false); await frame();
    expect(root.querySelector(`a[href="${article}"]`)?.getAttribute('data-flower-link-icon')).toBe('mono');
    for (const [href, name] of cases) {
      const link = root.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
      const use = link.querySelector('svg[aria-hidden="true"] use');
      expect(use, href).not.toBeNull();
      const target = document.getElementById(use!.getAttribute('href')!.slice(1));
      const reference = document.createElement('div');
      const release = render(() => <FileItemIcon item={{ name, type: 'file' }} size={16} />, reference);
      try {
        expect(target?.querySelector('svg')?.dataset.fileIconType).toBe(reference.querySelector('svg')!.dataset.fileIconType);
        expect(use!.getBoundingClientRect().width).toBeGreaterThan(8);
      } finally { release(); }
    }
    for (const href of ['https://unknown.example/runner.go', '#local']) expect(root.querySelector(`a[href="${href}"] svg`)).toBeNull();
    await expect.element(page.getByRole('link', { name: '启动实现', exact: true })).toBeVisible();
    root.querySelector<HTMLAnchorElement>(`a[href="${runner}"]`)!.click();
    await expect.poll(() => open.mock.calls.length).toBe(1);
    expect(open.mock.calls[0][1]).toBe(runner);
    for (const theme of ['classic-light', 'classic-dark']) {
      document.documentElement.classList.toggle('dark', theme === 'classic-dark'); document.documentElement.dataset.floeShellTheme = theme;
      root.style.width = theme === 'classic-light' ? '720px' : '300px';
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
      await page.screenshot({ element: root, path: `__screenshots__/flower-coder-file-links-${theme}.png` });
    }
  });

  it('marks known website links in prose without changing their names, destinations or selection', async () => {
    const workflow = 'https://github.com/jianyintang/magpie-in-redeven/actions/workflows/sync-magpie.yml';
    const run = 'https://github.com/jianyintang/magpie-in-redeven/actions/runs/45431508412';
    const [content, setContent] = createSignal(`已在 [Magpie 模板仓库](${workflow}`);
    const [streaming, setStreaming] = createSignal(true);
    const request = vi.fn();
    root = document.createElement('div'); root.className = 'flower-message-bubble flower-message-bubble-assistant'; document.body.append(root);
    dispose = render(() => <FlowerMarkdownBlock content={content()} streaming={streaming()} resolveSourceIcon={request} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    const first = root.querySelector('a')!;
    expect(first.hasAttribute('href')).toBe(false);
    expect(getComputedStyle(first, '::before').content).toBe('none');
    const selection = document.getSelection()!, range = document.createRange();
    range.selectNodeContents(first); selection.removeAllRanges(); selection.addRange(range);
    setContent(text => text + ') 启用版本检查。'); await frame();
    expect(root.querySelector('a')).toBe(first);
    expect(selection.toString()).toBe('Magpie 模板仓库'); selection.removeAllRanges();
    setContent(text => text + `\n\n[**GitHub 手动试跑**](${run})已通过。[视频](https://www.youtube.com/watch?v=test) · [GitHub](https://github.com.example.org) · [本地](./report.md)`);
    setStreaming(false); await frame();
    const links = Array.from(root.querySelectorAll('a'));
    expect(links.map(link => link.textContent)).toEqual(['Magpie 模板仓库', 'GitHub 手动试跑', '视频', 'GitHub', '本地']);
    expect(links.slice(0, 2).map(link => link.href)).toEqual([workflow, run]);
    await expect.element(page.getByRole('link', { name: 'Magpie 模板仓库', exact: true })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'GitHub 手动试跑', exact: true })).toBeVisible();
    expect(links[1].querySelector('strong')).not.toBeNull();
    for (const link of links.slice(0, 2)) {
      const icon = getComputedStyle(link, '::before');
      expect(icon.maskImage).not.toBe('none');
      expect(icon.content).toBe('""');
      expect(parseFloat(icon.width)).toBeGreaterThan(10);
      expect(link.target).toBe('_blank');
      expect(link.relList.contains('noopener')).toBe(true);
    }
    expect(getComputedStyle(links[2], '::before').backgroundImage).not.toBe('none');
    for (const link of links.slice(3)) expect(getComputedStyle(link, '::before').content).toBe('none');
    expect(request).not.toHaveBeenCalled();
    for (const theme of ['classic-light', 'classic-dark']) {
      document.documentElement.classList.toggle('dark', theme === 'classic-dark');
      document.documentElement.dataset.floeShellTheme = theme;
      root.style.width = theme === 'classic-light' ? '760px' : '220px';
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
      expect(getComputedStyle(first, '::before').backgroundColor).toBe(getComputedStyle(first).color);
      await page.screenshot({ element: root, path: `__screenshots__/flower-inline-websites-${theme}.png` });
    }
  });

  it('hides streamed markers, binds late sources and fits narrow reading surfaces', async () => {
    const [content, setContent] = createSignal(prefix);
    const [sources, setSources] = createSignal<readonly FlowerCitationSource[]>([]);
    const [streaming, setStreaming] = createSignal(true);
    root = document.createElement('div'); root.style.width = '320px'; document.body.appendChild(root);
    dispose = render(() => <FlowerMarkdownBlock content={content()} sources={sources()} streaming={streaming()} citationLabels={{ sources: 'Sources', unavailable: '来源不可用' }} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    for (let end = 1; end <= marker.length; end += 1) {
      setContent(prefix + marker.slice(0, end)); await frame();
      expect(root.textContent).not.toMatch(/[\uE200\uE201\uE202]/);
    }
    setSources([source]); await frame();
    await expect.poll(() => root.querySelector('a')?.getAttribute('href')).toBe(source.url);
    expect(root.querySelector('a')?.textContent).toBe(source.title);
    setStreaming(false); await frame();
    expect(root.querySelector('.flower-chat-source-list')).toBeNull();
    expect(root.scrollWidth).toBeLessThanOrEqual(321);
    root.style.width = '960px'; await frame(); expect(root.scrollWidth).toBeLessThanOrEqual(961);
    setSources([{ ...source, start_index: 5 }]); await frame();
    expect(root.querySelector('.flower-chat-citation')).toBeNull();
    expect(root.querySelector('.flower-chat-source-list a')?.getAttribute('href')).toBe(source.url);
    setSources([]); await frame(); expect(root.textContent).toContain('来源不可用');
  });

  it('preserves fenced citation examples and committed code controls', async () => {
    const code = `\`\`\`text\n${marker}\n\`\`\`\n\n`;
    const [sources, setSources] = createSignal<readonly FlowerCitationSource[]>([]);
    root = document.createElement('div'); document.body.appendChild(root);
    dispose = render(() => <FlowerMarkdownBlock content={code + prefix + marker} sources={sources()} citationLabels={{ sources: 'Sources', unavailable: 'Unavailable' }} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    await frame();
    expect(root.querySelector('code')?.textContent).toBe(marker);
    const button = root.querySelector('button');
    const start = [...code + prefix].length;
    setSources([{ ...source, start_index: start, end_index: start + [...marker].length }]); await frame();
    expect(root.querySelector('button')).toBe(button);
    expect(root.querySelectorAll('a.flower-chat-citation')).toHaveLength(1);
  });

  it('retains collapsed site icons and allows interaction while favicon requests are pending', async () => {
    const bibliography = '[1] GitHub\nhttps://github.com/project\n\n[2] Unknown source\nhttps://unknown.example/article\n\n[3] Same site\nhttps://unknown.example/other';
    let finish!: (icon: FlowerSourceIcon) => void;
    const request = vi.fn(() => new Promise<FlowerSourceIcon>(resolve => { finish = resolve; }));
    const resolve = createFlowerSourceIconResolver(request);
    root = document.createElement('div'); document.body.appendChild(root);
    dispose = render(() => <div class="flower-chat-shell" style={{ width: '640px' }}>
      <FlowerMarkdownBlock content={'```text\n' + bibliography + '\n```'} citationLabels={{ sources: 'Sources', unavailable: 'Unavailable' }} resolveSourceIcon={resolve} copyCodeLabel="Copy" codeCopiedLabel="Copied" />
      <textarea aria-label="Message" />
    </div>, root);
    await expect.poll(() => request.mock.calls.length).toBe(1);
    const toggle = root.querySelector<HTMLButtonElement>('.flower-chat-source-toggle')!;
    const list = root.querySelector<HTMLOListElement>('.flower-chat-source-grid')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(list.hidden).toBe(true);
    expect(root.querySelectorAll('.flower-chat-source-sites .flower-chat-source-icon')).toHaveLength(2);
    await expect.poll(() => root.querySelectorAll('.flower-chat-source-sites [data-loaded]').length).toBe(1);
    expect(root.querySelector('.flower-chat-source-sites')!.getBoundingClientRect().height).toBeGreaterThan(0);
    toggle.click(); await frame();
    expect(list.hidden).toBe(false);
    expect(root.querySelector('.flower-chat-source-card')!.getBoundingClientRect().height).toBeLessThanOrEqual(38);
    const input = root.querySelector('textarea')!;
    input.focus(); input.value = 'Continue working'; input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(document.activeElement).toBe(input);
    expect(root.querySelector('.flower-chat-source-copy')).toBeNull();
    toggle.click(); await frame();
    expect(list.hidden).toBe(true);
    expect(root.querySelector('.flower-chat-source-sites')!.getBoundingClientRect().height).toBeGreaterThan(0);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="teal"/></svg>';
    finish({ data_url: 'data:image/svg+xml;base64,' + btoa(svg), expires_at: new Date(Date.now() + 90 * 86400000).toISOString() });
    await expect.poll(() => root.querySelectorAll('.flower-chat-source-icon[data-loaded]').length).toBe(5);
    expect(root.querySelectorAll('.flower-chat-source-sites [data-loaded]')).toHaveLength(2);
    toggle.click(); toggle.click();
    expect(request).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.flower-chat-source-sites .flower-chat-source-brand')!.getBoundingClientRect().width).toBe(16);
  });

  it('keeps generated icons after a failed request', async () => {
    root = document.createElement('div'); document.body.appendChild(root);
    const resolve = createFlowerSourceIconResolver(async () => { throw new Error('offline'); });
    dispose = render(() => <FlowerMarkdownBlock content={'```text\n[1] Missing\nhttps://unavailable.example\n```'} resolveSourceIcon={resolve} citationLabels={{ sources: 'Sources', unavailable: 'Unavailable' }} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, root);
    await frame();
    const node = root.querySelector<HTMLElement>('.flower-chat-source-icon')!;
    expect(node.textContent).toBe('U');
    expect(node.querySelector('img')).toBeNull();
    root.querySelector<HTMLButtonElement>('.flower-chat-source-toggle')!.click();
    expect(root.querySelector<HTMLOListElement>('.flower-chat-source-grid')!.hidden).toBe(false);
  });

  it.each(['classic-light', 'classic-dark'])('renders readable source cards, exact copy and narrow layouts in %s', async theme => {
    await page.viewport(1060, 900);
    document.documentElement.classList.toggle('dark', theme === 'classic-dark');
    document.documentElement.dataset.floeShellTheme = theme;
    // Unicode deliberately exercises multilingual source titles and exact copying.
    const bibliography = `[1] Hermes v0.22.0\nhttps://github.com/NousResearch/hermes-agent/releases/tag/v0.22.0\n\n[14] 原始来源 — a long title that wraps without hiding its destination\nhttps://example.com/${'long-source-path-'.repeat(24)}`;
    const [content, setContent] = createSignal(`# Report\n\nFirst paragraph.\n\nSecond paragraph.\n\n## Findings\n\n- First finding\n- Second finding\n\n### References\n\n\`\`\`text\n${bibliography}`);
    root = document.createElement('div'); root.style.width = '960px'; document.body.appendChild(root);
    dispose = render(() => <div class="flower-chat-shell" style={{ padding: '24px', transform: 'translate(0px, 0px)' }}>
      <div class="flower-message-bubble flower-message-bubble-assistant"><FlowerMarkdownBlock content={content()} streaming={true} citationLabels={{ sources: 'Sources', unavailable: 'Unavailable' }} copyCodeLabel="Copy code" codeCopiedLabel="Copied" /></div>
      <div class="flower-composer">
        <textarea aria-label="Message" />
        <div style={{ display: 'flex' }}>
          <button class="flower-permission-trigger">Approval required</button>
          <div class="flower-model-reasoning-control"><button class="flower-model-reasoning-model-trigger">Model</button><button class="flower-reasoning-segment-button">Medium</button></div>
        </div>
      </div>
    </div>, root);
    await frame();
    expect(root.querySelector('.flower-chat-source-list')).toBeNull();
    setContent(content() + '\n```\n\n');
    await expect.poll(() => root.querySelectorAll('.flower-chat-source-card').length).toBe(2);
    const block = root.querySelector<HTMLElement>('.flower-chat-md-block')!;
    expect(parseFloat(getComputedStyle(block).fontSize)).toBe(14);
    expect(parseFloat(getComputedStyle(block).lineHeight)).toBeCloseTo(24.5);
    for (const control of root.querySelectorAll('.flower-permission-trigger, .flower-model-reasoning-model-trigger, .flower-reasoning-segment-button')) {
      expect(getComputedStyle(control).fontSize).toBe('10px');
    }
    expect(getComputedStyle(root.querySelector('textarea')!).fontSize).toBe('14px');
    const paragraphs = root.querySelectorAll('p');
    expect(parseFloat(getComputedStyle(paragraphs[1]).marginTop)).toBeGreaterThanOrEqual(11);
    expect(root.querySelectorAll('.flower-chat-source-number')[1].textContent).toBe('14');
    expect(root.querySelectorAll('.flower-chat-source-card')[1].getAttribute('href')).toBe(bibliography.split('\n').at(-1));
    expect(root.querySelector('.flower-chat-source-copy')).toBeNull();
    expect(root.querySelector('.flower-chat-md-code-block')).toBeNull();
    await page.screenshot({ element: root, path: `__screenshots__/flower-source-cards-${theme}.png` });
    const toggle = root.querySelector<HTMLButtonElement>('.flower-chat-source-toggle')!;
    toggle.click(); await frame();
    await expect.poll(() => root.querySelectorAll('.flower-chat-source-icon[data-loaded]').length).toBe(2);
    await page.screenshot({ element: root, path: `__screenshots__/flower-source-cards-expanded-${theme}.png` });
    toggle.click();
    root.style.width = '320px'; await frame();
    expect(root.scrollWidth).toBeLessThanOrEqual(321);
    root.querySelector<HTMLButtonElement>('.flower-chat-source-toggle')!.click();
    await frame();
    const first = root.querySelector<HTMLElement>('.flower-chat-source-card')!;
    const second = root.querySelectorAll<HTMLElement>('.flower-chat-source-card')[1];
    expect(second.getBoundingClientRect().top).toBeGreaterThan(first.getBoundingClientRect().top);
    first.focus();
    expect(getComputedStyle(first).outlineStyle).toBe('solid');
    await page.screenshot({ element: root, path: `__screenshots__/flower-source-cards-narrow-${theme}.png` });
  });
});
