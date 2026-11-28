import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCarController } from '../src/carPhysics.js';
import { buildCircuit } from '../src/trackbuilder.js';
import { practiceCircuit } from '../src/data/tracks.js';
import {
  FIXED_STEP, createVehicleConfig, createVehicleState,
  stepVehicle, tireEnvelope,
} from '../src/vehiclePhysics.js';

const neutral = { throttle: 0, brake: 0, steering: 0, gear: 1 };
function simulate({ speed = 0, seconds = 1, input = neutral, surface = () => 1, config = createVehicleConfig() } = {}) {
  const state = createVehicleState();
  state.velocityX = speed;
  for (let tick = 0; tick < Math.round(seconds / FIXED_STEP); tick++) {
    stepVehicle(state, config, input, surface);
  }
  return state;
}
function createDriver(surface = () => true, spawn = { x: 0, z: 0, heading: 0 }) {
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const car = new THREE.Group();
  const driver = createCarController(car, surface, spawn);
  return {
    car, ...driver,
    key(code, down = true) {
      listeners.get(down ? 'keydown' : 'keyup')({ code, repeat: false, preventDefault() {} });
    },
    event(type) { listeners.get(type)(); },
    run(seconds, fps = 120) {
      for (let frame = 0; frame < Math.round(seconds * fps); frame++) driver.update(1 / fps);
    },
  };
}

test('keyboard pedal and steering ramps match the intended input timing', () => {
  const state = simulate({ seconds: 0.1, input: { ...neutral, throttle: 1, steering: 1 } });
  assert.ok(Math.abs(state.throttle - 0.6) < 0.001);
  assert.ok(Math.abs(state.steering - 0.3) < 0.001);
  const config = createVehicleConfig();
  for (let tick = 0; tick < 24; tick++) stepVehicle(state, config, neutral, () => 1);
  assert.equal(state.throttle, 0);
  assert.equal(state.steering, 0);
});

test('high speed widens the turn; short taps allow small line corrections', () => {
  const slow = simulate({ speed: 20, seconds: 1, input: { ...neutral, steering: 1 } });
  const fast = simulate({ speed: 60, seconds: 1, input: { ...neutral, steering: 1 } });
  const slowRadius = Math.hypot(slow.velocityX, slow.velocityY) / slow.yawRate;
  const fastRadius = Math.hypot(fast.velocityX, fast.velocityY) / fast.yawRate;
  assert.ok(fastRadius > slowRadius * 3);
  assert.ok(fast.steerAngle < slow.steerAngle);
  const tap = simulate({ speed: 60, seconds: 0.1, input: { ...neutral, steering: 1 } });
  assert.ok(tap.heading > 0 && tap.heading < THREE.MathUtils.degToRad(3));
});

test('car momentum and yaw develop through forces instead of following the nose instantly', () => {
  const state = simulate({ speed: 40, seconds: 0.3, input: { ...neutral, steering: 1 } });
  const velocityHeading = Math.atan2(state.velocityY, state.velocityX);
  assert.ok(Math.abs(state.heading - velocityHeading) > 0.005);
  assert.ok(state.yawRate > 0);
  const previousHeading = state.heading;
  stepVehicle(state, createVehicleConfig(), neutral, () => 1);
  assert.ok(state.heading > previousHeading);
});

test('combined tire demand shares grip and excessive slip falls below peak', () => {
  const capacity = 3000;
  const peak = tireEnvelope(0, capacity * 2, capacity);
  const slide = tireEnvelope(0, capacity * 12, capacity);
  const combined = tireEnvelope(capacity * 2, capacity * 2, capacity);
  assert.ok(Math.abs(peak.y - capacity) < 0.001);
  assert.ok(Math.abs(slide.y / capacity - 0.85) < 0.001);
  assert.ok(combined.y < peak.y);
  assert.ok(slide.sliding);
});

