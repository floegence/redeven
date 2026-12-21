export const documentID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export type DocumentIntent = { id: string; proposalID?: string } | { library: 'dashboard' };

export function boardID(href: string) {
  const parts = href.split('/');
  if (parts.length === 3 && parts[0] === '#docs' && documentID.test(parts[1]) && parts[2] === 'dashboard')
    return parts[1];
}

// Only Environment document links. The console owns the /dashboard path.
export function documentIntent(url: URL): DocumentIntent | undefined {
  const board = boardID(url.hash);
  if (board) return { id: board };
  const [page, id, extra] = url.hash.split('/');
  if (extra === undefined && (page === '#docs' || page === '#dashboard') && documentID.test(id)) return { id };
  if (url.hash === '#dashboard') return { library: 'dashboard' };
  if (url.hash || url.searchParams.get('surface') !== 'dashboard') return;
  const target = url.searchParams.get('id') ?? url.searchParams.get('document_id');
  if (target === null) return { library: 'dashboard' };
  if (documentID.test(target)) return { id: target };
}
