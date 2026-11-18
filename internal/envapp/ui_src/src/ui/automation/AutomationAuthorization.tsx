import { For, Show, createMemo, createSignal } from "solid-js";
import { Checkbox } from "@floegence/floe-webapp-core/ui";
import { Check } from "lucide-solid";
import { automationAuthorizationMessages } from "./automationAuthorizationMessages";
import type { RedevenLocale } from "../i18n";

export type AuthorizationTool = { name: string; label?: string; schema: unknown; capabilities?: string[] };
const capabilities = ["readonly_local", "readonly_network", "mutation", "shell", "delegation", "open_world", "interaction", "other"] as const;

export function AutomationAuthorization(props: {
  tools: AuthorizationTool[];
  selected: string[];
  disabled: boolean;
  locale: RedevenLocale;
  t: (key: string) => string;
  onChange: (tools: string[]) => void;
}) {
  const [expanded, setExpanded] = createSignal(false);
  const [filter, setFilter] = createSignal("");
  const copy = () => automationAuthorizationMessages[props.locale];
  // Describe the exact selected allowlist using Flower's permission metadata.
  // This is presentation only: selecting a category never grants more tools.
  const scope = createMemo(() => {
    const selected = props.selected.flatMap(name => {
      const metadata = props.tools.find(tool => tool.name === name)?.capabilities;
      return metadata?.length ? metadata : ["other"];
    });
    return capabilities.filter(capability => selected.includes(capability));
  });
  return <section class="automation-authorization" aria-label={copy().scope}>
    <h3>{copy().scope}</h3>
    <ul class="automation-authorization-scope">
      <For each={scope()}>{capability => <li><Check size={14} aria-hidden="true" /><span>{copy()[capability]}</span></li>}</For>
      <Show when={!props.selected.length}><li>{copy().none}</li></Show>
    </ul>
    <details class="automation-disclosure" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><span>{copy().details}</span><span class="automation-authorization-count">{props.selected.length}</span></summary>
      <Show when={expanded()}>
        <input class="automation-tool-filter" type="search" aria-label={props.t("flow.findTool")} placeholder={props.t("flow.findTool")} value={filter()} onInput={event => setFilter(event.currentTarget.value)} />
        <div class="automation-authorization-tools">
          <For each={props.tools.filter(tool => `${tool.name} ${tool.label ?? ''}`.toLowerCase().includes(filter().toLowerCase()))}>{tool =>
            <Checkbox size="sm" label={tool.label || (["web_search_pages", "web_fetch"].includes(tool.name) ? props.t(`toolNames.${tool.name}`) : tool.name)} disabled={props.disabled}
              checked={props.selected.includes(tool.name)} onChange={checked => props.onChange(checked ? [...props.selected, tool.name] : props.selected.filter(name => name !== tool.name))} />
          }</For>
        </div>
      </Show>
    </details>
  </section>;
}
