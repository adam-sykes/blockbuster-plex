// Bulky CRT TVs hung from the drop ceiling, tilted down towards the shoppers.
// One instanced mesh for the sets and mounts, one for the screens.
import * as THREE from 'three';
import { scene } from './scene.js';
import { tvPromoTexture } from './textures.js';

const CEILING = 3.6;
const TILT = (18 * Math.PI) / 180;
const CASE = 0x3b3e45;
const CASE_DARK = 0x2a2c32;
const STEEL = 0x9aa0ac;

// Parts of one set, [w, h, d, x, y, z, colour], facing +z about its centre.
const SET = [
  [0.86, 0.68, 0.08, 0, 0, 0.22, CASE], // bezel
  [0.8, 0.62, 0.3, 0, 0, 0.03, CASE],
  [0.56, 0.44, 0.2, 0, 0, -0.22, CASE_DARK], // back of the tube
  [0.16, 0.025, 0.006, 0, -0.305, 0.263, STEEL], // badge
  // The mount's cradle: a plate under the pole and a strap down each side.
  [0.9, 0.025, 0.1, 0, 0.352, 0, STEEL],
  [0.025, 0.36, 0.08, -0.44, 0.18, 0, STEEL],
  [0.025, 0.36, 0.08, 0.44, 0.18, 0, STEEL],
];

// Builds the TVs listed by the layout. Returns the meshes that block picking.
export function buildTVs({ tvs }) {
  if (!tvs.length) return [];
  const sets = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), tvs.length * (SET.length + 2));
  // Swap this material's map (for a video texture, say) to change every screen.
  const screens = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.7, 0.52), new THREE.MeshBasicMaterial({ map: tvPromoTexture() }), tvs.length);
  screens.name = 'tv-screens';

  const tilt = new THREE.Quaternion(), upright = new THREE.Quaternion();
  const position = new THREE.Vector3(), size = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), paint = new THREE.Color();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  let next = 0;
  tvs.forEach(({ x, y, z, yaw }, i) => {
    tilt.setFromEuler(euler.set(TILT, yaw, 0));
    upright.setFromEuler(euler.set(0, yaw, 0));
    const add = (w, h, d, at, turn, color) => {
      sets.setMatrixAt(next, matrix.compose(at, turn, size.set(w, h, d)));
      sets.setColorAt(next, paint.set(color));
      next += 1;
    };
    const local = (lx, ly, lz) => position.set(lx, ly, lz).applyQuaternion(tilt).add({ x, y, z });
    for (const [w, h, d, lx, ly, lz, color] of SET) add(w, h, d, local(lx, ly, lz), tilt, color);
    // Pole from a ceiling plate to the middle of the cradle's top.
    const top = local(0, 0.36, 0).clone();
    const drop = CEILING - top.y;
    add(0.05, drop, 0.05, position.set(top.x, top.y + drop / 2, top.z), upright, STEEL);
    add(0.22, 0.02, 0.22, position.set(top.x, CEILING - 0.01, top.z), upright, STEEL);
    screens.setMatrixAt(i, matrix.compose(local(0, 0.02, 0.262), tilt, size.setScalar(1)));
  });
  for (const mesh of [sets, screens]) {
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
  return [sets, screens];
}
