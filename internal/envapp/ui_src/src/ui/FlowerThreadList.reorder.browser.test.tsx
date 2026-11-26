import '../index.css';
import './flower-feature.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerThreadList } from '../../../../flower_ui/src/threads/FlowerThreadList';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import type { FlowerThreadListItem, FlowerThreadPinPosition } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

const disposers: (() => void)[] = [];
const copy = DEFAULT_FLOWER_SURFACE_COPY.threadList;
const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none' }) => Promise<void> };
afterEach(async () => {
  while (disposers.length) disposers.pop()?.();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.classList.remove('light', 'dark');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
});
async function frame(count = 2) { for (let i = 0; i < count; i++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); }
function item(id: string, rank: number): FlowerThreadListItem {
  return { thread_id: id, title: id, title_status: 'ready', model_id: 'model', working_dir: '/project', pinned: rank > 0, pinned_at_ms: rank, pin_rank: rank,
    created_at_ms: 1, updated_at_ms: 1, preview: '', status: 'running', source_label: '', target_labels: [],
    read_status: { is_unread: false, snapshot: { activity_revision: 1 }, read_state: { last_seen_activity_revision: 1 } } };
}
function mount(seed = [item('first', 3), item('second', 2), item('third', 1)]) {
  const host = document.createElement('div');
  host.className = 'flower-component-shell flower-surface';
  host.style.cssText = 'display:block;width:272px;height:440px';
  document.body.append(host);
  const [items, setItems] = createSignal<readonly FlowerThreadListItem[]>(seed);
  const [query, setQuery] = createSignal('');
  const onMove = vi.fn((_id: string, _position: FlowerThreadPinPosition) => undefined);
  const onSelect = vi.fn();
  const onMenuAction = vi.fn();
  const [pinBusy, setPinBusy] = createSignal(false);
  const [active, setActive] = createSignal('first');
  disposers.push(render(() => <FlowerThreadList items={items()} query={query()} activeThreadID={active()} copy={copy}
    onQueryChange={setQuery} onSelect={onSelect} onRefresh={() => undefined} onMovePinned={onMove} canPin canRename pinBusy={pinBusy()} onMenuAction={onMenuAction} />, host));
  return { host, items, setItems, setQuery, setPinBusy, setActive, onMove, onSelect, onMenuAction,
    row: (id: string) => host.querySelector<HTMLElement>(`[data-thread-id="${id}"]`)!,
    order: () => Array.from(host.querySelectorAll<HTMLElement>('[data-thread-id]')).map((row) => row.dataset.threadId) };
}

