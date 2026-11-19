import { createMemo } from "solid-js";
import { Dropdown } from "@floegence/floe-webapp-core/ui";
import { ChevronDown } from "lucide-solid";

/** A product property picker using the shared, keyboard-accessible menu. */
export function AutomationChoice(props: {
  label: string;
  value: string;
  placeholder?: string;
  items: { id: string; label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const label = createMemo(() => props.items.find(item => item.id === props.value)?.label || props.value || props.placeholder || "—");
  return <Dropdown class="automation-choice-container" triggerAriaLabel={props.label} triggerClass="automation-choice" disabled={props.disabled}
    value={props.value} items={props.items} onSelect={props.onChange}
    trigger={<><span>{label()}</span><ChevronDown size={14} aria-hidden="true" /></>} />;
}
