// The checkout counter and its CRT monitor.
import * as THREE from 'three';
import { BLUE, canvasTexture, paintedBoxes, scene, YELLOW } from './scene.js';

const HEIGHT = 1.05;
const BEIGE = 0xbdb59c;

// Builds the counter on the layout's footprint. Returns the meshes that block picking.
export function buildCounter({ counter }) {
  const slab = ({ minX, maxX, minZ, maxZ }, inset, h, y, color) =>
    [maxX - minX - 2 * inset, h, maxZ - minZ - 2 * inset, (minX + maxX) / 2, y, (minZ + maxZ) / 2, color];
  const [front] = counter; // the leg facing the doors
  const x = (front.minX + front.maxX) / 2, z = front.maxZ - 0.55;
  const body = paintedBoxes([
    ...counter.flatMap((leg) => [
      slab(leg, 0.04, HEIGHT - 0.06, (HEIGHT - 0.06) / 2, BLUE),
      slab(leg, 0.02, 0.12, 0.8, YELLOW),
      slab(leg, 0, 0.06, HEIGHT - 0.03, YELLOW),
    ]),
    // Monitor: foot, tube housing and bezel, plus a keyboard in front.
    [0.28, 0.05, 0.28, x, HEIGHT + 0.025, z, BEIGE],
    [0.36, 0.34, 0.42, x + 0.03, HEIGHT + 0.22, z, BEIGE],
    [0.04, 0.38, 0.46, x - 0.17, HEIGHT + 0.22, z, BEIGE],
    [0.16, 0.03, 0.4, x - 0.2, HEIGHT + 0.015, z - 0.45, BEIGE],
  ]);

  // A named mesh of its own, for a future interactive terminal to draw on.
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.28),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 200, (ctx) => {
        ctx.fillStyle = '#03170a';
        ctx.fillRect(0, 0, 256, 200);
        ctx.fillStyle = '#4dff7a';
        ctx.font = 'bold 22px monospace';
        ['BLOCKBUSTER', 'CHECKOUT v1.0', '', 'READY_'].forEach((line, i) => ctx.fillText(line, 20, 45 + i * 36));
      }),
    }));
  screen.name = 'terminal-screen';
  screen.rotation.y = -Math.PI / 2;
  screen.position.set(x - 0.192, HEIGHT + 0.22, z);
  scene.add(screen);
  return [body, screen];
}
