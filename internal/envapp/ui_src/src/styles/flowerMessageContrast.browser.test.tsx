import '../index.css';
import '../ui/flower-feature.css';
import '../ui/flower/flower-header-island.css';

import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it } from 'vitest';
import { FlowerMarkdownBlock } from '../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { FlowerMessageBubble } from '../../../../flower_ui/src/chat/FlowerConversationPresentation';
import { FlowerProgressIndicator } from '../../../../flower_ui/src/chat/FlowerProgressIndicator';
import { markdownMediaEnUS } from '../../../../flower_ui/src/chat/markdown/mediaCopy';

let dispose: (() => void) | undefined;
const media = commands as unknown as {
  emulateMediaPreferences: (preferences: { forcedColors: 'active' | 'none' }) => Promise<void>;
};
afterEach(async () => {
  await media.emulateMediaPreferences({ forcedColors: 'none' });
  dispose?.();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.removeAttribute('data-floe-theme-features');
  document.documentElement.removeAttribute('data-floe-surface-style');
  document.documentElement.classList.remove('light', 'dark');
  window.getSelection()?.removeAllRanges();
});

function applyTheme(preset: typeof builtInShellThemePresets[number], material: string) {
  const root = document.documentElement;
  root.removeAttribute('style');
  root.classList.toggle('dark', preset.mode === 'dark');
  root.classList.toggle('light', preset.mode === 'light');
  root.dataset.floeShellTheme = preset.name;
  root.dataset.floeThemeFeatures = (preset.features ?? []).join(' ');
  root.dataset.floeSurfaceStyle = material;
  for (const [name, value] of Object.entries(preset.semanticTokens ?? {})) {
    if (value) root.style.setProperty(name, value);
  }
}

it('gives user and assistant prose equal weight while preserving Markdown reading roles', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const [streaming, setStreaming] = createSignal(true);
  const content = '检查已通过。 **Runtime** `ready`\n\n1. 复核草稿。\n   - Next step\n\n   > Quoted source\n\n   | Item | State |\n   | --- | --- |\n   | Bind | OK |\n\n   ```text\n   ready\n   ```';
  dispose = render(() => <div class="flower-chat-shell">{[false, true].map(user =>
    <FlowerMessageBubble user={user} streaming={!user && streaming()}>
      <span class="flower-message-plain-text">检查已通过。</span>
      <FlowerMarkdownBlock content={content} streaming={!user && streaming()} copyCodeLabel="Copy" codeCopiedLabel="Copied" />
    </FlowerMessageBubble>)}
  </div>, host);
  for (const live of [true, false]) {
    setStreaming(live);
    for (const role of ['assistant', 'user']) {
      const bubble = host.querySelector<HTMLElement>(`.flower-message-bubble-${role}`)!;
      for (const [selector, expected] of [
        ['.flower-message-plain-text', '500'], ['p > span', '500'], ['ol > li', '500'], ['ul > li', '500'],
        ['strong', '600'], ['p code', '500'], ['li blockquote p', '400'], ['li td', '400'], ['li th', '600'], ['li pre code', '400'],
      ]) {
        const node = bubble.querySelector<HTMLElement>(selector);
        expect(node, `${role}: ${selector}`).not.toBeNull();
        expect(getComputedStyle(node!).fontWeight, `${role}: ${selector}`).toBe(expected);
      }
    }
  }
});

function colors() {
  const context = document.createElement('canvas').getContext('2d')!;
  const rgb = (value: string): number[] => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  };
  const mix = (front: number[], back: number[]): number[] => front.slice(0, 3)
    .map((value, index) => value * front[3] / 255 + back[index] * (1 - front[3] / 255));
  const background = (node: HTMLElement | null): number[] => node
    ? mix(rgb(getComputedStyle(node).backgroundColor), background(node.parentElement))
    : [255, 255, 255];
  const luminance = (color: number[]): number => color.slice(0, 3).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const contrast = (first: number[], second: number[]): number => {
    const a = luminance(first), b = luminance(second);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  return { rgb, mix, background, contrast };
}

