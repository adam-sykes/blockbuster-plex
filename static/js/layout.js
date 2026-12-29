// The store floor plan: where every case, fixture, sign and collision box goes.
// Pure math (y = 0 is the floor, the storefront is at +z, the store runs towards -z).

export const CASE_SCALE = 0.75;
export const SLOT_WIDTH = 0.36;
export const TILT = (10 * Math.PI) / 180; // cases lean back
export const GONDOLA_TIERS = [1.22, 0.7, 0.18]; // shelf surface heights, top first
export const WALL_TIERS = [1.64, 1.07, 0.5];
export const GONDOLA = { depth: 1, height: 1.75, core: 0.4, end: 0.06, ledge: 0.18 };
export const WALL_SHELF_DEPTH = 0.45;
export const AISLE = 2.4;

const TIERS = 3;
const MAX_COLUMNS = 12; // slot columns along one side of a gondola
const MIN_COLUMNS = 3;
const SIDE_MARGIN = 0.08;
const MAX_LENGTH = MAX_COLUMNS * SLOT_WIDTH + 2 * SIDE_MARGIN;
const ENDCAP_COLUMNS = 2;
const ENDCAP_SLOT = 0.42;
const ENDCAP_DEPTH = GONDOLA.end + GONDOLA.ledge;
const CASE_FROM_CENTRE = GONDOLA.core / 2 + 0.16; // gondola centre line to side case
const CASE_LIFT = 0.25; // shelf surface to centre of a leaning, scaled case
const FIRST_ROW_Z = -4.1; // front face of the first row of endcaps
const MAX_Z = 3.5;
const MAX_COPIES = 4;
const CORNER = 0.6; // wall shelf space lost at each corner
const ENTRY = 1.5; // side wall shelving stops this far from the entrance wall
const MIN_HALF_X = 7; // leaves room to walk round the checkout counter
const DOOR = { halfWidth: 1.2, height: 2.5 };
export const APRON = 8; // sidewalk depth outside the storefront
export const LOT = 16; // how far outside the storefront a walker can get
const SPAWN_OUT = 14; // behind the VIP stalls, looking between them at the doors
// Reserved stalls along the front kerb, either side of a clear lane to the doors.
// Distances outwards are from the kerb.
export const VIP = { lane: 1.5, pitch: 2.4, perSide: 3, sign: 0.2, nose: 0.6 };
// The U-shaped checkout counter, front right: a long main run whose customers stand
// on its -x side, and two wings running from its ends towards the right wall. The
// cashiers stand inside the U, which stays open to walkers from the wall side.
const COUNTER = [
  { minX: 3.2, maxX: 3.8, minZ: -2.3, maxZ: 2.8 }, // main run
  { minX: 3.8, maxX: 5.1, minZ: 2.2, maxZ: 2.8 }, // wing nearest the doors
  { minX: 3.8, maxX: 5.1, minZ: -2.3, maxZ: -1.7 }, // back wing
];
// Where each register's monitor stands on the main run, and how it is angled,
// nearest the doors first. The cashiers are placed from these too.
const STATIONS = [1.45, -0.05, -1.55].map((z, i) => ({ x: COUNTER[0].minX + 0.34, z, yaw: [0.2, -0.14, 0.16][i] }));
// The standing gumball machine, between the counter's end and the storefront.
const GUMBALL = { x: 3.43, z: 3.15, half: 0.23 };
// The video drop in the storefront: a solid panel, with a chute `reach` m proud of it.
const DROP_BOX = { x: 4.5, width: 1.2, height: 1.5, reach: 0.14 };
// Streetlamp footprint (half width), and how far the poles stand in from the lot's edge.
const LAMP = { half: 0.18, inset: 0.45 };
// Ceiling TVs hang with their lowest point above the genre signs, so never hide them.
const TV_HEIGHT = 3;
const TV_FROM_BACK_WALL = 1.6;

const newest = (a, b) => (b.added_at ?? 0) - (a.added_at ?? 0);
const byTitle = (a, b) => String(a.title_sort).localeCompare(String(b.title_sort));
const featured = (a, b) => Number(b.is_4k) - Number(a.is_4k)
  || (b.rating ?? -1) - (a.rating ?? -1)
  || (b.year ?? 0) - (a.year ?? 0)
  || newest(a, b);

const genreOf = (movie) => movie.primary_genre || 'Other';
const aabb = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });

// Aisle movies by genre: genres alphabetical with "Other" last, titles A-Z.
function genreGroups(movies) {
  const groups = new Map();
  for (const movie of movies.filter((m) => !m.is_new_release)) {
    const genre = genreOf(movie);
    if (!groups.has(genre)) groups.set(genre, []);
    groups.get(genre).push(movie);
  }
  const last = (genre) => Number(genre === 'Other');
  return [...groups]
    .sort(([a], [b]) => last(a) - last(b) || a.localeCompare(b))
    .map(([genre, list]) => [genre, list.sort(byTitle)]);
}

