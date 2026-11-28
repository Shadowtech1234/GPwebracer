import * as THREE from 'three';

export function createCameraController(camera, controls, car) {
    let mode = 'chase';

    const desiredPosition = new THREE.Vector3();
    const lookTarget = new THREE.Vector3();

    controls.enabled = false;

    window.addEventListener('keydown', (event) => {
        if (event.code !== 'KeyC' || event.repeat) {
            return;
        }

        mode = mode === 'chase' ? 'orbit' : 'chase';
        controls.enabled = mode === 'orbit';

        if (mode === 'orbit') {
            controls.target.copy(car.position);
            controls.update();
        }
    });

    function update(dt, snap = false) {
        if (mode === 'orbit') {
            controls.update();
            return;
        }

        const heading = car.rotation.y;

        //position behind and above the car.
        desiredPosition.set(
            car.position.x - Math.cos(heading) * 1.2,
            car.position.y + 0.75,
            car.position.z + Math.sin(heading) * 1.2,
        );

        //look slighty ahead of the car
        lookTarget.set(
            car.position.x + Math.cos(heading) * 0.45,
            car.position.y + 0.08,
            car.position.z - Math.sin(heading) * 0.45,
        );

        const blend = snap ? 1 : 1 - Math.exp(-7 * dt);

        camera.position.lerp(desiredPosition, blend);
        camera.lookAt(lookTarget);
    }

    return {
        update,
        get mode() {
            return mode;
        },
    };

}