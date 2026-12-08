export function messageAttachmentPath(source: string): string {
  const parsed = new URL(source, 'http://flower.local');
  if (source.startsWith('/_redeven_proxy/api/ai/threads/') && parsed.origin === 'http://flower.local' && !parsed.search && !parsed.hash
    && /^\/_redeven_proxy\/api\/ai\/threads\/[A-Za-z0-9_-]+\/tool-media\/locator\/[a-f0-9]{64}$/u.test(parsed.pathname)) return parsed.pathname;
  const keys = [...parsed.searchParams.keys()];
  const scopeKeys = ['turn_id', 'queue_id'].filter((key) => parsed.searchParams.has(key));
  if (!source.startsWith('/_redeven_proxy/api/ai/uploads/')
    || parsed.origin !== 'http://flower.local' || parsed.hash
    || !/^\/_redeven_proxy\/api\/ai\/uploads\/upl_[A-Za-z0-9_-]+$/u.test(parsed.pathname)
    || scopeKeys.length !== 1
    || !keys.every((key) => ['thread_id', scopeKeys[0], 'preview', 'side_parent_id'].includes(key))
    || (parsed.searchParams.has('side_parent_id') && (scopeKeys[0] !== 'turn_id' || parsed.searchParams.getAll('side_parent_id').length !== 1 || !/^[\w-]+$/u.test(parsed.searchParams.get('side_parent_id')!)))
    || !['thread_id', scopeKeys[0]].every((key) => {
      const values = parsed.searchParams.getAll(key!);
      return values.length === 1 && Boolean(values[0]!.trim()) && !/[\r\n\0]/u.test(values[0]!);
    })
    || parsed.searchParams.getAll('preview').length > 1
    || (parsed.searchParams.has('preview') && parsed.searchParams.get('preview') !== '1')) {
    throw new Error('Invalid Flower attachment preview URL.');
  }
  parsed.searchParams.set('preview', '1');
  return `${parsed.pathname}${parsed.search}`;
}

export function sideMessageAttachmentPath(source: string, parent: string, child: string) {
  const parsed = new URL(messageAttachmentPath(source), 'http://flower.local');
  if (!/^[\w-]+$/u.test(parent) || parsed.searchParams.get('thread_id') !== child || !parsed.searchParams.has('turn_id') || parsed.searchParams.has('side_parent_id')) throw new Error('Invalid side attachment identity.');
  parsed.searchParams.set('side_parent_id', parent);
  return parsed.pathname + parsed.search;
}
