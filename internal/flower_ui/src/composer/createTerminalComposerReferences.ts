import { createEffect, createMemo, untrack } from 'solid-js';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import type { FlowerComposerDraftSession, FlowerComposerDraftValue } from './createFlowerComposerDraftCoordinator';
import { putTerminalReference, terminalDraftReferences, type TerminalReferenceKind, type TerminalReferenceSource, type TerminalText } from './terminalReferences';

export function createTerminalComposerReferences(options: {
  source: () => TerminalReferenceSource | undefined;
  session: () => FlowerComposerDraftSession;
  draft: () => FlowerComposerDraftValue;
  active: () => boolean;
  newThread: () => boolean;
  announce: (label: string) => void;
  error: (message: string) => void;
}) {
  // Terminal output updates the preview without writing to the draft or disturbing the editor.
  const stored = createMemo(() => options.draft().references);
  const state = createMemo(() => options.draft().terminal_reference_state);
  const active = createMemo(options.active);
  const references = createMemo(() => terminalDraftReferences(stored(), state(), state() && active() ? options.source() : undefined));

  function pin(source: TerminalReferenceSource, kind: TerminalReferenceKind, text: TerminalText, replacement?: string) {
    const next = putTerminalReference(references(), { key: source.key, kind, automatic: false }, text, secureRandomUUID());
    if (!next) { options.error(source.copy.limit); return false; }
    const current = state() ?? { key: source.key };
    const binding = kind !== 'history' && current.key === source.key ? { ...current, [kind]: undefined } : current;
    options.session().mutate(value => ({ ...value, terminal_reference_state: binding, text: replacement ?? value.text,
      references: next.filter(item => item.local_id !== binding.screen && item.local_id !== binding.selection) }));
    options.announce(text.chipLabel);
    return true;
  }

  createEffect(() => {
    const source = options.source();
    const request = source?.request;
    if (!source || !request || !active()) return;
    const newThread = options.newThread();
    untrack(() => {
      request.consume();
      const draft = options.draft();
      const initial = newThread && !draft.terminal_reference_state && !draft.references.length
        && !draft.text && !draft.attachments.length && !draft.goal_command;
      if (initial && request.mode !== 'off') {
        options.session().mutate(value => ({ ...value, terminal_reference_state: {
          key: source.key, screen: request.mode === 'automatic' ? secureRandomUUID() : undefined, selection: secureRandomUUID(),
        } }));
        const labels = references().map(item => item.label);
        if (labels.length) options.announce(labels.join(' · '));
      } else if (request.selection && !(state()?.key === source.key && state()?.selection)) {
        pin(source, 'selection', request.selection);
      }
    });
  });
  function insert(source: TerminalReferenceSource, kind: TerminalReferenceKind, replacement?: string) {
    const text = source.read(kind);
    if (!text || source.key !== options.source()?.key) { options.error(source.copy.unavailable); return false; }
    return pin(source, kind, text, replacement);
  }
  return { references, insert };
}
