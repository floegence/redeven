import '../index.css';
import './flower-feature.css';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { withModelDirectoryFixture } from '../../../../flower_ui/testing/modelDirectoryFixture';
import { adapter, liveBootstrap, renderSurfaceWithAdapter, thread, waitFor } from './FlowerSurface.media.test-support';

it.each([900, 390])('resumes the displayed execution only upon explicit activation at %ipx', async width => {
  await page.viewport(900, 800);
  let stopped = thread({ thread_id: 'resume-test', status: 'canceled' });
  const base = adapter(true);
  let current: FlowerRuntimeCurrentView = { ...liveBootstrap(stopped, 1).current, thread_id: stopped.thread_id, view_version: 1, activity: 'idle', turn_id: 'old-turn', run_id: 'old-run', last_outcome: 'cancelled', can_resume: true };
  let finish!: () => void;
  const resume = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const launch = vi.fn(base.launchTurn);
  const retry = vi.fn(base.retryThread);
  let saveModel!: () => void;
  const settings = await base.loadSettings();
  const profile = settings.model_profile!;
  const surface = renderSurfaceWithAdapter({ ...base, resumeThread: resume, launchTurn: launch, retryThread: retry,
    loadSettings: async () => withModelDirectoryFixture({ ...settings, model_profile: { ...profile, providers: profile.providers.map(provider => ({ ...provider, models: [...provider.models, { model_name: 'gpt-5-mini' }] })) } }),
    listThreads: async () => [stopped], persistDefaultModel: async () => settings,
    setThreadModel: async (_id, modelID) => {
      await new Promise<void>(resolve => { saveModel = resolve; });
      stopped = { ...stopped, model_id: modelID, settings_revision: 2 };
      current = { ...current, view_version: 2 };
      return { thread: applyFlowerRuntimeCurrentView(stopped, current), current };
    },
    loadThread: async () => ({ thread: applyFlowerRuntimeCurrentView(stopped, current), current }),
  });
  const primary = () => surface.querySelector<HTMLButtonElement>('.flower-chat-bottom-dock [data-flower-primary-action]');
  await waitFor(() => !!surface.querySelector('[data-thread-id="resume-test"] button'));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="resume-test"] button')!.click();
  await page.viewport(width, 800);
  await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'resume' && !primary()?.disabled);
  const editor = surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  expect(primary()!.getAttribute('aria-label')).toBe('Resume last task');
  editor.focus(); await userEvent.keyboard('{Enter}');
  expect(resume).not.toHaveBeenCalled();
  const draft = (value: string) => { editor.value = value; editor.dispatchEvent(new InputEvent('input', { bubbles: true })); };
  draft('New instruction'); await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'send');
  draft(''); await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'resume');
  const modelButton = () => document.querySelector<HTMLButtonElement>('button.flower-model-reasoning-model-trigger');
  if (!modelButton()) surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!.click();
  await waitFor(() => !!modelButton()); modelButton()!.click();
  const option = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-model-menu-item')).find(item => item.title.includes('gpt-5-mini'));
  await waitFor(() => !!option()); option()!.click();
  await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'resume' && primary()!.disabled);
  primary()!.click(); expect(resume).not.toHaveBeenCalled();
  saveModel(); await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'resume' && !primary()!.disabled);
  primary()!.focus(); await userEvent.keyboard('{Enter}'); primary()!.click();
  expect(resume.mock.calls).toEqual([['resume-test', { turn_id: 'old-turn', run_id: 'old-run', expected_settings_revision: 2 }]]);
  expect(primary()!.disabled).toBe(true);
  expect(launch).not.toHaveBeenCalled(); expect(retry).not.toHaveBeenCalled();
  current = { ...current, view_version: 3, activity: 'active', turn_id: 'new-turn', run_id: 'new-run', last_outcome: undefined, can_resume: undefined, run_progress: { phase: 'preparing' } };
  finish();
  await waitFor(() => primary()?.dataset.flowerPrimaryAction === 'stop');
});
