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

// The one screen every ceiling TV shares. `show` paints a slide, `noise` a burst of
// static over it; either way the same texture is re-uploaded.
// A slide is { lines, accent } for a store card, or { header, movie } for a title.
export function promoScreen() {
  const W = 512, H = 384;
  const next = random(31);
  const grain = document.createElement('canvas');
  grain.width = 128;
  grain.height = 96;
  const grainCtx = grain.getContext('2d');
  const pixels = grainCtx.createImageData(grain.width, grain.height);
  let ctx = null;
  const texture = canvasTexture(W, H, (context) => { ctx = context; });

  const scanlines = () => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1.5);
  };

  const background = () => {
    const glow = ctx.createRadialGradient(256, 192, 40, 256, 192, 320);
    glow.addColorStop(0, '#2b5cff');
    glow.addColorStop(1, '#06125a');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  };

  const text = (line, y, size, color, style = '900') => {
    ctx.fillStyle = color;
    ctx.font = `${style} ${size}px system-ui, sans-serif`;
    ctx.fillText(line, W / 2, y, W - 40);
  };

  // At most three lines; whatever is left over ends in an ellipsis.
  const wrap = (words) => {
    const lines = [];
    for (const word of words.split(/\s+/)) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && ctx.measureText(longer).width <= W - 48) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines.length > 3 ? [...lines.slice(0, 2), `${lines[2]}\u2026`] : lines;
  };

  const card = ({ lines, accent }) => {
    const size = lines.length > 2 ? 68 : 76;
    lines.forEach((line, i) => text(line, H / 2 + (i - (lines.length - 1) / 2) * size * 1.15,
      size, i === accent ? '#ffcc00' : '#ffffff', 'italic 900'));
  };

  const feature = ({ header, movie }) => {
    ctx.fillStyle = '#ffcc00';
    ctx.fillRect(0, 26, W, 66);
    text(header, 61, 42, '#0a2472');
    ctx.font = '900 52px system-ui, sans-serif';
    const lines = wrap(String(movie.title).toUpperCase());
    lines.forEach((line, i) => text(line, 200 + (i - (lines.length - 1) / 2) * 56, 52, '#ffffff'));
    if (movie.year) text(String(movie.year), 310, 40, '#ffcc00');
    const genres = (movie.genres ?? []).slice(0, 3).join(' \u00b7 ');
    if (genres) text(genres, 353, 28, '#cfd8ff', '700');
  };

  return {
    texture,
    show(slide) {
      background();
      (slide.movie ? feature : card)(slide);
      scanlines();
      texture.needsUpdate = true;
    },
    noise() {
      for (let i = 0; i < pixels.data.length; i += 4) {
        const shade = 40 + next() * 150;
        pixels.data.set([shade, shade, shade + 30, 255], i);
      }
      grainCtx.putImageData(pixels, 0, 0);
      ctx.globalAlpha = 0.6; // the old slide shows through, so it is not a hard flash
      ctx.drawImage(grain, 0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'; // rolling bar
      ctx.fillRect(0, next() * H, W, 28);
      scanlines();
      texture.needsUpdate = true;
    },
  };
}

