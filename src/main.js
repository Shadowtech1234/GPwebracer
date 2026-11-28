import './style.css';
import * as THREE from 'three';

import { createScene } from './scene.js';
import { loadModel, modelUrls } from './assets.js';
import { buildCircuit } from './trackbuilder.js';
import { practiceCircuit } from './data/tracks.js';
import { createCarController } from './carPhysics.js';
import { createCameraController } from './cameraController.js';

const { scene, camera, renderer, controls } = createScene();
const status = document.querySelector('#status');

let driver = null;
let cameraController = null;
let previousTime = null;

function prepareCar(carModel) {
  //this inner group handles the imported model appearance
  const visual = new THREE.Group();
  visual.add(carModel);

  //the GLB thing already converts its source coordinates to y up
  visual.rotation.y = Math.PI / 2;
  visual.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(visual);
  const size = bounds.getSize(new THREE.Vector3());

  visual.scale.setScalar(0.32 / Math.max(size.x, size.z));
  visual.updateMatrixWorld(true);

  bounds.setFromObject(visual);

  const center = bounds.getCenter(new THREE.Vector3());

  visual.position.set(
    -center.x,
    -bounds.min.y + 0.003,
    -center.z,
  );

  //this outer group handles driving position and heading
  const car = new THREE.Group();
  car.name = 'Player car';
  car.add(visual);

  return car;
}

function addGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(100, 100),
    new THREE.MeshStandardMaterial({
      color: 0x527c3b,
      roughness: 1,
    }),
  );

  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;

  scene.add(ground);

  //hide the viewer helpers for the driving prototype
  for (const object of scene.children) {
    if (
      object instanceof THREE.GridHelper ||
      object instanceof THREE.AxesHelper
    ) {
      object.visible = false;
    }
  }
}

function updateHUD() {
  const speedKmh = Math.round(driver.state.speedKmh);
  const direction = driver.state.speed < -0.01 ? 'REVERSE' : 'DRIVE';
  const offRoadPercent = Math.round((1 - driver.state.roadCoverage) * 100);
  const surface = offRoadPercent === 0
    ? 'ON ROAD'
    : `TIRES OFF ROAD: ${offRoadPercent}%`;

  status.textContent = [
    practiceCircuit.name,
    `${speedKmh} km/h · ${direction} · ${surface}`,
    `Camera: ${cameraController.mode}`,
    `Throttle ${Math.round(driver.state.throttle * 100)}% · Brake ${Math.round(driver.state.brake * 100)}% · ${driver.state.wheels.some((wheel) => wheel.sliding) ? 'SLIDING' : 'GRIPPING'}`,
    'W/↑ accelerate · S/↓ brake/reverse · A/D or ←/→ steer',
    'Lift W/↑ to ease throttle · Space brake · R reset · C change camera',
    'Gamepad: left stick steer · RT throttle · LT brake · Start reset',
  ].join('\n');

  status.style.whiteSpace = 'pre-line';
}

async function start() {
  try {
    const [straightModel, gentleModel, sharpModel, carModel] = await Promise.all([
      loadModel(modelUrls.straight),
      loadModel(modelUrls.gentle),
      loadModel(modelUrls.sharp),
      loadModel(modelUrls.car),
    ]);

    const circuit = buildCircuit(
      {
        straight: straightModel,
        gentle: gentleModel,
        sharp: sharpModel,
      },
      practiceCircuit,
    );

    scene.add(circuit.group);
    addGround();

    const car = prepareCar(carModel);
    scene.add(car);

    const carSize = new THREE.Box3()
      .setFromObject(car)
      .getSize(new THREE.Vector3());

    driver = createCarController(
      car,
      circuit.isOnRoad,
      circuit.spawn,
      { length: carSize.x, width: carSize.z },
    );

    cameraController = createCameraController(
      camera,
      controls,
      car,
    );

    cameraController.update(0, true);
    updateHUD();
  } catch (error) {
    console.error('Startup failed:', error);

    status.textContent =
      'Could not start the game. Check the browser console for details.';
  }
}

renderer.setAnimationLoop((time) => {
  const elapsed = previousTime === null
    ? 0
    : (time - previousTime) / 1000;

  previousTime = time;

  //avoid a large jump after a pause or a slow frame
  const dt = Math.min(elapsed, 0.05);

  if (driver && cameraController) {
    driver.update(dt);
    cameraController.update(dt);
    updateHUD();
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
});

start();
