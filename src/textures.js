// Procedural 16x16 pixel-art CanvasTexture generator ("Minecraft meets Fortnite" voxel style).
// Zero external image assets; works offline and directly on GitHub Pages.

import * as THREE from 'three';

function makeSeededRand(seed = 1337) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createPixelTexture(size, drawFn, { repeat = false, transparent = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  tex.userData.transparent = transparent;
  return tex;
}

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

export function createVoxelTextures() {
  // --- Grass Top (bright Fortnite-meets-Minecraft meadow) ---
  const grassTop = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(11);
    const palette = ['#5fd44b', '#56c743', '#6ce058', '#4db83b'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, palette[Math.floor(rand() * palette.length)]);
      }
    }
    // Subtle sunlit bevel border for crisp grid readability
    px(ctx, 0, 0, 16, 1, 'rgba(255,255,255,0.16)');
    px(ctx, 0, 0, 1, 16, 'rgba(255,255,255,0.12)');
    px(ctx, 0, 15, 16, 1, 'rgba(20,60,15,0.18)');
    px(ctx, 15, 0, 1, 16, 'rgba(20,60,15,0.18)');
  });

  // --- Grass Side (bright grass overhang + warm Minecraft dirt) ---
  const grassSide = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(22);
    const dirt = ['#9e6639', '#8c562e', '#ad7244', '#7a4824'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, dirt[Math.floor(rand() * dirt.length)]);
      }
    }
    // Grass overhang fringe
    const greens = ['#5fd44b', '#52c040', '#70e25b'];
    for (let x = 0; x < 16; x++) {
      const drop = 3 + (x % 3 === 0 ? 2 : rand() > 0.55 ? 1 : 0);
      for (let y = 0; y < drop; y++) {
        px(ctx, x, y, 1, 1, greens[Math.floor(rand() * greens.length)]);
      }
      px(ctx, x, drop, 1, 1, 'rgba(40,20,5,0.28)');
    }
    // Tiny pebble specks
    px(ctx, 4, 10, 2, 2, '#7d7f88');
    px(ctx, 11, 12, 2, 1, '#9698a1');
  });

  // --- Dirt / Stone cliff underside ---
  const dirt = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(33);
    const dirtPal = ['#8d5930', '#7b4c27', '#9c663a', '#6e4220'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, dirtPal[Math.floor(rand() * dirtPal.length)]);
      }
    }
    px(ctx, 2, 5, 3, 2, '#69401f');
    px(ctx, 10, 11, 3, 2, '#6e4522');
  });

  const stone = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(44);
    const pal = ['#8e9aaf', '#7c879c', '#9da9be', '#69748a'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, pal[Math.floor(rand() * pal.length)]);
      }
    }
    px(ctx, 2, 3, 4, 1, '#586378');
    px(ctx, 8, 10, 5, 1, '#586378');
  });

  // --- Ice mutator top ---
  const iceTop = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(55);
    const pal = ['#8be9fd', '#6cd8f5', '#a6f0ff', '#5cc5e8'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, pal[Math.floor(rand() * pal.length)]);
      }
    }
    // Diagonal shine streaks
    for (let i = 0; i < 6; i++) {
      px(ctx, 2 + i, 8 - i, 2, 1, 'rgba(255,255,255,0.75)');
      px(ctx, 8 + Math.floor(i / 2), 14 - i, 1, 1, 'rgba(255,255,255,0.55)');
    }
    px(ctx, 0, 0, 16, 1, 'rgba(255,255,255,0.45)');
    px(ctx, 0, 0, 1, 16, 'rgba(255,255,255,0.35)');
  });

  // --- Wooden Sky Bridge ---
  const woodBridge = createPixelTexture(16, (ctx) => {
    const pal = ['#c88b4b', '#bd7f42', '#d29856', '#a86e35'];
    for (let p = 0; p < 4; p++) {
      const y = p * 4;
      px(ctx, 0, y, 16, 3, pal[p % pal.length]);
      px(ctx, 0, y + 3, 16, 1, '#6b421f');
      // Plank seam highlights
      px(ctx, 0, y, 16, 1, 'rgba(255,235,190,0.28)');
    }
    // Iron rivets/nails
    px(ctx, 1, 1, 1, 1, '#3b3e4a');
    px(ctx, 14, 1, 1, 1, '#3b3e4a');
    px(ctx, 1, 9, 1, 1, '#3b3e4a');
    px(ctx, 14, 9, 1, 1, '#3b3e4a');
    px(ctx, 1, 13, 1, 1, '#3b3e4a');
    px(ctx, 14, 13, 1, 1, '#3b3e4a');
  });

  // --- Golden Pedestal ---
  const pedestal = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#ffd23f');
    px(ctx, 1, 1, 14, 14, '#ffe678');
    px(ctx, 3, 3, 10, 10, '#ff9f1c');
    px(ctx, 5, 5, 6, 6, '#fff3b0');
    px(ctx, 0, 0, 16, 1, '#9e6200');
    px(ctx, 0, 15, 16, 1, '#9e6200');
    px(ctx, 0, 0, 1, 16, '#9e6200');
    px(ctx, 15, 0, 1, 16, '#9e6200');
  });

  // --- Block 1: Cardboard Box (corrugated + duct tape + fragile mark) ---
  const cardboard = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(101);
    const pal = ['#d99d59', '#cc8e4c', '#e0a765', '#be8141'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, pal[Math.floor(rand() * pal.length)]);
      }
    }
    // Dark outline
    ctx.strokeStyle = '#6e451e';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 16, 16);
    // Tape strip down center
    px(ctx, 6, 0, 4, 16, '#f2d9a2');
    px(ctx, 6, 0, 1, 16, '#c7a76c');
    px(ctx, 9, 0, 1, 16, '#c7a76c');
    // Tiny label sticker
    px(ctx, 11, 10, 3, 3, '#fff7e6');
    px(ctx, 12, 11, 1, 1, '#e63946');
  });

  // --- Block 2: Junk Fridge (glossy steel + freezer line + handles + magnet) ---
  const fridge = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#cfe9f7');
    px(ctx, 0, 0, 16, 1, '#4f6d82');
    px(ctx, 0, 15, 16, 1, '#4f6d82');
    px(ctx, 0, 0, 1, 16, '#4f6d82');
    px(ctx, 15, 0, 1, 16, '#4f6d82');
    // Metallic highlight strip
    px(ctx, 11, 1, 2, 14, '#eef8ff');
    px(ctx, 13, 1, 1, 14, '#a7cde2');
    // Freezer divider
    px(ctx, 1, 6, 14, 1, '#4f6d82');
    px(ctx, 1, 7, 14, 1, '#9fc4da');
    // Handles
    px(ctx, 2, 2, 2, 3, '#1b1f3b');
    px(ctx, 2, 8, 2, 5, '#1b1f3b');
    // Cute fridge magnets!
    px(ctx, 7, 2, 2, 2, '#ff4d6d');
    px(ctx, 10, 3, 2, 2, '#ffd23f');
    px(ctx, 7, 10, 2, 2, '#4cc9f0');
  });

  // --- Block 3: Bouncy Mattress (tufted pink quilt) ---
  const mattress = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#ff74b7');
    // Quilted diamond border
    px(ctx, 0, 0, 16, 2, '#fff0f7');
    px(ctx, 0, 14, 16, 2, '#d94d7a');
    px(ctx, 0, 0, 1, 16, '#d94d7a');
    px(ctx, 15, 0, 1, 16, '#d94d7a');
    // Soft stripe
    px(ctx, 1, 4, 14, 2, '#ff99ca');
    px(ctx, 1, 10, 14, 2, '#ff99ca');
    // Tufted buttons
    const btns = [[4, 5], [11, 5], [8, 8], [4, 11], [11, 11]];
    for (const [bx, by] of btns) {
      px(ctx, bx, by, 2, 2, '#b51763');
      px(ctx, bx, by, 1, 1, '#ffd6e9');
    }
  });

  // --- Block 4: Sneaky Trapdoor (owner sees dashed seam + ring handle) ---
  const trapdoorOwner = createPixelTexture(16, (ctx) => {
    const rand = makeSeededRand(11);
    const palette = ['#5fd44b', '#56c743', '#6ce058', '#4db83b'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, x, y, 1, 1, palette[Math.floor(rand() * palette.length)]);
      }
    }
    // Subtle owner-only dashed brown seam + brass ring
    for (let i = 2; i < 14; i += 3) {
      px(ctx, i, 2, 2, 1, '#5a3d2e');
      px(ctx, i, 13, 2, 1, '#5a3d2e');
      px(ctx, 2, i, 1, 2, '#5a3d2e');
      px(ctx, 13, i, 1, 2, '#5a3d2e');
    }
    px(ctx, 10, 7, 2, 2, '#ffd23f');
  });

  // --- Block 5: Slime Floor (bubbly neon green jelly) ---
  const slime = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#58e85e');
    px(ctx, 1, 1, 14, 14, '#72f778');
    // Glossy bubbles
    px(ctx, 3, 3, 3, 3, '#b8ffb8');
    px(ctx, 4, 4, 1, 1, '#ffffff');
    px(ctx, 10, 5, 2, 2, '#35c73d');
    px(ctx, 6, 10, 3, 3, '#b8ffb8');
    px(ctx, 7, 11, 1, 1, '#ffffff');
    px(ctx, 11, 11, 2, 2, '#2aa832');
    // Border goo
    px(ctx, 0, 0, 16, 1, '#269e2e');
    px(ctx, 0, 15, 16, 1, '#269e2e');
  }, { transparent: true });

  // --- Block 6: Spring Pad Top ---
  const springTop = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#ff595e');
    px(ctx, 0, 0, 16, 2, '#1b1f3b');
    px(ctx, 0, 14, 16, 2, '#1b1f3b');
    px(ctx, 0, 0, 2, 16, '#1b1f3b');
    px(ctx, 14, 0, 2, 16, '#1b1f3b');
    // Golden bounce star/chevron
    px(ctx, 3, 7, 10, 2, '#ffd23f');
    px(ctx, 7, 3, 2, 10, '#ffd23f');
    px(ctx, 6, 6, 4, 4, '#fff7cc');
  });

  // --- Mystery Crate (? Box) ---
  const crate = createPixelTexture(16, (ctx) => {
    px(ctx, 0, 0, 16, 16, '#7c3aed');
    // Rainbow trim border
    px(ctx, 0, 0, 16, 2, '#ffd23f');
    px(ctx, 0, 14, 16, 2, '#ffd23f');
    px(ctx, 0, 0, 2, 16, '#ff6b6b');
    px(ctx, 14, 0, 2, 16, '#4cc9f0');
    // Inner face
    px(ctx, 2, 2, 12, 12, '#9b5de5');
    // Pixel question mark '?'
    px(ctx, 5, 4, 6, 2, '#ffffff');
    px(ctx, 9, 6, 2, 2, '#ffffff');
    px(ctx, 7, 7, 2, 2, '#ffffff');
    px(ctx, 7, 11, 2, 2, '#ffd23f');
  });

  return {
    grassTop,
    grassSide,
    dirt,
    stone,
    iceTop,
    woodBridge,
    pedestal,
    cardboard,
    fridge,
    mattress,
    trapdoorOwner,
    slime,
    springTop,
    crate,
  };
}
