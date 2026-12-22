import type { FlowerComposerDraftReference } from './createFlowerComposerDraftCoordinator';

export type TerminalReferenceCopy = Readonly<Record<'screen' | 'selection' | 'history' | 'refresh' | 'unavailable' | 'limit' | 'settings' | 'automatic' | 'selected' | 'off' | 'lines' | 'shortScreen' | 'shortSelection' | 'shortHistory', string>>;
export type TerminalReferenceKind = 'screen' | 'history' | 'selection';
export type TerminalReferenceMode = 'automatic' | 'selected' | 'off';
export type TerminalText = Readonly<{ chipLabel: string; label: string; text: string; truncated: boolean }>;
export type TerminalOrigin = Readonly<{ key: string; kind: TerminalReferenceKind; automatic: boolean }>;
export type TerminalRequest = Readonly<{
  explicit: boolean;
  selection?: TerminalText;
  screen?: TerminalText;
  consume: () => void;
}>;
export type TerminalReferenceSource = Readonly<{
  key: string;
  title: string;
  copy: TerminalReferenceCopy;
  kinds: () => TerminalReferenceKind[];
  read: (kind: TerminalReferenceKind, limit?: number) => TerminalText | undefined;
  request?: TerminalRequest;
}>;
export type TerminalCandidate = Readonly<{
  kind: 'terminal'; target: TerminalReferenceKind; key: string; label: string; relativeParent: string; repository?: never;
}>;

export function terminalCandidates(source: TerminalReferenceSource, query: string): TerminalCandidate[] {
  const { key, title, copy } = source;
  const needle = query.toLowerCase();
  return source.kinds().filter(kind => [title, copy[kind], kind, 'terminal'].some(
    field => field.toLowerCase().includes(needle),
  )).map(target => ({ kind: 'terminal', target, key, label: copy[target], relativeParent: title }));
}

export const terminalReferenceLimit = 10_000;

// Only the snapshot crosses the wire. The local source identity is never a grant.
export function putTerminalReference(
  references: readonly FlowerComposerDraftReference[], origin: TerminalOrigin, value: TerminalText, localID: string,
) {
  // A selected passage is an independent reference even if it covers the entire screen.
  const same = references.find(item => item.kind === 'snapshot' && item.terminal?.key === origin.key
    && item.terminal.kind === origin.kind && (origin.kind === 'screen' || item.snapshot.text === value.text));
  const { chipLabel, ...snapshot } = value;
  const next: FlowerComposerDraftReference = { kind: 'snapshot', local_id: same?.local_id ?? localID,
    label: chipLabel, terminal: origin, snapshot: { kind: 'terminal', ...snapshot } };
  const result = same ? references.map(item => item === same ? next : item) : [...references, next];
  let length = 0;
  for (const item of result) {
    if (item.kind === 'snapshot' && item.snapshot.kind === 'terminal') length += Array.from(item.snapshot.text).length;
    if (length > terminalReferenceLimit) return undefined;
  }
  return result;
}
