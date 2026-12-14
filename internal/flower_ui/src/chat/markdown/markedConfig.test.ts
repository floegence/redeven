import { describe, expect, it } from 'vitest';
import type { Marked } from 'marked';
import { createMarkdownParser } from '@floegence/floe-webapp-core/markdown';

import { createFlowerMarkdownRenderer, isFlowerHTMLPreviewFence, readFlowerSVGCodePreviewSource } from './markedConfig';

function createMarked(): Marked<string, string> {
  const marked = createMarkdownParser({
    gfm: true,
    breaks: false,
    pedantic: false,
  });
  marked.use({ renderer: createFlowerMarkdownRenderer() });
  return marked;
}

describe('createFlowerMarkdownRenderer', () => {
  it('renders report labels and quoted CJK emphasis', () => {
    const content = '**为什么值得关注：**这不是单纯增加模型支持。\n\n**注意：**该版本汇总此前补丁周期的改动。\n\n这是**“调用工具”**的例子。';
    const html = createMarked().parse(content);
    expect(html).toContain('<strong>为什么值得关注：</strong>这不是单纯增加模型支持。');
    expect(html).toContain('<strong>注意：</strong>该版本汇总此前补丁周期的改动。');
    expect(html).toContain('这是<strong>“调用工具”</strong>的例子。');
  });

  it('preserves safe nested links and code literals inside CJK text', () => {
    const html = createMarked().parse('这是**“[来源](https://example.com)”**的例子。\n\n**“[危险](javascript:alert(1))”**继续。\n\n`**注意：**正文`\n\n\\*\\*注意：\\*\\*正文');
    expect(html).toContain('这是<strong>“<a href="https://example.com"');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<strong>“危险”</strong>继续。');
    expect(html).toContain('<code class="flower-chat-md-inline-code">**注意：**正文</code>');
    expect(html).toContain('<p>**注意：**正文</p>');
  });

  it('keeps invalid whitespace delimiters and existing strikethrough semantics', () => {
    const html = createMarked().parse('**注意： **正文\n\n~~注意： ~~正文\n\n~~deleted~~');
    expect(html).toContain('<p>**注意： **正文</p>');
    expect(html).toContain('<p>~~注意： ~~正文</p>');
    expect(html).toContain('<del>deleted</del>');
    expect(html).not.toContain('<strong>');
  });

  it('keeps relative local report links available for host preview interception', () => {
    const html = createMarked().parse('[Full report](./report.md) and [notes](../notes.txt)');

    expect(html).toContain('href="./report.md"');
    expect(html).toContain('href="../notes.txt"');
    expect(html).not.toContain('target="_blank"');
  });

  it('preserves the first fence language for highlighting, including aliases and escaped input', () => {
    for (const [info, language] of [['Python title=weather.py', 'python'], ['c++', 'c++'], ['c#', 'c#'], ['ts {1,2}', 'ts']]) {
      expect(createMarked().parse('```' + info + '\ncode\n```')).toContain(`data-flower-code-language="${language}"`);
    }
    const escaped = createMarked().parse('```a" onmouseover="run\ncode\n```');
    expect(escaped).toContain('data-flower-code-language="a&quot;"');
    expect(escaped).not.toContain(' onmouseover=');
  });
  it('keeps remote media citations navigable in prose and explicitly embeds remote images', () => {
    const marked = createMarked();
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    const url = 'https://github.com/example/project/blob/main/icons/icon.svg';
    const prose = marked.parse(`The SVG matches [the committed icon](${url}).`);
    expect(prose).toContain(`href="${url}"`);
    expect(prose).not.toContain('data-floe-markdown-media');
    expect(marked.parse(`The icon is ![Icon](${url}).`)).toContain('data-floe-markdown-media');
    const table = marked.parse(`| Source |\n| --- |\n| Compared with [the icon](${url}). |`);
    expect(table).toContain(`href="${url}"`);
    expect(table).not.toContain('data-floe-markdown-media');
    expect(marked.parse(`| Source |\n| --- |\n| [Icon](${url}) |`)).toContain('flower-chat-md-table-previews');
  });

  it('keeps local SVG links navigable and only embeds explicit images', () => {
    const marked = createMarked();
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    for (const file of ['/project/diagram.svg', 'figures/two%20words.SVG#overview', './graph.svg?revision=2']) {
      const link = `[Original](${file})`;
      for (const input of [link, `See ${link}.`, `| Source |\n| --- |\n| ${link} |`]) {
        const html = marked.parse(input);
        expect(html).toContain(`href="${file}"`);
        expect(html).not.toContain('data-floe-markdown-media');
      }
      expect(marked.parse(`!${link}`)).toContain('data-floe-markdown-media');
    }
  });

  it('opts assistant media into inert placeholders and keeps raw markup inert', () => {
    const marked = createMarkdownParser({ gfm: true, breaks: false });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    for (const input of ['![Screenshot](computer://browser/' + 'a'.repeat(64) + ')', '![Clip](/project/demo.mp4)', '[Audio](./clip.mp3)', '[Image](./image.png)', '[Report](/project/report.html)', '[Absolute report](/Users/example-user/Downloads/code/test/pelican-ride.html)', '[Relative report](./pelican-ride.html)', '```html preview\n<button>Try me</button>\n```']) {
      const html = marked.parse(input);
      expect(html).toContain('data-floe-markdown-media');
      expect(html).not.toContain('<a ');
      expect(html).not.toContain('<iframe');
      expect(html).not.toContain('<button>');
    }
    const htmlSnippet = marked.parse('```html\n<button>Code only</button>\n```');
    expect(htmlSnippet).toContain('data-floe-markdown-media');
    expect(htmlSnippet).not.toContain('<button>');
    expect(marked.parse('![unsafe](javascript:alert(1))')).not.toContain('data-floe-markdown-media');
  });

  it('previews all HTML fences, including snippets, and respects preview opt-out', () => {
    const marked = createMarkdownParser({ gfm: true, breaks: false });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    const document = '<!DOCTYPE html>\n<html lang="en"><head><title>Preview</title></head><body><button>Run</button></body></html>';
    const preview = marked.parse(`\`\`\`html\n${document}\n\`\`\``);
    const snippet = marked.parse('```html\n<button>Code only</button>\n```');

    expect(preview).toContain('data-floe-markdown-media');
    expect(preview).not.toContain('<iframe');
    expect(preview).not.toContain('<button>');
    expect(snippet).toContain('data-floe-markdown-media');
    expect(snippet).not.toContain('<button>');
    expect(isFlowerHTMLPreviewFence({ type: 'code', raw: '```html\n<div>snippet</div>\n```', lang: 'html', text: '<div>snippet</div>' })).toBe(true);
    const optedOut = createMarkdownParser({ gfm: true, breaks: false });
    optedOut.use({ renderer: createFlowerMarkdownRenderer({ media: true, htmlPreviews: false }) });
    expect(optedOut.parse('```html\n<div>Code only</div>\n```')).toContain('<pre class="flower-chat-md-code-block">');
    expect(optedOut.parse('```html\n<div>Code only</div>\n```')).not.toContain('data-floe-markdown-media');
  });

  it('previews explicit code fences without enabling linked media', async () => {
    const marked = createMarkdownParser({ gfm: true, breaks: false });
    marked.use({ renderer: createFlowerMarkdownRenderer({ codePreviews: true, media: false }) });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="4"/></svg>';
    const html = '<button>Harbor marker</button>';
    const fence = String.fromCharCode(96).repeat(3);
    const rendered = await marked.parse(`${fence}html preview\n${html}\n${fence}\n\n${fence}svg\n${svg}\n${fence}\n\n[Report](./report.html)\n\n![Map](./map.png)`);

    expect(rendered).toContain('data-floe-markdown-media');
    expect(rendered).toContain('data-flower-svg-code-preview');
    expect(rendered).toContain('href="./report.html"');
    expect(rendered).toContain('src="./map.png"');
    expect(rendered.match(/data-floe-markdown-media=/g)).toHaveLength(1);
  });

  it('renders closed SVG fences as inert preview placeholders and keeps open fences as code', async () => {
    const marked = createMarkdownParser({ gfm: true, breaks: false });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    const source = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle cx="8" cy="8" r="4"/></svg>';
    const preview = await marked.parse(`\`\`\`SVG diagram\n${source}\n\`\`\``);
    const encoded = preview.match(/data-flower-svg-code-preview="([^"]*)"/)?.[1];
    const sourceFrom = (value: string | null) => readFlowerSVGCodePreviewSource({ getAttribute: () => value } as unknown as Element);
    const openFence = await marked.parse(`\`\`\`svg\n${source}`);
    const textOnly = await createMarked().parse(`\`\`\`svg\n${source}\n\`\`\``);

    expect(encoded).toBeDefined();
    expect(sourceFrom(encoded ?? null)).toBe(source);
    expect(preview).not.toContain('<svg');
    expect(preview).not.toContain('<script>');
    expect(openFence).not.toContain('data-flower-svg-code-preview');
    expect(openFence).toContain('flower-chat-md-code-block');
    expect(textOnly).not.toContain('data-flower-svg-code-preview');
    expect(sourceFrom('%ZZ')).toBeUndefined();
    expect(sourceFrom(null)).toBeUndefined();
  });

  it('keeps HTML as source when the embedding workspace already owns the live application', () => {
    const marked = createMarkdownParser({ gfm: true });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true, htmlPreviews: false }) });
    for (const href of ['/project/ui/index.html', './index.htm']) {
      const html = marked.parse(`[Source](${href})`);
      expect(html).toContain(`href="${href}"`);
      expect(html).not.toContain('data-floe-markdown-media');
    }
    for (const language of ['html', 'html preview']) {
      const html = marked.parse('```' + language + '\n<!doctype html><html><body>Source</body></html>\n```');
      expect(html).toContain('flower-chat-md-code-block');
      expect(html).not.toContain('data-floe-markdown-media');
    }
    expect(marked.parse('![Reference](/project/reference.png)')).toContain('data-floe-markdown-media');
    expect(marked.parse('[Clip](/project/demo.mp4)')).toContain('data-floe-markdown-media');
  });

  it('keeps external HTML pages navigable instead of creating an unsupported preview', () => {
    const marked = createMarkdownParser({ gfm: true });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    for (const url of ['https://example.com/announcement.html', 'http://example.com/report.htm?lang=en#details', 'https://example.com/REPORT.HTML']) {
      for (const prefix of ['', '!']) {
        const html = marked.parse(`${prefix}[Announcement](${url})`);
        expect(html).not.toContain('data-floe-markdown-media');
        expect(html).toContain(`href="${url}"`);
        expect(html).toContain('target="_blank" rel="noopener noreferrer"');
        expect(html).not.toContain('<svg');
      }
    }
    for (const url of ['/project/report.html', './report.htm']) {
      expect(marked.parse(`[Preview](${url})`)).toContain('data-floe-markdown-media');
    }
  });

  it('does not expose incomplete streaming HTML references as links', () => {
    const marked = createMarkdownParser({ gfm: true });
    marked.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
    const reference = '[Report](/Users/example-user/Downloads/code/test/pelican-ride.html)';
    for (let length = 1; length < reference.length; length++) {
      const html = marked.parse(reference.slice(0, length));
      expect(html).not.toContain('<a ');
      expect(html).not.toContain('data-floe-markdown-media');
    }
    expect(marked.parse(reference)).toContain('data-floe-markdown-media');
  });
  it('escapes raw html and script content', () => {
    const html = createMarked().parse('<script>alert(1)</script>\n\n<div onclick="x">text</div>');

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<div');
    expect(html).not.toContain('<div onclick=');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;div onclick=&quot;x&quot;&gt;');
  });

  it('drops unsafe links while preserving their label', () => {
    const html = createMarked().parse('[run](javascript:alert(1)) and [ok](https://example.com)');

    expect(html).not.toContain('javascript:');
    expect(html).toContain('<p>run and ');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('escapes inline and fenced code content', () => {
    const html = createMarked().parse('`<tag>`\n\n```ts\nconst x = "<tag>";\n```');

    expect(html).toContain('<code class="flower-chat-md-inline-code">&lt;tag&gt;</code>');
    expect(html).toContain('<pre class="flower-chat-md-code-block"><code class="language-ts" data-flower-code-language="ts">const x = &quot;&lt;tag&gt;&quot;');
  });

  it('renders blockquote content through the controlled renderer', () => {
    const html = createMarked().parse('> **bold** <script>x</script>');

    expect(html).toContain('<blockquote class="flower-chat-md-blockquote">');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

it('places unique table previews after the table while retaining safe source links', () => {
  const parser = createMarkdownParser({ gfm: true });
  parser.use({ renderer: createFlowerMarkdownRenderer({ media: true }) });
  const html = parser.parse('| File | Notes |\n| --- | --- |\n| [Report](./report.html) | First |\n| [Again](./report.html) | Second |\n| ![Plot](./plot.png) | Image |\n| [Remote](https://example.com/report.html) | External |\n| [Unsafe](javascript:alert) | Rejected |') as string;
  const table = html.slice(0, html.indexOf('</table>'));
  expect(table).toContain('href="./report.html"');
  expect(table).toContain('href="./plot.png"');
  expect(table).not.toContain('data-floe-markdown-media');
  expect(table).not.toContain('javascript:');
  expect(html.match(/data-floe-markdown-media=/g)).toHaveLength(2);
  expect(html).toContain('</table>\n</div>\n<div class="flower-chat-md-table-previews">');
  // Collection is scoped to one table; subsequent block media remains inline.
  expect(parser.parse('[Report](./report.html)')).not.toContain('flower-chat-md-table-previews');
});
