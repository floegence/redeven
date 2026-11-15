import { DirectoryPicker } from '@floegence/floe-webapp-core/ui';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { useI18n } from '../i18n';
import { automationText } from '../automation/messages';
import { createMemo, createSignal, onCleanup, useContext } from 'solid-js';
import { createFlowerComposerDraftCoordinator } from '../../../../../flower_ui/src';
import { EnvAIPage } from './EnvAIPage';
import { useEnvContext } from './EnvContext';
import { AutomationWorkspace } from '../automation/AutomationWorkspace';
import { FilePreviewContext } from "../widgets/FilePreviewContext";
export default function EnvAutomationPage() {
  const preview = useContext(FilePreviewContext);
  const picker = useEnvFilesystemPicker(),
    i18n = useI18n();
  const [select, setSelect] = createSignal<{
    path: string;
    accept: (path: string) => void;
  }>();
  const env = useEnvContext(),
    drafts =
      env.flowerDraftCoordinator ?? createFlowerComposerDraftCoordinator();
  onCleanup(() => {
    if (!env.flowerDraftCoordinator) drafts.dispose();
  });
  const ready = createMemo(() => env.resourceCacheAccess?.().phase === 'ready');
  const canWrite = createMemo(() => ready() && env.env()?.permissions?.can_write === true && env.env()?.permissions?.can_execute === true);
  return (
    <>
      <AutomationWorkspace
        ready={ready()}
        previewFile={preview ? path => void preview.openPreview({ id: path, path, name: path.split("/").at(-1) ?? path, type: "file" }) : undefined}
        openFiles={path => void env.openFileBrowserAtPath(path)}
        selectDirectory={(path, accept) => setSelect({ path, accept })}
        canWrite={canWrite()}
        storageKey={env.flowerScopeKey?.() ?? env.env_id()}
        renderRunFlower={surface => <EnvAIPage draftCoordinator={drafts} readOnly presentation="companion" engaged={surface.engaged} transcriptVisible={surface.transcriptVisible} embeddedConversation={surface.embeddedConversation} />}
        renderFlower={(surface) => (
          <EnvAIPage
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
        open={!!select()}
        onOpenChange={(open) => {
          if (!open) setSelect(undefined);
        }}
        initialPath={select()?.path || '/'}
        title={automationText(i18n.locale(), 'directory')}
        confirmText={i18n.t('common.actions.save')}
        cancelText={i18n.t('common.actions.cancel')}
        onSelect={(path) => {
          select()?.accept(path);
          setSelect(undefined);
        }}
      />
    </>
  );
}
