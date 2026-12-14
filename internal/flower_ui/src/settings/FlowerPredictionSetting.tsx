import { cn } from '@floegence/floe-webapp-core';
import { createSignal, createUniqueId, Show } from 'solid-js';
import type { FlowerSettingsCopy } from '../copy';
import { FlowerSubSectionHeader } from './FlowerSettingsPrimitives';

export function FlowerPredictionSetting(props: {
  copy: FlowerSettingsCopy;
  enabled: boolean;
  disabled: boolean;
  save: (enabled: boolean) => Promise<void>;
}) {
  const predictionDisclosureID = createUniqueId();
  const [predictionSaving, setPredictionSaving] = createSignal(false);
  const [predictionError, setPredictionError] = createSignal('');
  const togglePredictions = async () => {
    if (predictionSaving() || props.disabled) return;
    setPredictionSaving(true);
    setPredictionError('');
    try {
      await props.save(!props.enabled);
    } catch (error) {
      setPredictionError(error instanceof Error ? error.message : String(error));
    } finally {
      setPredictionSaving(false);
    }
  };
  return (
    <section class="flower-settings-section" aria-label={props.copy.composerPredictionsTitle}>
      <FlowerSubSectionHeader title={props.copy.composerPredictionsTitle} />
      <div class="flower-settings-section-content flower-settings-toggle-group">
        <button type="button" class="flower-settings-toggle-card" role="switch" aria-checked={props.enabled}
          aria-describedby={predictionDisclosureID} aria-busy={predictionSaving()}
          disabled={predictionSaving() || props.disabled} onClick={() => void togglePredictions()}>
          <span class="flower-settings-toggle-label min-w-0 flex-1">{props.copy.composerPredictionsLabel}</span>
          <span class={cn('flower-settings-toggle-track', props.enabled && 'flower-settings-toggle-track-on')} aria-hidden="true"><span class="flower-settings-toggle-thumb" /></span>
        </button>
        <p id={predictionDisclosureID} class="flower-body-copy text-muted-foreground">{props.copy.composerPredictionsDisclosure}</p>
        <Show when={predictionError()}><p role="alert" class="mt-2 text-xs text-destructive">{predictionError()}</p></Show>
      </div>
    </section>
  );
}
