import { createContext, createSignal, createUniqueId, onCleanup, onMount, useContext } from 'solid-js';
import { createContextSourceRegistry, type ContextMenuRequest } from '@floegence/floe-webapp-core/ui';

export type FlowerAskOwner = {
  disabled?: boolean;
  /** Freeze the target at menu opening; execution must still fence its lifetime. */
  prepare: (request: Pick<ContextMenuRequest, 'selection'>) => () => void;
};
type ReadOwner = () => FlowerAskOwner | undefined;
export type RegisterFlowerAsk = (read: ReadOwner) => () => void;
export function createFlowerAskPage() {
  const [reader, setReader] = createSignal<ReadOwner>();
  const register: RegisterFlowerAsk = read => {
    setReader(() => read);
    return () => setReader(current => current === read ? undefined : current);
  };
  return { read: () => reader()?.(), register };
}
export const createFlowerAskScopes = () => createContextSourceRegistry<FlowerAskOwner | undefined>(document);
export const FlowerAskScopes = createContext<ReturnType<typeof createFlowerAskScopes>>();

/** Bind a product's embedded conversation to its existing surface, including portals. */
export function createFlowerAskScope(read: ReadOwner, registerPage?: RegisterFlowerAsk): (element: HTMLElement) => void {
  const scopes = useContext(FlowerAskScopes);
  const id = createUniqueId();
  let element: HTMLElement;
  onMount(() => {
    const remove = scopes?.register({ id, element, read, activateOnInteraction: false });
    const release = registerPage?.(read);
    onCleanup(() => { remove?.(); release?.(); });
  });
  return node => { element = node; };
}
