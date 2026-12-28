// The three cashiers behind the checkout registers. Decorative only: they are not
// returned as solids, so they block neither walking nor movie picking.
//
// Each cashier is a skeleton of Object3Ds that never joins the scene. Every frame the
// joints are posed and the parts' matrices are copied into shared instanced meshes,
// so all three cost six draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scene } from './scene.js';
import { npcAtlas } from './textures.js';

// Copied from STATIONS in counter.js (which keeps it private): the z of each register,
// nearest the doors first. Update these if the registers move.
const STATION_Z = [2.28, 1.24, 0.2];
const BESIDE = 0.3; // towards the doors from the monitor, so it does not hide or clip them
// From the counter's back edge to where each stands. The girl leans over, so she
// starts further back, or her head would sink into the back of the monitor.
const BEHIND = [0.455, 0.32, 0.32];

const COUNTER_TOP = 1.05; // HEIGHT in counter.js
const POLO = 0x1f52d6;
const COLLAR = 0x3d74f0;
const KHAKI = 0xc3ad7a;
const SHOE = 0x2a2320;
const WIRE = 0x9aa0ac;
const WHITE = 0xf2efe8;
const BLACK = 0x17171c;

const HEAD_REACH = 2.5; // metres from Theo at which he notices the player
const HEAD_TURN = (35 * Math.PI) / 180;
const BEES = 10;
const ZEDS = 4;

let cast = null; // until built

const UP = new THREE.Vector3(0, 1, 0);
const direction = new THREE.Vector3();
const dummy = new THREE.Object3D();

