// @vitest-environment jsdom
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';
import { FlowerSVGCodePreview } from '../../../../flower_ui/src/chat/markdown/FlowerSVGCodePreview';
import { markdownMediaEnUS } from '../../../../flower_ui/src/chat/markdown/mediaCopy';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
});

describe('FlowerSVGCodePreview', () => {
  it('sanitizes untrusted SVG and toggles between the safe preview and exact source', () => {
    const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><title>Sample</title><script>alert(1)</script><circle cx="16" cy="16" r="10" onclick="alert(2)" /></svg>';
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(() => <FlowerSVGCodePreview source={source} labels={() => markdownMediaEnUS} />, host);

    const preview = host.querySelector<HTMLElement>('[data-flower-svg-preview]')!;
    const canvas = host.querySelector<HTMLElement>('.flower-chat-svg-canvas')!;
    const sourceView = host.querySelector<HTMLElement>('.flower-chat-svg-source')!;
    const toggle = host.querySelector<HTMLButtonElement>('.flower-chat-svg-toggle')!;

    expect(preview.dataset.view).toBe('preview');
    expect(canvas.hidden).toBe(false);
    expect(canvas.querySelector('svg circle')).not.toBeNull();
    expect(canvas.querySelector('script')).toBeNull();
    expect(canvas.querySelector('[onclick]')).toBeNull();
    expect(toggle.getAttribute('aria-label')).toBe('Show SVG source');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(sourceView.hidden).toBe(true);

    toggle.click();
    expect(preview.dataset.view).toBe('source');
    expect(canvas.hidden).toBe(true);
    expect(sourceView.hidden).toBe(false);
    expect(sourceView.querySelector('code')?.textContent).toBe(source);
    expect(toggle.getAttribute('aria-label')).toBe('Show preview');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    toggle.click();
    expect(preview.dataset.view).toBe('preview');
    expect(canvas.hidden).toBe(false);
    expect(sourceView.hidden).toBe(true);
  });

  it('follows localized source and preview labels', () => {
    const [labels, setLabels] = createSignal({ ...markdownMediaEnUS, showSource: 'Afficher le code SVG', showPreview: 'Afficher l’aperçu' });
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(() => <FlowerSVGCodePreview source="<svg/>" labels={labels} />, host);
    const toggle = host.querySelector<HTMLButtonElement>('.flower-chat-svg-toggle')!;

    expect(toggle.getAttribute('aria-label')).toBe('Afficher le code SVG');
    toggle.click();
    expect(toggle.getAttribute('aria-label')).toBe('Afficher l’aperçu');
    setLabels({ ...markdownMediaEnUS, showSource: 'SVG-Quelltext anzeigen', showPreview: 'Vorschau anzeigen' });
    expect(toggle.getAttribute('aria-label')).toBe('Vorschau anzeigen');
  });
});