function mount(parent = document.body) {
  const host = document.createElement('div');
  parent.append(host);
  dispose = render(() => <div class="flower-chat-shell" style={{ width: 'min(760px, 100%)', padding: '24px' }}>
    <div class="flower-transcript-stack">
      <div class="flower-turn-summary">
        <button class="flower-turn-summary-button" aria-expanded="true"><span data-copy>Worked for 2 minutes 18 seconds</span></button>
      </div>
      <div class="flower-message-bubble flower-message-bubble-assistant flower-message-bubble-plain">
        <span data-copy>Review the proposed change.</span>
        <FlowerMarkdownBlock content={'[Google Cloud source](https://example.com/cloud.html)\n\n![Android Agent announcement](https://example.com/android.htm?lang=en#details)\n\n[Read `the guide`](https://example.com/guide) and [details](#details).'} mediaEnabled copyCodeLabel="Copy code" codeCopiedLabel="Copied" mediaLabels={markdownMediaEnUS} />
      </div>
      <div class="flower-message-row flower-message-row-user">
        <div class="flower-message-block-stack flower-message-block-stack-user">
          <div class="flower-message-resources">
            {['file', 'selection', 'directory', 'terminal', 'process', 'snapshot', 'environment', 'attachment'].map(tone => (
              <button class="flower-message-resource flower-chat-context-chip" data-tone={tone} data-flower-chat-context-interactive="true">
                <span class="flower-chat-context-chip-text">
                  <span class="flower-chat-context-chip-label" data-copy>{tone}</span>
                  <span class="flower-chat-context-chip-detail" data-copy>/workspace/readable-reference</span>
                </span>
              </button>
            ))}
          </div>
          <div class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user">
            <span class="flower-message-plain-text" data-copy>Make my messages easier to recognize.</span>
            <FlowerMarkdownBlock content={'**Readable text** and [a helpful link](https://example.com). Use `--theme` and [`the theme guide`](https://example.com/theme).\n\n> Keep quoted instructions clear.\n\n| Setting | Value |\n| --- | --- |\n| Theme | Auto |\n\n```\nplain code remains readable\n```'} copyCodeLabel="Copy code" codeCopiedLabel="Copied" />
          </div>
        </div>
      </div>
      <div class="flower-message-row flower-message-row-user">
        <section class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user flower-input-response-receipt">
          <div class="flower-input-response-status" data-copy>Answered</div>
          <dl class="flower-input-response-list">
            <div class="flower-input-response-row"><dt class="flower-input-response-question" data-copy>Which theme?</dt><dd class="flower-input-response-answer" data-copy>Follow the system</dd></div>
            <div class="flower-input-response-row"><dt class="flower-input-response-question" data-copy>Which credential?</dt><dd class="flower-input-response-answer flower-input-response-answer-redacted" data-copy>Answer hidden</dd></div>
          </dl>
        </section>
      </div>
      <div class="flower-message-row flower-message-row-user">
        <div class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user flower-queued-turn-bubble"><span data-copy>Waiting to send</span></div>
      </div>
      <div class="flower-message-row flower-message-row-user">
        <div class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user flower-message-bubble-error">
          <div class="flower-message-error-kicker" data-copy>Message error</div>
          <span data-copy>Preserve the failed message for review.</span>
        </div>
      </div>
    </div>
  </div>, host);
  return host;
}

