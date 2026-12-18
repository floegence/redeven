import type { Component, JSX } from 'solid-js';
import { For, Show, createMemo, createSignal, createUniqueId } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { Files, FolderOpen, Grid, MonitorPointer, Sparkles } from '@floegence/floe-webapp-core/icons';

import type { FlowerEmptyStateCopy } from '../copy';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../copy';
import { RediIcon } from '../icons/RediIcon';

const SUGGESTION_ICONS: readonly Component<{ class?: string }>[] = [FolderOpen, MonitorPointer, Grid, Files];

export type FlowerEmptyStateProps = Readonly<{
  computerUseEnabled?: boolean;
  welcomeScene?: () => 'hello' | 'peek';
  listening?: boolean;
  disabled?: boolean;
  copy?: FlowerEmptyStateCopy;
  showSuggestions?: boolean;
  workingDirectory?: JSX.Element;
  onSuggestionClick: (prompt: string) => void;
}>;

export const FlowerHeroBadge: Component<{ class?: string; scene?: 'hello' | 'peek' | 'listen' }> = (props) => (
  <span class={cn('flower-empty-hero-badge', props.class)}>
    <RediIcon size={96} scene={props.scene ?? 'peek'} />
  </span>
);

export const FlowerEmptyState: Component<FlowerEmptyStateProps> = (props) => {
  const greeting = props.welcomeScene?.() ?? 'peek';
  const listening = createMemo<boolean>(previous => previous || !!props.listening, false);
  const [expanded, setExpanded] = createSignal(false);
  const copy = () => props.copy ?? DEFAULT_FLOWER_SURFACE_COPY.emptyState;
  const suggestionsVisible = () => props.showSuggestions ?? true;
  const suggestions = createMemo(() => copy().suggestions
    .map((item, index) => ({ ...item, icon: SUGGESTION_ICONS[index] ?? Sparkles }))
    .filter(item => props.computerUseEnabled !== false || !item.requiresComputerUse));

  return (
    <div
      class="flower-empty-state"
      data-suggestions-expanded={expanded()}
      data-flower-empty-suggestions={suggestionsVisible() ? 'visible' : 'hidden'}
    >
      <div class="flower-empty-hero">
        <FlowerHeroBadge scene={listening() ? 'listen' : greeting} />
        <Show when={suggestionsVisible()} fallback={<h2 class="text-base font-medium text-foreground">{copy().title}</h2>}>
          <div class="redi-introduction">
            <h2>{copy().greeting}</h2>
            <p>{copy().description}</p>
          </div>
        </Show>
        {props.workingDirectory}
      </div>

      <Show when={suggestionsVisible()}>
        <p class="flower-empty-suggestion-label"><Sparkles class="h-3.5 w-3.5" />{copy().suggestionsLabel}</p>
        <div class="flower-empty-suggestions" role="group" aria-label={copy().suggestionsLabel}>
          <For each={suggestions()}>
            {(item) => {
              const Icon = item.icon;
              const descriptionID = createUniqueId();
              return (
                <div class="flower-empty-suggestion">
                  <span class="flower-empty-suggestion-icon" aria-hidden="true"><Icon class="h-5 w-5" /></span>
                  <div class="min-w-0">
                    <button
                      type="button"
                      class="flower-empty-suggestion-action"
                      title={item.title}
                      aria-describedby={descriptionID}
                      disabled={props.disabled}
                      onClick={() => props.onSuggestionClick(item.prompt)}
                    >{item.title}</button>
                    <p id={descriptionID}>{item.description}</p>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
        <Show when={suggestions().length > 2}>
          <button type="button" class="flower-empty-expand" aria-expanded={expanded()} onClick={() => setExpanded(value => !value)}>
            {expanded() ? copy().fewerSuggestions : copy().moreSuggestions}
          </button>
        </Show>
      </Show>

      <div class="flower-empty-hint">
        <span><kbd>Enter</kbd>{copy().sendKeyLabel}</span>
        <span><kbd>Shift+Enter</kbd>{copy().newLineKeyLabel}</span>
      </div>
    </div>
  );
};
