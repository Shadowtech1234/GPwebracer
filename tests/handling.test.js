import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCarController } from '../src/carPhysics.js';
import { buildCircuit } from '../src/trackbuilder.js';
import { practiceCircuit } from '../src/data/tracks.js';

function createDriver(surface = () => true, spawn = { x: 0, z: 0, heading: 0 }) {
  const listeners = new Map();
  globalThis.window = {
    addEventListener(type, listener) { listeners.set(type, listener); },
  };
  const car = new THREE.Group();
  const driver = createCarController(car, surface, spawn);
  return {
    car,
    ...driver,
    key(code, down = true) {
      listeners.get(down ? 'keydown' : 'keyup')({
        code, repeat: false, preventDefault() {},
      });
    },
    run(seconds, fps = 120) {
      for (let frame = 0; frame < Math.round(seconds * fps); frame++) {
        driver.update(1 / fps);
      }
    },
  };
}

test('high speed needs a wider corner and short steering taps remain small', () => {
  function corner(speed) {
    const driver = createDriver();
    driver.state.speed = speed;
    driver.state.steering = 1;
    driver.key('KeyA');
    driver.run(0.5);
    return { angle: driver.state.heading, radius: speed * 0.5 / driver.state.heading };
  }
  const slow = corner(1.7);
  const fast = corner(3);
  assert.ok(fast.radius > slow.radius * 2);
  assert.ok(fast.angle < slow.angle);

  const tap = createDriver();
  tap.state.speed = 3;
  tap.key('KeyD');
  tap.run(0.1);
  assert.ok(Math.abs(tap.state.heading) < THREE.MathUtils.degToRad(3));
});

test('lifting reduces speed and tightens the available corner', () => {
  function corner(throttle) {
    const driver = createDriver();
    driver.state.speed = 2.1;
    driver.state.steering = 1;
    driver.state.throttle = throttle ? 1 : 0;
    driver.key('KeyA');
    if (throttle) driver.key('KeyW');
    driver.run(0.5);
    return driver.state;
  }
  const full = corner(true);
  const lift = corner(false);
  assert.ok(lift.speed < full.speed);
  assert.ok(lift.heading > full.heading);
});

test('tire coverage gives proportional grass penalties without an instant speed cap', () => {
  function drive(surface) {
    const driver = createDriver(surface);
    driver.state.speed = 3;
    driver.state.throttle = 1;
    driver.key('KeyW');
    driver.update(1 / 60);
    assert.ok(driver.state.speed > 2.9);
    driver.run(0.5);
    return driver.state;
  }
  const road = drive(() => true);
  const clipped = drive((point) => point.z <= 0.056);
  const half = drive((point) => point.z <= 0);
  const grass = drive(() => false);
  assert.equal(half.roadCoverage, 0.5);
  assert.ok(clipped.roadCoverage > half.roadCoverage);
  assert.ok(road.speed > clipped.speed);
  assert.ok(clipped.speed > half.speed);
  assert.ok(half.speed > grass.speed);
  assert.ok(grass.speed > 1);

  const recovery = createDriver(() => false);
  recovery.key('KeyW');
  recovery.run(5);
  assert.ok(recovery.state.speed > 0.8);
});

test('braking, reverse and reset preserve the circuit spawn', () => {
  const driver = createDriver(() => true, { x: 1.25, z: 2, heading: 0.4 });
  driver.key('KeyW');
  driver.run(2);
  driver.key('KeyW', false);
  driver.key('Space');
  driver.run(2);
  assert.equal(driver.state.speed, 0);
  driver.key('Space', false);
  driver.key('KeyS');
  driver.run(2);
  assert.ok(driver.state.speed < -0.5);
  driver.key('KeyR');
  assert.deepEqual(driver.car.position.toArray(), [1.25, 0, 2]);
  assert.equal(driver.state.heading, 0.4);
  assert.equal(driver.state.speed, 0);
  assert.equal(driver.state.steering, 0);
  assert.equal(driver.state.throttle, 0);
  driver.run(1);
  assert.equal(driver.state.speed, 0);
});

test('handling stays consistent at 30 and 144 FPS', () => {
  function drive(fps) {
    const driver = createDriver((point) => point.z <= 0);
    driver.key('KeyW');
    driver.run(2, fps);
    driver.key('KeyA');
    driver.run(0.5, fps);
    driver.key('KeyW', false);
    driver.run(1, fps);
    return driver;
  }
  const low = drive(30);
  const high = drive(144);
  assert.ok(low.car.position.distanceTo(high.car.position) < 0.03);
  assert.ok(Math.abs(low.state.heading - high.state.heading) < 0.02);
  assert.ok(Math.abs(low.state.speed - high.state.speed) < 0.02);
});

test('scaled GLB circuit keeps road joins, spawn and tire detection aligned', async () => {
  const models = {};
  for (const [key, name] of Object.entries({
    straight: 'Track_Flat_Straight', gentle: 'Track_Flat_Curve_Gentle',
  })) {
    const data = await readFile(new URL(`../src/models/tiles/${name}.glb`, import.meta.url));
    models[key] = (await new GLTFLoader().parseAsync(
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '',
    )).scene;
  }
  const circuit = buildCircuit(models, practiceCircuit);
  assert.equal(circuit.spawn.x, 1.25);
  assert.ok(circuit.isOnRoad(new THREE.Vector3(1.25, 0, 0.46)));
  assert.ok(!circuit.isOnRoad(new THREE.Vector3(1.25, 0, 0.5)));
  const driver = createDriver(circuit.isOnRoad, circuit.spawn);
  assert.equal(driver.state.roadCoverage, 1);

  // Include endpoints so every connection is checked from both tiles.
  for (const placement of circuit.group.children.slice(0, practiceCircuit.segments.length)) {
    const index = circuit.group.children.indexOf(placement);
    const gentle = practiceCircuit.segments[index] === 'gentle';
    for (let sample = 0; sample <= 20; sample++) {
      const t = sample / 20;
      const angle = t * Math.PI / 3;
      const radius = Math.sqrt(3) / 2;
      const local = gentle
        ? new THREE.Vector3(-0.5 + Math.sin(angle) * radius, 0, radius * (1 - Math.cos(angle)))
        : new THREE.Vector3(-0.5 + t, 0, 0);
      assert.ok(circuit.isOnRoad(placement.localToWorld(local)), `tile ${index}, sample ${sample}`);
    }
  }
});
