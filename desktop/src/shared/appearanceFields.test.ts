import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportShellTheme, resolvePortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts, redevenShellPresets } from './appearanceFields';
import { putCustomShellTheme } from './customShellThemes';

const sources = ['desktop/src/welcome/index.css','internal/envapp/ui_src/src/styles/redeven.css','internal/envapp/ui_src/src/styles/settings-controls.css','internal/flower_ui/src/styles/flower.css','internal/flower_ui/src/icons/flower-thinking-icon.css'].map(path => readFileSync(resolve(__dirname,'../../..',path),'utf8'));
const id = '91234567-1234-4123-8123-123456789abc';
describe('product appearance contract', () => {
  it('offers precisely the product parts consumed by first-party surfaces', () => {
    const used = new Set(sources.flatMap(source => Array.from(source.matchAll(/var\(--theme-part-([a-z\d-]+)/g),match => match[1])));
    expect([...used].sort()).toEqual([...appearanceParts].sort());
    for (const source of sources) expect(source).not.toMatch(/\[data-floe-shell-theme(?:\^|\$|\*|~|\|)?=/);
  });
  it.each(redevenShellPresets)('installs every field and preserves all features from $name', preset => {
    const doc = exportShellTheme(preset);
    doc.parts = Object.fromEntries(appearanceParts.map(role => [role,'$sample'])); doc.palette.sample = '#a85807';
    const {entry} = putCustomShellTheme([],doc,() => id);
    expect(entry.document.features).toEqual(preset.features);
    for (const feature of entry.document.features) expect(appearanceFeatures).toContain(feature);
    const copy = resolvePortableShellTheme(entry.id,entry.document);
    expect(copy.monaco).toEqual(preset.monaco);
    for (const role of appearanceParts) expect(copy.semanticTokens?.[`--theme-part-${role}`]).toBe('#a85807');
    expect(() => putCustomShellTheme([entry],doc,() => id)).toThrow(/exists/);
  });
});
