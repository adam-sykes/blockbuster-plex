// Procedural canvas textures for the building and the street.
import * as THREE from 'three';

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function tiled(size, anisotropy, draw) {
  const texture = canvasTexture(size, size, draw);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

// A fixed sequence, so the store looks the same on every visit.
function random(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

// Single-pixel flecks have no features that line up across the tile edges.
function speckle(ctx, size, base, flecks, seed) {
  const next = random(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const roll = Math.floor(next() * flecks.length * 2.5);
      if (roll >= flecks.length) continue;
      ctx.fillStyle = flecks[roll];
      ctx.fillRect(x, y, 2, 2);
    }
  }
}

export const carpetTexture = (anisotropy) => tiled(512, anisotropy, (ctx) => {
  speckle(ctx, 512, '#46577a', ['#2f3d5c', '#5d7096', '#38486a', '#8b96ad', '#27324d'], 7);
});

export const asphaltTexture = (anisotropy) => tiled(256, anisotropy, (ctx) => {
  speckle(ctx, 256, '#23252d', ['#191b22', '#2e313a', '#3a3d46'], 11);
});

export const sidewalkTexture = (anisotropy) => tiled(256, anisotropy, (ctx) => {
  speckle(ctx, 256, '#8b8a86', ['#7b7a77', '#999893', '#a5a39d'], 13);
  ctx.strokeStyle = '#55544f';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, 256, 256);
});

