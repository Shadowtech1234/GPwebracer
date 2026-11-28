import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

export const modelUrls = {
  straight: new URL('./models/tiles/Track_Flat_Straight.glb', import.meta.url).href,
  gentle: new URL('./models/tiles/Track_Flat_Curve_Gentle.glb', import.meta.url).href,
  sharp: new URL('./models/tiles/Track_Flat_Curve_Sharp.glb', import.meta.url).href,
  car: new URL('./models/f1-car-low-poly.glb', import.meta.url).href,
};

export async function loadModel(url) {
  const gltf = await loader.loadAsync(url);
  return gltf.scene;
}
