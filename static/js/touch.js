// Touch input: the D-pad, drag-to-look and tap-to-inspect. Each finger is followed
// by its pointer id, so walking and looking work at the same time.
const TAP_PIXELS = 10;
const TAP_MS = 250;

const $ = (id) => document.getElementById(id);

// Returns a function that drops everything currently held.
export function initTouch({ canvas, isActive, hold, look, tap, menu }) {
  const pad = $('dpad');
  const cells = [...pad.children]; // 3 x 3, row by row
  const fingers = new Map(); // pointer id -> where that finger started and is now
  let padId = null;
  let lookId = null; // the one finger turning the camera

  // Direction comes from the third of the pad under the thumb. Beyond the edge counts
  // as the nearest third, so a thumb that strays keeps steering.
  function steer(event) {
    const box = pad.getBoundingClientRect();
    const third = (offset, size) => Math.max(0, Math.min(2, Math.floor(offset / size * 3)));
    const column = third(event.clientX - box.left, box.width);
    const row = third(event.clientY - box.top, box.height);
    press(row * 3 + column, { KeyW: row === 0, KeyS: row === 2, KeyA: column === 0, KeyD: column === 2 });
  }

  function press(cell, held) {
    for (const [code, down] of Object.entries(held)) hold(code, down);
    cells.forEach((element, i) => element.classList.toggle('on', i === cell && i !== 4));
  }

  function releasePad() {
    padId = null;
    press(-1, { KeyW: false, KeyS: false, KeyA: false, KeyD: false });
  }

  pad.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (padId !== null) return;
    padId = event.pointerId;
    pad.setPointerCapture(padId);
    steer(event);
  });
  pad.addEventListener('pointermove', (event) => {
    if (event.pointerId === padId) steer(event);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave']) {
    pad.addEventListener(type, (event) => {
      if (event.pointerId !== padId) return;
      // While captured, leaving the border is not letting go.
      if (type === 'pointerleave' && pad.hasPointerCapture(padId)) return;
      releasePad();
    });
  }

  function drop(event) {
    fingers.delete(event.pointerId);
    if (event.pointerId === lookId) lookId = null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!isActive()) return;
    const { clientX: x, clientY: y, timeStamp: time } = event;
    fingers.set(event.pointerId, { startX: x, startY: y, x, y, time, dragged: false });
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    const dx = event.clientX - finger.x, dy = event.clientY - finger.y;
    finger.x = event.clientX;
    finger.y = event.clientY;
    finger.dragged ||= Math.hypot(finger.x - finger.startX, finger.y - finger.startY) >= TAP_PIXELS;
    if (!finger.dragged) return;
    lookId ??= event.pointerId;
    // Only movement since this finger's last event counts, so changing fingers never jumps.
    if (event.pointerId === lookId) look(dx, dy);
  });
  canvas.addEventListener('pointerup', (event) => {
    const finger = fingers.get(event.pointerId);
    drop(event);
    if (finger && !finger.dragged && event.timeStamp - finger.time < TAP_MS) {
      tap(event.clientX, event.clientY);
    }
  });
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('lostpointercapture', drop);
  // No imitation mouse events after a tap, or their click could land in the movie card.
  canvas.addEventListener('touchend', (event) => {
    if (event.cancelable) event.preventDefault();
  }, { passive: false });

  for (const element of [pad, canvas]) {
    element.addEventListener('contextmenu', (event) => event.preventDefault());
  }
  $('menu').addEventListener('click', menu);
  $('touch-hud').hidden = false;

  return () => {
    releasePad();
    fingers.clear();
    lookId = null;
  };
}
