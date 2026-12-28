// Where the shelves go and how big the room must be, for any number of movies.
export const ROWS = [2.05, 1.3, 0.55]; // board heights, top row first
export const SLOT_WIDTH = 0.63;
const FIRST_SHELF_Z = -3;
const AISLE = 2.4; // distance between shelf rows

export function computeLayout(count) {
  // Widen the shelves as the library grows so the room stays roughly square.
  const columns = Math.min(60, Math.max(10, Math.ceil(Math.sqrt(1.27 * count))));
  const perShelf = columns * ROWS.length;
  const shelves = Math.max(1, Math.ceil(count / perShelf));
  const shelfZ = Array.from({ length: shelves }, (_, i) => FIRST_SHELF_Z - i * AISLE);
  const width = columns * SLOT_WIDTH + 0.3;
  return {
    columns,
    perShelf,
    shelfZ,
    width,
    halfX: Math.max(6, width / 2 + 2.4),
    minZ: Math.min(-6, shelfZ[shelves - 1] - 3),
    maxZ: 6,
  };
}

export function casePosition(layout, index) {
  const slot = index % layout.perShelf;
  const column = slot % layout.columns;
  return {
    x: (column - (layout.columns - 1) / 2) * SLOT_WIDTH,
    y: ROWS[Math.floor(slot / layout.columns)] + 0.36,
    z: layout.shelfZ[Math.floor(index / layout.perShelf)] + 0.05,
  };
}

// True if a walker at (x, z) would be inside a shelf.
export function blocked(layout, x, z) {
  return Math.abs(x) < layout.width / 2 + 0.4
    && layout.shelfZ.some((shelf) => z < shelf + 0.7 && z > shelf - 0.6);
}
