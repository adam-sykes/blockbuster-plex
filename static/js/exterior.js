// The strip-mall frontage: glass storefront, fascia, marquee, sidewalk and parking lot.
// Outdoor materials are unlit, so the store's lights do not turn the night into day.
import * as THREE from 'three';
import { APRON, LOT, VIP } from './layout.js';
import { anisotropy, BLUE, paintedBoxes, scene, YELLOW } from './scene.js';
import { asphaltTexture, glowTexture, marqueeTexture, sidewalkTexture, videoDropTexture } from './textures.js';

const FRAME = 0x3a4155;
const CURB = 0xb9952b;
const PAINT = 0x9a9c9f;
const FACADE = 0x171a29;
const LIT_WINDOW = 0x4a3f2a;
const METAL = 0x8d939f;
const CHROME = 0xc9ced8;
const POLE = 0x4a5064;
const BULB = 0xffe2a8;
const POOL_Y = 0.015; // clear of the asphalt and the bay paint

export function glassMaterial() {
  // No depth writes, so the glass never hides the posters and signs behind it.
  return new THREE.MeshBasicMaterial({
    color: 0xa8d0ff, transparent: true, opacity: 0.09, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  });
}

// Ground from z0 out to z1, brighter near z0 where the store's light spills.
function ground(texture, halfWidth, z0, z1, y, near, far) {
  const depth = z1 - z0;
  texture.repeat.set(halfWidth, depth / 2); // one tile per 2 m
  const geometry = new THREE.PlaneGeometry(halfWidth * 2, depth, 1, 8).rotateX(-Math.PI / 2);
  const points = geometry.attributes.position;
  const shades = [];
  for (let i = 0; i < points.count; i += 1) {
    const t = points.getZ(i) / depth + 0.5;
    const shade = near + (far - near) * Math.sqrt(t);
    shades.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, vertexColors: true }));
  mesh.position.set(0, y, z0 + depth / 2);
  scene.add(mesh);
}

// The through-the-wall video drop: a solid panel in place of the lower glass, and a
// metal chute on its street face.
function videoDrop({ x, width, height, reach }, maxZ) {
  const out = maxZ + 0.11; // the panel's street face; it covers the mullions and glass
  const box = (w, h, d, y, z, color) => [w, h, d, x, y, z, color];
  return [
    box(width, height, 0.12, height / 2, maxZ + 0.05, METAL),
    box(width, height, 0.008, height / 2, maxZ - 0.012, BLUE), // seen from inside
    box(width + 0.06, 0.05, 0.14, height + 0.025, maxZ + 0.05, YELLOW),
    // Chute: surround, mouth, hood above and lip below.
    box(0.62, 0.3, 0.04, 0.7, out + 0.02, CHROME),
    box(0.46, 0.07, 0.008, 0.73, out + 0.044, 0x08090d),
    box(0.56, 0.03, reach - 0.01, 0.815, out + (reach - 0.01) / 2, CHROME),
    box(0.52, 0.025, 0.09, 0.675, out + 0.075, CHROME),
    box(0.1, 0.02, 0.008, 0.6, out + 0.044, 0x3a4155), // key plate
  ];
}

// Pole, housing and lit lens, as unlit boxes.
const lampPost = ({ x, z }) => [
  [0.36, 0.25, 0.36, x, 0.125, z, POLE],
  [0.11, 3.9, 0.11, x, 2.2, z, POLE],
  [0.56, 0.16, 0.56, x, 4.23, z, POLE],
  [0.42, 0.12, 0.42, x, 4.09, z, BULB],
];

// Each lamp's halo (two crossed cards) and pool of light on the ground, in one draw
// call. Additive and without depth writes, so no real lights are needed.
function lampGlow(lamps) {
  const material = new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, lamps.length * 3);
  const dummy = new THREE.Object3D();
  const paint = new THREE.Color();
  let next = 0;
  const add = (x, y, z, rx, ry, size, strength) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, 0);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    mesh.setMatrixAt(next, dummy.matrix);
    mesh.setColorAt(next, paint.set(BULB).multiplyScalar(strength));
    next += 1;
  };
  for (const { x, z } of lamps) {
    for (const yaw of [Math.PI / 4, -Math.PI / 4]) add(x, 4.09, z, 0, yaw, 1.5, 0.3);
    add(x, POOL_Y, z, -Math.PI / 2, 0, 6, 0.22);
  }
  mesh.computeBoundingSphere();
  scene.add(mesh);
}

