import { createSignal } from 'solid-js';
import { terminalReferenceLimit, type TerminalReferenceCopy, type TerminalReferenceKind, type TerminalReferenceMode,
  type TerminalReferenceSource, type TerminalRequest, type TerminalText } from '../../../../../flower_ui/src/composer/terminalReferences';
import { createClientId } from '../utils/clientId';
import type { SemanticTerminalViewportHandle } from './semanticTerminalViewport';

export function boundedTerminalText(raw: string, selection: boolean, limit = terminalReferenceLimit) {
  const points = Array.from(raw);
  if (points.length <= limit) return { text: raw, truncated: false };
  const excerpt = (selection ? points.slice(0, limit) : points.slice(-limit)).join('');
  const boundary = selection ? excerpt.lastIndexOf('\n') : excerpt.indexOf('\n');
  const lines = selection ? excerpt.slice(0, boundary) : excerpt.slice(boundary + 1);
  return { text: boundary >= 0 && lines.trim() ? lines : excerpt, truncated: true };
}

export function createTerminalReferenceSource(options: {
  viewport: () => Pick<SemanticTerminalViewportHandle, 'referenceView' | 'hasSelection' | 'getSelectionText' | 'getVisibleScreenText'> | undefined;
  title: () => string;
  locale: () => string;
  copy: () => TerminalReferenceCopy;
  mode: () => TerminalReferenceMode;
}) {
  const [key, setKey] = createSignal(createClientId());
  const [request, setRequest] = createSignal<TerminalRequest>();
  const describe = (kind: TerminalReferenceKind, raw?: string, limit = terminalReferenceLimit): TerminalText | undefined => {
    if (!raw?.trim() || limit <= 0) return;
    const value = boundedTerminalText(raw, kind === 'selection', limit);
    if (!value.text.trim()) return;
    const lines = value.text.split('\n').length;
    const time = new Date().toLocaleTimeString(options.locale());
    const copy = options.copy();
    const title = Array.from(options.title().replace(/\s+/gu, ' ').trim()).slice(0, 120).join('');
    const label = [copy[kind], title, time, copy.lines + ' ' + lines].join(' · ');
    return { ...value, label, chipLabel: kind === 'screen' && title ? title : copy[kind] };
  };
  const source: TerminalReferenceSource = {
    get key() { return key(); },
    get title() { return options.title(); },
    get copy() { return options.copy(); },
    get request() { return request(); },
    kinds() {
      const viewport = options.viewport();
      const view = viewport?.referenceView?.();
      if (!viewport || !view) return [];
      const kinds: TerminalReferenceKind[] = ['screen'];
      if (viewport.hasSelection()) kinds.unshift('selection');
      if (view.history) kinds.push('history');
      return kinds;
    },
    read(kind, limit) {
      const viewport = options.viewport();
      const view = viewport?.referenceView?.();
      if (!viewport || !view) return;
      switch (kind) {
        case 'screen': return describe(kind, view.screen(), limit);
        case 'history': return view.history ? describe(kind, viewport.getVisibleScreenText()) : undefined;
        case 'selection': return viewport.hasSelection() ? describe(kind, viewport.getSelectionText()) : undefined;
      }
    },
  };
  function prepare(selected?: string) {
    const mode = options.mode();
    const explicit = Boolean(selected?.trim());
    if (!explicit && mode === 'off') return;
    const selection = selected === undefined ? source.read('selection') : describe('selection', selected);
    const remaining = terminalReferenceLimit - Array.from(selection?.text ?? '').length;
    const screen = mode === 'automatic' && remaining > 0 ? source.read('screen', remaining) : undefined;
    if (!selection && !screen) return;
    const pending: TerminalRequest = { explicit, selection, screen,
      consume: () => setRequest(current => current === pending ? undefined : current) };
    return pending;
  }
  return { source, prepare, setRequest, reset: () => { setRequest(undefined); setKey(createClientId()); } };
}
