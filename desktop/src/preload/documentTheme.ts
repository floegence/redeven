/// <reference lib="dom" />
import { customShellPreset } from '../shared/customShellThemes';
import { installedFeatures, redevenShellPresets } from '../shared/appearanceFields';
import type { DesktopRendererThemeSnapshot } from '../shared/desktopTheme';

export function createDocumentThemeProjection() {
  let previous: string[] = [];
  return (root: HTMLElement, snapshot: DesktopRendererThemeSnapshot) => {
    const preset = customShellPreset(snapshot.shellThemes.custom, snapshot.activeShellTheme) ?? redevenShellPresets.find(theme => theme.name === snapshot.activeShellTheme);
    const tokens = Object.entries(preset?.semanticTokens ?? {});
    for (const name of previous) root.style.removeProperty(name);
    for (const [name, value] of tokens) if (value) root.style.setProperty(name, value);
    previous = tokens.map(([name]) => name);
    root.dataset.floeShellTheme = snapshot.activeShellTheme;
    root.dataset.floeThemeFeatures = installedFeatures(snapshot.activeShellTheme, snapshot.shellThemes.custom).join(' ');
    root.style.colorScheme = snapshot.resolvedTheme;
  };
}
