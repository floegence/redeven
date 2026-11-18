import '../index.css';
import { createSignal, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeConfigProvider } from '@floegence/floe-webapp-core';
import { I18nProvider } from '../ui/i18n';
import { bindSessionHTTP } from '../ui/services/sessionHTTP';
import { PluginCreationWorkspace } from '../ui/plugins/PluginCreationWorkspace';
import { CreationInstalledAccess } from '../ui/plugins/PluginInstalledLaunchReview';
import { PluginPermissionInventory } from '../ui/plugins/PluginCenterView';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src';
import { PluginSurfaceBody } from '../ui/plugins/PluginSurfaceFrame';
import { createPluginConfirmationQueue, PluginConfirmationDialog } from '../ui/plugins/PluginConfirmationQueue';
import { createPluginSurfacePlacementCoordinator, createRedevenPluginPlatform } from '../ui/plugins/pluginPlatform';
import type { PluginInventoryItem, PluginSurfaceLaunchTarget } from '../ui/plugins/pluginTypes';
import { createPluginLifecycleAPI } from '../ui/plugins/pluginApi';
import { SettingsPanelContext } from '../../../../settings_ui/src/SettingsPanelHost';
import type { SettingsTarget } from '../../../../settings_ui/src/settingsSession';
import { parsePluginSettingsResource } from '../ui/plugins/pluginSettingsTarget';
import { PluginAuthorAccess } from '../ui/plugins/PluginAuthorAccess';
import { Dialog } from '../ui/primitives/EnvAppModal';

const configuration: { draftID: string; workspaceID: string; formal: boolean; history?: boolean; comments?: boolean; target: PluginSurfaceLaunchTarget } =
  await (await fetch('/qualification.json')).json();
