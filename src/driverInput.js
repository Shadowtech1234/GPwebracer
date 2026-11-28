// Keyboard travel is rate-limited. Analog controls already report pedal/stick travel.
const toward = (from, to, distance) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), distance);

function shape(value, exponent = 1) {
  const travel = Math.max(0, Math.min(1, (Math.abs(value) - 0.08) / 0.92));
  return Math.sign(value) * travel ** exponent;
}

export function updateControls(state, command, dt) {
  const keys = state.keyTravel;
  for (const pedal of ['throttle', 'brake']) {
    const target = command[pedal];
    keys[pedal] = toward(keys[pedal], target, dt * (target > keys[pedal] ? 6 : 10));
  }
  let time = dt;
  if (keys.steering * command.steering <= 0) {
    time = Math.max(0, dt - Math.abs(keys.steering) / 5);
    keys.steering = toward(keys.steering, 0, 5 * dt);
  }
  keys.steering = toward(keys.steering, command.steering, 3 * time);
  const pad = command.analog;
  state.steering = keys.steering || pad?.steering || 0;
  state.brake = Math.max(keys.brake, pad?.brake ?? 0);
  state.throttle = Math.max(keys.throttle, pad?.throttle ?? 0);
}

export function createDriverInput(onReset) {
  const keys = new Set();
  const bindings = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft',
    'ArrowDown', 'ArrowRight', 'Space', 'KeyR', 'KeyX', 'KeyZ', 'KeyG', 'KeyI']);
  const actions = new Set();
  const actionKeys = new Set(['KeyX', 'KeyZ', 'KeyG', 'KeyI']);
  let heldButtons = new Set();
  let focused = true;
  let resetHeld = false;

  function keydown(event) {
    if (!bindings.has(event.code)) return;
    event.preventDefault();
    if (event.code === 'KeyR') {
      if (!event.repeat) onReset();
    } else if (actionKeys.has(event.code)) {
      if (!event.repeat) actions.add(event.code);
    } else keys.add(event.code);
  }
  function keyup(event) { keys.delete(event.code); }
  function clear() { keys.clear(); actions.clear(); }
  function blur() { focused = false; clear(); }
  function focus() { focused = true; }
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', blur);
  window.addEventListener('focus', focus);

  function read() {
    const pads = focused ? globalThis.navigator?.getGamepads?.() : null;
    const pad = Array.from(pads ?? []).find(p => p?.connected && p.mapping === 'standard');
    const pressed = index => Boolean(pad?.buttons[index]?.pressed);
    const trigger = index => shape(pad?.buttons[index]?.value ?? 0);
    const stickY = shape(pad?.axes[3] ?? 0);
    const reset = pressed(9);
    const resetPressed = reset && !resetHeld;
    resetHeld = reset;
    const buttons = new Set([0, 4, 5, 10].filter(pressed));
    const edge = index => buttons.has(index) && !heldButtons.has(index);
    const shift = Number(actions.has('KeyX') || edge(5)) - Number(actions.has('KeyZ') || edge(4));
    const automatic = actions.has('KeyG') || edge(10);
    const toggleAssists = actions.has('KeyI') || edge(0);
    heldButtons = buttons;
    actions.clear();
    const left = keys.has('KeyA') || keys.has('ArrowLeft') || pressed(14);
    const right = keys.has('KeyD') || keys.has('ArrowRight') || pressed(15);
    return {
      reset: resetPressed, shift, automatic, toggleAssists,
      throttle: Number(keys.has('KeyW') || keys.has('ArrowUp') || pressed(12)),
      brake: Number(keys.has('KeyS') || keys.has('ArrowDown') || pressed(13)),
      steering: Number(left) - Number(right),
      analog: {
        steering: -shape(pad?.axes[0] ?? 0, 1.5),
        throttle: Math.max(trigger(7), -stickY),
        brake: Math.max(0, stickY) ** 2.5,
      },
      serviceBrake: Math.max(Number(keys.has('Space') || pressed(11)), trigger(6)),
    };
  }

  return { read, clear, dispose() {
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', blur);
    window.removeEventListener('focus', focus);
  } };
}
