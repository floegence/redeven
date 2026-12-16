import { Show, createSignal } from "solid-js";
import { request, type Contribution } from "./api";

export function AutomationEvidence(props: { path: string; label: string; error: string; contribution?: boolean }) {
  const [content, setContent] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  async function load() {
    if (content() || loading()) return;
    setLoading(true); setFailed(false);
    try {
      const value = await request<unknown>(props.path);
      const c = value as Contribution;
      setContent(props.contribution ? [c.text, JSON.stringify(c.data, null, 2)].filter(Boolean).join("\n") : JSON.stringify(value, null, 2));
    } catch { setFailed(true); } finally { setLoading(false); }
  }
  return <details class="automation-result-detail" onToggle={e => { if (e.currentTarget.open) void load(); }}>
    <summary>{props.label}</summary>
    <Show when={failed()}><p role="alert">{props.error}</p></Show>
    <pre tabIndex={0} aria-busy={loading()}>{content()}</pre>
  </details>;
}
