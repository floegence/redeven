import { createSignal, onCleanup, onMount } from 'solid-js';

// Floe owns gesture admission/release (including cancel and blur). Redi only
// observes its published DOM contract; it never starts another pointer owner.
export function createFlowerMotionState() {
  const media = typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const read = () => {
    if (media?.matches) return 'still';
    const hot = typeof document !== 'undefined' && document.documentElement.getAttribute('data-floe-hot-interaction')
      ?.split(/\s+/).some(kind => kind === 'drag' || kind === 'resize');
    return hot ? 'paused' : 'moving';
  };
  const [state, setState] = createSignal<'still' | 'paused' | 'moving'>(read());
  onMount(() => {
    const update = () => setState(read());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-floe-hot-interaction'] });
    media?.addEventListener('change', update);
    update();
    onCleanup(() => { observer.disconnect(); media?.removeEventListener('change', update); });
  });
  return state;
}

export function createFlowerMotionPreference() {
  const state = createFlowerMotionState();
  return () => state() !== 'moving';
}
