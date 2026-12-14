import '../index.css';
import './flower-feature.css';
import { render } from 'solid-js/web';
import { Show, createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerThreadStatusCard } from '../../../../flower_ui/src/FlowerThreadStatus';
import { DEFAULT_FLOWER_SURFACE_COPY as copy } from '../../../../flower_ui/src/copy';
import type { FlowerHistoryPage, FlowerRunningCommand } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, liveBootstrap, renderSurfaceWithAdapterProps, renderSurfaceWithFocusController, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { countIslandRows, type FlowerIslandActions } from '../../../../flower_ui/src/flowerIslandOverview';
import { FlowerHeaderIsland } from './flower/FlowerHeaderIsland';

it('hosts the same status toggle in the companion island without adding a second conversation header', async () => {
  await page.viewport(500, 740);
  const [conversation, register] = createSignal<FlowerIslandActions>();
  const frame = document.createElement('div');
  frame.setAttribute('data-floe-bottom-bar-companion', '');
  frame.className = 'flower-header-surface floe-bottom-bar-companion';
  frame.dataset.companionPhase = 'open';
  frame.style.cssText = 'width:460px;height:600px;position:relative';
  document.body.append(frame);
  const seed = thread({ title: 'Build report' });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), loadTaskFiles: vi.fn(), listThreads: async () => [seed], loadThread: async () => liveBootstrap(seed) }, {
    presentation: 'companion', companionOpen: true, registerIslandActions: register, focusThreadRequest: { request_id: 'select', thread_id: seed.thread_id },
  });
  root.style.height = '540px';
  const dispose = render(() => <FlowerHeaderIsland page="chat" rows={[]} filter="all" counts={countIslandRows([])} unreadResults={0} readings={null}
    host={element => element.append(root)} conversation={conversation()} canCompose canAsk={false} onFilter={vi.fn()} onCompose={vi.fn()} onResume={vi.fn()}
    onPage={vi.fn()} onThread={vi.fn()} triggerRef={vi.fn()} onDraftHeight={vi.fn()} />, frame);
  try {
    await waitFor(() => !!frame.querySelector('.flower-island-actions .flower-thread-status-toggle') && !!root.querySelector('.flower-message-bubble-user'));
    const toggle = frame.querySelector<HTMLButtonElement>('.flower-thread-status-toggle')!;
    expect(frame.querySelectorAll('.flower-thread-status-toggle')).toHaveLength(1);
    expect(root.querySelector('.flower-chat-header')).toBeNull();
    const bubble = root.querySelector('.flower-message-bubble-user')!;
    const top = bubble.getBoundingClientRect().top;
    expect(toggle.getBoundingClientRect().bottom).toBeLessThanOrEqual(top);
    await userEvent.click(toggle);
    await waitFor(() => !!root.querySelector('.flower-status-shortcut'));
    expect(toggle.getAttribute('aria-controls')).toBe(root.querySelector('.flower-status-panel')!.id);
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(root.querySelector('.flower-status-shortcut'));
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(toggle);
    expect(bubble.getBoundingClientRect().top).toBe(top);
  } finally { dispose(); frame.remove(); }
});

it('lets Tab leave the status button while child actions are unavailable', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const [toggle, register] = createSignal<HTMLButtonElement>();
  const dispose = render(() => <div class="flower-chat-shell">{toggle()}<button type="button" id="next-action">Next</button>
    <FlowerThreadStatusCard thread="thread" busy={false} writable copy={copy} adapter={adapter(true)} registerToggle={register} childLabel="1 child">
      <button type="button" disabled>Loading</button>
    </FlowerThreadStatusCard>
  </div>, host);
  try {
    await userEvent.click(toggle()!);
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(host.querySelector('#next-action'));
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
  } finally { dispose(); host.remove(); }
});

