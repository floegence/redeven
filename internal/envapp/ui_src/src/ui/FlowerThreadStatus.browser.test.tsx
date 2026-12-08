import '../index.css';
import './flower-feature.css';
import { render } from 'solid-js/web';
import { Show, createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerThreadStatusCard } from '../../../../flower_ui/src/FlowerThreadStatus';
import { DEFAULT_FLOWER_SURFACE_COPY as copy } from '../../../../flower_ui/src/copy';
import type { FlowerHistoryPage, FlowerRunningCommand } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred } from './FlowerSurface.navigation.testHarness';

it('keeps the toggle anchored while its panel fades, reverses and respects reduced motion', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => <FlowerThreadStatusCard thread="thread" busy={false} writable={false} copy={copy} adapter={adapter()}>
    <button class="flower-status-shortcut">Conversation files</button>
  </FlowerThreadStatusCard>, host);
  const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  const panel = () => host.querySelector<HTMLElement>('.flower-status-panel');
  const toggle = host.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
  try {
    await expect.poll(() => panel() && getComputedStyle(panel()!).opacity).toBe('1');
    expect(parseFloat(getComputedStyle(host.querySelector('.flower-status-shortcut')!).fontSize)).toBeLessThan(13);
    const position = toggle.getBoundingClientRect().toJSON();
    toggle.click();
    const exiting = panel()!;
    expect(exiting.inert).toBe(true);
    const fade = exiting.getAnimations().find(animation => (animation as CSSTransition).transitionProperty === 'opacity')!;
    fade.pause();
    fade.currentTime = Number(fade.effect!.getTiming().duration) / 2;
    const halfway = Number(getComputedStyle(exiting).opacity);
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(1);
    toggle.click();
    expect(panel()).toBe(exiting);
    expect(panel()!.inert).toBe(false);
    await expect.poll(() => getComputedStyle(exiting).opacity).toBe('1');
    expect(toggle.getBoundingClientRect().toJSON()).toEqual(position);
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    toggle.click();
    await expect.poll(panel).toBeNull();
    toggle.click();
    expect(panel()!.getAnimations()).toHaveLength(0);
    expect(toggle).toBe(document.activeElement);
  } finally {
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    dispose(); host.remove();
  }
});

