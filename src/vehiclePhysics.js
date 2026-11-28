// Flat-ground vehicle dynamics. Metres, seconds, newtons; X forward, Y left.
// Inspired by the handling concepts in AgentiLoop/F1/docs/PHYSICS.md.
// Keyboard-friendly tire and stability assists; no tire wear or thermal model.
export const FIXED_STEP = 1 / 240;
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const approach = (value, target, amount) =>
  value + clamp(target - value, -amount, amount);

export function createVehicleConfig(dimensions = { length: 0.32, width: 0.136 }) {
  const metresPerUnit = 5.65 / dimensions.length;
  return {
    metresPerUnit,
    mass: 798,
    yawInertia: 1250,
    wheelbase: 3.6,
    trackWidth: dimensions.width * metresPerUnit * 0.8,
    tireHalfWidth: dimensions.width * metresPerUnit * 0.1,
    cgHeight: 0.3,
    frontWeight: 0.45,
    frontAero: 0.44,
    tireGrip: 1.65,
    frontCorneringStiffness: 60000,
    rearCorneringStiffness: 85000,
    rearGrip: 1.15,
    grassGrip: 0.35,
    downforceCoefficient: 3,
    dragCoefficient: 0.78,
    rollingResistance: 0.009,
    engineBrakingForce: 120,
    grassRollingResistance: 0.025,
    grassSpeedResistance: 0.004,
    surfaceResponse: 0.08,
    tractionUtilization: 0.9,
    yawDamping: 0.25,
    grassYawDamping: 1.4,
    lowSpeedYawDamping: 3,
    enginePower: 500000,
    maxDriveForce: 12000,
    maxBrakeForce: 24000,
    brakeBias: 0.57,
    steeringLock: 0.5,
    steeringSpeed: 19,
    steeringGripUse: 0.85,
    relaxationLength: 0.45,
  };
}

export function createVehicleState(spawn = { x: 0, y: 0, heading: 0 }) {
  return {
    ...spawn,
    velocityX: 0, velocityY: 0, yawRate: 0,
    speed: 0, speedKmh: 0, steering: 0, steerAngle: 0, steeringLimit: 0,
    throttle: 0, brake: 0, gear: 1,
    accelerationX: 0, accelerationY: 0,
    roadCoverage: 1, onRoad: true, downforce: 0,
    wheels: Array.from({ length: 4 }, () => ({
      slipAngle: 0, roadCoverage: 1, surfaceGrip: 1, load: 0,
      utilization: 0, sliding: false, forceX: 0, forceY: 0,
    })),
  };
}

export function wheelContacts(config) {
  const front = config.wheelbase * (1 - config.frontWeight);
  const rear = -config.wheelbase * config.frontWeight;
  const halfTrack = config.trackWidth / 2;
  return [
    { x: front, y: halfTrack, front: true },
    { x: front, y: -halfTrack, front: true },
    { x: rear, y: halfTrack, front: false },
    { x: rear, y: -halfTrack, front: false },
  ];
}

// A smooth force peak followed by a fall toward 75% sliding grip.
export function tireEnvelope(demandX, demandY, capacity) {
  const demand = Math.hypot(demandX, demandY);
  if (capacity <= 0 || demand < 0.000001) return { x: 0, y: 0, sliding: false };
  const q = demand / capacity;
  const peak = Math.PI / 2;
  const strength = q <= peak
    ? Math.sin(q)
    : 0.75 + 0.25 * Math.exp(-0.4 * (q - peak) ** 2);
  const scale = strength * capacity / demand;
  return { x: demandX * scale, y: demandY * scale, sliding: q > peak };
}

