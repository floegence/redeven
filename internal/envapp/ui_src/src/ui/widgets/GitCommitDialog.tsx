import { For, Show, createMemo } from 'solid-js';
import { Button, Textarea } from '@floegence/floe-webapp-core/ui';
import { Dialog } from '../primitives/EnvAppModal';
import type { GitWorkspaceChange } from '../protocol/redeven_v1';
import { exactGitPath, isGitWorkspaceDirectoryEntry } from '../utils/gitWorkbench';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { gitChangePathClass } from './GitChrome';
import { useI18n } from '../i18n';
import {
  GIT_CHANGED_FILES_CELL_CLASS,
  GIT_CHANGED_FILES_HEADER_CELL_CLASS,
  GIT_CHANGED_FILES_HEAD_CLASS,
  GIT_CHANGED_FILES_HEADER_ROW_CLASS,
  GIT_CHANGED_FILES_TABLE_CLASS,
  GitChangeMetrics,
  GitChangeStatusPill,
  GitContentSkeleton,
  GitPagedTableFooter,
  GitStatStrip,
  GitTableFrame,
  gitChangedFilesRowClass,
} from './GitWorkbenchPrimitives';

export interface GitCommitDialogProps {
  open: boolean;
  branch?: string;
  stagedItems: GitWorkspaceChange[];
  totalCount?: number;
  hasMore?: boolean;
  loadingItems?: boolean;
  message: string;
  loading?: boolean;
  canCommit?: boolean;
  onMessageChange?: (value: string) => void;
  onConfirm?: () => void;
  onLoadMore?: () => void;
  onClose: () => void;
}

function itemPath(item: GitWorkspaceChange): string {
  return exactGitPath(item.displayPath || item.path || item.newPath || item.oldPath) || '(unknown path)';
}

export function GitCommitDialog(props: GitCommitDialogProps) {
  const i18n = useI18n();
  const loadedCount = createMemo(() => props.stagedItems.reduce((sum, item) => sum + (isGitWorkspaceDirectoryEntry(item) ? Number(item.descendantFileCount ?? 0) : 1), 0));
  const fileCount = createMemo(() => Math.max(loadedCount(), Number(props.totalCount ?? 0)));
  const partial = createMemo(() => fileCount() > loadedCount());
  const completeMetrics = createMemo(() => !partial() && !props.hasMore && !props.loadingItems && props.stagedItems.every(item => !isGitWorkspaceDirectoryEntry(item) && typeof item.additions === 'number' && typeof item.deletions === 'number'));
  const additions = createMemo(() => props.stagedItems.reduce((sum, item) => sum + Number(item.additions ?? 0), 0));
  const deletions = createMemo(() => props.stagedItems.reduce((sum, item) => sum + Number(item.deletions ?? 0), 0));
  const outlineControlClass = redevenSurfaceRoleClass('control');

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !props.loading) props.onClose();
      }}
      title={i18n.t('git.commitDialog.title')}
      class="git-operation-dialog" contentClass="git-dialog-body"
      footer={(
        <div class="git-dialog-actions">
          <Button size="md" variant="outline" class={outlineControlClass} onClick={props.onClose} disabled={props.loading}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button size="md" variant="default" onClick={() => props.onConfirm?.()} loading={props.loading} disabled={!props.canCommit}>
            {i18n.t('git.commitDialog.commit')}
          </Button>
        </div>
      )}
    >
      <div class="space-y-3">
        <Show when={props.branch}><div class="truncate font-mono text-sm font-medium" title={props.branch}>{props.branch}</div></Show>
        <div class="text-xs text-muted-foreground">{i18n.t('git.commitDialog.description')}</div>

        <GitStatStrip
          columnsClass="grid-cols-1 gap-1 sm:grid-cols-3"
          items={[
            { label: i18n.t('git.commitDialog.filesReady'), value: i18n.tn('git.common.fileCount', fileCount()) },
            { label: i18n.t('git.commitDialog.addedLines'), value: completeMetrics() ? <span class="text-success">+{additions()}</span> : '—' },
            { label: i18n.t('git.commitDialog.removedLines'), value: completeMetrics() ? <span class="text-error">-{deletions()}</span> : '—' },
          ]}
        />

        <GitTableFrame>
          <Show
            when={!props.loadingItems || props.stagedItems.length > 0}
            fallback={(
              <GitContentSkeleton
                label={i18n.t('git.commitDialog.loadingStagedFiles')}
                variant="changed-files"
                rows={4}
              />
            )}
          >
            <div class="max-h-[16rem] overflow-auto">
              <table class={GIT_CHANGED_FILES_TABLE_CLASS}>
                <thead class={GIT_CHANGED_FILES_HEAD_CLASS}>
                  <tr class={GIT_CHANGED_FILES_HEADER_ROW_CLASS}>
                    <th class={GIT_CHANGED_FILES_HEADER_CELL_CLASS}>{i18n.t('git.common.path')}</th>
                    <th class={GIT_CHANGED_FILES_HEADER_CELL_CLASS}>{i18n.t('git.common.status')}</th>
                    <th class={GIT_CHANGED_FILES_HEADER_CELL_CLASS}>{i18n.t('git.common.changes')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={props.stagedItems}>
                    {(item) => (
                      <tr class={gitChangedFilesRowClass(false)}>
                        <td class={GIT_CHANGED_FILES_CELL_CLASS}>
                          <div class={`truncate whitespace-pre text-[11px] font-medium ${gitChangePathClass(item.changeType)}`} title={itemPath(item)}>{itemPath(item)}</div>
                        </td>
                        <td class={GIT_CHANGED_FILES_CELL_CLASS}><Show when={isGitWorkspaceDirectoryEntry(item)} fallback={<GitChangeStatusPill change={item.changeType} />}>{i18n.t('git.common.folder')}</Show></td>
                        <td class={GIT_CHANGED_FILES_CELL_CLASS}><Show when={isGitWorkspaceDirectoryEntry(item)} fallback={<GitChangeMetrics additions={item.additions} deletions={item.deletions} />}>{i18n.tn('git.common.fileCount', Number(item.descendantFileCount ?? 0))}</Show></td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
            <Show when={props.hasMore || (props.loadingItems && props.stagedItems.length > 0)}>
              <GitPagedTableFooter
                summary={partial()
                  ? i18n.t('git.commitDialog.moreStagedFilesAvailable')
                  : i18n.t('git.commitDialog.loadMoreStagedFiles')}
                onLoadMore={props.onLoadMore}
                hasMore={props.hasMore}
                loading={props.loadingItems && props.stagedItems.length > 0}
                loadingStatus={i18n.t('git.commitDialog.loadingNextStagedFiles')}
              />
            </Show>
          </Show>
        </GitTableFrame>

        <div>
          <label for="git-commit-message" class="mb-1 block text-xs font-medium text-foreground">{i18n.t('git.commitDialog.messageLabel')}</label>
          <Textarea
            id="git-commit-message"
            disabled={props.loading}
            rows={4}
            class="resize-y"
            value={props.message}
            placeholder={i18n.t('git.commitDialog.messagePlaceholder')}
            onInput={(event) => props.onMessageChange?.(event.currentTarget.value)}
          />
        </div>
      </div>
    </Dialog>
  );
}
