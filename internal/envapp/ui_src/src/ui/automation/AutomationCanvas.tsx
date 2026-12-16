import {
  type JSX,
  For,
  Match,
  Show,
  Switch,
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
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleX,
  Copy,
  LoaderCircle,
  Maximize2,
  Minus,
  MoreHorizontal,
  Plus,
  FileCode2, FileImage, FileTerminal, FileText,
  SlidersHorizontal,
  Trash2,
} from "lucide-solid";
import { AttachFileIcon, NodeIcon } from "./AutomationNodeIcon";
export { NodeIcon } from "./AutomationNodeIcon";
import { FlowerIcon } from "../icons/FlowerIcon";
import { dependencies, descendants, referenceFromText, type FlowNode, type FlowReference } from "./api";
import { useI18n } from '../i18n';
import { weekdayChoices } from './calendarCadence';
import { canvasCopy } from './automationCanvasMessages';
import { layoutCanvas, NODE_WIDTH as WIDTH, NODE_HEIGHT as HEIGHT, type CanvasNode } from "./canvasLayout";
import { readUIStorageJSON, writeUIStorageJSON } from "../services/uiStorage";

export const legacyNodeKinds: FlowNode["kind"][] = ["agent", "tool", "parallel", "condition", "join", "render", "deliver"];
export const nodeKinds: FlowNode["kind"][] = ["trigger", "task", "parallel", "condition", "loop", "wait"];
function ExecutionMark(props: { state: string }) {
  const active = () => ["submitted", "running", "dispatching"].includes(props.state);
  const paused = () => ["waiting", "review", "canceling"].includes(props.state);
  const attention = () => ["unknown", "blocked", "partial"].includes(props.state);
  return <Show when={active() || paused() || attention() || props.state === "completed" || props.state === "failed"}>
    <span class="automation-execution-mark" classList={{ "is-active": active() }} aria-hidden="true">
      <Switch>
        <Match when={active()}><LoaderCircle size={18} /></Match>
        <Match when={props.state === "completed"}><CircleCheck size={18} /></Match>
        <Match when={props.state === "failed"}><CircleX size={18} /></Match>
        <Match when={paused()}><CirclePause size={18} /></Match>
        <Match when={attention()}><CircleAlert size={18} /></Match>
      </Switch>
    </span>
  </Show>;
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
export type CanvasSubject = { kind: "node"; id: string } | { kind: "edge"; source: string; target: string };
type View = Point & { scale: number };
export type CanvasControl = {
  positions: () => Record<string, Point>;
  restore: (positions: Record<string, Point>) => void;
  place: (id: string, point?: Point) => void;
};
export function AutomationCanvas(props: {
  active: boolean;
  inspect?: boolean;
  initialMinScale?: number;
  progress?: (id: string) => JSX.Element;
  blockCount?: (id: string) => number;
  legacy?: boolean;
  nested?: boolean;
  nodes: FlowNode[];
  attachments?: FlowReference[];
  onAttach?: () => void;
  onRemoveAttachment?: (id: string) => void;
  onAttachmentLink?: (id: string, target: string, linked: boolean) => void;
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
  onDisconnect?: (source: string, target: string) => void;
  triggerEnabled?: (id: string) => boolean;
  onReference?: (id: string, reference: NonNullable<FlowNode["references"]>[number]) => void;
  summary?: (id: string) => string;
  detail?: (id: string) => string;
  expanded?: ReadonlySet<string>;
  onOpenBlock?: (id: string) => void;
  onAddInBlock?: (id: string, kind?: FlowNode["kind"], point?: Point) => void;
  renderBlockControls?: (id: string) => JSX.Element;
  onUndo: () => void;
  onRedo: () => void;
  onControl: (control: CanvasControl | undefined) => void;
  onLayoutChange: (previous: Record<string, Point>) => void;
  onFlower: () => void;
  prepareAsk?: (subject?: CanvasSubject) => () => void;
  flowerDisabled: boolean;
  flowerOpening?: boolean;
}) {
  const i18n = useI18n();
  const fileKey = (id:string) => `@file:${id}`;
  const isFile = (id:string) => id.startsWith('@file:');
  const incoming = (node?:FlowNode) => [...dependencies(node), ...(node?.attachment_ids ?? []).map(fileKey)];
  const connect = (source:string, target:string) => isFile(source) ? props.onAttachmentLink?.(source.slice(6),target,true) : props.onConnect(source,target);
  const disconnect = (source:string, target:string) => isFile(source) ? props.onAttachmentLink?.(source.slice(6),target,false) : props.onDisconnect?.(source,target);
  const editable = () => props.canEdit && !props.inspect;
  const kinds = () => props.legacy ? legacyNodeKinds : nodeKinds.filter(kind => !props.nested || kind !== "trigger");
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
  const [linkPreview, setLinkPreview] = createSignal<Point>();
  const [linkTarget, setLinkTarget] = createSignal("");
  const [selectedEdge, setSelectedEdge] = createSignal<{ source: string; target: string }>();
  createEffect(() => {
    const edge = selectedEdge();
    if (edge && (props.selected || !incoming(allNodes().find(node => node.id === edge.target)).includes(edge.source))) setSelectedEdge(undefined);
  });
  let linkDrag: { pointer: number; element: HTMLElement; x: number; y: number; moved: boolean } | undefined;
  let suppressLinkClick = false;
  const validLink = (source: string, target: string) => {
    const node = allNodes().find(n => n.id === target);
    if (!source || !node || isFile(target) || incoming(node).includes(source)) return false;
    return isFile(source) ? node.kind === 'task' : source !== target && sameScope(source,target) && !descendants(allNodes(),target).has(source) && node.kind !== 'trigger';
  };
  const triggerSummary = (node: FlowNode) => {
    const cadence = node.trigger?.cadence;
    if (!cadence) return props.t(`flow.${node.trigger?.mode ?? "manual"}`);
    if (cadence.kind === 'daily' || cadence.kind === 'weekly') {
      const day = cadence.kind === 'weekly' ? ` · ${weekdayChoices(i18n.locale())[(cadence.weekday ?? 1)-1]?.label ?? '—'}` : '';
      return `${props.t(cadence.kind)}${day} ${String(cadence.hour ?? 0).padStart(2, '0')}:${String(cadence.minute ?? 0).padStart(2, '0')} · ${cadence.timezone}`;
    }
    const seconds = (cadence.interval_ms ?? 60000) / 1000;
    const interval = seconds % 3600 === 0 ? `${seconds / 3600} ${props.t("hours")}` : seconds % 60 === 0 ? `${seconds / 60} ${props.t("minutes")}` : `${seconds} ${props.t("seconds")}`;
    return `${props.t(cadence.kind === "completion" ? "flow.completion" : "interval")} · ${interval}`;
  };
  const curve = (source: Point, target: Point) => {
    if (target.x - source.x < 40 && Math.abs(target.y - source.y) > HEIGHT + 32) {
      const direction = Math.sign(target.y - source.y), radius = 16;
      const right = source.x + 36, left = target.x - 36, middle = (source.y + target.y) / 2;
      return `M${source.x},${source.y} H${right - radius} Q${right},${source.y} ${right},${source.y + direction * radius} V${middle - direction * radius} Q${right},${middle} ${right - radius},${middle} H${left + radius} Q${left},${middle} ${left},${middle + direction * radius} V${target.y - direction * radius} Q${left},${target.y} ${left + radius},${target.y} H${target.x}`;
    }
    const reach = Math.max(40, Math.min(180, Math.abs(target.x - source.x) * .5));
    return `M${source.x},${source.y} C${source.x + reach},${source.y} ${target.x - reach},${target.y} ${target.x},${target.y}`;
  };
  function moveLink(event: PointerEvent) {
    if (!linkDrag || event.pointerId !== linkDrag.pointer) return;
    linkDrag.moved ||= Math.hypot(event.clientX - linkDrag.x, event.clientY - linkDrag.y) > 4;
    const at = world(event.clientX, event.clientY);
    const target = visiblePoints().filter(p => validLink(linkSource(), p.node.id)).map(p => ({ ...p, distance: Math.hypot(p.x - at.x, connectionY(p) - at.y) })).sort((a, b) => a.distance - b.distance)[0];
    const snapped = target && target.distance * view().scale < 30;
    setLinkTarget(snapped ? target.node.id : "");
    setLinkPreview(snapped ? { x: target.x, y: connectionY(target) } : at);
  }
  function endLink(cancel = false) {
    if (!linkDrag) return;
    const moved = linkDrag.moved;
    suppressLinkClick = moved;
    if (!cancel && moved && linkTarget()) connect(linkSource(), linkTarget());
    if (linkDrag.element.hasPointerCapture(linkDrag.pointer)) linkDrag.element.releasePointerCapture(linkDrag.pointer);
    linkDrag = undefined; setLinkPreview(undefined); setLinkTarget("");
    if (moved || cancel) setLinkSource("");
  }
  const [menu, setMenu] = createSignal<{
    id?: string;
    edge?: { source: string; target: string };
    ask?: () => void;
    x: number;
    y: number;
    owner: HTMLElement | SVGElement;
    point: Point;
  }>();
  let host!: HTMLDivElement, menuElement: HTMLDivElement | undefined;
  let drag:
    | {
        id: string;
        pointer: number;
        x: number;
        y: number;
        moved: boolean;
        element: HTMLElement;
        previous: Record<string, Point>;
      }
    | undefined;
  let suppressClick = false;
  const [reflow, setReflow] = createSignal(false);
  let reflowTimer: ReturnType<typeof setTimeout> | undefined;
  let previousExpansion = "";
  createEffect(() => {
    const current = [...(props.expanded ?? [])].sort().join("|");
    if (current === previousExpansion) return;
    previousExpansion = current;
    setReflow(true);
    clearTimeout(reflowTimer);
    reflowTimer = setTimeout(() => setReflow(false), 300);
  });
  onCleanup(() => clearTimeout(reflowTimer));
  const expanded = () => props.expanded ?? new Set<string>();
  const points = createMemo(() => {
    const tasks = layoutCanvas(props.nodes, positions(), expanded(), props.inspect ? 176 : HEIGHT, props.inspect);
    const files: CanvasNode[] = (props.attachments ?? []).map((file,i) => {
      const id = fileKey(file.id), base = positions()[id] ?? {x:-WIDTH-84, y:i*112};
      return {...base, base, node:{id,kind:'task',title:file.label},width:WIDTH,height:80,visible:true,ancestors:[]};
    });
    return [...tasks,...files];
  });
  const connectionY = (point: CanvasNode) => point.y + (expanded().has(point.node.id) ? HEIGHT : point.height) / 2;
  const visiblePoints = () => points().filter(point => point.visible);
  const allNodes = () => points().map(point => point.node);
  const renderedIDs = createMemo<Set<string>>(previous => new Set(points().filter(point => point.visible || previous?.has(point.node.id)).map(point => point.node.id)));
  const sameScope = (source: string, target: string) => points().find(point => point.node.id === source)?.parent === points().find(point => point.node.id === target)?.parent;
  createEffect(() => {
    const missing = points().filter(point => !positions()[point.node.id]);
    if (missing.length) setPositions(previous => ({ ...previous, ...Object.fromEntries(missing.map(point => [point.node.id, point.base])) }));
  });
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
  function fit(initial = false) {
    if (!visiblePoints().length) return;
    const left = Math.min(...visiblePoints().map((p) => p.x)),
      top = Math.min(...visiblePoints().map((p) => p.y));
    const width = Math.max(...visiblePoints().map((p) => p.x + p.width)) - left,
      height = Math.max(...visiblePoints().map((p) => p.y + p.height)) - top;
    const scale = Math.max(
      initial && props.inspect ? props.initialMinScale ?? 0.85 : 0.3,
      Math.min(
        1,
        (host.clientWidth - 120) / width,
        (host.clientHeight - 180) / height,
      ),
    );
    setView({
      scale,
      x: Math.max(40, (host.clientWidth - width * scale) / 2) - left * scale,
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
      fitFrame = requestAnimationFrame(() => fit(true));
    }
  });
  onCleanup(() => cancelAnimationFrame(fitFrame));
  onMount(() =>
    props.onControl({
      positions,
      restore: setPositions,
      place(id, point) {
        const layout = points().find((p) => p.node.id === id);
        const offset = { x: (layout?.x ?? 0) - (layout?.base.x ?? 0), y: (layout?.y ?? 0) - (layout?.base.y ?? 0) };
        const target = point ? { x: point.x - offset.x, y: point.y - offset.y } : {
          x: layout?.base.x ?? center().x,
          y: layout?.base.y ?? center().y,
        };
        if (!point) {
          const occupied = points().filter((p) => p.node.id !== id && p.parent === layout?.parent);
          while (
            occupied.some(
              (p) =>
                Math.abs(p.base.x - target.x) < WIDTH + 32 &&
                Math.abs(p.base.y - target.y) < HEIGHT + 32,
            )
          )
            target.y += HEIGHT + 40;
        }
        setPositions((p) => ({ ...p, [id]: target }));
        const placed = points().find(p => p.node.id === id) ?? target;
        setView((v) => ({
          ...v,
          x:
            Math.max(
              64,
              Math.min(
                host.clientWidth - WIDTH * v.scale - 64,
                v.x + placed.x * v.scale,
              ),
            ) -
            placed.x * v.scale,
          y:
            Math.max(
              80,
              Math.min(
                host.clientHeight - HEIGHT * v.scale - 120,
                v.y + placed.y * v.scale,
              ),
            ) -
            placed.y * v.scale,
        }));
      },
    }),
  );
  const dismiss = (restore = false) => {
    const owner = menu()?.owner;
    setMenu(undefined);
    if (restore) (owner?.isConnected ? owner : host)?.focus({ preventScroll: true });
  };
  onMount(() => {
    const outside = (event: PointerEvent) => {
      if (menuElement && !menuElement.contains(event.target as Node)) dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    onCleanup(() => document.removeEventListener("pointerdown", outside, true));
  });
  const openMenu = (event: MouseEvent | KeyboardEvent, id?: string, edge?: { source: string; target: string }) => {
    event.preventDefault();
    event.stopPropagation();
    const owner = event.currentTarget as HTMLElement | SVGElement,
      bounds = owner.getBoundingClientRect();
    const x = event instanceof MouseEvent ? event.clientX : bounds.left + 24,
      y = event instanceof MouseEvent ? event.clientY : bounds.top + 24;
    props.onSelect(id ?? "");
    setSelectedEdge(edge);
    setLinkSource("");
    const ask = props.prepareAsk?.(edge ? { kind: "edge", ...edge } : id ? { kind: "node", id } : undefined);
    setMenu({ id, edge, ask, x, y, owner, point: world(x, y) });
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
        x: drag!.previous[drag!.id].x + dx / view().scale,
        y: drag!.previous[drag!.id].y + dy / view().scale,
      },
    }));
  }
  function endDrag(cancel = false) {
    if (!drag) return;
    if (cancel) setPositions(drag.previous);
    if (!cancel && drag.moved) props.onLayoutChange(drag.previous);
    suppressClick = drag.moved;
    if (drag.element.hasPointerCapture(drag.pointer))
      drag.element.releasePointerCapture(drag.pointer);
    drag = undefined;
  }
  createEffect(() => {
    if (!props.active) {
      endDrag(true);
      endLink(true);
      setLinkSource("");
      dismiss();
    }
  });
  onCleanup(() => { endLink(true); props.onControl(undefined); });
  function key(event: KeyboardEvent) {
    if (
      (event.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable=true]",
      )
    )
      return;
    if (event.key === "Escape") {
      endDrag(true);
      endLink(true);
      setLinkSource("");
      dismiss(true);
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (editable()) {
        if (event.shiftKey) props.onRedo();
        else props.onUndo();
      }
    }
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      (props.selected || selectedEdge()) &&
      editable()
    ) {
      event.preventDefault();
      const edge = selectedEdge();
      if (edge) { disconnect(edge.source, edge.target); setSelectedEdge(undefined); host.focus({ preventScroll: true }); } else props.onRemove(props.selected);
    }
  }
  return (
    <div
      class="automation-canvas"
      data-active={props.active !== false}
      classList={{ "automation-canvas-inspect": props.inspect, "automation-canvas-reflow": reflow() }}
      tabIndex={-1}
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
        if (!editable() || !(props.legacy ? legacyNodeKinds : nodeKinds).includes(kind)) return;
        event.preventDefault();
        const point = world(event.clientX, event.clientY);
        const block = visiblePoints().filter(item => expanded().has(item.node.id) && item.node.steps && point.x >= item.x && point.x <= item.x + item.width && point.y >= item.y && point.y <= item.y + item.height).sort((a, b) => b.ancestors.length - a.ancestors.length)[0];
        if (block) { if (kind !== "trigger") props.onAddInBlock?.(block.node.id, kind, point); }
        else props.onAdd(kind, undefined, point);
      }}
    >
      <InfiniteCanvas
        class="automation-infinite"
        interactiveSelector='[data-floe-canvas-interactive="true"], [data-floe-surface="floating"]'
        ariaLabel={props.t("canvas")}
        viewport={view()}
        onViewportChange={setView}
        minScale={0.3}
        maxScale={2}
        onViewportInteractionStart={() => dismiss()}
        onCanvasPointerDown={() => {
          props.onSelect("");
          setSelectedEdge(undefined);
          setLinkSource("");
        }}
        onCanvasContextMenu={(event) => {
          if (props.inspect) return;
          props.onSelect("");
          setSelectedEdge(undefined);
          setLinkSource("");
          setMenu({
            x: event.clientX,
            y: event.clientY,
            point: { x: event.worldX, y: event.worldY },
            ask: props.prepareAsk?.(),
            owner: host,
          });
          requestAnimationFrame(() =>
            menuElement
              ?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')
              ?.focus(),
          );
        }}
      >
        {viewport => <>
        <For each={allNodes().filter(node => node.steps).map(node => node.id)}>{id => {
          const point = () => points().find(item => item.node.id === id)!;
          return <div class="automation-block-frame" data-state={props.inspect ? props.status(id) : undefined} classList={{ "is-expanded": expanded().has(id), "is-hidden": !point().visible, "is-selected": props.selected === id }} style={{ left: `${point().x}px`, top: `${point().y}px`, width: `${point().width}px`, height: `${point().height}px` }} aria-hidden="true" />;
        }}</For>
        <svg class="automation-edges" style={{ "--automation-edge-hit-width": `${18 / viewport().scale}px` }}>
          <For each={allNodes().map(node => node.id)}>{targetID => {
            const target = () => points().find(point => point.node.id === targetID)!;
            return <For each={incoming(target().node)}>{id => {
            const source = () => points().find(p => p.node.id === id);
            const path = () => source() ? curve({ x: source()!.x + source()!.width, y: connectionY(source()!) }, { x: target().x, y: connectionY(target()) }) : "";
            const chosen = () => selectedEdge()?.source === id && selectedEdge()?.target === target().node.id;
            return <Show when={source() && source()!.visible && target().visible}><g classList={{ "is-selected": chosen() }} role={props.inspect ? "img" : "button"} tabindex={props.inspect ? undefined : "0"} aria-label={`${source()!.node.title} → ${target().node.title}`} aria-pressed={props.inspect ? undefined : chosen()} data-floe-canvas-interactive="true" onContextMenu={event => openMenu(event, undefined, { source: id, target: target().node.id })}
              onPointerDown={event => { event.stopPropagation(); if (event.button !== 0) return; dismiss(); props.onSelect(""); setLinkSource(""); setSelectedEdge({ source: id, target: target().node.id }); event.currentTarget.focus({ preventScroll: true }); }} onKeyDown={event => {
                if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event, undefined, { source: id, target: target().node.id }); if (event.key === "Enter" || event.key === " ") { event.preventDefault(); props.onSelect(""); setSelectedEdge({ source: id, target: target().node.id }); } if ((event.key === "Delete" || event.key === "Backspace") && editable()) { event.preventDefault(); event.stopPropagation(); disconnect(id, target().node.id); setSelectedEdge(undefined); host.focus({ preventScroll: true }); } }}>
              <path d={path()} class="automation-edge-line" stroke-dasharray={isFile(id) ? '5 5' : undefined} data-state={props.inspect ? props.status(target().node.id) : undefined} classList={{ "is-selected": chosen() || props.selected === id || props.selected === target().node.id }} />
              <path d={path()} class="automation-edge-hit" />
              <Show when={target().node.branches?.[id]}><text x={(source()!.x + source()!.width + target().x) / 2} y={(connectionY(source()!) + connectionY(target())) / 2 - 9}>{props.t(target().node.branches?.[id] === "true" ? "flow.matches" : "flow.otherwise")}</text></Show>
            </g></Show>;
          }}</For>; }}</For>
          <Show when={linkPreview()}>{target => { const source = () => points().find(p => p.node.id === linkSource()); return <Show when={source()}><path class="automation-edge-preview" d={curve({ x: source()!.x + source()!.width, y: connectionY(source()!) }, target())} /></Show>; }}</Show>
        </svg>
        <For each={(props.attachments ?? []).map(f => f.id)}>{key => {
          const id = fileKey(key), point = () => points().find(p => p.node.id === id)!, label = () => point().node.title;
          const ext = () => label().includes('.') ? label().split('.').at(-1)!.toLowerCase() : '';
          const icon = () => /^(png|jpg|jpeg|webp|gif|svg|avif)$/.test(ext()) ? FileImage : /^(sh|ps1|bash|zsh|bat)$/.test(ext()) ? FileTerminal : /^(go|tsx?|jsx?|py|rs|java|c|cpp|rb|sql)$/.test(ext()) ? FileCode2 : FileText;
          return <div class="automation-node-wrap automation-attachment-node" data-floe-canvas-interactive="true" style={{left:`${point().x}px`,top:`${point().y}px`,width:`${WIDTH}px`,height:'80px'}}>
            <div class="automation-material-body" onPointerDown={e => { if (!editable() || e.button !== 0) return; e.stopPropagation(); drag={id,pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false,element:e.currentTarget,previous:positions()}; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={() => endDrag()} onPointerCancel={() => endDrag(true)}>
              <span class="automation-material-icon">{(() => {const Icon=icon();return <Icon size={22}/>;})()}</span><span><strong title={label()}>{label()}</strong><small>{ext().toUpperCase() || props.t('flow.file')}</small></span>
            </div>
            <Show when={editable()}><button class="automation-material-remove" aria-label={`${i18n.t('common.actions.delete')} ${label()}`} title={i18n.t('common.actions.delete')} onClick={() => props.onRemoveAttachment?.(key)}><Trash2 size={14}/></button>
              <button class="automation-port automation-port-out" aria-label={`${props.t('connectFrom')} ${label()}`} aria-pressed={linkSource() === id} classList={{active:linkSource() === id}} onPointerDown={e => {if(e.button !== 0)return;e.stopPropagation();setLinkSource(id);setSelectedEdge(undefined);linkDrag={pointer:e.pointerId,element:e.currentTarget,x:e.clientX,y:e.clientY,moved:false};e.currentTarget.setPointerCapture(e.pointerId);}} onPointerMove={moveLink} onPointerUp={() => endLink()} onPointerCancel={() => endLink(true)} onClick={() => {if(suppressLinkClick){suppressLinkClick=false;return;}setLinkSource(id);}}/>
            </Show>
          </div>;
        }}</For>
        <For each={allNodes().filter(node => !isFile(node.id) && renderedIDs().has(node.id)).map((n) => n.id)}>
          {(id) => {
            const point = () => points().find((p) => p.node.id === id)!;
            const node = () => point().node;
            const canConnect = () => validLink(linkSource(), id);
            return (
              <div
                class="automation-node-wrap"
                classList={{ "is-expanded": expanded().has(id) && !!node().steps, "is-hidden": !point().visible }}
                inert={!point().visible} aria-hidden={!point().visible || undefined}
              onDragOver={event => { if (editable() && props.onReference && event.dataTransfer?.types.some(type => ["text/plain", "text/uri-list"].includes(type))) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
              onDrop={event => { if (!editable() || !props.onReference) return; const reference = referenceFromText(event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain") || ""); if (reference) { event.preventDefault(); event.stopPropagation(); props.onReference(node().id, reference); } }}
                style={{ left: `${point().x}px`, top: `${point().y}px`, width: `${point().width}px` }}
                data-node-id={id}
                data-floe-canvas-interactive="true"
              >
                <button
                  type="button"
                  class="automation-node"
                  data-state={props.inspect ? props.status(id) : undefined}
                  classList={{ selected: props.selected === id, "is-block": !!node().steps, "is-link-target": linkTarget() === id }}
                  aria-pressed={props.selected === id}
                  aria-label={node().title}
                  aria-description={props.inspect && props.status(id) ? props.t(`states.${props.status(id)}`) : undefined}
                  onClick={() => {
                    if (suppressClick) {
                      suppressClick = false;
                      return;
                    }
                    if (isFile(linkSource()) && canConnect()) {connect(linkSource(),id); setLinkSource(''); return;}
                    setSelectedEdge(undefined);
                    props.onEdit(id);
                  }}
                  onContextMenu={(event) => openMenu(event, id)}
                  onKeyDown={(event) => {
                    if (
                      editable() &&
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
                            point().base.x +
                            (event.key === "ArrowLeft"
                              ? -step
                              : event.key === "ArrowRight"
                                ? step
                                : 0),
                          y:
                            point().base.y +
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
                    if (event.button !== 0 || !editable()) return;
                    event.stopPropagation();
                    suppressClick = false;
                    setReflow(false);
                    props.onSelect(id);
                    setSelectedEdge(undefined);
                    dismiss();
                    drag = {
                      id,
                      pointer: event.pointerId,
                      x: event.clientX,
                      y: event.clientY,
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
                    <strong title={node().title}>{node().title}</strong>
                    <Show when={props.inspect}><ExecutionMark state={props.status(id)} /></Show>
                  </header>
                  <Show when={node().references?.length}><span class="automation-node-references"><For each={node().references?.slice(0, 2)}>{reference => <span>{reference.label}</span>}</For><Show when={(node().references?.length ?? 0) > 2}><span>+{node().references!.length - 2}</span></Show></span></Show>
                  <Show when={props.inspect && !expanded().has(id)}><p class="automation-node-summary" classList={{ "is-result": !!props.summary?.(id) }}>
                    {props.summary?.(id) || node().instruction || (node().kind === "trigger" ? triggerSummary(node()) : node().kind === "wait" ? props.t(`flow.${node().wait?.mode === "event" ? "eventWait" : node().wait?.mode ?? "approval"}`) : node().steps?.map(step => step.title).slice(0, 3).join(" · ") || props.t(`kinds.${node().kind}`))}
                  </p></Show>
                  <footer>
                    <Show when={!props.inspect && node().kind === "trigger" && node().trigger?.mode !== "manual"}><span class="automation-trigger-state" data-enabled={props.triggerEnabled?.(id) === true}>{props.t(props.triggerEnabled?.(id) ? "flow.enabled" : "flow.paused")}</span></Show>
                    <Show
                      when={props.status(id)}
                      fallback={
                        <span>
                          {node().instruction ||
                            (node().kind === "trigger" ? triggerSummary(node()) : "") ||
                            (node().kind === "wait" ? props.t(`flow.${node().wait?.mode === "event" ? "eventWait" : node().wait?.mode ?? "approval"}`) : "") ||
                            (node().steps?.length ? node().steps!.map(step => step.title).slice(0, 3).join(" → ") : "") ||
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
                    <Show when={props.detail?.(id)}><time class="automation-node-duration" aria-label={props.t("runView.duration")}>{props.detail?.(id)}</time></Show>
                    <Show when={props.progress?.(id)}>{value => <span class="automation-node-progress">{value()}</span>}</Show>
                  </footer>
                </button>
                <Show when={node().steps}><button class="automation-block-open" aria-expanded={expanded().has(id)} aria-label={`${props.t(expanded().has(id) ? "flow.collapseBlock" : "flow.openBlock")} ${node().title}`} onClick={() => props.onOpenBlock?.(id)}><span>{props.blockCount?.(id) ?? node().steps!.length}</span><Show when={expanded().has(id)} fallback={<ChevronDown size={13} />}><ChevronUp size={13} /></Show></button></Show>
                <Show when={expanded().has(id) && node().steps}>
                  <Show when={editable() && props.onAddInBlock}><Button variant="ghost" size="icon" class="automation-block-add" aria-label={`${props.t("add")} · ${node().title}`} onClick={() => props.onAddInBlock?.(id)}><Plus size={14} /></Button></Show>
                  <Show when={props.renderBlockControls}><div class="automation-block-controls">{props.renderBlockControls?.(id)}</div></Show>
                  <Show when={!node().steps!.length}><div class="automation-block-empty">{props.t(props.inspect ? "runView.unexpanded" : "flow.emptyBlock")}</div></Show>
                </Show>
                <Show when={!props.inspect}><button
                  class="automation-node-menu"
                  aria-label={props.t("stepActions")}
                  title={props.t("stepActions")}
                  onClick={(event) => openMenu(event, id)}
                >
                  <MoreHorizontal size={15} />
                </button></Show>
                <Show when={editable()}>
                  <button
                    class="automation-port automation-port-in"
                    classList={{ available: canConnect(), snapped: linkTarget() === id }}
                    disabled={!canConnect()}
                    aria-label={`${props.t("connectTo")} ${node().title}`}
                    onClick={() => {
                      if (canConnect()) {
                        connect(linkSource(), id);
                        setLinkSource("");
                      }
                    }}
                  />
                  <button
                    class="automation-port automation-port-out"
                    classList={{ active: linkSource() === id }}
                    aria-label={`${props.t("connectFrom")} ${node().title}`}
                    aria-pressed={linkSource() === id}
                    onPointerDown={event => { if (event.button !== 0) return; event.stopPropagation(); setLinkSource(id); setSelectedEdge(undefined); linkDrag = { pointer: event.pointerId, element: event.currentTarget, x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
                    onPointerMove={moveLink} onPointerUp={() => endLink()} onPointerCancel={() => endLink(true)}
                    onClick={() => { if (suppressLinkClick) { suppressLinkClick = false; return; } setLinkSource(id); }}
                  />
                </Show>
              </div>
            );
          }}
        </For>
        </>}
      </InfiniteCanvas>
      <Show when={linkSource()}>
        <div class="automation-canvas-hint" role="status">
          {props.t("connectHint")}
          <Button variant="ghost" size="xs" onClick={() => setLinkSource("")}>
            {props.t("close")}
          </Button>
        </div>
      </Show>
      <Show when={!props.inspect}><div class="automation-canvas-top-tools">
        <Button
          variant="ghost"
          size="sm"
          class="automation-design-trigger"
          aria-busy={props.flowerOpening || undefined}
          disabled={props.flowerDisabled}
          onClick={props.onFlower}
        >
          <Show when={!props.flowerOpening} fallback={<LoaderCircle size={18} class="automation-action-spinner" />}><FlowerIcon size={18} /></Show>
          {props.t("flower")}
        </Button>
      </div>
      <nav class="automation-dock" aria-label={props.t("add")}>
        <Show when={!props.legacy && props.onAttach}>
          <Button
            variant="ghost"
            size="icon"
            disabled={!editable() || (props.attachments?.length ?? 0) >= 32}
            aria-label={canvasCopy[i18n.locale()].attach}
            title={canvasCopy[i18n.locale()].attach}
            onClick={props.onAttach}
          >
            <AttachFileIcon />
            <span class="automation-dock-tooltip">{canvasCopy[i18n.locale()].attach}</span>
          </Button>
        </Show>
        <For each={kinds()}>
          {(kind) => (
            <Button
              variant="ghost"
              size="icon"
              title={props.t(`kinds.${kind}`)}
              aria-label={props.t(`kinds.${kind}`)}
              disabled={!editable()}
              draggable={editable()}
              onDragStart={(event) =>
                event.dataTransfer?.setData("application/x-redeven-node", kind)
              }
              onClick={() => props.onAdd(kind, props.selected || undefined)}
            >
              <NodeIcon kind={kind} size={24} />
              <span class="automation-dock-tooltip">
                {props.t(`kinds.${kind}`)}
              </span>
            </Button>
          )}
        </For>
      </nav></Show>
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
          onClick={() => fit()}
        >
          <Maximize2 size={16} />
        </Button>
      </div>
      <Show when={menu()}>
        {(m) => (
          <SurfaceFloatingLayer
            position={{ x: m().x, y: m().y }}
            owner={m().owner instanceof HTMLElement ? m().owner as HTMLElement : host}
            boundary={host}
            estimatedSize={{ width: 216, height: 260 }}
            class="automation-context-menu"
            role="menu"
            aria-label={props.t(m().edge ? "connectionActions" : "stepActions")}
            layerRef={(element) => {
              menuElement = element;
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.key === "Tab") {
                event.preventDefault();
                event.stopPropagation();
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
            <Show when={m().ask && !props.inspect}>
              <Button variant="ghost" role="menuitem" disabled={props.flowerDisabled} onClick={() => {
                const target = m();
                dismiss();
                target.ask?.();
              }}><FlowerIcon size={15} />{props.t("askFlower")}</Button>
            </Show>
            <Show when={m().edge}>
              <For each={[m().edge!.source, m().edge!.target].filter(id => !isFile(id))}>{id => <Button variant="ghost" role="menuitem" onClick={() => { setSelectedEdge(undefined); props.onEdit(id); dismiss(); }}>
                <SlidersHorizontal size={15} />{allNodes().find(node => node.id === id)?.title ?? id}
              </Button>}</For>
              <Show when={!props.inspect}><Button variant="ghost-destructive" role="menuitem" disabled={!editable() || !props.onDisconnect} onClick={() => {
                const edge = m().edge!;
                disconnect(edge.source, edge.target);
                setSelectedEdge(undefined); dismiss(); host.focus({ preventScroll: true });
              }}><Trash2 size={15} />{props.t("removeConnection")}</Button></Show>
            </Show>
            <Show when={!m().edge}>
            <Show
              when={m().id}
              fallback={
                <For each={props.inspect ? [] : kinds()}>
                  {(kind) => (
                    <Button
                      variant="ghost"
                      role="menuitem"
                      disabled={!editable()}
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
                {props.t(props.inspect ? "runView.viewWork" : "editStep")}
              </Button>
              <Show when={!props.inspect}><Button
                variant="ghost"
                role="menuitem"
                disabled={!editable()}
                onClick={() => {
                  props.onAdd(props.legacy ? "agent" : "task", m().id);
                  dismiss();
                }}
              >
                <ArrowRight size={15} />
                {props.t("add")}
              </Button>
              <Button
                variant="ghost"
                role="menuitem"
                disabled={!editable()}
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
                disabled={!editable()}
                onClick={() => {
                  props.onRemove(m().id!);
                  dismiss();
                }}
              >
                <Trash2 size={15} />
                {props.t("remove")}
              </Button></Show>
            </Show>
            </Show>
          </SurfaceFloatingLayer>
        )}
      </Show>
    </div>
  );
}
