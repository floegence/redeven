import { describe, expect, it } from 'vitest';
import { historicalToolName } from './historicalToolName';

describe('historical tool presentation lookup', () => {
  it('maps exact released names without touching canonical names or object properties', () => {
    expect(historicalToolName('terminal_exec')).toBe('command_run');
    expect(historicalToolName('floeterm_send_input')).toBe('shared_terminal_send_input');
    expect(historicalToolName('terminal.exec')).toBe('command_run');
    expect(historicalToolName('terminal_create_session')).toBe('shared_terminal_create');
    expect(historicalToolName('terminal_observe')).toBe('shared_terminal_observe_screen');
    expect(historicalToolName('terminal_input')).toBe('shared_terminal_send_input');
    expect(historicalToolName('threads.read')).toBe('thread_read');
    for (const name of ['command_run', 'constructor', '__proto__', 'browser.navigate()']) {
      expect(historicalToolName(name)).toBe(name);
    }
  });
});
