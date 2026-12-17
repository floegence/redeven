export function createFlowerLayoutMotion(duration: number) {
  let previous: number | undefined;
  let elapsed = 0;
  return (frame?: number) => {
    if (frame !== undefined) {
      elapsed += Math.min(24, Math.max(0, frame - (previous ?? frame)));
      previous = frame;
    }
    const fraction = Math.min(1, elapsed / duration);
    return fraction * fraction * (3 - 2 * fraction);
  };
}
