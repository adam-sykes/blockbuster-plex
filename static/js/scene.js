// Renderer, camera, lights and the static store geometry.
import * as THREE from 'three';
import { ROWS } from './layout.js';

export const BLUE = 0x0a2472;
export const YELLOW = 0xffcc00;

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

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function box(w, h, d, color, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
}

// The same box at several positions, in one draw call.
function boxes(w, h, d, color, positions) {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }), positions.length);
  const matrix = new THREE.Matrix4();
  positions.forEach(([x, y, z], i) => mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z)));
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// Room and shelf rows, floor at y = 0. Returns the shelf backs, which block picking.
export function buildRoom({ shelfZ, width, halfX, minZ, maxZ }) {
  const w = halfX * 2, d = maxZ - minZ, midZ = (minZ + maxZ) / 2;
  camera.far = Math.hypot(w, d) + 5;
  camera.updateProjectionMatrix();

  box(w, 0.1, d, 0x27345e, 0, -0.05, midZ);
  box(w, 0.1, d, 0xd9d9d9, 0, 3.65, midZ);
  for (const [sx, sz, x, z] of [[w, 0.1, 0, minZ], [w, 0.1, 0, maxZ], [0.1, d, -halfX, midZ], [0.1, d, halfX, midZ]]) {
    box(sx, 3.6, sz, BLUE, x, 1.8, z);
    box(sx + 0.02, 0.2, sz + 0.02, YELLOW, x, 3.2, z);
  }

  const bannerTexture = canvasTexture(1024, 128, (ctx) => {
    ctx.fillStyle = '#ffcc00';
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = '#0a2472';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BLOCKBUSTER PLEX', 512, 68);
  });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.5), new THREE.MeshBasicMaterial({ map: bannerTexture }));
  banner.position.set(0, 3.2, shelfZ[0]); // above the first shelf
  scene.add(banner);

  boxes(width, 0.06, 0.4, YELLOW, shelfZ.flatMap((z) => ROWS.map((y) => [0, y, z])));
  boxes(0.06, 2.9, 0.44, YELLOW, shelfZ.flatMap((z) => [[-width / 2, 1.45, z], [width / 2, 1.45, z]]));
  return boxes(width, 2.9, 0.08, 0x15151f, shelfZ.map((z) => [0, 1.45, z - 0.2]));
}
