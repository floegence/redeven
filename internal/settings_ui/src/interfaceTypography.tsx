import { createContext, createEffect, createSignal, onCleanup, useContext, type JSX } from 'solid-js';

export const desktopTypographyKey = 'desktop:interface-typography';
type Typography = { family: string; percent: number };
const defaults: Typography = { family: '', percent: 100 };
function normalize(candidate?: Partial<Typography> | null): Typography {
  const {family, percent} = candidate ?? defaults;
  return {
    family: typeof family === 'string' && family.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(family) ? family.trim() : '',
    percent: typeof percent === 'number' && Number.isInteger(percent) && percent >= 80 && percent <= 150 ? percent : 100,
  };
}
type StorageOwner = Pick<Storage, 'getItem' | 'setItem'>;
const context = createContext<{ read: () => Typography; update: (patch: Partial<Typography>) => Typography }>();
export const useInterfaceTypography = () => useContext(context);

export function InterfaceTypographyProvider(props: { storage: StorageOwner | null; storageKey: string; children: JSX.Element }) {
  if (!props.storage) return props.children;
  const storage = props.storage;
  const load = () => {
    try { return normalize(JSON.parse(storage.getItem(props.storageKey) ?? 'null')); }
    catch { return defaults; }
  };
  const [read, set] = createSignal(load());
  const reload = () => set(load());
  const storageChanged = (event: StorageEvent) => { if (event.key === props.storageKey || event.key === null) reload(); };
  window.addEventListener('storage', storageChanged);
  window.addEventListener('focus', reload);
  const style = document.documentElement.style;
  createEffect(() => {
    const {family, percent} = read();
    if (family) style.setProperty('--font-sans', `${JSON.stringify(family)}, system-ui, sans-serif`);
    else style.removeProperty('--font-sans');
    if (percent !== 100) style.fontSize = `${percent}%`;
    else style.removeProperty('font-size');
  });
  onCleanup(() => {
    window.removeEventListener('focus', reload); window.removeEventListener('storage', storageChanged);
    style.removeProperty('--font-sans'); style.removeProperty('font-size');
  });
  const update = (patch: Partial<Typography>) => {
    const next = normalize({...load(), ...patch});
    storage.setItem(props.storageKey, JSON.stringify(next));
    set(next);
    return next;
  };
  return <context.Provider value={{read, update}}>{props.children}</context.Provider>;
}
