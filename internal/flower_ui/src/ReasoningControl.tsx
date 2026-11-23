import { For, Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { reasoningControlEnUS, type ReasoningControlCopy } from './i18n/reasoningControlMessages';
import { cn } from '@floegence/floe-webapp-core';
import { SurfaceAnchoredLayer, createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { ChevronDown, Refresh } from '@floegence/floe-webapp-core/icons';

import type {
  FlowerReasoningCapability,
  FlowerReasoningLevel,
  FlowerReasoningSelection,
} from './contracts/flowerSurfaceContracts';
import {
  effectiveFlowerReasoningSelection,
  flowerReasoningLevelLabel,
  flowerReasoningCapabilityLevels,
  normalizeFlowerReasoningSelection,
  reasoningCapabilitySupportsControl,
  reasoningCapabilityHasPresentation,
} from './reasoning';

export type FlowerReasoningControlProps = Readonly<{
  copy?: ReasoningControlCopy;
  capability?: FlowerReasoningCapability | null;
  selection?: FlowerReasoningSelection | null;
  label?: string;
  compact?: boolean;
  variant?: 'full' | 'badge' | 'segment';
  readOnly?: boolean;
  resettable?: boolean;
  resetLabel?: string;
  onMenuElement?: (element: HTMLDivElement | undefined) => void;
  onChange?: (selection: FlowerReasoningSelection | undefined) => void;
}>;

function budgetPlaceholder(capability: FlowerReasoningCapability, tokens: string): string {
  if (capability.min_budget_tokens && capability.max_budget_tokens) {
    return `${capability.min_budget_tokens}-${capability.max_budget_tokens}`;
  }
  if (capability.min_budget_tokens) return `>= ${capability.min_budget_tokens}`;
  if (capability.max_budget_tokens) return `<= ${capability.max_budget_tokens}`;
  return tokens;
}

function clampBudget(capability: FlowerReasoningCapability, raw: unknown): number | undefined {
  const value = Math.floor(Number(raw));
  if (!Number.isSafeInteger(value) || value <= 0) return undefined;
  const min = Math.max(0, Math.floor(Number(capability.min_budget_tokens ?? 0)));
  const max = Math.max(0, Math.floor(Number(capability.max_budget_tokens ?? 0)));
  if (min > 0 && value < min) return min;
  if (max > 0 && value > max) return max;
  return value;
}

export function FlowerReasoningControl(props: FlowerReasoningControlProps) {
  const copy = () => props.copy ?? reasoningControlEnUS;
  const levelLabel = (level: FlowerReasoningLevel) => flowerReasoningLevelLabel(level, copy());
  let triggerRef: HTMLButtonElement | undefined;
  let rootRef: HTMLDivElement | undefined;
  let menuRef: HTMLDivElement | undefined;
  const [menuOpen, setMenuOpen] = createSignal(false);
  const presence = createFloatingPresence({ open: menuOpen, element: () => menuRef });
  const capability = createMemo(() => props.capability ?? null);
  const visible = createMemo(() => reasoningCapabilityHasPresentation(capability()));
  const effectiveSelection = createMemo(() => effectiveFlowerReasoningSelection(capability(), props.selection));
  const levels = createMemo(() => {
    const cap = capability();
    return cap ? flowerReasoningCapabilityLevels(cap) : [];
  });
  const supportsBudget = createMemo(() => {
    const cap = capability();
    return Boolean(cap?.budget_shape || cap?.min_budget_tokens || cap?.max_budget_tokens);
  });
  const selectedLevel = createMemo(() => effectiveSelection()?.level ?? 'default');
  const selectedBudget = createMemo(() => effectiveSelection()?.budget_tokens);
  const interactive = createMemo(() => !props.readOnly && typeof props.onChange === 'function');
  const label = createMemo(() => props.label ?? copy().label);
  const badgeMode = createMemo(() => props.variant === 'badge');
  const segmentMode = createMemo(() => props.variant === 'segment');
  const menuVariant = createMemo(() => badgeMode() || segmentMode());
  const chipText = createMemo(() => {
    const cap = capability();
    if (!cap) return '';
    if (cap.kind === 'always_on') return copy().alwaysOn;
    if (!reasoningCapabilitySupportsControl(cap)) return copy().modelControlled;
    const selection = effectiveSelection();
    if (selection?.level === 'off') return levelLabel('off');
    if (supportsBudget() && selection?.budget_tokens) return copy().tokens.replace('{count}', String(selection.budget_tokens));
    const level = selection?.level ?? cap.default_level ?? 'default';
    return levelLabel(level);
  });
  const budgetVisible = createMemo(() => supportsBudget() && selectedLevel() !== 'off'
    && (capability()?.wire_shape !== 'qwen_reasoning_effort' || selectedLevel() === 'default'));
  const menuEnabled = createMemo(() => interactive() && (levels().length > 1 || supportsBudget()));
  const emitLevel = (level: FlowerReasoningLevel) => {
    const current = normalizeFlowerReasoningSelection(props.selection) ?? {};
    props.onChange?.({
      level,
      ...(level === 'off' || (capability()?.wire_shape === 'qwen_reasoning_effort' && level !== 'default') ? {} : { budget_tokens: current.budget_tokens }),
    });
    if (menuVariant()) {
      setMenuOpen(false);
      triggerRef?.focus();
    }
  };
  const emitBudget = (raw: unknown) => {
    const cap = capability();
    if (!cap) return;
    const current = normalizeFlowerReasoningSelection(props.selection) ?? {};
    const budget = clampBudget(cap, raw);
    props.onChange?.({
      level: current.level === 'off' || cap.wire_shape === 'qwen_reasoning_effort' ? 'default' : current.level,
      ...(budget ? { budget_tokens: budget } : {}),
    });
  };
  const focusableMenuItems = () => Array.from(menuRef?.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:not(:disabled), input:not(:disabled)') ?? []);
  const focusItem = (delta: number) => {
    const items = focusableMenuItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement | HTMLInputElement);
    items[(current + delta + items.length) % items.length]?.focus();
  };
  createEffect(() => {
    if (!menuOpen()) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && (rootRef?.contains(event.target) || menuRef?.contains(event.target))) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); }
        setMenuOpen(false);
        triggerRef?.focus();
        return;
      }
      if (!menuRef || !(event.target instanceof Node) || !menuRef.contains(event.target)) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        focusItem(1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        focusItem(-1);
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && (rootRef?.contains(event.target) || menuRef?.contains(event.target))) return;
      setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
    });
  });

  onCleanup(() => props.onMenuElement?.(undefined));

  return (
    <Show when={visible()}>
      <div
        ref={rootRef}
        class={cn(
          'flower-reasoning-control',
          props.compact && 'flower-reasoning-control-compact',
          badgeMode() && 'flower-reasoning-control-badge',
          segmentMode() && 'flower-reasoning-control-segment',
        )}
      >
        <Show
          when={menuVariant()}
          fallback={(
            <>
              <span class="flower-reasoning-label">{label()}</span>
              <Show
                when={menuEnabled()}
                fallback={<span class="flower-reasoning-chip">{chipText()}</span>}
              >
                <div class="flower-reasoning-actions">
                  <Show when={props.resettable}>
                    <button
                      type="button"
                      class="flower-reasoning-reset"
                      title={props.resetLabel ?? copy().reset}
                      aria-label={props.resetLabel ?? copy().reset}
                      onClick={() => props.onChange?.(undefined)}
                    >
                      <Refresh class="h-3 w-3" />
                    </button>
                  </Show>
                  <Show when={levels().length > 1}>
                    <div class="flower-reasoning-segmented" role="group" aria-label={label()}>
                      <For each={levels()}>
                        {(level) => (
                          <button
                            type="button"
                            class={cn('flower-reasoning-segment', selectedLevel() === level && 'flower-reasoning-segment-active')}
                            title={level === 'default' ? copy().defaultHint : undefined}
                            aria-pressed={selectedLevel() === level}
                            onClick={() => emitLevel(level)}
                          >
                            {levelLabel(level)}
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                  <Show when={budgetVisible()}>
                    <input
                      class="flower-reasoning-budget"
                      type="number"
                      min={capability()?.min_budget_tokens}
                      max={capability()?.max_budget_tokens}
                      value={selectedBudget() ?? ''}
                      placeholder={budgetPlaceholder(capability()!, copy().tokenUnit)}
                      onChange={(event) => emitBudget(event.currentTarget.value)}
                      aria-label={copy().budgetLabel.replace('{label}', label())}
                    />
                  </Show>
                </div>
              </Show>
            </>
          )}
        >
          <Show
            when={menuEnabled()}
            fallback={<span class={segmentMode() ? 'flower-reasoning-segment-static' : 'flower-reasoning-chip'} title={!reasoningCapabilitySupportsControl(capability()) && capability()?.kind !== 'always_on' ? copy().modelControlledHint : undefined}>
              <span>{chipText()}</span>
              <Show when={segmentMode() && (levels().length > 1 || supportsBudget())}><ChevronDown class="flower-reasoning-badge-icon" aria-hidden="true" /></Show>
            </span>}
          >
            <button
              type="button"
              class={cn(
                segmentMode() ? 'flower-reasoning-segment-button' : 'flower-reasoning-badge-button',
                menuOpen() && (segmentMode() ? 'flower-reasoning-segment-button-open' : 'flower-reasoning-badge-button-open'),
              )}
              ref={triggerRef}
              aria-haspopup="menu"
              aria-expanded={menuOpen()}
              aria-label={`${label()}: ${chipText()}`}
              title={selectedLevel() === 'default' ? copy().defaultHint : `${label()}: ${chipText()}`}
              onClick={() => {
                const next = !menuOpen();
                setMenuOpen(next);
                if (next) queueMicrotask(() => requestAnimationFrame(() => {
                  if (menuOpen() && document.activeElement === triggerRef) focusableMenuItems()[0]?.focus({ preventScroll: true });
                }));
              }}
            >
              <span>{chipText()}</span>
              <ChevronDown class="flower-reasoning-badge-icon" />
            </button>
            <Show when={presence.mounted()}>
              <SurfaceAnchoredLayer anchor={triggerRef} gap={8} class="flower-reasoning-menu-layer"
                style={{ 'z-index': 'calc(var(--flower-layer-subagent-dropdown, 120) + 2)' }}
                onAnchorDisconnect={() => setMenuOpen(false)} data-flower-floating-layer="true">
                <div
                  ref={element => { menuRef = element; props.onMenuElement?.(element); }}
                  data-floe-surface="floating"
                  data-floating-presence={presence.state()}
                  aria-hidden={presence.exiting() ? 'true' : undefined}
                  inert={presence.exiting()}
                  class="flower-reasoning-menu floe-floating-presence floe-floating-menu"
                  role="menu" aria-label={label()}
                >
                  <Show when={levels().length > 1}>
                    <For each={levels()}>
                      {(level) => (
                        <button
                          type="button"
                          role="menuitemradio"
                          class={cn('flower-reasoning-menu-item', selectedLevel() === level && 'flower-reasoning-menu-item-active')}
                          title={level === 'default' ? copy().defaultHint : undefined}
                          aria-checked={selectedLevel() === level}
                          onClick={() => emitLevel(level)}
                        >
                          {levelLabel(level)}
                        </button>
                      )}
                    </For>
                  </Show>
                  <Show when={budgetVisible()}>
                    <input
                      class="flower-reasoning-menu-budget"
                      type="number"
                      min={capability()?.min_budget_tokens}
                      max={capability()?.max_budget_tokens}
                      value={selectedBudget() ?? ''}
                      placeholder={budgetPlaceholder(capability()!, copy().tokenUnit)}
                      onChange={(event) => emitBudget(event.currentTarget.value)}
                      aria-label={copy().budgetLabel.replace('{label}', label())}
                    />
                  </Show>
                </div>
              </SurfaceAnchoredLayer>
            </Show>
          </Show>
        </Show>
      </div>
    </Show>
  );
}