// Builds everything outside. Returns the meshes that block picking: the solid
// frontage (with the video drop) and the glass.
export function buildExterior({ halfX, maxZ, door, dropBox, lamps }) {
  const width = halfX * 2;
  const face = maxZ + 0.05; // middle of the storefront
  const sideWidth = halfX - door.halfWidth;
  const sideX = door.halfWidth + sideWidth / 2;

  ground(sidewalkTexture(anisotropy), halfX + 12, maxZ, maxZ + APRON, 0, 0.8, 0.14);
  ground(asphaltTexture(anisotropy), halfX + 12, maxZ + APRON, maxZ + LOT + 18, -0.002, 0.7, 0.3);

  const frame = (w, h, x, y) => [w, h, 0.1, x, y, face, FRAME];
  const list = [
    // Window frames: kickplates, head rail, transom bar, door jambs.
    ...[-sideX, sideX].map((x) => frame(sideWidth, 0.14, x, 0.07)),
    frame(width, 0.1, 0, 3.55),
    frame(door.halfWidth * 2, 0.08, 0, door.height + 0.06),
    ...[-1, 1].map((s) => frame(0.08, 3.6, s * (door.halfWidth + 0.04), 1.8)),
    ...[-1, 1].map((s) => frame(0.08, 3.6, s * (halfX - 0.04), 1.8)),
    // Blue fascia with yellow bands.
    [width + 0.2, 1.3, 0.3, 0, 4.25, maxZ + 0.15, BLUE],
    [width + 0.2, 0.14, 0.34, 0, 3.67, maxZ + 0.16, YELLOW],
    [width + 0.2, 0.14, 0.34, 0, 4.86, maxZ + 0.16, YELLOW],
    // Kerbs round the walkable area, and the edge of the sidewalk.
    [width, 0.02, 0.2, 0, 0.01, maxZ + APRON, CURB],
    [width + 0.4, 0.18, 0.2, 0, 0.09, maxZ + LOT + 0.1, CURB],
    ...[-1, 1].map((s) => [0.2, 0.18, LOT, s * (halfX + 0.1), 0.09, maxZ + LOT / 2, CURB]),
  ];
  // Mullions about every two metres.
  const bays = Math.max(1, Math.round(sideWidth / 2));
  for (let i = 1; i < bays; i += 1) {
    for (const s of [-1, 1]) list.push(frame(0.06, 3.6, s * (door.halfWidth + i * sideWidth / bays), 1.8));
  }
  // Parking bays, lined up with the VIP stalls either side of the lane.
  for (let x = VIP.lane; x < halfX; x += VIP.pitch) {
    for (const s of [-1, 1]) list.push([0.1, 0.004, 3.4, s * x, 0.002, maxZ + APRON + 2.2, PAINT]);
  }
  // Dark neighbouring shop fronts, a few windows still lit.
  for (const s of [-1, 1]) {
    list.push([12, 4.2, 0.3, s * (halfX + 6.1), 2.1, maxZ, FACADE]);
    for (let i = 0; i < 4; i += 1) {
      list.push([1.8, 1.7, 0.02, s * (halfX + 1.6 + i * 2.8), 1.5, maxZ + 0.17,
        i % 3 === 1 ? LIT_WINDOW : 0x0c0f1a]);
    }
  }
  list.push(...videoDrop(dropBox, maxZ));
  list.push(...lamps.flatMap(lampPost));
  lampGlow(lamps);
  const solid = paintedBoxes(list, THREE.MeshBasicMaterial);

  const dropSign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshBasicMaterial({ map: videoDropTexture() }));
  dropSign.material.map.anisotropy = anisotropy;
  dropSign.position.set(dropBox.x, 1.17, maxZ + 0.112);
  scene.add(dropSign);

  const marquee = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 1.5),
    new THREE.MeshBasicMaterial({ map: marqueeTexture(), alphaTest: 0.5 }));
  marquee.material.map.anisotropy = anisotropy;
  marquee.position.set(0, 4.5, maxZ + 0.36);
  scene.add(marquee);

  // Fixed panes: either side of the doorway, and the transom above it.
  const panes = [
    [sideWidth, 3.6, -sideX, 1.8],
    [sideWidth, 3.6, sideX, 1.8],
    [door.halfWidth * 2, 3.6 - door.height, 0, (3.6 + door.height) / 2],
  ];
  const glass = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glassMaterial(), panes.length);
  const matrix = new THREE.Matrix4();
  panes.forEach(([w, h, x, y], i) => glass.setMatrixAt(i, matrix.makeScale(w, h, 1).setPosition(x, y, face + 0.02)));
  glass.computeBoundingSphere();
  scene.add(glass);
  return [solid, glass];
}
