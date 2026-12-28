// Renderer, camera, lights and the static store geometry.
import * as THREE from 'three';

export const BLUE = 0x0a2472;
export const YELLOW = 0xffcc00;
export const SHELF_Z = -3;
export const ROWS = [2.05, 1.3, 0.55]; // board heights, top row first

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

// Room: 12 x 12, floor at y = 0.
box(12, 0.1, 12, 0x27345e, 0, -0.05, 0);
box(12, 0.1, 12, 0xd9d9d9, 0, 3.65, 0);
for (const [w, d, x, z] of [[12, 0.1, 0, -6], [12, 0.1, 0, 6], [0.1, 12, -6, 0], [0.1, 12, 6, 0]]) {
  box(w, 3.6, d, BLUE, x, 1.8, z);
  box(w + 0.02, 0.2, d + 0.02, YELLOW, x, 3.2, z);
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
banner.position.set(0, 3.2, -3); // above the shelf; on the back wall the shelf hid it
scene.add(banner);

// One shelf unit, three boards.
box(6.6, 2.9, 0.08, 0x15151f, 0, 1.45, SHELF_Z - 0.2);
for (const y of ROWS) box(6.6, 0.06, 0.4, YELLOW, 0, y, SHELF_Z);
for (const x of [-3.33, 3.33]) box(0.06, 2.9, 0.44, YELLOW, x, 1.45, SHELF_Z);
