import { createEffect, createSignal, onCleanup, Show, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';
import { DirectoryPicker, FileOpenPicker, type DirectoryPickerProps, type FileOpenPickerProps, type PickerPanelProps } from '@floegence/floe-webapp-core/ui';
import { PathBreadcrumb } from '../widgets/FileBrowserPathBreadcrumb';

function PickerPath(props: PickerPanelProps & { render: (viewport: JSX.HTMLAttributes<HTMLDivElement>) => JSX.Element }) {
  const [viewport, setViewport] = createSignal<HTMLDivElement>();
  const [navigation, setNavigation] = createSignal<HTMLElement>();
  const [path, setPath] = createSignal('');
  const [root, setRoot] = createSignal('');
  createEffect(() => {
    const panel = viewport()?.closest('[data-filesystem-picker]');
    if (!panel) { setNavigation(); return; }
    const sync = () => {
      const current = panel.querySelector<HTMLButtonElement>('nav > button[aria-current="location"][title]');
      const nav = current?.parentElement;
      const first = nav?.querySelector(':scope > button[title="/"]');
      setPath(current?.title ?? '');
      setRoot(first?.textContent ?? '');
      setNavigation(first && nav ? nav : undefined);
    };
    const observer = new MutationObserver(sync);
    observer.observe(panel,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-current','title']});
    sync();
    onCleanup(() => observer.disconnect());
  });
  return <>{props.render({...props.scrollViewportProps, ref:(node:HTMLDivElement) => {
    setViewport(node);
    onCleanup(() => setViewport(current => current === node ? undefined : current));
  }})}
    <Show when={navigation()} keyed>{nav => <Portal mount={nav}>
      <PathBreadcrumb embedded class="pr-picker-path" path={path()} rootLabel={root()} navigate={destination => {
        const buttons = nav.querySelectorAll<HTMLButtonElement>(':scope > button[title]');
        Array.from(buttons).find(button => button.title === destination)?.click();
      }} />
    </Portal>}</Show>
  </>;
}

export function ProjectDirectoryPicker(props: DirectoryPickerProps) {
  return <PickerPath scrollViewportProps={props.scrollViewportProps} render={viewport =>
    <DirectoryPicker {...props} class="pr-directory-picker" scrollViewportProps={viewport} />} />;
}

export function ProjectFilePicker(props: FileOpenPickerProps) {
  return <PickerPath scrollViewportProps={props.scrollViewportProps} render={viewport =>
    <FileOpenPicker {...props} class="pr-file-picker" scrollViewportProps={viewport} />} />;
}
