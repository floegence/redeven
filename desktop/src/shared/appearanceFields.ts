import { builtInShellThemePresets, type FloeThemePreset } from './floeThemeMetadata';
import { exportShellTheme } from '@floegence/floe-webapp-core/themes';

const featuresByPreset: Record<string, readonly string[]> = {
  'porcelain-light': ['neutral-light-links'], 'porcelain-dark': ['neutral-dark-links'],
  'solarized-light': ['strong-git-ink'], studio: ['quiet-stream-selection'],
};
export const appearanceFeatures = [...new Set([
  ...builtInShellThemePresets.flatMap(preset => preset.features ?? []),
  ...Object.values(featuresByPreset).flat(),
  'strong-reader-links', 'outlined-inline-code', 'distinct-network-series', 'warm-upload-series',
])];
export const appearanceParts = [
  'file-preview-background','file-preview-foreground',
  'flower-link','flower-link-hover','flower-meta','flower-inline-code-ink','flower-inline-code-fill','flower-quote-edge','settings-field-border','settings-field-background',
  ...['bg','fg','border'].map(role => `git-browser-selection-${role}`),
  ...['brand','danger','info','neutral','success','violet','warning'].map(role => `git-title-dot-${role}`),
  ...Array.from({length:8}, (_,index) => `redeven-categorical-graph-${index + 1}`),
  ...['code-bg','code-border','fg','hover-fg','on-primary-fg','on-primary-hover-fg','underline','underline-hover'].map(role => `redeven-link-${role}`),
  ...['download','upload'].map(role => `redeven-runtime-monitor-${role}-line`),
  ...['choice-selected-bg','choice-selected-border','content-bg','control-border','divider','header-bg','inset-bg','inset-border','label-fg','note-fg','panel-bg','row-hover-bg','selection-bg','selection-fg','selection-indicator','sidebar-bg','sidebar-border','sidebar-control-border','sidebar-hover-bg','sidebar-inset-bg','sidebar-note-fg','sidebar-selection-bg','sidebar-selection-fg'].map(role => `redeven-settings-${role}`),
  ...['divider','overlay','panel','panel-strong'].map(role => `redeven-stroke-${role}`),
];
export const redevenShellPresets: readonly FloeThemePreset[] = builtInShellThemePresets.map(preset => {
  const extra = featuresByPreset[preset.name];
  return extra ? { ...preset, features: [...(preset.features ?? []), ...extra] } : preset;
});
export function shellPresetLabel(preset: FloeThemePreset, translate: (key: `shell.themePicker.presets.${string}`) => string): string {
  return redevenShellPresets.some(item => item.name === preset.name)
    ? translate(`shell.themePicker.presets.${preset.name}`)
    : preset.displayName;
}
export function exportRedevenPreset(preset: FloeThemePreset, label = preset.displayName) {
  const document = exportShellTheme(redevenShellPresets.find(item => item.name === preset.name) ?? preset);
  document.name = label;
  for (const role of ['--card-foreground', '--sidebar-foreground', '--popover-foreground', '--accent-foreground', '--secondary-foreground', '--sidebar-accent-foreground']) {
    if (document.colors[role]?.toLowerCase() === document.colors['--foreground'].toLowerCase()) document.colors[role] = '@foreground';
  }
  return document;
}
export function installedFeatures(id: string, custom?: readonly {id:string;document:{features:readonly string[]}}[]) {
  return custom?.find(entry => entry.id === id)?.document.features ?? redevenShellPresets.find(preset => preset.name === id)?.features ?? [];
}