// The titles for a genre's endcaps, best first, new releases included. They never
// take more than half of its aisle titles, so a small genre's sides are not bare.
function endcapPicks(ranked, slots, aisleCount) {
  let spare = Math.floor(aisleCount / 2);
  const picks = [];
  for (const movie of ranked) {
    if (picks.length === slots) break;
    if (!movie.is_new_release) {
      if (!spare) continue;
      spare -= 1;
    }
    picks.push(movie);
  }
  return picks;
}

// Give each genre the fewest gondolas that hold whatever its endcaps do not, split
// those titles evenly over them, and each gondola's titles over its two sides.
function planGondolas(movies) {
  const capacity = MAX_COLUMNS * TIERS * 2;
  const size = ENDCAP_COLUMNS * TIERS;
  const ranked = new Map(); // genre -> whole catalogue, best first
  for (const movie of [...movies].sort(featured)) {
    if (!ranked.has(genreOf(movie))) ranked.set(genreOf(movie), []);
    ranked.get(genreOf(movie)).push(movie);
  }
  return genreGroups(movies).flatMap(([genre, list]) => {
    let count = 0, picks, sides;
    do { // each gondola brings an endcap, which takes titles off the sides
      count += 1;
      picks = endcapPicks(ranked.get(genre), count * size, list.length);
      const picked = new Set(picks.map((movie) => movie.rating_key));
      sides = list.filter((movie) => !picked.has(movie.rating_key));
    } while (sides.length > count * capacity);
    const each = Math.ceil(sides.length / count);
    return Array.from({ length: count }, (_, i) => {
      const titles = sides.slice(i * each, (i + 1) * each);
      // Whole columns on the first side, unless a short list would leave the other bare.
      const firstSide = titles.length > TIERS
        ? Math.ceil(titles.length / 2 / TIERS) * TIERS : Math.ceil(titles.length / 2);
      const columns = Math.max(MIN_COLUMNS, firstSide / TIERS);
      return { genre, titles, columns, firstSide, stock: picks.slice(i * size, (i + 1) * size) };
    });
  });
}

const wallColumns = (length) => Math.max(0, Math.floor(length / SLOT_WIDTH + 1e-6));

// The left, back and right walls, each read left to right by someone facing it.
// `at(s)` is the point s metres along the run, on the shelf centre line.
function wallRuns({ halfX, minZ, maxZ }) {
  const sideColumns = wallColumns(maxZ - ENTRY - (minZ + CORNER));
  const backColumns = wallColumns(2 * (halfX - CORNER));
  const face = WALL_SHELF_DEPTH / 2;
  return [
    { columns: sideColumns, yaw: Math.PI / 2, at: (s) => [-halfX + face, maxZ - ENTRY - s] },
    { columns: backColumns, yaw: 0, at: (s) => [-halfX + CORNER + s, minZ + face] },
    { columns: sideColumns, yaw: -Math.PI / 2, at: (s) => [halfX - face, minZ + CORNER + s] },
  ];
}

// How many titles the walls hold with every title `copies` cases wide.
const wallCapacity = (runs, copies) =>
  runs.reduce((sum, run) => sum + Math.floor(run.columns / copies) * TIERS, 0);

// Stall centres in rank order: nearest the lane first, alternating left and right.
// A narrow store has room for fewer.
export function vipStalls({ halfX, maxZ }) {
  const perSide = Math.min(VIP.perSide, Math.floor((halfX - VIP.lane) / VIP.pitch));
  return Array.from({ length: perSide * 2 }, (_, i) => ({
    x: (i % 2 ? 1 : -1) * (VIP.lane + (Math.floor(i / 2) + 0.5) * VIP.pitch),
    signZ: maxZ + APRON + VIP.sign,
    noseZ: maxZ + APRON + VIP.nose, // cars park nose to the kerb
  }));
}