function checkMessageSelection(host: HTMLElement, label: string) {
  const { rgb, mix, background, contrast } = colors();
  const prose = getComputedStyle(host.querySelector('.flower-message-bubble-assistant [data-copy]')!, '::selection');
  const expected = [rgb(prose.backgroundColor), rgb(prose.color)];
  for (const node of host.querySelectorAll<HTMLElement>('.flower-message-bubble :is([data-copy], p, strong, a, code, th, td)')) {
    const selected = getComputedStyle(node, '::selection');
    const face = background(node);
    const highlight = mix(rgb(selected.backgroundColor), face);
    const description = `${label}: ${node.textContent}`;
    expect.soft([rgb(selected.backgroundColor), rgb(selected.color)], description).toEqual(expected);
    expect.soft(contrast(mix(rgb(selected.color), highlight), highlight), `${description}: selected text`).toBeGreaterThanOrEqual(4.5);
    expect.soft(contrast(highlight, face), `${description}: visible selection`).toBeGreaterThanOrEqual(1.5);
  }
}

it('keeps island conversation text, Redi and progress shimmer readable in every workspace theme', () => {
  const surface = document.createElement('div');
  surface.className = 'flower-header-surface floe-bottom-bar-companion';
  surface.dataset.companionPhase = 'expanded';
  surface.innerHTML = '<div class="flower-island" data-floe-theme="dark"><div class="flower-island-chat"><div class="flower-surface"></div></div></div>';
  document.body.append(surface);
  const host = mount(surface.querySelector<HTMLElement>('.flower-surface')!);
  const shell = host.querySelector<HTMLElement>('.flower-chat-shell')!;
  const stopProgress = render(() => <>
    <div class="flower-message-action-row"><time class="flower-message-time" data-copy>12:30</time></div>
    <FlowerProgressIndicator progress={{ kind: 'waiting_response', runID: 'active' }} label="Waiting for model response" />
    <div class="flower-composer" data-flower-bottom-mode="chat"><textarea class="text-foreground placeholder:text-muted-foreground" placeholder="Message" aria-label="Message" /></div>
  </>, shell);
  const { rgb, mix, background, contrast } = colors();
  try {
    for (const preset of builtInShellThemePresets) {
      applyTheme(preset, 'standard');
      document.documentElement.removeAttribute('style');
      checkMessageSelection(shell, `${preset.name}/island`);
      for (const node of shell.querySelectorAll<HTMLElement>('[data-copy], .flower-chat-md-link, .flower-chat-md-inline-code, .flower-chat-md-blockquote p, th, td, pre code')) {
        const face = background(node);
        const paint = rgb(getComputedStyle(node).color);
        paint[3] *= Number(getComputedStyle(node).opacity);
        expect.soft(contrast(mix(paint, face), face), `${preset.name}: ${node.textContent}`).toBeGreaterThanOrEqual(node.matches('.flower-message-plain-text') ? 7 : 4.5);
      }
      const redi = shell.querySelector<SVGSVGElement>('.flower-model-status-redi-icon')!;
      const rediInk = rgb(getComputedStyle(redi).fill);
      const rediScreen = rgb(getComputedStyle(redi.querySelector('.redi-cap rect[fill]')!).fill);
      expect.soft(contrast(rediInk, background(redi.parentElement)), `${preset.name}: Redi silhouette`).toBeGreaterThanOrEqual(3);
      expect.soft(contrast(rediInk, rediScreen), `${preset.name}: Redi eyes`).toBeGreaterThanOrEqual(3);
      const progress = shell.querySelector<HTMLElement>('[data-floe-progress-shimmer="text"]')!;
      const editor = shell.querySelector('textarea')!;
      const placeholder = getComputedStyle(editor, '::placeholder');
      const placeholderInk = rgb(placeholder.color);
      placeholderInk[3] *= Number(placeholder.opacity);
      const editorFace = background(editor);
      expect.soft(contrast(mix(placeholderInk, editorFace), editorFace), `${preset.name}: placeholder ${placeholder.color} on ${editorFace}`).toBeGreaterThanOrEqual(4.5);
      const probe = document.createElement('span');
      progress.append(probe);
      for (const stop of ['base', 'peak']) {
        probe.style.color = `var(--floe-progress-text-${stop})`;
        const face = background(progress);
        const ink = getComputedStyle(probe).color;
        expect.soft(getComputedStyle(progress).backgroundImage, `${preset.name}: painted shimmer ${stop}`).toContain(ink);
        expect.soft(contrast(rgb(ink), face), `${preset.name}: shimmer ${stop}`).toBeGreaterThanOrEqual(4.5);
      }
      probe.remove();
    }
  } finally {
    delete document.documentElement.dataset.floeThemeFeatures;
    stopProgress();
  }
});

