import type { GitListWorkspacePageResponse, GitWorkspaceChange } from '../protocol/redeven_v1';
import { exactGitPath, isGitWorkspaceDirectoryEntry, workspaceDirectoryPath, type GitWorkspaceViewSection } from '../utils/gitWorkbench';

export type GitWorkspaceDirectoryLoader = (section: GitWorkspaceViewSection, directoryPath: string, offset?: number) => Promise<GitListWorkspacePageResponse | undefined>;
export interface GitWorkspaceTreeNode { key: string; path: string; label: string; directory: boolean; item?: GitWorkspaceChange; children: GitWorkspaceTreeNode[] }

/** Directory summaries are lazy boundaries; file inventories may also be flat. */
export function buildGitWorkspaceTree(items: readonly GitWorkspaceChange[], basePath = ''): GitWorkspaceTreeNode[] {
  const roots: GitWorkspaceTreeNode[] = [];
  const directories = new Map<string, GitWorkspaceTreeNode>();
  const ensureDirectory = (path: string): GitWorkspaceTreeNode => {
    const existing = directories.get(path);
    if (existing) return existing;
    const split = path.lastIndexOf('/');
    const parent = split < 0 ? '' : path.slice(0, split);
    const node: GitWorkspaceTreeNode = { key: `directory:${path}`, path, label: path.slice(split + 1), directory: true, children: [] };
    directories.set(path, node);
    (parent && parent !== basePath ? ensureDirectory(parent).children : roots).push(node);
    return node;
  };
  for (const item of items) {
    const path = isGitWorkspaceDirectoryEntry(item) ? workspaceDirectoryPath(item) : exactGitPath(item.newPath || item.path || item.oldPath || item.displayPath);
    if (!path || (basePath && !path.startsWith(`${basePath}/`))) continue;
    if (isGitWorkspaceDirectoryEntry(item)) { ensureDirectory(path).item = item; continue; }
    const split = path.lastIndexOf('/');
    const parent = split < 0 ? '' : path.slice(0, split);
    (parent && parent !== basePath ? ensureDirectory(parent).children : roots).push({ key: JSON.stringify([item.section, path, item.oldPath]), path, label: path.slice(split + 1), directory: false, item, children: [] });
  }
  // Only inferred folders can share a row. A real directory owns a page,
  // actions and an independent refresh lifetime, even with a single child.
  const arrange = (nodes: GitWorkspaceTreeNode[]) => {
    nodes.sort((a, b) => Number(b.directory) - Number(a.directory) || a.label.localeCompare(b.label));
    for (const node of nodes) {
      while (!node.item && node.children.length === 1 && node.children[0].directory && !node.children[0].item) {
        const child = node.children[0];
        node.label += `/${child.label}`;
        node.path = child.path;
        node.key = child.key;
        node.children = child.children;
      }
      arrange(node.children);
    }
  };
  arrange(roots);
  return roots;
}
