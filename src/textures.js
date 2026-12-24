// Every texture in the game is painted here at load time.
import * as THREE from 'three';
import { rng, fbm } from './util.js';

export function canvasTex(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// tileable normal map from a height function sampled on a torus
export function normalMap(size, scale, strength, extra) {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const n = (a, b) => fbm(a * scale, b * scale, 4);
    let h = n(u, v) * (1 - u) * (1 - v) + n(u - 1, v) * u * (1 - v) + n(u, v - 1) * (1 - u) * v + n(u - 1, v - 1) * u * v;
    if (extra) h += extra(u, v);
    H[y * size + x] = h;
  }
  return canvasTex(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = (i, j) => H[((j + size) % size) * size + ((i + size) % size)];
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), o = (y * size + x) * 4;
      img.data[o] = 128 + 127 * dx / l; img.data[o + 1] = 128 + 127 * dy / l; img.data[o + 2] = 128 + 127 / l; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { srgb: false });
}

// woven shell fabric with seams, stitching and a zipper; tinted by the material colour
export const fabric = (zip = true, seed = 3) => canvasTex(512, 512, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const v = 200 + r() * 55 | 0; g.fillStyle = `rgba(${v},${v},${v},.5)`; g.fillRect(r() * w, r() * h, 2, 2); }
  g.strokeStyle = 'rgba(0,0,0,.05)';
  for (let x = 0; x < w; x += 5) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  const seam = (x1, y1, x2, y2) => {
    g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.lineWidth = 1.5; g.setLineDash([7, 5]); g.strokeStyle = 'rgba(255,255,255,.85)';
    for (const o of [-7, 7]) { const ox = x1 === x2 ? o : 0, oy = x1 === x2 ? 0 : o; g.beginPath(); g.moveTo(x1 + ox, y1 + oy); g.lineTo(x2 + ox, y2 + oy); g.stroke(); }
    g.setLineDash([]);
  };
  seam(w * 0.25, 0, w * 0.25, h); seam(w * 0.75, 0, w * 0.75, h); seam(0, h * 0.3, w, h * 0.3); seam(0, h * 0.82, w, h * 0.82);
  if (zip) {
    g.fillStyle = '#333'; g.fillRect(2, 0, 9, h); g.fillRect(w - 11, 0, 9, h);
    for (let y = 0; y < h; y += 8) { g.fillStyle = '#aaa'; g.fillRect(2, y, 7, 4); }
  }
});

export const snowNormal = () => normalMap(256, 9, 5);
export const roughNormal = () => normalMap(256, 14, 14);
export const iceNormal = () => normalMap(256, 5, 2.5, (u, v) => Math.abs(Math.sin((u * 3 + fbm(u * 8, v * 8)) * Math.PI * 2)) < 0.07 ? 0.12 : 0);
export const fabricNormal = () => normalMap(128, 24, 2.5);

export const softDot = () => canvasTex(64, 64, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
}, { repeat: false });

export const rayTex = () => canvasTex(64, 256, (g, w, h) => {
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(255,255,255,.9)'); v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-in';
  const u = g.createLinearGradient(0, 0, w, 0);
  u.addColorStop(0, 'rgba(0,0,0,0)'); u.addColorStop(0.5, 'rgba(0,0,0,1)'); u.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = u; g.fillRect(0, 0, w, h);
}, { repeat: false });

export const sign = (text, color = '#3ff5ff', sub = '') => canvasTex(1024, 256, (g, w, h) => {
  g.fillStyle = 'rgba(8,10,34,.92)'; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 8; g.shadowColor = color; g.shadowBlur = 26; g.strokeRect(18, 18, w - 36, h - 36);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 124;
  do { g.font = `italic 900 ${size}px system-ui, sans-serif`; size -= 6; } while (g.measureText(text).width > w - 110);
  g.fillText(text, w / 2, sub ? h * 0.42 : h / 2);
  if (sub) { g.font = '600 40px system-ui, sans-serif'; g.fillStyle = '#fff'; g.fillText(sub, w / 2, h * 0.77); }
}, { repeat: false });

export const boardArt = (style, c1, c2) => canvasTex(256, 1024, (g, w, h) => {
  g.fillStyle = c1; g.fillRect(0, 0, w, h);
  g.fillStyle = c2; g.strokeStyle = c2;
  const r = rng(style + 5);
  if (style === 0) { // shards
    for (let i = 0; i < 26; i++) { const y = r() * h; g.globalAlpha = 0.35 + r() * 0.65; g.beginPath(); g.moveTo(0, y); g.lineTo(w * r(), y + 40 + r() * 90); g.lineTo(w, y - 30 * r()); g.fill(); }
  } else if (style === 1) { // contour lines
    g.lineWidth = 6;
    for (let k = -4; k < 26; k++) { g.beginPath(); for (let x = 0; x <= w; x += 8) { const y = k * 48 + fbm(x / 70, k * 0.4) * 130; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  } else if (style === 2) { // chevrons
    for (let y = -100; y < h; y += 130) { g.beginPath(); g.moveTo(0, y); g.lineTo(w / 2, y + 100); g.lineTo(w, y); g.lineTo(w, y + 55); g.lineTo(w / 2, y + 155); g.lineTo(0, y + 55); g.fill(); }
  } else { // rings
    g.lineWidth = 14; for (let i = 1; i < 14; i++) { g.globalAlpha = 1 - i / 18; g.beginPath(); g.arc(w / 2, h * 0.3, i * 38, 0, 7); g.stroke(); }
  }
  g.globalAlpha = 1;
  g.save(); g.translate(w / 2, h * 0.62); g.rotate(-Math.PI / 2); g.fillStyle = '#fff';
  g.font = 'italic 900 88px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('WHITEOUT', 0, 0); g.restore();
}, { repeat: false });

// a tower face: dark glass with a scatter of lit windows
export const windowsTex = (color, seed) => canvasTex(128, 256, (g, w, h) => {
  const r = rng(seed * 97), col = '#' + color.toString(16).padStart(6, '0');
  g.fillStyle = '#0a0a22'; g.fillRect(0, 0, w, h);
  for (let y = 6; y < h; y += 14) for (let x = 6; x < w; x += 16) {
    const k = r();
    g.globalAlpha = k > 0.72 ? 0.55 + r() * 0.45 : 0.12;
    g.fillStyle = k > 0.93 ? '#ffd9a0' : k > 0.72 ? col : '#5566aa';
    g.fillRect(x, y, 10, 7);
  }
});

// the city far below a rooftop gap
export const streetTex = (c1, c2) => canvasTex(256, 256, (g, w, h) => {
  const r = rng(12), hex = (c) => '#' + c.toString(16).padStart(6, '0');
  g.fillStyle = '#060516'; g.fillRect(0, 0, w, h);
  g.fillStyle = hex(c1); g.fillRect(w * 0.3, 0, 3, h); g.fillStyle = hex(c2); g.fillRect(w * 0.7, 0, 3, h);
  for (let i = 0; i < 240; i++) { g.fillStyle = r() > 0.5 ? hex(c1) : r() > 0.4 ? hex(c2) : '#ffd9a0'; g.globalAlpha = 0.3 + r() * 0.7; g.fillRect(r() * w, r() * h, 2 + r() * 4, 2); }
});
