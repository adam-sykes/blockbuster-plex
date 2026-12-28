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
