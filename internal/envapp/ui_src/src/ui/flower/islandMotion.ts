type Box = { left: number; top: number; width: number; height: number };

export function installIslandMotion(frame: HTMLElement, shell: HTMLElement, scene: HTMLElement) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let previous: Box | undefined;
  let morph: Animation | undefined;
  let reveal: Animation | undefined;
  const cancel = () => { morph?.cancel(); reveal?.cancel(); morph = undefined; reveal = undefined; };
  const sync = () => {
    const { left, top, width, height } = frame.style;
    const next = { left: parseFloat(left), top: parseFloat(top), width: parseFloat(width), height: parseFloat(height) };
    if (frame.getAttribute('aria-hidden') === 'true' || !Object.values(next).every(Number.isFinite) || next.width <= 0 || next.height <= 0) {
      cancel(); previous = undefined; return;
    }
    const start = previous;
    previous = next;
    if (!start || reduced.matches) { cancel(); return; }
    if (next.width === start.width && next.height === start.height) return;
    const transform = morph?.playState === 'running' ? getComputedStyle(shell).transform : 'none';
    const current = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
    cancel();
    const dx = start.left + current.e - next.left, dy = start.top + current.f - next.top;
    const widthRatio = start.width * current.a / next.width, heightRatio = start.height * current.d / next.height;
    const timing = { duration: 360, easing: 'cubic-bezier(.22,.7,.18,1)' };
    morph = shell.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${widthRatio}, ${heightRatio})` }, { transform: 'none' }], timing);
    const inset = [dy, next.width - dx - next.width * widthRatio, next.height - dy - next.height * heightRatio, dx].map(amount => `${Math.max(0, amount)}px`).join(' ');
    const corner = getComputedStyle(scene).borderBottomLeftRadius;
    reveal = scene.animate([{ clipPath: `inset(${inset} round 0 0 ${corner} ${corner})`, opacity: .78 }, { clipPath: `inset(0px round 0 0 ${corner} ${corner})`, opacity: 1 }], timing);
  };
  const observer = new MutationObserver(sync);
  observer.observe(frame, { attributes: true, attributeFilter: ['style', 'aria-hidden'] });
  reduced.addEventListener('change', cancel);
  sync();
  return () => { observer.disconnect(); reduced.removeEventListener('change', cancel); cancel(); };
}
