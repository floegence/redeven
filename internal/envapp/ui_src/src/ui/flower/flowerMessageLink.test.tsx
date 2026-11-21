// @vitest-environment jsdom
import { render } from 'solid-js/web';
import { expect, it, vi } from 'vitest';
import { FlowerMarkdownBlock } from '../../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';

it('opens the service through the host without exposing a native localhost navigation', async () => {
  const url = 'http://127.0.0.1:8000/docs?q=1#intro';
  const open = vi.fn(async () => {});
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => <FlowerMarkdownBlock content={`[Preview](${url}) and [Docs](https://example.org)`}
    copyCodeLabel="Copy" codeCopiedLabel="Copied" messageLink={{ matches: href => href === url, open, openLabel: 'Open service', copyLabel: 'Copy link' }} />, host);
  try {
    expect(host.querySelector(`a[href="${url}"]`)).toBeNull();
    const button = host.querySelector<HTMLButtonElement>('button[role="link"]');
    expect(button?.textContent).toBe('Preview');
    button!.click();
    expect(open).toHaveBeenCalledWith(url);
    expect(host.querySelector('a[href="https://example.org"]')?.getAttribute('target')).toBe('_blank');
  } finally { dispose(); host.remove(); }
});