function joint(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Object3D();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

// Collects the parts of one instanced mesh while the skeletons are put together.
function batch() {
  const parts = [];
  return {
    parts,
    add(parent, [w, h, d], [x, y, z], extra) {
      const node = joint(parent, x, y, z);
      node.scale.set(w, h, d);
      parts.push({ node, ...extra });
      return node;
    },
  };
}

// Stretches a box from one point to another, both in its parent's space.
function span(node, from, to) {
  direction.subVectors(to, from);
  node.scale.y = direction.length();
  node.quaternion.setFromUnitVectors(UP, direction.normalize());
  node.position.addVectors(from, to).multiplyScalar(0.5);
}

// Legs, torso, polo trimmings, neck and arms. Local +z is the way the cashier faces.
function body(kit, root, { skin, tag, top = POLO, collar = COLLAR, pants = KHAKI, placket = true }) {
  const { boxes, decals } = kit;
  for (const s of [-1, 1]) {
    boxes.add(root, [0.14, 0.84, 0.16], [s * 0.09, 0.48, 0], { color: pants });
    boxes.add(root, [0.15, 0.07, 0.22], [s * 0.09, 0.035, 0.03], { color: SHOE });
  }
  boxes.add(root, [0.34, 0.1, 0.19], [0, 0.89, 0], { color: pants }); // hips
  boxes.add(root, [0.345, 0.035, 0.195], [0, 0.925, 0], { color: SHOE }); // belt
  const torso = joint(root, 0, 0.93, 0);
  const chest = boxes.add(torso, [0.38, 0.5, 0.2], [0, 0.25, 0], { color: top });
  for (const s of [-1, 1]) {
    boxes.add(torso, [0.1, 0.045, 0.03], [s * 0.06, 0.475, 0.103], { color: collar })
      .rotation.z = s * 0.45;
  }
  if (placket) decals.add(torso, [0.05, 0.14, 1], [0, 0.39, 0.102], { cell: 'placket' });
  decals.add(torso, [0.12, 0.06, 1], [0.105, 0.36, 0.103], { cell: tag });
  boxes.add(torso, [0.09, 0.08, 0.09], [0, 0.53, 0], { color: skin });

  const arms = [-1, 1].map((s) => ({
    side: s,
    shoulder: new THREE.Vector3(s * 0.225, 0.45, 0), // in torso space
    elbow: new THREE.Vector3(), // in root space, set by each pose
    hand: new THREE.Vector3(),
    sleeve: boxes.add(root, [0.1, 1, 0.1], [0, 0, 0], { color: top }),
    forearm: boxes.add(root, [0.07, 1, 0.07], [0, 0, 0], { color: skin }),
    palm: boxes.add(root, [0.08, 0.07, 0.085], [0, 0, 0], { color: skin }),
  }));
  return { root, torso, chest, arms };
}

const shoulderAt = new THREE.Vector3();
const cuffFrom = new THREE.Vector3();
const cuffTo = new THREE.Vector3();

// Joins each shoulder to wherever the pose has put the elbow and hand.
function placeArms({ torso, arms }) {
  torso.updateMatrix();
  for (const { shoulder, elbow, hand, sleeve, forearm, palm, cuff } of arms) {
    shoulderAt.copy(shoulder).applyMatrix4(torso.matrix);
    span(sleeve, shoulderAt, elbow);
    span(forearm, elbow, hand);
    palm.position.copy(hand);
    if (cuff) span(cuff, cuffFrom.lerpVectors(elbow, hand, 0.68), cuffTo.lerpVectors(elbow, hand, 0.88));
  }
}

// A head on a neck joint, with its face decal just proud of the front.
function head(kit, torso, color, face) {
  const neck = joint(torso, 0, 0.55, 0);
  neck.rotation.order = 'YXZ'; // turn, then nod, then tilt
  kit.boxes.add(neck, [0.25, 0.27, 0.23], [0, 0.135, 0], { color });
  kit.decals.add(neck, [0.25, 0.27, 1], [0, 0.135, 0.117], { cell: face });
  return neck;
}

// The Bombchu Bowling Alley girl from Ocarina of Time, on shift.
function shopGirl(kit, root) {
  const skin = 0xf4e0d2, hair = 0x4346c0;
  const rig = body(kit, root, { skin, tag: 'tagGirl', top: 0xe03c8a, collar: 0xb92a70, pants: 0xeee4c6, placket: false });
  for (const arm of rig.arms) arm.cuff = kit.boxes.add(root, [0.076, 1, 0.076], [0, 0, 0], { color: BLACK });
  rig.neck = head(kit, rig.torso, skin, 'faceGirl');
  // A sleek shoulder-length bob with blunt bangs, its ends turned in at the jaw.
  const lock = (size, at, lean = 0) => {
    kit.boxes.add(rig.neck, size, at, { color: hair }).rotation.z = lean;
  };
  lock([0.31, 0.07, 0.28], [0, 0.29, 0]);
  lock([0.25, 0.03, 0.23], [0, 0.338, -0.005]); // rounds off the crown
  lock([0.31, 0.3, 0.07], [0, 0.145, -0.125]);
  lock([0.25, 0.075, 0.03], [0, 0.238, 0.128]); // bangs
  for (const s of [-1, 1]) {
    lock([0.04, 0.26, 0.19], [s * 0.14, 0.16, -0.015]);
    lock([0.04, 0.09, 0.17], [s * 0.128, 0.001, -0.015], -s * 0.5);
    lock([0.042, 0.23, 0.04], [s * 0.127, 0.15, 0.116]); // side locks
    lock([0.042, 0.08, 0.04], [s * 0.11, 0.012, 0.116], -s * 0.55);
    // Pointed Hylian ears, out through the sides of the bob.
    const ear = joint(rig.neck, s * 0.188, 0.14, 0.025);
    ear.rotation.z = -s * 1.2;
    kit.cones.add(ear, [0.055, 0.11, 0.035], [0, 0, 0], { color: skin });
  }
  return rig;
}

// A toy Bombchu for the counter: a blue and red mouse with a yellow fuse, nose to -x.
function bombchu(kit, root) {
  const blue = 0x2346c8, red = 0xd62b2b, fuse = 0xffd21f;
  const part = (size, at, color) => kit.boxes.add(root, size, at, { color });
  part([0.1, 0.055, 0.07], [0, 0.034, 0], blue);
  part([0.045, 0.042, 0.052], [-0.07, 0.03, 0], blue); // head
  part([0.03, 0.059, 0.074], [0.012, 0.034, 0], red); // band
  part([0.014, 0.016, 0.018], [-0.098, 0.028, 0], red); // nose
  for (const s of [-1, 1]) {
    part([0.012, 0.032, 0.024], [-0.06, 0.063, s * 0.025], red); // ears
    part([0.006, 0.01, 0.01], [-0.094, 0.043, s * 0.015], WHITE); // eyes
    part([0.025, 0.008, 0.015], [-0.03, 0.004, s * 0.028], BLACK); // feet
    part([0.025, 0.008, 0.015], [0.032, 0.004, s * 0.028], BLACK);
  }
  part([0.045, 0.01, 0.01], [0.069, 0.05, 0], fuse).rotation.z = 0.5;
  part([0.01, 0.038, 0.01], [0.09, 0.077, 0], fuse).rotation.z = -0.3;
  part([0.018, 0.018, 0.018], [0.097, 0.103, 0], 0xff8a1f); // spark
}

function cageMan(kit, root) {
  const skin = 0xdca883, hair = 0x2e221b;
  const rig = body(kit, root, { skin, tag: 'tagCage' });
  rig.neck = head(kit, rig.torso, skin, 'faceCage');
  const tuft = (size, at) => kit.boxes.add(rig.neck, size, at, { color: hair });
  // Receding: a high bare forehead, hair on the sides and back.
  tuft([0.19, 0.035, 0.13], [0, 0.285, -0.055]);
  tuft([0.27, 0.22, 0.05], [0, 0.15, -0.12]);
  for (const s of [-1, 1]) tuft([0.025, 0.15, 0.15], [s * 0.133, 0.17, -0.045]);
  kit.boxes.add(rig.neck, [0.045, 0.065, 0.045], [0, 0.125, 0.135], { color: skin }); // nose
  // Rims of the bee cage.
  for (const y of [-0.03, 0.34]) {
    for (let i = 0; i < 12; i += 1) {
      const turn = (i / 12) * Math.PI * 2;
      kit.boxes.add(rig.neck, [0.112, 0.022, 0.018], [0.21 * Math.sin(turn), y, 0.21 * Math.cos(turn)],
        { color: WIRE }).rotation.y = turn;
    }
  }
  for (const turn of [0, Math.PI / 2]) { // crossed struts over the top
    kit.boxes.add(rig.neck, [0.42, 0.012, 0.012], [0, 0.345, 0], { color: WIRE }).rotation.y = turn;
  }
  return rig;
}

function terrier(kit, root) {
  const rig = body(kit, root, { skin: BLACK, tag: 'tagTheo' });
  rig.neck = head(kit, rig.torso, BLACK, 'faceDog');
  kit.boxes.add(rig.neck, [0.15, 0.095, 0.08], [0, 0.072, 0.15], { color: WHITE }); // muzzle
  kit.decals.add(rig.neck, [0.15, 0.095, 1], [0, 0.072, 0.192], { cell: 'muzzle' });
  kit.boxes.add(rig.torso, [0.12, 0.06, 0.1], [0, 0.515, 0.012], { color: WHITE }); // tuxedo throat
  rig.ears = [-1, 1].map((s) => {
    const ear = joint(rig.neck, s * 0.09, 0.265, -0.01);
    ear.rotation.z = -s * 0.22;
    kit.cones.add(ear, [0.13, 0.19, 0.06], [0, 0.085, 0], { color: BLACK });
    kit.cones.add(ear, [0.075, 0.12, 0.02], [0, 0.065, 0.025], { color: 0xc98d8d });
    return ear;
  });
  return rig;
}

// One instanced mesh of lit, coloured shapes.
function shapes(geometry, { parts }) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), parts.length);
  const paint = new THREE.Color();
  parts.forEach(({ color }, i) => mesh.setColorAt(i, paint.set(color)));
  return mesh;
}

