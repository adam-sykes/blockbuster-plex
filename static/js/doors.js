// Double glass doors that slide apart when someone is near.
import * as THREE from 'three';
import { playChime } from './audio.js';
import { glassMaterial } from './exterior.js';
import { scene, YELLOW } from './scene.js';

const REACH = 2.5; // metres from the doorway that opens them
const SPEED = 1.8; // fraction of the travel per second
const PASSABLE = 0.9;
const TRAVEL = 1.1; // metres each leaf slides
const CHIME_GAP = 3000; // ms; dithering on the threshold does not ring again

let door = null;
let glass = null;
let frames = null;
let openness = 0;
let wasNear = false;
let chimedAt = -Infinity;
const matrix = new THREE.Matrix4();

// Each leaf's frame and push bar: [w, h, x from the leaf's middle, y], x mirrored per side.
function parts({ halfWidth, height }) {
  const w = halfWidth;
  return [
    [0.06, height, -w / 2 + 0.03, height / 2],
    [0.06, height, w / 2 - 0.03, height / 2],
    [w, 0.14, 0, 0.07],
    [w, 0.07, 0, height - 0.035],
    [0.5, 0.05, -w / 2 + 0.35, 1.05],
  ];
}

// Both panes and frames move together, and so do the pick blockers: they are the same meshes.
function pose() {
  const { halfWidth, height, z } = door;
  const leaf = parts(door);
  [-1, 1].forEach((side, n) => {
    const x = side * (halfWidth / 2 + openness * TRAVEL);
    glass.setMatrixAt(n, matrix.makeScale(halfWidth, height, 1).setPosition(x, height / 2, z + 0.01));
    leaf.forEach(([w, h, dx, y], i) => {
      frames.setMatrixAt(n * leaf.length + i,
        matrix.makeScale(w, h, 0.04).setPosition(x + side * dx, y, z + 0.01));
    });
  });
  for (const mesh of [glass, frames]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere(); // raycasts test this first
  }
}

export function buildDoors(layout) {
  ({ door } = layout);
  glass = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glassMaterial(), 2);
  frames = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: YELLOW }), parts(door).length * 2);
  pose();
  scene.add(glass, frames);
  return [glass, frames];
}

// `position` is the visitor; `others` are the remote shoppers, who open the doors too.
export function updateDoors(delta, position, others = []) {
  if (!door) return;
  const close = (p) => Math.abs(p.z - door.z) < REACH && Math.abs(p.x) < door.halfWidth + 1;
  const near = close(position) || others.some(close);
  if (near && !wasNear && performance.now() - chimedAt > CHIME_GAP) {
    chimedAt = performance.now();
    playChime();
  }
  wasNear = near;
  const next = Math.min(1, Math.max(0, openness + (near ? delta : -delta) * SPEED));
  if (next === openness) return;
  openness = next;
  door.open = openness > PASSABLE;
  pose();
}
