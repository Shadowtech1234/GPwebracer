import * as THREE from 'three';

export function createCarController(car, isOnRoad) {
    const keys = new Set();

    const settings = {
        topSpeed: 3,
        reverseSpeed: 0.65,
        offRoadSpeed: 0.5,
        acceleration: 1.6,
        braking: 5,
        coasting: 0.8,
        turnRate: 2.1,
    };

    const state = {
        speed: 0,
        heading: 0,
        onRoad: true,
    };

    const drivingKeys = new Set([
        'KeyW', 'KeyA', 'KeyS', 'KeyD',
        'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
        'Space', 'KeyR',
    ]);

    function reset() {
        car.position.set(-4, 0, 0);
        car.rotation.y = 0;

        state.speed = 0;
        state.heading = 0;
        state.onRoad = true;
        keys.clear();
    }

    window.addEventListener('keydown', (event) => {
        if (!drivingKeys.has(event.code)) return;

        event.preventDefault();

        if (event.code === 'KeyR') {
            if (!event.repeat) reset(); {
                return;
            }
        }

        keys.add(event.code);
    });

    window.addEventListener('keyup', (event) => {
        keys.delete(event.code);
    });

    //avoid stuck acceleration in case user switches the tab
    window.addEventListener('blur', () => keys.clear());

    function update(dt) {
        const forward = keys.has('KeyW') || keys.has('ArrowUp');
        const backward = keys.has('KeyS') || keys.has('ArrowDown');
        const left = keys.has('KeyA') || keys.has('ArrowLeft');
        const right = keys.has('KeyD') || keys.has('ArrowRight');
        const brake = keys.has('Space');

        state.onRoad = isOnRoad(car.position);

        let targetSpeed = 0;
        let response = settings.coasting;

        if (brake || (forward && backward)) {
            response = settings.braking;
        } else if (forward) {
        targetSpeed = state.onRoad
            ? settings.topSpeed
            : settings.offRoadSpeed;

        response = state.speed < 0
            ? settings.braking
            : settings.acceleration;

        } else if (backward) {
        //first brake, once nearly stopped, begin reversing.
        targetSpeed = state.speed > 0.03
            ? 0
            : -settings.reverseSpeed;

        response = state.speed > 0.03
            ? settings.braking
            : settings.acceleration;

        }

        //leaving the road also slows a coasting car
        if (!state.onRoad) {
            targetSpeed = THREE.MathUtils.clamp(
                targetSpeed,
                -settings.offRoadSpeed,
                settings.offRoadSpeed,
            );

            response = Math.max(response, 3);
        }

        state.speed = THREE.MathUtils.damp(
            state.speed,
            targetSpeed,
            response,
            dt,
        );

        if (Math.abs(state.speed) < 0.002) {
            
        }

        const steering = Number(left) - Number(right);

        // Steering fades out at rest and reverses when backing up.
        const steeringStrength = Math.min(Math.abs(state.speed) / 0.5, 1);

        state.heading +=
        steering *
        settings.turnRate *
        steeringStrength *
        Math.sign(state.speed) *
        dt;

        car.rotation.y = state.heading;

        car.position.x += Math.cos(state.heading) * state.speed * dt;
        car.position.z -= Math.sin(state.heading) * state.speed * dt;

        state.onRoad = isOnRoad(car.position);

    }

    reset();

    return { update, reset, state};

}
