import { describe, expect, it, vi } from 'vitest';
import { createActivityReadQueue } from './activityReadQueue';

const tick = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
describe('activity read scheduling', () => {
  it('shares identical reads but lets each disclosure cancel independently', async () => {
    const queue = createActivityReadQueue();
    let finish!: (value: string) => void;
    const transport = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const one = new AbortController(); const two = new AbortController();
    const first = queue.run('same', one.signal, transport);
    const second = queue.run('same', two.signal, transport);
    one.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(transport).toHaveBeenCalledTimes(1);
    finish('complete');
    await expect(second).resolves.toBe('complete');
    await tick(); expect(queue.active).toBe(0); expect(queue.pending).toBe(0);
  });
  it('shares physical slots across endpoints but isolates results even for matching keys', async () => {
    const queue = createActivityReadQueue();
    const left = queue.scoped(), right = queue.scoped();
    const signal = new AbortController().signal;
    const starts: string[] = [];
    const load = (owner: string) => async () => { starts.push(owner); return owner; };
    const mainRead = queue.run('same', signal, load('main'));
    const leftRead = left.run('same', signal, load('left'));
    const rightRead = right.run('same', signal, load('right'));
    const duplicate = left.run('same', signal, load('duplicate'));
    expect(starts).toEqual(['main', 'left']);
    expect(queue.active).toBe(2);
    await expect(Promise.all([mainRead, leftRead, rightRead, duplicate])).resolves.toEqual(['main', 'left', 'right', 'left']);
    expect(starts).toEqual(['main', 'left', 'right']);
  });
  it('bounds in-flight IO even when cancelled transports ignore their signals', async () => {
    const queue = createActivityReadQueue();
    const completions: Array<() => void> = [];
    const transport = vi.fn(() => new Promise<void>(resolve => completions.push(resolve)));
    const controllers = Array.from({ length: 5 }, () => new AbortController());
    const reads = controllers.map((controller, index) => queue.run(String(index), controller.signal, transport).catch(error => error));
    expect(transport).toHaveBeenCalledTimes(2);
    controllers[0].abort(); controllers[1].abort(); controllers[2].abort();
    expect(transport).toHaveBeenCalledTimes(2);
    completions.shift()!(); await tick();
    expect(transport).toHaveBeenCalledTimes(3);
    expect(queue.active).toBe(2);
    completions.shift()!(); await tick();
    expect(transport).toHaveBeenCalledTimes(4);
    completions.splice(0).forEach(finish => finish());
    await Promise.all(reads); await tick();
    expect(queue.active).toBe(0); expect(queue.pending).toBe(0);
  });
  it('keeps a reopened owner when an older cancelled request finishes', async () => {
    const queue = createActivityReadQueue(); const owner = new AbortController();
    let firstFinish!: () => void; let secondFinish!: () => void;
    const first = queue.run('same', owner.signal, () => new Promise<void>(resolve => { firstFinish = resolve; })).catch(error => error);
    owner.abort();
    const second = queue.run('same', new AbortController().signal, () => new Promise<void>(resolve => { secondFinish = resolve; }));
    firstFinish(); await tick();
    expect(queue.pending).toBe(1);
    secondFinish(); await Promise.all([first, second]); await tick();
    expect(queue.pending).toBe(0);
  });
});

it('prioritizes explicit details and promotes shared queued reads', async () => {
  const queue = createActivityReadQueue();
  const starts: string[] = [];
  const finishes: (() => void)[] = [];
  const signal = new AbortController().signal;
  const start = (key: string) => () => {
    starts.push(key);
    return new Promise<void>(resolve => finishes.push(resolve));
  };
  const running = [queue.run('one', signal, start('one')), queue.run('two', signal, start('two'))];
  const background = queue.run('background', signal, start('background'), 'background');
  const promoted = queue.run('promoted', signal, start('promoted'), 'background');
  const visible = queue.run('visible', signal, start('visible'), 'visible');
  const explicit = queue.run('promoted', signal, start('duplicate'), 'interactive');
  finishes.shift()!(); await tick();
  expect(starts).toEqual(['one', 'two', 'promoted']);
  finishes.shift()!(); await tick();
  expect(starts).toEqual(['one', 'two', 'promoted', 'visible']);
  finishes.shift()!(); await tick();
  expect(starts.at(-1)).toBe('background');
  finishes.splice(0).forEach(finish => finish());
  await Promise.all([...running, background, promoted, visible, explicit]);
});
