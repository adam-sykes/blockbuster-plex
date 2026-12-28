// The store itself: wires the modules together and runs the render loop.
// Imported by main.js only once the visitor is signed in.
import * as THREE from 'three';
import { setIndoors } from './audio.js';
import { setRoom, updateControls } from './controls.js';
import { buildCounter } from './counter.js';
import { isTouch } from './device.js';
import { buildDoors, updateDoors } from './doors.js';
import { buildExterior } from './exterior.js';
import { computeLayout } from './layout.js';
import { connectMultiplayer, updateMultiplayer } from './multiplayer.js';
import { buildNPCs, updateNPCs } from './npcs.js';
import { buildParking } from './parking.js';
import { buildRoom, camera, renderer, scene } from './scene.js';
import { loadLibrary, stockShelves } from './shelf.js';
import { buildTVs, updateTVs } from './tvs.js';
import { hideScreens } from './ui.js';

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
// Some phones report the old size until the frame after they turn.
addEventListener('orientationchange', () => requestAnimationFrame(resize));

const timer = new THREE.Timer();
let layout = null; // until the library has loaded
function frame(time) {
  timer.update(time);
  const delta = Math.min(timer.getDelta(), 0.05);
  updateDoors(delta, camera.position, updateMultiplayer(time, delta));
  updateControls(delta);
  if (layout) setIndoors(camera.position.z < layout.door.z);
  updateTVs(time);
  updateNPCs(time, delta, camera.position);
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(frame);

// Phones drop the GPU context under memory pressure; wait for it to come back.
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  renderer.setAnimationLoop(null);
});
renderer.domElement.addEventListener('webglcontextrestored', () => renderer.setAnimationLoop(frame));

const library = await loadLibrary();
layout = computeLayout(library.movies);
const solids = [
  ...buildRoom(layout), ...buildExterior(layout), ...buildDoors(layout), ...buildCounter(layout),
  ...buildTVs(layout, library.movies),
];
stockShelves(library, layout);
buildNPCs(layout); // not in solids: they block neither walking nor picking
setRoom(layout, solids);
buildParking(layout);
connectMultiplayer(); // after setRoom, so the first position sent is inside the store
// No pointer to lock on touch: go straight in, unless there is an error to read.
if (isTouch && !library.failed) hideScreens();
