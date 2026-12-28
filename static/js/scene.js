// Renderer, camera, lights and the static store geometry.
import * as THREE from 'three';
import { GONDOLA, GONDOLA_TIERS, WALL_SHELF_DEPTH, WALL_TIERS } from './layout.js';

export const BLUE = 0x0a2472;
export const YELLOW = 0xffcc00;
const STEEL = 0x666b76; // shelves and posts

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06102e);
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

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

// Same-coloured boxes, each [w, h, d, x, y, z], in one draw call.
function boxes(color, list) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial({ color }), list.length);
  const matrix = new THREE.Matrix4();
  list.forEach(([w, h, d, x, y, z], i) => mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z)));
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

const SIGN_STYLES = {
  genre: ['#0a2472', '#ffcc00'], // background, lettering
  endcap: ['#ffcc00', '#0a2472'],
  release: ['#ffcc00', '#0a2472'],
  store: ['#ffcc00', '#0a2472'],
};

// Signs with the same wording share one texture and one draw call.
function addSigns(signs) {
  const groups = new Map();
  for (const sign of signs) {
    const key = `${sign.style}:${sign.text}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sign);
  }
  const dummy = new THREE.Object3D();
  for (const group of groups.values()) {
    const { text, style, width, height } = group[0];
    const [background, color] = SIGN_STYLES[style];
    const w = 1024, h = Math.round(w * height / width);
    const texture = canvasTexture(w, h, (ctx) => {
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
    });
    texture.anisotropy = 8;
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }), group.length);
    group.forEach((sign, i) => {
      dummy.position.set(sign.x, sign.y, sign.z);
      dummy.rotation.set(0, sign.yaw, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}

// Builds the room and fixtures. Returns the solid meshes, which block picking.
export function buildRoom({ halfX, minZ, maxZ, gondolas, signs, sideShelfEnd }) {
  const w = halfX * 2, d = maxZ - minZ, midZ = (minZ + maxZ) / 2;
  camera.far = Math.hypot(w, d) + 5;
  camera.updateProjectionMatrix();

  boxes(0x27345e, [[w, 0.1, d, 0, -0.05, midZ]]);
  boxes(0xd9d9d9, [[w, 0.1, d, 0, 3.65, midZ]]);
  // Yellow New Releases walls at the sides and back; blue entrance wall.
  const yellowWalls = boxes(YELLOW, [
    [0.1, 3.6, d, -halfX - 0.05, 1.8, midZ],
    [0.1, 3.6, d, halfX + 0.05, 1.8, midZ],
    [w, 3.6, 0.1, 0, 1.8, minZ - 0.05],
  ]);
  const frontWall = boxes(BLUE, [[w, 3.6, 0.1, 0, 1.8, maxZ + 0.05]]);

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

  addSigns([...signs, {
    text: 'BLOCKBUSTER PLEX', style: 'store', x: 0, y: 2.9, z: maxZ - 0.01, yaw: Math.PI, width: 4, height: 0.5,
  }]);
  return [yellowWalls, frontWall, spines, endcaps].filter(Boolean);
}