export function computeLayout(movies) {
  const index = new Map(movies.map((movie, i) => [movie, i]));
  const plans = planGondolas(movies);
  const releases = movies.filter((m) => m.is_new_release).sort(newest);

  // A grid of gondolas, roughly square on the floor.
  const pitchX = GONDOLA.depth + AISLE;
  const pitchZ = MAX_LENGTH + ENDCAP_DEPTH + AISLE;
  const cols = Math.max(1, Math.min(plans.length, Math.ceil(Math.sqrt(plans.length * pitchZ / pitchX))));
  const rows = Math.ceil(plans.length / cols);
  const gridWidth = plans.length ? cols * pitchX - AISLE : 0;
  const gridDepth = plans.length ? rows * pitchZ - AISLE : 0;

  const room = {
    halfX: Math.max(MIN_HALF_X, gridWidth / 2 + AISLE + WALL_SHELF_DEPTH),
    minZ: Math.min(-6, FIRST_ROW_Z - gridDepth - AISLE - WALL_SHELF_DEPTH),
    maxZ: MAX_Z,
  };
  // Grow the room if the walls cannot hold every new release.
  while (wallCapacity(wallRuns(room), 1) < releases.length) {
    room.halfX += 0.5;
    room.minZ -= 1;
  }

  const placements = []; // { movie, x, y, z, yaw, tilt }
  const signs = []; // { text, style, x, y, z, yaw, width, height }
  const gondolas = []; // { genre, x, frontZ, backZ, box }, box being its footprint
  const place = (movie, x, y, z, yaw) =>
    placements.push({ movie: index.get(movie), x, y: y + CASE_LIFT, z, yaw, tilt: TILT });

  // New releases: newest first, in blocks of side-by-side copies, three titles high.
  const runs = wallRuns(room);
  let copies = MAX_COPIES;
  while (copies > 1 && wallCapacity(runs, copies) < releases.length) copies -= 1;
  // A handful goes in the middle of the back wall, in view from the entrance.
  const backWall = runs[1];
  const spare = Math.floor(backWall.columns / copies) - Math.ceil(releases.length / TIERS);
  const stocked = spare >= 0 ? [{ ...backWall, first: Math.floor(spare / 2) }] : runs;
  let next = 0;
  for (const run of stocked) {
    for (let block = run.first ?? 0; block < Math.floor(run.columns / copies); block += 1) {
      for (let tier = 0; tier < TIERS && next < releases.length; tier += 1, next += 1) {
        for (let copy = 0; copy < copies; copy += 1) {
          const [x, z] = run.at((block * copies + copy + 0.5) * SLOT_WIDTH);
          place(releases[next], x, WALL_TIERS[tier], z, run.yaw);
        }
      }
    }
  }

  // Gondolas and their endcaps.
  plans.forEach(({ genre, titles, columns, firstSide, stock }, i) => {
    const x = (i % cols - (cols - 1) / 2) * pitchX;
    const frontZ = FIRST_ROW_Z - Math.floor(i / cols) * pitchZ - ENDCAP_DEPTH; // of the body
    const backZ = frontZ - (columns * SLOT_WIDTH + 2 * SIDE_MARGIN);
    const box = aabb(x - GONDOLA.depth / 2, x + GONDOLA.depth / 2, backZ - GONDOLA.end, frontZ + ENDCAP_DEPTH);
    gondolas.push({ genre, x, frontZ, backZ, box });

    // Down the right-hand side front to back, then up the left-hand side.
    titles.forEach((movie, n) => {
      const right = n < firstSide;
      const column = Math.floor((right ? n : n - firstSide) / TIERS);
      const along = SIDE_MARGIN + (column + 0.5) * SLOT_WIDTH;
      const tier = (right ? n : n - firstSide) % TIERS;
      place(movie, x + (right ? CASE_FROM_CENTRE : -CASE_FROM_CENTRE), GONDOLA_TIERS[tier],
        right ? frontZ - along : backZ + along, right ? Math.PI / 2 : -Math.PI / 2);
    });

    stock.forEach((movie, n) => {
      place(movie, x + (n % ENDCAP_COLUMNS - (ENDCAP_COLUMNS - 1) / 2) * ENDCAP_SLOT,
        GONDOLA_TIERS[Math.floor(n / ENDCAP_COLUMNS)], frontZ + GONDOLA.end + 0.09, 0);
    });
    if (stock.length) {
      const text = `${stock.every((m) => m.is_4k) ? '4K' : 'TOP'} ${genre.toUpperCase()}`;
      signs.push({ text, style: 'endcap', x, y: 1.88, z: frontZ + GONDOLA.end, yaw: 0, width: 0.98, height: 0.2 });
    }
    for (const [yaw, dz] of [[0, 0.01], [Math.PI, -0.01]]) { // readable from both ends
      signs.push({ text: genre.toUpperCase(), style: 'genre', x, y: 2.3, z: frontZ - 0.3 + dz, yaw, width: 1.7, height: 0.4 });
    }
  });

  // Ceiling TVs as { x, y, z, yaw }, yaw 0 facing the entrance: down the aisles
  // between gondola columns, two facing the counter's customers, and some towards
  // the back wall, in the gaps between its banners.
  const tvs = [];
  const tv = (x, z, yaw = 0) => tvs.push({ x, y: TV_HEIGHT, z, yaw });
  const aisles = cols > 1
    ? Array.from({ length: cols - 1 }, (_, i) => (i + 1 - cols / 2) * pitchX)
    : [-pitchX / 2, pitchX / 2];
  for (let row = 0; row < rows; row += 1) {
    for (const x of aisles) tv(x, FIRST_ROW_Z - row * pitchZ - 1.2);
  }
  for (const z of [-0.8, 1]) tv(4.25, z, -Math.PI / 2);
  const bannerCount = (run) => Math.max(1, Math.round(run.columns * SLOT_WIDTH / 6));
  const span = backWall.columns * SLOT_WIDTH;
  for (let i = 0; i <= bannerCount(backWall); i += 1) {
    const [x, z] = backWall.at(i * span / bannerCount(backWall));
    const limit = room.halfX - 1.5;
    tv(Math.max(-limit, Math.min(limit, x)), z + TV_FROM_BACK_WALL);
  }

  // "NEW RELEASES" banners, evenly spaced and flat against the three walls.
  const back = WALL_SHELF_DEPTH / 2 - 0.07;
  for (const run of runs) {
    const length = run.columns * SLOT_WIDTH;
    const count = bannerCount(run);
    for (let i = 0; i < count; i += 1) {
      const [x, z] = run.at((i + 0.5) * length / count);
      signs.push({
        text: 'NEW RELEASES', style: 'release', y: 2.75, yaw: run.yaw, width: 3.2, height: 0.5,
        x: x - Math.sin(run.yaw) * back, z: z - Math.cos(run.yaw) * back,
      });
    }
  }

  const { halfX, minZ, maxZ } = room;
  const sideShelfEnd = maxZ - ENTRY;
  const wallShelves = [ // left, right, back
    aabb(-halfX, -halfX + WALL_SHELF_DEPTH, minZ, sideShelfEnd),
    aabb(halfX - WALL_SHELF_DEPTH, halfX, minZ, sideShelfEnd),
    aabb(-halfX, halfX, minZ, minZ + WALL_SHELF_DEPTH),
  ];
  const front = maxZ + 0.1; // outer face of the storefront
  const lotZ = maxZ + LOT;
  // `open` is kept up to date by doors.js; the doorway is solid until it is true.
  const door = { ...DOOR, z: maxZ, open: false, collider: aabb(-DOOR.halfWidth, DOOR.halfWidth, maxZ, front) };
  // Streetlamps in the two far corners and midway along the far kerb.
  const lamps = [-halfX + LAMP.inset, 0, halfX - LAMP.inset].map((x) => ({ x, z: lotZ - LAMP.inset }));
  const colliders = [
    // Walls, and the storefront either side of the doorway.
    aabb(-halfX - 1, -halfX, minZ - 1, front),
    aabb(halfX, halfX + 1, minZ - 1, front),
    aabb(-halfX, halfX, minZ - 1, minZ),
    aabb(-halfX, -DOOR.halfWidth, maxZ, front),
    aabb(DOOR.halfWidth, halfX, maxZ, front),
    // Edges of the sidewalk and parking lot.
    aabb(-halfX - 1, -halfX, front, lotZ + 1),
    aabb(halfX, halfX + 1, front, lotZ + 1),
    aabb(-halfX, halfX, lotZ, lotZ + 1),
    ...COUNTER,
    ...lamps.map(({ x, z }) => aabb(x - LAMP.half, x + LAMP.half, z - LAMP.half, z + LAMP.half)),
    aabb(GUMBALL.x - GUMBALL.half, GUMBALL.x + GUMBALL.half, GUMBALL.z - GUMBALL.half, GUMBALL.z + GUMBALL.half),
    // The video drop: its panel, and the chute out on the sidewalk.
    aabb(DROP_BOX.x - DROP_BOX.width / 2, DROP_BOX.x + DROP_BOX.width / 2, maxZ, front + DROP_BOX.reach),
    ...wallShelves,
    ...gondolas.map((g) => g.box), // endcaps included
  ];

  // Start on the sidewalk, facing the doors.
  const spawn = { x: 0, z: maxZ + SPAWN_OUT };
  return { ...room, spawn, placements, gondolas, wallShelves, signs, colliders, sideShelfEnd, door, counter: COUNTER,
    stations: STATIONS, gumball: GUMBALL, dropBox: DROP_BOX, tvs, lamps };
}

// True if a walker of the given radius at (x, z) would overlap a wall or fixture.
export function blocked(layout, x, z, radius = 0.25) {
  const hits = (box) => x > box.minX - radius && x < box.maxX + radius
    && z > box.minZ - radius && z < box.maxZ + radius;
  return layout.colliders.some(hits) || (!layout.door.open && hits(layout.door.collider));
}