it('omits an empty status entry and never carries an open sheet into another thread', async () => {
  await page.viewport(390, 800);
  const first = thread({ thread_id: 'building' }), second = thread({ thread_id: 'quiet' });
  const { runtime, setFocusThreadRequest } = renderSurfaceWithFocusController({ ...adapter(true), listThreads: async () => [first, second],
    loadThread: async id => liveBootstrap(id === first.thread_id ? first : second),
    listRunningCommands: async id => id === first.thread_id ? [{ process_id: 'task', run_id: 'run', command: 'npm run build', started_at_ms: 1, latest_seq: 0 }] : [],
  }, { request_id: 'first', thread_id: first.thread_id });
  runtime.style.height = '740px';
  const toggle = () => runtime.querySelector<HTMLButtonElement>('.flower-thread-status-toggle');
  await waitFor(() => !!toggle());
  await userEvent.click(toggle()!);
  await waitFor(() => !!runtime.querySelector('.flower-status-row'));
  setFocusThreadRequest({ request_id: 'second', thread_id: second.thread_id });
  await waitFor(() => !!runtime.querySelector('[data-flower-selected-thread-id="quiet"][data-flower-selected-thread-loading="false"]'));
  expect(toggle()).toBeNull();
  expect(runtime.querySelector('.flower-status-panel')).toBeNull();
  setFocusThreadRequest({ request_id: 'return', thread_id: first.thread_id });
  await waitFor(() => !!toggle());
  expect(toggle()!.getAttribute('aria-expanded')).toBe('false');
  expect(runtime.querySelector('.flower-status-panel')).toBeNull();
});

