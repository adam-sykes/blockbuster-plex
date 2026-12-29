// The store directory: a top-down floorplan drawn on a 2D canvas from the layout,
// with the visitor and the other shoppers on it. North is the back wall, so the
// entrance is at the bottom. It only draws while it is open.
import * as THREE from 'three';
import { getShoppers } from './multiplayer.js';
import { camera } from './scene.js';
import { $ } from './ui.js';

const MARGIN = 6; // CSS px round the plan
const OUTSIDE = 26; // strip below the storefront, where anyone outside is pinned
const FONT_SIZES = [12, 11, 10, 9, 8];
const NAME_LENGTH = 12;
const YELLOW = '#ffcc00';
const NAVY = '#0a2472';

let layout = null;
let frame = null; // the pending animation frame, while open
let drawn = ''; // canvas size the floorplan was drawn for
let view = null; // { width, height, dpr, scale, x(), y() }
let genreBoxes = []; // screen rects taken by genre labels
const plan = document.createElement('canvas'); // the parts that do not move
const forward = new THREE.Vector3();

export const isDirectoryOpen = () => !$('directory').hidden;

export function setDirectoryLayout(roomLayout) {
  layout = roomLayout;
  drawn = '';
}

export function openDirectory() {
  if (!layout || isDirectoryOpen()) return;
  $('directory').hidden = false;
  draw();
}

