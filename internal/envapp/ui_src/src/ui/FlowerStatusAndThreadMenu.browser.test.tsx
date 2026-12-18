import '../index.css';
import './flower-feature.css';

import { batch, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';

import type {
  FlowerThreadListItem,
  FlowerThreadReadStatus,
} from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { FlowerProgressIndicator, type FlowerProgressIndicatorState } from '../../../../flower_ui/src/chat/FlowerProgressIndicator';
import { FlowerThreadList } from '../../../../flower_ui/src/threads/FlowerThreadList';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';

const mediaCommands = commands as unknown as Readonly<{
  emulateMediaPreferences: (preferences: Readonly<{
    reducedMotion?: null | 'reduce' | 'no-preference';
    forcedColors?: null | 'active' | 'none';
  }>) => Promise<void>;
  emulateTouchInput: (enabled: boolean) => Promise<void>;
}>;
const disposers: Array<() => void> = [];

afterEach(async () => {
  while (disposers.length > 0) disposers.pop()?.();
  document.body.replaceChildren();
  await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await mediaCommands.emulateTouchInput(false);
});

async function nextFrame(count = 2): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

function readStatus(): FlowerThreadReadStatus {
  return {
    is_unread: false,
    snapshot: { activity_revision: 1 },
    read_state: { last_seen_activity_revision: 1 },
  };
}

function thread(overrides: Partial<FlowerThreadListItem> = {}): FlowerThreadListItem {
  return {
    thread_id: 'thread-menu',
    title: 'Live task',
    title_status: 'ready',
    model_id: 'default/model',
    working_dir: '/workspace/redeven',
    pinned: false,
    created_at_ms: 1,
    updated_at_ms: 1,
    preview: '',
    status: 'running',
    source_label: 'this host',
    target_labels: [],
    read_status: readStatus(),
    ...overrides,
  };
}

describe('Redi status motion and thread menu', () => {
  it('runs continuously for one run and honors reduced motion', async () => {
    await page.viewport(640, 360);
    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [progress, setProgress] = createSignal<FlowerProgressIndicatorState>({
      kind: 'waiting_response',
      runID: 'run-1',
    });
    const [label, setLabel] = createSignal('Thinking...');
    disposers.push(render(() => (
      <FlowerProgressIndicator
        progress={progress()}
        label={label()}
      />
    ), host));
    await nextFrame();

    const indicator = host.querySelector('.flower-model-status-indicator') as HTMLElement;
    const flower = indicator.querySelector('.flower-model-status-redi') as HTMLElement;
    const eyes = flower.querySelector<SVGElement>('.redi-glance')!;
    const text = indicator.querySelector<HTMLElement>('.flower-model-status-text')!;
    const dots = text.querySelector<HTMLElement>('.flower-model-status-dots')!;
    expect(getComputedStyle(text).animationName).toBe('floe-progress-shimmer');
    expect(getComputedStyle(dots).animationName).toBe('flower-model-status-dots-reveal');
    const shimmer = text.getAnimations()[0];
    const reveal = dots.getAnimations()[0];
    reveal.pause();
    const widths = new Set<number>();
    const clips = new Set<string>();
    for (const time of [0, 375, 750, 1125]) {
      reveal.currentTime = time;
      widths.add(text.getBoundingClientRect().width);
      clips.add(getComputedStyle(dots).clipPath);
    }
    expect(widths.size).toBe(1);
    expect(clips.size).toBe(4);
    reveal.play();
    expect(getComputedStyle(flower).animationName).toBe('none');
    expect(getComputedStyle(eyes).animationName).toBe('redi-attend');
    const bounds = flower.getBoundingClientRect();
    batch(() => {
      setProgress({ kind: 'streaming', runID: 'run-1', request: { first_output_at: '2026-01-01T00:00:01Z' } as NonNullable<FlowerProgressIndicatorState['request']> });
      setLabel('Replying...');
    });
    await nextFrame();
    expect(host.querySelector('.flower-model-status-indicator')).toBe(indicator);
    expect(text.getAnimations()[0]).toBe(shimmer);
    expect(dots.getAnimations()[0]).toBe(reveal);
    expect(flower.querySelector('.redi-glance')).toBe(eyes);
    expect(getComputedStyle(eyes).animationName.split(',')[0]).toBe('redi-type');
    await expect.poll(() => getComputedStyle(eyes).animationName).toBe('redi-type');
    const typing = eyes.getAnimations()[0];
    typing.pause();
    typing.currentTime = 0;
    const first = getComputedStyle(eyes).transform;
    typing.currentTime = 1000;
    expect(getComputedStyle(eyes).transform).not.toBe(first);
    expect(flower.getBoundingClientRect().width).toBe(bounds.width);
    expect(flower.getBoundingClientRect().height).toBe(bounds.height);

    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await nextFrame();
    expect(getComputedStyle(flower).animationName).toBe('none');
    expect(getComputedStyle(eyes).animationName).toBe('none');
    expect(getComputedStyle(dots).animationName).toBe('none');
    expect(getComputedStyle(dots).clipPath).toBe('none');
    expect(flower.getAnimations({ subtree: true })).toHaveLength(0);
    expect(getComputedStyle(text).animationName).toBe('none');
    expect(getComputedStyle(text).webkitTextFillColor).not.toBe('rgba(0, 0, 0, 0)');

    await mediaCommands.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'active' });
    await nextFrame();
    expect(flower.getAnimations({ subtree: true })).toHaveLength(0);
    expect(getComputedStyle(text).animationName).toBe('none');
    expect(getComputedStyle(dots).animationName).toBe('none');
    expect(getComputedStyle(text).webkitTextFillColor).not.toBe('rgba(0, 0, 0, 0)');
  });

  it('keeps the real floating menu open across live metadata updates and row replacement', async () => {
    await page.viewport(800, 600);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [items, setItems] = createSignal<readonly FlowerThreadListItem[]>([thread()]);
    disposers.push(render(() => (
      <FlowerThreadList
        items={items()}
        activeThreadID="thread-menu"
        query=""
        onQueryChange={() => undefined}
        onSelect={() => undefined}
        onRefresh={() => undefined}
        onMenuAction={() => undefined}
        canFork
        canRename
        canPin
      />
    ), host));
    await nextFrame();

    (host.querySelector('[data-flower-thread-card]') as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 120,
      clientY: 120,
    }));
    await nextFrame();
    const menu = document.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();

    const originalCard = host.querySelector('[data-flower-thread-card]');
    setItems([thread({ title: 'Updated live task', status: 'waiting_approval', pinned: true, updated_at_ms: 2 })]);
    await nextFrame();

    expect(document.querySelector('[role="menu"]')).toBe(menu);
    expect(menu?.getAttribute('aria-label')).toContain('Updated live task');
    expect(host.querySelector('[data-flower-thread-card]')).toBe(originalCard);
    expect(originalCard?.isConnected).toBe(true);
  });

  it('uses one stable menu contract for pointer, button, and keyboard entry', async () => {
    await page.viewport(800, 600);
    const host = document.createElement('div');
    document.body.appendChild(host);
    disposers.push(render(() => (
      <FlowerThreadList
        items={[thread()]}
        activeThreadID="thread-menu"
        query=""
        onQueryChange={() => undefined}
        onSelect={() => undefined}
        onRefresh={() => undefined}
        onMenuAction={() => undefined}
        canFork
        canRename
        canPin
      />
    ), host));
    await nextFrame();

    const card = host.querySelector('[data-flower-thread-card]') as HTMLElement;
    const selectButton = card.querySelector('.flower-thread-card-select-button') as HTMLButtonElement;
    const menuButton = card.querySelector('.flower-thread-card-menu-button') as HTMLButtonElement;
    const listScroll = host.querySelector('.flower-scroll') as HTMLElement;

    for (let iteration = 0; iteration < 3; iteration += 1) {
      card.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 120 + iteration,
        clientY: 120 + iteration,
      }));
      await nextFrame();
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
      window.dispatchEvent(new Event('scroll'));
      await nextFrame();
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await nextFrame();
      expect(document.querySelector('[role="menu"]')).toBeNull();
      expect(document.activeElement).toBe(selectButton);
    }

    menuButton.click();
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(menuButton);

    menuButton.click();
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    listScroll.dispatchEvent(new Event('scroll'));
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    listScroll.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(menuButton);

    selectButton.focus();
    selectButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }));
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    window.dispatchEvent(new Event('resize'));
    await nextFrame();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(selectButton);
  });

  it.each(['waiting_user', 'waiting_approval'] as const)('shows the %s label and shares a stable slot with hovered or focused actions', async (status) => {
    await page.viewport(800, 600);
    const host = document.createElement('div');
    document.body.appendChild(host);
    disposers.push(render(() => (
      <FlowerThreadList
        items={[thread({ status })]}
        activeThreadID="thread-menu"
        query=""
        onQueryChange={() => undefined}
        onSelect={() => undefined}
        onRefresh={() => undefined}
        onMenuAction={() => undefined}
        canFork
        canRename
        canPin
      />
    ), host));
    await nextFrame();

    const card = host.querySelector('[data-flower-thread-card]') as HTMLElement;
    const select = card.querySelector('.flower-thread-card-select-button') as HTMLButtonElement;
    const summary = card.querySelector('.flower-thread-card-summary') as HTMLElement;
    const actions = card.querySelector('.flower-thread-card-actions') as HTMLElement;
    const title = card.querySelector('.flower-thread-list-title') as HTMLElement;
    const menuButton = card.querySelector('.flower-thread-card-menu-button') as HTMLButtonElement;
    const titleWidth = title.getBoundingClientRect().width;
    await userEvent.unhover(card);
    await nextFrame();
    expect(select.getAttribute('aria-label')).toContain(DEFAULT_FLOWER_SURFACE_COPY.threadList.statuses[status]);
    expect(getComputedStyle(summary).opacity).toBe('1');
    expect(card.querySelector('.flower-thread-card-time')).toBeNull();

    await userEvent.hover(card);
    expect(getComputedStyle(summary).opacity).toBe('0');
    expect(title.getBoundingClientRect().width).toBe(titleWidth);
    expect(getComputedStyle(card.querySelector('.flower-thread-status-dot')!).display).not.toBe('none');
    await userEvent.unhover(card);
    expect(getComputedStyle(summary).opacity).toBe('1');

    menuButton.focus();
    await nextFrame();
    await new Promise((resolve) => window.setTimeout(resolve, 180));

    expect(getComputedStyle(summary).opacity).toBe('0');
    expect(title.getBoundingClientRect().width).toBe(titleWidth);
    expect(getComputedStyle(card.querySelector('.flower-thread-status-dot')!).display).not.toBe('none');
    expect(getComputedStyle(actions).opacity).toBe('1');

    menuButton.blur();
    await nextFrame();
    expect(getComputedStyle(summary).opacity).toBe('1');
  });

  it.each(['waiting_user', 'waiting_approval'] as const)('keeps %s readable in the default Desktop rail', async status => {
    const host = document.createElement('div');
    host.style.width = '272px';
    document.body.appendChild(host);
    disposers.push(render(() => <FlowerThreadList
      items={[thread({ title: 'Release notes', status })]}
      copy={DEFAULT_FLOWER_SURFACE_COPY.threadList} query="" onQueryChange={() => undefined}
      onSelect={() => undefined} onRefresh={() => undefined} onMenuAction={() => undefined} canPin
    />, host));
    await nextFrame();
    const badge = host.querySelector<HTMLElement>('.flower-thread-card-action-badge')!;
    expect(badge.textContent).toBe(status === 'waiting_user' ? 'Reply needed' : 'Review');
    expect(badge.parentElement?.title).toBe(DEFAULT_FLOWER_SURFACE_COPY.threadList.statuses[status]);
    expect(badge.clientWidth).toBeGreaterThan(0);
    expect(badge.scrollWidth).toBeLessThanOrEqual(badge.clientWidth);
  });

  it.each([false, true])('fits long titles and localized action labels with touch=%s', async (touch) => {
    await page.viewport(800, 600);
    await mediaCommands.emulateTouchInput(touch);
    expect(matchMedia('(pointer: coarse)').matches).toBe(touch);
    const host = document.createElement('div');
    host.style.width = '240px';
    document.body.appendChild(host);
    const title = 'A long conversation title that must leave room for the action label';
    const label = 'En attente de votre réponse à la question';
    const copy = DEFAULT_FLOWER_SURFACE_COPY.threadList;
    disposers.push(render(() => <FlowerThreadList
      items={[thread({ title, status: 'waiting_user' })]}
      copy={{ ...copy, replyBadge: label, statuses: { ...copy.statuses, waiting_user: label } }}
      query="" onQueryChange={() => undefined} onSelect={() => undefined} onRefresh={() => undefined}
      onMenuAction={() => undefined} canPin
    />, host));
    await nextFrame();
    const card = host.querySelector<HTMLElement>('[data-flower-thread-card]')!;
    await userEvent.unhover(card);
    const badge = card.querySelector<HTMLElement>('.flower-thread-card-action-badge')!;
    const titleElement = card.querySelector<HTMLElement>('.flower-thread-list-title')!;
    const button = card.querySelector<HTMLElement>('.flower-thread-card-select-button')!;
    const menu = card.querySelector<HTMLElement>('.flower-thread-card-menu-button')!;
    expect(button.getAttribute('aria-label')).toBe(`${title}, ${label}`);
    const indicator = card.querySelector<HTMLElement>('.flower-thread-card-action-indicator')!;
    expect(indicator.getBoundingClientRect().top).toBeLessThan(titleElement.getBoundingClientRect().bottom);
    expect(indicator.getBoundingClientRect().bottom).toBeGreaterThan(titleElement.getBoundingClientRect().top);
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    expect(indicator.querySelector('svg')).not.toBeNull();
    expect(titleElement.getBoundingClientRect().width).toBeGreaterThanOrEqual(100);
    expect(titleElement.scrollWidth).toBeGreaterThan(titleElement.clientWidth);
    expect(badge.getBoundingClientRect().right).toBeLessThanOrEqual(card.getBoundingClientRect().right);
    if (touch) {
      expect(getComputedStyle(menu).opacity).toBe('1');
      expect(getComputedStyle(badge).display).toBe('none');
      expect(indicator.getBoundingClientRect().right).toBeLessThanOrEqual(menu.getBoundingClientRect().left);
    }
  });
});
