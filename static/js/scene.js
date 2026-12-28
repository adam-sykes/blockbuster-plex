// Renderer, camera, lights and the static store geometry.
import * as THREE from 'three';
import { isTouch } from './device.js';
import { GONDOLA, GONDOLA_TIERS, LOT, WALL_SHELF_DEPTH, WALL_TIERS } from './layout.js';
import { canvasTexture, carpetTexture, ceilingTexture, skyTexture } from './textures.js';

export { canvasTexture };

export const BLUE = 0x0a2472;
export const YELLOW = 0xffcc00;
const STEEL = 0x666b76; // shelves and posts

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2)); // phones are fill-rate bound
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

export const anisotropy = renderer.capabilities.getMaxAnisotropy();

export const scene = new THREE.Scene();
scene.background = skyTexture();
export const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 50);
camera.position.set(0, 1.65, 1.5);

scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 2.2));
const lamp = new THREE.DirectionalLight(0xffffff, 0.8);
lamp.position.set(2, 4, 3);
scene.add(lamp);
// Matching light from the back, so rear ends are not left in shadow.
const fill = new THREE.DirectionalLight(0xffffff, 0.8);
fill.position.set(-2, 4, -3);
scene.add(fill);

const unitBox = new THREE.BoxGeometry(1, 1, 1);

// Boxes, each [w, h, d, x, y, z, colour, yaw = 0], in one draw call.
export function paintedBoxes(list, Material = THREE.MeshLambertMaterial) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(unitBox, new Material(), list.length);
  const matrix = new THREE.Matrix4();
  const paint = new THREE.Color();
  const size = new THREE.Vector3();
  list.forEach(([w, h, d, x, y, z, color, yaw = 0], i) => {
    mesh.setMatrixAt(i, matrix.makeRotationY(yaw).scale(size.set(w, h, d)).setPosition(x, y, z));
    mesh.setColorAt(i, paint.set(color));
  });
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

const boxes = (color, list) => paintedBoxes(list.map((box) => [...box, color]));

// A flat rectangle of floor (or ceiling, facing down) with a repeating texture.
function surface(texture, width, depth, tile, y, z, facing) {
  texture.repeat.set(width / tile, depth / tile);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth).rotateX(-facing * Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: texture }));
  mesh.position.set(0, y, z);
  scene.add(mesh);
}

const SIGN_STYLES = {
  genre: ['#0a2472', '#ffcc00'], // background, lettering
  endcap: ['#ffcc00', '#0a2472'],
  release: ['#ffcc00', '#0a2472'],
};
const CELL = { width: 512, height: 128, columns: 4 };

