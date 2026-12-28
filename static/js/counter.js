// The front checkout counter, a U: three registers, an impulse rack in the customer face,
// a video returns slot, the usual clutter, and a standing gumball machine beside it.
// All decorative.
//
// Everything stays inside the layout's footprints (its collision boxes). Repeated
// parts are instanced, so all of it is seven draw calls.
import * as THREE from 'three';
import { BLUE, paintedBoxes, scene, YELLOW } from './scene.js';
import { counterAtlas, POPCORN_WRAPS, SNACKS } from './textures.js';

const HEIGHT = 1.05;
const BEIGE = 0xbdb59c;
const SHADE = 0x9a937d;
const DARK = 0x15161c;
const STEEL = 0xb9bec8;
const RED = 0xc22a2a;
const CASE_BLUE = 0x1f52d6;
const UNDER = HEIGHT - 0.06; // underside of the counter top

const FACE_LEFT = -Math.PI / 2; // turns a plane to face the customer (-x)

// Depths into the long leg, from the footprint's customer side. The top keeps the
// full footprint; the fascia and recesses are cut back under it.
const SKIN = 0.035; // face of the fascia
const CORE = 0.24; // back of the recesses
const RETURNS = { minZ: -2.28, maxZ: -0.96 };
const RACK = { minZ: -0.92, maxZ: 2.76, top: 0.74 };
const SLOT = { minZ: -2.06, maxZ: -1.6, y: 0.69, h: 0.055 };

// Three wire shelves, each set further back than the one below.
const SHELVES = [
  { y: 0.09, x: 0.04 },
  { y: 0.36, x: 0.08 },
  { y: 0.57, x: 0.12 },
];

// [w, h, d, x, y, z, colour] from a pair of x, y and z limits.
const span = (x0, x1, y0, y1, z0, z1, color) =>
  [x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, color];

// Maps a point of a fixture at (cx, cz), turned by `yaw`, into the store. Local -x is its front.
function turned(cx, cz, yaw) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return (x, z) => [cx + x * cos + z * sin, cz - x * sin + z * cos];
}

// Boxes placed relative to such a fixture standing on the counter top.
function onTop(at, yaw) {
  return (w, h, d, x, y, z, color) => {
    const [px, pz] = at(x, z);
    return [w, h, d, px, HEIGHT + y, pz, color, yaw];
  };
}

// A wing from the main run towards the wall, with a trim stripe round its outer faces.
// `outer` is the z of the face that looks away from the cashiers.
function wing({ minX, maxX, minZ, maxZ }, face, outer) {
  const inwards = outer === maxZ ? -1 : 1;
  const [z0, z1] = [outer + inwards * 0.01, outer + inwards * 0.04].sort((a, b) => a - b);
  return [
    span(minX, maxX, UNDER, HEIGHT, minZ, maxZ, YELLOW),
    span(minX - 0.04, maxX - 0.04, 0, UNDER, minZ + 0.04, maxZ - 0.04, BLUE),
    span(minX, maxX - 0.02, 0.74, 0.86, minZ + 0.02, maxZ - 0.02, YELLOW),
    span(face, maxX - 0.02, 0.74, 0.86, z0, z1, YELLOW), // carries it over the main run's end
  ];
}