describe('Flower pinned conversation interaction', () => {
  it('animates the running wave without changing its layout height', async () => {
    const ui = mount();
    await frame();
    const wave = ui.row('first').querySelector<HTMLElement>('.flower-thread-wave-bar')!;
    const animation = wave.getAnimations()[0];
    animation.pause();
    const heights: number[] = [];
    const transforms: string[] = [];
    for (const time of [0, 600, 1200, 1800]) {
      animation.currentTime = time;
      heights.push(wave.offsetHeight);
      transforms.push(getComputedStyle(wave).transform);
    }
    expect(new Set(heights).size).toBe(1);
    expect(new Set(transforms).size).toBeGreaterThan(1);
  });

  it('applies the complete selection background immediately under the pointer', async () => {
    const ui = mount();
    const row = ui.row('second');
    await userEvent.hover(row);
    await frame();
    const hover = getComputedStyle(row).backgroundColor;
    ui.setActive('second');
    const selected = getComputedStyle(row).backgroundColor;
    expect(selected).not.toBe(hover);
    expect(getComputedStyle(row).transitionDuration).toBe('0s');
    expect(row.getAnimations().filter(animation => 'transitionProperty' in animation
      && animation.transitionProperty === 'background-color')).toHaveLength(0);
    await frame(3);
    expect(getComputedStyle(row).backgroundColor).toBe(selected);
    ui.setActive('third');
    ui.setActive('second');
    expect(getComputedStyle(row).backgroundColor).toBe(selected);
  });

  it.each([220, 380])('keeps faded titles stable through pointer and keyboard selection at %ipx', async (width) => {
    const ui = mount([
      { ...item('first', 1), title: 'OpenMausBot 调研：自建 AI Agent 还是复用用户已有的 Agent' },
      { ...item('second', 0), title: '对比 Redeven Flower 与其他 Agent 的会话管理和交互设计' },
    ]);
    ui.host.style.width = `${width}px`;
    ui.onSelect.mockImplementation((id: string) => ui.setActive(id));
    await document.fonts.ready;
    await frame();
    const buttons = ['first', 'second'].map(id => ui.row(id).querySelector<HTMLButtonElement>('.flower-thread-card-select-button')!);
    const metrics = () => buttons.map(button => {
      const title = button.querySelector<HTMLElement>('.flower-thread-list-title')!;
      const { left, width } = title.getBoundingClientRect();
      expect(getComputedStyle(title).textOverflow).toBe('clip');
      expect(button.getAttribute('aria-label')).toContain(title.textContent);
      expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
      return { left, width, text: title.textContent, textWidth: title.scrollWidth, weight: getComputedStyle(title).fontWeight };
    });
    const before = metrics();
    await userEvent.click(buttons[1]);
    expect(buttons[1].getAttribute('aria-current')).toBe('true');
    expect(metrics()).toEqual(before);
    buttons[0].focus();
    await userEvent.keyboard('{Enter}');
    expect(buttons[0].getAttribute('aria-current')).toBe('true');
    expect(metrics()).toEqual(before);
  });

  it('fades only overflowing title text as the sidebar resizes', async () => {
    const ui = mount([{ ...item('first', 1), title: 'Review workspace settings' }]);
    const title = ui.row('first').querySelector<HTMLElement>('.flower-thread-list-title')!;
    const text = title.querySelector<HTMLElement>('.flower-thread-card-title-text')!;
    await document.fonts.ready;
    const fitWidth = ui.host.clientWidth + text.getBoundingClientRect().width - title.getBoundingClientRect().width;
    for (const spare of [1, -32, 1]) {
      ui.host.style.width = `${fitWidth + spare}px`;
      await frame();
      expect(title.getBoundingClientRect().width - text.getBoundingClientRect().width).toBeCloseTo(spare, 0);
      const painted = await page.screenshot({ element: title, save: false });
      text.style.maskImage = 'linear-gradient(black, black)';
      const opaque = await page.screenshot({ element: title, save: false });
      text.style.removeProperty('mask-image');
      expect(painted === opaque, `fully opaque title with ${spare}px to spare`).toBe(spare >= 0);
    }
  });

  it.each([220, 224, 272, 360])('keeps direct pin actions visible and clickable at %ipx width', async (width) => {
    const ui = mount([item('first', 3), item('second', 2), item('ordinary', 0)]);
    ui.host.style.width = `${width}px`;
    for (const root of [16, 20, 32]) {
      document.documentElement.style.fontSize = `${root}px`;
      await frame();
      for (const id of ['first', 'ordinary']) {
        const row = ui.row(id);
        const title = row.querySelector<HTMLElement>('.flower-thread-list-title')!;
        const pin = row.querySelector<HTMLButtonElement>('.flower-thread-card-pin-button')!;
        const menu = row.querySelector<HTMLButtonElement>('.flower-thread-card-menu-button')!;
        const titleWidth = title.getBoundingClientRect().width;
        await userEvent.hover(row);
        for (const control of [pin, menu]) {
          const bounds = control.getBoundingClientRect();
          expect(bounds.width, `visible action at ${width}px / root ${root}px`).toBeGreaterThan(0);
          expect(bounds.height).toBeGreaterThan(0);
          expect(bounds.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
          expect(control.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2))).toBe(true);
        }
        expect(titleWidth, `${id} title at ${width}px / root ${root}px`).toBeGreaterThan(0);
        expect(title.getBoundingClientRect().width).toBe(titleWidth);
        expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
        const before = ui.items().find(entry => entry.thread_id === id)!;
        expect(pin.getAttribute('aria-label')).toBe(before.pinned ? copy.unpin : copy.pin);
        ui.onMenuAction.mockClear();
        await userEvent.click(pin);
        expect(ui.onMenuAction).toHaveBeenCalledExactlyOnceWith('pin', before);
        ui.setItems(ui.items().map(entry => entry.thread_id === id
          ? { ...entry, pinned: !before.pinned, pin_rank: before.pinned ? 0 : 5 } : entry));
        await frame();
        expect(ui.row(id)).toBe(row);
        expect(row.querySelector('.flower-thread-list-title')).toBe(title);
        expect(row.querySelector('.flower-thread-card-pin-button')).toBe(pin);
        expect(document.activeElement).toBe(pin);
        expect(pin.getAttribute('aria-label')).toBe(before.pinned ? copy.pin : copy.unpin);
        expect(pin.getBoundingClientRect().width).toBeGreaterThan(0);
        expect(ui.onSelect).not.toHaveBeenCalled();
      }
    }
  });

  it.each([224, 272, 360])('keeps title geometry and stable containment through pin group moves at %ipx', async (width) => {
    const ui = mount([item('first', 3), item('second', 2), item('ordinary', 0)]);
    ui.host.style.width = width + 'px';
    await frame();
    const owner = ui.host.querySelector<HTMLElement>('.flower-thread-rows')!;
    const row = ui.row('ordinary');
    const title = row.querySelector<HTMLElement>('.flower-thread-list-title')!;
    expect(getComputedStyle(owner).containerType).toBe('inline-size');
    expect(getComputedStyle(row).containerType).toBe('normal');
    for (let index = 0; index < 8; index++) {
      ui.setItems(ui.items().map(entry => entry.thread_id === 'ordinary'
        ? { ...entry, title: 'Updated title ' + index, pinned: index % 2 === 0, pin_rank: index % 2 === 0 ? 5 : 0 }
        : entry));
      await frame();
      expect(ui.row('ordinary')).toBe(row);
      expect(row.querySelector('.flower-thread-list-title')).toBe(title);
      expect(title.textContent).toBe('Updated title ' + index);
      for (const element of [title, row.querySelector('.flower-thread-card-select-button')!]) {
        const bounds = element.getBoundingClientRect();
        expect(bounds.width).toBeGreaterThan(0);
        expect(bounds.height).toBeGreaterThan(0);
      }
    }
  });

  it.each([224, 272])('gives pinned and ordinary titles the same space at %ipx width', async (width) => {
    const ui = mount([item('first', 3), item('second', 2), item('ordinary', 0)]);
    ui.host.style.width = `${width}px`;
    await frame();
    const pinned = ui.row('first').querySelector<HTMLElement>('.flower-thread-list-title')!;
    const ordinary = ui.row('ordinary').querySelector<HTMLElement>('.flower-thread-list-title')!;
    expect(pinned.getBoundingClientRect().left).toBe(ordinary.getBoundingClientRect().left);
    expect(pinned.getBoundingClientRect().width).toBe(ordinary.getBoundingClientRect().width);
    expect(getComputedStyle(pinned).fontSize).toBe('13px');
    expect(ui.row('first').querySelector('.flower-thread-card-select-button')!.getBoundingClientRect().height).toBe(30);
    expect(pinned.draggable).toBe(true);
    expect(pinned.title).toBe(copy.dragPinned);
    expect(ordinary.draggable).toBe(false);
    await userEvent.hover(pinned);
    expect(pinned.getBoundingClientRect().left).toBe(ordinary.getBoundingClientRect().left);
    if (import.meta.env.VITE_FLOWER_SIDEBAR_SCREENSHOTS === '1') {
      ui.setItems(ui.items().map((entry) => ({ ...entry, title: 'Review conversation sidebar interactions' })));
      await frame();
      await page.screenshot({ element: ui.host, path: `__screenshots__/sidebar-title-drag-${width}.png` });
    }
  });

  it('keeps title clicks, double clicks and keyboard activation available while pin saving blocks dragging', async () => {
    const ui = mount();
    await frame();
    const title = ui.row('second').querySelector<HTMLElement>('.flower-thread-list-title')!;
    await userEvent.click(title);
    expect(ui.onSelect).toHaveBeenCalledExactlyOnceWith('second');
    await userEvent.dblClick(title);
    expect(ui.onMenuAction).toHaveBeenCalledExactlyOnceWith('rename', ui.items()[1]);
    expect(ui.onMove).not.toHaveBeenCalled();
    ui.setPinBusy(true);
    await frame();
    expect(title.draggable).toBe(false);
    expect(title.title).toBe('');
    ui.onSelect.mockClear();
    await userEvent.click(title);
    expect(ui.onSelect).toHaveBeenCalledExactlyOnceWith('second');
    ui.onSelect.mockClear();
    await userEvent.keyboard('{Enter}');
    expect(ui.onSelect).toHaveBeenCalledExactlyOnceWith('second');
  });

  it.each(['pin', 'menu'])('keeps the %s button independent of title dragging', async (control) => {
    const ui = mount();
    await frame();
    const button = ui.row('second').querySelector<HTMLButtonElement>(`.flower-thread-card-${control}-button`)!;
    await userEvent.hover(ui.row('second'));
    expect(button.closest('[draggable="true"]')).toBeNull();
    await userEvent.dragAndDrop(button, ui.row('third'));
    expect(ui.onMove).not.toHaveBeenCalled();
    expect(ui.onSelect).not.toHaveBeenCalled();
    await userEvent.hover(ui.row('second'));
    await userEvent.click(button);
    if (control === 'pin') expect(ui.onMenuAction).toHaveBeenCalledExactlyOnceWith('pin', ui.items()[1]);
    else expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(ui.onSelect).not.toHaveBeenCalled();
  });

  it('moves a pin with keyboard menu activation without selecting it', async () => {
    const ui = mount();
    await frame();
    const trigger = ui.row('first').querySelector<HTMLButtonElement>('.flower-thread-card-select-button')!;
    trigger.focus();
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    await frame();
    const down = page.getByRole('menuitem', { name: copy.movePinnedDown, exact: true }).element() as HTMLButtonElement;
    down.focus();
    await userEvent.keyboard('{Enter}');
    expect(ui.onMove).toHaveBeenCalledExactlyOnceWith('first', { anchor_thread_id: 'second', placement: 'after' });
    expect(document.activeElement).toBe(trigger);
    expect(ui.onSelect).not.toHaveBeenCalled();
  });
  it('keeps focus on a pin button when leaving another conversation menu', async () => {
    const ui = mount();
    ui.row('first').querySelector<HTMLButtonElement>('.flower-thread-card-menu-button')!.click();
    await frame();
    const pin = ui.row('second').querySelector<HTMLButtonElement>('.flower-thread-card-pin-button')!;
    pin.focus(); pin.click();
    await frame();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(pin);
    expect(ui.onMenuAction).toHaveBeenCalledExactlyOnceWith('pin', ui.items()[1]);
  });

  it('retains focus when a background reorder disables the focused move action', async () => {
    const ui = mount();
    await frame();
    ui.row('first').querySelector<HTMLButtonElement>('.flower-thread-card-menu-button')!.click();
    await frame();
    const menu = document.querySelector('[role="menu"]');
    const down = page.getByRole('menuitem', { name: copy.movePinnedDown, exact: true }).element() as HTMLButtonElement;
    down.focus();
    ui.setItems(ui.items().map((entry) => ({ ...entry, pin_rank: entry.thread_id === 'first' ? 1 : 5 })));
    await frame();
    expect(document.querySelector('[role="menu"]')).toBe(menu);
    expect(document.activeElement).toBe(down);
    down.click();
    expect(ui.onMove).not.toHaveBeenCalled();
    ui.setItems(ui.items().map((entry) => entry.thread_id === 'first' ? { ...entry, pinned: false, pin_rank: 0 } : entry));
    await frame();
    expect(document.querySelector('[role="menu"]')).toBe(menu);
    expect(menu?.contains(document.activeElement)).toBe(true);
  });
  it('reorders with a real pointer drag from the title', async () => {
    const ui = mount();
    await frame();
    await userEvent.hover(ui.row('first'));
    await userEvent.dragAndDrop(ui.row('first').querySelector('.flower-thread-list-title')!, ui.row('third'));
    expect(ui.onMove).toHaveBeenCalledTimes(1);
    expect(ui.onMove.mock.calls[0][0]).toBe('first');
    expect(ui.onMove.mock.calls[0][1].anchor_thread_id).toBe('third');
    expect(ui.onSelect).not.toHaveBeenCalled();
    await userEvent.click(ui.row('second').querySelector('.flower-thread-list-title')!);
    expect(ui.onSelect).toHaveBeenCalledExactlyOnceWith('second');
  });

  it('scrolls at the list edge and cancels a gesture with Escape', async () => {
    const ui = mount(Array.from({ length: 40 }, (_, i) => item(i === 0 ? 'first' : String(i), 40 - i)));
    const list = ui.host.querySelector<HTMLElement>('.flower-thread-list')!;
    list.style.height = '440px';
    await frame();
    const scroll = ui.host.querySelector<HTMLElement>('.flower-scroll')!;
    const dataTransfer = new DataTransfer();
    ui.row('first').querySelector('.flower-thread-list-title')!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    scroll.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientY: scroll.getBoundingClientRect().bottom - 1 }));
    await frame(8);
    expect(scroll.scrollTop).toBeGreaterThan(0);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const stoppedAt = scroll.scrollTop;
    await frame(3);
    expect(scroll.scrollTop).toBe(stoppedAt);
    scroll.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    expect(ui.onMove).not.toHaveBeenCalled();
  });

  it('retains menu, focused action, row and wave through 300 updates, group changes and background reorders', async () => {
    const ui = mount();
    await frame();
    const row = ui.row('first');
    const wave = row.querySelector<HTMLElement>('.flower-thread-wave-bar')!;
    const animation = wave.getAnimations()[0];
    (row.querySelector('.flower-thread-card-menu-button') as HTMLButtonElement).click();
    await frame();
    const menu = document.querySelector('[role="menu"]')!;
    const pinAction = page.getByRole('menuitem', { name: copy.unpin, exact: true }).element() as HTMLButtonElement;
    pinAction.focus();
    const focused = document.activeElement;
    const retainedActions = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    const initialTime = Number(animation.currentTime);
    for (let i = 0; i < 300; i++) {
      ui.setItems(ui.items().map((entry) => ({ ...entry, title: entry.thread_id + ' updated ' + i, updated_at_ms: i + 2,
        pin_rank: entry.thread_id === 'first' ? (i % 2 ? 4 : 1) : entry.pin_rank })));
      await Promise.resolve();
    }
    await frame();
    expect(ui.row('first')).toBe(row);
    expect(document.querySelector('[role="menu"]')).toBe(menu);
    expect(Array.from(menu.querySelectorAll('[role="menuitem"]'))).toEqual(retainedActions);
    expect(document.activeElement).toBe(focused);
    expect(wave.getAnimations()[0]).toBe(animation);
    expect(Number(animation.currentTime)).toBeGreaterThan(initialTime);
    ui.setItems(ui.items().map((entry) => entry.thread_id === 'first' ? { ...entry, pinned: false, pinned_at_ms: 0, pin_rank: 0 } : entry));
    await frame();
    expect(ui.row('first')).toBe(row);
    expect(wave.getAnimations()[0]).toBe(animation);
    expect(document.querySelector('[role="menu"]')).toBe(menu);
    ui.setItems(ui.items().map((entry) => entry.thread_id === 'first' ? { ...entry, status: 'success' } : entry));
    await frame();
    expect(row.querySelector('.flower-thread-wave-bar')).toBeNull();
    expect(document.querySelector('[role="menu"]')).toBe(menu);
  });

  it('preserves wave phase and focus when state-preserving DOM moves are unavailable', async () => {
    const ui = mount();
    await frame(4);
    const parent = ui.row('first').parentElement!;
    Object.defineProperty(parent, 'moveBefore', { value: undefined, configurable: true });
    const wave = ui.row('second').querySelector<HTMLElement>('.flower-thread-wave-bar')!;
    const select = ui.row('second').querySelector<HTMLButtonElement>('.flower-thread-card-select-button')!;
    select.focus();
    const before = Number(wave.getAnimations()[0].currentTime);
    ui.setItems(ui.items().map((entry) => entry.thread_id === 'second' ? { ...entry, pin_rank: 5 } : entry));
    await frame();
    expect(document.activeElement).toBe(select);
    expect(Number(wave.getAnimations()[0].currentTime)).toBeGreaterThanOrEqual(before);
  });

  it('freezes drag order across live updates, commits one relative move, and never selects a conversation', async () => {
    const ui = mount();
    await frame();
    const first = ui.row('first');
    const dataTransfer = new DataTransfer();
    first.querySelector('.flower-thread-list-title')!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    ui.setItems(ui.items().map((entry) => ({ ...entry, title: 'Updated ' + entry.title, pin_rank: 4 - (entry.pin_rank ?? 0) })));
    await frame();
    expect(ui.order()).toEqual(['first', 'second', 'third']);
    const third = ui.row('third');
    third.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientY: third.getBoundingClientRect().bottom - 1 }));
    expect(third.dataset.flowerThreadDrop).toBe('after');
    third.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    first.querySelector('.flower-thread-list-title')!.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
    expect(ui.onMove).toHaveBeenCalledExactlyOnceWith('first', { anchor_thread_id: 'third', placement: 'after' });
    expect(ui.onSelect).not.toHaveBeenCalled();
    expect(ui.row('first')).toBe(first);
  });

  it('cancels invalidated drag targets and keeps the search rule and menu boundaries explicit', async () => {
    const ui = mount();
    await frame();
    const dataTransfer = new DataTransfer();
    ui.row('first').querySelector('.flower-thread-list-title')!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    const third = ui.row('third');
    third.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientY: third.getBoundingClientRect().bottom - 1 }));
    ui.setItems(ui.items().map((entry) => entry.thread_id === 'third' ? { ...entry, pinned: false, pin_rank: 0 } : entry));
    await frame();
    third.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    expect(ui.onMove).not.toHaveBeenCalled();
    (ui.row('first').querySelector('.flower-thread-card-menu-button') as HTMLButtonElement).click();
    await frame();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(buttons.find((button) => button.textContent?.includes(copy.movePinnedUp))?.getAttribute('aria-disabled')).toBe('true');
    buttons.find((button) => button.textContent?.includes(copy.movePinnedDown))!.click();
    expect(ui.onMove).toHaveBeenCalledWith('first', { anchor_thread_id: 'second', placement: 'after' });
    ui.setQuery('first');
    await frame();
    expect(ui.row('first').querySelector<HTMLElement>('.flower-thread-list-title')?.draggable).toBe(false);
    expect(ui.host.querySelector('.flower-thread-clear-sort-search')).toBeNull();
    await userEvent.click(page.getByRole('button', { name: 'Clear search', exact: true }));
    await frame();
    expect(ui.order()).toHaveLength(3);
    expect(ui.row('first').querySelector<HTMLElement>('.flower-thread-list-title')?.draggable).toBe(true);
  });

  it('clears a sidebar search inline without pins and returns focus to the input', async () => {
    const ui = mount([item('first', 0), item('second', 0)]);
    ui.host.style.width = '220px';
    const input = ui.host.querySelector<HTMLInputElement>('.flower-thread-search-input')!;
    const button = page.getByRole('button', { name: 'Clear search', exact: true });
    expect(Number.parseFloat(getComputedStyle(input).paddingInlineStart)).toBeLessThanOrEqual(12);
    expect(button.elements()).toHaveLength(0);
    await userEvent.fill(input, 'no matching conversation');
    expect(ui.order()).toEqual([]);
    const field = input.closest('.flower-thread-search')!.getBoundingClientRect();
    const clear = button.element().getBoundingClientRect();
    expect(clear.right).toBeLessThanOrEqual(field.right);
    expect(clear.left).toBeGreaterThan(field.left + field.width / 2);
    expect(clear.top).toBeGreaterThanOrEqual(field.top);
    expect(clear.bottom).toBeLessThanOrEqual(field.bottom);
    expect(input.getBoundingClientRect().right).toBeLessThanOrEqual(clear.left);
    await userEvent.tab();
    expect(document.activeElement).toBe(button.element());
    await userEvent.keyboard('{Enter}');
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(ui.order()).toHaveLength(2);
    expect(button.elements()).toHaveLength(0);
    await userEvent.fill(input, ' ');
    await userEvent.click(button);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });
});

