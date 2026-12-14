/// <reference lib="dom" />
import { customShellPreset } from '../shared/customShellThemes';
import { installedFeatures, redevenShellPresets } from '../shared/appearanceFields';
import type { DesktopRendererThemeSnapshot } from '../shared/desktopTheme';

export function applyDocumentThemeIdentity(root: HTMLElement, snapshot: DesktopRendererThemeSnapshot) {
  root.dataset.floeShellTheme = snapshot.activeShellTheme;
  root.dataset.floeThemeFeatures = installedFeatures(snapshot.activeShellTheme, snapshot.shellThemes.custom).join(' ');
  root.classList.toggle('dark', snapshot.resolvedTheme === 'dark');
  root.classList.toggle('light', snapshot.resolvedTheme === 'light');
  root.style.colorScheme = snapshot.resolvedTheme;
}

export function createDocumentThemeProjection() {
  let previous: string[] = [];
  return (root: HTMLElement, snapshot: DesktopRendererThemeSnapshot) => {
    const preset = customShellPreset(snapshot.shellThemes.custom, snapshot.activeShellTheme) ?? redevenShellPresets.find(theme => theme.name === snapshot.activeShellTheme);
    const tokens = Object.entries(preset?.semanticTokens ?? {});
    for (const name of previous) root.style.removeProperty(name);
    for (const [name, value] of tokens) if (value) root.style.setProperty(name, value);
    previous = tokens.map(([name]) => name);
    applyDocumentThemeIdentity(root, snapshot);
  };
}
