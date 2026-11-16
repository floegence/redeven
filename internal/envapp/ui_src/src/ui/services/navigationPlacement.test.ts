// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { saveActivityBuiltinPins, activityBuiltinPinsStorageKey } from './activityBuiltinPins';
import {
  loadNavigationPlacements,
  saveNavigationPlacements,
  setBarOrder,
  setBarPinned,
  orderBarItems,
  navigationPlacementStorageKey,
} from './navigationPlacement';
afterEach(() => window.localStorage.clear());
it('migrates existing secondary pins and keeps placements and environments independent', () => {
  saveActivityBuiltinPins(activityBuiltinPinsStorageKey('one'), ['codespaces']);
  const current = loadNavigationPlacements('one');
  expect(current.activity.hidden).toEqual(['tessiven', 'containers']);
  expect(current.workbench.hidden).toEqual([]);
  const next = {
    ...current,
    activity: setBarPinned(current.activity, 'files', false),
  };
  saveNavigationPlacements('one', next);
  expect(loadNavigationPlacements('one')).toEqual(next);
  expect(loadNavigationPlacements('two').activity.hidden).toEqual(['codespaces', 'tessiven', 'containers']);
  expect(loadNavigationPlacements('one').workbench.hidden).toEqual([]);
});
it('retains unavailable entries and mixed plugin positions across reorder, unpin and repin', () => {
  const original = {
    order: ['files', 'unavailable', 'plugin:weather', 'terminal'],
    hidden: ['files'],
  };
  const next = setBarOrder(original, ['terminal', 'plugin:weather']);
  expect(next.order).toEqual(['files', 'unavailable', 'terminal', 'plugin:weather']);
  expect(setBarPinned(next, 'files', true)).toEqual({ ...next, hidden: [] });
  expect(
    orderBarItems([{ id: 'plugin:weather' }, { id: 'new' }, { id: 'terminal' }, { id: 'files' }], next.order).map(
      (item) => item.id,
    ),
  ).toEqual(['files', 'terminal', 'plugin:weather', 'new']);
});
it('normalizes corrupt records and leaves unsupported records untouched while reading', () => {
  const key = navigationPlacementStorageKey('one');
  const unknown = JSON.stringify({
    version: 9,
    activity: { hidden: ['files'] },
  });
  window.localStorage.setItem(key, unknown);
  loadNavigationPlacements('one');
  expect(window.localStorage.getItem(key)).toBe(unknown);
  window.localStorage.setItem(
    key,
    JSON.stringify({
      version: 1,
      activity: {
        hidden: ['files', 'files', 1],
        order: ['terminal', '', 'terminal'],
      },
    }),
  );
  expect(loadNavigationPlacements('one')).toEqual({
    activity: { hidden: ['files'], order: ['terminal'] },
    workbench: { hidden: [], order: [] },
  });
});