it.each(['standard', 'soft-neumorphic'])('keeps sent messages and selected text readable across every preset with %s material', async (material) => {
  await page.viewport(900, 900);
  const host = mount();
  const { rgb, mix, background, contrast } = colors();
  for (const preset of builtInShellThemePresets) {
    applyTheme(preset, material);
    // Include Redeven's Classic palettes and the released stylesheet in acceptance.
    document.documentElement.removeAttribute('style');
    const label = `${preset.name}/${material}`;
    const bubble = host.querySelector<HTMLElement>('.flower-message-bubble-user')!;
    const face = background(bubble);
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'color-mix(in srgb, var(--foreground) 4%, var(--floe-well-on-plane))';
    bubble.parentElement!.append(probe);
    expect.soft(face, `${label} uses the strengthened Floe reading plane`).toEqual(background(probe));
    const canvas = background(bubble.parentElement);
    const surfaceContrast = contrast(face, canvas);
    probe.style.backgroundColor = 'var(--floe-well-on-plane)';
    expect.soft(surfaceContrast, `${label} capsule separates from canvas more than the base well`).toBeGreaterThan(contrast(background(probe), canvas) + 0.03);
    expect.soft(surfaceContrast, `${label} capsule fill stays restrained`).toBeLessThan(1.6);
    probe.remove();
    const assistant = host.querySelector<HTMLElement>('.flower-message-bubble-assistant')!;
    for (const node of host.querySelectorAll<HTMLElement>('.flower-message-plain-text, .flower-input-response-question, .flower-input-response-answer:not(.flower-input-response-answer-redacted)')) {
      const style = getComputedStyle(node);
      expect.soft(contrast(rgb(style.color), background(node)), `${label}: strong message ink`).toBeGreaterThanOrEqual(7);
      // Compare inks on the same surface; the capsule intentionally adds a fill step.
      expect.soft(contrast(rgb(style.color), face), `${label}: message ink is not weaker than body ink`).toBeGreaterThanOrEqual(contrast(rgb(getComputedStyle(assistant).color), face));
      expect.soft(rgb(style.color), `${label}: question and answer share message ink`).toEqual(rgb(getComputedStyle(bubble).color));
      expect.soft(style.fontSize, `${label}: consistent reading size`).toBe(getComputedStyle(assistant).fontSize);
      expect.soft(style.lineHeight, `${label}: consistent reading rhythm`).toBe(getComputedStyle(bubble).lineHeight);
    }
    expect.soft(getComputedStyle(host.querySelector('.flower-input-response-question')!).fontWeight, `${label}: regular question`).toBe('400');
    expect.soft(getComputedStyle(host.querySelector('.flower-input-response-answer')!).fontWeight, `${label}: medium answer`).toBe('500');
    expect.soft(getComputedStyle(host.querySelector('.flower-input-response-status')!).fontWeight, `${label}: quiet status`).toBe('400');
    checkMessageSelection(host, label);
    for (const node of host.querySelectorAll<HTMLElement>('[data-copy], .flower-chat-md-link, .flower-chat-md-inline-code, .flower-chat-md-blockquote p, th, td, pre code')) {
      const style = getComputedStyle(node);
      const nodeFace = background(node);
      const paint = rgb(style.color);
      if (node.matches('.flower-chat-md-link') && !node.closest('.flower-message-bubble-user')) {
        expect.soft(paint[2], `${label}: blue navigation text`).toBeGreaterThan(paint[0] + 40);
      }
      paint[3] *= Number(style.opacity);
      const text = mix(paint, nodeFace);
      expect.soft(contrast(text, nodeFace), `${label}: ${node.textContent}`).toBeGreaterThanOrEqual(4.5);
    }
    const link = bubble.querySelector<HTMLAnchorElement>('.flower-chat-md-link')!;
    await userEvent.hover(link);
    expect.soft(contrast(rgb(getComputedStyle(link).color), face), `${label} hovered link`).toBeGreaterThanOrEqual(4.5);
    link.focus();
    expect.soft(contrast(rgb(getComputedStyle(link).color), face), `${label} focused link`).toBeGreaterThanOrEqual(4.5);
    await userEvent.unhover(link);
    const summary = host.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    const summaryStyle = getComputedStyle(summary);
    const width = summary.getBoundingClientRect().width;
    expect.soft(rgb(summaryStyle.backgroundColor)[3], `${label} summary has no surface fill`).toBe(0);
    expect.soft(parseFloat(summaryStyle.borderTopWidth), `${label} summary has no button border`).toBe(0);
    expect.soft(summaryStyle.boxShadow, `${label} summary has no button shadow`).toBe('none');
    expect.soft(summary.getBoundingClientRect().height, `${label} summary keeps a comfortable target`).toBeGreaterThanOrEqual(32);
    await userEvent.hover(summary);
    expect.soft(contrast(rgb(getComputedStyle(summary).color), background(summary)), `${label} hovered process summary`).toBeGreaterThanOrEqual(4.5);
    expect.soft(rgb(getComputedStyle(summary).backgroundColor)[3], `${label} hover remains frameless`).toBe(0);
    expect.soft(summary.getBoundingClientRect().width, `${label} hover preserves geometry`).toBe(width);
    await userEvent.unhover(summary);
  }
});

