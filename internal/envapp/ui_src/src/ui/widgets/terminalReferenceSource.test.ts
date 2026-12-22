// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { terminalReferenceText } from '../i18n/locales/terminalReferences';
import { boundedTerminalText, createTerminalReferenceSource } from './terminalReferenceSource';
import { putTerminalReference, terminalCandidates, terminalDraftReferences } from '../../../../../flower_ui/src/composer/terminalReferences';
import { manualReference } from '../../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { flowerDraftReferenceContextItem } from '../../../../../flower_ui/src/composer/flowerDraftReferenceModel';

describe('terminal reference ownership', () => {
  it('distinguishes selected text, the visible history viewport, and the live frame without reading the buffer', () => {
    const screen = vi.fn(() => 'live');
    const history = vi.fn(() => 'old');
    let selected = '  selected 🪷';
    let connected = true;
    const viewport = { referenceView: () => ({ history: true, screen }), getVisibleScreenText: history,
      hasSelection: () => !!selected, getSelectionText: () => selected };
    const refs = createTerminalReferenceSource({ viewport: () => connected ? viewport : undefined,
      title: () => 'Build', locale: () => 'en-US', copy: () => terminalReferenceText['en-US'], mode: () => 'automatic' });
    expect(refs.source.kinds()).toEqual(['selection', 'screen', 'history']);
    expect(terminalCandidates(refs.source, 'screen').map(item => item.target)).toEqual(['screen']);
    expect(terminalCandidates(refs.source, 'terminal')).toHaveLength(3);
    const quote = refs.prepare();
    const state = { key: refs.source.key, screen: 'screen', selection: 'selection' };
    const current = () => terminalDraftReferences([], state, refs.source);
    expect(current().map(item => item.kind === 'snapshot' && item.snapshot.text)).toEqual(['live', '  selected 🪷']);
    selected = '';
    expect(current().map(item => item.local_id)).toEqual(['screen']);
    const next = refs.prepare();
    expect(history).not.toHaveBeenCalled();
    expect(refs.source.read('history')?.text).toBe('old');
    refs.setRequest(next);
    quote?.consume();
    expect(refs.source.request).toBe(next);
    const key = refs.source.key;
    connected = false;
    expect(current()).toEqual([]);
    expect(refs.source.read('screen')).toBeUndefined();
    expect(refs.source.kinds()).toEqual([]);
    refs.reset();
    expect(refs.source.request).toBeUndefined();
    expect(refs.source.key).not.toBe(key);
    connected = true;
    expect(current()).toEqual([]);
  });

  it('does not sample the screen with capture off or selection-only, but permits explicit quotes', () => {
    const screen = vi.fn(() => 'live');
    let mode: 'off' | 'selected' = 'off';
    const refs = createTerminalReferenceSource({
      viewport: () => ({ referenceView: () => ({ history: false, screen }), getVisibleScreenText: screen,
        hasSelection: () => false, getSelectionText: () => '' }),
      title: () => 'Build', locale: () => 'en-US', copy: () => terminalReferenceText['en-US'], mode: () => mode,
    });
    expect(refs.prepare()).toBeUndefined();
    expect(refs.prepare('  explicit')).toMatchObject({ selection: { text: '  explicit' }, mode: 'off' });
    mode = 'selected';
    expect(refs.prepare()?.mode).toBe('selected');
    expect(screen).not.toHaveBeenCalled();
    expect(refs.source.read('screen')?.text).toBe('live');
  });

  it('keeps the explicit selection first in the character budget and uses the end of the live screen', () => {
    const screen = vi.fn(() => 'discarded line\ntail');
    let selected = '🪷'.repeat(9994);
    const refs = createTerminalReferenceSource({
      viewport: () => ({ referenceView: () => ({ history: false, screen }), getVisibleScreenText: screen,
        hasSelection: () => true, getSelectionText: () => selected }),
      title: () => 'Build', locale: () => 'en-US', copy: () => terminalReferenceText['en-US'], mode: () => 'automatic',
    });
    const state = { key: refs.source.key, screen: 'screen', selection: 'selection' };
    const current = () => terminalDraftReferences([], state, refs.source);
    expect(current()).toMatchObject([
      { local_id: 'screen', label: 'Build', snapshot: { text: 'tail', truncated: true } },
      { local_id: 'selection', label: 'Selected Text', snapshot: { text: selected, truncated: false } },
    ]);
    selected = 'a'.repeat(10001);
    expect(current()).toMatchObject([{ local_id: 'selection', snapshot: { truncated: true } }]);
    expect(screen).toHaveBeenCalledTimes(1);
  });

  it('limits Unicode by code point, preferring complete lines, and preserves indentation', () => {
    const line = '🪷'.repeat(9999);
    expect(boundedTerminalText('tail\n' + line, false)).toEqual({ text: line, truncated: true });
    expect(boundedTerminalText(line + '\nrest', true)).toEqual({ text: line, truncated: true });
    expect(boundedTerminalText('  ok\n  end', true)).toEqual({ text: '  ok\n  end', truncated: false });
    expect(boundedTerminalText('🪷'.repeat(10001), false)).toEqual({ text: line + '🪷', truncated: true });
  });

  it('keeps auto references out of authored draft state and sends only the preview payload', () => {
    const origin = { key: 'a', kind: 'screen', automatic: true } as const;
    const payload = { chipLabel: 'Build', label: 'Screen', text: 'a'.repeat(9998), truncated: true };
    const refs = putTerminalReference([], origin, payload, 'id')!;
    expect(refs.some(manualReference)).toBe(false);
    expect(flowerDraftReferenceContextItem(refs[0])).toEqual({ kind: 'reference_snapshot', reference_snapshot: { kind: 'terminal', label: 'Screen', text: payload.text, truncated: true } });
    const manual = { key: 'a', kind: 'selection', automatic: false } as const;
    expect(putTerminalReference(refs, manual, { ...payload, text: 'abc' }, 'second')).toBeUndefined();
    const both = putTerminalReference(refs, manual, { ...payload, text: 'ab' }, 'second')!;
    expect(both).toHaveLength(2);
    expect(both.some(manualReference)).toBe(true);
    const next = putTerminalReference(both, origin, { ...payload, text: 'fresh' }, 'third')!;
    expect(next.map(item => item.local_id)).toEqual(['id', 'second']);
    const matching = putTerminalReference([...next].reverse(), origin, { ...payload, text: 'ab' }, 'id')!;
    expect(matching.map(item => item.local_id)).toEqual(['second', 'id']);
    expect(putTerminalReference(next, manual, { ...payload, text: 'ab' }, 'fourth')).toHaveLength(2);
    expect(putTerminalReference(next, { ...manual, key: 'b' }, { ...payload, text: 'ab' }, 'fifth')).toHaveLength(3);
  });
});
