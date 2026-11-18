import { afterEach, expect, it, vi } from 'vitest';
import { parseAskFlowerContextActionEnvelope } from '../../../../../flower_ui/src/contextActionWire';
import { themeDesignIntent } from './themeDesignIntent';
import { readPortableShellTheme } from '@floegence/floe-webapp-core/themes';

afterEach(() => vi.unstubAllGlobals());

it('carries the versioned attachment and executable authoring guide to the launcher and the model', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  const doc = readPortableShellTheme({ version: 1, name: 'Coast', base: 'ocean', colors: { '--primary': '#123abc' } });
  doc.syntax = Array.from({length: 500}, (_, index) => ({token: `embedded.language.${index}`, foreground: '#79a8d9', fontStyle: 'italic'}));
  expect(JSON.stringify(doc).length).toBeGreaterThan(12000);
  const intent = themeDesignIntent(doc, 'Create a coastal palette');
  const wire = parseAskFlowerContextActionEnvelope(intent.context_action);
  expect(wire?.context).toEqual(intent.context_items);
  const context = wire?.context[0];
  expect(context?.kind).toBe('text_snapshot');
  if (context?.kind !== 'text_snapshot') throw new Error('Missing theme context');
  expect(context.content).toContain('attachment_materialize');
  expect(context.content).toContain('theme import');
  expect(context.content).toContain('theme export');
  expect(context.content).toContain('flower-link');
  expect(context.content.length).toBeLessThan(12000);
  expect(JSON.parse(await intent.pending_attachments![0].text())).toEqual(doc);
  expect(intent.initial_prompt).toBe('Create a coastal palette');
});
