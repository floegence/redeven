import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const surfacePath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'FlowerSurface.tsx');
const stylesPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'styles', 'flower.css');

describe('Flower canonical reference presentation', () => {
  it('separates admitted canonical references from queued context actions', () => {
    const source = fs.readFileSync(surfacePath, 'utf8');

    expect(source).toContain('parseChatMessageReferences(msg.references');
    expect(source).toContain('parseChatContextAction(turn().context_action)');
    expect(source).toContain('parseChatMessageReferences(msg.references) ?? (!msg.turn_id ? parseChatContextAction(msg.context_action) : null)');
  });

  it('uses one resource composition for admitted and queued user messages', () => {
    const source = fs.readFileSync(surfacePath, 'utf8');
    const queued = fs.readFileSync(path.join(path.dirname(surfacePath), 'chat/FlowerQueuedMessage.tsx'), 'utf8');
    expect(source).toContain('<FlowerQueuedMessage');
    for (const component of [source, queued]) {
      expect(component).toContain('<FlowerUserMessageBody');
      expect(component).toContain('references={');
    }
    expect(source).not.toContain('flower-chat-context-unified-bubble');
  });

  it('constrains long Unicode labels and details without horizontal overlap on narrow surfaces', () => {
    const css = fs.readFileSync(stylesPath, 'utf8');

    expect(css).toContain('.flower-chat-context-chip-text');
    expect(css).toContain('overflow-wrap: anywhere');
    expect(css).toContain('.flower-chat-context-chip-label');
    expect(css).toContain('text-overflow: ellipsis');
    expect(css).toContain('@media (max-width: 640px)');
    expect(css).toContain('@container (max-width: 19rem)');
    expect(css).not.toContain('flower-chat-context-chips-divider');
  });

  it('gives the keyboard and pointer active candidate a stable theme accent without changing geometry', () => {
    const css = fs.readFileSync(stylesPath, 'utf8');

    expect(css).toContain(".flower-composer-reference-option[data-active='true']");
    expect(css).toContain('inset 2px 0 0 var(--primary)');
    expect(css).toContain(".flower-composer-reference-option[data-active='true'] .flower-composer-reference-option-icon");
    expect(css).toContain(".flower-composer-reference-option[data-active='true'] .flower-composer-reference-option-name");
  });
});
