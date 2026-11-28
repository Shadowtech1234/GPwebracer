// Flat circuit simulation in metres. Positive body Y and positive yaw are left.
import { updateControls } from './driverInput.js';
import { rearAxle } from './powertrain.js';

export const FIXED_STEP = 1 / 240;
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function createVehicleConfig(dimensions = { length: 0.32, width: 0.136 }) {
  return {
    metresPerUnit: 5.65 / dimensions.length,
    mass: 800, yawInertia: 1600, wheelbase: 3.6, trackWidth: 1.6,
    tireHalfWidth: 0.16, radius: 0.33, wheelInertia: 1.6,
    frontWeight: 0.46, cgHeight: 0.3, steeringLock: 0.38,
  };
}

export function createVehicleState(spawn = { x: 0, y: 0, heading: 0 }) {
  return {
    ...spawn, velocityX: 0, velocityY: 0, yawRate: 0, speed: 0, speedKmh: 0,
    accelerationX: 0, accelerationY: 0, downforce: 0,
    gear: 1, automatic: true, assists: true, shiftTime: 0, rpm: 4000, throttle: 0, brake: 0,
    steering: 0, steeringLimit: 0, steerAngle: 0, frontAssist: 1, rearAssist: 1,
    keyTravel: { throttle: 0, brake: 0, steering: 0 },
    roadCoverage: 1, onRoad: true,
    wheels: Array.from({ length: 4 }, () => ({
      omega: null, slipAngle: 0, load: 0, demand: 0, sliding: false, roadCoverage: 1,
    })),
  };
}

export function wheelContacts(config) {
  const frontX = config.wheelbase * (1 - config.frontWeight);
  return [frontX, frontX - config.wheelbase].flatMap((x, axle) =>
    [1, -1].map(side => ({ x, y: side * config.trackWidth / 2, front: axle === 0 })));
}

export function tireEnvelope(x, y, capacity) {
  const magnitude = Math.hypot(x, y);
  if (capacity <= 0 || magnitude === 0) return { x: 0, y: 0, demand: 0, sliding: false };
  const demand = magnitude / capacity;
  const grip = demand < 2 ? demand * (1 - demand / 4)
    : 0.85 + 0.15 * Math.exp(-((demand - 2) ** 2) / 9);
  const gain = grip / demand;
  return { x: x * gain, y: y * gain, demand, sliding: demand > 2 };
}

function axleAssist(previous, left, right, dt) {
  const target = clamp((2.2 - Math.max(left.demand, right.demand)) / 0.6, 0, 1);
  return Math.min(target, previous + dt / 0.3);
}

function applyPedals(state, command, speed) {
  const forward = state.throttle;
  const backward = state.brake;
  const brakeOnly = command.serviceBrake ?? 0;
  const stopped = speed < 0.2 && state.wheels.every(w => Math.abs(w.omega ?? 0) < 0.6);
  if (stopped && !brakeOnly) {
    const reverse = command.gear !== undefined ? command.gear < 0
      : backward > 0.95 && !forward;
    if (state.gear > 0 && reverse) state.gear = -1;
    else if (state.gear < 0 && (command.gear > 0 || (forward > 0.95 && !backward))) state.gear = 1;
  }
  if (state.gear < 0 && command.gear === undefined) {
    state.throttle = backward;
    state.brake = forward;
  }
  state.brake = Math.max(state.brake, brakeOnly);
  if (state.brake > 0) state.throttle = 0;
  if (state.gear < 0) state.throttle *= clamp((6 - speed) / 1.5, 0, 1);
}

function verticalLoads(state, config) {
  const weight = config.mass * 9.81;
  const total = weight + state.downforce;
  const pitch = config.mass * config.cgHeight * state.accelerationX / config.wheelbase;
  const roll = config.mass * config.cgHeight * state.accelerationY / config.trackWidth;
  const front = clamp(weight * config.frontWeight + 0.4 * state.downforce - pitch, 0, total);
  const rear = total - front;
  const leftFront = clamp(front / 2 - 0.58 * roll, 0, front);
  const leftRear = clamp(rear / 2 - 0.42 * roll, 0, rear);
  return [leftFront, front - leftFront, leftRear, rear - leftRear];
}

// Solve wheel rotation and longitudinal contact together. The brake can hold a
// stationary wheel, and finite inertia lets the driven wheels spin under power.
function rollingDemand(omega, speed, torque, brakeTorque, inverseMass, config, dt) {
  const stiffness = 100000 / Math.max(1, Math.abs(speed));
  const compliance = 1 / stiffness + dt * inverseMass;
  const locked = -speed / compliance;
  const hold = omega * config.wheelInertia / dt + torque - config.radius * locked;
  if (Math.abs(hold) <= brakeTorque) return locked;
  const predicted = omega + (torque - Math.sign(hold) * brakeTorque) * dt / config.wheelInertia;
  return (predicted * config.radius - speed) /
    (compliance + dt * config.radius ** 2 / config.wheelInertia);
}