it('keeps all terminal surfaces dark and shell tokens legible in light and dark workspaces', async () => {
  const root = document.documentElement;
  const originalClass = root.className, originalTheme = root.dataset.floeShellTheme;
  const host = document.createElement('div');
  document.body.append(host);
  const command = { process_id: 'build', run_id: 'run', command: 'pnpm --dir "$WORKSPACE" build && cp $OUTPUT dist', command_complete: true, started_at_ms: Date.now(), latest_seq: 0 };
  const surface = { ...adapter(true), listRunningCommands: async () => [command], stopRunningCommand: vi.fn() };
  const dispose = render(() => <FlowerThreadStatusCard thread="thread" busy={false} writable copy={copy} adapter={surface}/>, host);
  const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  function luminance(color: string) {
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
    const [red, green, blue, alpha] = pixel.getImageData(0, 0, 1, 1).data;
    expect(alpha, color).toBe(255);
    const linear = (value: number) => value <= 10 ? value / 3294.6 : ((value / 255 + .055) / 1.055) ** 2.4;
    return .2126 * linear(red) + .7152 * linear(green) + .0722 * linear(blue);
  }
  try {
    await userEvent.click(page.getByRole('button', { name: /pnpm --dir/ }));
    const panel = page.getByRole('dialog').element().querySelector('.flower-command-window')!;
    const elements = ['[data-floe-floating-window-titlebar]', '.flower-command-input', '.flower-command-console'].map(selector => panel.querySelector(selector)!);
    for (const mode of ['light', 'dark']) {
      root.classList.toggle('dark', mode === 'dark');
      root.dataset.floeShellTheme = `classic-${mode}`;
      for (const element of [panel, ...elements]) {
        const style = getComputedStyle(element);
        expect(luminance(style.backgroundColor), element.className).toBeLessThan(.06);
        expect((luminance(style.color) + .05) / (luminance(style.backgroundColor) + .05)).toBeGreaterThanOrEqual(4.5);
      }
      const statusText = getComputedStyle(elements[0]!.querySelector('[role="status"]')!).color;
      const stopColor = getComputedStyle(elements[0]!.querySelector('.flower-command-stop')!).color;
      expect(statusText).not.toBe(stopColor);
      expect((luminance(statusText) + .05) / (luminance(getComputedStyle(elements[0]!).backgroundColor) + .05)).toBeGreaterThanOrEqual(4.5);
      const commandLuminance = luminance(getComputedStyle(elements[1]!).backgroundColor);
      const colors = ['command', 'flag', 'string', 'operator', 'variable'].map(kind => getComputedStyle(panel.querySelector(`.flower-activity-terminal-command-token-${kind}`)!).color);
      expect(new Set(colors).size).toBe(colors.length);
      for (const color of colors) expect((luminance(color) + .05) / (commandLuminance + .05)).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    dispose(); host.remove(); root.className = originalClass;
    if (originalTheme === undefined) delete root.dataset.floeShellTheme;
    else root.dataset.floeShellTheme = originalTheme;
  }
});

it('wraps the command preview and shows selectable, copyable source independently of live output', async () => {
  const invocation = 'pnpm --filter @workspace/environment-dashboard exec vite build \\\n  --config ./packages/environment-dashboard/config/vite.production.ts \\\n  --outDir "./artifacts/release/workbench/web/environment-dashboard/static-assets"';
  const host = document.createElement('div');
  document.body.append(host);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const detail = { process_id: 'pty', status: 'running', command: invocation, output: 'vite building for production…\ntransforming modules…', first_seq: 1, last_seq: 1, latest_seq: 1, has_more: false };
  const readTerminalProcess = vi.fn(async () => detail);
  const surface = { ...adapter(true), readTerminalProcess, stopRunningCommand: vi.fn(), listRunningCommands: async () => [{ process_id: 'pty', run_id: 'run', command: invocation, command_complete: true, started_at_ms: Date.now(), latest_seq: 1 }] };
  const dispose = render(() => <FlowerThreadStatusCard thread="thread" busy={false} writable adapter={surface} copy={copy}/>, host);
  try {
    for (const width of [1000, 360]) {
      await page.viewport(width, 740);
      const row = page.getByRole('button', { name: /pnpm --filter/ });
      await expect.element(row).toBeVisible();
      const preview = row.element().querySelector('span')!;
      expect(preview.clientHeight).toBeCloseTo(2 * parseFloat(getComputedStyle(preview).lineHeight), 0);
      await userEvent.click(row);
      const terminal = page.getByRole('dialog');
      const source = terminal.element().querySelector('pre code');
      expect(source?.textContent).toBe(invocation);
      const reader = source!.closest('pre')!;
      expect(reader.clientWidth).toBeGreaterThan(0);
      expect(reader.scrollWidth).toBeLessThanOrEqual(reader.clientWidth + 1);
      expect(getComputedStyle(reader).whiteSpace).toBe('pre-wrap');
      expect(getComputedStyle(reader).userSelect).toBe('text');
      reader.scrollTop = reader.scrollHeight;
      const end = document.createRange();
      end.selectNodeContents(source!);
      const lastLine = Array.from(end.getClientRects()).at(-1)!;
      expect(lastLine.bottom).toBeLessThanOrEqual(reader.getBoundingClientRect().bottom + 1);
      expect(lastLine.right).toBeLessThanOrEqual(reader.getBoundingClientRect().right + 1);
      await expect.element(terminal.getByRole('region', { name: copy.chat.terminalOutputLabel })).toHaveTextContent('transforming modules…');
      const header = terminal.element().querySelector('[data-floe-floating-window-titlebar]')!;
      const stop = terminal.getByRole('button', { name: copy.chat.toolActivityTerminateCommand }).element();
      expect(header.contains(stop)).toBe(true);
      expect(header.querySelector('[role="status"]')?.textContent).toBe(copy.chat.toolStatuses.running);
      expect(stop.textContent?.trim()).toBe('');
      expect(stop.querySelector('svg')).toBeTruthy();
      const swatch = document.createElement('canvas').getContext('2d')!;
      swatch.fillStyle = getComputedStyle(stop).color;
      swatch.fillRect(0, 0, 1, 1);
      const [red, green, blue] = swatch.getImageData(0, 0, 1, 1).data;
      expect(red).toBeGreaterThan(Math.max(green, blue) + 50);
      expect(stop.getBoundingClientRect().right).toBeLessThanOrEqual(terminal.getByRole('button', { name: copy.computer.close }).element().getBoundingClientRect().left);
      expect(terminal.getByRole('region').element().getBoundingClientRect().bottom).toBeCloseTo(terminal.element().querySelector('[data-floe-floating-window-content]')!.getBoundingClientRect().bottom, 0);
      reader.scrollTop = 0;
      await page.screenshot({ element: terminal.element(), path: `__screenshots__/thread-status/full-command-${width}.png` });
      await userEvent.click(terminal.getByRole('button', { name: copy.chat.copyCommand }));
      expect(write).toHaveBeenLastCalledWith(invocation);
      await expect.element(terminal.getByRole('button', { name: copy.chat.commandCopied })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(terminal).not.toBeInTheDocument();
    }
  } finally { write.mockRestore(); dispose(); host.remove(); await page.viewport(1000, 740); }
});

it('reads the exact selected command even before the process produces any output', async () => {
  const full = `printf '%s' '${'argument'.repeat(1200)}'`;
  const command = { process_id: 'quiet', run_id: 'run', command: full.slice(0, 7997) + '...', command_complete: false, started_at_ms: Date.now(), latest_seq: 0 };
  const detail = { process_id: 'quiet', command: full, status: 'running', output: '', first_seq: 0, last_seq: 0, latest_seq: 0, has_more: false };
  const pending = deferred<typeof detail>();
  const readTerminalProcess = vi.fn(async () => command.latest_seq === 0 ? pending.promise : { ...detail, first_seq: 1, last_seq: 1, latest_seq: 1, output: 'building\n'.repeat(200) });
  const [busy, setBusy] = createSignal(false);
  const surface = { ...adapter(true), readTerminalProcess, listRunningCommands: async () => [{ ...command }] };
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => <FlowerThreadStatusCard thread="parent" adapter={surface} copy={copy} writable={false} busy={busy()}/>, host);
  try {
    await userEvent.click(page.getByRole('button', { name: /printf/ }));
    const terminal = page.getByRole('dialog');
    expect(readTerminalProcess).toHaveBeenCalledExactlyOnceWith({ thread_id: 'parent', run_id: 'run', process_id: 'quiet', after_seq: 0 }, expect.any(AbortSignal));
    expect(terminal.getByRole('button', { name: copy.chat.copyCommand }).element()).toBeDisabled();
    pending.resolve(detail);
    await expect.poll(() => terminal.element().querySelector('pre code')?.textContent).toBe(full);
    await expect.element(terminal.getByRole('button', { name: copy.chat.copyCommand })).toBeEnabled();
    const reader = terminal.getByRole('group', { name: copy.chat.toolApprovalCommand }).element();
    expect(reader.scrollWidth).toBeLessThanOrEqual(reader.clientWidth + 1);
    reader.scrollTop = 80;
    expect(reader.scrollTop).toBe(80);
    command.latest_seq = 1;
    setBusy(true);
    await expect.element(terminal.getByRole('region')).toHaveTextContent('building');
    expect(reader.scrollTop).toBe(80);
    reader.scrollTop = reader.scrollHeight;
    const tail = document.createRange();
    const lastToken = reader.querySelector('code')!.lastChild!;
    const text = lastToken.lastChild ?? lastToken;
    tail.setStart(text, text.textContent!.length - 1);
    tail.setEnd(text, text.textContent!.length);
    expect(tail.getBoundingClientRect().bottom).toBeLessThanOrEqual(reader.getBoundingClientRect().bottom + 1);
  } finally { dispose(); host.remove(); }
});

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

it('moves neighboring content continuously as commands arrive, finish and return during exit', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const [busy, setBusy] = createSignal(false);
  let inventory: FlowerRunningCommand[] = [];
  const update = async (...names: string[]) => {
    inventory = names.map(command => ({ command, process_id: command, run_id: 'run', started_at_ms: 100, latest_seq: 0 }));
    setBusy(previous => !previous);
    await Promise.resolve();
  };
  const surface = { ...adapter(true), listRunningCommands: async () => inventory };
  const dispose = render(() => <FlowerThreadStatusCard thread="parent" adapter={surface} copy={copy} writable busy={busy()}>
    <button class="flower-status-shortcut">Files</button>
  </FlowerThreadStatusCard>, host);
  const files = host.querySelector('button.flower-status-shortcut')!;
  const card = host.querySelector<HTMLElement>('.flower-status-card')!;
  const top = () => files.getBoundingClientRect().top - card.getBoundingClientRect().top;
  const button = (name: string) => card.querySelector<HTMLButtonElement>(`button[title="${name}"]`);
  const midway = async () => {
    const animations = await vi.waitFor(() => {
      const active = card.getAnimations({ subtree: true });
      expect(active.length).toBeGreaterThan(0);
      return active;
    }, { interval: 5 });
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
    }
    return () => animations.forEach(animation => animation.finish());
  };
  const media = commands as unknown as { emulateMediaPreferences: (options: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  try {
    await expect.poll(() => getComputedStyle(host.querySelector('.flower-status-panel')!).opacity).toBe('1');
    const empty = top();
    await update('alpha');
    const finishArrival = await midway();
    const firstArrival = top();
    expect(firstArrival).toBeGreaterThan(empty);
    finishArrival();
    await expect.poll(() => top()).toBeGreaterThan(firstArrival);
    const first = top();
    const alpha = button('alpha')!;
    alpha.focus();
    await update('alpha', 'beta');
    const finishSecond = await midway();
    const secondArrival = top();
    expect(secondArrival).toBeGreaterThan(first);
    finishSecond();
    await expect.poll(() => top()).toBeGreaterThan(secondArrival);
    expect(document.activeElement).toBe(alpha);
    const full = top();
    await update('beta');
    await midway();
    expect(alpha.closest('[inert]')).toBeTruthy();
    const leaving = top();
    expect(leaving).toBeGreaterThan(first);
    expect(leaving).toBeLessThan(full);
    await update('alpha', 'beta');
    expect(button('alpha')).toBe(alpha);
    expect(top()).toBeCloseTo(leaving, 0);
    await expect.poll(top).toBeCloseTo(full, 1);
    await update();
    const finishExit = await midway();
    expect(top()).toBeGreaterThan(empty);
    expect(top()).toBeLessThan(full);
    finishExit();
    await expect.poll(top).toBeCloseTo(empty, 1);
    expect(button('alpha')).toBeNull();
    expect(button('beta')).toBeNull();
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    await Promise.all([
      new Promise<void>(resolve => preference.addEventListener('change', () => resolve(), { once: true })),
      media.emulateMediaPreferences({ reducedMotion: 'reduce' }),
    ]);
    await update('beta');
    expect(top()).toBeCloseTo(first, 1);
    expect(card.getAnimations({ subtree: true })).toHaveLength(0);
    await update();
    expect(top()).toBeCloseTo(empty, 1);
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
  const readTerminalProcess = vi.fn(async () => ({ process_id:'pty-1', status:commands.length ? 'running' : 'exited', exit_code: commands.length ? undefined : 143, output:'ready on port 5173', first_seq:1, last_seq:1, latest_seq:1, has_more:false }));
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
    const terminal = page.getByRole('dialog', { name: copy.chat.toolApprovalCommand });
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
    await expect.element(terminal.getByText(copy.threadStatus.confirm)).toBeVisible();
    await userEvent.click(page.getByRole('button',{name:'Cancel',exact:true}));
    expect(stopRunningCommand).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(stop.element());
    await userEvent.keyboard('{Enter}');
    await expect.element(terminal.getByRole('button', { name: copy.taskFiles.cancel })).toHaveFocus();
    await userEvent.keyboard('{Tab}{Enter}');
    expect(stopRunningCommand).toHaveBeenCalledExactlyOnceWith('first','prior-run','pty-1');
    await expect.element(command).not.toBeInTheDocument();
    await expect.element(terminal.getByText(copy.chat.terminalExitCodeLabel(143))).toBeVisible();
    expect(stop.query()).toBeNull();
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
    const terminal = page.getByRole('dialog', { name: copy.chat.toolApprovalCommand });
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