function cabinet(front, frontWing, backWing) {
  const left = front.minX, face = left + SKIN, core = left + CORE;
  const skin = (y0, y1, z0, z1) => span(face, core, y0, y1, z0, z1, BLUE);
  const slotLow = SLOT.y - SLOT.h / 2, slotHigh = SLOT.y + SLOT.h / 2;
  return [
    // Counter top, then the main run's carcass behind the recesses.
    span(front.minX, front.maxX, UNDER, HEIGHT, front.minZ, front.maxZ, YELLOW),
    span(core, front.maxX - 0.04, 0, UNDER, front.minZ + 0.02, front.maxZ - 0.02, BLUE),
    span(left + 0.02, face, 0.94, 0.975, front.minZ + 0.02, front.maxZ - 0.02, YELLOW),
    ...wing(frontWing, face, frontWing.maxZ),
    ...wing(backWing, face, backWing.minZ),
    // Returns end: a fascia with a real opening for the drop box.
    skin(0, slotLow, RETURNS.minZ, RETURNS.maxZ),
    skin(slotHigh, UNDER, RETURNS.minZ, RETURNS.maxZ),
    skin(slotLow, slotHigh, RETURNS.minZ, SLOT.minZ),
    skin(slotLow, slotHigh, SLOT.maxZ, RETURNS.maxZ),
    span(face + 0.012, face + 0.024, slotLow, slotHigh, SLOT.minZ, SLOT.maxZ, DARK), // just inside the mouth
    // Chrome lip under the slot, and the door of the returns bin below.
    span(left + 0.012, face + 0.01, slotLow - 0.022, slotLow, SLOT.minZ - 0.02, SLOT.maxZ + 0.02, STEEL),
    span(face - 0.008, face, 0.14, 0.52, SLOT.minZ, SLOT.maxZ, 0x0d2e8c),
    span(face - 0.018, face - 0.008, 0.45, 0.475,
      (SLOT.minZ + SLOT.maxZ) / 2 - 0.08, (SLOT.minZ + SLOT.maxZ) / 2 + 0.08, STEEL),
    // Frame, floor and back of the rack recess.
    skin(RACK.top, UNDER, RACK.minZ, RACK.maxZ),
    skin(0, UNDER, RETURNS.maxZ, RACK.minZ),
    skin(0, UNDER, RACK.maxZ, front.maxZ - 0.02),
    span(face + 0.03, core, 0, 0.07, RACK.minZ, RACK.maxZ, DARK),
    span(core - 0.006, core, 0.07, RACK.top, RACK.minZ, RACK.maxZ, 0x2b3350),
  ];
}

function rack(left) {
  return SHELVES.flatMap(({ y, x }) => [
    span(left + x, left + CORE, y - 0.012, y, RACK.minZ, RACK.maxZ, STEEL),
    // Front rail and its uprights.
    span(left + x, left + x + 0.008, y + 0.035, y + 0.043, RACK.minZ, RACK.maxZ, STEEL),
    ...Array.from({ length: 16 }, (_, i) => {
      const z = RACK.minZ + i * (RACK.maxZ - RACK.minZ - 0.008) / 15;
      return span(left + x, left + x + 0.008, y, y + 0.043, z, z + 0.008, STEEL);
    }),
  ]);
}

// Monitor on a cash drawer, keyboard in front. Returns its boxes and screen.
function register(x, z, yaw) {
  const at = turned(x, z, yaw);
  const box = onTop(at, yaw);
  const keys = [];
  for (let row = 0; row < 3; row += 1) {
    for (let key = 0; key < 7; key += 1) {
      keys.push(box(0.022, 0.012, 0.032, -0.262 + row * 0.03, 0.033, -0.12 + key * 0.04,
        row === 0 && key === 6 ? RED : 0xe6dfc8));
    }
  }
  const boxes = [
    // Cash drawer: cabinet, drawer front, finger slot and lock.
    box(0.34, 0.09, 0.42, 0.02, 0.045, 0, SHADE),
    box(0.012, 0.07, 0.39, -0.155, 0.045, 0, BEIGE),
    box(0.006, 0.012, 0.16, -0.163, 0.058, 0, DARK),
    box(0.008, 0.022, 0.022, -0.163, 0.03, 0.14, STEEL),
    // CRT: foot, neck, bezel, tube and its narrower back.
    box(0.2, 0.025, 0.24, 0.02, 0.1025, 0, SHADE),
    box(0.12, 0.04, 0.14, 0.03, 0.135, 0, BEIGE),
    box(0.05, 0.36, 0.44, -0.11, 0.335, 0, BEIGE),
    box(0.2, 0.32, 0.38, 0.01, 0.335, 0, BEIGE),
    box(0.1, 0.24, 0.28, 0.16, 0.325, 0, SHADE),
    box(0.008, 0.012, 0.012, -0.137, 0.172, 0.17, 0x39ff6a), // power lamp
    // Keyboard.
    box(0.13, 0.03, 0.34, -0.232, 0.015, 0, BEIGE),
    ...keys,
  ];
  const [px, pz] = at(-0.137, 0);
  const screen = { cell: 'screen', width: 0.37, height: 0.29, x: px, y: HEIGHT + 0.335, z: pz, yaw: FACE_LEFT + yaw };
  return { boxes, screen };
}

