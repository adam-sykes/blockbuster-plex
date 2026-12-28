// VIP reserved parking: a sign and a low-poly car for each of the top watchers.
// Three draw calls in all: boxes (bodywork, glass, lights, sign posts), wheels and
// sign faces. Unlit like the rest of the street, with the shading baked in.
import * as THREE from 'three';
import { blocked, vipStalls } from './layout.js';
import { anisotropy, camera, scene } from './scene.js';
import { parkingSignsTexture } from './textures.js';

const PAINT = null; // the owner's colour
const GLASS = 0x1c2a44;
const TRIM = 0x23252c;
const CHROME = 0xc9ced8;
const HEAD = 0xfff4c2;
const TAIL = 0xd0202a;
const POST = 0x8d939f;
const SIGN = { width: 1.4, height: 0.7, y: 2.35 };

// A box as [width, height, length, y, z, colour, tilt]; x is centred unless given.
// z runs from the nose (negative) to the tail.
const box = (w, h, d, y, z, color, tilt = 0, x = 0) => ({ w, h, d, x, y, z, color, tilt });

// Body, bumpers and lights, shared by every model.
const chassis = (width, length, y, height, color = PAINT) => [
  box(width, height, length, y, 0, color),
  box(width + 0.04, 0.14, 0.12, y - height / 3, -length / 2, TRIM),
  box(width + 0.04, 0.14, 0.12, y - height / 3, length / 2, TRIM),
  ...[-1, 1].flatMap((s) => [
    box(0.3, 0.12, 0.03, y + 0.06, -length / 2 - 0.01, HEAD, 0, s * (width / 2 - 0.25)),
    box(0.3, 0.12, 0.03, y + 0.06, length / 2 + 0.01, TAIL, 0, s * (width / 2 - 0.25)),
  ]),
];

// Glasshouse: windows with a painted roof on top.
const cab = (width, length, y, height, z, roof = PAINT) => [
  box(width, height, length, y + height / 2, z, GLASS),
  box(width + 0.03, 0.08, length * 0.86, y + height + 0.04, z, roof),
  ...[-1, 1].map((s) => box(0.04, height, 0.1, y + height / 2, z, roof, 0, s * width / 2)),
];

// length, wheel radius and axle position, then the parts.
const model = (length, radius, axle, parts) => ({ length, radius, axle, parts });
const MODELS = {
  sedan: model(3, 0.3, 0.98, [...chassis(1.6, 3, 0.55, 0.42), ...cab(1.42, 1.4, 0.76, 0.42, 0.15)]),
  hatchback: model(2.5, 0.28, 0.82, [...chassis(1.55, 2.5, 0.55, 0.45), ...cab(1.4, 1.45, 0.77, 0.48, 0.42)]),
  pickup: model(3.1, 0.36, 1.02, [
    ...chassis(1.65, 3.1, 0.66, 0.42),
    ...cab(1.55, 1, 0.87, 0.6, -0.25),
    ...[-1, 1].map((s) => box(0.1, 0.3, 1.2, 1.02, 0.91, PAINT, 0, s * 0.77)),
    box(1.65, 0.3, 0.1, 1.02, 1.5, PAINT),
  ]),
  suv: model(2.9, 0.37, 0.95, [
    ...chassis(1.68, 2.9, 0.7, 0.55), ...cab(1.58, 1.95, 0.97, 0.55, 0.44),
    ...[-1, 1].map((s) => box(0.06, 0.05, 1.5, 1.65, 0.45, CHROME, 0, s * 0.6)),
  ]),
  sports_car: model(2.9, 0.3, 0.95, [
    ...chassis(1.68, 2.9, 0.46, 0.3),
    ...cab(1.36, 0.85, 0.6, 0.32, 0.28),
    box(1.34, 0.05, 0.55, 0.76, -0.3, GLASS, -0.5),
    ...[-1, 1].map((s) => box(0.08, 0.2, 0.1, 0.68, 1.3, TRIM, 0, s * 0.6)),
    box(1.66, 0.06, 0.3, 0.8, 1.32, PAINT),
  ]),
  van: model(3.05, 0.32, 1.05, [
    ...chassis(1.68, 3.05, 0.72, 0.65),
    box(1.66, 0.75, 2.45, 1.42, 0.3, PAINT),
    box(1.5, 0.5, 0.04, 1.4, -0.94, GLASS),
    ...[-1, 1].map((s) => box(0.02, 0.42, 0.7, 1.43, -0.5, GLASS, 0, s * 0.84)),
  ]),
  delorean: model(3, 0.31, 1, [
    ...chassis(1.68, 3, 0.48, 0.34),
    box(1.5, 0.08, 1, 0.68, -0.9, PAINT, -0.07),
    ...cab(1.42, 0.95, 0.65, 0.36, 0.1),
    box(1.38, 0.06, 0.6, 0.83, -0.56, GLASS, -0.55),
    // Louvres over the engine, and the twin vents at the tail.
    ...[0, 1, 2, 3].map((i) => box(1.3, 0.05, 0.14, 0.98 - i * 0.08, 0.7 + i * 0.2, TRIM)),
    ...[-1, 1].map((s) => box(0.36, 0.24, 0.3, 0.75, 1.42, TRIM, 0, s * 0.45)),
  ]),
};