test('lifting conserves more cornering grip than accelerating through the same bend', () => {
  const coast = simulate({ speed: 30, seconds: 1, input: { ...neutral, steering: 0.6 } });
  const power = simulate({ speed: 30, seconds: 1, input: { ...neutral, steering: 0.6, throttle: 1 } });
  const coastRadius = Math.hypot(coast.velocityX, coast.velocityY) / Math.abs(coast.yawRate);
  const powerRadius = Math.hypot(power.velocityX, power.velocityY) / Math.abs(power.yawRate);
  assert.ok(coast.speedKmh < power.speedKmh);
  assert.ok(coastRadius < powerRadius);
});

test('lifting through a slow corner preserves rolling speed and steering', () => {
  const entrySpeed = 8;
  const state = simulate({ speed: entrySpeed, seconds: 2, input: { ...neutral, steering: 1 } });
  assert.ok(state.speedKmh >= entrySpeed * 3.6 * 0.85,
    `lost too much corner speed: ${state.speedKmh.toFixed(1)} km/h`);
  assert.ok(state.heading > 0.8, 'must still steer at hairpin speeds');
});

test('grass steering settles after release even while the throttle stays held', () => {
  const config = createVehicleConfig();
  const state = simulate({ speed: 20, seconds: 2,
    input: { ...neutral, steering: 1, throttle: 1 }, surface: () => 0 });
  let headingAfterSettling;
  let lateYaw = 0;
  for (let tick = 0; tick < 720; tick++) {
    stepVehicle(state, config, { ...neutral, throttle: 1 }, () => 0);
    if (tick === 479) headingAfterSettling = state.heading;
    if (tick >= 480) lateYaw = Math.max(lateYaw, Math.abs(state.yawRate));
  }
  assert.ok(Math.abs(state.yawRate) < 0.03, `still turning at ${state.yawRate.toFixed(3)} rad/s`);
  assert.ok(lateYaw < 0.03, `late steering oscillation: ${lateYaw.toFixed(3)} rad/s`);
  assert.ok(Math.abs(state.heading - headingAfterSettling) < 0.03,
    'should stop changing heading once the steering has returned');
});

test('downforce and transferred tire loads remain nonnegative and conserve total load', () => {
  const config = createVehicleConfig();
  const state = simulate({ speed: 55, seconds: 0.5, input: { ...neutral, brake: 0.5, steering: 0.4 } });
  assert.ok(state.downforce > 5000);
  assert.ok(state.wheels.every((wheel) => wheel.load >= 0));
  const total = state.wheels.reduce((sum, wheel) => sum + wheel.load, 0);
  assert.ok(Math.abs(total - config.mass * 9.81 - state.downforce) < 0.0001);
});

test('grass contact is per tire, proportional and never an instant speed clamp', () => {
  const road = simulate({ speed: 45, seconds: 0.5 });
  const clipped = simulate({ speed: 45, seconds: 0.5, surface: () => 5 / 6 });
  const half = simulate({ speed: 45, seconds: 0.5, surface: () => 0.5 });
  const grass = simulate({ speed: 45, seconds: 0.5, surface: () => 0 });
  assert.ok(road.speedKmh > clipped.speedKmh);
  assert.ok(clipped.speedKmh > half.speedKmh);
  assert.ok(half.speedKmh > grass.speedKmh);
  const firstContact = simulate({ speed: 45, seconds: FIXED_STEP, surface: () => 0 });
  assert.ok(firstContact.speedKmh > 160);
  const actualHalf = simulate({ seconds: FIXED_STEP, surface: (_x, y) => Number(y >= 0) });
  assert.equal(actualHalf.roadCoverage, 0.5);
  assert.deepEqual(actualHalf.wheels.map((wheel) => wheel.roadCoverage), [1, 0, 1, 0]);
  const recovery = simulate({ seconds: 5, input: { ...neutral, throttle: 1 }, surface: () => 0 });
  assert.ok(recovery.speedKmh > 20);
});

