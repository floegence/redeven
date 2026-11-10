import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import {
  Button,
  InfiniteCanvas,
  SurfaceFloatingLayer,
} from "@floegence/floe-webapp-core/ui";
import {
  ArrowRight,
  Copy,
  FileOutput,
  FileText,
  GitBranch,
  GripVertical,
  Layers,
  Maximize2,
  Merge,
  Minus,
  MoreHorizontal,
  Plus,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from "lucide-solid";
import { FlowerIcon } from "../icons/FlowerIcon";
import { descendants, layoutNodes, type FlowNode } from "./api";
import { readUIStorageJSON, writeUIStorageJSON } from "../services/uiStorage";

export const nodeKinds: FlowNode["kind"][] = [
  "agent",
  "tool",
  "parallel",
  "condition",
  "join",
  "render",
  "deliver",
];
export function NodeIcon(props: { kind: FlowNode["kind"]; size?: number }) {
  const icons = {
    agent: FlowerIcon,
    tool: Wrench,
    parallel: Layers,
    condition: GitBranch,
    join: Merge,
    render: FileText,
    deliver: FileOutput,
  };
  return (
    <span class="automation-kind-icon" data-kind={props.kind}>
      {(() => {
        const Icon = icons[props.kind];
        return <Icon size={props.size ?? 16} />;
      })()}
    </span>
  );
}
export function FlowThumbnail(props: { nodes: FlowNode[] }) {
  return (
    <div class="automation-thumbnail" aria-hidden="true">
      <For each={props.nodes.slice(0, 5)}>
        {(node, index) => (
          <>
            <Show when={index() > 0}>
              <span class="automation-thumbnail-link" />
            </Show>
            <NodeIcon kind={node.kind} />
          </>
        )}
      </For>
      <Show when={props.nodes.length > 5}>
        <span class="automation-thumbnail-more">+{props.nodes.length - 5}</span>
      </Show>
    </div>
  );
}
export type Point = { x: number; y: number };
type View = Point & { scale: number };
export type CanvasControl = {
  positions: () => Record<string, Point>;
  restore: (positions: Record<string, Point>) => void;
  place: (id: string, point?: Point) => void;
};
const WIDTH = 248,
  HEIGHT = 128;
export function AutomationCanvas(props: {
  active: boolean;
  nodes: FlowNode[];
  selected: string;
  storageKey: string;
  canEdit: boolean;
  t: (key: string) => string;
  status: (id: string) => string;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onAdd: (kind: FlowNode["kind"], after?: string, point?: Point) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  onConnect: (source: string, target: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onControl: (control: CanvasControl | undefined) => void;
  onLayoutChange: (previous: Record<string, Point>) => void;
  onFlower: () => void;
  flowerDisabled: boolean;
}) {
  const stored = readUIStorageJSON(props.storageKey, null) as {
    viewport?: View;
    positions?: Record<string, Point>;
  } | null;
  const validPoint = (p: Point | undefined): p is Point =>
    !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const [view, setView] = createSignal<View>(
    validPoint(stored?.viewport) && Number.isFinite(stored!.viewport!.scale)
      ? {
          ...stored!.viewport!,
          scale: Math.min(2, Math.max(0.3, stored!.viewport!.scale)),
        }
      : { x: 60, y: 100, scale: 1 },
  );
  const [positions, setPositions] = createSignal<Record<string, Point>>(
    Object.fromEntries(
      Object.entries(stored?.positions ?? {}).filter(([, p]) => validPoint(p)),
    ),
  );
  const [linkSource, setLinkSource] = createSignal("");
  const [menu, setMenu] = createSignal<{
    id?: string;
    x: number;
    y: number;
    owner: HTMLElement;
    point: Point;
  }>();
  let host!: HTMLDivElement, menuElement: HTMLDivElement | undefined;
  let drag:
    | {
        id: string;
        pointer: number;
        x: number;
        y: number;
        start: Point;
        moved: boolean;
        element: HTMLElement;
        previous: Record<string, Point>;
      }
    | undefined;
  let suppressClick = false;
  const points = createMemo(() =>
    layoutNodes(props.nodes).map(({ node, x, y }) => ({
      node,
      ...(positions()[node.id] ?? { x: (x - 48) * 1.25, y: (y - 56) * 1.4 }),
    })),
  );
  const world = (x: number, y: number) => {
    const r = host.getBoundingClientRect();
    return {
      x: (x - r.left - view().x) / view().scale,
      y: (y - r.top - view().y) / view().scale,
    };
  };
  const center = () => ({
    x: (host.clientWidth / 2 - view().x) / view().scale - WIDTH / 2,
    y: (host.clientHeight / 2 - view().y) / view().scale - HEIGHT / 2,
  });
  const persist = () =>
    writeUIStorageJSON(props.storageKey, {
      viewport: view(),
      positions: positions(),
    });
  createEffect(persist);
  function fit() {
    if (!points().length) return;
    const left = Math.min(...points().map((p) => p.x)),
      top = Math.min(...points().map((p) => p.y));
    const width = Math.max(...points().map((p) => p.x + WIDTH)) - left,
      height = Math.max(...points().map((p) => p.y + HEIGHT)) - top;
    const scale = Math.max(
      0.3,
      Math.min(
        1,
        (host.clientWidth - 120) / width,
        (host.clientHeight - 180) / height,
      ),
    );
    setView({
      scale,
      x: (host.clientWidth - width * scale) / 2 - left * scale,
      y: (host.clientHeight - height * scale) / 2 - top * scale - 20,
    });
  }
  function zoom(factor: number) {
    setView((v) => {
      const scale = Math.max(0.3, Math.min(2, v.scale * factor)),
        ratio = scale / v.scale;
      return {
        scale,
        x: host.clientWidth / 2 - (host.clientWidth / 2 - v.x) * ratio,
        y: host.clientHeight / 2 - (host.clientHeight / 2 - v.y) * ratio,
      };
    });
  }
  let initialized = !!stored?.viewport,
    fitFrame = 0;
  createEffect(() => {
    if (props.nodes.length && !initialized) {
      initialized = true;
      fitFrame = requestAnimationFrame(fit);
    }
  });
  onCleanup(() => cancelAnimationFrame(fitFrame));
  onMount(() =>
    props.onControl({
      positions,
      restore: setPositions,
      place(id, point) {
        const layout = points().find((p) => p.node.id === id);
        const target = point ?? {
          x: layout?.x ?? center().x,
          y: layout?.y ?? center().y,
        };
        if (!point) {
          const occupied = points().filter((p) => p.node.id !== id);
          while (
            occupied.some(
              (p) =>
                Math.abs(p.x - target.x) < WIDTH + 32 &&
                Math.abs(p.y - target.y) < HEIGHT + 32,
            )
          )
            target.y += HEIGHT + 40;
        }
        setPositions((p) => ({ ...p, [id]: target }));
        setView((v) => ({
          ...v,
          x:
            Math.max(
              64,
              Math.min(
                host.clientWidth - WIDTH * v.scale - 64,
                v.x + target.x * v.scale,
              ),
            ) -
            target.x * v.scale,
          y:
            Math.max(
              80,
              Math.min(
                host.clientHeight - HEIGHT * v.scale - 120,
                v.y + target.y * v.scale,
              ),
            ) -
            target.y * v.scale,
        }));
      },
    }),
  );
  const dismiss = (restore = false) => {
    const owner = menu()?.owner;
    setMenu(undefined);
    if (restore) owner?.focus();
  };
  onMount(() => {
    const outside = (event: PointerEvent) => {
      if (menuElement && !menuElement.contains(event.target as Node)) dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    onCleanup(() => document.removeEventListener("pointerdown", outside, true));
  });
  const openMenu = (event: MouseEvent | KeyboardEvent, id?: string) => {
    event.preventDefault();
    event.stopPropagation();
    const owner = event.currentTarget as HTMLElement,
      bounds = owner.getBoundingClientRect();
    const x = event instanceof MouseEvent ? event.clientX : bounds.left + 24,
      y = event instanceof MouseEvent ? event.clientY : bounds.top + 24;
    if (id) props.onSelect(id);
    setMenu({ id, x, y, owner, point: world(x, y) });
    requestAnimationFrame(() =>
      menuElement
        ?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
        ?.focus(),
    );
  };
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    setPositions((p) => ({
      ...p,
      [drag!.id]: {
        x: drag!.start.x + dx / view().scale,
        y: drag!.start.y + dy / view().scale,
      },
    }));
  }
  function endDrag(cancel = false) {
    if (!drag) return;
    if (cancel) setPositions((p) => ({ ...p, [drag!.id]: drag!.start }));
    if (!cancel && drag.moved) props.onLayoutChange(drag.previous);
    suppressClick = drag.moved;
    if (drag.element.hasPointerCapture(drag.pointer))
      drag.element.releasePointerCapture(drag.pointer);
    drag = undefined;
  }
  createEffect(() => {
    if (!props.active) {
      endDrag(true);
      setLinkSource("");
      dismiss();
    }
  });
  onCleanup(() => props.onControl(undefined));
  function key(event: KeyboardEvent) {
    if (
      (event.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable=true]",
      )
    )
      return;
    if (event.key === "Escape") {
      endDrag(true);
      setLinkSource("");
      dismiss(true);
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (props.canEdit) {
        if (event.shiftKey) props.onRedo();
        else props.onUndo();
      }
    }
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      props.selected &&
      props.canEdit
    ) {
      event.preventDefault();
      props.onRemove(props.selected);
    }
  }
  return (
    <div
      class="automation-canvas"
      ref={host}
      onKeyDown={key}
      onDragOver={(event) => {
        if (event.dataTransfer?.types.includes("application/x-redeven-node"))
          event.preventDefault();
      }}
      onDrop={(event) => {
        const kind = event.dataTransfer?.getData(
          "application/x-redeven-node",
        ) as FlowNode["kind"];
        if (!props.canEdit || !nodeKinds.includes(kind)) return;
        event.preventDefault();
        props.onAdd(kind, undefined, world(event.clientX, event.clientY));
      }}
    >
      <InfiniteCanvas
        class="automation-infinite"
        ariaLabel={props.t("canvas")}
        viewport={view()}
        onViewportChange={setView}
        minScale={0.3}
        maxScale={2}
        onViewportInteractionStart={() => dismiss()}
        onCanvasPointerDown={() => {
          props.onSelect("");
          setLinkSource("");
        }}
        onCanvasContextMenu={(event) => {
          setMenu({
            x: event.clientX,
            y: event.clientY,
            point: { x: event.worldX, y: event.worldY },
            owner: host,
          });
          requestAnimationFrame(() =>
            menuElement
              ?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
              ?.focus(),
          );
        }}
      >
        <svg class="automation-edges" aria-hidden="true">
          <For each={points()}>
            {(target) => (
              <For each={target.node.depends_on}>
                {(id) => {
                  const source = () => points().find((p) => p.node.id === id);
                  return (
                    <Show when={source()}>
                      {(s) => (
                        <path
                          classList={{
                            "is-selected":
                              props.selected === id ||
                              props.selected === target.node.id,
                          }}
                          d={`M${s().x + WIDTH},${s().y + HEIGHT / 2} C${s().x + WIDTH + 52},${s().y + HEIGHT / 2} ${target.x - 52},${target.y + HEIGHT / 2} ${target.x},${target.y + HEIGHT / 2}`}
                        />
                      )}
                    </Show>
                  );
                }}
              </For>
            )}
          </For>
        </svg>
        <For each={props.nodes.map((n) => n.id)}>
          {(id) => {
            const point = () => points().find((p) => p.node.id === id)!;
            const node = () => point().node;
            const canConnect = () =>
              !!linkSource() &&
              linkSource() !== id &&
              !descendants(props.nodes, id).has(linkSource()) &&
              !node().depends_on.includes(linkSource());
            return (
              <div
                class="automation-node-wrap"
                style={{ left: `${point().x}px`, top: `${point().y}px` }}
                data-node-id={id}
                data-floe-canvas-interactive="true"
              >
                <button
                  type="button"
                  class="automation-node"
                  classList={{ selected: props.selected === id }}
                  aria-pressed={props.selected === id}
                  aria-label={node().title}
                  onClick={() => {
                    if (suppressClick) {
                      suppressClick = false;
                      return;
                    }
                    props.onEdit(id);
                  }}
                  onContextMenu={(event) => openMenu(event, id)}
                  onKeyDown={(event) => {
                    if (
                      props.canEdit &&
                      [
                        "ArrowLeft",
                        "ArrowRight",
                        "ArrowUp",
                        "ArrowDown",
                      ].includes(event.key)
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      props.onLayoutChange(positions());
                      const step = event.shiftKey ? 40 : 8;
                      setPositions((previous) => ({
                        ...previous,
                        [id]: {
                          x:
                            point().x +
                            (event.key === "ArrowLeft"
                              ? -step
                              : event.key === "ArrowRight"
                                ? step
                                : 0),
                          y:
                            point().y +
                            (event.key === "ArrowUp"
                              ? -step
                              : event.key === "ArrowDown"
                                ? step
                                : 0),
                        },
                      }));
                    }

                    if (
                      event.key === "ContextMenu" ||
                      (event.shiftKey && event.key === "F10")
                    )
                      openMenu(event, id);
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0 || !props.canEdit) return;
                    event.stopPropagation();
                    suppressClick = false;
                    props.onSelect(id);
                    dismiss();
                    drag = {
                      id,
                      pointer: event.pointerId,
                      x: event.clientX,
                      y: event.clientY,
                      start: { x: point().x, y: point().y },
                      moved: false,
                      element: event.currentTarget,
                      previous: positions(),
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={move}
                  onPointerUp={() => endDrag()}
                  onPointerCancel={() => endDrag(true)}
                >
                  <header>
                    <NodeIcon kind={node().kind} />
                    <span>{props.t(`kinds.${node().kind}`)}</span>
                    <GripVertical size={12} class="automation-node-grip" />
                  </header>
                  <strong>{node().title}</strong>
                  <footer>
                    <Show
                      when={props.status(id)}
                      fallback={
                        <span>
                          {node().instruction ||
                            (node().kind === "parallel"
                              ? `${props.t("concurrency")} · ${node().concurrency ?? 2}`
                              : node().kind === "tool"
                                ? props.t(`toolNames.${node().tool}`)
                                : "")}
                        </span>
                      }
                    >
                      <span
                        class="automation-status"
                        data-state={props.status(id)}
                      >
                        {props.t(`states.${props.status(id)}`)}
                      </span>
                    </Show>
                  </footer>
                </button>
                <button
                  class="automation-node-menu"
                  aria-label={props.t("stepActions")}
                  onClick={(event) => openMenu(event, id)}
                >
                  <MoreHorizontal size={15} />
                </button>
                <Show when={props.canEdit}>
                  <button
                    class="automation-port automation-port-in"
                    classList={{ available: canConnect() }}
                    disabled={!canConnect()}
                    aria-label={`${props.t("connectTo")} ${node().title}`}
                    onClick={() => {
                      if (canConnect()) {
                        props.onConnect(linkSource(), id);
                        setLinkSource("");
                      }
                    }}
                  />
                  <button
                    class="automation-port automation-port-out"
                    classList={{ active: linkSource() === id }}
                    aria-label={`${props.t("connectFrom")} ${node().title}`}
                    aria-pressed={linkSource() === id}
                    onClick={() => setLinkSource(linkSource() === id ? "" : id)}
                  >
                    <Plus size={10} />
                  </button>
                </Show>
              </div>
            );
          }}
        </For>
      </InfiniteCanvas>
      <Show when={linkSource()}>
        <div class="automation-canvas-hint" role="status">
          {props.t("connectHint")}
          <Button variant="ghost" size="xs" onClick={() => setLinkSource("")}>
            {props.t("close")}
          </Button>
        </div>
      </Show>
      <div class="automation-canvas-top-tools">
        <Button
          variant="ghost"
          size="sm"
          class="automation-design-trigger"
          disabled={props.flowerDisabled}
          onClick={props.onFlower}
        >
          <FlowerIcon size={18} />
          {props.t("flower")}
        </Button>
      </div>
      <nav class="automation-dock" aria-label={props.t("add")}>
        <For each={nodeKinds}>
          {(kind) => (
            <Button
              variant="ghost"
              size="icon"
              title={props.t(`kinds.${kind}`)}
              aria-label={props.t(`kinds.${kind}`)}
              disabled={!props.canEdit}
              draggable={props.canEdit}
              onDragStart={(event) =>
                event.dataTransfer?.setData("application/x-redeven-node", kind)
              }
              onClick={() => props.onAdd(kind, props.selected || undefined)}
            >
              <NodeIcon kind={kind} size={19} />
              <span class="automation-dock-tooltip">
                {props.t(`kinds.${kind}`)}
              </span>
            </Button>
          )}
        </For>
      </nav>
      <div class="automation-view-tools">
        <Button
          variant="ghost"
          size="icon"
          aria-label={props.t("zoomOut")}
          onClick={() => zoom(0.8)}
        >
          <Minus size={16} />
        </Button>
        <output>{Math.round(view().scale * 100)}%</output>
        <Button
          variant="ghost"
          size="icon"
          aria-label={props.t("zoomIn")}
          onClick={() => zoom(1.25)}
        >
          <Plus size={16} />
        </Button>
        <span class="automation-tool-divider" />
        <Button
          variant="ghost"
          size="icon"
          aria-label={props.t("fit")}
          onClick={fit}
        >
          <Maximize2 size={16} />
        </Button>
      </div>
      <Show when={menu()}>
        {(m) => (
          <SurfaceFloatingLayer
            position={{ x: m().x, y: m().y }}
            owner={m().owner}
            boundary={host}
            estimatedSize={{ width: 216, height: 260 }}
            class="automation-context-menu"
            role="menu"
            aria-label={props.t("stepActions")}
            layerRef={(element) => {
              menuElement = element;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                dismiss(true);
              }
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                const items = [
                    ...menuElement!.querySelectorAll<HTMLButtonElement>(
                      '[role="menuitem"]:not(:disabled)',
                    ),
                  ],
                  index = items.indexOf(
                    document.activeElement as HTMLButtonElement,
                  );
                items[
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (index +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length
                ]?.focus();
              }
            }}
          >
            <Show
              when={m().id}
              fallback={
                <For each={nodeKinds}>
                  {(kind) => (
                    <Button
                      variant="ghost"
                      role="menuitem"
                      disabled={!props.canEdit}
                      onClick={() => {
                        props.onAdd(kind, undefined, m().point);
                        dismiss();
                      }}
                    >
                      <NodeIcon kind={kind} />
                      {props.t(`kinds.${kind}`)}
                    </Button>
                  )}
                </For>
              }
            >
              <Button
                variant="ghost"
                role="menuitem"
                onClick={() => {
                  props.onEdit(m().id!);
                  dismiss();
                }}
              >
                <SlidersHorizontal size={15} />
                {props.t("editStep")}
              </Button>
              <Button
                variant="ghost"
                role="menuitem"
                disabled={!props.canEdit}
                onClick={() => {
                  props.onAdd("agent", m().id);
                  dismiss();
                }}
              >
                <ArrowRight size={15} />
                {props.t("add")}
              </Button>
              <Button
                variant="ghost"
                role="menuitem"
                disabled={!props.canEdit}
                onClick={() => {
                  props.onDuplicate(m().id!);
                  dismiss();
                }}
              >
                <Copy size={15} />
                {props.t("duplicate")}
              </Button>
              <Button
                variant="ghost-destructive"
                role="menuitem"
                disabled={!props.canEdit || props.nodes.length < 2}
                onClick={() => {
                  props.onRemove(m().id!);
                  dismiss();
                }}
              >
                <Trash2 size={15} />
                {props.t("remove")}
              </Button>
            </Show>
          </SurfaceFloatingLayer>
        )}
      </Show>
    </div>
  );
}
