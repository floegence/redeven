// @vitest-environment jsdom

import { render } from 'solid-js/web';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestI18nHelpers as createI18nHelpers } from '../i18n/locales/testDictionaries';
import { describeFilePreview } from '../utils/filePreview';
import {
  renderRedevenFilePreviewBody,
  resolveRedevenFilePreviewRenderer,
} from './rendererRegistry';

vi.mock('../widgets/TextFilePreviewPane', () => ({
  TextFilePreviewPane: (props: any) => (
    <div data-testid="text-renderer">{`${props.path}:${props.text}`}</div>
  ),
}));

vi.mock('../widgets/MarkdownPreviewPane', () => ({
  MarkdownPreviewPane: (props: any) => (
    <div data-testid="markdown-renderer">{`${props.path}:${props.text}`}</div>
  ),
}));

vi.mock('../widgets/PdfPreviewPane', () => ({
  PdfPreviewPane: (props: any) => (
    <div data-testid="pdf-renderer">{props.bytes?.length ?? 0}</div>
  ),
}));

vi.mock('../widgets/DocxPreviewPane', () => ({
  DocxPreviewPane: (props: any) => (
    <div data-testid="docx-renderer">{props.bytes?.length ?? 0}</div>
  ),
}));

vi.mock('../../../../../flower_ui/src/preview/SpreadsheetPreview', () => ({
  SpreadsheetPreview: (props: { bytes: Uint8Array; format: string }) => <div data-testid="xlsx-renderer">{props.format}:{props.bytes.length}</div>,
}));

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Redeven file preview renderer registry', () => {
  it('renders HTML as an isolated page and switches to source only for explicit editing', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [editing, setEditing] = createSignal(false);
    const [text, setText] = createSignal('<h1>Report</h1>');
    const [path, setPath] = createSignal('/workspace/report.html');
    const [loading, setLoading] = createSignal(false);
    const dispose = render(() => renderRedevenFilePreviewBody({
      get item() { return { id: path(), name: 'report.html', path: path(), type: 'file' as const }; },
      descriptor: describeFilePreview('report.html'),
      get text() { return text(); },
      get editing() { return editing(); },
      get loading() { return loading(); },
    }), host);
    try {
      const frame = host.querySelector('iframe')!;
      expect(frame).toBeTruthy();
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-pointer-lock');
      expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
      expect(frame.srcdoc).toContain('<h1>Report</h1>');
      expect(host.querySelector('[data-testid="text-renderer"]')).toBeNull();
      setEditing(true);
      expect(host.querySelector('iframe')).toBeNull();
      expect(host.querySelector('[data-testid="text-renderer"]')?.textContent).toContain('<h1>Report</h1>');
      setText('<h1>Saved</h1>');
      setEditing(false);
      expect(host.querySelector('iframe')!.srcdoc).toContain('<h1>Saved</h1>');
      const savedFrame = host.querySelector('iframe');
      setPath('/workspace/other.html');
      expect(host.querySelector('iframe')).not.toBe(savedFrame);
      expect(host.querySelector('iframe')!.title).toBe('/workspace/other.html');
      setLoading(true);
      expect(host.querySelector('iframe')).toBeNull();
    } finally { dispose(); }
  });

  it('resolves preview modes through the Redeven-owned registry', () => {
    expect(resolveRedevenFilePreviewRenderer({ mode: 'text' }).id).toBe('text');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'pdf' }).id).toBe('pdf');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'docx' }).id).toBe('docx');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'xlsx' }).id).toBe('xlsx');
    expect(resolveRedevenFilePreviewRenderer(describeFilePreview('slides.pptx')).id).toBe('pptx');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'video' }).id).toBe('video');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'audio' }).id).toBe('audio');
    expect(resolveRedevenFilePreviewRenderer({ mode: 'binary' }).id).toBe('binary');
  });

  it('renders text, PDF, DOCX, spreadsheet, and unsupported bodies without a shared-package preview component', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const i18n = createI18nHelpers('en-US');

    render(() => (
      <>
        {renderRedevenFilePreviewBody({
          item: { id: '/workspace/app.ts', name: 'app.ts', path: '/workspace/app.ts', type: 'file' },
          descriptor: { mode: 'text', textPresentation: 'code', language: 'typescript' },
          text: 'const value = 1;',
        })}
        {renderRedevenFilePreviewBody({
          item: { id: '/workspace/README.md', name: 'README.md', path: '/workspace/README.md', type: 'file' },
          descriptor: { mode: 'markdown' },
          text: '# Hello',
        })}
        {renderRedevenFilePreviewBody({
          descriptor: { mode: 'pdf' },
          bytes: new Uint8Array([1, 2, 3]),
        })}
        {renderRedevenFilePreviewBody({
          descriptor: { mode: 'docx' },
          bytes: new Uint8Array([1, 2]),
        })}
        {renderRedevenFilePreviewBody({
          descriptor: { mode: 'xlsx' },
          bytes: new Uint8Array([1, 2, 3, 4]),
        })}
        {renderRedevenFilePreviewBody({
          descriptor: { mode: 'unsupported' },
          message: 'Preview blocked by policy.',
        })}
      </>
    ), host);

    expect(host.querySelector('[data-testid="text-renderer"]')?.textContent).toContain('/workspace/app.ts');
    expect(host.querySelector('[data-testid="markdown-renderer"]')?.textContent).toContain('/workspace/README.md');
    await vi.waitFor(() => expect(host.querySelector('[data-testid="pdf-renderer"]')?.textContent).toBe('3'));
    expect(host.querySelector('[data-testid="docx-renderer"]')?.textContent).toBe('2');
    expect(host.querySelector('[data-testid="xlsx-renderer"]')?.textContent).toBe('xlsx:4');
    expect(host.textContent).toContain(i18n.t('filePreview.errorUnsupportedTitle'));
    expect(host.textContent).toContain(i18n.t('filePreview.errorUnsupportedDescription'));
    expect(host.textContent).toContain(i18n.t('filePreview.technicalDetails'));

    const detailsButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes(i18n.t('filePreview.technicalDetails')));
    expect(detailsButton).toBeTruthy();
    detailsButton?.click();
    expect(host.textContent).toContain('Preview blocked by policy.');
  });

  it('renders native media elements with resource URLs', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    render(() => (
      <>
        {renderRedevenFilePreviewBody({
          item: { id: '/workspace/demo.mp4', name: 'demo.mp4', path: '/workspace/demo.mp4', type: 'file' },
          descriptor: { mode: 'video' },
          resourceUrl: '/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Fdemo.mp4',
        })}
        {renderRedevenFilePreviewBody({
          item: { id: '/workspace/audio.mp3', name: 'audio.mp3', path: '/workspace/audio.mp3', type: 'file' },
          descriptor: { mode: 'audio' },
          resourceUrl: '/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Faudio.mp3',
        })}
      </>
    ), host);

    const video = host.querySelector('video');
    expect(video).toBeTruthy();
    expect(video?.getAttribute('controls')).not.toBeNull();
    expect(video?.getAttribute('preload')).toBe('metadata');
    expect(video?.getAttribute('src')).toBe('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Fdemo.mp4');

    const audio = host.querySelector('audio');
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute('controls')).not.toBeNull();
    expect(audio?.getAttribute('preload')).toBe('metadata');
    expect(audio?.getAttribute('src')).toBe('/_redeven_proxy/api/fs/file?path=%2Fworkspace%2Faudio.mp3');
  });

  it('forwards the window surface to every product-owned renderer', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    render(() => (
      <>
        {renderRedevenFilePreviewBody({ descriptor: { mode: 'image' }, surface: 'window' })}
        {renderRedevenFilePreviewBody({ descriptor: { mode: 'video' }, surface: 'window' })}
        {renderRedevenFilePreviewBody({ descriptor: { mode: 'audio' }, surface: 'window' })}
        {renderRedevenFilePreviewBody({ descriptor: { mode: 'xlsx' }, surface: 'window', bytes: new Uint8Array([1]) })}
      </>
    ), host);

    expect(host.querySelectorAll('.redeven-file-preview-surface-window')).toHaveLength(4);
  });
});
