import { createContext, createUniqueId, onCleanup, onMount, useContext } from 'solid-js';
import { createContextSourceRegistry, type ContextMenuRequest } from '@floegence/floe-webapp-core/ui';

type FlowerAskOwner = {
  disabled?: boolean;
  /** Freeze the target at menu opening; execution must still fence its lifetime. */
  prepare: (request: ContextMenuRequest) => () => void;
};
export const createFlowerAskScopes = () => createContextSourceRegistry<FlowerAskOwner | undefined>(document);
export const FlowerAskScopes = createContext<ReturnType<typeof createFlowerAskScopes>>();

/** Bind a product's embedded conversation to its existing surface, including portals. */
export function createFlowerAskScope(read: () => FlowerAskOwner | undefined): (element: HTMLElement) => void {
  const scopes = useContext(FlowerAskScopes);
  const id = createUniqueId();
  let element: HTMLElement;
  onMount(() => {
    const remove = scopes?.register({ id, element, read, activateOnInteraction: false });
    onCleanup(() => remove?.());
  });
  return node => { element = node; };
}
