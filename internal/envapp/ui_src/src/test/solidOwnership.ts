import { expect, onTestFinished, vi } from 'vitest';

// Record the creating stack even when the suite clears mocks during teardown.
export function watchSolidOwnership() {
  const warnings: Error[] = [];
  const warn = console.warn;
  const spy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
    warn(...args);
    if (String(args[0]).includes('created outside a `createRoot`')) warnings.push(new Error(String(args[0])));
  });
  onTestFinished(() => {
    spy.mockRestore();
    expect(warnings.map(warning => warning.stack)).toEqual([]);
  });
}
