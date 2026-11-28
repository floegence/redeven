import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createFlowerTurnDisclosureStore } from './flowerTurnDisclosure';

describe('stable disclosure state', () => {
  it('settles restoration without motion and restores animation for explicit interaction', () => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('tools', 'none');
    expect(store.observe('tools', 'automatic', () => false, undefined, false)).toBe(true);
    expect(store.expanded('tools', 'automatic')).toBe(false);
    expect(store.motionEnabled('tools')).toBe(false);
    store.toggle('tools', 'automatic');
    expect(store.expanded('tools', 'automatic')).toBe(true);
    expect(store.motionEnabled('tools')).toBe(true);
    store.observe('tools', 'none', () => false, undefined, false);
    store.observe('tools', 'automatic', () => false, undefined, false);
    expect(store.manuallyExpanded('tools')).toBe(true);
    store.toggle('tools', 'automatic');
    expect(store.motionEnabled('tools')).toBe(true);
    dispose();
  }));
  it('shares a prepended group choice with the canonical anchor used after navigation', () => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('partial', 'automatic');
    store.toggle('partial', 'automatic');
    store.alias('full', 'partial');
    expect(store.manuallyExpanded('full')).toBe(true);
    store.toggle('partial', 'automatic');
    expect(store.expanded('full', 'automatic')).toBe(false);
    store.toggle('full', 'automatic');
    expect(store.expanded('partial', 'automatic')).toBe(true);
    dispose();
  }));
  it.each(['none', 'automatic'] as const)('settles the %s default once without reopening on observation', initial => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('turn', initial);
    store.observe('turn', 'automatic');
    store.observe('turn', 'none');
    store.observe('turn', 'automatic');
    expect(store.expanded('turn', 'automatic')).toBe(false);
    dispose();
  }));
  it('retains inspected work when it first completes', () => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('turn', 'none');
    store.observe('turn', 'automatic', () => true);
    expect(store.expanded('turn', 'automatic')).toBe(true);
    store.observe('turn', 'automatic', () => false);
    expect(store.expanded('turn', 'automatic')).toBe(true);
    dispose();
  }));
  it('checks reading geometry only at an untouched completion boundary', () => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    const inspected = vi.fn(() => false);
    const anchor = vi.fn();
    store.observe('turn', 'none', inspected, anchor);
    store.observe('turn', 'none', inspected, anchor);
    expect(inspected).not.toHaveBeenCalled();
    store.observe('turn', 'automatic', inspected, anchor);
    expect(inspected).toHaveBeenCalledOnce();
    expect(anchor).toHaveBeenCalledOnce();
    store.observe('turn', 'automatic', inspected, anchor);
    store.observe('historical', 'automatic', () => true);
    expect(store.expanded('historical', 'automatic')).toBe(false);
    expect(inspected).toHaveBeenCalledOnce();
    dispose();
  }));
  it.each([false, true])('preserves manual expanded=%s across completion, regrouping and navigation', expanded => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('runtime/thread/turn', 'automatic');
    if (expanded) store.toggle('runtime/thread/turn', 'automatic');
    else { store.toggle('runtime/thread/turn', 'automatic'); store.toggle('runtime/thread/turn', 'automatic'); }
    store.observe('runtime/thread/turn', 'none');
    store.observe('runtime/thread/turn', 'automatic');
    expect(store.expanded('runtime/thread/turn', 'automatic')).toBe(expanded);
    expect(store.expanded('other/thread/turn', 'automatic')).toBe(false);
    dispose();
  }));
  it('never opens a folded group through observation or inspection', () => createRoot(dispose => {
    const store = createFlowerTurnDisclosureStore();
    store.observe('tools', 'automatic');
    expect(store.expanded('tools', 'automatic')).toBe(false);
    store.observe('tools', 'automatic', () => true);
    expect(store.expanded('tools', 'automatic')).toBe(false);
    store.reveal('tools');
    expect(store.expanded('tools', 'automatic')).toBe(true);
    store.toggle('tools', 'automatic');
    store.observe('tools', 'automatic', () => true);
    expect(store.expanded('tools', 'automatic')).toBe(false);
    dispose();
  }));
});