export function stepVehicle(state, config, input, surface, dt = FIXED_STEP, contacts = wheelContacts(config)) {
  const cos = Math.cos(state.heading), sin = Math.sin(state.heading);
  const u = cos * state.velocityX + sin * state.velocityY;
  const v = cos * state.velocityY - sin * state.velocityX;
  const speed = Math.hypot(u, v);
  updateControls(state, input, dt);
  applyPedals(state, input, speed);
  state.steeringLimit = config.steeringLock / (1 + (Math.max(0, speed - 15) / 16.5) ** 2);
  state.steerAngle += clamp(state.steering * state.steeringLimit - state.steerAngle, -1.2 * dt, 1.2 * dt);
  const wheels = state.wheels;
  if (input.toggleAssists) state.assists = !state.assists;
  if (input.automatic) state.automatic = true;
  state.frontAssist = state.assists ? axleAssist(state.frontAssist, wheels[0], wheels[1], dt) : 1;
  state.rearAssist = state.assists ? axleAssist(state.rearAssist, wheels[2], wheels[3], dt) : 1;
  for (const [index, contact] of contacts.entries()) {
    wheels[index].omega ??= (u - state.yawRate * contact.y) / config.radius;
  }
  const axle = rearAxle(state, config, u, dt, input.shift);
  state.downforce = 3.0625 * speed ** 2;
  const loads = verticalLoads(state, config);
  let fx = 0, fy = 0, moment = 0, road = 0;
  for (const [i, contact] of contacts.entries()) {
    const wheel = wheels[i];
    const { x, y, front } = contact;
    const angle = front ? state.steerAngle : 0;
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const contactU = u - state.yawRate * y, contactV = v + state.yawRate * x;
    const along = contactU * ca + contactV * sa;
    const across = contactV * ca - contactU * sa;
    const worldX = state.x + cos * x - sin * y;
    const worldY = state.y + sin * x + cos * y;
    const treadX = -Math.sin(state.heading + angle) * config.tireHalfWidth;
    const treadY = Math.cos(state.heading + angle) * config.tireHalfWidth;
    wheel.roadCoverage = (surface(worldX, worldY) + surface(worldX + treadX, worldY + treadY)
      + surface(worldX - treadX, worldY - treadY)) / 3;
    road += wheel.roadCoverage;
    wheel.load = loads[i];
    const staticLoad = config.mass * 9.81 * (front ? config.frontWeight : 1 - config.frontWeight) / 2;
    const grip = 1.92 * (0.35 + 0.65 * wheel.roadCoverage);
    const capacity = grip * wheel.load * (Math.max(1, wheel.load) / (config.mass * 9.81 / 4)) ** -0.08;
    const cornerStiffness = (front ? 85000 : 115000) * (wheel.load / staticLoad) ** 0.8;
    const slip = Math.atan2(across, Math.max(3, Math.abs(along)));
    wheel.slipAngle += (slip - wheel.slipAngle) * -Math.expm1(-dt * Math.max(5, Math.hypot(along, across)) / 0.45);

    const inverseMass = 4 / config.mass + 4 * (x * x + y * y) / config.yawInertia;
    const torque = front ? 0 : (i === 2 ? axle.left : axle.right);
    const bias = front ? 0.59 * state.frontAssist : 0.41 * state.rearAssist;
    const brakeTorque = config.radius * (17000 * bias * state.brake + 0.015 * wheel.load)
      + (front ? 0 : axle.overrun * state.rearAssist);
    const driveForce = rollingDemand(wheel.omega, along, torque, brakeTorque, inverseMass, config, dt);
    const tire = tireEnvelope(driveForce, -cornerStiffness * wheel.slipAngle, capacity);
    const sideLimit = Math.abs(across) / (dt * inverseMass);
    const sideForce = tire.y * across > 0 ? 0 : clamp(tire.y, -sideLimit, sideLimit);
    wheel.demand = tire.demand;
    wheel.sliding = tire.sliding;
    const freeOmega = wheel.omega + (torque - config.radius * tire.x) * dt / config.wheelInertia;
    wheel.omega = Math.sign(freeOmega) * Math.max(0, Math.abs(freeOmega) - brakeTorque * dt / config.wheelInertia);
    const loose = (1 - wheel.roadCoverage) * wheel.load * 0.11 / Math.max(1, Math.hypot(contactU, contactV));
    const bodyX = ca * tire.x - sa * sideForce - loose * contactU;
    const bodyY = sa * tire.x + ca * sideForce - loose * contactV;
    fx += bodyX;
    fy += bodyY;
    moment += x * bodyY - y * bodyX;
  }
  const drag = 1 / (1 + 0.765625 * speed * dt / config.mass);
  state.velocityX = drag * (state.velocityX + dt * (cos * fx - sin * fy) / config.mass);
  state.velocityY = drag * (state.velocityY + dt * (sin * fx + cos * fy) / config.mass);
  state.yawRate += moment * dt / config.yawInertia;
  if (speed < 0.06 && !state.throttle && Math.abs(state.yawRate) < 0.03) {
    state.velocityX = state.velocityY = state.yawRate = 0;
    for (const wheel of wheels) wheel.omega = 0;
  }
  state.x += state.velocityX * dt;
  state.y += state.velocityY * dt;
  state.heading += state.yawRate * dt;
  const follow = -Math.expm1(-dt / 0.05);
  state.accelerationX += follow * (fx / config.mass - state.accelerationX);
  state.accelerationY += follow * (fy / config.mass - state.accelerationY);
  state.speed = state.velocityX * Math.cos(state.heading) + state.velocityY * Math.sin(state.heading);
  state.speedKmh = Math.hypot(state.velocityX, state.velocityY) * 3.6;
  state.roadCoverage = road / 4;
  state.onRoad = state.roadCoverage > 0.999;
}
