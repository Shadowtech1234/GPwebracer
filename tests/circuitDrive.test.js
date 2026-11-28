import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCircuit, buildSweeperCircuit } from '../src/trackbuilder.js';
import { practiceCircuit, sweeperCircuit } from '../src/data/tracks.js';
import {
  clamp, createVehicleConfig, createVehicleState, stepVehicle, wheelContacts,
} from '../src/vehiclePhysics.js';

async function loadModels() {
  const models = {};
  for (const [key, name] of Object.entries({ straight: 'Straight', gentle: 'Curve_Gentle', sharp: 'Curve_Sharp' })) {
    const data = await readFile(new URL(`../src/models/tiles/Track_Flat_${name}.glb`, import.meta.url));
    models[key] = (await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')).scene;
  }
  return models;
}

// Test-only driver: no path correction or vehicle teleportation. It presses
// binary pedals and left/right keys at 60 Hz, then runs the real 240 Hz physics
// and the circuit's asphalt queries.
function driveCircuit(circuit) {
  const config = createVehicleConfig();
  const metres = config.metresPerUnit;
  const contacts = wheelContacts(config);
  const route = [];
  for (const sample of circuit.centerline) {
    const point = { x: sample.position.x * metres, y: -sample.position.z * metres,
      curvature: Math.abs(sample.curvature / metres) };
    const previous = route.at(-1);
    if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 0.00001) {
      previous.curvature = Math.max(previous.curvature, point.curvature);
    } else route.push(point);
  }
  route.pop(); // The loop's final position is also its first position.
  const count = route.length;
  const pointAt = (index) => route[((index % count) + count) % count];
  const state = createVehicleState({ x: circuit.spawn.x * metres,
    y: -circuit.spawn.z * metres, heading: circuit.spawn.heading });
  const samplePoint = new THREE.Vector3();
  const surface = (x, y) => {
    samplePoint.set(x / metres, 0, -y / metres);
    return Number(circuit.isOnRoad(samplePoint));
  };
  let progress = 0;
  let maxDeviation = 0;
  let offRoadFrames = 0;
  let minCoverage = 1;
  let cornerFrames = 0;
  let minCornerSpeed = Infinity;
  let stalledFrames = 0;
  let topSpeed = 0;
  let frame;
  for (frame = 0; frame < 180 * 60; frame++) {
    let closest = progress;
    let closestDistance = Infinity;
    for (let index = progress - 4; index <= progress + 35; index++) {
      const point = pointAt(index);
      const distance = Math.hypot(point.x - state.x, point.y - state.y);
      if (distance < closestDistance) { closestDistance = distance; closest = index; }
    }
    progress = Math.max(progress, closest);
    maxDeviation = Math.max(maxDeviation, closestDistance);
    if (progress >= count + 12) break;
    const speed = Math.hypot(state.velocityX, state.velocityY);
    const lookahead = 4 + speed * 0.22;
    let target = progress;
    let distance = 0;
    while (distance < lookahead) {
      const from = pointAt(target++), to = pointAt(target);
      distance += Math.hypot(to.x - from.x, to.y - from.y);
    }
    const aim = pointAt(target);
    const dx = aim.x - state.x, dy = aim.y - state.y;
    const lateral = -Math.sin(state.heading) * dx + Math.cos(state.heading) * dy;
    const curvature = 2 * lateral / Math.max(dx * dx + dy * dy, 1);
    const steering = clamp(Math.atan(config.wheelbase * curvature) /
      Math.max(state.steeringLimit, 0.001), -1, 1);

    // Brake ahead of tight bends instead of demanding full grip at any speed.
    let desiredSpeed = 55;
    distance = 0;
    for (let index = progress; distance < 240; index++) {
      const point = pointAt(index), next = pointAt(index + 1);
      const cornerSpeed = Math.min(55, Math.sqrt(10 / Math.max(point.curvature, 0.0001)));
      desiredSpeed = Math.min(desiredSpeed,
        Math.sqrt(cornerSpeed ** 2 + 14 * Math.max(0, distance - 5)));
      distance += Math.hypot(next.x - point.x, next.y - point.y);
    }
    const controls = {
      throttle: Number(speed < desiredSpeed - 0.7),
      brake: Number(speed > desiredSpeed + 1.5),
      steering: Math.abs(steering) < 0.04 ? 0
        : steering > state.steering + 0.015 ? 1
          : steering < state.steering - 0.015 ? -1 : 0,
      gear: 1,
    };
    for (let tick = 0; tick < 4; tick++) stepVehicle(state, config, controls, surface, 1 / 240, contacts);
    if (state.roadCoverage < 0.99) offRoadFrames++;
    minCoverage = Math.min(minCoverage, state.roadCoverage);
    if (pointAt(progress).curvature > 0.001) {
      cornerFrames++;
      minCornerSpeed = Math.min(minCornerSpeed, state.speedKmh);
      if (state.speedKmh < 15) stalledFrames++;
    }
    topSpeed = Math.max(topSpeed, state.speedKmh);
    assert.ok(Number.isFinite(state.x + state.y + state.heading), 'vehicle became non-finite');
  }
  return { completed: progress >= count + 12, progress: progress / count,
    seconds: frame / 60, maxDeviation, offRoadFrames, minCoverage,
    cornerFrames, minCornerSpeed, stalledFrames, topSpeed };
}

test('binary controls can complete the actual circuit without bogging down or spinning off', async (t) => {
  const models = await loadModels();
  for (const scale of new Set([2, practiceCircuit.scale])) {
    const result = driveCircuit(buildCircuit(models, { ...practiceCircuit, scale }));
    t.diagnostic(JSON.stringify({ scale, ...result }));
    assert.ok(result.completed, `did not finish at scale ${scale}`);
    assert.equal(result.stalledFrames, 0, 'bogged down in a corner');
    assert.ok(result.offRoadFrames < 60, 'repeatedly slid off the road');
    assert.ok(result.topSpeed > 140, 'must test real racing speeds on the straight');
  }
});

test('Meadow Sweepers has continuous asphalt and carries speed through both bends', (t) => {
  const circuit = buildSweeperCircuit(sweeperCircuit);
  circuit.group.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const halfWidth = sweeperCircuit.roadWidth / 2;

  for (const { position, heading } of circuit.centerline) {
    for (const offset of [-halfWidth + 0.01, 0, halfWidth - 0.01]) {
      ray.ray.origin.set(
        position.x + Math.sin(heading) * offset,
        0.01,
        position.z + Math.cos(heading) * offset,
      );
      assert.ok(ray.intersectObject(circuit.group, true).length > 0, 'missing visible asphalt');
      assert.ok(circuit.isOnRoad(ray.ray.origin), 'missing tire contact near asphalt edge');
    }
  }

  assert.equal(circuit.isOnRoad(new THREE.Vector3(0, 0, -halfWidth - 0.01)), false);
  const result = driveCircuit(circuit);
  t.diagnostic(JSON.stringify(result));
  assert.ok(result.completed, 'did not finish a lap');
  assert.equal(result.offRoadFrames, 0);
  assert.ok(result.cornerFrames > 0 && result.minCornerSpeed > 150);
});
