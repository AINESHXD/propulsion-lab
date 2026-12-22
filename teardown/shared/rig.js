// Turning, sliding and zooming the view with a mouse, a pen or fingers, shared by every 3D viewer.
// h: {canvas, st, camTo, takeOver(), ready(), inspect(): the inspection tools, dragged?()}
// Returns {hover()}: the pointer's last resting place since the last call, or null.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function initRig(h) {
  const {canvas} = h;
  const ptrs = new Map();
  let pinch0 = 0;
  let down = null;
  canvas.addEventListener('pointerdown', (e) => {
    h.takeOver();
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    down = ptrs.size === 1 && e.button === 0 && !e.shiftKey ? [e.clientX, e.clientY] : null;
    canvas.classList.add('drag');
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
  });
  let hoverAt = null;
  canvas.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) {
      if (e.pointerType === 'mouse') hoverAt = [e.clientX, e.clientY];
      return;
    }
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1 && h.inspect().nav.wantsPan(e)) h.inspect().nav.pan(e.clientX - prev[0], e.clientY - prev[1]);
    else if (ptrs.size === 1) {
      h.camTo.az -= (e.clientX - prev[0]) * 0.006;
      h.camTo.el = clamp(h.camTo.el + (e.clientY - prev[1]) * 0.005, -1.569, 1.569);
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) {
        down = null;
        h.dragged?.();
      }
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      // two fingers: spread to zoom, move together to slide
      h.inspect().nav.pan((e.clientX - prev[0]) / 2, (e.clientY - prev[1]) / 2);
      if (pinch0 > 0) h.camTo.k = clamp(h.camTo.k * (pinch0 / d), 0.03, 2.5);
      pinch0 = d;
    }
  });
  const up = (e) => {
    if (down && ptrs.size === 1 && h.ready()) h.inspect().click(h.st.pick(e.clientX, e.clientY), e);
    down = null;
    ptrs.delete(e.pointerId);
    if (!ptrs.size) canvas.classList.remove('drag');
    pinch0 = 0;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', (e) => {
    down = null;
    up(e);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    h.takeOver();
    h.camTo.k = clamp(h.camTo.k * Math.exp(e.deltaY * 0.001), 0.03, 2.5);
  }, {passive: false});
  return {hover: () => {
    const at = hoverAt;
    hoverAt = null;
    return at;
  }};
}