it.each(['standard', 'soft-neumorphic'])('renders published reference ink with quiet fills and %s material', async (material) => {
  const host = mount();
  const { rgb, contrast } = colors();
  const assistant = host.querySelector<HTMLElement>('.flower-message-bubble-assistant')!;
  const inlineHost = document.createElement('div');
  assistant.append(inlineHost);
  const longPath = '/workspace/project/' + 'deeply-nested-reference/'.repeat(10) + 'ThemeProvider.tsx';
  // CJK prose and bold Latin text reproduce the optical weight around a real reference.
  const disposeInline = render(() => <FlowerMarkdownBlock content={'### 这个页面是什么\n\n你截的是 **Slack 官方帮助中心（Slack Help Center）**的一篇文章页面。从面包屑看，路径是：\n\n`Slack Help Center → Using Slack → Message features & tools`\n\n文章标题是 **《Use threads to organize discussions》**（用「话题串」来整理讨论）。\n\nReview `' + longPath + '` before continuing.'} copyCodeLabel="Copy code" codeCopiedLabel="Copied" />, inlineHost);
  const selectedInline = host.querySelector<HTMLElement>('.flower-message-bubble-user .flower-chat-md-inline-code')!;
  const retainedRange = document.createRange(); retainedRange.selectNodeContents(selectedInline);
  window.getSelection()!.addRange(retainedRange);
  try {
    for (const width of [900, 320]) {
      await page.viewport(width, 900);
      for (const preset of builtInShellThemePresets) {
        applyTheme(preset, material);
        // Exercise the published stylesheet, not inline semantic-token injection.
        document.documentElement.removeAttribute('style');
        const label = [preset.name, material, width].join('/');
        expect(window.getSelection()!.toString(), label).toBe(selectedInline.textContent);
        const tokens = preset.semanticTokens!;
        expect(tokens['--inline-code-foreground'], label).toBeTruthy();
        expect(tokens['--inline-code-background'], label).toBeTruthy();
        const nodes = [...host.querySelectorAll<HTMLElement>('.flower-chat-md-inline-code')].filter(node => !node.closest('a'));
        expect(nodes.length).toBe(3);
        for (const node of nodes) {
          const style = getComputedStyle(node);
          const [red, green, blue] = rgb(style.color).slice(0, 3).map(value => value / 255);
          const maximum = Math.max(red, green, blue), minimum = Math.min(red, green, blue);
          const delta = maximum - minimum;
          const saturation = delta / (1 - Math.abs(maximum + minimum - 1));
          const sector = maximum === red ? (green - blue) / delta
            : maximum === green ? (blue - red) / delta + 2 : (red - green) / delta + 4;
          const hue = (sector * 60 + 360) % 360;
          if (preset.name === 'porcelain-light') {
            expect(saturation, label + ': graphite ink').toBeLessThan(0.06);
          } else {
            expect(saturation, label + ': chromatic emphasis').toBeGreaterThanOrEqual(0.55);
            expect(hue < 245 || hue > 330, label + ': avoid purple accents').toBe(true);
          }
          expect(contrast(rgb(style.backgroundColor), rgb(getComputedStyle(document.documentElement).getPropertyValue('--background'))), label + ': quiet fill').toBeLessThan(1.2);
          const probe = document.createElement('span');
          probe.style.color = 'var(--inline-code-foreground)';
          node.parentElement!.append(probe);
          expect(rgb(style.color), label).toEqual(rgb(getComputedStyle(probe).color));
          probe.remove();
          expect(rgb(style.backgroundColor), label).toEqual(rgb(tokens['--inline-code-background']!));
          expect(style.borderTopWidth, label).toBe('0px');
          expect(style.fontWeight, label + ': optical emphasis').toBe('500');
          const bodySize = parseFloat(getComputedStyle(node.closest('.flower-chat-md-block')!).fontSize);
          expect(parseFloat(style.fontSize) / bodySize, label + ': reference reading size').toBeCloseTo(0.96, 2);
          expect(contrast(rgb(style.color), rgb(style.backgroundColor)), label).toBeGreaterThanOrEqual(preset.features?.includes('high-contrast') ? 7 : 4.5);
          const range = document.createRange(); range.selectNodeContents(node);
          const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
          expect(selection.toString(), label).toBe(node.textContent);
          const selected = getComputedStyle(node, '::selection');
          expect(contrast(rgb(selected.color), rgb(selected.backgroundColor)), label).toBeGreaterThanOrEqual(4.5);
          expect(contrast(rgb(selected.backgroundColor), rgb(style.backgroundColor)), label).toBeGreaterThanOrEqual(1.5);
          expect([...node.getClientRects()].every(rect => rect.left >= 0 && rect.right <= width), label).toBe(true);
        }
        expect(host.scrollWidth, label).toBeLessThanOrEqual(width);
        if (width === 320) {
          for (const node of nodes.filter(node => node.textContent!.length > 60)) {
            expect(node.getClientRects().length, label + ': wrapped reference').toBeGreaterThan(1);
          }
        }
        if (width === 900 && material === 'standard') {
          window.getSelection()!.removeAllRanges();
          await page.screenshot({ element: host, path: '__screenshots__/flower-inline-' + preset.name + '.png' });
        }
        window.getSelection()!.removeAllRanges();
        window.getSelection()!.addRange(retainedRange);
      }
    }
  } finally {
    disposeInline();
  }
}, 30_000);