function luminance(color: string): number {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = color; ctx.fillRect(0,0,1,1);
  const channels = Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3).map((n) => {
    const x = n/255; return x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4;
  });
  return channels[0]*0.2126 + channels[1]*0.7152 + channels[2]*0.0722;
}
function contrast(a: string, b: string) { const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); }

describe('Flower sidebar selection themes', () => {
  it('preserves a visible selection and keyboard focus in forced colors at narrow width', async () => {
    await media.emulateMediaPreferences({ forcedColors: 'active', reducedMotion: 'reduce' });
    const ui = mount();
    ui.host.style.width = '224px';
    await frame();
    const row = ui.row('first');
    const button = row.querySelector<HTMLButtonElement>('.flower-thread-card-select-button')!;
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(getComputedStyle(row, '::before').content).toBe('none');
    expect(contrast(getComputedStyle(row.querySelector('.flower-thread-list-title')!).color, getComputedStyle(row).backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  });
  it.each(builtInShellThemePresets)('keeps selection legible in $name', async (preset) => {
    await page.viewport(800,600);
    document.documentElement.dataset.floeShellTheme=preset.name;
    // Published semantic tokens contain the complete palette for each preset.
    for (const [token,value] of Object.entries(preset.semanticTokens ?? {})) if(value)document.documentElement.style.setProperty(token,value);
    const background = getComputedStyle(document.documentElement).getPropertyValue('--background');
    document.documentElement.classList.add(luminance(background)<0.2?'dark':'light');
    const ui=mount();await frame();
    const row=ui.row('first'),style=getComputedStyle(row);
    const title=getComputedStyle(row.querySelector('.flower-thread-list-title')!);
    expect(contrast(title.color,style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    expect(title.fontWeight).toBe(getComputedStyle(ui.row('second').querySelector('.flower-thread-list-title')!).fontWeight);
    expect(getComputedStyle(row,'::before').content).toBe('none');
    expect(style.backgroundColor).not.toBe(getComputedStyle(ui.row('second')).backgroundColor);
    expect(row.querySelector('button[aria-current="true"]')).not.toBeNull();
    if (import.meta.env.VITE_FLOWER_SIDEBAR_SCREENSHOTS === '1') {
      ui.setItems(ui.items().map((entry) => entry.thread_id === 'third' ? { ...entry, title: 'Approval required', status: 'waiting_approval' } : entry));
      await userEvent.hover(ui.row('second'));
      await frame();
      await page.screenshot({ element: ui.host, path: `__screenshots__/sidebar-preview-${preset.name}.png` });
    }
    await media.emulateMediaPreferences({reducedMotion:'reduce'});
    await frame();
    expect(getComputedStyle(row.querySelector('.flower-thread-wave-bar')!).animationName).toBe('none');
  });
});