it('keeps yielded commands visible after reply and binds details and stop to the selected thread', async () => {
  await page.viewport(1000, 740);
  const host = document.createElement('div');
  document.body.append(host);
  const [thread, setThread] = createSignal('first');
  let commands: FlowerRunningCommand[] = [{ command: 'pnpm dev', run_id: 'prior-run', process_id: 'pty-1', started_at_ms: Date.now()-6000, latest_seq: 1 }];
  const listRunningCommands = vi.fn(async (id: string) => id === 'first' ? commands : []);
  const stopRunningCommand = vi.fn(async () => { commands = []; });
  const readTerminalProcess = vi.fn(async () => ({ process_id:'pty-1', status:'running', output:'ready on port 5173', first_seq:1, last_seq:1, latest_seq:1, has_more:false }));
  const loadHistoryPage = vi.fn(async (id: string): Promise<FlowerHistoryPage> => ({thread_id:id, leaf_id:'leaf', has_before:false, has_after:false, items:[{id:'msg',kind:'user',ordinal:1,references:[{reference_id:'ref',kind:'text',label:id+'-notes',text:'retained excerpt'}]}]}));
  const surface = {...adapter(true), listRunningCommands, stopRunningCommand, readTerminalProcess, loadHistoryPage};
  const dispose = render(() => <Show when={thread()} keyed>{id => <FlowerThreadStatusCard thread={id} adapter={surface} copy={copy} writable busy={false}/>}</Show>,host);
  try {
    const trigger = page.getByRole('button',{name:/Conversation status/});
    await expect.element(page.getByRole('button',{name:/pnpm dev/})).toBeVisible();
    expect(loadHistoryPage).not.toHaveBeenCalled();
    await userEvent.click(trigger);
    await expect.element(trigger).toHaveTextContent('1');
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    expect(page.getByRole('button', { name: copy.chat.history.label }).query()).toBeNull();
    expect(readTerminalProcess).not.toHaveBeenCalled();
    const command = page.getByRole('button',{name:/pnpm dev/});
    const card = host.querySelector<HTMLElement>('.flower-status-panel')!;
    const height = card.getBoundingClientRect().height;
    await userEvent.click(command);
    const terminal = page.getByRole('dialog', { name: 'pnpm dev' });
    await expect.element(terminal.getByText('ready on port 5173')).toBeVisible();
    expect(card.contains(terminal.element())).toBe(false);
    expect(card.getBoundingClientRect().height).toBe(height);
    await page.screenshot({ element: terminal.element(), path: '__screenshots__/thread-status/command-window.png' });
    await userEvent.keyboard('{Escape}');
    await expect.element(terminal).not.toBeInTheDocument();
    expect(document.activeElement).toBe(command.element());
    expect(stopRunningCommand).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    await expect.element(terminal.getByText('ready on port 5173')).toBeVisible();
    expect(readTerminalProcess).toHaveBeenCalledWith({thread_id:'first',run_id:'prior-run',process_id:'pty-1',after_seq:0},expect.any(AbortSignal));
    const stop = terminal.getByRole('button', { name: copy.chat.toolActivityTerminateCommand, exact: true });
    await userEvent.click(stop);
    await userEvent.click(page.getByRole('button',{name:'Cancel',exact:true}));
    expect(stopRunningCommand).not.toHaveBeenCalled();
    await userEvent.click(stop); await userEvent.click(stop);
    expect(stopRunningCommand).toHaveBeenCalledExactlyOnceWith('first','prior-run','pty-1');
    await expect.element(command).not.toBeInTheDocument();
    await expect.element(terminal.getByText('ready on port 5173')).toBeVisible();
    setThread('second');
    await expect.element(terminal).not.toBeInTheDocument();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(loadHistoryPage).not.toHaveBeenCalled();
    expect(listRunningCommands).toHaveBeenCalledWith('second', expect.any(AbortSignal));
  } finally { dispose(); host.remove(); }
});

it('aborts the previous reader when switching commands and follows ordered output pages', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const commands = ['alpha', 'beta'].map((command, index) => ({ command, run_id: `run-${command}`, process_id: command, started_at_ms: Date.now(), latest_seq: index+1 }));
  const frame = (process_id: string, seq: number, output: string, has_more = false) => ({ process_id, output, first_seq: seq, last_seq: seq, latest_seq: 2, has_more, status: 'running' });
  const pending = deferred<ReturnType<typeof frame>>();
  const readTerminalProcess = vi.fn<NonNullable<ReturnType<typeof adapter>['readTerminalProcess']>>(async request => {
    if (request.process_id === 'alpha') return pending.promise;
    return request.after_seq === 0 ? frame('beta', 1, 'first line\n', true) : frame('beta', 2, 'second line');
  });
  const surface = { ...adapter(true), listRunningCommands: async () => commands, readTerminalProcess };
  const dispose = render(() => <FlowerThreadStatusCard thread="parent" adapter={surface} copy={copy} writable={false} busy={false}/>, host);
  try {
    await userEvent.click(page.getByRole('button', { name: /alpha/ }));
    await expect.poll(() => readTerminalProcess.mock.calls.length).toBe(1);
    const signal = readTerminalProcess.mock.calls[0]![1]!;
    await userEvent.click(page.getByRole('button', { name: /beta/ }));
    const terminal = page.getByRole('dialog', { name: 'beta' });
    await expect.element(terminal.getByRole('region')).toHaveTextContent('first line second line');
    expect(signal.aborted).toBe(true);
    pending.resolve(frame('alpha', 1, 'previous output'));
    expect(readTerminalProcess.mock.calls.map(([request]) => [request.run_id, request.after_seq])).toEqual([['run-alpha', 0], ['run-beta', 0], ['run-beta', 1]]);
    expect(terminal.getByText('previous output').query()).toBeNull();
    expect(terminal.getByRole('button', { name: copy.chat.toolActivityTerminateCommand }).query()).toBeNull();
    await userEvent.click(terminal.getByRole('button', { name: copy.computer.close }));
    await expect.element(terminal).not.toBeInTheDocument();
  } finally { dispose(); host.remove(); }
});
