// JSDOM has no layout engine. Geometry is qualified in the renderer, not here.
window.matchMedia ??= (media: string) => Object.assign(new EventTarget(), {
  media, matches: false, onchange: null, addListener() {}, removeListener() {},
});
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
