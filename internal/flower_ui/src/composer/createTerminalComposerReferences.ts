import { createEffect, untrack } from 'solid-js';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import type { FlowerComposerDraftSession } from './createFlowerComposerDraftCoordinator';
import { putTerminalReference, type TerminalReferenceKind, type TerminalReferenceSource, type TerminalText } from './terminalReferences';

type Quote = { kind: TerminalReferenceKind; text: TerminalText; automatic: boolean };

export function createTerminalComposerReferences(options: {
  source: () => TerminalReferenceSource | undefined;
  session: () => FlowerComposerDraftSession;
  active: () => boolean;
  newThread: () => boolean;
  announce: (label: string) => void;
  error: (message: string) => void;
}) {
  // Commit the screen and selection together, in the same order as the preview.
  function insert(source: TerminalReferenceSource, quotes: Quote[], replacement?: string) {
    const session = options.session();
    let references = session.snapshot().value.references;
    for (const { kind, text, automatic } of quotes) {
      const next = putTerminalReference(references, { key: source.key, kind, automatic }, text, secureRandomUUID());
      if (!next) { options.error(source.copy.limit); return false; }
      references = next;
    }
    session.mutate(value => ({ ...value, references, terminal_reference_state: value.terminal_reference_state ?? 'captured', text: replacement ?? value.text }));
    options.announce(quotes.map(quote => quote.text.chipLabel).join(' · '));
    return true;
  }
  createEffect(() => {
    const source = options.source();
    const request = source?.request;
    if (!source || !request || !options.active()) return;
    const newThread = options.newThread();
    untrack(() => {
      request.consume();
      const draft = options.session().snapshot().value;
      const initial = newThread && !draft.terminal_reference_state && !draft.references.length
        && !draft.text && !draft.attachments.length && !draft.goal_command;
      const quotes: Quote[] = [];
      if (initial && request.screen) quotes.push({ kind: 'screen', text: request.screen, automatic: true });
      if ((initial || request.explicit) && request.selection) {
        quotes.push({ kind: 'selection', text: request.selection, automatic: !request.explicit });
      }
      if (quotes.length) insert(source, quotes);
    });
  });
  return (source: TerminalReferenceSource, kind: TerminalReferenceKind, automatic: boolean, replacement?: string) => {
    const text = source.read(kind);
    if (!text || source.key !== options.source()?.key) { options.error(source.copy.unavailable); return false; }
    return insert(source, [{ kind, text, automatic }], replacement);
  };
}