// Instanced quads, each showing its own cell of the atlas. With `fading`, each also
// has its own opacity.
function quads({ texture, cells }, names, Material, settings, fading = false) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const rects = new Float32Array(names.flatMap((name) => cells[name]));
  geometry.setAttribute('uvRect', new THREE.InstancedBufferAttribute(rects, 4));
  if (fading) {
    geometry.setAttribute('fade', new THREE.InstancedBufferAttribute(new Float32Array(names.length), 1));
  }
  const material = new Material({ map: texture, ...settings });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec4 uvRect;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * uvRect.zw + uvRect.xy;\n#endif',
    );
    if (!fading) return;
    shader.vertexShader = 'attribute float fade;\nvarying float vFade;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFade = fade;');
    shader.fragmentShader = 'varying float vFade;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.a *= vFade;');
  };
  material.customProgramCacheKey = () => (fading ? 'npc-fading' : 'npc-cell');
  return new THREE.InstancedMesh(geometry, material, names.length);
}

// The wire cage: an open cylinder showing the grid cell of the atlas.
function wireCage({ texture, cells }) {
  const geometry = new THREE.CylinderGeometry(0.21, 0.21, 0.37, 24, 1, true);
  const [u, v, w, h] = cells.cage;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, u + uv.getX(i) * w, v + uv.getY(i) * h);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// A striped yellow and black body with two pale wings, about 4 cm long.
