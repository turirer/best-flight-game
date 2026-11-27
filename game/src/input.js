// Pilot input: held keys and on-screen buttons give continuous control
// deflections; one-shot presses (pause, camera, autopilot, restart, mute,
// confirm) are queued as flags and taken once by the loop, so a press
// between frames is never lost and never counted twice.

export const ACT_CONFIRM = 1;
export const ACT_PAUSE = 2;
export const ACT_CAMERA = 4;
export const ACT_AUTOPILOT = 8;
export const ACT_RESTART = 16;
export const ACT_MUTE = 32;

const HOLD_KEYS = {
  pitchUp: ['ArrowUp'],
  pitchDown: ['ArrowDown'],
  rollLeft: ['ArrowLeft', 'KeyA'],
  rollRight: ['ArrowRight', 'KeyD'],
  throttleUp: ['KeyW', 'ShiftLeft', 'ShiftRight'],
  throttleDown: ['KeyS', 'ControlLeft', 'ControlRight'],
  brake: ['KeyB'],
};

const PRESS_KEYS = {
  Space: ACT_CONFIRM,
  Enter: ACT_CONFIRM,
  KeyP: ACT_PAUSE,
  Escape: ACT_PAUSE,
  KeyC: ACT_CAMERA,
  KeyG: ACT_AUTOPILOT,
  KeyR: ACT_RESTART,
  KeyM: ACT_MUTE,
};

export function createInput() {
  const held = {
    pitchUp: false, pitchDown: false,
    rollLeft: false, rollRight: false,
    throttleUp: false, throttleDown: false,
    brake: false,
  };
  let actions = 0;

  const keyToHold = new Map();
  for (const [name, codes] of Object.entries(HOLD_KEYS)) {
    for (const code of codes) keyToHold.set(code, name);
  }

  window.addEventListener('keydown', (event) => {
    const hold = keyToHold.get(event.code);
    if (hold) {
      held[hold] = true;
      event.preventDefault();
      return;
    }
    const press = PRESS_KEYS[event.code];
    if (press) {
      if (!event.repeat) actions |= press;
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    const hold = keyToHold.get(event.code);
    if (hold) held[hold] = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of all.
  window.addEventListener('blur', () => {
    for (const k of Object.keys(held)) held[k] = false;
  });

  // On-screen buttons: press-and-hold, with a visual "held" state.
  for (const btn of document.querySelectorAll('[data-hold]')) {
    const name = btn.dataset.hold;
    const on = (e) => { held[name] = true; btn.classList.add('held'); e.preventDefault(); };
    const off = () => { held[name] = false; btn.classList.remove('held'); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('pointercancel', off);
  }

  return {
    /** Current control deflections in stepFlight's shape. */
    controls() {
      return {
        pitchIn: (held.pitchUp ? 1 : 0) - (held.pitchDown ? 1 : 0),
        rollIn: (held.rollRight ? 1 : 0) - (held.rollLeft ? 1 : 0),
        throttleIn: (held.throttleUp ? 1 : 0) - (held.throttleDown ? 1 : 0),
        brake: held.brake,
      };
    },
    /** True while any flight control is being held (autopilot yields). */
    anyHeld() {
      return held.pitchUp || held.pitchDown || held.rollLeft || held.rollRight || held.throttleUp || held.throttleDown;
    },
    /** The one-shot presses since the last call, as ACT_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** Queue an action from a DOM button click. */
    press(flag) {
      actions |= flag;
    },
  };
}
