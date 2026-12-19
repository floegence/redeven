import { describe, expect, it } from 'vitest';
import { historicalToolName } from './historicalToolName';

describe('historical tool presentation lookup', () => {
  it('maps exact released names without touching canonical names or object properties', () => {
    expect(historicalToolName('terminal.exec')).toBe('terminal_exec');
    expect(historicalToolName('terminal_create_session')).toBe('floeterm_create_session');
    expect(historicalToolName('terminal_observe')).toBe('floeterm_observe_screen');
    expect(historicalToolName('terminal_input')).toBe('floeterm_send_input');
    expect(historicalToolName('threads.read')).toBe('thread_read');
    for (const name of ['terminal_exec', 'constructor', '__proto__', 'browser.navigate()']) {
      expect(historicalToolName(name)).toBe(name);
    }
  });
});
