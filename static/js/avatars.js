// Remote shoppers: blocky bodies and floating nametags. Every body part of every
// shopper is one instance of a single box mesh, and every nametag one instance of a
// single quad mesh, so a full room costs the same two draw calls as one visitor.
// They are not solids, so they block neither walking nor movie picking.
import * as THREE from 'three';
import { camera, scene } from './scene.js';
import { canvasTexture } from './textures.js';

const CAPACITY = 32; // MAX_SHOPPERS in presence.py
const TOO_CLOSE = 0.4; // metres; a shopper this near would fill the view
const TAG = { width: 256, height: 64, columns: 4, rows: 8 };
const SHIRTS = [0xe03c8a, 0x1f9e89, 0xd62b2b, 0x6a3d9a, 0xd2691e, 0x2e7d4f, 0x1f52d6, 0xd9a520];
const PANTS = [0x26345c, 0x3b3b45, 0xc3ad7a, 0x4a6fa5, 0x5a3d2b];
const HAIR = [0x2e221b, 0x17171c, 0xb5651d, 0xe3c16f, 0x4346c0];
const SKIN = [0xf4e0d2, 0xdca883, 0xa9744f, 0x7a5035];

// [width, height, depth, x, y, z, paint, pivot height, swing]. Local +z is forward.
// Parts with a swing turn about their pivot as the shopper walks.
const PARTS = [
  ...[-1, 1].flatMap((s) => [
    [0.14, 0.78, 0.16, s * 0.09, 0.46, 0, 'pants', 0.85, s],
    [0.15, 0.08, 0.22, s * 0.09, 0.04, 0.03, 'dark', 0.85, s],
    [0.1, 0.44, 0.11, s * 0.245, 1.14, 0, 'shirt', 1.36, -s * 0.7],
    [0.08, 0.12, 0.09, s * 0.245, 0.86, 0, 'skin', 1.36, -s * 0.7],
    [0.035, 0.035, 0.01, s * 0.055, 1.6, 0.117, 'dark'],
  ]),
  [0.38, 0.56, 0.21, 0, 1.13, 0, 'shirt'],
  [0.385, 0.07, 0.215, 0, 1.22, 0, 'white'], // retro chest stripe
  [0.09, 0.07, 0.09, 0, 1.44, 0, 'skin'],
  [0.25, 0.27, 0.23, 0, 1.58, 0, 'skin'],
  [0.27, 0.07, 0.25, 0, 1.73, -0.005, 'hair'],
  [0.27, 0.2, 0.06, 0, 1.62, -0.115, 'hair'],
];

let meshes = null; // until the first remote shopper
const slots = Array(CAPACITY).fill(null); // nametag cell -> shopper id
const base = new THREE.Matrix4();
const local = new THREE.Matrix4();
const turn = new THREE.Matrix4();
const matrix = new THREE.Matrix4();
const size = new THREE.Vector3();
const paint = new THREE.Color();

// FNV-1a, so a username always wears the same outfit.
function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

function build() {
  const bodies = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), CAPACITY * PARTS.length);
  bodies.setColorAt(0, paint.set(0xffffff)); // makes the colour buffer before the first compile

  const texture = canvasTexture(TAG.width * TAG.columns, TAG.height * TAG.rows, () => {});
  const geometry = new THREE.PlaneGeometry(1, 1);
  const cells = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2);
  geometry.setAttribute('uvOffset', cells);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 uvOffset;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * vec2(${1 / TAG.columns}, ${1 / TAG.rows}) + uvOffset;\n#endif`,
    );
  };
  material.customProgramCacheKey = () => 'shopper-tags';
  const tags = new THREE.InstancedMesh(geometry, material, CAPACITY);

  for (const [name, mesh] of [['shopper-bodies', bodies], ['shopper-tags', tags]]) {
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false; // they move about, so no bounding sphere stays right
    scene.add(mesh);
  }
  meshes = { bodies, tags, cells, texture, ctx: texture.image.getContext('2d') };
}

