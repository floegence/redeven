import '../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { I18nProvider } from './i18n';
import { ActivityBarFolderIcon } from './icons/ActivityBarDockIcons';
import { NavigationMorePanel } from './NavigationMorePanel';

let dispose: (() => void) | undefined;
const media = commands as unknown as {
  emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void>;
};
afterEach(async () => {
  dispose?.();
  document.body.replaceChildren();
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
});

it('returns focus on keyboard selection without reclaiming focus released before a pointer click', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const [open, setOpen] = createSignal(false);
  const [trigger, setTrigger] = createSignal<HTMLButtonElement | null>(null);
  const selections: string[] = [];
  dispose = render(() => (
    <I18nProvider>
      <button ref={setTrigger} onClick={() => setOpen(true)}>More</button>
      <NavigationMorePanel
        open={open()}
        trigger={trigger()}
        activeID=""
        entries={[{ id: 'files', label: 'Files', icon: ActivityBarFolderIcon }]}
        onClose={() => setOpen(false)}
        onPin={() => {}}
        onOpen={id => selections.push(id)}
      />
    </I18nProvider>
  ), host);
  const openMenu = async () => {
    await userEvent.click(trigger()!);
    await expect.poll(() => document.activeElement?.getAttribute('data-activity-more-open')).toBe('files');
    return document.activeElement as HTMLButtonElement;
  };
  await openMenu();
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).toBe(trigger());
  await expect.poll(() => document.getElementById('redeven-activity-more')).toBeNull();
  const row = await openMenu();
  row.blur();
  row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(selections).toEqual(['files', 'files']);
  expect(open()).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

it('keeps the current page, keyboard targets and long labels visible in a short window', async () => {
  await page.viewport(720, 280);
  const host = document.createElement('div');
  document.body.append(host);
  const [open, setOpen] = createSignal(false);
  const [trigger, setTrigger] = createSignal<HTMLButtonElement | null>(null);
  const current = 'Canevas de services Tessiven';
  const labels = ['Files', 'Terminal', 'Monitoring', 'Codespaces', 'Applications', 'Containers', current];
  dispose = render(() => (
    <I18nProvider>
      <button ref={setTrigger} onClick={() => setOpen(true)}>More</button>
      <NavigationMorePanel
        open={open()}
        trigger={trigger()}
        activeID={current}
        entries={labels.map(label => ({ id: label, label, icon: ActivityBarFolderIcon }))}
        onClose={() => setOpen(false)}
        onPin={() => {}}
        onOpen={() => {}}
      />
    </I18nProvider>
  ), host);
  await userEvent.click(trigger()!);
  const panel = page.getByRole('dialog', { name: 'More', exact: true });
  await expect.element(panel).toBeVisible();
  const checkFocus = async (name: string) => {
    const button = panel.getByRole('button', { name, exact: true });
    await expect.element(button).toHaveFocus();
    const bounds = panel.element().getBoundingClientRect();
    const row = button.element().getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(bounds.top);
    expect(row.bottom).toBeLessThanOrEqual(bounds.bottom);
  };
  await checkFocus(current);
  const label = panel.getByText(current, { exact: true }).element();
  const pin = panel.getByRole('button', { name: current + ': Pin to Activity Bar' }).element();
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  expect(label.getBoundingClientRect().right).toBeLessThan(pin.getBoundingClientRect().left);
  await userEvent.keyboard('{Home}');
  await checkFocus('Files');
  await userEvent.keyboard('{End}');
  await checkFocus(current);
});

it.each([
  ['activity', 'reduce'],
  ['activity', 'no-preference'],
  ['workbench', 'reduce'],
  ['workbench', 'no-preference'],
] as const)('retires %s pins without a focus gap with %s motion', async (placement, reducedMotion) => {
  await page.viewport(800, 600);
  await media.emulateMediaPreferences({ reducedMotion });
  const host = document.createElement('div');
  host.className = 'workbench-surface';
  host.style.height = '600px';
  document.body.append(host);
  const target = placement === 'workbench' ? 'Workbench Dock' : 'Activity Bar';
  const panelID = `redeven-${placement}-more`;
  const [open, setOpen] = createSignal(false);
  const [trigger, setTrigger] = createSignal<HTMLButtonElement | null>(null);
  const [entries, setEntries] = createSignal(['Files', 'Terminal', 'Monitoring']);
  let pinned: HTMLButtonElement | undefined;
  dispose = render(
    () => (
      <I18nProvider>
        <button
          ref={setTrigger}
          style={{ position: 'absolute', top: '180px', left: '20px' }}
          onClick={() => setOpen(true)}
        >
          More
        </button>
        <button ref={pinned} style={{ position: 'absolute', top: '20px' }}>
          Pinned destination
        </button>
        <NavigationMorePanel
          placement={placement}
          open={open()}
          trigger={trigger()}
          activeID=""
          entries={entries().map((id) => ({
            id,
            label: id,
            icon: ActivityBarFolderIcon,
          }))}
          onClose={() => setOpen(false)}
          onPin={(id) => setEntries((current) => current.filter((value) => value !== id))}
          onOpen={() => {}}
          onEmpty={() => pinned?.focus()}
        />
      </I18nProvider>
    ),
    host,
  );
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect.element(page.getByRole('dialog', { name: 'More', exact: true })).toBeVisible();
  await expect.poll(() => document.activeElement?.getAttribute('data-activity-more-open')).toBe('Files');
  const panel = document.getElementById(panelID)!;
  const originalHeight = panel.getBoundingClientRect().height;
  const transitions: string[] = [];
  panel.addEventListener('transitionrun', event => transitions.push(event.propertyName));
  await page.getByRole('button', { name: `Files: Pin to ${target}`, exact: true }).click();
  expect(document.activeElement?.getAttribute('data-activity-more-open')).toBe('Terminal');
  const retiring = panel.querySelector<HTMLElement>('.navigation-more-row-motion[inert]');
  if (reducedMotion === 'no-preference' && retiring) {
    expect(retiring.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(retiring).transitionProperty).toContain('grid-template-rows');
    expect(
      retiring
        .getAnimations()
        .some((animation) => (animation as CSSTransition).transitionProperty === 'grid-template-rows'),
    ).toBe(true);
    expect(panel.getBoundingClientRect().height).toBeLessThanOrEqual(originalHeight);
  }
  await expect.poll(() => panel.querySelector('[data-activity-more-open=Files]')).toBeNull();
  expect(transitions.includes('grid-template-rows')).toBe(reducedMotion === 'no-preference');
  expect(panel.getBoundingClientRect().height).toBeLessThan(originalHeight - 40);
  await page.getByRole('button', { name: `Terminal: Pin to ${target}`, exact: true }).click();
  await page
    .getByRole('button', {
      name: `Monitoring: Pin to ${target}`,
      exact: true,
    })
    .click();
  await expect.poll(() => open()).toBe(false);
  expect(document.activeElement).toBe(pinned);
  await expect.poll(() => document.getElementById(panelID)).toBeNull();
});
