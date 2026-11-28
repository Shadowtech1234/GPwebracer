// Overall transmission ratios include the final drive. Wheel speeds are rad/s.
const ratios = [12.9, 10.6, 9, 7.8, 6.85, 6.05, 5.35, 4.75];
const rpmPerRadian = 30 / Math.PI;
const torqueMap = [
  [4000, 250], [6000, 330], [8000, 400], [10000, 450],
  [11000, 465], [12000, 455], [13000, 420], [15000, 330],
];

function changeGear(state, step, shaftRPM) {
  const next = state.gear + step;
  if (state.gear < 1 || next < 1 || next > ratios.length || state.shiftTime > 0) return;
  if (step < 0 && shaftRPM * ratios[next - 1] > 15000) return;
  state.gear = next;
  state.shiftTime = 0.03;
}

function fullTorque(rpm) {
  for (let i = 1; i < torqueMap.length; i++) {
    const [end, high] = torqueMap[i];
    if (rpm <= end) {
      const [start, low] = torqueMap[i - 1];
      return low + (high - low) * (rpm - start) / (end - start);
    }
  }
  return 330;
}

export function rearAxle(state, config, forwardSpeed, dt, shift) {
  const left = state.wheels[2], right = state.wheels[3];
  const direction = Math.sign(state.gear);
  const axleRPM = (left.omega + right.omega) * 0.5 * rpmPerRadian * direction;
  const roadRPM = forwardSpeed / config.radius * rpmPerRadian * direction;
  state.shiftTime = Math.max(0, state.shiftTime - dt);
  const shaftRPM = Math.max(roadRPM, axleRPM);
  if (shift) {
    state.automatic = false;
    changeGear(state, shift, shaftRPM);
  } else if (state.automatic && direction > 0 && state.shiftTime === 0) {
    const gear = state.gear;
    const ratio = ratios[gear - 1];
    if (gear < ratios.length && axleRPM * ratio > 12800 && roadRPM * ratio >= 10500) {
      changeGear(state, 1, shaftRPM);
    } else if (gear > 1 && Math.max(roadRPM, axleRPM) * ratios[gear - 2] < 10500) {
      changeGear(state, -1, shaftRPM);
    }
  }
  const ratio = direction > 0 ? ratios[state.gear - 1] : 45;
  const pedal = state.throttle * state.rearAssist;
  const clutchRPM = 4000 + 3000 * pedal;
  state.rpm = Math.max(clutchRPM, axleRPM * ratio);
  const limiter = Math.max(0, Math.min(1, (15000 - state.rpm) / 250));
  // Electric power fills in above 100 km/h on the practice circuit.
  const boost = direction > 0 ? Math.min(200, 120000 * rpmPerRadian / state.rpm)
    * Math.max(0, Math.min(1, (forwardSpeed - 100 / 3.6) / 5)) : 0;
  const crank = pedal * limiter * (fullTorque(state.rpm) + boost)
    - (1 - pedal) * 80 * state.rpm / 15000;
  const drive = state.shiftTime > 0 ? 0 : Math.max(0, crank) * ratio * 0.95;
  const overrun = state.shiftTime === 0 && axleRPM * ratio >= clutchRPM
    ? Math.max(0, -crank) * ratio : 0;
  const lock = 150 + 0.3 * (drive + overrun);
  const coupling = (left.omega - right.omega) / (1 / 120 + 2 * dt / config.wheelInertia);
  const transfer = Math.max(-lock, Math.min(lock, coupling));
  return { left: direction * drive / 2 - transfer, right: direction * drive / 2 + transfer,
    overrun: overrun / 2 };
}