function drawSign(ctx, { text, style, width, height }) {
  const [background, color] = SIGN_STYLES[style];
  const w = 1024, h = Math.round(w * height / width);
  ctx.scale(CELL.width / w, CELL.height / h); // drawn at the sign's shape, squeezed into a cell
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = h * 0.07;
  ctx.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
  ctx.fillStyle = color;
  ctx.font = `900 ${Math.round(h * 0.62)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h * 0.54, w * 0.92);
}

// Every sign's artwork goes in one atlas, so all of them are a single draw call.
function addSigns(signs) {
  if (!signs.length) return;
  const key = (sign) => `${sign.style}:${sign.text}`;
  const unique = [...new Map(signs.map((sign) => [key(sign), sign])).values()];
  const cells = new Map(unique.map((sign, i) => [key(sign), i]));
  const rows = Math.ceil(unique.length / CELL.columns);
  const texture = canvasTexture(CELL.columns * CELL.width, rows * CELL.height, (ctx) => {
    unique.forEach((sign, i) => {
      ctx.save();
      ctx.translate((i % CELL.columns) * CELL.width, Math.floor(i / CELL.columns) * CELL.height);
      drawSign(ctx, sign);
      ctx.restore();
    });
  });
  texture.anisotropy = 8;

  const geometry = new THREE.PlaneGeometry(1, 1);
  const offsets = new Float32Array(signs.length * 2);
  const material = new THREE.MeshBasicMaterial({ map: texture });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uvScale = { value: new THREE.Vector2(1 / CELL.columns, 1 / rows) };
    shader.vertexShader = 'uniform vec2 uvScale;\nattribute vec2 uvOffset;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * uvScale + uvOffset;\n#endif',
    );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, signs.length);
  const dummy = new THREE.Object3D();
  signs.forEach((sign, i) => {
    const cell = cells.get(key(sign));
    offsets[i * 2] = (cell % CELL.columns) / CELL.columns;
    offsets[i * 2 + 1] = 1 - (Math.floor(cell / CELL.columns) + 1) / rows;
    dummy.position.set(sign.x, sign.y, sign.z);
    dummy.rotation.set(0, sign.yaw, 0);
    dummy.scale.set(sign.width, sign.height, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  geometry.setAttribute('uvOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  mesh.computeBoundingSphere();
  scene.add(mesh);
}

// Builds the room and fixtures. Returns the solid meshes, which block picking.
export function buildRoom({ halfX, minZ, maxZ, gondolas, signs, sideShelfEnd }) {
  const w = halfX * 2, d = maxZ - minZ, midZ = (minZ + maxZ) / 2;
  camera.far = Math.hypot(w + 24, d + LOT) + 20; // from the far corner of the lot
  camera.updateProjectionMatrix();

  surface(carpetTexture(anisotropy), w, d, 2, 0, midZ, 1);
  surface(ceilingTexture(anisotropy), w, d, 2.4, 3.6, midZ, -1);
  // Yellow New Releases walls at the sides and back; the front is glass (exterior.js).
  const yellowWalls = boxes(YELLOW, [
    [0.1, 3.6, d, -halfX - 0.05, 1.8, midZ],
    [0.1, 3.6, d, halfX + 0.05, 1.8, midZ],
    [w, 3.6, 0.1, 0, 1.8, minZ - 0.05],
  ]);

  // Wall shelf boards, and a blue stripe above the banners.
  const s = WALL_SHELF_DEPTH;
  const sideLength = sideShelfEnd - minZ, sideZ = (sideShelfEnd + minZ) / 2;
  boxes(BLUE, [
    [0.04, 0.16, d, -halfX + 0.02, 3.25, midZ],
    [0.04, 0.16, d, halfX - 0.02, 3.25, midZ],
    [w, 0.16, 0.04, 0, 3.25, minZ + 0.02],
    ...WALL_TIERS.flatMap((y) => [
      [s, 0.04, sideLength, -halfX + s / 2, y - 0.02, sideZ],
      [s, 0.04, sideLength, halfX - s / 2, y - 0.02, sideZ],
      [w - 2 * s, 0.04, s, 0, y - 0.02, minZ + s / 2],
    ]),
  ]);

  // Gondolas: a navy spine and back end, shelves on both sides, a navy endcap.
  const { depth, height, core, end, ledge } = GONDOLA;
  const side = (depth - core) / 2;
  const spines = boxes(BLUE, gondolas.flatMap(({ x, frontZ, backZ }) => [
    [core, height, frontZ - backZ, x, height / 2, (frontZ + backZ) / 2],
    [depth, height, end, x, height / 2, backZ - end / 2],
  ]));
  const endcaps = boxes(BLUE, gondolas.map(({ x, frontZ }) => [depth, height, end, x, height / 2, frontZ + end / 2]));
  boxes(STEEL, gondolas.flatMap(({ x, frontZ, backZ }) => {
    const length = frontZ - backZ, midG = (frontZ + backZ) / 2;
    return [
      ...GONDOLA_TIERS.flatMap((y) => [
        [side, 0.025, length, x - (core + side) / 2, y - 0.0125, midG],
        [side, 0.025, length, x + (core + side) / 2, y - 0.0125, midG],
        [depth, 0.025, ledge, x, y - 0.0125, frontZ + end + ledge / 2],
      ]),
      // Corner posts, and the hangers for the overhead genre sign.
      [0.03, height, 0.03, x - depth / 2 + 0.015, height / 2, frontZ - 0.015],
      [0.03, height, 0.03, x + depth / 2 - 0.015, height / 2, frontZ - 0.015],
      [0.015, 1.1, 0.015, x - 0.7, 3.05, frontZ - 0.3],
      [0.015, 1.1, 0.015, x + 0.7, 3.05, frontZ - 0.3],
    ];
  }));
  // Yellow trim along the top of both ends, the spine, and a rail down each side.
  // The side rails sit at the shelf edge, where the cases cannot hide them.
  boxes(YELLOW, gondolas.flatMap(({ x, frontZ, backZ }) => {
    const length = frontZ - backZ, midG = (frontZ + backZ) / 2, edge = depth / 2 - 0.015;
    return [
      [core + 0.02, 0.04, length, x, height, midG],
      [0.03, 0.04, length, x - edge, height - 0.01, midG],
      [0.03, 0.04, length, x + edge, height - 0.01, midG],
      [depth + 0.02, 0.04, end + 0.02, x, height - 0.01, frontZ + end / 2],
      [depth + 0.02, 0.04, end + 0.02, x, height - 0.01, backZ - end / 2],
    ];
  }));

  addSigns(signs);
  return [yellowWalls, spines, endcaps].filter(Boolean);
}