it.each(['standard', 'soft-neumorphic'])('keeps compact Porcelain references legible in prose and dense tables with %s material', async (material) => {
  const preset = builtInShellThemePresets.find(theme => theme.name === 'porcelain-light')!;
  const host = document.createElement('div');
  document.body.append(host);
  const longPath = '/workspace/' + 'nested-reference/'.repeat(12) + 'settings.json';
  const content = '### 复核结论\n\n确认 `example.com` 与 **Cloudflare** 配置一致。打开 [`域名指南`](https://example.com/guide)。\n\n| 检查项 | 结果 |\n| --- | --- |\n| 数据完整性 | 171 条告警全部取回，状态均为 `active`、未忽略 |\n| 配置真实性 | `account.example` HSTS off，与告警吻合；`example.com` Always HTTPS 已开启 |\n| 副作用 | 借用的标签页已从 `file://` 恢复到 Cloudflare 安全中心 |\n\n检查 `' + longPath + '` 后继续。';
  dispose = render(() => <div class="flower-chat-shell" style={{ width: 'min(760px, 100%)', padding: '24px' }}>
    <div class="flower-message-bubble flower-message-bubble-assistant flower-message-bubble-plain">
      <FlowerMarkdownBlock content={content + '\n\n> Keep local keys out of version control.'} copyCodeLabel="Copy code" codeCopiedLabel="Copied" />
    </div>
    <div class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user">
      <FlowerMarkdownBlock content={'请检查 `example.com` 和 [`域名指南`](https://example.com/guide)。'} copyCodeLabel="Copy code" codeCopiedLabel="Copied" />
    </div>
  </div>, host);
  const { rgb, background, contrast } = colors();
  for (const width of [900, 640, 320]) {
    await page.viewport(width, 900);
    applyTheme(preset, material);
    document.documentElement.removeAttribute('style');
    const quote = host.querySelector<HTMLElement>('blockquote')!;
    const quoteStyle = getComputedStyle(quote);
    expect(quoteStyle.color).toBe('rgb(81, 80, 77)');
    expect(quoteStyle.backgroundColor).toBe('rgb(249, 249, 248)');
    expect(quoteStyle.borderLeftColor).toBe('rgb(206, 205, 201)');
    expect(parseFloat(quoteStyle.paddingLeft)).toBeGreaterThan(0);
    const nodes = [...host.querySelectorAll<HTMLElement>('.flower-chat-md-inline-code')];
    expect(nodes.length).toBe(9);
    for (const node of nodes) {
      const style = getComputedStyle(node);
      const label = `${material}/${width}/${node.textContent}`;
      expect.soft(style.fontWeight, label + ': readable strokes').toBe('500');
      expect.soft(parseFloat(style.fontSize) / parseFloat(getComputedStyle(node.parentElement!).fontSize), label + ': readable size').toBeGreaterThanOrEqual(0.96);
      expect.soft(contrast(rgb(style.color), background(node)), label + ': text contrast').toBeGreaterThanOrEqual(node.closest('a') ? 4.5 : 7);
      if (!node.closest('a')) expect.soft(rgb(style.color), label + ': published ink').toEqual(rgb(preset.semanticTokens!['--inline-code-foreground']!));
      if (node.closest('.flower-message-bubble-assistant')) {
        const distinction = contrast(rgb(style.backgroundColor), background(node.parentElement));
        expect.soft(distinction, label + ': distinguishable fill').toBeGreaterThanOrEqual(1.12);
        expect.soft(distinction, label + ': restrained fill').toBeLessThan(1.2);
      }
      const range = document.createRange(); range.selectNodeContents(node);
      window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
      expect(window.getSelection()!.toString(), label).toBe(node.textContent);
      const selected = getComputedStyle(node, '::selection');
      expect.soft(contrast(rgb(selected.color), rgb(selected.backgroundColor)), label + ': selected ink').toBeGreaterThanOrEqual(7);
    }
    const retained = nodes.find(node => node.textContent === longPath)!;
    const range = document.createRange(); range.selectNodeContents(retained);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    const before = retained.getBoundingClientRect().toJSON();
    applyTheme(builtInShellThemePresets.find(theme => theme.name === 'paper')!, material);
    applyTheme(preset, material);
    document.documentElement.removeAttribute('style');
    expect(retained.isConnected).toBe(true);
    expect(window.getSelection()!.toString()).toBe(longPath);
    expect(retained.getBoundingClientRect().toJSON()).toEqual(before);
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
    if (width === 320) expect(retained.getClientRects().length).toBeGreaterThan(1);
    window.getSelection()!.removeAllRanges();
    await page.screenshot({ element: host, path: `__screenshots__/porcelain-dense-${material}-${width}.png` });
  }
});

