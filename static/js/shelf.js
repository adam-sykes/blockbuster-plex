// Movie cases on the shelves: one instanced mesh of bodies, one of covers per atlas sheet.
import * as THREE from 'three';
import { casePosition } from './layout.js';
import { BLUE, canvasTexture, scene } from './scene.js';
import { setStatus } from './ui.js';

export const targets = []; // instanced meshes to raycast; userData.indices maps instanceId to a movie

let movies = [];
let layout = null;
let bodies = null;
const covers = []; // per movie: { mesh, instanceId }

const DEPTH = 0.1;
const caseGeometry = new THREE.BoxGeometry(0.44, 0.66, DEPTH);
const loader = new THREE.TextureLoader();
const matrix = new THREE.Matrix4();

export const movieAt = (index) => movies[index];

export async function loadLibrary() {
  try {
    const response = await fetch('/api/movies');
    const body = await response.json();
    if (!response.ok) throw new Error(body.detail || response.statusText);
    const count = body.movies.length;
    setStatus(count ? `${count} movies on the shelves.` : 'That library has no movies.');
    return body;
  } catch (error) {
    setStatus(`Could not stock the shelves: ${error.message}. Reload to retry.`);
    return { movies: [], atlas: null };
  }
}

// Position and size one case. The cover sits just in front of the (scaled) body.
export function setCaseScale(index, scale) {
  const { x, y, z } = casePosition(layout, index);
  matrix.makeScale(scale, scale, scale).setPosition(x, y, z);
  bodies.setMatrixAt(index, matrix);
  bodies.instanceMatrix.needsUpdate = true;
  const { mesh, instanceId } = covers[index];
  matrix.setPosition(x, y, z + (DEPTH / 2 + 0.002) * scale);
  mesh.setMatrixAt(instanceId, matrix);
  mesh.instanceMatrix.needsUpdate = true;
}

function coverMaterial(atlas) {
  // A map must exist from the start so the shader is compiled with UVs.
  const blank = canvasTexture(4, 4, (ctx) => {
    ctx.fillStyle = '#1c3f9e';
    ctx.fillRect(0, 0, 4, 4);
  });
  const material = new THREE.MeshBasicMaterial({ map: blank });
  const uvScale = new THREE.Vector2(atlas.tile_width / atlas.sheet_size, atlas.tile_height / atlas.sheet_size);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uvScale = { value: uvScale };
    shader.vertexShader = 'uniform vec2 uvScale;\nattribute vec2 uvOffset;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * uvScale + uvOffset;\n#endif',
    );
  };
  return material;
}

function addCoverPage(atlas, indices) {
  const geometry = new THREE.PlaneGeometry(0.44, 0.66);
  const offsets = new Float32Array(indices.length * 2);
  indices.forEach((index, i) => {
    const { atlas_col: col, atlas_row: row } = movies[index];
    offsets[i * 2] = col * atlas.tile_width / atlas.sheet_size;
    // Atlas rows count down from the top of the image; texture v counts up from the bottom.
    offsets[i * 2 + 1] = 1 - (row + 1) * atlas.tile_height / atlas.sheet_size;
  });
  geometry.setAttribute('uvOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  const mesh = new THREE.InstancedMesh(geometry, coverMaterial(atlas), indices.length);
  mesh.userData.indices = indices;
  indices.forEach((index, instanceId) => { covers[index] = { mesh, instanceId }; });
  return mesh;
}

// One sheet at a time, so the server is not asked to build them all at once.
async function loadSheets(atlas, meshes) {
  for (const [page, mesh] of meshes.entries()) {
    try {
      const texture = await loader.loadAsync(`/api/atlas/${page}?v=${atlas.version}`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      mesh.material.map.dispose();
      mesh.material.map = texture;
    } catch {
      console.warn(`Atlas page ${page} did not load`);
    }
  }
}

export function stockShelves(library, roomLayout) {
  ({ movies } = library);
  layout = roomLayout;
  if (!movies.length) return;

  bodies = new THREE.InstancedMesh(caseGeometry, new THREE.MeshLambertMaterial({ color: BLUE }), movies.length);
  bodies.userData.indices = movies.map((_, index) => index);
  const pages = Array.from({ length: library.atlas.pages }, () => []);
  movies.forEach((movie, index) => pages[movie.atlas_page].push(index));
  const meshes = pages.map((indices) => addCoverPage(library.atlas, indices));
  movies.forEach((_, index) => setCaseScale(index, 1));

  for (const mesh of [bodies, ...meshes]) {
    mesh.computeBoundingSphere();
    scene.add(mesh);
    targets.push(mesh);
  }
  loadSheets(library.atlas, meshes);
}
