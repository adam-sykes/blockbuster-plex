// Movie cases on the shelf: loading the list, placeholders and posters.
import * as THREE from 'three';
import { BLUE, ROWS, SHELF_Z, canvasTexture, scene } from './scene.js';
import { setStatus } from './ui.js';

export const cases = []; // meshes that hold a real movie

const caseGeometry = new THREE.BoxGeometry(0.44, 0.66, 0.1);
const loader = new THREE.TextureLoader();

function placeholder(title) {
  return canvasTexture(200, 300, (ctx) => {
    ctx.fillStyle = '#1c3f9e';
    ctx.fillRect(0, 0, 200, 300);
    ctx.fillStyle = '#ffcc00';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    let line = '', y = 100;
    for (const word of title.split(/\s+/)) {
      if (line && ctx.measureText(line + ' ' + word).width > 180) {
        ctx.fillText(line, 100, y, 180);
        line = word;
        y += 30;
      } else {
        line = line ? line + ' ' + word : word;
      }
    }
    ctx.fillText(line, 100, y, 180);
  });
}

function addCase(movie, index) {
  const side = new THREE.MeshLambertMaterial({ color: BLUE });
  const front = new THREE.MeshBasicMaterial({ map: placeholder(movie ? movie.title : 'Coming soon') });
  // BoxGeometry face order: +x, -x, +y, -y, +z (front), -z
  const mesh = new THREE.Mesh(caseGeometry, [side, side, side, side, front, side]);
  const row = Math.floor(index / 10);
  mesh.position.set((index % 10 - 4.5) * 0.63, ROWS[row] + 0.36, SHELF_Z + 0.05);
  mesh.userData.movie = movie;
  scene.add(mesh);
  if (!movie) return;
  cases.push(mesh);
  if (movie.poster) {
    loader.load(movie.poster, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      front.map.dispose();
      front.map = texture;
    }); // on error the placeholder stays
  }
}

export async function stock() {
  let movies = [];
  try {
    const response = await fetch('/api/movies');
    const body = await response.json();
    if (!response.ok) throw new Error(body.detail || response.statusText);
    movies = body.slice(0, 30);
    setStatus(movies.length ? `${movies.length} movies on the shelf.` : 'That library has no movies.');
  } catch (error) {
    setStatus(`Could not stock the shelf: ${error.message}. Reload to retry.`);
  }
  for (let i = 0; i < 30; i++) addCase(movies[i], i);
}
