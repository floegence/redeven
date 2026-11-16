// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { activityBuiltinPinsStorageKey, loadActivityBuiltinPins, saveActivityBuiltinPins } from './activityBuiltinPins';

afterEach(() => window.localStorage.clear());

it('starts folded and persists only explicit pins in the current environment', () => {
  const first = activityBuiltinPinsStorageKey('one');
  const second = activityBuiltinPinsStorageKey('two');
  expect(loadActivityBuiltinPins(first)).toEqual([]);
  saveActivityBuiltinPins(first, ['containers', 'codespaces', 'containers']);
  expect(loadActivityBuiltinPins(first)).toEqual(['codespaces', 'containers']);
  expect(loadActivityBuiltinPins(second)).toEqual([]);
  saveActivityBuiltinPins(first, []);
  expect(loadActivityBuiltinPins(first)).toEqual([]);
});

it('rejects unknown versions and invalid entries without rewriting stored data', () => {
  const key = activityBuiltinPinsStorageKey('one');
  for (const value of [null, 4, { version: 2, pages: ['codespaces'] }, { version: 1, pages: 'codespaces' }]) {
    window.localStorage.setItem(key, JSON.stringify(value));
    expect(loadActivityBuiltinPins(key)).toEqual([]);
    expect(window.localStorage.getItem(key)).toBe(JSON.stringify(value));
  }
  window.localStorage.setItem(key, JSON.stringify({ version: 1, pages: ['tessiven', 'unknown', 7, 'tessiven'] }));
  expect(loadActivityBuiltinPins(key)).toEqual(['tessiven']);
});
