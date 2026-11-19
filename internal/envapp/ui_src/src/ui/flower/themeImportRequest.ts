export type ThemeImportKind = 'appearance' | 'terminal';

export function themeImportFilename(id: string, kind: ThemeImportKind) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw new Error('Invalid theme import request ID');
  return `redeven-import-${id}.${kind === 'terminal' ? 'terminal' : 'floe'}-theme.json`;
}
