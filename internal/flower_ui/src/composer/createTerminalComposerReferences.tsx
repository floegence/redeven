import { createEffect, createSignal, Show, untrack } from 'solid-js';
import type { FlowerComposerDraftSession } from './createFlowerComposerDraftCoordinator';
import { putTerminalReference, type TerminalReferenceKind, type TerminalReferenceMode, type TerminalReferenceSource,
  type TerminalRequest, type TerminalText } from './terminalReferences';
import { secureRandomUUID } from '@floegence/floe-webapp-core';

// A frozen offer belongs only to the original unsent editor. Do not copy it to a new thread.
export function createTerminalComposerReferences(options: {
  source: () => TerminalReferenceSource | undefined;
  sessionKey: () => string;
  session: () => FlowerComposerDraftSession;
  active: () => boolean;
  editable: () => boolean;
  newThread: () => boolean;
  announce: (label: string) => void;
  error: (message: string) => void;
}) {
  const [offer, setOffer] = createSignal<{ key: string; session: string; request: TerminalRequest; privacy: boolean }>();
  function insert(source: TerminalReferenceSource, kind: TerminalReferenceKind, text: TerminalText | undefined,
    automatic: boolean, localID = secureRandomUUID(), replacement?: string) {
    if (!text || source.key !== options.source()?.key) { options.error(source.copy.unavailable); return false; }
    const session = options.session();
    const references = putTerminalReference(session.snapshot().value.references, { key: source.key, kind, automatic }, text, localID);
    if (!references) { options.error(source.copy.limit); return false; }
    session.mutate(value => ({ ...value, references, terminal_reference_offered: true, text: replacement ?? value.text }));
    setOffer(undefined);
    options.announce(text.label);
    return true;
  }
  function apply(source: TerminalReferenceSource, request: TerminalRequest, mode: TerminalReferenceMode) {
    if (mode === 'off') return;
    if (request.selection) return insert(source, 'selection', request.selection, true);
    if (mode === 'selected') return;
    if (request.history) {
      setOffer({ key: source.key, session: options.sessionKey(), request, privacy: false });
    } else if (request.screen) insert(source, 'screen', request.screen, true);
  }
  createEffect(() => {
    const source = options.source();
    const current = offer();
    if (current && (source?.key !== current.key || options.sessionKey() !== current.session || !options.newThread())) setOffer(undefined);
    const request = source?.request;
    if (!source || !request || !options.active()) return;
    const session = options.session();
    const newThread = options.newThread();
    untrack(() => {
      request.consume();
      if (request.explicit) { insert(source, 'selection', request.selection, false); return; }
      const draft = session.snapshot().value;
      if (!newThread || draft.terminal_reference_offered || draft.references.length || draft.text || draft.attachments.length || draft.goal_command) return;
      session.mutate(value => ({ ...value, terminal_reference_offered: true }));
      if (request.mode === 'ask') setOffer({ key: source.key, session: options.sessionKey(), request, privacy: true });
      else apply(source, request, request.mode);
    });
  });
  const prompt = () => <Show when={offer()} keyed>{current => {
    const source = options.source();
    if (!source || source.key !== current.key) return null;
    const copy = () => source.copy;
    const choose = (choice: TerminalReferenceMode | 'screen' | 'history') => {
      if (!options.editable() || offer() !== current || options.source()?.key !== current.key || options.sessionKey() !== current.session) return;
      setOffer(undefined);
      if (choice === 'history' || choice === 'screen') insert(source, choice, current.request[choice], false);
      else if (current.privacy) { source.save(choice); apply(source, current.request, choice); }
    };
    return <div class="flower-terminal-offer" data-terminal-offer={current.privacy ? 'privacy' : 'history'}>
      <span>{current.privacy ? copy().privacy : copy().choose}</span>
      <div>
        <Show when={current.privacy} fallback={<>
          <button type="button" onClick={() => choose('history')}>{copy().history}</button>
          <Show when={current.request.screen}><button type="button" onClick={() => choose('screen')}>{copy().screen}</button></Show>
        </>}>
          <button type="button" onClick={() => choose('automatic')}>{copy().automatic}</button>
          <button type="button" onClick={() => choose('selected')}>{copy().selected}</button>
        </Show>
        <button type="button" onClick={() => choose('off')}>{current.privacy ? copy().off : copy().skip}</button>
      </div>
    </div>;
  }}</Show>;
  return { insert, prompt };
}
