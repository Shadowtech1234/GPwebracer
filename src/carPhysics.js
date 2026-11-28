import * as THREE from 'three';

function slowTowardsZero(speed, amount) {
    return Math.sign(speed) * Math.max(0, Math.abs(speed) - amount);
}

export function createCarController(
    car,
    isOnRoad,
    spawn = { x: -4, z: 0, heading: 0 },
    dimensions = { length: 0.32, width: 0.14 },
) {
    const keys = new Set();

    const settings = {
        topSpeed: 3,
        reverseSpeed: 0.65,
        acceleration: 1.25,
        braking: 2.6,
        coasting: 0.22,
        lowSpeedSteer: 0.48,
        highSpeedSteer: 0.055,
        lateralGrip: 2.1,
        grassDrag: 0.65,
        grassPower: 0.7,
        grassGrip: 0.7,
    };

    const state = {
        speed: 0,
        heading: 0,
        onRoad: true,
        roadCoverage: 1,
        steering: 0,
        throttle: 0,
    };

    const wheelbase = dimensions.length * 0.6;
    const axleOffset = wheelbase / 2;
    const tireCenter = dimensions.width * 0.4;
    const tireHalfWidth = dimensions.width * 0.1;
    const surfacePoint = new THREE.Vector3();

    function sampleRoadCoverage() {
        const forwardX = Math.cos(state.heading);
        const forwardZ = -Math.sin(state.heading);
        let onAsphalt = 0;

        //three samples across each tire make edge contact gradual.
        for (const axle of [-axleOffset, axleOffset]) {
            for (const side of [-1, 1]) {
                for (const tread of [-1, 0, 1]) {
                    const lateral = side * tireCenter + tread * tireHalfWidth;
                    surfacePoint.set(
                        car.position.x + forwardX * axle - forwardZ * lateral,
                        car.position.y,
                        car.position.z + forwardZ * axle + forwardX * lateral,
                    );
                    if (isOnRoad(surfacePoint)) onAsphalt++;
                }
            }
        }

        state.roadCoverage = onAsphalt / 12;
        state.onRoad = onAsphalt === 12;
    }

    const drivingKeys = new Set([
        'KeyW', 'KeyA', 'KeyS', 'KeyD',
        'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
        'Space', 'KeyR',
    ]);

    function reset() {
        car.position.set(spawn.x, 0, spawn.z);
        car.rotation.y = spawn.heading;

        state.speed = 0;
        state.heading = spawn.heading;
        state.steering = 0;
        state.throttle = 0;
        sampleRoadCoverage();
        keys.clear();
    }

    window.addEventListener('keydown', (event) => {
        if (!drivingKeys.has(event.code)) return;

        event.preventDefault();

        if (event.code === 'KeyR') {
            if (!event.repeat) reset();
            return;
        }

        keys.add(event.code);
    });

    window.addEventListener('keyup', (event) => {
        keys.delete(event.code);
    });

    //avoid stuck acceleration in case user switches the tab
    window.addEventListener('blur', () => keys.clear());

    function step(dt) {
        const forward = keys.has('KeyW') || keys.has('ArrowUp');
        const backward = keys.has('KeyS') || keys.has('ArrowDown');
        const left = keys.has('KeyA') || keys.has('ArrowLeft');
        const right = keys.has('KeyD') || keys.has('ArrowRight');
        const brake = keys.has('Space');

        sampleRoadCoverage();
        const offRoad = 1 - state.roadCoverage;
        const power = THREE.MathUtils.lerp(1, settings.grassPower, offRoad);
        const braking = brake || (forward && backward) ||
            (backward && state.speed > 0.03) ||
            (forward && state.speed < -0.03);
        const throttleTarget = !braking && (forward || backward) ? 1 : 0;

        //keyboard throttle builds and releases smoothly, allowing short lifts
        state.throttle = THREE.MathUtils.damp(
            state.throttle, throttleTarget, throttleTarget ? 5 : 9, dt,
        );

        if (braking) {
            state.speed = slowTowardsZero(
                state.speed, settings.braking * dt,
            );
        } else {
            const direction = forward ? 1 : backward ? -1 : Math.sign(state.speed);
            const speedFraction = Math.abs(state.speed) / settings.topSpeed;
            const engine = settings.acceleration *
                (1 - 0.65 * Math.min(speedFraction, 1) ** 2);
            state.speed += direction * engine * state.throttle * power * dt;
        }

        //rolling resistance and grass drag remove speed gradually, never clamp
        //the car to a grass speed limit on the first tire contact
        const drag = settings.coasting * (1 - state.throttle) +
            settings.grassDrag * offRoad * Math.abs(state.speed);
        state.speed = slowTowardsZero(state.speed, drag * dt);
        state.speed = THREE.MathUtils.clamp(
            state.speed, -settings.reverseSpeed, settings.topSpeed,
        );

        const steeringTarget = Number(left) - Number(right);
        state.steering = THREE.MathUtils.damp(
            state.steering, steeringTarget, steeringTarget ? 7 : 12, dt,
        );

        const speed = Math.abs(state.speed);
        const speedRatio = Math.min(speed / settings.topSpeed, 1);
        const steerLimit = THREE.MathUtils.lerp(
            settings.lowSpeedSteer, settings.highSpeedSteer,
            speedRatio ** 1.25,
        );
        const requestedYaw = state.speed / wheelbase *
            Math.tan(state.steering * steerLimit);

        //a tire grip budget limits cornering: radius grows with speed squared
        //full throttle uses some grip; lifting restores it smoothly
        const grip = settings.lateralGrip *
            THREE.MathUtils.lerp(1, settings.grassGrip, offRoad) *
            (1 - 0.1 * state.throttle * speedRatio ** 2);
        const maxYaw = grip / Math.max(speed, 0.15);
        const yaw = THREE.MathUtils.clamp(requestedYaw, -maxYaw, maxYaw);

        // Midpoint heading improves movement accuracy through bends.
        const movementHeading = state.heading + yaw * dt / 2;
        car.position.x += Math.cos(movementHeading) * state.speed * dt;
        car.position.z -= Math.sin(movementHeading) * state.speed * dt;
        state.heading += yaw * dt;
        car.rotation.y = state.heading;
    }

    function update(dt) {
        //small integration steps keep tire contact and handling stable at
        //different display refresh rates. Ignore long tab-switch pauses
        let remaining = THREE.MathUtils.clamp(dt, 0, 0.05);
        while (remaining > 0.000001) {
            const stepTime = Math.min(remaining, 1 / 120);
            step(stepTime);
            remaining -= stepTime;
        }
        sampleRoadCoverage();
    }

    reset();

    return { update, reset, state};

}
