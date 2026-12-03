// input.js — keyboard and mouse state for Emberline Grand Prix.
// Keys are polled each frame; mouse clicks are delivered as events the menu
// consumes, so the game never needs a networked pointer lock or any library.

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set(); // keys pressed since the last frame was consumed
  let mouse = { x: 0, y: 0, clicked: false, clickX: 0, clickY: 0 };

  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'brake',
    Enter: 'enter',
    Escape: 'escape',
    KeyR: 'restart',
    KeyP: 'pause',
    KeyM: 'mute',
  };

  function onKeyDown(e) {
    const action = KEYMAP[e.code];
    if (!action) return;
    if (['up', 'down', 'left', 'right', 'brake'].includes(action)) e.preventDefault();
    if (!keys.has(action)) pressed.add(action);
    keys.add(action);
  }
  function onKeyUp(e) {
    const action = KEYMAP[e.code];
    if (action) keys.delete(action);
  }
  function onMouseMove(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
  }
  function onMouseDown(e) {
    onMouseMove(e);
    mouse.clicked = true;
    mouse.clickX = mouse.x;
    mouse.clickY = mouse.y;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  return {
    // Held actions, live this frame.
    get up() { return keys.has('up'); },
    get down() { return keys.has('down'); },
    get left() { return keys.has('left'); },
    get right() { return keys.has('right'); },
    get brake() { return keys.has('brake'); },
    // One-shot: true once per physical press, then cleared by endFrame().
    wasPressed(action) { return pressed.has(action); },
    get mouse() { return mouse; },
    consumeClick() {
      const c = mouse.clicked;
      mouse.clicked = false;
      return c ? { x: mouse.clickX, y: mouse.clickY } : null;
    },
    endFrame() { pressed.clear(); },
  };
}