// 2.4 m square: sixteen 0.6 m ceiling tiles, two of them a fluorescent panel.
export const ceilingTexture = (anisotropy) => tiled(512, anisotropy, (ctx) => {
  speckle(ctx, 512, '#cfd0cb', ['#c2c3be', '#d9dad5'], 17);
  ctx.strokeStyle = '#8d8f8c';
  ctx.lineWidth = 5;
  for (let i = 0; i <= 4; i += 1) {
    ctx.strokeRect(i * 128, 0, 0.01, 512);
    ctx.strokeRect(0, i * 128, 512, 0.01);
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(134, 134, 244, 116);
  ctx.strokeStyle = '#aeb4b8';
  ctx.strokeRect(134, 134, 244, 116);
});

// Twilight, wrapped round the whole scene: stars overhead, a warm glow on the horizon.
export function skyTexture() {
  const texture = canvasTexture(1024, 512, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    for (const [stop, color] of [[0, '#050817'], [0.3, '#101a45'], [0.45, '#3b2f66'], [0.5, '#a4586a'], [0.53, '#131528']]) {
      sky.addColorStop(stop, color);
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1024, 512);
    const next = random(23);
    ctx.fillStyle = '#cfd8ff';
    for (let i = 0; i < 220; i += 1) ctx.fillRect(next() * 1024, next() * 200, 1.5, 1.5);
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

const SNACK_ART = [ // name, background, lettering
  ['CHOCO\nDROPS', '#6b2d1a', '#ffd86b'],
  ['SOUR\nWORMS', '#2bb24c', '#fff200'],
  ['GUMMY\nBEARS', '#e23b7a', '#ffffff'],
  ['MALT\nBALLS', '#f2a900', '#4a1d00'],
  ['FRUIT\nCHEWS', '#7b3fd1', '#ffe95c'],
  ['CARAMEL\nBITES', '#1668c7', '#ffffff'],
  ['RED\nROPES', '#d6252b', '#ffffff'],
  ['MINT\nPATTIES', '#0c8f86', '#e9fffb'],
];
export const SNACKS = SNACK_ART.length;
export const POPCORN_WRAPS = 2;

function card(ctx, w, h, lines, background, color, size) {
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${size}px system-ui, sans-serif`;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.1, w - 28));
}

// A point-of-sale screen, frozen mid-checkout.
function posScreen(ctx) {
  ctx.fillStyle = '#05208a';
  ctx.fillRect(0, 0, 320, 256);
  ctx.fillStyle = '#ffcc00';
  ctx.fillRect(8, 8, 304, 40);
  ctx.fillStyle = '#05208a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 28px system-ui, sans-serif';
  ctx.fillText('BLOCKBUSTER', 160, 29);
  ctx.textAlign = 'left';
  ctx.font = 'bold 19px monospace';
  [['#ffffff', 'MEMBER  #0042-1987'], ['#7dffb0', 'NEW RELEASE   3.99'], ['#7dffb0', 'FAVORITE      1.99'],
    ['#7dffb0', 'POPCORN       1.49']].forEach(([color, line], i) => {
    ctx.fillStyle = color;
    ctx.fillText(line, 18, 76 + i * 28);
  });
  ctx.fillStyle = '#ffcc00';
  ctx.fillRect(18, 184, 284, 3);
  ctx.font = 'bold 24px monospace';
  ctx.fillText('TOTAL     $7.47', 18, 207);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px monospace';
  ctx.fillText('DUE BACK: 2 NIGHTS_', 18, 238);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)'; // scan lines
  for (let y = 0; y < 256; y += 4) ctx.fillRect(0, y, 320, 1.5);
}

// Screens, signs and snack wrappers for the checkout counter, all in one texture.
// `cells` maps a name to [u, v, width, height] within it.
export function counterAtlas() {
  const size = 1024;
  const cells = {};
  const texture = canvasTexture(size, size, (ctx) => {
    const cell = (name, x, y, w, h, draw) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      draw();
      ctx.restore();
      // Inset two texels, so neighbours do not bleed in at a distance.
      cells[name] = [(x + 2) / size, 1 - (y + h - 2) / size, (w - 4) / size, (h - 4) / size];
    };
    cell('screen', 0, 0, 320, 256, () => posScreen(ctx));
    cell('rewind', 320, 0, 384, 192, () => card(ctx, 384, 192, ['BE KIND,', 'REWIND'], '#ffcc00', '#0a2472', 66));
    cell('nextRegister', 0, 256, 512, 180,
      () => card(ctx, 512, 180, ['NEXT REGISTER', 'PLEASE'], '#0a2472', '#ffcc00', 58));
    cell('returns', 512, 256, 512, 104, () => card(ctx, 512, 104, ['VIDEO RETURNS'], '#ffcc00', '#0a2472', 56));
    SNACK_ART.forEach(([name, background, color], i) => {
      cell(`snack${i}`, i * 128, 512, 128, 192, () => {
        card(ctx, 128, 192, name.split('\n'), background, color, 30);
        ctx.fillStyle = color;
        for (let dot = 0; dot < 5; dot += 1) {
          ctx.beginPath();
          ctx.arc(24 + dot * 20, 160, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    });
    // Popcorn wraps go right round a tub: red and white stripes, the name twice.
    [['#d6252b', 'POPCORN'], ['#1668c7', 'BUTTER']].forEach(([color, name], i) => {
      cell(`popcorn${i}`, i * 512, 704, 512, 160, () => {
        for (let stripe = 0; stripe < 16; stripe += 1) {
          ctx.fillStyle = stripe % 2 ? '#ffffff' : color;
          ctx.fillRect(stripe * 32, 0, 32, 160);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 38px system-ui, sans-serif';
        for (const x of [128, 384]) {
          ctx.fillStyle = '#ffcc00';
          ctx.fillRect(x - 96, 52, 192, 56);
          ctx.fillStyle = '#0a2472';
          ctx.fillText(name, x, 82, 180);
        }
      });
    });
  });
  texture.anisotropy = 8;
  return { texture, cells };
}

// The promo still showing on every ceiling TV.
export const tvPromoTexture = () => canvasTexture(512, 384, (ctx) => {
  const glow = ctx.createRadialGradient(256, 192, 40, 256, 192, 320);
  glow.addColorStop(0, '#2b5cff');
  glow.addColorStop(1, '#06125a');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 384);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 46px system-ui, sans-serif';
  ctx.fillText('MAKE IT A', 256, 62);
  ctx.fillStyle = '#ffcc00';
  ctx.font = 'italic 900 68px system-ui, sans-serif';
  ctx.fillText('BLOCKBUSTER', 256, 137, 480);
  ctx.fillText('NIGHT', 256, 212);
  ctx.fillRect(0, 276, 512, 76);
  ctx.fillStyle = '#0a2472';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillText('NEW RELEASES', 256, 316, 480);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'; // scan lines
  for (let y = 0; y < 384; y += 4) ctx.fillRect(0, y, 512, 1.5);
});

// The sign over the video drop chute.
export const videoDropTexture = () => canvasTexture(512, 288, (ctx) => {
  ctx.fillStyle = '#ffcc00';
  ctx.fillRect(0, 0, 512, 288);
  ctx.fillStyle = '#0a2472';
  ctx.fillRect(14, 14, 484, 260);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffcc00';
  ctx.font = '900 82px system-ui, sans-serif';
  ctx.fillText('24 HOUR', 256, 74, 450);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 66px system-ui, sans-serif';
  ctx.fillText('VIDEO DROP', 256, 160, 450);
  ctx.font = '700 44px system-ui, sans-serif';
  ctx.fillText('RETURNS  \u25bc', 256, 232, 450);
});

// A torn video-rental ticket; everything outside its outline is transparent.
export const marqueeTexture = () => canvasTexture(1024, 256, (ctx) => {
  const outline = (inset) => {
    const left = 8 + inset, right = 1016 - inset, top = 8 + inset, bottom = 248 - inset;
    ctx.beginPath();
    ctx.moveTo(left, top);
    ctx.lineTo(right, top);
    for (let i = 1; i <= 8; i += 1) { // the torn edge
      ctx.lineTo(right - (i % 2) * 34, top + i * (bottom - top) / 8);
    }
    ctx.lineTo(left, bottom);
    ctx.arc(left, 128, 30, Math.PI / 2, -Math.PI / 2, true); // ticket punch
    ctx.closePath();
  };
  ctx.fillStyle = '#ffcc00';
  outline(0);
  ctx.fill();
  ctx.fillStyle = '#0a2472';
  outline(16);
  ctx.fill();
  ctx.fillStyle = '#ffcc00';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 900 128px system-ui, sans-serif';
  ctx.fillText('BLOCKBUSTER', 505, 108, 880);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 46px system-ui, sans-serif';
  ctx.fillText('P L E X   V I D E O', 505, 200, 800);
});
