// Pointer lock, WASD walking with bounds, hover highlight and click-to-inspect.
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { SHELF_Z, camera } from './scene.js';
import { cases } from './shelf.js';
import { $, hideScreens, isModalOpen, showHoverTitle, showModal, showStart } from './ui.js';

const controls = new PointerLockControls(camera, document.body);
const keys = new Set();
const raycaster = new THREE.Raycaster();
raycaster.far = 4;
const centre = new THREE.Vector2(0, 0);
let hovered = null;

function lock() {
  // Browsers can refuse a re-lock right after Esc; the start screen stays up for another click.
  document.body.requestPointerLock()?.catch?.(() => {});
}

function setHover(mesh) {
  if (mesh === hovered) return;
  if (hovered) hovered.scale.setScalar(1);
  hovered = mesh;
  if (hovered) hovered.scale.setScalar(1.12);
  showHoverTitle(hovered ? hovered.userData.movie.title : null);
}

function openModal(movie) {
  showModal(movie); // shown before unlocking so the start screen stays hidden
  controls.unlock();
}

$('enter').addEventListener('click', lock);
$('close').addEventListener('click', () => {
  showStart();
  lock();
});
controls.addEventListener('lock', hideScreens);
controls.addEventListener('unlock', () => {
  keys.clear();
  setHover(null);
  if (!isModalOpen()) showStart();
});

document.addEventListener('mousedown', (event) => {
  if (event.button === 0 && controls.isLocked && hovered) openModal(hovered.userData.movie);
});
document.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && isModalOpen()) {
    showStart();
  } else if (controls.isLocked) {
    keys.add(event.code);
  }
});
document.addEventListener('keyup', (event) => keys.delete(event.code));

export function updateControls(delta) {
  if (!controls.isLocked) return;
  const step = 2.8 * delta;
  const forward = keys.has('KeyW') - keys.has('KeyS');
  const right = keys.has('KeyD') - keys.has('KeyA');
  const length = Math.hypot(forward, right) || 1;
  controls.moveForward(forward / length * step);
  controls.moveRight(right / length * step);
  // Stay inside the walls and in front of the shelf.
  const p = camera.position;
  p.x = THREE.MathUtils.clamp(p.x, -5.6, 5.6);
  p.z = THREE.MathUtils.clamp(p.z, -5.6, 5.6);
  if (Math.abs(p.x) < 3.7 && p.z < SHELF_Z + 0.7 && p.z > SHELF_Z - 0.6) {
    p.z = p.z > SHELF_Z ? SHELF_Z + 0.7 : SHELF_Z - 0.6;
  }
  raycaster.setFromCamera(centre, camera);
  setHover(raycaster.intersectObjects(cases, false)[0]?.object ?? null);
}
