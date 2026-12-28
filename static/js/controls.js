// Pointer lock or touch, WASD walking with bounds, hover highlight and click-to-inspect.
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { isTouch } from './device.js';
import { blocked, computeLayout } from './layout.js';
import { camera, renderer } from './scene.js';
import { movieAt, setCaseScale, targets } from './shelf.js';
import { initTouch } from './touch.js';
import { $, hideScreens, isModalOpen, showHoverTitle, showModal, showStart } from './ui.js';

const controls = new PointerLockControls(camera, document.body);
const keys = new Set();
const raycaster = new THREE.Raycaster();
raycaster.far = 4;
const centre = new THREE.Vector2(0, 0);
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const LOOK_SPEED = 0.005; // radians per pixel dragged
const MAX_PITCH = (80 * Math.PI) / 180;
let hovered = null; // case (placement) id
let layout = computeLayout([]);
let occluders = [];

export function setRoom(roomLayout, solidMeshes) {
  layout = roomLayout;
  occluders = solidMeshes;
  camera.position.set(layout.spawn.x, camera.position.y, layout.spawn.z);
  camera.rotation.set(0, 0, 0); // facing the storefront
}

// Whether the visitor is in the store, not on one of its screens.
const active = () => (isTouch
  ? ['gate', 'start', 'modal'].every((id) => $(id).hidden)
  : controls.isLocked);

function enter() {
  if (isTouch) {
    hideScreens();
    return;
  }
  // Browsers can refuse a re-lock right after Esc; the start screen stays up for another click.
  document.body.requestPointerLock()?.catch?.(() => {});
}

function setHover(id) {
  if (id === hovered) return;
  if (hovered !== null) setCaseScale(hovered, 1);
  hovered = id;
  if (hovered !== null) setCaseScale(hovered, 1.12);
  showHoverTitle(hovered === null ? null : movieAt(hovered).title);
}

// The case under the crosshair (or a tap), or null. Walls and fixtures hide what is behind them.
function pick(point = centre) {
  raycaster.setFromCamera(point, camera);
  const hit = raycaster.intersectObjects([...occluders, ...targets], false)[0];
  return hit?.object.userData.indices?.[hit.instanceId] ?? null;
}

function openModal(movie) {
  showModal(movie); // shown before unlocking so the start screen stays hidden
  if (isTouch) releaseInput();
  else controls.unlock();
}

$('enter').addEventListener('click', enter);
$('close').addEventListener('click', () => {
  showStart();
  enter();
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
  } else if (active()) {
    keys.add(event.code);
  }
});
document.addEventListener('keyup', (event) => keys.delete(event.code));

function look(dx, dy) {
  euler.setFromQuaternion(camera.quaternion);
  euler.y -= dx * LOOK_SPEED;
  euler.x = THREE.MathUtils.clamp(euler.x - dy * LOOK_SPEED, -MAX_PITCH, MAX_PITCH);
  camera.quaternion.setFromEuler(euler);
}

function tap(x, y) {
  if (!active()) return;
  const box = renderer.domElement.getBoundingClientRect();
  const id = pick(new THREE.Vector2(
    (x - box.left) / box.width * 2 - 1,
    1 - (y - box.top) / box.height * 2));
  if (id !== null) openModal(movieAt(id));
}

let releaseTouch = () => {};

function releaseInput() {
  releaseTouch();
  keys.clear();
}

if (isTouch) {
  releaseTouch = initTouch({
    canvas: renderer.domElement,
    isActive: active,
    hold: (code, down) => (down ? keys.add(code) : keys.delete(code)),
    look,
    tap,
    menu: () => {
      releaseInput();
      showStart();
    },
  });
  // A finger lifted while the page is away or turning may never be reported.
  for (const type of ['blur', 'orientationchange']) addEventListener(type, releaseInput);
  document.addEventListener('visibilitychange', releaseInput);
}

export function updateControls(delta) {
  if (!active()) return;
  const step = 2.8 * delta;
  const forward = keys.has('KeyW') - keys.has('KeyS');
  const right = keys.has('KeyD') - keys.has('KeyA');
  const length = Math.hypot(forward, right) || 1;
  const p = camera.position;
  const { x: oldX, z: oldZ } = p;
  controls.moveForward(forward / length * step);
  controls.moveRight(right / length * step);
  // Apply each axis on its own, so walkers slide along walls and fixtures.
  const { x: newX, z: newZ } = p;
  p.x = blocked(layout, newX, oldZ) ? oldX : newX;
  p.z = blocked(layout, p.x, newZ) ? oldZ : newZ;
  if (!isTouch) setHover(pick()); // a finger picks where it taps
}
