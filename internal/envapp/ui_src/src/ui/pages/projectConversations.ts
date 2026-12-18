import type { WorkItem } from './ProjectDeliveryDialog';

export type ProjectThread = {
  work_item_id?: string;
  thread_id: string;
  project_role_id?: string;
  title: string;
  run_status: string;
  working_dir?: string;
  project_dir?: string;
};

export type ConversationRow = { thread: ProjectThread; work: WorkItem[] };

export function conversationTitle(thread: ProjectThread | undefined, fallback: string) {
  const title = thread?.title.trim() || fallback;
  const firstLine = title.split(/\r?\n/, 1)[0];
  const characters = Array.from(firstLine);
  return characters.length > 52 || title !== firstLine ? characters.slice(0, 52).join('') + '…' : firstLine;
}

export function projectConversations(threads: ProjectThread[], items: WorkItem[]) {
  const execution = new Set(items.map(item => item.execution_thread_id).filter(Boolean));
  const rows = new Map<string, ConversationRow>();
  for (const thread of threads) {
    if (!execution.has(thread.thread_id)) rows.set(thread.thread_id, {thread, work:[]});
  }
  for (const item of items) {
    const latest = item.latest_thread_id;
    if (!latest) continue;
    if (execution.has(latest)) {
      const source = item.source_thread_id ?? item.execution_scope?.source_thread;
      if (source) rows.get(source)?.work.push(item);
      continue;
    }
    const existing = rows.get(latest);
    if (existing) {
      if (existing.thread.project_role_id === item.role_id) existing.work.unshift(item);
    } else {
      const thread = {thread_id:latest,project_role_id:item.role_id,work_item_id:item.work_item_id,title:item.goal,run_status:'unknown'};
      rows.set(latest,{thread,work:[item]});
    }
  }
  return rows;
}
