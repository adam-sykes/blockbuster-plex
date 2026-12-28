// Bulky CRT TVs hung from the drop ceiling, tilted down towards the shoppers.
// One instanced mesh for the sets and mounts, one for the screens.
import * as THREE from 'three';
import { scene } from './scene.js';
import { promoScreen } from './textures.js';

const CEILING = 3.6;
const TILT = (18 * Math.PI) / 180;
const CASE = 0x3b3e45;
const CASE_DARK = 0x2a2c32;
const STEEL = 0x9aa0ac;
const SLIDE_MS = 7000;
const STATIC_MS = 300;
const STATIC_FRAME_MS = 55; // about 18 redraws a second, whatever the display runs at
const PICKS = 12; // newest releases, and as many top-rated titles

let screen = null;
let slides = [];
let current = 0;
let changeAt = null; // when the slide on screen gives way to the next
let drawnAt = -Infinity; // the last frame of static

// Store cards alternating with titles from the library.
function programme(movies) {
  const cards = [
    { lines: ['MAKE IT A', 'BLOCKBUSTER', 'NIGHT'], accent: 1 },
    { lines: ['BE KIND,', 'REWIND'], accent: 1 },
    { lines: ['NEW RELEASES', 'ON THE WALL'], accent: 0 },
    ...(movies.some((m) => m.is_4k) ? [{ lines: ['4K ULTRA HD', 'END CAPS'], accent: 0 }] : []),
  ];
  const fresh = movies.filter((m) => m.is_new_release)
    .sort((a, b) => (b.added_at ?? 0) - (a.added_at ?? 0)).slice(0, PICKS);
  const top = movies.filter((m) => m.rating != null && !fresh.includes(m))
    .sort((a, b) => b.rating - a.rating).slice(0, PICKS);
  const picks = Array.from({ length: PICKS }, (_, i) => [
    fresh[i] && { header: 'NOW PLAYING', movie: fresh[i] },
    top[i] && { header: 'FEATURED', movie: top[i] },
  ]).flat().filter(Boolean);
  if (!picks.length) return cards;
  // Long enough to get through every pick, repeating the store cards as needed.
  return Array.from({ length: Math.max(cards.length, picks.length) },
    (_, i) => [cards[i % cards.length], picks[i % picks.length]]).flat();
}

// Called every frame; only touches the canvas around a change of slide.
export function updateTVs(time) {
  if (!screen) return;
  changeAt ??= time + SLIDE_MS;
  if (time < changeAt) return;
  if (time < changeAt + STATIC_MS) {
    if (time - drawnAt < STATIC_FRAME_MS) return;
    drawnAt = time;
    screen.noise();
    return;
  }
  current = (current + 1) % slides.length;
  screen.show(slides[current]);
  changeAt = time + SLIDE_MS;
}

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
export function buildTVs({ tvs }, movies) {
  if (!tvs.length) return [];
  slides = programme(movies);
  screen = promoScreen();
  screen.show(slides[current]);
  const sets = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), tvs.length * (SET.length + 2));
  // Every screen shows this one material's map.
  const screens = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.7, 0.52), new THREE.MeshBasicMaterial({ map: screen.texture }), tvs.length);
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