// A gun scanner resting in a cradle on a heavy stand.
function scanner(x, z) {
  const box = onTop(turned(x, z, 0), 0);
  return [
    box(0.16, 0.025, 0.16, 0, 0.0125, 0, DARK),
    box(0.04, 0.18, 0.04, 0, 0.11, 0, DARK),
    box(0.08, 0.03, 0.08, -0.01, 0.2, 0, DARK),
    box(0.19, 0.09, 0.09, -0.035, 0.255, 0, BEIGE), // head
    box(0.025, 0.07, 0.075, -0.138, 0.255, 0, DARK),
    box(0.006, 0.012, 0.055, -0.153, 0.255, 0, 0xff2a2a), // scan line
    box(0.045, 0.11, 0.05, 0.04, 0.165, 0, SHADE), // grip
  ];
}

// A board on two feet, facing -x before turning, with an atlas card on its front.
function sign(cell, x, z, yaw, width, height, lift) {
  const at = turned(x, z, yaw);
  const box = onTop(at, yaw);
  const [px, pz] = at(-0.012, 0);
  return {
    boxes: [
      box(0.02, height + 0.016, width + 0.016, 0, lift + height / 2, 0, YELLOW),
      ...[-1, 1].flatMap((s) => [
        box(0.016, lift, 0.016, 0, lift / 2, s * width * 0.35, STEEL),
        box(0.07, 0.01, 0.04, 0, 0.005, s * width * 0.35, DARK),
      ]),
    ],
    card: { cell, width, height, x: px, y: HEIGHT + lift + height / 2, z: pz, yaw: FACE_LEFT + yaw },
  };
}

// Empty blue cases, stacked a little untidily, each with a label on its spine.
function stack(x, z, count) {
  return Array.from({ length: count }, (_, i) => {
    const yaw = ((i * 7) % 5 - 2) * 0.07;
    const box = onTop(turned(x, z, yaw), yaw);
    const y = 0.018 + i * 0.036;
    return [box(0.13, 0.033, 0.19, 0, y, 0, CASE_BLUE), box(0.004, 0.018, 0.13, -0.066, y, 0, YELLOW)];
  }).flat();
}

