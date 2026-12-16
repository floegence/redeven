import { createSignal, For, onCleanup, Show } from 'solid-js';
import { Check, Copy, AlertCircle } from '@floegence/floe-webapp-core/icons';
import { writeTextToClipboard } from '../clipboard';
import { useFlowerExtensions } from './context';

// Only render these examples for the matching bundled release. Package metadata
// and remote catalogs never supply commands or clipboard actions.
export function PluginExamples() {
  const { t } = useFlowerExtensions().i18n;
  const [result, setResult] = createSignal<{ key: string; ok: boolean }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request = 0;
  onCleanup(() => { request++; clearTimeout(timer); });
  async function copy(key: string) {
    const current = ++request;
    const ok = await writeTextToClipboard(t(key)).then(() => true, () => false);
    if (current !== request) return;
    clearTimeout(timer);
    setResult({ key, ok });
    timer = setTimeout(() => setResult(undefined), 2500);
  }
  return <div class="flower-plugin-examples">
    <For each={['plugins.exampleReview', 'plugins.exampleTests', 'plugins.exampleExplain']}>{key => {
      const feedback = () => result()?.key === key ? result() : undefined;
      return <button type="button" title={t('plugins.copyExample')} aria-label={t('plugins.copyExample') + ': ' + t(key)} onClick={() => void copy(key)}>
        <span>{t(key)}</span>
        <span aria-hidden="true"><Show when={feedback()} fallback={<Copy class="size-4" />}>{state => state().ok ? <Check class="size-4" /> : <AlertCircle class="size-4" />}</Show></span>
      </button>;
    }}</For>
    <span role="status" classList={{ 'sr-only': result()?.ok !== false }}>{result() && t(result()?.ok ? 'plugins.copied' : 'plugins.copyFailed')}</span>
  </div>;
}