function beeGeometry() {
  const paint = (geometry, color) => {
    const { r, g, b } = new THREE.Color(color);
    const colors = Array.from({ length: geometry.attributes.position.count }, () => [r, g, b]).flat();
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geometry;
  };
  const stripes = [0xffd21f, BLACK, 0xffd21f, BLACK].map((color, i) =>
    paint(new THREE.BoxGeometry(0.022, 0.022, 0.01).translate(0, 0, 0.015 - i * 0.01), color));
  const wings = [-1, 1].map((s) =>
    paint(new THREE.BoxGeometry(0.022, 0.002, 0.014).rotateZ(s * 0.5).translate(s * 0.016, 0.016, 0), 0xdfefff));
  return mergeGeometries([...stripes, ...wings]);
}

// Where bee i is at time t, around the cage's centre: an orbit with a darting wobble,
// always outside the wire and within 0.33 m of the axis.
function beeAt(i, t, out) {
  const turn = t * (1.6 + (i % 4) * 0.45) * (i % 3 ? 1 : -1) + i * 2.39996;
  const radius = 0.275 + 0.04 * Math.sin(t * 5.3 + i * 1.7);
  return out.set(
    radius * Math.sin(turn),
    0.04 + ((i * 7) % BEES) / BEES * 0.26 + 0.06 * Math.sin(t * (3 + (i % 3)) + i),
    radius * Math.cos(turn),
  );
}

// 0 -> 1 -> 0 over `length` seconds, once every `period`.
function pulse(t, period, length) {
  const into = t % period;
  return into < length ? Math.sin((into / length) * Math.PI) : 0;
}

function poseGirl(rig, t) {
  const breath = Math.sin(t * 1.5); // slow and heavy
  // Every nine seconds the head sinks over two and a half, then jerks back up.
  const into = t % 9;
  const nod = into < 5 ? 0 : into < 7.5 ? ((into - 5) / 2.5) ** 2 : into < 7.9 ? 1 - (into - 7.5) / 0.4 : 0;
  rig.torso.rotation.x = 0.43 + 0.022 * breath;
  rig.torso.position.y = 0.93 + 0.008 * breath;
  rig.chest.scale.z = 0.2 + 0.012 * breath;
  rig.neck.rotation.set(-0.36 + 0.03 * breath + 0.3 * nod, 0.04, 0.14 + 0.05 * nod);
  for (const { side, elbow, hand } of rig.arms) {
    elbow.set(side * 0.25, 1.092, 0.46); // resting on the counter's back edge
    hand.set(side * 0.04, 1.09, side > 0 ? 0.462 : 0.4); // one wrist in front of the other
  }
}

function poseCage(rig, t) {
  const shiver = Math.sin(t * 31) * 0.6 + Math.sin(t * 47) * 0.4;
  const panic = 0.6 + 0.4 * Math.sin(t * 1.3); // comes in waves
  rig.torso.rotation.set(-0.05, 0, 0.012 * shiver * panic);
  rig.neck.rotation.set(-0.06 + 0.03 * Math.sin(t * 23), 0.13 * Math.sin(t * 17) * panic, 0.05 * shiver * panic);
  for (const { side, elbow, hand } of rig.arms) {
    const jitter = Math.sin(t * 29 + side) * panic;
    elbow.set(side * 0.37, 1.3 + 0.012 * jitter, 0.04);
    hand.set(side * (0.31 + 0.012 * jitter), 1.6 + 0.022 * Math.sin(t * 37 + side * 2) * panic, 0.09);
  }
}

function poseTheo(rig, t, delta, player) {
  const breath = Math.sin(t * 2.1);
  rig.torso.position.y = 0.93 + 0.007 * breath;
  rig.chest.scale.z = 0.2 + 0.008 * breath;

  // Turn and cock the head towards a nearby player, gliding there and back.
  const dx = player.x - rig.root.position.x, dz = player.z - rig.root.position.z;
  const near = Math.hypot(dx, dz) < HEAD_REACH;
  // Facing is -x, so the cashier's own +x is the store's +z.
  const yaw = near ? THREE.MathUtils.clamp(Math.atan2(dz, -dx), -HEAD_TURN, HEAD_TURN) : 0;
  rig.look = THREE.MathUtils.damp(rig.look ?? 0, yaw, 4, delta);
  rig.cock = THREE.MathUtils.damp(rig.cock ?? 0, near ? 0.17 : 0, 3, delta);
  rig.neck.rotation.set(0.015 * breath, rig.look, rig.cock);

  rig.ears[0].rotation.z = 0.22 + 0.4 * pulse(t, 4.3, 0.22);
  rig.ears[1].rotation.z = -0.22 - 0.4 * pulse(t + 2.1, 6.1, 0.22);
  for (const { side, elbow, hand } of rig.arms) {
    elbow.set(side * 0.27, 1.14 + 0.006 * breath, 0);
    hand.set(side * 0.25, 0.92 + 0.006 * breath, 0.07);
  }
}

