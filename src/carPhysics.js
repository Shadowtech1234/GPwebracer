import * as THREE from 'three';
import { createDriverInput } from './driverInput.js';
import {
  FIXED_STEP, clamp, createVehicleConfig, createVehicleState,
  stepVehicle, wheelContacts,
} from './vehiclePhysics.js';

// Bridge the browser/Three.js scene to the independent SI vehicle model.
export function createCarController(
  car,
  isOnRoad,
  spawn = { x: 0, z: 0, heading: 0 },
  dimensions = { length: 0.32, width: 0.136 },
) {
  const config = createVehicleConfig(dimensions);
  const contacts = wheelContacts(config);
  const state = createVehicleState();
  const surfacePoint = new THREE.Vector3();
  let accumulator = 0;
  let input;

  function surface(x, y) {
    surfacePoint.set(x / config.metresPerUnit, 0, -y / config.metresPerUnit);
    return Number(isOnRoad(surfacePoint));
  }

  function syncCar() {
    car.position.set(state.x / config.metresPerUnit, 0, -state.y / config.metresPerUnit);
    car.rotation.y = state.heading;
  }

  function reset() {
    Object.assign(state, createVehicleState({
      x: spawn.x * config.metresPerUnit,
      y: -spawn.z * config.metresPerUnit,
      heading: spawn.heading,
    }));
    accumulator = 0;
    input?.clear();
    stepVehicle(state, config, { throttle: 0, brake: 0, steering: 0, gear: 1 }, surface, FIXED_STEP, contacts);
    syncCar();
  }

  input = createDriverInput(reset);
  reset();

  function update(dt) {
    accumulator += clamp(dt, 0, 0.25);
    if (accumulator + 1e-10 < FIXED_STEP) return;
    const controls = input.read();
    if (controls.reset) {
      reset();
      return;
    }
    while (accumulator + 1e-10 >= FIXED_STEP) {
      stepVehicle(state, config, controls, surface, FIXED_STEP, contacts);
      controls.shift = 0;
      controls.toggleAssists = false;
      accumulator -= FIXED_STEP;
    }
    syncCar();
  }

  return { update, reset, state, config, dispose: () => input.dispose() };
}
