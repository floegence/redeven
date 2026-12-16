import { DirectoryPicker, FileOpenPicker } from '@floegence/floe-webapp-core/ui';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { useI18n } from '../i18n';
import { automationStudioMessages } from '../automation/automationStudioMessages';
import { automationText } from '../automation/messages';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { createFlowerComposerDraftCoordinator } from '../../../../../flower_ui/src';
import { EnvAIPage } from './EnvAIPage';
import { useEnvContext } from './EnvContext';
import { automationFileNavigation } from '../automation/automationFiles';
import { AutomationWorkspace } from '../automation/AutomationWorkspace';
import type { RegisterFlowerAsk } from '../../../../../flower_ui/src/FlowerAskScope';
export default function EnvAutomationPage(props: { registerAsk?: RegisterFlowerAsk; visible?: boolean; projectID?: string; initialWorkflowID?: string; readOnly?: boolean }) {
  const picker = useEnvFilesystemPicker(),
    i18n = useI18n();
  const [select, setSelect] = createSignal<{
    kind: 'directory' | 'file';
    prompt?: boolean;
    path: string;
    accept: (path: string) => void;
  }>();
  // FileOpenPicker captures onSelect, dismisses, then delivers the selection after focus restoration.
  const acceptFile = createMemo(() => {
    const request = select();
    return (paths: string[]) => { if (request?.kind === 'file' && paths[0]) request.accept(paths[0]); };
  });
  const env = useEnvContext(),
    drafts =
      env.flowerDraftCoordinator ?? createFlowerComposerDraftCoordinator();
  onCleanup(() => {
    if (!env.flowerDraftCoordinator) drafts.dispose();
  });
  const ready = createMemo(() => env.resourceCacheAccess?.().phase === 'ready');
  const canOperate = createMemo(() => ready() && env.env()?.permissions?.can_write === true && env.env()?.permissions?.can_execute === true);
  const canWrite = createMemo(() => canOperate() && !props.readOnly);
  const canManageExtensions = createMemo(() => {
    const permissions = env.env()?.permissions;
    return !props.readOnly && !!(permissions?.can_admin || permissions?.is_owner);
  });
  return (
    <>
      <AutomationWorkspace
        registerAsk={props.registerAsk} visible={props.visible}
        projectID={props.projectID}
        initialWorkflowID={props.initialWorkflowID}
        ready={ready()}
        selectDirectory={(path, accept, purpose) => setSelect({ kind: 'directory', path, accept, prompt: purpose === 'prompt' })}
        selectFile={(path, accept) => setSelect({ kind: 'file', path, accept })}
        canWrite={canWrite()}
        canStop={canOperate()}
        canManageExtensions={canManageExtensions()}
        storageKey={`${env.flowerScopeKey?.() ?? env.env_id()}${props.projectID ? `:project:${props.projectID}` : ''}`}
        renderRunFlower={surface => <EnvAIPage projectID={props.projectID} draftCoordinator={drafts} readOnly fileNavigation={defaults => automationFileNavigation(() => surface.run, defaults, surface, props.projectID)} presentation="companion" engaged={surface.engaged} transcriptVisible={surface.transcriptVisible} embeddedConversation={surface.embeddedConversation} />}
        renderFlower={(surface) => (
          <EnvAIPage
            projectID={props.projectID}
            readOnly={props.readOnly}
            draftCoordinator={drafts}
            presentation="companion"
            engaged={surface.engaged}
            transcriptVisible={surface.transcriptVisible}
            embeddedConversation={surface.embeddedConversation}
            prepareTurnRoute={surface.prepareTurnRoute}
          />
        )}
      />
      <DirectoryPicker
        {...picker}
        open={select()?.kind === 'directory'}
        onOpenChange={(open) => {
          if (!open) setSelect(undefined);
        }}
        initialPath={select()?.path || undefined}
        title={select()?.prompt ? automationStudioMessages[i18n.locale()].chooseDirectory : automationText(i18n.locale(), 'directory')}
        confirmText={i18n.t(select()?.prompt ? 'common.actions.confirm' : 'common.actions.save')}
        cancelText={i18n.t('common.actions.cancel')}
        onSelect={(path) => {
          select()?.accept(path);
          setSelect(undefined);
        }}
      />
      <FileOpenPicker {...picker} open={select()?.kind === 'file'} selectionMode="single"
        initialPath={select()?.path || undefined} title={automationStudioMessages[i18n.locale()].chooseFile}
        confirmText={i18n.t('common.actions.confirm')} cancelText={i18n.t('common.actions.cancel')}
        onOpenChange={open => { if (!open) setSelect(undefined); }}
        onSelect={acceptFile()} />
    </>
  );
}
