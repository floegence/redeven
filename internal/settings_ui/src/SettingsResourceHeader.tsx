import { children, createContext, createEffect, onCleanup, Show, useContext, type JSX } from 'solid-js';

/** Product resource navigation is projected into the one retained dialog header. */
export type SettingsResourceHeaderContent = Readonly<{ path: JSX.Element; actions: JSX.Element; onBack?: () => void; onRoot?: () => void }>;
export const SettingsResourceHeaderContext = createContext<(content: SettingsResourceHeaderContent) => () => void>();

export function SettingsResourceHeader(props: { active: boolean; path?: JSX.Element; onBack?: () => void; onRoot?: () => void; children?: JSX.Element }) {
  const publish = useContext(SettingsResourceHeaderContext);
  const content = children(() => props.children);
  const path = children(() => props.path);
  // IMPORTANT: Only the presented exact resource may own the header. Retained
  // editors never duplicate popup owners or leave hidden actionable controls.
  createEffect(() => {
    if (publish && props.active) onCleanup(publish({ path: path(), actions: content(), onBack: props.onBack, onRoot: props.onRoot }));
  });
  return <Show when={!publish && props.active}><div class="settings-resource-header">{path()}{content()}</div></Show>;
}
