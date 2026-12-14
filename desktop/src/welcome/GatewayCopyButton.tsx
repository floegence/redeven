import { Check, Copy } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import { createSignal, onCleanup, Show } from 'solid-js';
import { DesktopTooltip } from './DesktopTooltip';

/** Only the latest clipboard request can mark a row as copied. */
export function createGatewayClipboard() {
  const [copied, setCopied] = createSignal('');
  const [failed, setFailed] = createSignal(false);
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function reset() {
    attempt++;
    clearTimeout(timer);
    setCopied('');
    setFailed(false);
  }
  onCleanup(reset);
  async function copy(key: string, value: string) {
    reset();
    const current = attempt;
    try {
      await navigator.clipboard.writeText(value);
      if (current !== attempt) return;
      setCopied(key);
      timer = setTimeout(() => setCopied(''), 1800);
    } catch {
      if (current === attempt) setFailed(true);
    }
  }
  return { copy, copied, failed, reset };
}

/** Keep the accessible action name stable when the glyph changes to a check. */
export function GatewayCopyButton(props: Readonly<{
  label: string;
  copiedLabel: string;
  copied: boolean;
  disabled?: boolean;
  onCopy: () => void;
}>) {
  return <DesktopTooltip content={props.copied ? props.copiedLabel : props.label}>
    <Button size="icon" variant="ghost" class="redeven-gateway-copy" aria-label={props.label}
      disabled={props.disabled} onClick={props.onCopy}>
      <Show when={props.copied} fallback={<Copy aria-hidden="true" />}>
        <Check aria-hidden="true" class="redeven-gateway-copy-check" />
      </Show>
    </Button>
  </DesktopTooltip>;
}