const release = bindSessionHTTP({ fetch: globalThis.fetch.bind(globalThis), events: async function* () {} });
const platform = createRedevenPluginPlatform();
const coordinator = createPluginSurfacePlacementCoordinator(platform.client);
const lifecycle = createPluginLifecycleAPI(platform.client, []);
const [items, setItems] = createSignal<readonly PluginInventoryItem[]>([]);
const [installedTarget, setInstalledTarget] = createSignal<PluginSurfaceLaunchTarget>();
const [reviewInstalled, setReviewInstalled] = createSignal(false);
const qualifyInstalledOpen = new URL(location.href).searchParams.has('installedOpen');
const refreshInstalled = async () => { const inventory = await lifecycle.loadInventoryProjection(); setItems(inventory.items); return inventory; };
const confirmations = createPluginConfirmationQueue();
const [visible, setVisible] = createSignal(true);
const [settings, setSettings] = createSignal<SettingsTarget | null>(null);
const settingsTarget = () => parsePluginSettingsResource(settings()?.resource);
let close: (() => Promise<boolean>) | null = null;
const fail = (error: unknown) => {
  document.querySelector('#failure')!.textContent += String(error);
};
render(
  () => (
    <FloeConfigProvider>
      <I18nProvider>
        <SettingsPanelContext.Provider value={{ open: setSettings, close: () => setSettings(null), target: settings, present: () => !!settings(), register: () => () => {} }}>
        <header
          style={{
            height: '44px',
            display: 'flex',
            'align-items': 'center',
            padding: '0 12px',
            'font-size': '13px',
            'border-bottom': '1px solid var(--border)',
          }}
        >
          {configuration.formal ? 'Installed plugin' : 'Plugin authoring qualification'}
          <Show when={qualifyInstalledOpen && installedTarget()}><button onClick={() => setReviewInstalled(true)}>Installed permissions</button></Show>
          <Show when={configuration.formal}>
            <button
              style={{ 'margin-left': 'auto' }}
              onClick={() =>
                void (async () => {
                  if (!close || (await close())) setVisible(false);
                })()
              }
            >
              Close surface
            </button>
            <button onClick={() => setVisible(true)}>Reopen surface</button>
          </Show>
        </header>
        <main style={{ height: 'calc(100dvh - 44px)', display: 'block', 'min-height': 0 }}>
          <Show when={visible()}>
            <Show
              when={configuration.formal || installedTarget()}
              fallback={
                <CreationInstalledAccess owner={platform.client} project={configuration.draftID} canManage items={items()} refresh={refreshInstalled}
                  reconcile={() => undefined} launch={async target => { setInstalledTarget(target); }} command={async (command, signal) => { await lifecycle.execute(command, { signal }); await refreshInstalled(); }} details={() => {}}>{open => <PluginCreationWorkspace
                  draftID={configuration.draftID}
                  draftCoordinator={createFlowerComposerDraftCoordinator()}
                  visible
                  canManage
                  onBack={() => setVisible(false)}
                  onSaved={() => {}}
                  installedItems={items()}
                  onInstalled={qualifyInstalledOpen ? refreshInstalled : () => {}}
                  onOpenInstalled={qualifyInstalledOpen ? open : undefined}
                  renderFlower={options => configuration.comments ? options.embeddedConversation.render({
                    conversation: <div style={{ padding: '24px 20px', 'font-size': '12px', 'line-height': '1.8', color: 'var(--muted-foreground)' }}>
                      <strong style={{ color: 'var(--foreground)', 'font-weight': '500' }}>Revision notes</strong>
                      <p>The preview is ready. Select an element or draw a region to leave feedback.</p>
                    </div>,
                    composer: null, submit: async () => {}, canSubmit: () => true,
                    canSubmitMessage: () => true, threadID: () => 'qualification',
                    actionLayout: () => 'chat', actions: () => [], actionOverlays: null,
                    submitMessage: async message => {
                      const files = await Promise.all((message.files ?? []).map(async file => ({ name: file.name, size: file.size,
                        sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('') })));
                      document.querySelector('#submission')!.textContent = JSON.stringify({ prompt: message.prompt, context: message.context, files });
                      return true;
                    },
                  }) : (
                    <p style={{ padding: '12px', 'font-size': '13px' }}>
                      {configuration.history ? 'This carrier exercises build history and exact preview selection.' : 'This carrier exercises preview, review and installation.'}
                    </p>
                  )}
                />}</CreationInstalledAccess>
              }
            >
              <PluginSurfaceBody
                coordinator={coordinator}
                target={installedTarget() ?? configuration.target}
                visible
                confirmationQueue={confirmations}
                registerClose={(value) => {
                  close = value;
                }}
                onRetirementError={fail}
              />
            </Show>
          </Show>
        </main>
        <pre id="failure" role="alert" />
        <script id="submission" type="application/json" />
        <PluginConfirmationDialog queue={confirmations} />
        <Dialog open={reviewInstalled()} onOpenChange={setReviewInstalled} title="Installed permissions">
          <Show when={items().find(item => item.pluginInstanceID === installedTarget()?.pluginInstanceID)}>{item => <PluginPermissionInventory
            item={item()} canManage commandPending={false} onCommand={command => void lifecycle.execute(command).then(refreshInstalled).catch(fail)} />}</Show>
        </Dialog>
        <Dialog open={!!settings()} onOpenChange={open => { if (!open) setSettings(null); }} title="Preview permissions">
          <Show when={settingsTarget()}>{target => <div data-preview-settings-instance={target().pluginInstanceID}>
            <PluginAuthorAccess workspaceID={target().workspaceID} pluginInstanceID={target().pluginInstanceID!}
              canManage visible={!!settings()} onChanged={async () => {}} onError={fail} />
          </div>}</Show>
        </Dialog>
        </SettingsPanelContext.Provider>
      </I18nProvider>
    </FloeConfigProvider>
  ),
  document.querySelector('#root')!,
);
window.addEventListener('pagehide', () => {
  release();
  confirmations.cancelAll();
  void coordinator.dispose();
});