// A standing gumball machine, about 1.65 m: a red and blue pedestal under a clear
// cylinder with a spiral chute. Returns its boxes, cylinders, balls and glass.
function gumballMachine({ x, z }) {
  // [radius, bottom, top, colour], all on the machine's axis.
  const cylinders = [
    [0.22, 0, 0.06, CASE_BLUE], // foot
    [0.15, 0.06, 0.1, RED],
    [0.065, 0.1, 0.62, RED], // post
    [0.095, 0.3, 0.38, CASE_BLUE],
    [0.2, 0.62, 0.68, CASE_BLUE],
    [0.165, 0.68, 0.84, RED], // coin head
    [0.21, 0.84, 0.88, CASE_BLUE],
    [0.012, 0.88, 1.52, STEEL], // the chute's axle
    [0.215, 1.52, 1.57, RED], // lid
    [0.12, 1.57, 1.61, CASE_BLUE],
    [0.035, 1.61, 1.65, STEEL],
  ].map(([r, y0, y1, color]) => [r, y1 - y0, x, (y0 + y1) / 2, z, color]);
  const boxes = [
    // Coin mechanism and delivery flap, facing the doorway side (-x).
    [0.02, 0.09, 0.09, x - 0.168, 0.77, z, STEEL],
    [0.012, 0.045, 0.012, x - 0.183, 0.775, z, DARK],
    [0.016, 0.04, 0.07, x - 0.168, 0.705, z, DARK],
  ];
  const colours = [0xff3b3b, 0xffd21f, 0x2fd06a, 0x3aa0ff, 0xff7ad1, 0xffffff];
  const balls = [];
  const ball = (r, y, turn) => balls.push([0.027, x + r * Math.cos(turn), y, z + r * Math.sin(turn),
    colours[(balls.length * 5) % colours.length]]);
  // A bed of gumballs in the bottom of the cylinder, in rings.
  for (let layer = 0; layer < 3; layer += 1) {
    for (const [r, count] of [[0.152, 18], [0.098, 11], [0.044, 5]]) {
      for (let i = 0; i < count; i += 1) ball(r, 0.907 + layer * 0.046, (i + layer / 2) * 2 * Math.PI / count);
    }
  }
  // The spiral track, three turns from the lid down to the bed, with balls rolling on it.
  const steps = 96, turns = 3;
  for (let i = 0; i <= steps; i += 1) {
    const turn = i / steps * turns * 2 * Math.PI;
    const y = 1.47 - i / steps * 0.42;
    boxes.push([0.07, 0.012, 0.034, x + 0.128 * Math.cos(turn), y, z + 0.128 * Math.sin(turn), YELLOW, -turn]);
    if (i % 8 === 4) ball(0.135, y + 0.033, turn);
  }
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.64, 24, 1, true),
    // No depth writes, so it never hides the chute and gumballs inside.
    new THREE.MeshBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.16, depthWrite: false }));
  glass.position.set(x, 1.2, z);
  scene.add(glass);
  return { boxes, cylinders, balls, glass };
}

// Snack cartons and popcorn tubs on the rack, plus the popcorn heaped in each tub.
function stock(left) {
  const cartons = [], tubs = [], kernels = [];
  const row = (count, place) => {
    const gap = (RACK.maxZ - RACK.minZ) / count;
    for (let i = 0; i < count; i += 1) place(i, RACK.minZ + (i + 0.5) * gap);
  };
  row(21, (i, z) => {
    const x = left + 0.125, y = SHELVES[0].y;
    tubs.push({ cell: `popcorn${i % POPCORN_WRAPS}`, x, y: y + 0.095, z, yaw: i * 0.4 });
    for (let k = 0; k < 9; k += 1) {
      const turn = k * 2.39996, reach = 0.048 * Math.sqrt(k / 9);
      kernels.push([0.022, x + reach * Math.cos(turn), y + 0.19 + (k % 3) * 0.007, z + reach * Math.sin(turn),
        k % 3 ? 0xfff1b8 : 0xffd766]);
    }
  });
  const rows = [
    { tier: 1, count: 32, width: 0.095, heights: [0.17, 0.155, 0.18] },
    { tier: 2, count: 29, width: 0.11, heights: [0.12, 0.105, 0.135] },
  ];
  for (const { tier, count, width, heights } of rows) {
    const { y, x } = SHELVES[tier];
    row(count, (i, z) => {
      const h = heights[i % heights.length];
      cartons.push({
        cell: `snack${(i * 3 + tier) % SNACKS}`, x: left + x + 0.045, y: y + h / 2, z,
        w: 0.06, h, d: width, yaw: ((i % 3) - 1) * 0.08,
      });
    });
  }
  return { cartons, tubs, kernels };
}

