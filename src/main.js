import './style.css';
import * as THREE from 'three';

import { createScene } from './scene.js';
import { loadModel, modelUrls } from './assets.js';
import { buildSweeperCircuit } from './trackbuilder.js';
import { sweeperCircuit } from './data/tracks.js';
import { createCarController } from './carPhysics.js';
import { createCameraController } from './cameraController.js';

const { scene, camera, renderer, controls } = createScene();
const status = document.querySelector('#status');
status.style.whiteSpace = 'pre-line';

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
  const gear = driver.state.gear < 0 ? 'R' : driver.state.gear;
  const gearbox = driver.state.automatic ? 'AUTO' : 'MANUAL';
  const offRoadPercent = Math.round((1 - driver.state.roadCoverage) * 100);
  const surface = offRoadPercent === 0
    ? 'ON ROAD'
    : `TIRES OFF ROAD: ${offRoadPercent}%`;

  const readout = [
    sweeperCircuit.name,
    `${speedKmh} km/h · ${gearbox} ${gear} · ${Math.round(driver.state.rpm)} rpm · ${surface}`,
    `Camera: ${cameraController.mode}`,
    `Throttle ${Math.round(driver.state.throttle * 100)}% · Brake ${Math.round(driver.state.brake * 100)}% · ${driver.state.wheels.some((wheel) => wheel.sliding) ? 'SLIDING' : 'GRIPPING'}`,
    'W/↑ accelerate · S/↓ brake/reverse · A/D or ←/→ steer',
    'Space brake · R reset · C camera · X/Z shift up/down · G automatic',
    `I driver assists: ${driver.state.assists ? 'ON' : 'OFF'} (traction control + ABS)`,
    'Pad: left stick steer · RT/LT pedals · right stick or D-pad to drive',
    'RB/LB shift · L3 automatic · A assists · Start reset',
  ].join('\n');

  if (status.textContent !== readout) status.textContent = readout;
}

async function start() {
  try {
    const carModel = await loadModel(modelUrls.car);
    const circuit = buildSweeperCircuit(sweeperCircuit);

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
  const dt = Math.min(elapsed, 0.25);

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
