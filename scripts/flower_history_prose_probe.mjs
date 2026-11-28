export function observeHistoryProse(viewport) {
  let previous = new Map(), frame, frames = 0, comparisons = 0, overlapping = 0, pairComparisons = 0;
  const identities = new Set(), changes = [];
  const sample = () => {
    frames++;
    const bounds = viewport.getBoundingClientRect(), visible = new Map();
    let last;
    for (const node of viewport.querySelectorAll('[data-flower-message-id] .flower-history-message .flower-chat-md-content')) {
      const box = node.getBoundingClientRect();
      if (!box.width || box.height <= 0 || box.bottom <= bounds.top || box.top >= bounds.bottom || node.closest('[inert],[aria-hidden=true]')) continue;
      const id = node.closest('[data-flower-message-id]').dataset.flowerMessageId;
      const value = { length: node.textContent.length, height: box.height, width: box.width, top: box.top };
      const prior = previous.get(id);
      if (prior && prior.width === value.width) {
        comparisons++;
        if (prior.text !== node.textContent || Math.abs(prior.height - value.height) > 1) {
          if (changes.length < 100) changes.push({ frame: frames, id, before: prior.value, after: value });
        }
        if (last && prior.previousID === last.id && previous.has(last.id)) {
          pairComparisons++;
          const difference = (value.top - last.top) - (prior.value.top - previous.get(last.id).value.top);
          if (Math.abs(difference) > 1 && changes.length < 100) changes.push({ frame: frames, id, neighbor: last.id, difference });
        }
      }
      visible.set(id, { value, width: box.width, height: box.height, text: node.textContent, previousID: last?.id });
      identities.add(id); last = { id, top: box.top };
    }
    if (visible.size > 1) overlapping++;
    previous = visible; frame = requestAnimationFrame(sample);
  };
  sample();
  window.finishFlowerHistoryProseProbe = () => {
    cancelAnimationFrame(frame);
    return { frames, comparisons, pairComparisons, overlapping, identities: identities.size, changes };
  };
}
