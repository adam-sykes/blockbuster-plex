// Entry point: wires the modules together and runs the render loop.
import * as THREE from 'three';
import { setRoom, updateControls } from './controls.js';
import { buildCounter } from './counter.js';
import { buildDoors, updateDoors } from './doors.js';
import { buildExterior } from './exterior.js';
import { computeLayout } from './layout.js';
import { buildRoom, camera, renderer, scene } from './scene.js';
import { loadLibrary, stockShelves } from './shelf.js';
import { buildTVs } from './tvs.js';

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const delta = Math.min(timer.getDelta(), 0.05);
  updateDoors(delta, camera.position);
  updateControls(delta);
  renderer.render(scene, camera);
});

const library = await loadLibrary();
const layout = computeLayout(library.movies);
const solids = [
  ...buildRoom(layout), ...buildExterior(layout), ...buildDoors(layout), ...buildCounter(layout),
  ...buildTVs(layout),
];
stockShelves(library, layout);
setRoom(layout, solids);
