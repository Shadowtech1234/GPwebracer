import { clamp } from './vehiclePhysics.js';

export function createDriverInput(onReset) {
  const keys = new Set();
  const drivingKeys = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft',
    'ArrowDown', 'ArrowRight', 'Space', 'KeyR',
  ]);
  let focused = true;
  let resetHeld = false;

  function keydown(event) {
    if (!drivingKeys.has(event.code)) return;
    event.preventDefault();
    if (event.code === 'KeyR') {
      if (!event.repeat) onReset();
      return;
    }
    keys.add(event.code);
  }
  function keyup(event) { keys.delete(event.code); }
  function blur() { focused = false; keys.clear(); }
  function focus() { focused = true; }
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  window.addEventListener('focus', focus);

  function read(state) {
    if (!focused) return { throttle: 0, brake: 0, steering: 0, gear: state.gear };
    const forward = keys.has('KeyW') || keys.has('ArrowUp');
    const backward = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    let throttle = 0;
    let brake = keys.has('Space') || (forward && backward) ? 1 : 0;
    let gear = state.gear;
    let steering = Number(left) - Number(right);

    if (forward && !backward) {
      if (state.speed < -0.5) brake = 1;
      else { gear = 1; throttle = 1; }
    } else if (backward && !forward) {
      if (state.speed > 0.5) brake = 1;
      else { gear = -1; throttle = 1; }
    }

    const pads = globalThis.navigator?.getGamepads?.() ?? [];
    const pad = Array.from(pads).find((item) => item?.connected && item.mapping === 'standard');
    if (pad) {
      const trigger = pad.buttons[7]?.value ?? 0;
      const brakeTrigger = pad.buttons[6]?.value ?? 0;
      const axis = pad.axes[0] ?? 0;
      const stick = Math.sign(axis) * (clamp((Math.abs(axis) - 0.1) / 0.9, 0, 1) ** 1.5);
      if (!left && !right) steering = -stick;
      if (!forward && !backward && trigger > 0.02) {
        gear = 1;
        throttle = trigger;
      }
      brake = Math.max(brake, brakeTrigger);
      const reset = pad.buttons[9]?.pressed ?? false;
      if (reset && !resetHeld) onReset();
      resetHeld = reset;
    } else resetHeld = false;

    if (brake > 0) throttle = 0;
    // Reverse is a recovery gear, limited smoothly to roughly 20 km/h.
    if (gear === -1) throttle *= clamp((6 + state.speed) / 2, 0, 1);
    return { throttle, brake, steering, gear };
  }

  return {
    read,
    clear() { keys.clear(); },
    dispose() {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
    },
  };
}
