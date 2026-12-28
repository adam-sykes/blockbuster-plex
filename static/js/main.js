// Entry point: wires the modules together and runs the render loop.
import * as THREE from 'three';
import { setRoom, updateControls } from './controls.js';
import { computeLayout } from './layout.js';
import { buildRoom, camera, renderer, scene } from './scene.js';
import { loadLibrary, stockShelves } from './shelf.js';

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  updateControls(Math.min(timer.getDelta(), 0.05));
  renderer.render(scene, camera);
});

const library = await loadLibrary();
const layout = computeLayout(library.movies.length);
const shelfBacks = buildRoom(layout);
stockShelves(library, layout);
setRoom(layout, shelfBacks);