// A soft round falloff, for lamp halos and the light they cast on the ground.
export const glowTexture = () => canvasTexture(128, 128, (ctx) => {
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
  glow.addColorStop(0.35, 'rgba(255, 255, 255, 0.5)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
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

<<<<<<< HEAD
// Faces, uniform details, the bee cage's wire and a "Z" for the three cashiers, all in
// one texture. Everything but the features is clear. `cells` as in counterAtlas().
export function npcAtlas() {
  const width = 1024, height = 512;
  const cells = {};
  const texture = canvasTexture(width, height, (ctx) => {
    const cell = (name, x, y, w, h, draw) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.lineCap = 'round';
      draw();
      ctx.restore();
      cells[name] = [(x + 2) / width, 1 - (y + h - 2) / height, (w - 4) / width, (h - 4) / height];
    };
    const oval = (x, y, rx, ry, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    const stroke = (color, lineWidth, x0, y0, cx, cy, x1, y1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.stroke();
    };

    // Asleep: heavy closed lids with lashes, a little open mouth, rosy cheeks.
    cell('faceGirl', 0, 0, 256, 256, () => {
      for (const x of [76, 180]) {
        stroke('#9a6f78', 7, x - 30, 122, x, 112, x + 30, 122);
        stroke('#2a1a18', 10, x - 32, 136, x, 164, x + 32, 136);
        for (const dx of [-18, 0, 18]) stroke('#2a1a18', 5, x + dx, 149, x + dx, 155, x + dx * 1.3, 164);
        const out = x < 128 ? -1 : 1; // winged eyeliner at the outer corner
        stroke('#161018', 8, x + out * 31, 137, x + out * 43, 136, x + out * 50, 122);
        stroke('#34308a', 6, x - 24, 98, x, 92, x + 24, 98);
        oval(x, 184, 22, 11, '#eba5a5');
      }
      // Soft pink lips.
      ctx.fillStyle = '#e0708e';
      ctx.beginPath();
      ctx.moveTo(106, 212);
      ctx.quadraticCurveTo(117, 198, 128, 206);
      ctx.quadraticCurveTo(139, 198, 150, 212);
      ctx.quadraticCurveTo(128, 232, 106, 212);
      ctx.fill();
      stroke('#a8435f', 3, 108, 212, 128, 217, 148, 212);
    });

    // "Not the bees!": whites all round, raised brows, a yelling mouth.
    cell('faceCage', 256, 0, 256, 256, () => {
      for (const [x, s] of [[78, -1], [178, 1]]) {
        oval(x, 112, 31, 27, '#2b1d16');
        oval(x, 112, 27, 23, '#ffffff');
        oval(x - s * 3, 114, 9, 9, '#1d140f');
        stroke('#2b1d16', 11, x - s * 30, 58, x, 56, x + s * 30, 80);
      }
      stroke('#a86f55', 4, 80, 36, 128, 28, 176, 36);
      oval(128, 204, 46, 38, '#7a2f28');
      oval(128, 204, 39, 32, '#240b0b');
      ctx.fillStyle = '#f4efe2';
      ctx.fillRect(104, 174, 48, 11);
      oval(128, 222, 24, 12, '#c25a5e');
      for (let i = 0; i < 70; i += 1) { // stubble
        const x = 34 + (i * 53) % 190, y = 166 + (i * 29) % 82;
        if (Math.hypot(x - 128, y - 204) > 52) oval(x, y, 2.5, 2.5, '#6b4a3a');
      }
    });

    // Boston Terrier: white blaze and big glossy eyes on a black head.
    cell('faceDog', 512, 0, 256, 256, () => {
      ctx.fillStyle = '#f2efe8';
      ctx.beginPath();
      ctx.moveTo(116, 0);
      ctx.lineTo(140, 0);
      ctx.quadraticCurveTo(136, 110, 196, 176);
      ctx.lineTo(206, 256);
      ctx.lineTo(50, 256);
      ctx.lineTo(60, 176);
      ctx.quadraticCurveTo(120, 110, 116, 0);
      ctx.fill();
      for (const x of [58, 198]) {
        oval(x, 118, 34, 33, '#e8e0d4');
        oval(x, 119, 30, 30, '#3a2014');
        oval(x, 119, 21, 22, '#0b0706');
        oval(x - 9, 107, 9, 9, '#ffffff');
        oval(x + 10, 130, 4, 4, '#ffffff');
        stroke('#4a4a55', 6, x - 26, 76, x, 66, x + 26, 76);
      }
    });

    // Front of the muzzle: nose, mouth and a tip of tongue.
    cell('muzzle', 768, 128, 192, 128, () => {
      oval(96, 32, 42, 25, '#121014');
      oval(82, 25, 9, 6, '#6a6670');
      oval(96, 98, 17, 17, '#e2737f');
      stroke('#1d1a1f', 7, 96, 52, 96, 66, 96, 80);
      stroke('#1d1a1f', 7, 48, 70, 68, 94, 96, 80);
      stroke('#1d1a1f', 7, 144, 70, 124, 94, 96, 80);
    });

    // Polo placket with its two buttons.
    cell('placket', 960, 0, 64, 192, () => {
      ctx.fillStyle = '#163da8';
      ctx.fillRect(10, 0, 44, 192);
      ctx.fillStyle = '#5d8cf5';
      ctx.fillRect(10, 0, 5, 192);
      for (const y of [58, 134]) oval(32, y, 11, 11, '#f4f1e6');
    });

    // Yellow torn-ticket nametags.
    [['tagTheo', 'THEO', 0], ['tagGirl', 'BOMCHU', 256], ['tagCage', 'MR CAGE', 512]].forEach(([name, label, x]) => {
      cell(name, x, 256, 256, 128, () => {
        ctx.fillStyle = '#ffcc00';
        ctx.beginPath();
        ctx.moveTo(4, 4);
        ctx.lineTo(252, 4);
        for (let i = 1; i <= 6; i += 1) ctx.lineTo(252 - (i % 2) * 24, 4 + i * 20);
        ctx.lineTo(4, 124);
        ctx.arc(4, 64, 18, Math.PI / 2, -Math.PI / 2, true); // ticket punch
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#0a2472';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 76px system-ui, sans-serif';
        ctx.fillText(label, 124, 68, 200);
      });
    });

    cell('zed', 768, 0, 128, 128, () => {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'italic 900 112px monospace';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#1b2a78';
      ctx.strokeText('Z', 64, 68);
      ctx.fillStyle = '#e8f4ff';
      ctx.fillText('Z', 64, 68);
    });

    // Wire mesh, wrapped once round the cage.
    cell('cage', 0, 384, 1024, 128, () => {
      ctx.fillStyle = '#c3c9d4';
      for (let x = 0; x < 1024; x += 1024 / 24) ctx.fillRect(x, 0, 4, 128);
      for (let y = 0; y <= 124; y += 124 / 5) ctx.fillRect(0, y, 1024, 4);
    });
  });
  texture.anisotropy = 8;
  return { texture, cells };
}
=======
// Every reserved-parking sign, one above the next, in a single texture.
export const parkingSignsTexture = (spots) => canvasTexture(512, spots.length * 256, (ctx) => {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const line = (text, y, size, color) => {
    ctx.fillStyle = color;
    ctx.font = `900 ${size}px system-ui, sans-serif`;
    ctx.fillText(text, 256, y, 468); // long lines are squeezed to fit
  };
  spots.forEach(({ rank, display_name: name, hours }, i) => {
    const top = i * 256;
    ctx.fillStyle = '#0a2472';
    ctx.fillRect(0, top, 512, 256);
    ctx.strokeStyle = '#ffcc00';
    ctx.lineWidth = 10;
    ctx.strokeRect(9, top + 9, 494, 238);
    line(`RESERVED \u2014 #${rank} STREAMER`, top + 50, 38, '#ffcc00');
    line(String(name).toUpperCase(), top + 132, 80, '#ffffff');
    line(`${hours} HRS`, top + 210, 48, '#ffcc00');
  });
});
>>>>>>> main