export function closeDirectory() {
  cancelAnimationFrame(frame);
  frame = null;
  $('directory').hidden = true;
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// Whether `box` would hide more than half of `other`.
const hides = (box, other) => Math.max(0, Math.min(box.x + box.w, other.x + other.w) - Math.max(box.x, other.x))
  * Math.max(0, Math.min(box.y + box.h, other.y + other.h) - Math.max(box.y, other.y)) > other.w * other.h / 2;

function fit(width, height, dpr) {
  const { halfX, minZ, maxZ } = layout;
  const scale = Math.max(0, Math.min((width - 2 * MARGIN) / (2 * halfX),
    (height - 2 * MARGIN - OUTSIDE) / (maxZ - minZ)));
  const left = (width - 2 * halfX * scale) / 2;
  const top = (height - (maxZ - minZ) * scale - OUTSIDE) / 2;
  return {
    width, height, dpr, scale,
    x: (worldX) => left + (worldX + halfX) * scale,
    y: (worldZ) => top + (worldZ - minZ) * scale,
  };
}

// A layout footprint as [x, y, width, height] on screen.
const rect = ({ minX, maxX, minZ, maxZ }) =>
  [view.x(minX), view.y(minZ), (maxX - minX) * view.scale, (maxZ - minZ) * view.scale];

// Neighbouring gondolas of one genre in the same row, so that they share a label.
function genreRuns() {
  const runs = [];
  for (const { genre, frontZ, box } of layout.gondolas) {
    const run = runs.at(-1);
    if (run && run.genre === genre && run.frontZ === frontZ) {
      run.maxX = box.maxX;
      run.minZ = Math.min(run.minZ, box.minZ);
    } else {
      runs.push({ genre, frontZ, ...box });
    }
  }
  return runs;
}

// Ways to set a label by its run, best first: on it, just below, above, alongside
// (turned), or a line further off.
function positions(run, size, length) {
  const [x, y, w, h] = rect(run);
  const cx = x + w / 2, cy = y + h / 2, tall = size + 2; // a pill that just clears the capitals
  const flat = (middle, centre = cx) => ({ turned: false, cx: centre, cy: middle,
    box: { x: centre - length / 2, y: middle - tall / 2, w: length, h: tall } });
  const turned = (middle) => ({ turned: true, cx: middle, cy, box: { x: middle - tall / 2, y: cy - length / 2, w: tall, h: length } });
  const on = (spot) => ({ ...spot, on: true });
  return [
    on(flat(cy)),
    on(turned(cx)),
    flat(y + h + 1 + tall / 2),
    flat(y - 1 - tall / 2),
    turned(x + w + 0.5 + tall / 2),
    turned(x - 0.5 - tall / 2),
    flat(y + h + 2 + tall * 1.5),
    flat(y - 2 - tall * 1.5),
    // Off centre: flush with either end of the run.
    ...[cy, y + h + 1 + tall / 2, y - 1 - tall / 2].flatMap((middle) =>
      [flat(middle, x + length / 2), flat(middle, x + w - length / 2)]),
  ];
}

// The largest way to write a genre by its run, with the first of `texts` that fits.
// It covers no other label, other genre's fixture, or most of any gondola.
function placeLabel(ctx, run, fixtures, texts) {
  const [left, top, width, height] = rect({ minX: -layout.halfX, maxX: layout.halfX, minZ: layout.minZ, maxZ: layout.maxZ });
  const inside = (box) => box.x >= left && box.x + box.w <= left + width && box.y >= top && box.y + box.h <= top + height;
  const [x, y, w, h] = rect(run);
  const own = { x, y, w, h };
  let last = null;
  // A smaller label on the run beats a larger one beside it.
  for (const [text, onRun] of texts.flatMap((t) => [[t, true], [t, false]])) {
    for (const size of FONT_SIZES) {
      ctx.font = `800 ${size}px system-ui, sans-serif`;
      const length = ctx.measureText(text).width + 4;
      for (const spot of positions(run, size, length).filter((s) => Boolean(s.on) === onRun)) {
        last = { text, size, ...spot };
        if (inside(spot.box) && !genreBoxes.some((other) => overlaps(spot.box, other))
          && !fixtures.some((other) => overlaps(spot.box, other)
            && (!overlaps(other, own) || hides(spot.box, other)))) return last;
      }
    }
  }
  return { ...last, crowded: true }; // nowhere is clear: better crowded than unnamed
}

// Labels for every run. Where a long name would squeeze out a neighbour, the single
// gondolas go by three letters, and failing that everything does.
function placeLabels(ctx, runs) {
  const fixtures = [...layout.gondolas.map((g) => g.box), ...layout.counter, ...layout.wallShelves].map((box) => {
    const [x, y, w, h] = rect(box);
    return { x, y, w, h };
  });
  // Narrowest first: a short run has the fewest places its label can go.
  const ordered = [...runs].sort((a, b) => (a.maxX - a.minX) - (b.maxX - b.minX));
  const single = (run) => run.maxX - run.minX <= layout.gondolas[0].box.maxX - layout.gondolas[0].box.minX;
  let labels = [];
  for (const short of [() => false, single, () => true]) {
    genreBoxes = [];
    labels = ordered.map((run) => {
      const name = run.genre.toUpperCase();
      const label = placeLabel(ctx, run, fixtures, short(run) ? [name.slice(0, 3)] : [name, name.slice(0, 3)]);
      genreBoxes.push(label.box);
      return label;
    });
    if (!labels.some((label) => label.crowded)) break;
  }
  return labels;
}

function drawLabel(ctx, { text, size, turned, cx, cy, box }) {
  ctx.fillStyle = 'rgba(6, 16, 46, .88)';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.save();
  ctx.translate(cx, cy);
  if (turned) ctx.rotate(-Math.PI / 2);
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
}

function drawPlan() {
  const { width, height, dpr } = view;
  plan.width = Math.round(width * dpr);
  plan.height = Math.round(height * dpr);
  const ctx = plan.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const { halfX, minZ, maxZ, door } = layout;
  const room = rect({ minX: -halfX, maxX: halfX, minZ, maxZ });
  const [left, top, w, h] = room;
  const front = top + h;

  ctx.fillStyle = 'rgba(13, 34, 96, .85)';
  ctx.fillRect(...room);
  ctx.fillStyle = 'rgba(255, 255, 255, .07)';
  ctx.fillRect(left, front, w, OUTSIDE);

  ctx.fillStyle = YELLOW; // the New Releases walls
  for (const shelf of layout.wallShelves) {
    const [x, y, sw, sh] = rect(shelf);
    ctx.fillRect(x, y, Math.max(sw, 3), Math.max(sh, 3));
  }

  const runs = genreRuns();
  ctx.fillStyle = 'rgba(77, 124, 255, .22)';
  for (const run of runs) ctx.fillRect(...rect(run));
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#ffe680';
  ctx.fillStyle = '#2f58c9';
  for (const { box } of layout.gondolas) {
    ctx.fillRect(...rect(box));
    ctx.strokeRect(...rect(box));
  }

  ctx.fillStyle = '#e0473d'; // checkout
  for (const box of layout.counter) ctx.fillRect(...rect(box));

  // Walls, open at the doorway.
  const doorLeft = view.x(-door.halfWidth), doorRight = view.x(door.halfWidth);
  ctx.strokeStyle = '#9fb4ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(doorLeft, front);
  ctx.lineTo(left, front);
  ctx.lineTo(left, top);
  ctx.lineTo(left + w, top);
  ctx.lineTo(left + w, front);
  ctx.lineTo(doorRight, front);
  ctx.stroke();
  ctx.strokeStyle = '#8ff0ff'; // the two door leaves
  ctx.lineWidth = 4;
  ctx.setLineDash([(doorRight - doorLeft) / 2 - 2, 4]);
  ctx.beginPath();
  ctx.moveTo(doorLeft, front);
  ctx.lineTo(doorRight, front);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#9fb4ff';
  ctx.font = '700 9px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('ENTRANCE', doorLeft - 4, front + 9); // clear of anyone pinned at the doors
  ctx.textAlign = 'center';

  for (const label of placeLabels(ctx, runs)) drawLabel(ctx, label);
}

// Screen position of a walker. Anyone outside is pinned in the strip below the doors.
function locate(worldX, worldZ) {
  const { halfX, minZ, maxZ } = layout;
  const x = view.x(Math.max(-halfX, Math.min(halfX, worldX)));
  return worldZ > maxZ
    ? { x, y: view.y(maxZ) + OUTSIDE - 9, outside: true }
    : { x, y: view.y(Math.max(minZ, worldZ)), outside: false };
}

function drawShoppers(ctx, you) {
  const shoppers = getShoppers().map((shopper) => ({ ...shopper, at: locate(shopper.x, shopper.z) }));
  const taken = [...genreBoxes, { x: you.x - 8, y: you.y - 8, w: 16, h: 16 },
    ...shoppers.map(({ at }) => ({ x: at.x - 5, y: at.y - 5, w: 10, h: 10 }))];
  for (const { at, color } of shoppers) {
    const paint = `#${color.toString(16).padStart(6, '0')}`;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 5, 0, 2 * Math.PI);
    ctx.fillStyle = at.outside ? NAVY : paint;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = at.outside ? paint : '#fff';
    ctx.stroke();
  }
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { at, name } of shoppers) {
    const text = name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH - 1)}\u2026` : name;
    const w = ctx.measureText(text).width + 6, h = 13;
    // Right, left, above or below the dot: wherever there is space, or not at all.
    const box = [[8, -h / 2], [-8 - w, -h / 2], [-w / 2, -8 - h], [-w / 2, 8]]
      .map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy, w, h }))
      .find((b) => b.x >= 0 && b.x + b.w <= view.width && b.y >= 0 && b.y + b.h <= view.height
        && !taken.some((other) => overlaps(b, other)));
    if (!box) continue;
    taken.push(box);
    ctx.fillStyle = 'rgba(10, 36, 114, .92)';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = YELLOW;
    ctx.fillText(text, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
  }
}

// An arrow for the visitor, with a cone as wide as the camera sees.
function drawYou(ctx, { x, y, outside }) {
  camera.getWorldDirection(forward);
  const angle = Math.atan2(forward.z, forward.x); // map x and y run with world x and z
  const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
  const reach = Math.max(26, Math.min(60, 5 * view.scale));
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, reach, angle - half, angle + half);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 204, 0, .35)';
  ctx.fill();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-7, 7);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-7, -7);
  ctx.closePath();
  ctx.lineWidth = 3;
  ctx.strokeStyle = outside ? '#fff' : NAVY;
  ctx.stroke();
  ctx.fillStyle = outside ? NAVY : '#fff'; // hollow while outside
  ctx.fill();
  ctx.restore();
}

function draw() {
  frame = requestAnimationFrame(draw);
  const canvas = $('directory-map');
  const { clientWidth: width, clientHeight: height } = canvas;
  const dpr = window.devicePixelRatio || 1;
  const size = `${width} ${height} ${dpr}`;
  if (size !== drawn) { // first showing, or the window turned or changed size
    drawn = size;
    view = fit(width, height, dpr);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    drawPlan();
  }
  if (!canvas.width || !canvas.height) return;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(plan, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const you = locate(camera.position.x, camera.position.z);
  drawShoppers(ctx, you);
  drawYou(ctx, you);
}