// One instanced mesh showing a different part of the atlas on each instance.
function atlasMesh(geometry, Material, { texture, cells }, items, sizeOf) {
  const material = new Material({ map: texture });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec4 uvRect;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = uv * uvRect.zw + uvRect.xy;\n#endif',
    );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const rects = new Float32Array(items.length * 4);
  const dummy = new THREE.Object3D();
  items.forEach((item, i) => {
    dummy.position.set(item.x, item.y, item.z);
    dummy.rotation.set(0, item.yaw, 0);
    dummy.scale.set(...sizeOf(item));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    rects.set(cells[item.cell], i * 4);
  });
  geometry.setAttribute('uvRect', new THREE.InstancedBufferAttribute(rects, 4));
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// Plain coloured shapes, one draw call. Each item is [...scale, x, y, z, colour].
function shapeMesh(geometry, list) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), list.length);
  const matrix = new THREE.Matrix4();
  const paint = new THREE.Color();
  list.forEach(([sx, sy, sz, x, y, z, color], i) => {
    mesh.setMatrixAt(i, matrix.makeScale(sx, sy, sz).setPosition(x, y, z));
    mesh.setColorAt(i, paint.set(color));
  });
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// Builds the counter and gumball machine on the layout's footprints.
// Returns the meshes that block picking.
export function buildCounter({ counter, stations, gumball }) {
  const [front, frontWing, backWing] = counter;
  const left = front.minX;
  const registers = stations.map(({ x, z, yaw }) => register(x, z, yaw));
  const wingZ = ({ minZ, maxZ }) => (minZ + maxZ) / 2;
  const signs = [
    sign('rewind', left + 0.09, stations[0].z - 0.52, 0, 0.28, 0.14, 0.05),
    sign('nextRegister', left + 0.09, stations[1].z - 0.52, 0, 0.34, 0.12, 0.12),
    sign('nextRegister', frontWing.maxX - 0.65, wingZ(frontWing), Math.PI / 2, 0.4, 0.14, 0.16), // faces the doors
  ];
  const machine = gumballMachine(gumball);
  const { cartons, tubs, kernels } = stock(left);

  const body = paintedBoxes([
    ...cabinet(front, frontWing, backWing),
    ...rack(left),
    ...registers.flatMap((r) => r.boxes),
    ...stations.flatMap(({ z }) => scanner(left + 0.42, z - 0.36)),
    ...signs.flatMap((s) => s.boxes),
    // Returned cases waiting on the back wing.
    ...[5, 3, 4].flatMap((count, i) => stack(backWing.maxX - 0.17 - i * 0.22, wingZ(backWing) - i * 0.02, count)),
    ...[4, 3, 5].flatMap((count, i) => stack(left + 0.47, stations[i].z + [0.34, 0.42, 0.44][i], count)),
    ...machine.boxes,
  ]);

  const atlas = counterAtlas();
  const label = {
    cell: 'returns', width: 0.54, height: 0.11, x: left + SKIN - 0.002, y: 0.83,
    z: (SLOT.minZ + SLOT.maxZ) / 2, yaw: FACE_LEFT,
  };
  // Screens, sign cards and the returns label: unlit, so the screens glow.
  const cards = atlasMesh(new THREE.PlaneGeometry(1, 1), THREE.MeshBasicMaterial, atlas,
    [...registers.map((r) => r.screen), ...signs.map((s) => s.card), label],
    ({ width, height }) => [width, height, 1]);
  const snacks = atlasMesh(new THREE.BoxGeometry(1, 1, 1), THREE.MeshLambertMaterial, atlas, cartons,
    ({ w, h, d }) => [w, h, d]);
  const popcorn = atlasMesh(new THREE.CylinderGeometry(0.068, 0.052, 0.19, 12, 1, true),
    THREE.MeshLambertMaterial, atlas, tubs, () => [1, 1, 1]);
  const balls = shapeMesh(new THREE.IcosahedronGeometry(1, 0),
    [...machine.balls, ...kernels].map(([r, ...rest]) => [r, r, r, ...rest]));
  const cylinders = shapeMesh(new THREE.CylinderGeometry(1, 1, 1, 16),
    machine.cylinders.map(([r, h, ...rest]) => [r, h, r, ...rest]));

  return [body, cards, snacks, popcorn, balls, cylinders, machine.glass];
}
