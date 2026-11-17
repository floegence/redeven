import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js";
import { Button, Checkbox, Dialog } from "@floegence/floe-webapp-core/ui";
import { Play } from "lucide-solid";
import { AutomationChoice } from "./AutomationChoice";
import type { Definition } from "./api";

type Property = {
  type?: string;
  title?: string;
  description?: string;
  enum?: unknown[];
  default?: unknown;
};
function objectFields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
export function AutomationRunInput(props: {
  open: boolean;
  busy: boolean;
  definition?: Definition;
  t: (key: string) => string;
  requiredMessage?: string;
  error?: string;
  onClose: () => void;
  onRun: (entry: string, input: unknown) => void;
}) {
  const [attempted, setAttempted] = createSignal(false);
  const [entry, setEntry] = createSignal("");
  const [input, setInput] = createSignal<unknown>({});
  const fields = () => objectFields(input());
  const [rawInput, setRawInput] = createSignal("{}");
  const [structured, setStructured] = createSignal<Record<string, string>>({});
  const [invalid, setInvalid] = createSignal<Record<string, boolean>>({});
  const schemaJSON = createMemo(() => JSON.stringify(props.definition?.input_schema ?? {}));
  const schema = createMemo(
    () => JSON.parse(schemaJSON()) as {
        properties?: Record<string, Property>;
        required?: string[];
      },
  );
  const entries = () =>
    props.definition?.nodes.filter((node) => node.kind === "trigger") ?? [];
  createEffect(on(() => props.open, open => {
    if (open) setEntry(entries()[0]?.id ?? "");
  }));
  createEffect(on(() => [props.open, entry()] as const, ([open, selected]) => {
    if (!open) return;
    const defaults = Object.fromEntries(
      Object.entries(schema().properties ?? {})
        .filter(([, property]) => property.default !== undefined || property.type === "boolean")
        .map(([key, property]) => [key, property.default !== undefined ? property.default : false]),
    );
    const triggerInput = entries().find(node => node.id === selected)?.trigger?.input;
    const values = triggerInput === undefined
      ? defaults
      : triggerInput && typeof triggerInput === "object" && !Array.isArray(triggerInput)
        ? { ...defaults, ...objectFields(triggerInput) }
        : triggerInput;
    setAttempted(false);
    setInput(values);
    setRawInput(JSON.stringify(values, null, 2));
    setInvalid({});
    setStructured(Object.fromEntries(Object.entries(objectFields(values)).map(([key, value]) => [key, JSON.stringify(value, null, 2)])));
  }));
  const change = (key: string, value: unknown) =>
    setInput((current) => {
      const next = { ...objectFields(current) };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  const missing = () => (schema().required ?? []).filter(key => fields()[key] === undefined || fields()[key] === "" || fields()[key] === null);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !props.busy) props.onClose();
      }}
      title={props.t("run")}
    >
      <form
        class="automation-run-input"
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (!missing().length && !Object.values(invalid()).some(Boolean)) props.onRun(entry(), input());
        }}
      >
        <Show when={entries().length > 1}>
          <AutomationChoice
            label={props.t("flow.trigger")}
            value={entry()}
            items={entries().map((node) => ({
              id: node.id,
              label: node.title,
            }))}
            disabled={props.busy}
            onChange={setEntry}
          />
        </Show>
        <For each={Object.entries(schema().properties ?? {})}>
          {([key, property]) => (
            <Show
              when={property.type !== "boolean"}
              fallback={
                <Checkbox
                  label={property.title || key}
                  checked={fields()[key] === true}
                  disabled={props.busy}
                  onChange={(value) => change(key, value)}
                />
              }
            >
              <Show
                when={!property.enum}
                fallback={
                  <AutomationChoice
                    label={property.title || key}
                    value={
                      fields()[key] === undefined
                        ? ""
                        : JSON.stringify(fields()[key])
                    }
                    disabled={props.busy}
                    items={property.enum!.map((value) => ({
                      id: JSON.stringify(value),
                      label: String(value),
                    }))}
                    onChange={(value) => change(key, JSON.parse(value))}
                  />
                }
              >
                <label class="automation-control-input">
                  <span>{property.title || key}</span>
                  <Show
                    when={
                      property.type !== "object" && property.type !== "array"
                    }
                    fallback={
                      <textarea
                        disabled={props.busy}
                        rows={4}
                        required={schema().required?.includes(key)}
                        value={structured()[key] ?? ""}
                        onInput={(event) => {
                          const raw = event.currentTarget.value;
                          setStructured(current => ({ ...current, [key]: raw }));
                          try {
                            change(key, raw.trim() ? JSON.parse(raw) : undefined);
                            setInvalid(current => ({ ...current, [key]: false }));
                            event.currentTarget.setCustomValidity("");
                          } catch {
                            setInvalid(current => ({ ...current, [key]: true }));
                            event.currentTarget.setCustomValidity(
                              props.t("flow.invalidJSON"),
                            );
                            event.currentTarget.reportValidity();
                          }
                        }}
                      />
                    }
                  >
                    <input
                      type={
                        property.type === "number" ||
                        property.type === "integer"
                          ? "number"
                          : "text"
                      }
                      step={property.type === "integer" ? 1 : "any"}
                      disabled={props.busy}
                      required={schema().required?.includes(key)}
                      value={String(fields()[key] ?? "")}
                      onInput={(event) => {
                        setInvalid(current => ({ ...current, [key]: event.currentTarget.validity.badInput }));
                        change(
                          key,
                          property.type === "number" ||
                            property.type === "integer"
                            ? event.currentTarget.value === "" ? undefined : event.currentTarget.valueAsNumber
                            : event.currentTarget.value,
                        );
                      }}
                    />
                  </Show>
                </label>
              </Show>
            </Show>
          )}
        </For>
        <Show
          when={
            !Object.keys(schema().properties ?? {}).length &&
            (props.definition?.input_schema || entries().some(node => node.trigger?.input !== undefined))
          }
        >
          <label class="automation-control-input">
            <span>{props.t("flow.runInput")}</span>
            <textarea
              rows={5}
              disabled={props.busy}
              value={rawInput()}
              onInput={(event) => {
                setRawInput(event.currentTarget.value);
                try {
                  const value: unknown = JSON.parse(event.currentTarget.value);
                  setInput(() => value);
                  setInvalid({});
                  event.currentTarget.setCustomValidity("");
                } catch {
                  setInvalid({ input: true });
                  event.currentTarget.setCustomValidity(
                    props.t("flow.invalidJSON"),
                  );
                  event.currentTarget.reportValidity();
                }
              }}
            />
          </label>
        </Show>
        <Show when={Object.values(invalid()).some(Boolean)}><p role="alert" class="automation-review-guidance">{props.t("flow.invalidJSON")}</p></Show>
        <Show when={attempted() && missing().length}><p role="alert" class="automation-review-guidance">{props.requiredMessage} {missing().map(key => schema().properties?.[key]?.title || key).join(", ")}</p></Show>
        <Show when={props.error}><p role="alert" class="automation-dialog-error">{props.error}</p></Show>
        <footer>
          <Button
            type="button"
            variant="ghost"
            disabled={props.busy}
            onClick={props.onClose}
          >
            {props.t("close")}
          </Button>
          <Button type="submit" disabled={props.busy || Object.values(invalid()).some(Boolean)}>
            <Play size={14} />
            {props.t("run")}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