test('coasting dissipates energy, braking stops and reverse/reset still work', () => {
  const state = createVehicleState();
  const config = createVehicleConfig();
  state.velocityX = 40;
  state.velocityY = 8;
  state.yawRate = 0.3;
  let energy = Infinity;
  for (let tick = 0; tick < 1200; tick++) {
    stepVehicle(state, config, neutral, () => 1);
    const nextEnergy = config.mass / 2 * (state.velocityX ** 2 + state.velocityY ** 2) + config.yawInertia / 2 * state.yawRate ** 2;
    assert.ok(nextEnergy <= energy + 0.001);
    energy = nextEnergy;
  }
  const driver = createDriver(() => true, { x: 1, z: 2, heading: 0.4 });
  driver.key('KeyW'); driver.run(2);
  driver.key('KeyW', false); driver.key('Space'); driver.run(4);
  assert.equal(driver.state.speedKmh, 0);
  driver.key('Space', false); driver.key('KeyS'); driver.run(3);
  assert.ok(driver.state.speed < -1 && driver.state.speed > -7);
  driver.key('KeyR');
  assert.deepEqual(driver.car.position.toArray(), [1, 0, 2]);
  assert.equal(driver.state.heading, 0.4);
  assert.equal(driver.state.speedKmh, 0);
  driver.run(1);
  assert.equal(driver.state.speedKmh, 0);
  driver.dispose();
});

test('fixed stepping produces matching handling at 10, 30 and 144 FPS; blur releases inputs', () => {
  function drive(fps) {
    const driver = createDriver();
    driver.key('KeyW'); driver.run(2, fps);
    driver.key('KeyA'); driver.run(0.5, fps);
    driver.key('KeyW', false); driver.run(1, fps);
    return driver;
  }
  const low = drive(30), high = drive(144);
  assert.ok(drive(10).car.position.distanceTo(high.car.position) < 0.00001);
  assert.ok(low.car.position.distanceTo(high.car.position) < 0.00001);
  assert.ok(Math.abs(low.state.heading - high.state.heading) < 0.00001);
  high.event('blur'); high.run(0.5);
  assert.equal(high.state.throttle, 0);
  assert.equal(high.state.steering, 0);
});

async function loadTrackModels() {
  const models = {};
  for (const [key, name] of Object.entries({ straight: 'Straight', gentle: 'Curve_Gentle', sharp: 'Curve_Sharp' })) {
    const data = await readFile(new URL(`../src/models/tiles/Track_Flat_${name}.glb`, import.meta.url));
    models[key] = (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene;
  }
  return models;
}

test('circuit closes without repeated cells and aligns asphalt at the configured scale', async () => {
  const models = await loadTrackModels();
  const circuit = buildCircuit(models, practiceCircuit);
  const scale = practiceCircuit.scale;
  assert.equal(new Set(practiceCircuit.cells.map((cell) => cell.join(','))).size, practiceCircuit.segments.length);
  for (const type of ['gentleLeft', 'gentleRight', 'sharpLeft', 'sharpRight']) {
    assert.ok(practiceCircuit.segments.includes(type));
  }
  assert.equal(circuit.spawn.x, practiceCircuit.spawn.x * scale);
  assert.ok(circuit.isOnRoad(new THREE.Vector3(0.5 * scale, 0, 0.185 * scale)));
  assert.ok(!circuit.isOnRoad(new THREE.Vector3(0.5 * scale, 0, 0.2 * scale)));
  for (const [index, sample] of circuit.centerline.entries()) {
    assert.ok(circuit.isOnRoad(sample.position), `centerline sample ${index}`);
  }
  assert.ok(circuit.centerline[0].position.distanceTo(circuit.centerline.at(-1).position) < 0.00001);
  const driver = createDriver(circuit.isOnRoad, circuit.spawn);
  assert.equal(driver.state.roadCoverage, 1);
  assert.throws(() => buildCircuit(models, { ...practiceCircuit, scale: 0 }), /positive/);
  assert.throws(() => buildCircuit(models, { ...practiceCircuit, segments: ['straight'] }), /close/);
});

test('standard gamepad gives analog pedals, progressive steering and a deadzone', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const pad = {
    connected: true, mapping: 'standard', axes: [0.05],
    buttons: Array.from({ length: 10 }, () => ({ value: 0, pressed: false })),
  };
  pad.buttons[7].value = 0.4;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [pad] } });
  try {
    const driver = createDriver();
    driver.run(0.5);
    assert.ok(Math.abs(driver.state.throttle - (0.4 - 0.08) / 0.92) < 0.001);
    assert.equal(driver.state.steering, 0);
    pad.axes[0] = -0.55;
    driver.run(0.5);
    assert.ok(driver.state.steering > 0.3 && driver.state.steering < 0.4);
    pad.buttons[6].value = 0.6;
    driver.run(0.5);
    assert.ok(Math.abs(driver.state.brake - (0.6 - 0.08) / 0.92) < 0.001);
    assert.equal(driver.state.throttle, 0);
    pad.buttons[7].value = 0;
    pad.buttons[6].value = 1;
    driver.run(3);
    assert.equal(driver.state.gear, 1, 'LT holds the car at rest');
    pad.buttons[6].value = 0;
    pad.axes[3] = 1;
    driver.run(1);
    assert.equal(driver.state.gear, -1);
    assert.ok(driver.state.speed < -1);
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});