const cellX = (slot) => (slot % TAG.columns) * TAG.width;
const cellY = (slot) => Math.floor(slot / TAG.columns) * TAG.height;

function drawTag(slot, name) {
  const { ctx, texture } = meshes;
  const x = cellX(slot), y = cellY(slot);
  ctx.clearRect(x, y, TAG.width, TAG.height);
  ctx.fillStyle = '#0a2472';
  ctx.fillRect(x, y, TAG.width, TAG.height);
  ctx.strokeStyle = '#ffcc00';
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 5, y + 5, TAG.width - 10, TAG.height - 10);
  ctx.fillStyle = '#ffcc00';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, x + TAG.width / 2, y + TAG.height / 2 + 2, TAG.width - 24);
  texture.needsUpdate = true;
}

// Claims a nametag cell and picks the outfit. Null if every cell is taken.
export function createAvatar(id, name) {
  if (!meshes) build();
  const slot = slots.indexOf(null);
  if (slot < 0) return null;
  slots[slot] = id;
  drawTag(slot, name);
  const seed = hash(name);
  const pick = (list, shift) => list[(seed >>> shift) % list.length];
  return {
    slot,
    colors: {
      shirt: pick(SHIRTS, 0), pants: pick(PANTS, 8), hair: pick(HAIR, 16), skin: pick(SKIN, 24),
      dark: 0x1d1a1a, white: 0xf2efe8,
    },
  };
}

export function removeAvatar({ slot }) {
  slots[slot] = null;
  meshes.ctx.clearRect(cellX(slot), cellY(slot), TAG.width, TAG.height);
  meshes.texture.needsUpdate = true;
}

// Rewrites the instances from scratch. Each shopper is
// { avatar, x, z, yaw, phase, stride }, with yaw as the camera has it (0 faces -z).
export function drawAvatars(shoppers) {
  if (!meshes) return;
  const { bodies, tags, cells } = meshes;
  let n = 0;
  for (const { avatar, x, z, yaw, phase, stride } of shoppers) {
    const distance = Math.hypot(camera.position.x - x, camera.position.z - z);
    if (distance < TOO_CLOSE) continue;
    const bob = Math.abs(Math.sin(phase)) * 0.035 * stride;
    base.makeRotationY(yaw + Math.PI).setPosition(x, bob, z);
    PARTS.forEach(([w, h, d, px, py, pz, color, pivot, swing], i) => {
      if (swing) { // T(pivot) * Rx(angle) * T(part - pivot)
        local.makeTranslation(px, pivot, 0).multiply(turn.makeRotationX(Math.sin(phase) * 0.5 * stride * swing))
          .multiply(turn.makeTranslation(0, py - pivot, pz));
      } else {
        local.makeTranslation(px, py, pz);
      }
      local.scale(size.set(w, h, d));
      const at = n * PARTS.length + i;
      bodies.setMatrixAt(at, matrix.multiplyMatrices(base, local));
      bodies.setColorAt(at, paint.set(avatar.colors[color]));
    });

    // Turned to face the visitor, and grown a little with distance so it stays readable.
    const grow = THREE.MathUtils.clamp(distance / 4, 1, 2);
    tags.setMatrixAt(n, matrix.makeRotationY(Math.atan2(camera.position.x - x, camera.position.z - z))
      .scale(size.set(0.68 * grow, 0.17 * grow, 1)).setPosition(x, 1.9 + 0.09 * grow + bob, z));
    cells.setXY(n, (avatar.slot % TAG.columns) / TAG.columns,
      1 - (Math.floor(avatar.slot / TAG.columns) + 1) / TAG.rows);
    n += 1;
  }
  bodies.count = n * PARTS.length;
  tags.count = n;
  bodies.visible = tags.visible = n > 0;
  if (!n) return;
  bodies.instanceMatrix.needsUpdate = true;
  bodies.instanceColor.needsUpdate = true;
  tags.instanceMatrix.needsUpdate = true;
  cells.needsUpdate = true;
}
