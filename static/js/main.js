// Entry point: wires the modules together and runs the render loop.
import * as THREE from 'three';
import { updateControls } from './controls.js';
import { camera, renderer, scene } from './scene.js';
import { stock } from './shelf.js';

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

stock();
