import { batch, createEffect, createSignal, onCleanup } from 'solid-js';
import { formatUnknownError } from '../../maintenance/shared';

const SAVE_DELAY_MS = 700;

export function createSettingsAutosave(canSave: () => boolean, save: () => Promise<unknown>, fallbackError: () => string) {
  const [revision, setRevision] = createSignal(0);
  const [savedRevision, setSavedRevision] = createSignal(0);
  const [saving, setSaving] = createSignal(false);
  const [savedAt, setSavedAt] = createSignal<number | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const dirty = () => revision() !== savedRevision();
  let dueAt = 0;

  function changed() {
    dueAt = Date.now() + SAVE_DELAY_MS;
    batch(() => {
      setError(null);
      setRevision(value => value + 1);
    });
  }

  createEffect(() => {
    const draft = revision();
    if (!dirty() || saving() || error() || !canSave()) return;
    const timer = window.setTimeout(async () => {
      if (draft !== revision() || !canSave()) return;
      setSaving(true);
      try {
        await save();
        // Acknowledging a previous draft never unblocks hydration over newer input.
        batch(() => {
          setSavedRevision(draft);
          if (draft === revision()) setSavedAt(Date.now());
        });
      } catch (cause) {
        setError(formatUnknownError(cause) || fallbackError());
      } finally {
        setSaving(false);
      }
    }, Math.max(0, dueAt - Date.now()));
    onCleanup(() => window.clearTimeout(timer));
  });
  return { dirty, saving, savedAt, error, changed, retry: () => setError(null) };
}
