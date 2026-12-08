import { render } from 'solid-js/web';
import { Show, createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerThreadStatusCard } from '../../../../flower_ui/src/FlowerThreadStatus';
import { DEFAULT_FLOWER_SURFACE_COPY as copy } from '../../../../flower_ui/src/copy';
import type { FlowerHistoryPage, FlowerRunningCommand } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter } from './FlowerSurface.navigation.testHarness';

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

it('reads a confirmed file diff on disclosure and pages older references from the same thread', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const change = { id: 'edit', run_id: 'run', turn_id: 'turn', kind: 'tool', ordinal: 8,
    activity: { status: 'success' }, activity_summary: { renderer: 'patch', fields: [{ path:'/payload/mutations',kind:'array',count:1 }], values: {
      '/payload/mutations/0/display_name':'SummaryRow.tsx', '/payload/additions':18, '/payload/deletions':6,
    } } } as const;
  const loadHistoryPage = vi.fn(async (_id: string, input: {anchor_id: string}): Promise<FlowerHistoryPage> => ({
    thread_id:'thread',leaf_id:'leaf',first_item_id:input.anchor_id ? 'ref' : 'edit',has_after:false,has_before:!input.anchor_id,
    items:input.anchor_id ? [{ kind:'user',ordinal:1,id:'ref',references:[{reference_id:'note',kind:'text',label:'Design notes',text:'Original excerpt'}] }] : [change],
  }));
  const loadActivityValue = vi.fn(async () => ({ thread_id:'thread',turn_id:'turn',run_id:'run',item_id:'edit',path:'/payload/mutations/0',value:{unified_diff:'-before\n+after'} }));
  const reveal = vi.fn();
  const dispose = render(() => <FlowerThreadStatusCard thread="thread" busy={false} writable={false} copy={copy} adapter={{...adapter(true), loadHistoryPage, loadActivityValue}} reveal={reveal}/>,host);
  try {
    await expect.element(page.getByRole('button',{name:copy.threadStatus.title})).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(page.getByRole('button',{name:copy.chat.history.label}));
    const row = page.getByRole('button',{name:/SummaryRow.tsx/});
    await expect.element(row).toHaveTextContent('SummaryRow.tsx+18−6');
    expect(loadActivityValue).not.toHaveBeenCalled();
    await userEvent.click(row);
    await expect.element(page.getByText('+after',{exact:true})).toBeVisible();
    await userEvent.click(page.getByRole('button',{name:copy.threadStatus.earlier}));
    expect(loadHistoryPage.mock.calls.at(-1)?.[1]).toMatchObject({ancestor_leaf_id:'leaf',anchor_id:'edit'});
    await userEvent.click(page.getByText('Design notes'));
    await expect.element(page.getByText('Original excerpt')).toBeVisible();
    await userEvent.click(page.getByRole('button',{name:copy.taskFiles.source}));
    expect(reveal).toHaveBeenCalledExactlyOnceWith('ref');
  } finally { dispose(); host.remove(); }
});

it('keeps yielded commands visible after reply and binds details and stop to the selected thread', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const [thread, setThread] = createSignal('first');
  let commands: FlowerRunningCommand[] = [{ command: 'pnpm dev', run_id: 'prior-run', process_id: 'pty-1', started_at_ms: Date.now()-6000, latest_seq: 1 }];
  const listRunningCommands = vi.fn(async (id: string) => id === 'first' ? commands : []);
  const stopRunningCommand = vi.fn(async () => { commands = []; });
  const readTerminalProcess = vi.fn(async () => ({ process_id:'pty-1', status:'running', output:'ready on port 5173', first_seq:1, last_seq:1, latest_seq:1, has_more:false }));
  const loadHistoryPage = vi.fn(async (id: string): Promise<FlowerHistoryPage> => ({thread_id:id, leaf_id:'leaf', has_before:false, has_after:false, items:[{id:'msg',kind:'user',ordinal:1,references:[{reference_id:'ref',kind:'text',label:id+'-notes',text:'retained excerpt'}]}]}));
  const surface = {...adapter(true), listRunningCommands, stopRunningCommand, readTerminalProcess, loadHistoryPage};
  const dispose = render(() => <Show when={thread()} keyed>{id => <FlowerThreadStatusCard thread={id} adapter={surface} copy={copy} writable busy={false} reveal={vi.fn()}/>}</Show>,host);
  try {
    const trigger = page.getByRole('button',{name:/Conversation status/});
    await expect.element(page.getByRole('button',{name:/pnpm dev/})).toBeVisible();
    expect(loadHistoryPage).not.toHaveBeenCalled();
    await userEvent.click(trigger);
    await expect.element(trigger).toHaveTextContent('1');
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(page.getByRole('button',{name:copy.chat.history.label}));
    await expect.element(page.getByText('first-notes')).toBeVisible();
    expect(readTerminalProcess).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole('button',{name:/pnpm dev/}));
    await expect.element(page.getByText('ready on port 5173')).toBeVisible();
    expect(readTerminalProcess).toHaveBeenCalledWith({thread_id:'first',run_id:'prior-run',process_id:'pty-1',after_seq:0},expect.any(AbortSignal));
    const stop = page.getByRole('button',{name:'Stop',exact:true});
    await userEvent.click(stop);
    await userEvent.click(page.getByRole('button',{name:'Cancel',exact:true}));
    expect(stopRunningCommand).not.toHaveBeenCalled();
    await userEvent.click(stop); await userEvent.click(stop);
    expect(stopRunningCommand).toHaveBeenCalledExactlyOnceWith('first','prior-run','pty-1');
    await expect.element(page.getByText('pnpm dev',{exact:true})).not.toBeInTheDocument();
    setThread('second');
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(page.getByRole('button',{name:copy.chat.history.label}));
    await expect.element(page.getByText('second-notes')).toBeVisible();
    await expect.element(page.getByText('first-notes')).not.toBeInTheDocument();
  } finally { dispose(); host.remove(); }
});
