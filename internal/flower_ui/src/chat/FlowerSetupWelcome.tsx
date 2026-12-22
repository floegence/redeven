import { For, Show, createUniqueId, type Component } from 'solid-js';
import { ArrowRight } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceAction } from '../contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from '../copy';
import { RediIcon } from '../icons/RediIcon';

export const FlowerSetupWelcome: Component<{
  inline?: boolean;
  welcomeScene?: () => 'hello' | 'peek';
  copy: FlowerSurfaceCopy;
  actions: readonly { id: 'local_settings' | 'remote_settings'; action: FlowerSurfaceAction }[];
  onOpenSettings: () => void;
  onAction: (action: FlowerSurfaceAction) => void;
}> = (props) => {
  const scene = props.welcomeScene?.() ?? 'hello';
  const titleID = createUniqueId();
  return (
    <section class="flower-setup-welcome" aria-labelledby={props.inline ? undefined : titleID}>
      <div class="flower-setup-content">
        <Show when={!props.inline}><div class="flower-setup-brand" aria-hidden="true"><RediIcon scene={scene} portrait /></div></Show>
        <div class="flower-setup-copy">
          <Show when={!props.inline}><h2 id={titleID}>{props.copy.chat.setupNeeded}</h2></Show>
          <p class="flower-setup-description">{props.copy.chat.configureProviderBeforeChat}</p>
          <div class="flower-setup-actions">
            <For each={props.actions} fallback={(
              <Button size="lg" variant="ghost" class="flower-setup-action min-w-0" onClick={props.onOpenSettings}>
                <span class="flower-setup-action-label">{props.copy.chat.settingsLabel}</span>
                <ArrowRight class="flower-setup-action-arrow" aria-hidden="true" />
              </Button>
            )}>
              {(item) => (
                <Button size="lg" variant="ghost" class="flower-setup-action min-w-0" data-model-source-action={item.id} title={item.action.label}
                  onClick={() => props.onAction(item.action)}>
                  <span class="flower-setup-action-label">{item.id === 'local_settings' ? props.copy.chat.setupDesktopSettings : props.copy.chat.setupEnvironmentSettings}</span>
                  <ArrowRight class="flower-setup-action-arrow" aria-hidden="true" />
                </Button>
              )}
            </For>
          </div>
        </div>
      </div>
    </section>
  );
};