it('keeps external pages compact, visibly navigable and keyboard accessible at mobile width', async () => {
  await page.viewport(390, 800);
  applyTheme(builtInShellThemePresets.find(preset => preset.name === 'paper')!, 'standard');
  const host = mount();
  const assistant = host.querySelector<HTMLElement>('.flower-message-bubble-assistant')!;
  await expect.element(page.getByRole('link', { name: 'Google Cloud source', exact: true })).toBeVisible();
  const links = assistant.querySelectorAll<HTMLAnchorElement>('a');
  expect(links.length).toBe(4);
  expect(assistant.querySelector('.chat-media')).toBeNull();
  expect(assistant.querySelector('iframe')).toBeNull();
  expect(assistant.textContent).not.toContain('Preview unavailable');
  for (const link of links) {
    expect(link.querySelector('svg')).toBeNull();
    expect(getComputedStyle(link).cursor).toBe('pointer');
    expect(getComputedStyle(link).textDecorationLine).toContain('underline');
  }
  const link = links[0];
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(host.querySelector('.flower-turn-summary-button'));
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(link);
  expect(parseFloat(getComputedStyle(link).outlineWidth)).toBeGreaterThanOrEqual(2);
  expect(link.target).toBe('_blank');
  expect(link.rel).toBe('noopener noreferrer');
  const code = assistant.querySelector<HTMLElement>('a code')!;
  expect(getComputedStyle(code).color).toBe(getComputedStyle(code.closest('a')!).color);
  expect(host.scrollWidth).toBeLessThanOrEqual(390);
  await page.screenshot({ element: assistant, path: '__screenshots__/flower-external-links-paper.png' });
});

