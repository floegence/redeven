export function retainPendingLink(current: Element, incoming: Element): boolean {
  const link = current.querySelector('a[data-flower-pending-link]');
  if (!link) return false;
  const probe = incoming.cloneNode(true) as Element;
  const index = Array.from(current.querySelectorAll('a')).indexOf(link as HTMLAnchorElement);
  const candidate = probe.querySelectorAll('a')[index];
  if (!candidate?.classList.contains('flower-chat-md-link')) return false;
  const attributes = Array.from(candidate.attributes, attribute => [attribute.name, attribute.value] as const);
  for (const attribute of Array.from(candidate.attributes)) candidate.removeAttribute(attribute.name);
  for (const attribute of Array.from(link.attributes)) candidate.setAttribute(attribute.name, attribute.value);
  if (!current.isEqualNode(probe)) return false;
  for (const attribute of Array.from(link.attributes)) if (!attributes.some(([name]) => name === attribute.name)) link.removeAttribute(attribute.name);
  for (const [name, value] of attributes) if (link.getAttribute(name) !== value) link.setAttribute(name, value);
  return true;
}
