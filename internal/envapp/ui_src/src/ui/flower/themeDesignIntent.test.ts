import { afterEach, expect, it, vi } from 'vitest';
import { parseAskFlowerContextActionEnvelope } from '../../../../../flower_ui/src/contextActionWire';
import { themeDesignIntent } from './themeDesignIntent';

afterEach(() => vi.unstubAllGlobals());

it('carries the same versioned document and color vocabulary to the launcher and the model', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  const doc = { version: 1 as const, name: 'Coast', base: 'ocean', colors: { '--primary': '#123abc' } };
  const intent = themeDesignIntent(doc, 'Create a coastal palette');
  const wire = parseAskFlowerContextActionEnvelope(intent.context_action);
  expect(wire?.context).toEqual(intent.context_items);
  const context = wire?.context[0];
  expect(context?.kind).toBe('text_snapshot');
  if (context?.kind !== 'text_snapshot') throw new Error('Missing theme context');
  expect(JSON.parse(context.content)).toMatchObject({ starting_document: doc, mode: 'dark', colors: { keys: expect.arrayContaining(['--terminal-background']) } });
  expect(intent.initial_prompt).toBe('Create a coastal palette');
});
