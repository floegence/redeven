import { createComputed, createRoot, getListener } from 'solid-js';
import { createStore } from 'solid-js/store';
import { expect, it } from 'vitest';
import type { FlowerChatMessage } from '../contracts/flowerSurfaceContracts';
import { flowerInputHistoryEntries, flowerLatestUserMessageID } from './flowerInputHistory';

it('bounds edit eligibility subscriptions across 2400 retained assistant messages', () => createRoot(dispose => {
  try {
    const [state, set] = createStore({ messages: [
      { id: 'user', turn_id: 'turn', role: 'user', content: 'Prompt', status: 'complete', created_at_ms: 1 },
      ...Array.from({ length: 2400 }, (_, index) => ({ id: 'assistant-' + index, turn_id: 'turn', role: 'assistant', content: 'Retained', status: 'complete', created_at_ms: 2 })),
    ] as { -readonly [K in keyof FlowerChatMessage]: FlowerChatMessage[K] }[] });
    let sources = 0, runs = 0;
    let latest: string | undefined;
    createComputed(() => {
      runs++;
      latest = flowerLatestUserMessageID(state.messages);
      sources = (getListener() as unknown as { sources: unknown[] }).sources.length;
    });
    expect(latest).toBe('user');
    expect(sources).toBeLessThanOrEqual(4);
    for (let index = 1; index <= 100; index++) set('messages', index, 'content', 'Updated');
    expect(runs).toBe(1);
    set('messages', 0, 'id', 'admitted-user');
    expect(latest).toBe('admitted-user');
    set('messages', [...state.messages, { id: 'next-user', turn_id: 'next', role: 'user', content: 'Next prompt', status: 'complete', created_at_ms: 3 }]);
    expect(latest).toBe('next-user');
    expect(sources).toBeLessThanOrEqual(4);
    set('messages', state.messages.filter(message => message.role !== 'user'));
    expect(latest).toBeUndefined();
    expect(sources).toBeLessThanOrEqual(4);
    set('messages', []);
    expect(latest).toBeUndefined();
  } finally { dispose(); }
}));

it('subscribes to canonical user content without observing streaming assistant fields', () => createRoot(dispose => {
  try {
    const [state, set] = createStore({ messages: [
      { id: 'user', turn_id: 'turn', role: 'user', content: 'Original', status: 'complete', created_at_ms: 1 },
      { id: 'assistant', turn_id: 'turn', role: 'assistant', content: '', status: 'streaming', created_at_ms: 2 },
    ] as { -readonly [K in keyof FlowerChatMessage]: FlowerChatMessage[K] }[] });
    let runs = 0; let result: ReturnType<typeof flowerInputHistoryEntries> = [];
    createComputed(() => { runs++; result = flowerInputHistoryEntries(state.messages); });
    for (let i = 0; i < 100; i++) set('messages', 1, 'content', 'output '.repeat(i));
    expect(runs).toBe(1);
    expect(result).toEqual([{ id: 'user', text: 'Original' }]);
    set('messages', 0, 'content', 'Hydrated user message');
    expect(runs).toBe(2);
    expect(result).toEqual([{ id: 'user', text: 'Hydrated user message' }]);
    set('messages', 0, 'status', 'sending');
    expect(result).toEqual([]);
  } finally { dispose(); }
}));
