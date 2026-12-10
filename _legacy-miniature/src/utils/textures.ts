import * as THREE from 'three';
import { mulberry32 } from './random';

const cache = new Map<string, THREE.Texture>();

function finish(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type FacadeStyle = 'residential' | 'glass';

/**
 * An 8×8-window façade tile. `day` is used as the albedo map (multiplied by the
 * instance colour); `night` is a black map with randomly lit windows used as
 * the emissive map.
 */
export function facadeTexture(style: FacadeStyle, mode: 'day' | 'night'): THREE.Texture {
  const key = `facade-${style}-${mode}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const size = 256;
  const cells = 8;
  const cell = size / cells;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const rng = mulberry32(style === 'glass' ? 91 : 17);

  if (mode === 'day') {
    if (style === 'residential') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          ctx.fillStyle = rng() > 0.15 ? '#7f8b95' : '#a7b0b6';
          ctx.fillRect(x * cell + 7, y * cell + 8, cell - 14, cell - 14);
          ctx.fillStyle = '#e4ddd2';
          ctx.fillRect(x * cell + 4, y * cell + cell - 6, cell - 8, 3);
        }
      }
    } else {
      ctx.fillStyle = '#e8eef2';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < cells; y++) {
        const g = ctx.createLinearGradient(0, y * cell, 0, y * cell + cell);
        g.addColorStop(0, '#5f7a90');
        g.addColorStop(1, '#8fa8ba');
        ctx.fillStyle = g;
        ctx.fillRect(0, y * cell + 4, size, cell - 7);
        ctx.fillStyle = '#d5dee5';
        for (let x = 0; x <= cells; x++) ctx.fillRect(x * cell - 1, y * cell, 2, cell);
      }
    }
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    const warm = ['#ffd08a', '#ffe2b0', '#ffc46b', '#fff0d2'];
    const cool = ['#cfe4ff', '#e9f2ff', '#ffe6bd', '#bcd8ff'];
    const palette = style === 'glass' ? cool : warm;
    const litChance = style === 'glass' ? 0.5 : 0.3;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        if (rng() > litChance) continue;
        ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
        if (style === 'glass') ctx.fillRect(x * cell + 2, y * cell + 5, cell - 4, cell - 10);
        else ctx.fillRect(x * cell + 7, y * cell + 8, cell - 14, cell - 14);
      }
    }
  }
  const tex = finish(canvas);
  cache.set(key, tex);
  return tex;
}

/** Soft radial falloff used for glows, light pools and halos. */
export function radialTexture(): THREE.Texture {
  const hit = cache.get('radial');
  if (hit) return hit;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = finish(canvas);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set('radial', tex);
  return tex;
}
