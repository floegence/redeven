import '../../index.css';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { AutomationChangeList } from './AutomationChangeList';
import type { Definition } from './api';
import type { DefinitionChange } from './definitionEdits';
import { automationText } from './messages';
import { automationEditMessages } from './automationEditMessages';
let dispose: (() => void) | undefined, host: HTMLElement;
afterEach(() => {
  dispose?.();
  host?.remove();
  document.documentElement.classList.remove('dark');
});
const definition: Definition = {
  format: 2,
  title: 'Infrastructure review',
  goal: 'Verify services',
  model: 'model',
  working_directory: '/work',
  max_concurrent: 3,
  timeout_seconds: 600,
  allow_partial: false,
  nodes: [
    {
      id: 'clusters',
      kind: 'parallel',
      title: 'Inspect clusters',
      concurrency: 3,
      steps: [
        {
          id: 'health',
          kind: 'task',
          title: 'Check service health',
          instruction: 'Retain evidence',
        },
      ],
    },
  ],
};
const context =
  'Retain the source and observation time for every finding.\n'.repeat(12);
const changes: DefinitionChange[] = [
  {
    target: { node_path: ['clusters'] },
    path: '/concurrency',
    kind: 'modified',
    before: { exists: true, value: 3 },
    after: { exists: true, value: 5 },
  },
  {
    target: { node_path: ['clusters', 'health'] },
    path: '/instruction',
    kind: 'modified',
    before: {
      exists: true,
      value: context + 'Inspect the last 24 hours.\n' + context,
    },
    after: {
      exists: true,
      value: context + 'Inspect the last 48 hours.\n' + context,
    },
  },
  {
    target: {
      node_path: ['clusters', 'health'],
      member: { collection: 'references', id: 'guide' },
    },
    path: '/label',
    kind: 'modified',
    before: { exists: true, value: 'Operations guide' },
    after: { exists: true, value: 'Production operations guide' },
  },
];
it.each(['light', 'dark'] as const)(
  'shows precise readable changes in %s and preserves expansion through layout changes',
  async (theme) => {
    await page.viewport(1000, 900);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    host = document.createElement('main');
    host.style.cssText =
      'max-width:620px;padding:24px;margin:auto;background:var(--background);color:var(--foreground)';
    document.body.append(host);
    const locate = vi.fn();
    dispose = render(
      () => (
        <AutomationChangeList
          changes={changes}
          definition={definition}
          locale="en-US"
          t={(key) => automationText('en-US', key)}
          onLocate={locate}
        />
      ),
      host,
    );
    await expect.element(page.getByText('48', { exact: true })).toBeVisible();
    await page
      .getByRole('button', {
        name: 'Inspect clusters / Check service health',
        exact: true,
      })
      .click();
    expect(locate).toHaveBeenCalledWith(['clusters', 'health']);
    const full = page.getByText('Show full content', { exact: true }).last();
    await full.click();
    expect(host.querySelectorAll('details[open]').length).toBe(1);
    await page.screenshot({
      path: `__screenshots__/changes-${theme}-1000.png`,
    });
    await page.viewport(390, 900);
    // Match the available panel width after the Desktop rail and sheet padding.
    host.style.maxWidth = '280px';
    await expect
      .poll(() => host.scrollWidth <= host.clientWidth + 1)
      .toBe(true);
    for (const header of host.querySelectorAll('.automation-change > header')) {
      const target = header.querySelector('.automation-change-target');
      const kind = header.querySelector('.automation-change-kind');
      if (target && kind) {
        expect(target.getBoundingClientRect().right).toBeLessThanOrEqual(
          kind.getBoundingClientRect().left - 8,
        );
      }
    }
    expect(host.querySelectorAll('details[open]').length).toBe(1);
    await page.screenshot({ path: `__screenshots__/changes-${theme}-390.png` });
  },
);
it('ships explicit matching edit vocabulary in every locale', () => {
  const keys = Object.keys(automationEditMessages['en-US']).sort();
  for (const copy of Object.values(automationEditMessages)) {
    expect(Object.keys(copy).sort()).toEqual(keys);
    expect(Object.values(copy).every((v) => v.trim().length > 0)).toBe(true);
  }
});