function write(mesh, parts) {
  parts.forEach(({ node }, i) => mesh.setMatrixAt(i, node.matrixWorld));
  mesh.instanceMatrix.needsUpdate = true;
}

// Called every frame. `time` is in milliseconds, `delta` in seconds.
export function updateNPCs(time, delta, player) {
  if (!cast) return;
  const t = time / 1000;
  const { girl, cage, theo, kit, meshes, anchor, spot } = cast;
  poseGirl(girl, t);
  poseCage(cage, t);
  poseTheo(theo, t, delta, player);
  for (const rig of [girl, cage, theo]) {
    placeArms(rig);
    rig.root.updateMatrixWorld(true);
  }
  write(meshes.boxes, kit.boxes.parts);
  write(meshes.cones, kit.cones.parts);
  write(meshes.decals, kit.decals.parts);

  // The cage rides the head.
  meshes.wire.matrix.makeTranslation(0, 0.155, 0).premultiply(cage.neck.matrixWorld);
  meshes.wire.matrixWorldNeedsUpdate = true;

  anchor.setFromMatrixPosition(cage.neck.matrixWorld);
  for (let i = 0; i < BEES; i += 1) {
    dummy.position.copy(beeAt(i, t, spot)).add(anchor);
    beeAt(i, t + 0.05, spot).add(anchor);
    dummy.lookAt(spot); // head first
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    meshes.bees.setMatrixAt(i, dummy.matrix);
  }
  meshes.bees.instanceMatrix.needsUpdate = true;

  // Zs drift up from her head, growing and fading, always turned to the player.
  anchor.setFromMatrixPosition(girl.neck.matrixWorld);
  const fade = meshes.zeds.geometry.attributes.fade;
  for (let i = 0; i < ZEDS; i += 1) {
    const age = (t / 4 + i / ZEDS) % 1;
    dummy.position.set(
      anchor.x + 0.04, anchor.y + 0.3 + age * 0.55, anchor.z + 0.08 + age * 0.14 + 0.04 * Math.sin(age * 9));
    dummy.rotation.set(0, Math.atan2(player.x - dummy.position.x, player.z - dummy.position.z), 0);
    dummy.scale.setScalar(0.06 + age * 0.08);
    dummy.updateMatrix();
    meshes.zeds.setMatrixAt(i, dummy.matrix);
    fade.setX(i, Math.sin(age * Math.PI));
  }
  meshes.zeds.instanceMatrix.needsUpdate = true;
  fade.needsUpdate = true;
}

// Stands the three cashiers behind the counter's long leg, facing its customers (-x).
export function buildNPCs({ counter: [front] }) {
  const kit = { boxes: batch(), cones: batch(), decals: batch() };
  const [girl, cage, theo] = [shopGirl, cageMan, terrier].map((make, i) => {
    const root = new THREE.Object3D();
    root.position.set(front.maxX + BEHIND[i], 0, STATION_Z[i] + BESIDE);
    root.rotation.y = -Math.PI / 2;
    return make(kit, root);
  });

  // On the counter between her register and the sign at its end.
  const toy = new THREE.Object3D();
  toy.position.set(front.minX + 0.2, COUNTER_TOP, STATION_Z[0] + 0.3);
  toy.rotation.y = -0.25;
  bombchu(kit, toy);
  toy.updateMatrixWorld(true); // it never moves

  const atlas = npcAtlas();
  const meshes = {
    boxes: shapes(new THREE.BoxGeometry(1, 1, 1), kit.boxes),
    cones: shapes(new THREE.ConeGeometry(0.5, 1, 4), kit.cones),
    // Features only, on a clear ground, so the skin underneath keeps its lighting.
    decals: quads(atlas, kit.decals.parts.map((p) => p.cell), THREE.MeshLambertMaterial, { alphaTest: 0.5 }),
    wire: wireCage(atlas),
    bees: new THREE.InstancedMesh(beeGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), BEES),
    zeds: quads(atlas, Array(ZEDS).fill('zed'), THREE.MeshBasicMaterial,
      { transparent: true, depthWrite: false }, true),
  };
  cast = { girl, cage, theo, kit, meshes, anchor: new THREE.Vector3(), spot: new THREE.Vector3() };
  updateNPCs(0, 0, new THREE.Vector3());

  for (const [name, mesh] of Object.entries(meshes)) {
    mesh.name = `npc-${name}`;
    if (mesh.isInstancedMesh) {
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += 0.6; // room to move without being culled
    }
    scene.add(mesh);
  }
}
