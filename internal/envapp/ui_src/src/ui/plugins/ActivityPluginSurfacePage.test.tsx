// @vitest-environment jsdom
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { ActivityPluginSurfacePage } from './ActivityPluginSurfacePage';
import type { PluginSurfaceLaunchTarget } from './pluginTypes';

vi.mock('./PluginSurfaceContainer', () => ({
  PluginSurfaceContainer: (props: { target: PluginSurfaceLaunchTarget; visible: boolean }) => {
    return <div data-visible={String(props.visible)} data-revision={props.target.expectedManagementRevision}>
      <iframe title="Plugin surface" /><input aria-label="Unsaved document" />
    </div>;
  },
}));

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); });

it('retains the page when reopening an equal target and forwards authoritative updates', () => {
  const initial: PluginSurfaceLaunchTarget = { pluginID: 'example.plugin', pluginInstanceID: 'instance', surfaceID: 'main', expectedManagementRevision: 1 };
  const [target, setTarget] = createSignal<PluginSurfaceLaunchTarget | null>(initial);
  const [visible, setVisible] = createSignal(true);
  const mount = document.createElement('div');
  document.body.append(mount);
  dispose = render(() => <ActivityPluginSurfacePage target={target} foreground={visible()}
    coordinator={{} as any} confirmationQueue={{} as any} registerClose={vi.fn()} onRetirementError={vi.fn()} />, mount);
  const frame = mount.querySelector('iframe');
  const editor = mount.querySelector('input')!;
  editor.value = 'Unsaved work';

  setVisible(false);
  setTarget({ ...initial });
  expect(mount.querySelector('iframe')).toBe(frame);
  expect(mount.querySelector('input')).toBe(editor);
  expect(editor.value).toBe('Unsaved work');
  expect(mount.querySelector('[data-visible]')?.getAttribute('data-visible')).toBe('false');
  setVisible(true);
  setTarget({ ...initial, expectedManagementRevision: 2 });
  expect(mount.querySelector('iframe')).toBe(frame);
  expect(mount.querySelector('[data-revision]')?.getAttribute('data-revision')).toBe('2');

  setTarget(null);
  expect(mount.querySelector('iframe')).toBeNull();
  setTarget({ ...initial, expectedManagementRevision: 3 });
  expect(mount.querySelector('iframe')).not.toBe(frame);
});
