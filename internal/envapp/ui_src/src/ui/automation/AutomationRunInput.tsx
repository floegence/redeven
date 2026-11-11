import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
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
export function AutomationRunInput(props: {
  open: boolean;
  busy: boolean;
  definition?: Definition;
  t: (key: string) => string;
  onClose: () => void;
  onRun: (entry: string, input: Record<string, unknown>) => void;
}) {
  const [entry, setEntry] = createSignal("");
  const [input, setInput] = createSignal<Record<string, unknown>>({});
  const schema = createMemo(
    () =>
      (props.definition?.input_schema ?? {}) as {
        properties?: Record<string, Property>;
        required?: string[];
      },
  );
  const entries = () =>
    props.definition?.nodes.filter((node) => node.kind === "trigger") ?? [];
  createEffect(() => {
    if (!props.open) return;
    setEntry(entries()[0]?.id ?? "");
    setInput(
      Object.fromEntries(
        Object.entries(schema().properties ?? {})
          .filter(([, property]) => property.default !== undefined)
          .map(([key, property]) => [key, property.default]),
      ),
    );
  });
  const change = (key: string, value: unknown) =>
    setInput((current) => ({ ...current, [key]: value }));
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
          props.onRun(entry(), input());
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
                  checked={input()[key] === true}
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
                      input()[key] === undefined
                        ? ""
                        : JSON.stringify(input()[key])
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
                        onInput={(event) => {
                          try {
                            change(key, JSON.parse(event.currentTarget.value));
                            event.currentTarget.setCustomValidity("");
                          } catch {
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
                      value={String(input()[key] ?? "")}
                      onInput={(event) =>
                        change(
                          key,
                          property.type === "number" ||
                            property.type === "integer"
                            ? event.currentTarget.valueAsNumber
                            : event.currentTarget.value,
                        )
                      }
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
            props.definition?.input_schema
          }
        >
          <label class="automation-control-input">
            <span>{props.t("flow.runInput")}</span>
            <textarea
              rows={5}
              disabled={props.busy}
              value={JSON.stringify(input(), null, 2)}
              onInput={(event) => {
                try {
                  const value: unknown = JSON.parse(event.currentTarget.value);
                  if (
                    !value ||
                    typeof value !== "object" ||
                    Array.isArray(value)
                  )
                    throw new Error("object required");
                  setInput(value as Record<string, unknown>);
                  event.currentTarget.setCustomValidity("");
                } catch {
                  event.currentTarget.setCustomValidity(
                    props.t("flow.invalidJSON"),
                  );
                  event.currentTarget.reportValidity();
                }
              }}
            />
          </label>
        </Show>
        <footer>
          <Button
            type="button"
            variant="ghost"
            disabled={props.busy}
            onClick={props.onClose}
          >
            {props.t("close")}
          </Button>
          <Button type="submit" disabled={props.busy}>
            <Play size={14} />
            {props.t("run")}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
