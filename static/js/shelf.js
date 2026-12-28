// Movie cases on the shelves (a movie may have several copies):
// one instanced mesh of bodies, one of covers per atlas sheet.
import * as THREE from 'three';
import { CASE_SCALE } from './layout.js';
import { BLUE, canvasTexture, scene } from './scene.js';
import { setStatus } from './ui.js';

export const targets = []; // instanced meshes to raycast; userData.indices maps instanceId to a placement

let movies = [];
let placements = []; // where each case stands; see layout.js
let bodies = null;
const covers = []; // per placement: { mesh, instanceId }

const DEPTH = 0.1;
const caseGeometry = new THREE.BoxGeometry(0.44, 0.66, DEPTH);
const loader = new THREE.TextureLoader();
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const offset = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ'); // lean back first, then turn
const size = new THREE.Vector3();

export const movieAt = (id) => movies[placements[id].movie];

export async function loadLibrary() {
  try {
    const response = await fetch('/api/movies');
    if (response.status === 401) location.reload(); // session ended: back to the sign-in card
    const body = await response.json();
    if (!response.ok) throw new Error(body.detail || response.statusText);
    const count = body.movies.length;
    setStatus(count ? `${count} movies on the shelves.` : 'That library has no movies.');
    return body;
  } catch (error) {
    setStatus(`Could not stock the shelves: ${error.message}. Reload to retry.`);
    return { movies: [], atlas: null, failed: true };
  }
}

// Position and size one case. The cover's offset is applied in the case's own space
// before it is turned and tilted, so it stays flush with the front of the body.
export function setCaseScale(id, scale) {
  const { x, y, z, yaw, tilt } = placements[id];
  const s = CASE_SCALE * scale;
  rotation.setFromEuler(euler.set(-tilt, yaw, 0));
  position.set(x, y, z);
  bodies.setMatrixAt(id, matrix.compose(position, rotation, size.setScalar(s)));
  bodies.instanceMatrix.needsUpdate = true;
  const { mesh, instanceId } = covers[id];
  position.add(offset.set(0, 0, (DEPTH / 2 + 0.002) * s).applyQuaternion(rotation));
  mesh.setMatrixAt(instanceId, matrix.compose(position, rotation, size));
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
  indices.forEach((id, i) => {
    const { atlas_col: col, atlas_row: row } = movieAt(id);
    offsets[i * 2] = col * atlas.tile_width / atlas.sheet_size;
    // Atlas rows count down from the top of the image; texture v counts up from the bottom.
    offsets[i * 2 + 1] = 1 - (row + 1) * atlas.tile_height / atlas.sheet_size;
  });
  geometry.setAttribute('uvOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  const mesh = new THREE.InstancedMesh(geometry, coverMaterial(atlas), indices.length);
  mesh.userData.indices = indices;
  indices.forEach((id, instanceId) => { covers[id] = { mesh, instanceId }; });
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
  ({ placements } = roomLayout);
  if (!placements.length) return;

  bodies = new THREE.InstancedMesh(caseGeometry, new THREE.MeshLambertMaterial({ color: BLUE }), placements.length);
  bodies.userData.indices = placements.map((_, id) => id);
  const pages = Array.from({ length: library.atlas.pages }, () => []);
  placements.forEach(({ movie }, id) => pages[movies[movie].atlas_page].push(id));
  const meshes = pages.map((indices) => addCoverPage(library.atlas, indices));
  placements.forEach((_, id) => setCaseScale(id, 1));

  for (const mesh of [bodies, ...meshes]) {
    mesh.computeBoundingSphere();
    scene.add(mesh);
    targets.push(mesh);
  }
  loadSheets(library.atlas, meshes);
}