export function stepVehicle(state, config, input, surface, dt = FIXED_STEP, contacts = wheelContacts(config)) {
  const cos = Math.cos(state.heading);
  const sin = Math.sin(state.heading);
  const forwardSpeed = cos * state.velocityX + sin * state.velocityY;
  const sideSpeed = -sin * state.velocityX + cos * state.velocityY;
  const speed = Math.hypot(state.velocityX, state.velocityY);

  state.gear = input.gear ?? 1;
  state.throttle = approach(state.throttle, input.throttle, dt / (input.throttle > state.throttle ? 0.17 : 0.1));
  state.brake = approach(state.brake, input.brake, dt / (input.brake > state.brake ? 0.17 : 0.1));
  const returning = input.steering === 0 || input.steering * state.steering < 0;
  state.steering = approach(state.steering, input.steering, dt * (returning ? 5 : 3));
  const weight = config.mass * 9.81;
  state.downforce = config.downforceCoefficient * speed * speed;
  const totalLoad = weight + state.downforce;
  // Do not ask a keyboard-driven front axle for a huge slip angle on grass.
  // This is steering assistance, not a speed clamp: too-fast entries run wide.
  const surfaceGrip = state.wheels.reduce((sum, wheel) => sum + wheel.surfaceGrip, 0) / 4;
  const corneringAcceleration = config.tireGrip * surfaceGrip * totalLoad /
    config.mass * config.steeringGripUse;
  const geometricLock = Math.atan(config.wheelbase * corneringAcceleration /
    Math.max(speed * speed, 1));
  const speedLock = config.steeringLock / (1 + (speed / config.steeringSpeed) ** 2);
  state.steeringLimit = Math.min(speedLock, geometricLock);
  state.steerAngle = state.steering * state.steeringLimit;

  const transferX = clamp(config.mass * state.accelerationX * config.cgHeight / config.wheelbase, -weight * 0.3, weight * 0.3);
  const transferY = clamp(config.mass * state.accelerationY * config.cgHeight / config.trackWidth, -weight * 0.4, weight * 0.4);
  const frontLoad = weight * config.frontWeight + state.downforce * config.frontAero - transferX;
  const rearLoad = totalLoad - frontLoad;
  const loads = [
    frontLoad / 2 - transferY * config.frontWeight,
    frontLoad / 2 + transferY * config.frontWeight,
    rearLoad / 2 - transferY * (1 - config.frontWeight),
    rearLoad / 2 + transferY * (1 - config.frontWeight),
  ].map((load) => Math.max(0, load));
  const loadScale = totalLoad / loads.reduce((sum, load) => sum + load, 0);
  const driveForce = Math.min(config.maxDriveForce, config.enginePower / Math.max(Math.abs(forwardSpeed), 12)) * state.throttle;

  let forceX = 0;
  let forceY = 0;
  let torque = 0;
  let coverage = 0;

  for (let index = 0; index < contacts.length; index++) {
    const contact = contacts[index];
    const wheel = state.wheels[index];
    // Inner and outer front tires follow different radii. Giving both the same
    // angle makes them fight each other and scrubs speed in slow, tight turns.
    const tangent = Math.tan(state.steerAngle);
    const steer = contact.front
      ? Math.atan(tangent / (1 - contact.y * tangent / config.wheelbase))
      : 0;
    const cs = Math.cos(steer);
    const sn = Math.sin(steer);
    const contactX = forwardSpeed - state.yawRate * contact.y;
    const contactY = sideSpeed + state.yawRate * contact.x;
    const u = cs * contactX + sn * contactY;
    const v = -sn * contactX + cs * contactY;
    let road = 0;

    // Sample across each tire; a half tire on grass loses only that share.
    for (const tread of [-1, 0, 1]) {
      const localX = contact.x - sn * tread * config.tireHalfWidth;
      const localY = contact.y + cs * tread * config.tireHalfWidth;
      road += clamp(surface(
        state.x + cos * localX - sin * localY,
        state.y + sin * localX + cos * localY,
      ), 0, 1);
    }
    wheel.roadCoverage = road / 3;
    coverage += wheel.roadCoverage;
    const offRoad = 1 - wheel.roadCoverage;
    const load = loads[index] * loadScale;
    wheel.load = load;
    const grip = 1 - offRoad * (1 - config.grassGrip);
    // A short transition avoids sudden force jumps as one tire crosses an edge.
    wheel.surfaceGrip += (grip - wheel.surfaceGrip) * (1 - Math.exp(-dt / config.surfaceResponse));
    const loadSensitivity = (Math.max(load, 1) / (weight / 4)) ** -0.08;
    const capacity = config.tireGrip * wheel.surfaceGrip * load * loadSensitivity *
      (contact.front ? 1 : config.rearGrip);

    const kinematicSlip = Math.atan2(v, Math.max(Math.abs(u), 3));
    const follow = 1 - Math.exp(-Math.max(Math.hypot(u, v), 5) * dt / config.relaxationLength);
    wheel.slipAngle += (kinematicSlip - wheel.slipAngle) * follow;
    // A mild understeer balance keeps the rear settled during throttle lifts.
    const stiffness = (contact.front ? config.frontCorneringStiffness : config.rearCorneringStiffness) * (Math.max(load, 1) / (weight / 4)) ** 0.8;
    let lateralDemand = -stiffness * wheel.slipAngle;
    if (lateralDemand * v > 0) lateralDemand = 0;

    // Bound low-speed impulses so tire forces cannot generate resting jitter.
    const inverseResponse = 4 / config.mass +
      4 * (contact.x ** 2 + contact.y ** 2) / config.yawInertia;
    const lateralStop = Math.abs(v) / (inverseResponse * dt);
    lateralDemand = clamp(lateralDemand, -lateralStop, lateralStop);

    const brakeShare = (contact.front ? config.brakeBias : 1 - config.brakeBias) / 2;
    const brakeDemand = state.brake * config.maxBrakeForce * brakeShare;
    const rolling = load * (config.rollingResistance + offRoad *
      (config.grassRollingResistance + config.grassSpeedResistance * Math.abs(u)));
    const engineBraking = contact.front ? 0 : (1 - state.throttle) * config.engineBrakingForce / 2;
    const resistance = Math.min(brakeDemand + rolling + engineBraking, Math.abs(u) / (inverseResponse * dt));
    // Traction assistance reserves lateral grip before adding rear-wheel power.
    // Without wheel angular dynamics, unlimited drive demand in the force
    // envelope can otherwise starve the rear axle and sustain a yaw oscillation.
    const lateralForce = tireEnvelope(0, lateralDemand, capacity).y;
    const availableDrive = config.tractionUtilization * Math.sqrt(
      Math.max(0, capacity * capacity - lateralForce * lateralForce),
    );
    const drive = contact.front ? 0 : Math.min(driveForce / 2, availableDrive) * state.gear;
    const tire = tireEnvelope(drive - Math.sign(u) * resistance, lateralDemand, capacity);
    const fx = cs * tire.x - sn * tire.y;
    const fy = sn * tire.x + cs * tire.y;
    forceX += fx;
    forceY += fy;
    torque += contact.x * fy - contact.y * fx;
    wheel.forceX = tire.x;
    wheel.forceY = tire.y;
    wheel.utilization = capacity > 0 ? Math.hypot(tire.x, tire.y) / capacity : 0;
    wheel.sliding = tire.sliding;
  }

  const worldForceX = cos * forceX - sin * forceY;
  const worldForceY = sin * forceX + cos * forceY;
  state.velocityX += worldForceX / config.mass * dt;
  state.velocityY += worldForceY / config.mass * dt;
  // Dissipative aerodynamic drag never reverses the velocity.
  const drag = 1 / (1 + config.dragCoefficient * speed / config.mass * dt);
  state.velocityX *= drag;
  state.velocityY *= drag;
  state.yawRate += torque / config.yawInertia * dt;
  // Dissipate rotation on loose ground and near rest. Never replace the heading
  // with a target: slides retain momentum, but released steering can settle.
  const looseGround = 1 - coverage / 4;
  const yawDamping = config.yawDamping + config.grassYawDamping * looseGround +
    config.lowSpeedYawDamping * (1 - Math.min(speed / 6, 1));
  state.yawRate *= Math.exp(-yawDamping * dt);

  if (speed < 0.15 && state.throttle === 0 && Math.abs(state.yawRate) < 0.05) {
    state.velocityX = 0;
    state.velocityY = 0;
    state.yawRate = 0;
  }
  state.heading += state.yawRate * dt;
  state.x += state.velocityX * dt;
  state.y += state.velocityY * dt;
  const accelerationFollow = 1 - Math.exp(-dt / 0.1);
  state.accelerationX += (forceX / config.mass - state.accelerationX) * accelerationFollow;
  state.accelerationY += (forceY / config.mass - state.accelerationY) * accelerationFollow;
  state.speed = Math.cos(state.heading) * state.velocityX + Math.sin(state.heading) * state.velocityY;
  state.speedKmh = Math.hypot(state.velocityX, state.velocityY) * 3.6;
  state.roadCoverage = coverage / 4;
  state.onRoad = state.roadCoverage > 0.999;
}
