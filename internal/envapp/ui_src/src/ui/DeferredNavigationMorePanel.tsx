import { Show, Suspense, createMemo, lazy, type ComponentProps } from 'solid-js';

export type { NavigationMoreEntry } from './NavigationMorePanel';
const Panel = lazy(() => import('./NavigationMorePanel').then(module => ({ default: module.NavigationMorePanel })));

// Both shells keep the same panel alive after first use for exit motion and focus restoration.
export function NavigationMorePanel(props: ComponentProps<typeof Panel>) {
  const visited = createMemo<boolean>(previous => previous || props.open, false);
  return <Show when={visited()}><Suspense><Panel {...props}/></Suspense></Show>;
}
