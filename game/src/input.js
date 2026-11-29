// Keyboard, mouse and pointer lock: everything the game needs to know about the hands on the
// Pointer lock is requested only after a user gesture, per browser security rules.
// keyboard, held in one place. This module knows nothing about the game itself. It only
// records what is held, what was pressed since the last frame, and how far the mouse moved.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { left: false, right: false };
    this.lookX = 0;
    this.lookY = 0;
    this.wheel = 0;
    this.locked = false;
    this.onLockChange = null;
    this.onLockError = null;
    this.onGesture = null;

    // Keys the browser would otherwise use for scrolling or tabbing stay with the game.
    const swallowed = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (swallowed.includes(e.code)) e.preventDefault();
      this.onGesture?.();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    // A lost focus must not leave a key stuck down.
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.left = this.mouse.right = false;
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
      this.onGesture?.();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Movement deltas only mean something while the pointer is locked.
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookX += e.movementX || 0;
      this.lookY += e.movementY || 0;
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.mouse.left = this.mouse.right = false;
      this.onLockChange?.(this.locked);
    });

    // A refused lock is a normal browser state (a second request too soon, or no support).
    // The game turns it into a visible pause card rather than a frozen camera.
    document.addEventListener('pointerlockerror', () => this.onLockError?.());

    // A touch is a gesture too, which is all the audio needs.
    window.addEventListener('touchstart', () => this.onGesture?.(), { passive: true });
  }

  /** Is this key held down right now? */
  held(code) {
    return this.keys.has(code);
  }

  /** True once per press, then forgotten. */
  tapped(code) {
    if (!this.pressed.has(code)) return false;
    this.pressed.delete(code);
    return true;
  }

  /** Ask the browser to capture the mouse; a refusal is normal and harmless. */
  requestLock() {
    if (this.locked) return;
    const pending = this.canvas.requestPointerLock?.();
    if (pending && typeof pending.catch === 'function') pending.catch(() => this.onLockError?.());
  }

  /** Take the mouse movement since the last call, then reset it. */
  consumeLook() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  /** Take the wheel steps since the last call, then reset them. */
  consumeWheel() {
    const steps = this.wheel;
    this.wheel = 0;
    return steps;
  }

  /** Clear the one-shot presses at the end of a frame. */
  endFrame() {
    this.pressed.clear();
  }
}