// A unit box with each face a fixed shade, which the instance colour multiplies.
function shadedBox() {
  const geometry = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const shades = [0.72, 0.72, 1, 0.35, 0.8, 0.88]; // +x -x top bottom +z -z
  const colors = shades.flatMap((shade) => Array(6 * 3).fill(shade));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.clearGroups();
  return geometry;
}

function instanced(name, geometry, material, items) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const dummy = new THREE.Object3D();
  const paint = new THREE.Color();
  items.forEach(({ position, rotation = [0, 0, 0], scale, color }, i) => {
    dummy.position.set(...position);
    dummy.rotation.set(...rotation);
    dummy.scale.set(...scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (color !== undefined) mesh.setColorAt(i, paint.set(color));
  });
  mesh.name = name;
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// The sign faces, both sides of every board, each showing its own strip of the atlas.
function signFaces(spots, stalls) {
  const texture = parkingSignsTexture(spots);
  texture.anisotropy = anisotropy;
  const material = new THREE.MeshBasicMaterial({ map: texture });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uvScale = { value: 1 / spots.length };
    shader.vertexShader = 'uniform float uvScale;\nattribute float uvOffset;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = vec2(uv.x, uv.y * uvScale + uvOffset);\n#endif',
    );
  };
  const geometry = new THREE.PlaneGeometry(1, 1);
  const faces = spots.flatMap((_, i) => [1, -1].map((side) => ({
    position: [stalls[i].x, SIGN.y, stalls[i].signZ + side * 0.035],
    rotation: [0, side > 0 ? 0 : Math.PI, 0],
    scale: [SIGN.width, SIGN.height, 1],
  })));
  const offsets = spots.flatMap((_, i) => Array(2).fill(1 - (i + 1) / spots.length));
  geometry.setAttribute('uvOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 1));
  instanced('vip-signs', geometry, material, faces);
}

function build(layout, spots) {
  const stalls = vipStalls(layout);
  const shown = spots.slice(0, stalls.length);
  if (!shown.length) return;
  const boxes = [];
  const wheels = [];
  const stuck = () => blocked(layout, camera.position.x, camera.position.z);
  const wasStuck = stuck();
  const collide = (x, halfWidth, minZ, maxZ) =>
    layout.colliders.push({ minX: x - halfWidth, maxX: x + halfWidth, minZ, maxZ });

  shown.forEach(({ vehicle, color }, i) => {
    const { x, signZ, noseZ } = stalls[i];
    const { length, radius, axle, parts } = MODELS[vehicle] ?? MODELS.sedan;
    const centre = noseZ + length / 2;
    for (const part of parts) {
      boxes.push({
        position: [x + part.x, part.y, centre + part.z],
        rotation: [part.tilt, 0, 0],
        scale: [part.w, part.h, part.d],
        color: part.color ?? color,
      });
    }
    for (const sx of [-0.76, 0.76]) {
      for (const sz of [-axle, axle]) {
        const at = [x + sx, radius, centre + sz];
        wheels.push({ position: at, scale: [0.2, radius, radius], color: 0x15161a });
        wheels.push({ position: at, scale: [0.22, radius * 0.55, radius * 0.55], color: CHROME });
      }
    }
    // Post, and the board the two faces are mounted on.
    boxes.push({ position: [x, SIGN.y / 2, signZ], scale: [0.08, SIGN.y, 0.05], color: POST });
    boxes.push({ position: [x, SIGN.y, signZ], scale: [SIGN.width + 0.06, SIGN.height + 0.06, 0.06], color: POST });
    collide(x, 0.9, noseZ - 0.08, noseZ + length + 0.08);
    collide(x, 0.1, signZ - 0.1, signZ + 0.1);
  });
  // Anyone already standing where a car has just appeared steps out into the lane.
  if (!wasStuck && stuck()) camera.position.x = 0;

  instanced('vip-cars', shadedBox(), new THREE.MeshBasicMaterial({ vertexColors: true }), boxes);
  // Unit radius and length, with the axle along x.
  const wheel = new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2);
  instanced('vip-wheels', wheel, new THREE.MeshBasicMaterial(), wheels);
  signFaces(shown, stalls);
}

// Fetched after the store is up, so a slow Tautulli never delays the shelves.
export async function buildParking(layout) {
  try {
    const response = await fetch('/api/vip-parking', { signal: AbortSignal.timeout(20000) });
    if (response.ok) build(layout, (await response.json()).spots);
  } catch (error) {
    console.warn(`VIP parking unavailable: ${error.name}`);
  }
}