// Flat asphalt, default assists, same 240 Hz input sequence in AgentiLoop/F1
// at 57a1f20. The tolerances allow for our fixed tire condition and aero map.
test('launch, gear changes, high-speed steering and braking follow the reference trace', () => {
  const driver = createDriver();
  driver.key('KeyW');
  driver.run(3);
  assert.ok(Math.abs(driver.state.speedKmh - 128) < 4);
  assert.equal(driver.state.gear, 2);
  driver.run(3);
  assert.ok(Math.abs(driver.state.speedKmh - 237) < 4);
  assert.equal(driver.state.gear, 6);
  driver.key('KeyW', false);
  driver.key('KeyA');
  driver.run(0.2);
  assert.ok(Math.abs(driver.state.heading - 0.02404) < 0.002);
  driver.key('KeyA', false);
  driver.run(0.8);
  assert.ok(Math.abs(driver.state.heading - 0.05049) < 0.004);
  driver.key('KeyS');
  driver.run(1);
  assert.ok(Math.abs(driver.state.speedKmh - 108) < 4);
  driver.run(1);
  assert.ok(Math.abs(driver.state.speedKmh - 29) < 4);
  driver.run(2);
  assert.ok(driver.state.speed < -1, 'held S transitions into reverse after stopping');
});

test('hairpin lock and a brief fast correction match the reference on flat asphalt', () => {
  const config = createVehicleConfig();
  // Each run begins on rolling tires. Measure heading one second after key-down.
  for (const [entrySpeed, heldTicks, heading] of [[12, 240, 0.92458], [55, 24, 0.01678]]) {
    const state = createVehicleState();
    state.velocityX = entrySpeed;
    for (let tick = 0; tick < 240; tick++) {
      stepVehicle(state, config, { ...neutral, steering: Number(tick < heldTicks) }, () => 1);
    }
    assert.ok(Math.abs(state.heading - heading) < heading * 0.05);
  }
});

test('shift and assist commands act once even across multiple physics ticks per frame', () => {
  const driver = createDriver();
  driver.key('KeyX');
  driver.key('KeyI');
  driver.run(0.5, 30);
  assert.equal(driver.state.gear, 2);
  assert.equal(driver.state.automatic, false);
  assert.equal(driver.state.assists, false);
  driver.key('KeyZ');
  driver.run(0.5, 30);
  assert.equal(driver.state.gear, 1);
  driver.key('KeyG');
  driver.run(0.5, 30);
  assert.equal(driver.state.automatic, true);
});
