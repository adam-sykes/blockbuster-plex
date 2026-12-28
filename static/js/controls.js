// Pointer lock, WASD walking with bounds, hover highlight and click-to-inspect.
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { blocked, computeLayout } from './layout.js';
import { camera } from './scene.js';
import { movieAt, setCaseScale, targets } from './shelf.js';
import { $, hideScreens, isModalOpen, showHoverTitle, showModal, showStart } from './ui.js';

const controls = new PointerLockControls(camera, document.body);
const keys = new Set();
const raycaster = new THREE.Raycaster();
raycaster.far = 4;
const centre = new THREE.Vector2(0, 0);
let hovered = null; // movie index
let layout = computeLayout(0);
let occluder = null;

export function setRoom(roomLayout, shelfBacks) {
  layout = roomLayout;
  occluder = shelfBacks;
}

function lock() {
  // Browsers can refuse a re-lock right after Esc; the start screen stays up for another click.
  document.body.requestPointerLock()?.catch?.(() => {});
}

function setHover(index) {
  if (index === hovered) return;
  if (hovered !== null) setCaseScale(hovered, 1);
  hovered = index;
  if (hovered !== null) setCaseScale(hovered, 1.12);
  showHoverTitle(hovered === null ? null : movieAt(hovered).title);
}

// Index of the movie under the crosshair, or null. Shelf backs hide what is behind them.
function pick() {
  if (!occluder) return null;
  raycaster.setFromCamera(centre, camera);
  const hit = raycaster.intersectObjects([occluder, ...targets], false)[0];
  return hit?.object.userData.indices?.[hit.instanceId] ?? null;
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
  if (event.button === 0 && controls.isLocked && hovered !== null) openModal(movieAt(hovered));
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
  const p = camera.position;
  const { x: oldX, z: oldZ } = p;
  controls.moveForward(forward / length * step);
  controls.moveRight(right / length * step);
  // Stay inside the walls, and slide along shelves instead of passing through them.
  p.x = THREE.MathUtils.clamp(p.x, -layout.halfX + 0.4, layout.halfX - 0.4);
  p.z = THREE.MathUtils.clamp(p.z, layout.minZ + 0.4, layout.maxZ - 0.4);
  if (blocked(layout, p.x, p.z)) {
    if (!blocked(layout, p.x, oldZ)) p.z = oldZ;
    else if (!blocked(layout, oldX, p.z)) p.x = oldX;
    else p.set(oldX, p.y, oldZ);
  }
  setHover(pick());
}
