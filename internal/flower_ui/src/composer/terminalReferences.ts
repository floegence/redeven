import type { FlowerComposerDraftReference } from './createFlowerComposerDraftCoordinator';

export type TerminalReferenceCopy = Readonly<Record<'screen' | 'selection' | 'history' | 'refresh' | 'unavailable' | 'limit' | 'settings' | 'automatic' | 'selected' | 'off' | 'lines' | 'shortScreen' | 'shortSelection' | 'shortHistory', string>>;
export type TerminalReferenceKind = 'screen' | 'history' | 'selection';
export type TerminalReferenceMode = 'automatic' | 'selected' | 'off';
export type TerminalText = Readonly<{ chipLabel: string; label: string; text: string; truncated: boolean }>;
export type TerminalOrigin = Readonly<{ key: string; kind: TerminalReferenceKind; automatic: boolean }>;
// A draft follows only the original terminal, with one stable chip ID per enabled kind.
export type TerminalReferenceState = Readonly<{
  key: string;
  screen?: string;
  selection?: string;
  detached?: boolean;
}>;
export type TerminalRequest = Readonly<{
  mode: TerminalReferenceMode;
  selection?: TerminalText;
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

function terminalReference(origin: TerminalOrigin, value: TerminalText, localID: string): FlowerComposerDraftReference {
  const { chipLabel, ...snapshot } = value;
  return { kind: 'snapshot', local_id: localID, label: chipLabel, terminal: origin, snapshot: { kind: 'terminal', ...snapshot } };
}

function remainingBudget(references: readonly FlowerComposerDraftReference[]) {
  let remaining = terminalReferenceLimit;
  for (const item of references) {
    if (item.kind === 'snapshot' && item.snapshot.kind === 'terminal') remaining -= Array.from(item.snapshot.text).length;
  }
  return remaining;
}

export function terminalDraftReferences(
  references: readonly FlowerComposerDraftReference[], state?: TerminalReferenceState, source?: TerminalReferenceSource,
) {
  if (!state || !source || state.key !== source.key || (!state.screen && !state.selection)) return references;
  const remaining = remainingBudget(references);
  const selection = state.selection && remaining > 0 ? source.read('selection', remaining) : undefined;
  const available = remaining - Array.from(selection?.text ?? '').length;
  const screen = state.screen && available > 0 ? source.read('screen', available) : undefined;
  const live: FlowerComposerDraftReference[] = [];
  if (screen && state.screen) live.push(terminalReference({ key: state.key, kind: 'screen', automatic: true }, screen, state.screen));
  if (selection && state.selection) live.push(terminalReference({ key: state.key, kind: 'selection', automatic: true }, selection, state.selection));
  return live.length ? [...live, ...references] : references;
}

// Only the snapshot crosses the wire. The local source identity is never a grant.
export function putTerminalReference(
  references: readonly FlowerComposerDraftReference[], origin: TerminalOrigin, value: TerminalText, localID: string,
) {
  // A selected passage is an independent reference even if it covers the entire screen.
  const same = references.find(item => item.kind === 'snapshot' && item.terminal?.key === origin.key
    && item.terminal.kind === origin.kind && (origin.kind === 'screen' || item.snapshot.text === value.text));
  const next = terminalReference(origin, value, same?.local_id ?? localID);
  const result = same ? references.map(item => item === same ? next : item) : [...references, next];
  return remainingBudget(result) < 0 ? undefined : result;
}
