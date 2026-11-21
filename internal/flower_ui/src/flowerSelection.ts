export function hasSelectedRange(selection: Selection | null): selection is Selection {
  if (!selection) return false;
  for (let index = 0; index < selection.rangeCount; index++) {
    if (!selection.getRangeAt(index).collapsed) return true;
  }
  return false;
}
