export const columns = 104,
  rows = 10000,
  maxCells = 50000,
  maxSheets = 16,
  maxBytes = 2 * 1024 * 1024;
export type Cell = { x: number; y: number };
export const letter = (n: number) =>
  (n > 26 ? String.fromCharCode(64 + Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
export const address = ({ x, y }: Cell) => letter(x) + y;
export function position(a: string): Cell | undefined {
  const m = /^([A-Z]{1,2})([1-9]\d{0,4})$/.exec(a.toUpperCase());
  if (!m) return;
  const x = Array.from(m[1]).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0),
    y = Number(m[2]);
  if (x <= columns && y <= rows) return { x, y };
}

export function bounds(start: Cell, end: Cell) {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}
export type Rectangle = ReturnType<typeof bounds>;