it('preserves native selection and message geometry when changing themes at mobile width', async () => {
  await page.viewport(390, 800);
  const host = mount();
  const text = host.querySelector<HTMLElement>('.flower-message-plain-text')!;
  const range = document.createRange();
  range.selectNodeContents(text);
  const selection = window.getSelection()!;
  selection.addRange(range);
  const initial = text.getBoundingClientRect();
  for (const name of ['paper', 'porcelain-dark', 'hc-light', 'graphite']) {
    const preset = builtInShellThemePresets.find(preset => preset.name === name)!;
    applyTheme(preset, 'standard');
    expect(selection.toString()).toBe(text.textContent);
    expect(text.getBoundingClientRect().width).toBe(initial.width);
    expect(host.scrollWidth).toBeLessThanOrEqual(390);
    await page.screenshot({ element: host, path: `__screenshots__/flower-message-${name}.png` });
  }
});

it('uses system colors for sent messages, insets and native selection in forced colors', async () => {
  const host = mount();
  const { rgb, mix, background, contrast } = colors();
  await media.emulateMediaPreferences({ forcedColors: 'active' });
  for (const name of ['classic-light', 'classic-dark', 'porcelain-light', 'porcelain-dark']) {
    applyTheme(builtInShellThemePresets.find(preset => preset.name === name)!, 'soft-neumorphic');
    for (const node of host.querySelectorAll<HTMLElement>('[data-copy], .flower-chat-md-link, .flower-chat-md-inline-code, .flower-chat-md-blockquote p, th, td, pre code')) {
      const face = background(node);
      expect.soft(contrast(rgb(getComputedStyle(node).color), face), `${name}: system text ${node.textContent}`).toBeGreaterThanOrEqual(4.5);
      if (!node.closest('.flower-message-bubble-user')) continue;
      const selected = getComputedStyle(node, '::selection');
      const selectionFace = mix(rgb(selected.backgroundColor), face);
      expect.soft(contrast(rgb(selected.color), selectionFace), `${name}: system selection text ${node.textContent}`).toBeGreaterThanOrEqual(4.5);
      expect.soft(contrast(selectionFace, face), `${name}: visible system selection ${node.textContent}`).toBeGreaterThanOrEqual(1.5);
    }
  }
});
