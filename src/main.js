import './style.css';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { loadModel, modelUrls } from './assets.js';

const { scene, camera, renderer, controls } = createScene();
const status = document.querySelector('#status');

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

async function start() {
  try {
    const [tile, carModel] = await Promise.all([
      loadModel(modelUrls.straight),
      loadModel(modelUrls.car),
    ]);
    scene.add(tile);

    //keep the imported hierarchy intact; adjust its orientation in a wrapper.
    const car = new THREE.Group();
    car.add(carModel);
    car.rotation.x = -Math.PI / 2;
    car.rotation.z = Math.PI / 2;
    car.updateMatrixWorld(true);

    //fit the car to the small tile using its actual transformed bounds.
    const bounds = new THREE.Box3().setFromObject(car);
    const size = bounds.getSize(new THREE.Vector3());
    car.scale.setScalar(0.32 / Math.max(size.x, size.z));
    car.updateMatrixWorld(true);
    bounds.setFromObject(car);
    const center = bounds.getCenter(new THREE.Vector3());
    car.position.set(-center.x, -bounds.min.y + 0.003, -center.z);
    scene.add(car);
    status.textContent = 'Drag to orbit · Scroll to zoom · Right-drag to pan';
  } catch (error) {
    console.error('Model loading failed:', error);
    status.textContent = 'Could not load a model. Check the browser console for details.';
  }
}

start();
