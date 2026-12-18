// Photoshop-like raster editor: a layer stack of photos, pixel, text, shape,
// fill and adjustment layers with blend modes, opacity, layer masks, clipping
// masks, layer styles and groups; marquee / subject / sky selections; spot
// healing and content-aware fill; crop, canvas size, image size, colour mode
// and export. Everything is a model the graders can inspect; the window is
// rendered from that model with real canvas compositing.

import { W, H, clamp } from '../ui/kit.js';
import { IMAGES, ellipsePoly, rectPoly, photoImage, photosLoaded, onPhotoLoad } from './raster-art.js';

const MENU_H = 24, OPT_H = 36, TOP = MENU_H + OPT_H, TOOL_W = 44, PANEL_W = 300, TAB_H = 26, STATUS_H = 22;
const PX = W - PANEL_W;
const AREA = { x: TOOL_W, y: TOP + TAB_H, w: PX - TOOL_W, h: H - TOP - TAB_H - STATUS_H };
const PROPS_H = 250, LAYERS_Y = TOP + PROPS_H;
const ROW_H = 34;
const C = {
  bg: '#262626', panel: '#323232', head: '#2a2a2a', line: '#1b1b1b', text: '#d9d9d9', muted: '#8c8c8c', dim: '#6a6a6a',
  field: '#1f1f1f', accent: '#2f80ed', accentSoft: '#2f80ed40', hover: '#3d3d3d', sel: '#45556e',
};
const TB = { bg: '#3a3a3a', hover: '#474747', active: C.accent, activeText: '#fff', text: C.text, disabled: '#666', border: '#262626', fieldBg: C.field, fieldBorder: '#4a4a4a', focus: C.accent, muted: C.muted };

const TOOLS = [
  ['move', '✥', 'Move', 'V'], ['marquee', '⬚', 'Rectangular Marquee', 'M'], ['ellipse-marquee', '◌', 'Elliptical Marquee', 'L'],
  ['crop', '⌗', 'Crop', 'C'], ['eyedropper', '⊙', 'Eyedropper', 'I'], ['heal', '✚', 'Spot Healing Brush', 'J'], ['brush', '✎', 'Brush', 'B'],
  ['gradient', '▥', 'Gradient', 'G'], ['type', 'T', 'Type', 'T'], ['rect-shape', '▭', 'Rectangle', 'U'], ['ellipse-shape', '◯', 'Ellipse', 'E'],
];
const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'darken', 'lighten', 'color-dodge', 'color-burn', 'difference', 'hue', 'saturation', 'color', 'luminosity'];
const BLEND_LABEL = b => b.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const ADJ = {
  'Brightness/Contrast': { brightness: 0, contrast: 0 },
  Levels: { black: 0, gamma: 1, white: 255 },
  Exposure: { exposure: 0 },
  'Hue/Saturation': { hue: 0, saturation: 0, lightness: 0 },
  Vibrance: { vibrance: 0, saturation: 0 },
  'Color Balance': { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0] },
  'Black & White': {},
  'Photo Filter': { filter: 'Warming (85)', density: 25 },
  Invert: {},
};
const ADJ_RANGES = {
  brightness: [-150, 150], contrast: [-50, 100], black: [0, 253], gamma: [0.1, 9.99], white: [2, 255], exposure: [-5, 5],
  hue: [-180, 180], saturation: [-100, 100], lightness: [-100, 100], vibrance: [-100, 100], density: [0, 100],
};
const PHOTO_FILTERS = { 'Warming (85)': '#ec8a00', 'Warming (LBA)': '#fa9600', 'Cooling (80)': '#006dff', 'Cooling (LBB)': '#005dff', Sepia: '#ac7a33' };
const STYLES = { 'drop shadow': { distance: 12, size: 18, opacity: 60, angle: 120, color: '#000000' }, stroke: { size: 6, color: '#ffffff' }, 'outer glow': { size: 24, opacity: 75, color: '#ffe08a' } };
const FONTS = ['Segoe UI', 'Georgia', 'Impact', 'Arial Black', 'Courier New', 'Trebuchet MS'];
const FILTERS = ['Gaussian Blur', 'Motion Blur', 'Add Noise', 'Sharpen'];
const SWATCHES = ['#000000', '#ffffff', '#f2efea', '#1f2933', '#e23a2f', '#ff8a00', '#ffd23f', '#3ddc97', '#1fb5a8', '#00c2ff', '#2f80ed', '#7b61ff', '#ff3ea5', '#39ff14', '#ff5f1f', '#8a8a8a'];

// ------------------------------------------------------------- geometry
export function inPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? clamp(((px - ax) * dx + (py - ay) * dy) / L, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
export function edgeDist(pts, x, y, closed = true) {
  let d = Infinity;
  const n = pts.length;
  if (n === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]);
  for (let i = 0; i < (closed ? n : n - 1); i++) d = Math.min(d, segDist(x, y, pts[i], pts[(i + 1) % n]));
  return d;
}
const polyBox = pts => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
const polyArea = pts => Math.abs(pts.reduce((s, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
const hexRgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export function hsl(hex) {
  const rgb = hexRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map(v => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: s * 100, l: l * 100 };
}
const normHex = c => {
  const s = String(c ?? '').trim().toLowerCase();
  if (/^#?[0-9a-f]{6}$/.test(s)) return s.startsWith('#') ? s : '#' + s;
  if (/^#?[0-9a-f]{3}$/.test(s)) { const t = s.replace('#', ''); return '#' + [...t].map(ch => ch + ch).join(''); }
  const named = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#00a000', blue: '#0000ff', yellow: '#ffff00', orange: '#ff8a00', teal: '#1fb5a8', cyan: '#00ffff', magenta: '#ff00ff', pink: '#ff3ea5', purple: '#7b61ff', gray: '#808080', grey: '#808080' };
  if (named[s]) return named[s];
  throw new Error(`"${c}" is not a colour. Use a hex code like #1fb5a8.`);
};
const rgba = (hex, a) => { const [r, g, b] = hexRgb(hex) || [0, 0, 0]; return `rgba(${r},${g},${b},${a})`; };

let measureCtx = null;
export function textWidth(t) {
  const font = `${t.weight || 400} ${t.size}px "${t.font || 'Segoe UI'}", "Segoe UI", Arial, sans-serif`;
  if (typeof document !== 'undefined') {
    measureCtx ||= document.createElement('canvas').getContext('2d');
    measureCtx.font = font;
    return measureCtx.measureText(t.text).width + Math.max(0, (t.text.length - 1) * (t.tracking || 0) / 1000 * t.size);
  }
  return t.text.length * t.size * 0.56;
}

// Image canvases are painted once per source.
const imageCache = new Map();
// Photos load asynchronously; until one arrives a neutral placeholder stands in.
function imageCanvas(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const def = IMAGES[src];
  if (def.photo) {
    const img = photoImage(src);
    if (!img) {
      const ph = document.createElement('canvas');
      ph.width = 16; ph.height = 16;
      const c = ph.getContext('2d');
      c.fillStyle = '#7d8187'; c.fillRect(0, 0, 16, 16);
      return ph;
    }
    imageCache.set(src, img);
    return img;
  }
  const cv = document.createElement('canvas');
  cv.width = def.w; cv.height = def.h;
  def.draw(cv.getContext('2d'), def.w, def.h);
  imageCache.set(src, cv);
  return cv;
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

// ------------------------------------------------------------------ model
export function create(task, host) {
  const setup = task.setup || {};
  const state = {
    doc: { name: 'Untitled-1', w: 1200, h: 800, ppi: 72, mode: 'RGB', ...JSON.parse(JSON.stringify(setup.doc || {})) },
    layers: [],
    active: null,
    target: 'layer',
    selection: null,
    tool: setup.tool || 'move',
    fg: '#000000', bg: '#ffffff',
    brush: { size: 40, sampleAll: true },
    exports: [],
    counters: {},
    nextId: 1,
  };
  const ui = { drag: null, crop: null, cropRatio: 'Free', dialog: null, scroll: 0, hover: null, ants: 0, textAt: null, propTone: 'midtones', cache: null };
  // Repaint when a photo finishes loading.
  const offPhoto = onPhotoLoad(() => host.invalidate?.());

  // ---------------------------------------------------------- layer utils
  function nextName(base) { state.counters[base] = (state.counters[base] || 0) + 1; return base + ' ' + state.counters[base]; }
  function makeLayer(spec) {
    const l = {
      id: state.nextId++, name: spec.name || nextName(spec.type === 'text' ? 'Text' : spec.type === 'shape' ? (spec.shape === 'ellipse' ? 'Ellipse' : 'Rectangle') : spec.type === 'adjust' ? spec.adj : spec.type === 'fill' ? 'Color Fill' : 'Layer'),
      type: spec.type, visible: spec.visible ?? true, opacity: spec.opacity ?? 100, blend: spec.blend || 'normal',
      mask: spec.mask ? JSON.parse(JSON.stringify(spec.mask)) : null, clip: !!spec.clip, fx: JSON.parse(JSON.stringify(spec.fx || {})), group: spec.group || null,
    };
    if (spec.type === 'image') {
      const def = IMAGES[spec.src];
      if (!def) throw new Error('Unknown image ' + spec.src);
      Object.assign(l, { src: spec.src, x: spec.x ?? 0, y: spec.y ?? 0, w: spec.w ?? def.w, h: spec.h ?? def.h, rot: spec.rot || 0, flip: !!spec.flip, smart: !!spec.smart,
        tone: { exposure: 0, temp: 0, sat: 0, hue: 0, ...(spec.tone || {}) }, destructive: [], filters: [], heals: [], patches: [] });
      l.minScale = l.w / def.w;
    } else if (spec.type === 'pixel') {
      Object.assign(l, { strokes: [], fills: [], heals: [], patches: [], ...JSON.parse(JSON.stringify({ strokes: spec.strokes || [], fills: spec.fills || [] })) });
    } else if (spec.type === 'text') {
      Object.assign(l, { text: spec.text, x: spec.x ?? 0, y: spec.y ?? 0, size: spec.size || 48, font: spec.font || 'Segoe UI', weight: spec.weight || 700, color: spec.color || '#000000', tracking: spec.tracking || 0 });
    } else if (spec.type === 'shape') {
      Object.assign(l, { shape: spec.shape || 'rect', x: spec.x, y: spec.y, w: spec.w, h: spec.h, color: spec.color || '#888888', radius: spec.radius || 0, rot: 0 });
    } else if (spec.type === 'fill') {
      Object.assign(l, { color: spec.color || '#ffffff', gradient: spec.gradient ? { ...spec.gradient } : null });
    } else if (spec.type === 'adjust') {
      if (!ADJ[spec.adj]) throw new Error(`Unknown adjustment "${spec.adj}".`);
      Object.assign(l, { adj: spec.adj, params: { ...JSON.parse(JSON.stringify(ADJ[spec.adj])), ...JSON.parse(JSON.stringify(spec.params || {})) } });
    }
    return l;
  }
  for (const spec of setup.layers || [{ type: 'fill', name: 'Background', color: '#ffffff' }]) state.layers.push(makeLayer(spec));
  state.active = (setup.active ? state.layers.find(l => l.name === setup.active) : state.layers.at(-1))?.id ?? null;
  if (setup.counters) Object.assign(state.counters, setup.counters);

  const byRef = ref => {
    if (ref === undefined || ref === null || ref === '') {
      const a = state.layers.find(l => l.id === state.active);
      if (!a) throw new Error('Select a layer first.');
      return a;
    }
    const l = state.layers.find(l => l.id === Number(ref) && typeof ref === 'number') || state.layers.find(l => l.name.toLowerCase() === String(ref).trim().toLowerCase());
    if (!l) throw new Error(`There is no layer "${ref}". Layers: ${[...state.layers].reverse().map(l => l.name).join(', ')}.`);
    return l;
  };
  const active = () => state.layers.find(l => l.id === state.active) || null;
  const idx = l => state.layers.indexOf(l);
  const clipBase = l => { let i = idx(l); while (i > 0 && state.layers[i].clip) i--; return state.layers[i]; };
  const native = l => IMAGES[l.src];
  const num = (v, name) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${name} must be a number.`); return n; };

  // Bounds of a layer's content in document pixels (unrotated box plus rotation).
  function box(l) {
    if (l.type === 'image' || l.type === 'shape') return { x: l.x, y: l.y, w: l.w, h: l.h, rot: l.rot || 0 };
    if (l.type === 'text') return { x: l.x, y: l.y, w: textWidth(l), h: l.size * 1.2, rot: 0 };
    if (l.type === 'pixel') {
      const pts = [...l.strokes.flatMap(s => s.pts), ...l.fills.flatMap(f => (f.pts ? f.pts : rectPoly(0, 0, state.doc.w, state.doc.h))), ...l.heals.map(h => [h.x, h.y]), ...l.patches.flatMap(p => p.pts)];
      return pts.length ? { ...polyBox(pts), rot: 0 } : null;
    }
    return { x: 0, y: 0, w: state.doc.w, h: state.doc.h, rot: 0 };
  }
  function corners(b) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (b.rot || 0) * Math.PI / 180;
    return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]);
  }
  // Map a point in an image's normalized space to document pixels.
  function imgToDoc(l, u, v) {
    const x = l.x + (l.flip ? 1 - u : u) * l.w, y = l.y + v * l.h;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2, a = (l.rot || 0) * Math.PI / 180;
    return [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
  }
  function regionPoly(l, key) {
    const r = native(l)?.regions?.[key];
    return r ? r.map(([u, v]) => imgToDoc(l, u, v)) : null;
  }
  const isEmptyPixel = l => l.type === 'pixel' && !l.strokes.length && !l.fills.length && !l.heals.length && !l.patches.length;

  // Mask value 0..1 at a document point.
  function maskAt(m, x, y) {
    if (!m || m.enabled === false) return 1;
    let v;
    if (m.grad) {
      const [ax, ay] = m.grad.from, [bx, by] = m.grad.to;
      const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      v = 1 - clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L, 0, 1);
    } else if (m.kind === 'all') v = m.value;
    else {
      const inside = inPoly(m.pts, x, y), f = m.feather || 0;
      if (f > 0) { const d = edgeDist(m.pts, x, y); v = clamp(inside ? 0.5 + d / (2 * f) : 0.5 - d / (2 * f), 0, 1); }
      else v = inside ? 1 : 0;
      if (m.invert) v = 1 - v;
    }
    for (const s of m.strokes || []) if (edgeDist(s.pts, x, y, false) <= s.size / 2) v = s.value;
    return v;
  }
  const selPoly = () => state.selection?.pts || null;
  function selValueAt(x, y) {
    const s = state.selection;
    if (!s) return 1;
    return maskAt({ kind: 'poly', pts: s.pts, feather: s.feather, invert: s.inverted }, x, y);
  }

  // ---------------------------------------------------------- tone model
  // Net exposure (EV), temperature, saturation and hue applied to `target`'s
  // pixels at a document point: its own baked-in tone plus every visible
  // adjustment layer above it that reaches it (unclipped, or clipped to it),
  // weighted by that adjustment's opacity and mask.
  function adjEffect(l) {
    const p = l.params, e = { ev: 0, temp: 0, sat: 0, hue: 0, contrast: 0, bw: false };
    if (l.adj === 'Brightness/Contrast') { e.ev = p.brightness / 100; e.contrast = p.contrast; }
    else if (l.adj === 'Levels') { e.ev = Math.log2(255 / p.white) + 0.6 * Math.log2(p.gamma) - p.black / 255 * 0.5; e.contrast = p.black * 0.8 + (255 - p.white) * 0.4; }
    else if (l.adj === 'Exposure') e.ev = p.exposure;
    else if (l.adj === 'Hue/Saturation') { e.hue = p.hue; e.sat = p.saturation; e.ev = p.lightness / 100; }
    else if (l.adj === 'Vibrance') e.sat = p.vibrance * 0.6 + p.saturation;
    else if (l.adj === 'Black & White') { e.sat = -100; e.bw = true; }
    else if (l.adj === 'Photo Filter') { const warm = /Warming|Sepia/.test(p.filter) || (hsl(p.filter)?.h ?? 200) < 70; e.temp = (warm ? 1 : -1) * p.density * 0.8; }
    else if (l.adj === 'Color Balance') { for (const t of ['shadows', 'midtones', 'highlights']) e.temp += (p[t][0] * 0.3 - p[t][2] * 0.6) / 3; }
    else if (l.adj === 'Invert') e.ev = 0;
    return e;
  }
  function toneAt(target, x, y) {
    const t = target.type === 'image' ? target.tone : { exposure: 0, temp: 0, sat: 0, hue: 0 };
    const out = { ev: t.exposure, temp: t.temp, sat: t.sat, hue: t.hue, contrast: 0, bw: false, adjustments: [] };
    if (x === undefined) { const b = box(target); x = b.x + b.w / 2; y = b.y + b.h / 2; }
    const ti = idx(target);
    for (let i = ti + 1; i < state.layers.length; i++) {
      const l = state.layers[i];
      if (l.type !== 'adjust' || !l.visible) continue;
      if (l.clip && clipBase(l) !== target) continue;
      const wgt = l.opacity / 100 * maskAt(l.mask, x, y);
      if (wgt <= 0.01) continue;
      const e = adjEffect(l);
      out.ev += e.ev * wgt; out.temp += e.temp * wgt; out.sat += e.sat * wgt; out.hue += e.hue * wgt; out.contrast += e.contrast * wgt;
      if (e.bw && wgt > 0.5) out.bw = true;
      out.adjustments.push(l.name);
    }
    out.sat = clamp(out.sat, -100, 300);
    return out;
  }

  // Healed/patched: a spot is fixed if a visible heal on the image or on a
  // pixel layer above it (sampling all layers) covers it.
  function healsCovering(x, y, r, imgLayer) {
    const out = [];
    const ii = idx(imgLayer);
    for (const l of state.layers) {
      if (!l.visible || !(l === imgLayer || (l.type === 'pixel' && idx(l) > ii))) continue;
      for (const h of l.heals) if (Math.hypot(h.x - x, h.y - y) + r * 0.85 <= h.size / 2) out.push({ layer: l, heal: h });
    }
    return out;
  }

  // ---------------------------------------------------------- transforms
  function shiftLayer(l, dx, dy) {
    const sp = pts => pts.forEach(p => { p[0] += dx; p[1] += dy; });
    if ('x' in l && l.type !== 'fill') { l.x += dx; l.y += dy; }
    if (l.type === 'pixel') { l.strokes.forEach(s => sp(s.pts)); l.fills.forEach(f => f.pts && sp(f.pts)); l.heals.forEach(h => { h.x += dx; h.y += dy; }); l.patches.forEach(p => { sp(p.pts); }); }
    if (l.type === 'image') { l.heals.forEach(h => { h.x += dx; h.y += dy; }); l.patches.forEach(p => sp(p.pts)); }
    if (l.type === 'fill' && l.gradient) { sp([l.gradient.from, l.gradient.to]); }
    if (l.mask) { if (l.mask.pts) sp(l.mask.pts); if (l.mask.grad) sp([l.mask.grad.from, l.mask.grad.to]); (l.mask.strokes || []).forEach(s => sp(s.pts)); }
  }
  function scaleLayer(l, k) {
    const sp = pts => pts.forEach(p => { p[0] *= k; p[1] *= k; });
    if (l.type === 'image' || l.type === 'shape') { l.x *= k; l.y *= k; l.w *= k; l.h *= k; if (l.type === 'image' && !l.smart) l.minScale = Math.min(l.minScale, l.w / native(l).w); }
    if (l.type === 'text') { l.x *= k; l.y *= k; l.size *= k; }
    if (l.type === 'pixel') { l.strokes.forEach(s => { sp(s.pts); s.size *= k; }); l.fills.forEach(f => f.pts && sp(f.pts)); l.patches.forEach(p => sp(p.pts)); }
    if (l.heals) l.heals.forEach(h => { h.x *= k; h.y *= k; h.size *= k; });
    if (l.type === 'image') l.patches.forEach(p => sp(p.pts));
    if (l.type === 'fill' && l.gradient) sp([l.gradient.from, l.gradient.to]);
    if (l.mask) { if (l.mask.pts) sp(l.mask.pts); if (l.mask.feather) l.mask.feather *= k; if (l.mask.grad) sp([l.mask.grad.from, l.mask.grad.to]); (l.mask.strokes || []).forEach(s => { sp(s.pts); s.size *= k; }); }
    for (const s of Object.values(l.fx)) { if (s.size) s.size *= k; if (s.distance) s.distance *= k; }
  }
  // Masks, heals and patches are linked to their layer: when the layer moves,
  // scales, rotates or flips, they follow.
  function remapAttached(l, old) {
    const ca = Math.cos(-(old.rot || 0) * Math.PI / 180), sa = Math.sin(-(old.rot || 0) * Math.PI / 180);
    const ocx = old.x + old.w / 2, ocy = old.y + old.h / 2;
    const map = pt => {
      const x = ocx + (pt[0] - ocx) * ca - (pt[1] - ocy) * sa, y = ocy + (pt[0] - ocx) * sa + (pt[1] - ocy) * ca;
      let u = (x - old.x) / old.w; const v = (y - old.y) / old.h;
      if (old.flip) u = 1 - u;
      const q = imgToDoc(l, u, v);
      pt[0] = q[0]; pt[1] = q[1];
    };
    const k = l.w / old.w;
    if (l.mask) {
      if (l.mask.pts) l.mask.pts.forEach(map);
      if (l.mask.feather) l.mask.feather *= k;
      if (l.mask.grad) { map(l.mask.grad.from); map(l.mask.grad.to); }
      (l.mask.strokes || []).forEach(st => { st.pts.forEach(map); st.size *= k; });
    }
    (l.heals || []).forEach(h => { const q = [h.x, h.y]; map(q); h.x = q[0]; h.y = q[1]; h.size *= k; });
    (l.patches || []).forEach(pa => pa.pts.forEach(map));
  }
  function shiftAttached(l, dx, dy) {
    if (!l.mask || (!dx && !dy)) return;
    const sp = pts => pts.forEach(p => { p[0] += dx; p[1] += dy; });
    if (l.mask.pts) sp(l.mask.pts);
    if (l.mask.grad) sp([l.mask.grad.from, l.mask.grad.to]);
    (l.mask.strokes || []).forEach(st => sp(st.pts));
  }
  const requireSelection = () => { if (!state.selection) throw new Error('Make a selection first (Marquee tool, or Select ▸ Subject / Sky).'); return state.selection; };
  const pointArg = (v, name) => { if (!Array.isArray(v) || v.length !== 2) throw new Error(`${name} must be [x, y] in document pixels.`); return [num(v[0], name), num(v[1], name)]; };
  const insertAbove = (l, ref = active()) => { const i = ref ? idx(ref) + 1 : state.layers.length; state.layers.splice(i, 0, l); if (ref?.group) l.group = ref.group; state.active = l.id; state.target = 'layer'; return l; };
  const contentLayer = (l, what) => { if (l.type === 'adjust' || l.type === 'fill') throw new Error(`"${l.name}" is ${l.type === 'adjust' ? 'an adjustment' : 'a fill'} layer, it has no pixels to ${what}. Select a photo or pixel layer, or add a new empty layer.`); };

  // ---------------------------------------------------------------- actions
  const L = byRef;
  const actions = {
    select_tool: {
      args: `{ "tool": ${TOOLS.map(t => '"' + t[0] + '"').join(' | ')} }`,
      help: 'Click a tool in the toolbar on the left (or press its shortcut key).',
      transient: true,
      run({ tool }) { const t = TOOLS.find(x => x[0] === tool || x[2].toLowerCase() === String(tool).toLowerCase()); if (!t) throw new Error(`Unknown tool "${tool}".`); state.tool = t[0]; },
    },
    select_layer: {
      args: '{ "layer": "Background" }',
      help: 'Layers panel (bottom right): click a layer row. Click its mask thumbnail to edit the mask instead.',
      transient: true,
      run({ layer, target }) { const l = L(layer); state.active = l.id; state.target = target === 'mask' && l.mask ? 'mask' : 'layer'; },
    },
    edit_target: {
      args: '{ "target": "layer" | "mask" }',
      help: 'Layers panel: click the layer thumbnail (paint on pixels) or the mask thumbnail (paint on the mask).',
      transient: true,
      run({ target }) { const l = active(); if (target === 'mask' && !l?.mask) throw new Error('The active layer has no mask.'); state.target = target === 'mask' ? 'mask' : 'layer'; },
    },
    new_layer: {
      args: '{ "name": "Retouch" }  (optional; an empty pixel layer above the active one)',
      help: 'Layers panel: click ＋ at the bottom, or Layer ▸ New ▸ Layer (Shift+Ctrl+N).',
      run({ name }) { return insertAbove(makeLayer({ type: 'pixel', name: name || undefined })).name; },
    },
    duplicate_layer: {
      args: '{ "layer": "Background", "name": "After" }  (name optional)',
      help: 'Right-click a layer ▸ Duplicate Layer, or Ctrl+J.',
      run({ layer, name }) {
        const l = L(layer);
        const copy = JSON.parse(JSON.stringify(l));
        copy.id = state.nextId++;
        copy.name = name || l.name + ' copy';
        state.layers.splice(idx(l) + 1, 0, copy);
        state.active = copy.id; state.target = 'layer';
        return copy.name;
      },
    },
    delete_layer: {
      args: '{ "layer": "Layer 3" }',
      help: 'Layers panel: select the layer and click the trash can, or right-click ▸ Delete Layer.',
      run({ layer }) {
        const l = L(layer);
        if (state.layers.length === 1) throw new Error('A document needs at least one layer.');
        const i = idx(l);
        state.layers.splice(i, 1);
        if (state.layers[i]?.clip && (i === 0 || !state.layers[i - 1])) state.layers[i].clip = false;
        state.active = (state.layers[Math.min(i, state.layers.length - 1)] || state.layers[0]).id;
        state.target = 'layer';
      },
    },
    rename_layer: {
      args: '{ "layer": "Layer 1", "name": "Title" }',
      help: 'Layers panel: double-click a layer name and type.',
      run({ layer, name }) { const l = L(layer); const n = String(name ?? '').trim(); if (!n) throw new Error('Type a name.'); l.name = n; },
    },
    set_layer: {
      args: '{ "layer": "Logo", "opacity": 50, "blend": "screen", "visible": true }  (any subset; blend: ' + BLENDS.join(', ') + ')',
      help: 'Layers panel: the blend-mode menu and Opacity field above the layer list; the eye icon toggles visibility.',
      run({ layer, opacity, blend, visible }) {
        const l = L(layer);
        if (opacity !== undefined) l.opacity = clamp(Math.round(num(opacity, 'opacity')), 0, 100);
        if (blend !== undefined) { const b = String(blend).toLowerCase().replace(/\s+/g, '-'); if (!BLENDS.includes(b)) throw new Error(`Unknown blend mode "${blend}". Modes: ${BLENDS.join(', ')}.`); l.blend = b; }
        if (visible !== undefined) l.visible = !!visible;
      },
    },
    reorder_layer: {
      args: '{ "layer": "Shadow", "to": "up" | "down" | "top" | "bottom", "below": "Product", "above": "Backdrop" }  (use one of to / below / above)',
      help: 'Layers panel: drag a layer row up or down (or Ctrl+[ and Ctrl+]).',
      run({ layer, to, below, above }) {
        const l = L(layer);
        const i = idx(l);
        state.layers.splice(i, 1);
        let j;
        if (below !== undefined) j = idx(L(below));
        else if (above !== undefined) j = idx(L(above)) + 1;
        else if (to === 'top') j = state.layers.length;
        else if (to === 'bottom') j = 0;
        else if (to === 'up') j = Math.min(state.layers.length, i + 1);
        else if (to === 'down') j = Math.max(0, i - 1);
        else { state.layers.splice(i, 0, l); throw new Error('Say where: "to": "up" | "down" | "top" | "bottom", or "below"/"above" another layer.'); }
        state.layers.splice(j, 0, l);
        if (state.layers[0].clip) state.layers[0].clip = false;
      },
    },
    transform: {
      args: '{ "layer": "Photo", "x": 0, "y": 0, "width": 1200, "height": 800, "scale": 50, "rotate": 3.5, "flip": true }  (any subset; x,y = top-left in px; scale = % of the original size, keeps proportions; rotate = degrees clockwise)',
      help: 'Move tool: drag on the canvas to move. Edit ▸ Free Transform (Ctrl+T) or the Properties panel X / Y / W / H / angle fields to resize and rotate.',
      run({ layer, x, y, width, height, scale, rotate, flip }) {
        const l = L(layer);
        if (!['image', 'shape', 'text'].includes(l.type)) throw new Error(`"${l.name}" can't be transformed. Transform photo, shape or text layers.`);
        const old = { x: l.x, y: l.y, w: l.w, h: l.h, rot: l.rot || 0, flip: !!l.flip };
        if (l.type === 'text') {
          if (scale !== undefined) l.size = Math.max(2, l.size * num(scale, 'scale') / 100);
          if (height !== undefined) l.size = Math.max(2, num(height, 'height') / 1.2);
          if (width !== undefined) l.size = Math.max(2, l.size * num(width, 'width') / textWidth(l));
        } else {
          if (scale !== undefined) {
            const k = num(scale, 'scale') / 100;
            if (!(k > 0)) throw new Error('scale must be above 0.');
            const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
            const base = l.type === 'image' ? native(l) : { w: l.w, h: l.h };
            l.w = base.w * k; l.h = base.h * k; l.x = cx - l.w / 2; l.y = cy - l.h / 2;
          }
          if (width !== undefined) { const v = num(width, 'width'); if (!(v > 0)) throw new Error('width must be above 0.'); l.w = v; }
          if (height !== undefined) { const v = num(height, 'height'); if (!(v > 0)) throw new Error('height must be above 0.'); l.h = v; }
          if (rotate !== undefined) l.rot = Math.round(num(rotate, 'rotate') * 100) / 100;
          if (flip) l.flip = !l.flip;
          if (l.type === 'image' && !l.smart) l.minScale = Math.min(l.minScale, l.w / native(l).w, l.h / native(l).h);
        }
        if (x !== undefined) l.x = num(x, 'x');
        if (y !== undefined) l.y = num(y, 'y');
        if (l.type === 'text') shiftAttached(l, l.x - old.x, l.y - old.y);
        else remapAttached(l, old);
      },
    },
    align: {
      args: '{ "layer": "Title", "horizontal": "left" | "center" | "right", "vertical": "top" | "middle" | "bottom" }  (to the canvas, or to the selection if there is one)',
      help: 'Move tool: the align buttons in the options bar at the top.',
      run({ layer, horizontal, vertical }) {
        const l = L(layer);
        if (!['image', 'shape', 'text'].includes(l.type)) throw new Error(`Align works on photo, shape and text layers; "${l.name}" is ${l.type === 'adjust' ? 'an adjustment' : 'a ' + l.type} layer.`);
        const b = polyBox(corners(box(l)));
        const ref = state.selection ? polyBox(state.selection.pts) : { x: 0, y: 0, w: state.doc.w, h: state.doc.h };
        let dx = 0, dy = 0;
        if (horizontal === 'left') dx = ref.x - b.x; else if (horizontal === 'center') dx = ref.x + ref.w / 2 - (b.x + b.w / 2); else if (horizontal === 'right') dx = ref.x + ref.w - (b.x + b.w);
        if (vertical === 'top') dy = ref.y - b.y; else if (vertical === 'middle') dy = ref.y + ref.h / 2 - (b.y + b.h / 2); else if (vertical === 'bottom') dy = ref.y + ref.h - (b.y + b.h);
        if (!horizontal && !vertical) throw new Error('Give "horizontal" and/or "vertical".');
        l.x += dx; l.y += dy;
        shiftAttached(l, dx, dy);
        (l.heals || []).forEach(h => { h.x += dx; h.y += dy; });
        (l.patches || []).forEach(pa => pa.pts.forEach(pt => { pt[0] += dx; pt[1] += dy; }));
      },
    },
    add_adjustment: {
      args: `{ "type": ${Object.keys(ADJ).map(k => '"' + k + '"').join(' | ')}, "clip": false, ...settings }  (e.g. "brightness": 40, "saturation": -100, "hue": 180, "filter": "Warming (85)", "density": 35). Goes above the active layer; an active selection becomes its mask.`,
      help: 'Layers panel: the half-filled circle ◑ at the bottom, or Layer ▸ New Adjustment Layer. Its settings appear in the Properties panel.',
      run({ type, clip, name, ...params }) {
        const adj = Object.keys(ADJ).find(k => k.toLowerCase() === String(type).toLowerCase());
        if (!adj) throw new Error(`Unknown adjustment "${type}". Types: ${Object.keys(ADJ).join(', ')}.`);
        const l = insertAbove(makeLayer({ type: 'adjust', adj, name }));
        setParams(l, params);
        if (state.selection) { l.mask = { kind: 'poly', pts: JSON.parse(JSON.stringify(state.selection.pts)), feather: state.selection.feather || 0, invert: !!state.selection.inverted, strokes: [] }; state.selection = null; }
        if (clip) setClip(l, true);
        return l.name;
      },
    },
    set_adjustment: {
      args: '{ "layer": "Hue/Saturation 1", "hue": 170, "saturation": 20 }  (Color Balance: "tone": "shadows" | "midtones" | "highlights", "cyan_red", "magenta_green", "yellow_blue"; Photo Filter: "filter", "density")',
      help: 'Select the adjustment layer; drag the sliders in the Properties panel.',
      run({ layer, ...params }) {
        const l = L(layer);
        if (l.type !== 'adjust') throw new Error(`"${l.name}" is not an adjustment layer.`);
        setParams(l, params);
      },
    },
    add_fill_layer: {
      args: '{ "kind": "solid" | "gradient", "color": "#f2efea", "from_color": "#1a1a40", "to_color": "#ff3ea5", "angle": 90, "name": "Backdrop" }',
      help: 'Layers panel: ◑ ▸ Solid Color… or Gradient…, or Layer ▸ New Fill Layer. Placed above the active layer.',
      run({ kind = 'solid', color, from_color, to_color, angle = 90, name }) {
        const isGrad = kind === 'gradient';
        const l = makeLayer({ type: 'fill', name: name || nextName(isGrad ? 'Gradient Fill' : 'Color Fill') });
        if (isGrad) {
          const a = num(angle, 'angle') * Math.PI / 180, cx = state.doc.w / 2, cy = state.doc.h / 2, r = Math.hypot(state.doc.w, state.doc.h) / 2;
          l.gradient = { from: [cx - Math.cos(a) * r, cy + Math.sin(a) * r], to: [cx + Math.cos(a) * r, cy - Math.sin(a) * r], colors: [normHex(from_color || state.fg), normHex(to_color || state.bg)] };
          l.color = l.gradient.colors[0];
        } else l.color = normHex(color || state.fg);
        insertAbove(l);
        if (state.selection) { l.mask = { kind: 'poly', pts: JSON.parse(JSON.stringify(state.selection.pts)), feather: state.selection.feather || 0, invert: !!state.selection.inverted, strokes: [] }; state.selection = null; }
        return l.name;
      },
    },
    set_fill: {
      args: '{ "layer": "Color Fill 1", "color": "#202020" }  (or "from_color"/"to_color" for gradient fills)',
      help: 'Double-click the fill layer thumbnail, or use the colour swatch in the Properties panel.',
      run({ layer, color, from_color, to_color }) {
        const l = L(layer);
        if (l.type === 'shape') { if (color) l.color = normHex(color); return; }
        if (l.type !== 'fill') throw new Error(`"${l.name}" is not a fill or shape layer.`);
        if (l.gradient) { if (from_color) l.gradient.colors[0] = normHex(from_color); if (to_color) l.gradient.colors[1] = normHex(to_color); l.color = l.gradient.colors[0]; }
        else if (color) l.color = normHex(color);
      },
    },
    select: {
      args: '{ "shape": "rect" | "ellipse", "x": 100, "y": 80, "width": 400, "height": 300, "feather": 0 }  (document pixels)',
      help: 'Rectangular or Elliptical Marquee tool: drag on the canvas. Feather is in the options bar.',
      run({ shape = 'rect', x, y, width, height, feather = 0 }) {
        const [X, Y, Wd, Ht] = [num(x, 'x'), num(y, 'y'), num(width, 'width'), num(height, 'height')];
        if (!(Wd > 0 && Ht > 0)) throw new Error('Selection width and height must be above 0.');
        state.selection = { shape, pts: shape === 'ellipse' ? ellipsePoly(X + Wd / 2, Y + Ht / 2, Wd / 2, Ht / 2, 48) : rectPoly(X, Y, Wd, Ht), feather: Math.max(0, num(feather, 'feather')), inverted: false };
      },
    },
    select_subject: {
      args: '{ "layer": "Photo" }  (optional; uses the active photo layer)',
      help: 'Select ▸ Subject, or "Select Subject" in the options bar of a selection tool.',
      run({ layer }) {
        const l = layer ? L(layer) : active();
        if (l?.type !== 'image') throw new Error('Select Subject works on a photo layer. Select the photo in the Layers panel first.');
        const pts = regionPoly(l, 'subject');
        if (!pts) throw new Error(`Couldn't find a clear subject in "${l.name}".`);
        state.selection = { shape: 'subject', pts, feather: 0, inverted: false };
      },
    },
    select_sky: {
      args: '{ "layer": "Background" }  (optional)',
      help: 'Select ▸ Sky.',
      run({ layer }) {
        const l = layer ? L(layer) : active();
        const cands = l?.type === 'image' && regionPoly(l, 'sky') ? [l] : state.layers.filter(x => x.type === 'image' && x.visible && regionPoly(x, 'sky'));
        if (!cands.length) throw new Error('No sky found in the selected photo.');
        state.selection = { shape: 'sky', pts: regionPoly(cands[0], 'sky'), feather: 0, inverted: false };
      },
    },
    select_all: { args: '{}', help: 'Select ▸ All (Ctrl+A).', run() { state.selection = { shape: 'rect', pts: rectPoly(0, 0, state.doc.w, state.doc.h), feather: 0, inverted: false }; } },
    deselect: { args: '{}', help: 'Select ▸ Deselect (Ctrl+D).', run() { state.selection = null; } },
    invert_selection: { args: '{}', help: 'Select ▸ Inverse (Shift+Ctrl+I).', run() { const s = requireSelection(); s.inverted = !s.inverted; } },
    feather_selection: {
      args: '{ "radius": 60 }',
      help: 'Select ▸ Modify ▸ Feather…',
      run({ radius }) { const s = requireSelection(); s.feather = Math.max(0, num(radius, 'radius')); },
    },
    add_mask: {
      args: '{ "layer": "Sky", "mode": "reveal selection" | "hide selection" | "reveal all" | "hide all" }  (default: reveal selection if there is one, else reveal all)',
      help: 'Layers panel: the ◐ mask button at the bottom (Alt-click hides), or Layer ▸ Layer Mask.',
      run({ layer, mode }) {
        const l = L(layer);
        if (l.mask) throw new Error(`"${l.name}" already has a mask. Edit it, or delete it first.`);
        const m = mode || (state.selection ? 'reveal selection' : 'reveal all');
        if (/selection/.test(m)) {
          const s = requireSelection();
          l.mask = { kind: 'poly', pts: JSON.parse(JSON.stringify(s.pts)), feather: s.feather || 0, invert: !!s.inverted !== /hide/.test(m), strokes: [] };
          state.selection = null;
        } else if (m === 'reveal all' || m === 'hide all') l.mask = { kind: 'all', value: m === 'reveal all' ? 1 : 0, strokes: [] };
        else throw new Error('mode is "reveal selection", "hide selection", "reveal all" or "hide all".');
        state.active = l.id; state.target = 'mask';
      },
    },
    invert_mask: {
      args: '{ "layer": "Black & White 1" }',
      help: 'Select the mask thumbnail, then Image ▸ Adjustments ▸ Invert (Ctrl+I), or "Invert" in the Properties panel.',
      run({ layer }) {
        const l = L(layer);
        if (!l.mask) throw new Error(`"${l.name}" has no mask.`);
        const m = l.mask;
        if (m.grad) [m.grad.from, m.grad.to] = [m.grad.to, m.grad.from];
        else if (m.kind === 'all') m.value = 1 - m.value;
        else m.invert = !m.invert;
        (m.strokes || []).forEach(s => { s.value = 1 - s.value; });
      },
    },
    delete_mask: {
      args: '{ "layer": "Photo" }',
      help: 'Right-click the mask thumbnail ▸ Delete Layer Mask.',
      run({ layer }) { const l = L(layer); if (!l.mask) throw new Error(`"${l.name}" has no mask.`); l.mask = null; state.target = 'layer'; },
    },
    set_mask: {
      args: '{ "layer": "Vignette", "feather": 80 }',
      help: 'Select the mask, then the Feather slider in the Properties panel.',
      run({ layer, feather }) { const l = L(layer); if (!l.mask) throw new Error(`"${l.name}" has no mask.`); if (feather !== undefined) l.mask.feather = Math.max(0, num(feather, 'feather')); },
    },
    set_clipping: {
      args: '{ "layer": "Photo Filter 1", "clip": true }',
      help: 'Alt-click the line between two layers, or right-click ▸ Create Clipping Mask (clips to the layer directly below).',
      run({ layer, clip = true }) { setClip(L(layer), !!clip); },
    },
    group_layers: {
      args: '{ "layers": ["Title", "Subtitle"], "name": "Text" }',
      help: 'Ctrl-click layers to select several, then click the folder button at the bottom of the Layers panel (Ctrl+G).',
      run({ layers, name }) {
        if (!Array.isArray(layers) || !layers.length) throw new Error('List the layers to group.');
        const ls = [...new Set(layers.map(L))].sort((a, b) => idx(a) - idx(b));
        const g = String(name || nextName('Group')).trim();
        const top = idx(ls.at(-1));
        for (const l of ls) { l.group = g; }
        // Gather members so the group is contiguous under its topmost member.
        const rest = state.layers.filter(l => !ls.includes(l));
        const at = rest.indexOf(state.layers[top + 1]);
        rest.splice(at < 0 ? rest.length : at, 0, ...ls);
        state.layers = rest;
        for (const l of state.layers) if (l.clip && idx(l) === 0) l.clip = false;
        return g;
      },
    },
    ungroup: {
      args: '{ "group": "Text" }',
      help: 'Select the group and Layer ▸ Ungroup Layers (Shift+Ctrl+G).',
      run({ group }) { const ls = state.layers.filter(l => (l.group || '').toLowerCase() === String(group).toLowerCase()); if (!ls.length) throw new Error(`No group "${group}".`); ls.forEach(l => { l.group = null; }); },
    },
    add_text: {
      args: '{ "text": "OPEN LATE", "x": 100, "y": 80, "size": 96, "color": "#ff3ea5", "font": "Impact", "weight": 700, "name": "Title" }  (x,y = top-left in px)',
      help: 'Type tool (T): click on the canvas and type. Font, size and colour are in the options bar.',
      run({ text, x = 0, y = 0, size = 72, color, font, weight, name }) {
        const t = String(text ?? '').trim();
        if (!t) throw new Error('Type some text.');
        const f = font ? FONTS.find(F => F.toLowerCase() === String(font).toLowerCase()) : 'Segoe UI';
        if (!f) throw new Error(`Font "${font}" isn't installed. Fonts: ${FONTS.join(', ')}.`);
        const l = makeLayer({ type: 'text', text: t, x: num(x, 'x'), y: num(y, 'y'), size: Math.max(4, num(size, 'size')), color: normHex(color || state.fg), font: f, weight: weight ? num(weight, 'weight') : 700, name: name || t.slice(0, 24) });
        insertAbove(l);
        return l.name;
      },
    },
    edit_text: {
      args: '{ "layer": "Title", "text": "NEW TEXT", "size": 120, "color": "#ffffff", "font": "Impact", "weight": 800 }  (any subset)',
      help: 'Select the text layer; change the text, size, font or colour in the Properties panel or options bar.',
      run({ layer, text, size, color, font, weight }) {
        const l = L(layer);
        if (l.type !== 'text') throw new Error(`"${l.name}" is not a text layer.`);
        if (text !== undefined) { const t = String(text).trim(); if (!t) throw new Error('Text cannot be empty.'); l.text = t; }
        if (size !== undefined) l.size = Math.max(4, num(size, 'size'));
        if (color !== undefined) l.color = normHex(color);
        if (font !== undefined) { const f = FONTS.find(F => F.toLowerCase() === String(font).toLowerCase()); if (!f) throw new Error(`Font "${font}" isn't installed. Fonts: ${FONTS.join(', ')}.`); l.font = f; }
        if (weight !== undefined) l.weight = num(weight, 'weight');
      },
    },
    add_shape: {
      args: '{ "shape": "rect" | "ellipse", "x": 40, "y": 40, "width": 200, "height": 80, "color": "#ffd23f", "radius": 12, "name": "Badge" }',
      help: 'Rectangle (U) or Ellipse tool: drag on the canvas. Fill colour is in the options bar.',
      run({ shape = 'rect', x, y, width, height, color, radius = 0, name }) {
        const l = makeLayer({ type: 'shape', shape: shape === 'ellipse' ? 'ellipse' : 'rect', x: num(x, 'x'), y: num(y, 'y'), w: num(width, 'width'), h: num(height, 'height'), color: normHex(color || state.fg), radius: num(radius, 'radius'), name });
        if (!(l.w > 0 && l.h > 0)) throw new Error('Shape width and height must be above 0.');
        insertAbove(l);
        return l.name;
      },
    },
    add_style: {
      args: '{ "layer": "Title", "style": "drop shadow" | "stroke" | "outer glow", "size": 24, "color": "#ff3ea5", "opacity": 80, "distance": 12, "angle": 120 }',
      help: 'Layers panel: the fx button at the bottom, or double-click a layer, then pick a style.',
      run({ layer, style, ...o }) {
        const l = L(layer);
        const st = Object.keys(STYLES).find(k => k === String(style).toLowerCase());
        if (!st) throw new Error(`Unknown style "${style}". Styles: ${Object.keys(STYLES).join(', ')}.`);
        if (l.type === 'adjust') throw new Error('Adjustment layers cannot have layer styles.');
        const cur = { ...STYLES[st], ...(l.fx[st] || {}) };
        for (const [k, v] of Object.entries(o)) {
          if (!(k in cur)) continue;
          cur[k] = k === 'color' ? normHex(v) : num(v, k);
        }
        if (cur.opacity !== undefined) cur.opacity = clamp(cur.opacity, 0, 100);
        l.fx[st] = cur;
      },
    },
    remove_style: {
      args: '{ "layer": "Title", "style": "stroke" }',
      help: 'Layers panel: drag the effect to the trash, or right-click ▸ Clear Layer Style.',
      run({ layer, style }) { const l = L(layer); const st = String(style).toLowerCase(); if (!l.fx[st]) throw new Error(`"${l.name}" has no ${style}.`); delete l.fx[st]; },
    },
    spot_heal: {
      args: '{ "x": 430, "y": 418, "size": 40 }  (document pixels; heals on the active layer — on an empty layer it samples all layers)',
      help: 'Spot Healing Brush (J): set the brush size in the options bar and click each spot.',
      run({ x, y, size }) {
        const l = active();
        if (!l) throw new Error('Select a layer first.');
        contentLayer(l, 'heal');
        if (l.type === 'text' || l.type === 'shape') throw new Error(`"${l.name}" is a ${l.type} layer. Heal on the photo, or on an empty layer above it with Sample All Layers on.`);
        if (l.type === 'pixel' && !state.brush.sampleAll) throw new Error('This layer is empty. Turn on "Sample All Layers" in the options bar, or select the photo.');
        const sz = size === undefined ? state.brush.size : Math.max(2, num(size, 'size'));
        l.heals.push({ x: num(x, 'x'), y: num(y, 'y'), size: sz });
      },
    },
    content_aware_fill: {
      args: '{}  (fills the selection on the active layer, using its surroundings)',
      help: 'Make a selection around the object, then Edit ▸ Content-Aware Fill (or Shift+Backspace). Works on an empty layer too.',
      run() {
        const s = requireSelection();
        if (s.inverted) throw new Error('Content-Aware Fill needs a selection around the object, not an inverted one.');
        const l = active();
        if (!l) throw new Error('Select a layer first.');
        contentLayer(l, 'fill');
        if (l.type === 'text' || l.type === 'shape') throw new Error(`"${l.name}" is a ${l.type} layer. Use the photo, or an empty layer above it.`);
        l.patches.push({ pts: JSON.parse(JSON.stringify(s.pts)) });
        state.selection = null;
      },
    },
    fill: {
      args: '{ "color": "#000000" }  (fills the selection, or the whole layer, on the active pixel layer)',
      help: 'Edit ▸ Fill… (Shift+F5) with a colour, or Alt+Backspace to fill with the foreground colour.',
      run({ color }) {
        const l = active();
        if (l?.type !== 'pixel') throw new Error('Fill paints onto a pixel layer. Add a new empty layer (＋) first.');
        const s = state.selection;
        l.fills.push({ color: normHex(color || state.fg), pts: s && !s.inverted ? JSON.parse(JSON.stringify(s.pts)) : null, inverted: !!s?.inverted, feather: s?.feather || 0 });
      },
    },
    gradient: {
      args: '{ "from": [0, 0], "to": [0, 800], "start_color": "#000000", "end_color": "#ffffff" }  (on the active pixel layer; or on its mask when the mask is targeted: white→black)',
      help: 'Gradient tool (G): drag across the canvas from start to end.',
      run({ from, to, start_color, end_color }) {
        const l = active();
        const a = pointArg(from, 'from'), b = pointArg(to, 'to');
        if (state.target === 'mask' && l?.mask) { l.mask.grad = { from: a, to: b }; l.mask.strokes = []; return; }
        if (l?.type !== 'pixel') throw new Error('Drag gradients on a pixel layer or on a layer mask (click the mask thumbnail first).');
        l.fills.push({ gradient: { from: a, to: b, colors: [normHex(start_color || state.fg), normHex(end_color || state.bg)] }, pts: null });
      },
    },
    brush: {
      args: '{ "points": [[100,100],[220,140]], "size": 40, "color": "#000000" }  (paints on the active pixel layer, or on its mask when targeted: black hides, white reveals)',
      help: 'Brush tool (B): drag on the canvas. Size is in the options bar; colour is the foreground swatch.',
      run({ points, size, color }) {
        const l = active();
        if (!Array.isArray(points) || !points.length) throw new Error('points is a list of [x, y] positions.');
        const pts = points.map((p, i) => pointArg(p, `points[${i}]`));
        const sz = size === undefined ? state.brush.size : Math.max(1, num(size, 'size'));
        const col = normHex(color || state.fg);
        if (state.target === 'mask' && l?.mask) { (l.mask.strokes ||= []).push({ pts, size: sz, value: (hsl(col)?.l ?? 0) >= 50 ? 1 : 0 }); return; }
        if (l?.type !== 'pixel') throw new Error('The brush paints on a pixel layer or a layer mask. Add an empty layer (＋), or click a mask thumbnail.');
        l.strokes.push({ pts, size: sz, color: col });
      },
    },
    apply_filter: {
      args: `{ "layer": "Background", "filter": ${FILTERS.map(f => '"' + f + '"').join(' | ')}, "amount": 8 }`,
      help: 'Filter menu. On a Smart Object the filter stays editable as a Smart Filter.',
      run({ layer, filter, amount = 5 }) {
        const l = L(layer);
        if (l.type !== 'image') throw new Error('Filters apply to photo layers.');
        const f = FILTERS.find(F => F.toLowerCase() === String(filter).toLowerCase());
        if (!f) throw new Error(`Unknown filter "${filter}". Filters: ${FILTERS.join(', ')}.`);
        l.filters.push({ name: f, amount: clamp(num(amount, 'amount'), 0, 100) });
      },
    },
    image_adjustment: {
      args: '{ "layer": "Background", "type": "Brightness/Contrast", "brightness": 40 }  (DESTRUCTIVE: changes the photo\'s pixels directly)',
      help: 'Image ▸ Adjustments ▸ … applies directly to the selected layer\'s pixels (not an adjustment layer).',
      run({ layer, type, ...params }) {
        const l = L(layer);
        if (l.type !== 'image') throw new Error('Image ▸ Adjustments needs a photo layer selected.');
        const adj = Object.keys(ADJ).find(k => k.toLowerCase() === String(type).toLowerCase());
        if (!adj) throw new Error(`Unknown adjustment "${type}".`);
        const tmp = makeLayer({ type: 'adjust', adj });
        state.nextId--;
        setParams(tmp, params);
        const e = adjEffect(tmp);
        l.tone.exposure += e.ev; l.tone.temp += e.temp; l.tone.sat = clamp(l.tone.sat + e.sat, -100, 300); l.tone.hue += e.hue;
        l.destructive.push({ adj, params: tmp.params });
      },
    },
    convert_to_smart: {
      args: '{ "layer": "Photo" }',
      help: 'Right-click the layer ▸ Convert to Smart Object. Smart Objects can be scaled down and back up without losing quality.',
      run({ layer }) { const l = L(layer); if (l.type !== 'image') throw new Error('Only photo layers can be converted here.'); l.smart = true; },
    },
    crop: {
      args: '{ "x": 60, "y": 40, "width": 1480, "height": 925 }  (document pixels)',
      help: 'Crop tool (C): drag the crop box (pick a ratio in the options bar), then press Enter or ✓.',
      run({ x, y, width, height }) {
        const [X, Y, Wd, Ht] = [num(x, 'x'), num(y, 'y'), Math.round(num(width, 'width')), Math.round(num(height, 'height'))];
        if (!(Wd >= 8 && Ht >= 8)) throw new Error('The crop is too small.');
        for (const l of state.layers) shiftLayer(l, -X, -Y);
        state.doc.w = Wd; state.doc.h = Ht; state.selection = null;
      },
    },
    canvas_size: {
      args: '{ "width": 1080, "height": 1080, "anchor": "center" | "top-left" | "top" | "bottom-right" ... }',
      help: 'Image ▸ Canvas Size… (Alt+Ctrl+C). Content stays the same size; the canvas grows or is trimmed around the anchor.',
      run({ width, height, anchor = 'center' }) {
        const Wd = Math.round(num(width ?? state.doc.w, 'width')), Ht = Math.round(num(height ?? state.doc.h, 'height'));
        if (!(Wd >= 8 && Ht >= 8 && Wd <= 12000 && Ht <= 12000)) throw new Error('Canvas must be 8–12000 px on each side.');
        const a = String(anchor).toLowerCase();
        const fx = /left/.test(a) ? 0 : /right/.test(a) ? 1 : 0.5, fy = /top/.test(a) ? 0 : /bottom/.test(a) ? 1 : 0.5;
        const dx = (Wd - state.doc.w) * fx, dy = (Ht - state.doc.h) * fy;
        for (const l of state.layers) shiftLayer(l, dx, dy);
        state.doc.w = Wd; state.doc.h = Ht; state.selection = null;
      },
    },
    image_size: {
      args: '{ "width": 1650, "ppi": 300, "resample": true }  (width or height in px keeps proportions; with resample false only the ppi changes)',
      help: 'Image ▸ Image Size… (Alt+Ctrl+I).',
      run({ width, height, ppi, resample = true }) {
        const d = state.doc;
        if (!resample) { if (ppi === undefined) throw new Error('Without resampling you can only change the resolution (ppi).'); d.ppi = num(ppi, 'ppi'); return; }
        let k = 1;
        if (width !== undefined) k = num(width, 'width') / d.w;
        else if (height !== undefined) k = num(height, 'height') / d.h;
        else if (ppi !== undefined) k = num(ppi, 'ppi') / d.ppi;
        if (!(k > 0.01 && k < 20)) throw new Error('That size is out of range.');
        if (ppi !== undefined) d.ppi = num(ppi, 'ppi');
        for (const l of state.layers) scaleLayer(l, k);
        if (state.selection) state.selection = null;
        d.w = Math.round(d.w * k); d.h = Math.round(d.h * k);
      },
    },
    set_mode: {
      args: '{ "mode": "RGB" | "CMYK" | "Grayscale" }',
      help: 'Image ▸ Mode.',
      run({ mode }) { const m = ['RGB', 'CMYK', 'Grayscale'].find(x => x.toLowerCase() === String(mode).toLowerCase()); if (!m) throw new Error('Mode is RGB, CMYK or Grayscale.'); state.doc.mode = m; },
    },
    set_color: {
      args: '{ "foreground": "#000000", "background": "#ffffff" }  (either)',
      help: 'Click the foreground / background swatches at the bottom of the toolbar; press X to swap, D for black/white.',
      run({ foreground, background }) { if (foreground !== undefined) state.fg = normHex(foreground); if (background !== undefined) state.bg = normHex(background); },
    },
    set_brush: {
      args: '{ "size": 40, "sample_all": true }',
      help: 'Options bar of the Brush / Spot Healing tools.',
      transient: true,
      run({ size, sample_all }) { if (size !== undefined) state.brush.size = clamp(num(size, 'size'), 1, 2000); if (sample_all !== undefined) state.brush.sampleAll = !!sample_all; },
    },
    export: {
      args: '{ "format": "JPG" | "PNG" | "WEBP", "quality": 85, "width": 1280, "name": "thumbnail" }  (width optional: scales the exported copy)',
      help: 'File ▸ Export ▸ Export As… (Alt+Shift+Ctrl+W).',
      run({ format = 'PNG', quality = 90, width, name }) {
        const f = ['JPG', 'PNG', 'WEBP'].find(x => x === String(format).toUpperCase().replace('JPEG', 'JPG'));
        if (!f) throw new Error('Export as JPG, PNG or WEBP.');
        const w = width ? Math.round(num(width, 'width')) : state.doc.w;
        const h = Math.round(w * state.doc.h / state.doc.w);
        state.exports.push({ format: f, quality: clamp(Math.round(num(quality, 'quality')), 1, 100), w, h, name: String(name || state.doc.name) });
        return `${name || state.doc.name}.${f.toLowerCase()} (${w}×${h})`;
      },
    },
  };

  function setParams(l, params) {
    const p = l.params;
    const tone = params.tone ? String(params.tone).toLowerCase() : null;
    for (const [k0, v] of Object.entries(params)) {
      const k = k0.toLowerCase();
      if (k === 'tone' || v === undefined) continue;
      if (l.adj === 'Color Balance' && ['cyan_red', 'magenta_green', 'yellow_blue'].includes(k)) {
        const t = tone || 'midtones';
        if (!p[t]) throw new Error('tone is "shadows", "midtones" or "highlights".');
        p[t][['cyan_red', 'magenta_green', 'yellow_blue'].indexOf(k)] = clamp(Math.round(num(v, k)), -100, 100);
        continue;
      }
      if (l.adj === 'Photo Filter' && k === 'filter') {
        const f = Object.keys(PHOTO_FILTERS).find(n => n.toLowerCase() === String(v).toLowerCase()) || Object.keys(PHOTO_FILTERS).find(n => n.toLowerCase().startsWith(String(v).toLowerCase()));
        if (f) p.filter = f;
        else p.filter = normHex(v);
        continue;
      }
      if (!(k in p)) throw new Error(`${l.adj} has no "${k0}" setting. Settings: ${l.adj === 'Color Balance' ? 'tone, cyan_red, magenta_green, yellow_blue' : Object.keys(p).join(', ') || 'none'}.`);
      const r = ADJ_RANGES[k];
      p[k] = r ? clamp(num(v, k), r[0], r[1]) : num(v, k);
      p[k] = k === 'gamma' ? Math.round(p[k] * 100) / 100 : k === 'exposure' ? Math.round(p[k] * 100) / 100 : Math.round(p[k]);
    }
  }
  function setClip(l, on) {
    if (on && idx(l) === 0) throw new Error('The bottom layer has nothing below it to clip to.');
    l.clip = on;
  }

  // ------------------------------------------------------------- rendering
  function view() {
    const d = state.doc;
    const s = Math.min((AREA.w - 56) / d.w, (AREA.h - 48) / d.h);
    return { s, ox: AREA.x + (AREA.w - d.w * s) / 2, oy: AREA.y + (AREA.h - d.h * s) / 2 };
  }
  const toDoc = (pt, v = view()) => [(pt.x - v.ox) / v.s, (pt.y - v.oy) / v.s];

  function maskCanvas(m, DW, DH, s) {
    const cv = canvas(DW, DH), c = cv.getContext('2d');
    c.setTransform(s, 0, 0, s, 0, 0);
    if (m.grad) {
      const g = c.createLinearGradient(m.grad.from[0], m.grad.from[1], m.grad.to[0], m.grad.to[1]);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(-10, -10, state.doc.w + 20, state.doc.h + 20);
    } else if (m.kind === 'all') { if (m.value) { c.fillStyle = '#000'; c.fillRect(-10, -10, state.doc.w + 20, state.doc.h + 20); } }
    else {
      if (m.feather) c.filter = `blur(${Math.max(0.5, m.feather * s * 0.5)}px)`;
      c.fillStyle = '#000'; path(c, m.pts); c.fill();
      c.filter = 'none';
      if (m.invert) { c.globalCompositeOperation = 'xor'; c.fillRect(-10, -10, state.doc.w + 20, state.doc.h + 20); c.globalCompositeOperation = 'source-over'; }
    }
    for (const st of m.strokes || []) {
      c.globalCompositeOperation = st.value ? 'source-over' : 'destination-out';
      c.strokeStyle = '#000'; c.lineWidth = st.size; c.lineCap = c.lineJoin = 'round';
      c.beginPath(); st.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (st.pts.length === 1) c.lineTo(st.pts[0][0] + 0.1, st.pts[0][1]); c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
    return cv;
  }
  function path(c, pts) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); }
  function toneFilter(t) {
    const parts = [];
    if (t.exposure) parts.push(`brightness(${(2 ** t.exposure).toFixed(3)})`);
    if (t.sat) parts.push(`saturate(${Math.max(0, 1 + t.sat / 100).toFixed(3)})`);
    if (t.hue) parts.push(`hue-rotate(${t.hue}deg)`);
    return parts.join(' ') || 'none';
  }
  function tempOverlay(c, temp, w, h) {
    if (!temp) return;
    c.save();
    c.globalCompositeOperation = 'soft-light';
    c.globalAlpha = Math.min(0.9, Math.abs(temp) / 60);
    c.fillStyle = temp > 0 ? '#ff9a2a' : '#2a6bff';
    c.fillRect(0, 0, w, h);
    c.restore();
  }

  function drawImageLayer(c, l, s, DW, DH) {
    const img = imageCanvas(l.src);
    const nat = native(l);
    const scale = l.w / nat.w;
    const pixelated = (!l.smart && scale > l.minScale * 1.02) || scale > 1.05;
    const blur = l.filters.filter(f => /Blur/.test(f.name)).reduce((a, f) => a + f.amount, 0);
    const sharpen = l.filters.some(f => f.name === 'Sharpen');
    c.save();
    c.setTransform(s, 0, 0, s, 0, 0);
    c.translate(l.x + l.w / 2, l.y + l.h / 2);
    c.rotate((l.rot || 0) * Math.PI / 180);
    if (l.flip) c.scale(-1, 1);
    const f = [toneFilter(l.tone), blur ? `blur(${blur * s * 0.6}px)` : '', sharpen ? 'contrast(1.12)' : ''].filter(x => x && x !== 'none').join(' ');
    c.filter = f || 'none';
    if (pixelated) {
      const q = Math.max(0.04, (l.smart ? 1 : l.minScale) / scale);
      const tmp = canvas(nat.w * scale * s * q, nat.h * scale * s * q);
      tmp.getContext('2d').drawImage(img, 0, 0, tmp.width, tmp.height);
      c.imageSmoothingEnabled = false;
      c.drawImage(tmp, -l.w / 2, -l.h / 2, l.w, l.h);
      c.imageSmoothingEnabled = true;
    } else c.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
    c.restore();
    if (l.tone.temp) { const tmp = canvas(DW, DH); const t = tmp.getContext('2d'); t.drawImage(c.canvas, 0, 0); tempOverlay(t, l.tone.temp, DW, DH); t.globalCompositeOperation = 'destination-in'; t.drawImage(c.canvas, 0, 0); c.clearRect(0, 0, DW, DH); c.drawImage(tmp, 0, 0); }
    if (l.filters.some(f => f.name === 'Add Noise')) { c.save(); c.globalCompositeOperation = 'source-atop'; const r = mulberry(l.id); for (let i = 0; i < DW * DH / 60; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(0,0,0,.25)'; c.fillRect(r() * DW, r() * DH, 1, 1); } c.restore(); }
  }
  function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // Heals and content-aware patches copy nearby texture over the spot.
  function drawHeals(c, l, source, s) {
    for (const h of l.heals) {
      const r = h.size / 2;
      const off = [[1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7]].map(([a, b]) => [h.x + a * r, h.y + b * r]).find(([x, y]) => x - r > 0 && y - r > 0 && x + r < state.doc.w && y + r < state.doc.h) || [h.x + 1.7 * r, h.y];
      const patch = canvas(h.size * s + 2, h.size * s + 2), pc = patch.getContext('2d');
      pc.drawImage(source, (off[0] - r) * s, (off[1] - r) * s, h.size * s, h.size * s, 0, 0, h.size * s, h.size * s);
      const g = pc.createRadialGradient(r * s, r * s, 0, r * s, r * s, r * s);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.65, 'rgba(0,0,0,0.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      pc.globalCompositeOperation = 'destination-in'; pc.fillStyle = g; pc.fillRect(0, 0, patch.width, patch.height);
      c.drawImage(patch, (h.x - r) * s, (h.y - r) * s);
    }
    for (const p of l.patches) {
      const b = polyBox(p.pts);
      const dx = b.x - b.w * 1.15 > 0 ? -b.w * 1.15 : b.w * 1.15;
      const patch = canvas(source.width, source.height), pc = patch.getContext('2d');
      pc.filter = `blur(${Math.max(1, 3 * s)}px)`;
      pc.setTransform(s, 0, 0, s, 0, 0); pc.fillStyle = '#000'; path(pc, p.pts); pc.fill();
      pc.setTransform(1, 0, 0, 1, 0, 0); pc.filter = 'none';
      pc.globalCompositeOperation = 'source-in';
      pc.drawImage(source, dx * s, 0);
      c.drawImage(patch, 0, 0);
    }
  }

  function renderContent(l, below, DW, DH, s) {
    const cv = canvas(DW, DH), c = cv.getContext('2d');
    if (l.type === 'image') {
      drawImageLayer(c, l, s, DW, DH);
      if (l.heals.length || l.patches.length) { const src = canvas(DW, DH); src.getContext('2d').drawImage(cv, 0, 0); drawHeals(c, l, src, s); }
    } else if (l.type === 'pixel') {
      c.setTransform(s, 0, 0, s, 0, 0);
      for (const f of l.fills) {
        c.save();
        if (f.gradient) { const g = c.createLinearGradient(f.gradient.from[0], f.gradient.from[1], f.gradient.to[0], f.gradient.to[1]); g.addColorStop(0, f.gradient.colors[0]); g.addColorStop(1, f.gradient.colors[1]); c.fillStyle = g; }
        else c.fillStyle = f.color;
        if (f.pts) { if (f.feather) c.filter = `blur(${f.feather * s * 0.5}px)`; path(c, f.pts); c.fill(); }
        else c.fillRect(0, 0, state.doc.w, state.doc.h);
        c.restore();
      }
      for (const st of l.strokes) {
        c.strokeStyle = st.color; c.lineWidth = st.size; c.lineCap = c.lineJoin = 'round';
        c.beginPath(); st.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (st.pts.length === 1) c.lineTo(st.pts[0][0] + 0.1, st.pts[0][1]); c.stroke();
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (l.heals.length || l.patches.length) {
        const src = canvas(DW, DH), sc = src.getContext('2d');
        if (state.brush.sampleAll && below) sc.drawImage(below, 0, 0);
        sc.drawImage(cv, 0, 0);
        drawHeals(c, l, src, s);
      }
    } else if (l.type === 'fill') {
      c.setTransform(s, 0, 0, s, 0, 0);
      if (l.gradient) { const g = c.createLinearGradient(l.gradient.from[0], l.gradient.from[1], l.gradient.to[0], l.gradient.to[1]); g.addColorStop(0, l.gradient.colors[0]); g.addColorStop(1, l.gradient.colors[1]); c.fillStyle = g; }
      else c.fillStyle = l.color;
      c.fillRect(0, 0, state.doc.w, state.doc.h);
    } else if (l.type === 'text') {
      c.setTransform(s, 0, 0, s, 0, 0);
      c.font = `${l.weight} ${l.size}px "${l.font}", "Segoe UI", Arial, sans-serif`;
      c.textBaseline = 'top'; c.fillStyle = l.color;
      c.fillText(l.text, l.x, l.y + l.size * 0.1);
    } else if (l.type === 'shape') {
      c.setTransform(s, 0, 0, s, 0, 0);
      c.translate(l.x + l.w / 2, l.y + l.h / 2); c.rotate((l.rot || 0) * Math.PI / 180);
      c.fillStyle = l.color; c.beginPath();
      if (l.shape === 'ellipse') c.ellipse(0, 0, l.w / 2, l.h / 2, 0, 0, Math.PI * 2);
      else c.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2));
      c.fill();
    }
    return cv;
  }

  function adjustCanvas(src, l, DW, DH) {
    const out = canvas(DW, DH), c = out.getContext('2d');
    const p = l.params;
    const f = {
      'Brightness/Contrast': `brightness(${1 + p.brightness / 150}) contrast(${1 + p.contrast / 100})`,
      Levels: `brightness(${(255 / p.white) * p.gamma ** 0.5}) contrast(${1 + (p.black + (255 - p.white)) / 255})`,
      Exposure: `brightness(${2 ** p.exposure})`,
      'Hue/Saturation': `hue-rotate(${p.hue}deg) saturate(${Math.max(0, 1 + p.saturation / 100)}) brightness(${1 + p.lightness / 100})`,
      Vibrance: `saturate(${Math.max(0, 1 + (p.vibrance * 0.6 + p.saturation) / 100)})`,
      'Black & White': 'grayscale(1)',
      Invert: 'invert(1)',
    }[l.adj];
    if (f) { c.filter = f; c.drawImage(src, 0, 0); c.filter = 'none'; }
    else {
      c.drawImage(src, 0, 0);
      c.globalCompositeOperation = 'soft-light';
      if (l.adj === 'Photo Filter') { c.globalAlpha = p.density / 100; c.fillStyle = PHOTO_FILTERS[p.filter] || p.filter; c.fillRect(0, 0, DW, DH); }
      else if (l.adj === 'Color Balance') {
        for (const [t, a] of [['shadows', 0.55], ['midtones', 0.7], ['highlights', 0.55]]) {
          const [cr, mg, yb] = p[t];
          if (!cr && !mg && !yb) continue;
          c.globalAlpha = a; c.fillStyle = `rgb(${clamp(128 + cr * 1.2, 0, 255)},${clamp(128 + mg * 1.2, 0, 255)},${clamp(128 + yb * 1.2, 0, 255)})`;
          c.fillRect(0, 0, DW, DH);
        }
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(src, 0, 0);
    }
    c.globalCompositeOperation = 'source-over';
    return out;
  }
  // Apply an adjustment layer to `target` in place (keeps target's alpha).
  function applyAdjust(target, l, DW, DH, s) {
    const a = adjustCanvas(target, l, DW, DH);
    const ac = a.getContext('2d');
    if (l.mask) { ac.globalCompositeOperation = 'destination-in'; ac.drawImage(maskCanvas(l.mask, DW, DH, s), 0, 0); }
    const tc = target.getContext('2d');
    tc.save(); tc.globalAlpha = l.opacity / 100; tc.globalCompositeOperation = 'source-atop'; tc.drawImage(a, 0, 0); tc.restore();
  }
  function withStyles(content, l, DW, DH, s) {
    const fx = l.fx;
    if (!fx['drop shadow'] && !fx.stroke && !fx['outer glow']) return content;
    const out = canvas(DW, DH), c = out.getContext('2d');
    const sh = fx['drop shadow'];
    if (sh) {
      const a = (180 - sh.angle) * Math.PI / 180;
      c.save();
      c.shadowColor = rgba(sh.color, sh.opacity / 100); c.shadowBlur = sh.size * s; c.shadowOffsetX = Math.cos(a) * sh.distance * s + DW * 2; c.shadowOffsetY = Math.sin(a) * sh.distance * s;
      c.drawImage(content, -DW * 2, 0);
      c.restore();
    }
    const gl = fx['outer glow'];
    if (gl) {
      c.save();
      c.shadowColor = rgba(gl.color, gl.opacity / 100); c.shadowBlur = gl.size * s; c.shadowOffsetX = DW * 2;
      c.drawImage(content, -DW * 2, 0); c.drawImage(content, -DW * 2, 0);
      c.restore();
    }
    const st = fx.stroke;
    if (st) {
      const tint = canvas(DW, DH), tc = tint.getContext('2d');
      tc.drawImage(content, 0, 0); tc.globalCompositeOperation = 'source-in'; tc.fillStyle = st.color; tc.fillRect(0, 0, DW, DH);
      const r = Math.max(1, st.size * s);
      for (let k = 0; k < 16; k++) c.drawImage(tint, Math.cos(k / 16 * Math.PI * 2) * r, Math.sin(k / 16 * Math.PI * 2) * r);
    }
    c.drawImage(content, 0, 0);
    return out;
  }

  function composite(s) {
    const d = state.doc;
    const DW = Math.max(1, Math.round(d.w * s)), DH = Math.max(1, Math.round(d.h * s));
    const key = JSON.stringify([d, state.layers, s, state.brush.sampleAll, photosLoaded()]);
    if (ui.cache?.key === key) return ui.cache.canvas;
    const out = canvas(DW, DH), oc = out.getContext('2d');
    const layers = state.layers;
    for (let i = 0; i < layers.length; i++) {
      const base = layers[i];
      let j = i + 1;
      while (j < layers.length && layers[j].clip) j++;
      const clipped = layers.slice(i + 1, j);
      if (base.type === 'adjust') {
        if (base.visible) applyAdjust(out, base, DW, DH, s);
        for (const k of clipped) if (k.visible && k.type === 'adjust') applyAdjust(out, k, DW, DH, s);
        i = j - 1;
        continue;
      }
      if (!base.visible) { i = j - 1; continue; }
      let u = renderContent(base, out, DW, DH, s);
      const uc = u.getContext('2d');
      if (base.mask) { uc.globalCompositeOperation = 'destination-in'; uc.drawImage(maskCanvas(base.mask, DW, DH, s), 0, 0); uc.globalCompositeOperation = 'source-over'; }
      for (const k of clipped) {
        if (!k.visible) continue;
        if (k.type === 'adjust') { applyAdjust(u, k, DW, DH, s); continue; }
        const kc = renderContent(k, out, DW, DH, s), kx = kc.getContext('2d');
        if (k.mask) { kx.globalCompositeOperation = 'destination-in'; kx.drawImage(maskCanvas(k.mask, DW, DH, s), 0, 0); }
        kx.globalCompositeOperation = 'destination-in'; kx.drawImage(u, 0, 0);
        uc.save(); uc.globalAlpha = k.opacity / 100; uc.globalCompositeOperation = k.blend === 'normal' ? 'source-atop' : k.blend; uc.drawImage(kc, 0, 0); uc.restore();
      }
      u = withStyles(u, base, DW, DH, s);
      oc.save(); oc.globalAlpha = base.opacity / 100; oc.globalCompositeOperation = base.blend === 'normal' ? 'source-over' : base.blend; oc.drawImage(u, 0, 0); oc.restore();
      i = j - 1;
    }
    ui.cache = { key, canvas: out };
    return out;
  }

  // ------------------------------------------------------------- window
  function render(p) {
    p.rect(0, 0, W, H, C.bg);
    drawCanvasArea(p);
    drawMenu(p);
    drawOptions(p);
    drawToolbar(p);
    drawPanels(p);
    drawStatus(p);
    if (ui.dialog) drawDialog(p);
  }

  function drawMenu(p) {
    p.rect(0, 0, W, MENU_H, '#1f1f1f');
    p.rrect(8, 4, 18, 16, 3, '#2f80ed');
    p.text('Px', 17, 12.5, { size: 9, color: '#fff', weight: 800, align: 'center' });
    const menus = { File: fileMenu, Edit: editMenu, Image: imageMenu, Layer: layerMenu, Type: null, Select: selectMenu, Filter: filterMenu, View: null, Window: null, Help: null };
    let x = 36;
    for (const [name, fn] of Object.entries(menus)) {
      const w = p.measure(name, 11) + 18;
      const hov = p.hover(x, 0, w, MENU_H);
      if (hov) p.rect(x, 0, w, MENU_H, '#383838');
      p.text(name, x + 9, MENU_H / 2, { size: 11, color: fn ? '#cfcfcf' : '#7d7d7d' });
      if (fn) { const xx = x; p.hit(x, 0, w, MENU_H, { cursor: 'pointer', down: () => fn(xx, MENU_H) }); }
      x += w;
    }
    p.text(`${state.doc.name}.psd`, W - 12, MENU_H / 2, { size: 10, color: '#8c8c8c', align: 'right' });
  }
  const menu = (x, y, items, w = 230) => host.openMenu(x, y, items.map(it => (it === '-' ? '-' : { label: it[0], value: it[1], hint: it[2], disabled: it[3] })), v => v(), w);
  const fileMenu = (x, y) => menu(x, y, [['Export As…', () => openExport(), 'Alt+Shift+Ctrl+W'], ['Quick Export as PNG', () => host.act('export', { format: 'PNG' })]]);
  const editMenu = (x, y) => menu(x, y, [
    ['Undo', () => host.undo?.(), 'Ctrl+Z'], ['Redo', () => host.redo?.(), 'Shift+Ctrl+Z'], '-',
    ['Fill… (foreground colour)', () => host.act('fill', { color: state.fg }), 'Shift+F5'], ['Content-Aware Fill', () => host.act('content_aware_fill', {}), 'Shift+⌫', !state.selection], '-',
    ['Flip Horizontal', () => { const l = active(); host.act('transform', { layer: l?.name, flip: true }); }],
  ]);
  const imageMenu = (x, y) => menu(x, y, [
    ['Mode ▸ RGB Color', () => host.act('set_mode', { mode: 'RGB' }), state.doc.mode === 'RGB' ? '✓' : ''], ['Mode ▸ CMYK Color', () => host.act('set_mode', { mode: 'CMYK' }), state.doc.mode === 'CMYK' ? '✓' : ''], ['Mode ▸ Grayscale', () => host.act('set_mode', { mode: 'Grayscale' })], '-',
    ...['Brightness/Contrast', 'Levels', 'Exposure', 'Hue/Saturation', 'Vibrance', 'Black & White', 'Invert'].map(a => [`Adjustments ▸ ${a}…`, () => openImageAdjust(a)]), '-',
    ['Image Size…', () => openImageSize(), 'Alt+Ctrl+I'], ['Canvas Size…', () => openCanvasSize(), 'Alt+Ctrl+C'], ['Crop to Selection', () => { const s = state.selection; if (!s) return host.toast('Make a selection first'); const b = polyBox(s.pts); host.act('crop', { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.w), height: Math.round(b.h) }); }, '', !state.selection],
  ], 260);
  const layerMenu = (x, y) => menu(x, y, [
    ['New Layer', () => host.act('new_layer', {}), 'Shift+Ctrl+N'], ['Duplicate Layer', () => host.act('duplicate_layer', { layer: active()?.name }), 'Ctrl+J'], ['Delete Layer', () => host.act('delete_layer', { layer: active()?.name })], '-',
    ['New Fill Layer ▸ Solid Color…', () => colorDialog('Solid Color fill', state.fg, c => host.act('add_fill_layer', { kind: 'solid', color: c }))],
    ['New Fill Layer ▸ Gradient…', () => host.act('add_fill_layer', { kind: 'gradient', from_color: state.fg, to_color: state.bg })],
    ['New Adjustment Layer ▸ …', () => adjustmentMenu(x + 230, y + 120)], '-',
    ['Layer Mask ▸ Reveal All', () => host.act('add_mask', { layer: active()?.name, mode: 'reveal all' })], ['Layer Mask ▸ Hide All', () => host.act('add_mask', { layer: active()?.name, mode: 'hide all' })],
    ['Layer Mask ▸ Reveal Selection', () => host.act('add_mask', { layer: active()?.name, mode: 'reveal selection' }), '', !state.selection], ['Layer Mask ▸ Hide Selection', () => host.act('add_mask', { layer: active()?.name, mode: 'hide selection' }), '', !state.selection], '-',
    ['Create Clipping Mask', () => host.act('set_clipping', { layer: active()?.name, clip: !active()?.clip }), 'Alt+Ctrl+G'], ['Smart Objects ▸ Convert to Smart Object', () => host.act('convert_to_smart', { layer: active()?.name })],
  ], 280);
  const selectMenu = (x, y) => menu(x, y, [
    ['All', () => host.act('select_all', {}), 'Ctrl+A'], ['Deselect', () => host.act('deselect', {}), 'Ctrl+D'], ['Inverse', () => host.act('invert_selection', {}), 'Shift+Ctrl+I', !state.selection], '-',
    ['Subject', () => host.act('select_subject', {})], ['Sky', () => host.act('select_sky', {})], '-',
    ['Modify ▸ Feather…', () => numberDialog('Feather Selection', 'Feather radius (px)', state.selection?.feather || 40, v => host.act('feather_selection', { radius: v })), 'Shift+F6', !state.selection],
  ]);
  const filterMenu = (x, y) => menu(x, y, FILTERS.map(f => [f + '…', () => numberDialog(f, f === 'Add Noise' ? 'Amount (%)' : f === 'Sharpen' ? 'Amount' : 'Radius (px)', 6, v => host.act('apply_filter', { layer: active()?.name, filter: f, amount: v }))]));
  function adjustmentMenu(x, y) {
    host.openMenu(x, y, [
      { label: 'Solid Color…', value: '__solid' }, { label: 'Gradient…', value: '__grad' }, '-',
      ...Object.keys(ADJ).map(a => ({ label: a + '…', value: a })),
    ], v => {
      if (v === '__solid') colorDialog('Solid Color fill', state.fg, c => host.act('add_fill_layer', { kind: 'solid', color: c }));
      else if (v === '__grad') host.act('add_fill_layer', { kind: 'gradient', from_color: state.fg, to_color: state.bg });
      else host.act('add_adjustment', { type: v });
    }, 200);
  }

  // ---- dialogs ------------------------------------------------------------
  function openDialog(title, fields, onOk) { ui.dialog = { title, fields: fields.map(f => ({ ...f })), onOk }; host.invalidate(); }
  const numberDialog = (title, label, value, ok) => openDialog(title, [{ key: 'v', label, value, numeric: true }], v => ok(Number(v.v)));
  const colorDialog = (title, value, ok) => openDialog(title, [{ key: 'c', label: 'Colour (hex)', value, swatches: true }], v => ok(v.c));
  const openImageSize = () => openDialog('Image Size', [{ key: 'width', label: 'Width (px)', value: state.doc.w, numeric: true }, { key: 'ppi', label: 'Resolution (ppi)', value: state.doc.ppi, numeric: true }, { key: 'resample', label: 'Resample', value: 'yes', options: ['yes', 'no'] }], v => {
    if (v.resample === 'no') host.act('image_size', { ppi: Number(v.ppi), resample: false });
    else if (Number(v.ppi) !== state.doc.ppi && Number(v.width) === state.doc.w) host.act('image_size', { ppi: Number(v.ppi), resample: true });
    else host.act('image_size', { width: Number(v.width), ppi: Number(v.ppi), resample: true });
  });
  const openCanvasSize = () => openDialog('Canvas Size', [{ key: 'width', label: 'Width (px)', value: state.doc.w, numeric: true }, { key: 'height', label: 'Height (px)', value: state.doc.h, numeric: true }, { key: 'anchor', label: 'Anchor', value: 'center', options: ['center', 'top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'] }], v => host.act('canvas_size', { width: Number(v.width), height: Number(v.height), anchor: v.anchor }));
  const openExport = () => openDialog('Export As', [{ key: 'format', label: 'Format', value: 'PNG', options: ['PNG', 'JPG', 'WEBP'] }, { key: 'width', label: 'Width (px)', value: state.doc.w, numeric: true }, { key: 'quality', label: 'Quality (JPG)', value: 85, numeric: true }, { key: 'name', label: 'File name', value: state.doc.name }], v => host.act('export', { format: v.format, width: Number(v.width), quality: Number(v.quality), name: v.name }));
  function openImageAdjust(a) {
    const l = active();
    if (l?.type !== 'image') return host.toast('Select a photo layer first');
    const fields = Object.entries(ADJ[a]).map(([k, v]) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), value: v, numeric: true }));
    openDialog(a + ' (applies to pixels)', fields, v => host.act('image_adjustment', { layer: l.name, type: a, ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)])) }));
  }
  function drawDialog(p) {
    const d = ui.dialog;
    p.rect(0, 0, W, H, 'rgba(0,0,0,0.35)');
    p.hit(0, 0, W, H, { down: () => {} });
    const dw = 360, dh = 92 + d.fields.length * 40 + (d.fields.some(f => f.swatches) ? 34 : 0), dx = (W - dw) / 2, dy = (H - dh) / 2;
    p.rrect(dx, dy, dw, dh, 8, '#3a3a3a', '#555');
    p.text(d.title, dx + 16, dy + 22, { size: 13, color: '#eee', weight: 600 });
    d.fields.forEach((f, i) => {
      const y = dy + 46 + i * 40;
      p.text(f.label, dx + 16, y + 13, { size: 11, color: C.text });
      if (f.options) p.button(dx + 170, y, 170, 26, String(f.value) + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, f.options.map(o => ({ label: o, checked: o === f.value })), v => { f.value = v; }), { theme: TB, size: 11 });
      else p.field('dlg-' + i, dx + 170, y, 170, 26, f.value, t => { f.value = t; }, { theme: TB, numeric: f.numeric });
      if (f.swatches) SWATCHES.forEach((c, k) => { p.rrect(dx + 16 + k * 20, y + 34, 16, 16, 2, c, '#666'); p.hit(dx + 16 + k * 20, y + 34, 16, 16, { cursor: 'pointer', down: () => { f.value = c; } }); });
    });
    const ok = () => { if (host.edit) host.commitEdit?.(); const vals = Object.fromEntries(d.fields.map(f => [f.key, f.value])); ui.dialog = null; d.onOk(vals); };
    p.button(dx + dw - 176, dy + dh - 38, 76, 26, 'Cancel', () => { ui.dialog = null; }, { theme: TB, size: 11 });
    p.button(dx + dw - 92, dy + dh - 38, 76, 26, 'OK', ok, { theme: { ...TB, bg: C.accent, hover: '#3d8ef5', text: '#fff' }, size: 11, keepEdit: true });
  }

  // ---- options bar ----------------------------------------------------------
  function drawOptions(p) {
    const y = MENU_H;
    p.rect(0, y, W, OPT_H, '#2e2e2e');
    p.line(0, y + OPT_H - 0.5, W, y + OPT_H - 0.5, C.line);
    const t = TOOLS.find(x => x[0] === state.tool);
    p.rrect(8, y + 5, 26, 26, 4, '#3a3a3a');
    p.text(t[1], 21, y + 18, { size: 14, color: '#e8e8e8', align: 'center' });
    let x = 46;
    const label = (s) => { p.text(s, x, y + 18, { size: 11, color: C.muted }); x += p.measure(s, 11) + 8; };
    const btn = (s, fn, o = {}) => { const w = Math.max(26, p.measure(s, 11) + 18); p.button(x, y + 6, w, 24, s, fn, { theme: TB, size: 11, ...o }); x += w + 6; };
    const fld = (id, val, w, fn) => { p.field(id, x, y + 6, w, 24, val, fn, { theme: TB, numeric: true }); x += w + 10; };
    const l = active();
    if (state.tool === 'move') {
      label('Align to canvas:');
      for (const [ic, h, v] of [['⇤', 'left'], ['↔', 'center'], ['⇥', 'right'], ['⤒', null, 'top'], ['↕', null, 'middle'], ['⤓', null, 'bottom']]) btn(ic, () => host.act('align', { layer: l?.name, ...(h ? { horizontal: h } : { vertical: v }) }), { disabled: !l || !['image', 'shape', 'text'].includes(l.type) });
      x += 10;
      label('Drag on the canvas to move the active layer · Properties panel for exact X / Y / size / angle');
    } else if (state.tool === 'marquee' || state.tool === 'ellipse-marquee') {
      label('Feather:'); fld('opt-feather', state.selection?.feather ?? 0, 56, v => { if (state.selection) host.act('feather_selection', { radius: Number(v) }); else host.toast('Draw a selection first, then set its feather'); });
      btn('Select Subject', () => host.act('select_subject', {}));
      btn('Select Sky', () => host.act('select_sky', {}));
      btn('Inverse', () => host.act('invert_selection', {}), { disabled: !state.selection });
      btn('Deselect', () => host.act('deselect', {}), { disabled: !state.selection });
    } else if (state.tool === 'crop') {
      label('Ratio:');
      btn(ui.cropRatio + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, ['Free', 'Original', '1:1', '16:9', '4:5', '16:10'].map(r => ({ label: r, checked: r === ui.cropRatio })), v => { ui.cropRatio = v; if (ui.crop) ui.crop = fitRatio(ui.crop); }));
      if (ui.crop) {
        label(`${Math.round(ui.crop.w)} × ${Math.round(ui.crop.h)} px`);
        btn('✓ Commit', () => commitCrop(), { theme: { ...TB, bg: C.accent, text: '#fff' } });
        btn('✕', () => { ui.crop = null; });
      } else label('Drag on the canvas to draw the crop box, then press Enter');
    } else if (state.tool === 'heal' || state.tool === 'brush') {
      label('Size:'); p.field('opt-size', x, y + 6, 56, 24, Math.round(state.brush.size), v => host.act('set_brush', { size: Number(v) }), { theme: TB, numeric: true }); x += 66;
      if (state.tool === 'heal') btn((state.brush.sampleAll ? '☑' : '☐') + ' Sample All Layers', () => host.act('set_brush', { sample_all: !state.brush.sampleAll }));
      label(state.tool === 'heal' ? 'Click each spot. On an empty layer, healing samples the layers below.' : (state.target === 'mask' ? 'Painting on the mask: black hides, white reveals' : 'Painting with the foreground colour'));
    } else if (state.tool === 'gradient') {
      p.rrect(x, y + 9, 90, 18, 3, null, '#555'); const g = p.ctx.createLinearGradient(x, 0, x + 90, 0); g.addColorStop(0, state.fg); g.addColorStop(1, state.bg); p.ctx.fillStyle = g; p.ctx.fillRect(x + 1, y + 10, 88, 16); x += 100;
      label(state.target === 'mask' ? 'Drag on the canvas: white (revealed) at the start, black (hidden) at the end' : 'Drag on the canvas: foreground → background colour');
    } else if (state.tool === 'type') {
      const tl = l?.type === 'text' ? l : null;
      btn((tl?.font || 'Segoe UI') + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, FONTS.map(f => ({ label: f })), v => tl ? host.act('edit_text', { layer: tl.name, font: v }) : host.toast('Select a text layer to change its font')));
      label('Size:'); fld('opt-tsize', Math.round(tl?.size ?? 72), 56, v => tl && host.act('edit_text', { layer: tl.name, size: Number(v) }));
      swatchBtn(p, x, y + 6, tl?.color || state.fg, c => (tl ? host.act('edit_text', { layer: tl.name, color: c }) : host.act('set_color', { foreground: c }))); x += 34;
      label('Click on the canvas to add text');
    } else if (state.tool === 'rect-shape' || state.tool === 'ellipse-shape') {
      label('Fill:'); swatchBtn(p, x, y + 6, l?.type === 'shape' ? l.color : state.fg, c => (l?.type === 'shape' ? host.act('set_fill', { layer: l.name, color: c }) : host.act('set_color', { foreground: c }))); x += 34;
      label('Drag on the canvas to draw a shape');
    } else if (state.tool === 'eyedropper') label('Click the canvas to pick the foreground colour');
  }
  function swatchBtn(p, x, y, color, onPick) {
    p.rrect(x, y, 24, 24, 3, color, '#777');
    p.hit(x, y, 24, 24, { cursor: 'pointer', down: (pt) => swatchMenu(pt.x, pt.y, color, onPick) });
  }
  function swatchMenu(x, y, cur, onPick) {
    host.openMenu(x, y, [...SWATCHES.map(c => ({ label: c, value: c, checked: c === cur })), '-', { label: 'Custom hex…', value: '__custom' }], v => { if (v === '__custom') colorDialog('Pick a colour', cur, onPick); else onPick(v); }, 160);
  }

  // ---- toolbar --------------------------------------------------------------
  function drawToolbar(p) {
    p.rect(0, TOP, TOOL_W, H - TOP, '#2b2b2b');
    p.line(TOOL_W - 0.5, TOP, TOOL_W - 0.5, H, C.line);
    TOOLS.forEach(([id, ic, name, key], i) => {
      const y = TOP + 8 + i * 34;
      const on = state.tool === id;
      const hov = p.hover(6, y, 32, 30);
      if (on || hov) p.rrect(6, y, 32, 30, 4, on ? '#4a4a4a' : '#383838');
      p.text(ic, 22, y + 15, { size: id === 'type' ? 15 : 14, color: on ? '#fff' : '#bdbdbd', align: 'center', weight: id === 'type' ? 700 : 400 });
      p.hit(6, y, 32, 30, { cursor: 'pointer', down: () => host.act('select_tool', { tool: id }) });
      if (hov) { const w = p.measure(`${name} (${key})`, 11) + 16; p.rrect(44, y + 3, w, 24, 4, '#111'); p.text(`${name} (${key})`, 52, y + 15, { size: 11, color: '#eee' }); }
    });
    const sy = TOP + 8 + TOOLS.length * 34 + 14;
    p.rect(17, sy + 13, 20, 20, state.bg); p.box(17, sy + 13, 20, 20, '#888');
    p.rect(7, sy + 3, 20, 20, state.fg); p.box(7, sy + 3, 20, 20, '#ddd');
    p.hit(7, sy + 3, 20, 20, { cursor: 'pointer', down: (pt) => swatchMenu(pt.x, pt.y, state.fg, c => host.act('set_color', { foreground: c })) });
    p.hit(27, sy + 23, 10, 10, { cursor: 'pointer', down: (pt) => swatchMenu(pt.x, pt.y, state.bg, c => host.act('set_color', { background: c })) });
    p.text('⇄', 35, sy + 6, { size: 10, color: '#aaa', align: 'center' });
    p.hit(29, sy, 12, 12, { cursor: 'pointer', down: () => host.act('set_color', { foreground: state.bg, background: state.fg }) });
  }

  // ---- canvas area ------------------------------------------------------------
  function drawCanvasArea(p) {
    const v = view(), d = state.doc;
    p.rect(AREA.x, AREA.y - TAB_H, AREA.w, AREA.h + TAB_H, '#1e1e1e');
    // document tab
    p.rect(AREA.x, AREA.y - TAB_H, AREA.w, TAB_H, '#262626');
    const al = active();
    const tab = `${d.name}.psd @ ${Math.round(v.s * 100)}% (${al ? al.name + (state.target === 'mask' ? ', Layer Mask' : '') : '—'}, ${d.mode}/8)  ×`;
    const tw = Math.min(AREA.w - 8, p.measure(tab, 11) + 28);
    p.rect(AREA.x, AREA.y - TAB_H, tw, TAB_H, '#323232');
    p.rect(AREA.x, AREA.y - 2, tw, 2, C.accent);
    p.text(tab, AREA.x + 12, AREA.y - TAB_H / 2, { size: 11, color: '#ddd', max: tw - 20 });
    const DW = Math.round(d.w * v.s), DH = Math.round(d.h * v.s);
    p.pushClip(AREA.x, AREA.y, AREA.w, AREA.h);
    // checkerboard (shows transparency)
    p.ctx.save();
    p.ctx.shadowColor = 'rgba(0,0,0,.5)'; p.ctx.shadowBlur = 18;
    p.rect(v.ox, v.oy, DW, DH, '#fff');
    p.ctx.restore();
    if (!ui.checker) { const t = canvas(16, 16), tc = t.getContext('2d'); tc.fillStyle = '#fff'; tc.fillRect(0, 0, 16, 16); tc.fillStyle = '#e3e3e3'; tc.fillRect(0, 0, 8, 8); tc.fillRect(8, 8, 8, 8); ui.checker = p.ctx.createPattern(t, 'repeat'); }
    p.ctx.save(); p.ctx.translate(v.ox, v.oy); p.ctx.fillStyle = ui.checker; p.ctx.fillRect(0, 0, DW, DH); p.ctx.restore();
    p.ctx.drawImage(composite(v.s * (host.dpr || 1)), v.ox, v.oy, DW, DH);
    // selection marching ants
    const sel = state.selection;
    const live = ui.drag?.kind === 'marquee' ? ui.drag : null;
    const antsPts = live ? (live.shape === 'ellipse' ? ellipsePoly(live.x + live.w / 2, live.y + live.h / 2, Math.abs(live.w) / 2, Math.abs(live.h) / 2, 48) : rectPoly(live.x, live.y, live.w, live.h)) : sel?.pts;
    if (antsPts) {
      const c = p.ctx;
      c.save();
      c.beginPath(); antsPts.forEach(([x, y], i) => (i ? c.lineTo(v.ox + x * v.s, v.oy + y * v.s) : c.moveTo(v.ox + x * v.s, v.oy + y * v.s))); c.closePath();
      c.lineWidth = 1; c.strokeStyle = '#000'; c.setLineDash([4, 4]); c.lineDashOffset = -(performance.now() / 60 % 8); c.stroke();
      c.strokeStyle = '#fff'; c.lineDashOffset = -(performance.now() / 60 % 8) + 4; c.stroke();
      if (sel?.inverted && !live) { c.setLineDash([4, 4]); c.strokeRect(v.ox + 0.5, v.oy + 0.5, DW - 1, DH - 1); }
      c.restore();
    }
    // active layer bounds (move tool)
    if (state.tool === 'move' && al && ['image', 'shape', 'text'].includes(al.type) && !ui.drag) {
      const cs = corners(box(al)).map(([x, y]) => [v.ox + x * v.s, v.oy + y * v.s]);
      const c = p.ctx; c.save(); c.strokeStyle = '#2f80ed'; c.lineWidth = 1; c.beginPath(); cs.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke();
      for (const [x, y] of cs) { c.fillStyle = '#fff'; c.fillRect(x - 3, y - 3, 6, 6); c.strokeRect(x - 3, y - 3, 6, 6); }
      c.restore();
    }
    if (ui.drag?.kind === 'move') { const dx = ui.drag.dx * v.s, dy = ui.drag.dy * v.s; const cs = corners(box(al)); const c = p.ctx; c.save(); c.strokeStyle = '#2f80ed'; c.setLineDash([3, 3]); c.beginPath(); cs.forEach(([x, y], i) => (i ? c.lineTo(v.ox + x * v.s + dx, v.oy + y * v.s + dy) : c.moveTo(v.ox + x * v.s + dx, v.oy + y * v.s + dy))); c.closePath(); c.stroke(); c.restore(); }
    // crop overlay
    if (state.tool === 'crop' && ui.crop) {
      const r = ui.crop, X = v.ox + r.x * v.s, Y = v.oy + r.y * v.s, Wd = r.w * v.s, Ht = r.h * v.s;
      const dark = 'rgba(0,0,0,0.55)';
      p.rect(AREA.x, AREA.y, AREA.w, Y - AREA.y, dark); p.rect(AREA.x, Y + Ht, AREA.w, AREA.y + AREA.h - Y - Ht, dark);
      p.rect(AREA.x, Y, X - AREA.x, Ht, dark); p.rect(X + Wd, Y, AREA.x + AREA.w - X - Wd, Ht, dark);
      p.box(X, Y, Wd, Ht, '#fff', 1.5);
      for (const k of [1, 2]) { p.line(X + Wd * k / 3, Y, X + Wd * k / 3, Y + Ht, 'rgba(255,255,255,.45)'); p.line(X, Y + Ht * k / 3, X + Wd, Y + Ht * k / 3, 'rgba(255,255,255,.45)'); }
      for (const [hx, hy] of [[X, Y], [X + Wd, Y], [X, Y + Ht], [X + Wd, Y + Ht]]) p.rect(hx - 4, hy - 4, 8, 8, '#fff');
    }
    if (ui.drag?.kind === 'shape' || ui.drag?.kind === 'gradient' || ui.drag?.kind === 'brush') {
      const dr = ui.drag, c = p.ctx;
      c.save(); c.strokeStyle = '#2f80ed'; c.lineWidth = 1.5; c.setLineDash([4, 3]);
      if (dr.kind === 'shape') { const [x0, y0] = dr.a, [x1, y1] = dr.b; c.strokeRect(v.ox + Math.min(x0, x1) * v.s, v.oy + Math.min(y0, y1) * v.s, Math.abs(x1 - x0) * v.s, Math.abs(y1 - y0) * v.s); }
      else { c.beginPath(); dr.pts.forEach(([x, y], i) => (i ? c.lineTo(v.ox + x * v.s, v.oy + y * v.s) : c.moveTo(v.ox + x * v.s, v.oy + y * v.s))); c.stroke(); }
      c.restore();
    }
    // brush cursor
    if ((state.tool === 'heal' || state.tool === 'brush') && p.hover(v.ox, v.oy, DW, DH)) {
      const m = p.mouse; p.circle(m.x, m.y, state.brush.size * v.s / 2, null, 'rgba(255,255,255,.9)'); p.circle(m.x, m.y, state.brush.size * v.s / 2 + 1, null, 'rgba(0,0,0,.6)');
    }
    // text being typed
    if (host.edit?.id === 'new-text' && ui.textAt) {
      const [tx, ty] = ui.textAt;
      p.field('new-text', v.ox + tx * v.s, v.oy + ty * v.s, 260, 30, '', null, { theme: { ...TB, fieldBg: 'rgba(255,255,255,.9)', text: '#111' }, size: 14 });
    }
    p.popClip();
    // canvas interaction
    p.hit(AREA.x, AREA.y, AREA.w, AREA.h, {
      cursor: { move: 'move', marquee: 'crosshair', 'ellipse-marquee': 'crosshair', crop: 'crosshair', heal: 'none', brush: 'none', gradient: 'crosshair', type: 'text', 'rect-shape': 'crosshair', 'ellipse-shape': 'crosshair', eyedropper: 'copy' }[state.tool] || 'default',
      down: (pt) => canvasDown(pt, v),
      move: (pt) => canvasMove(pt, v),
      up: (pt) => canvasUp(pt, v),
    });
  }

  function canvasDown(pt, v) {
    const [x, y] = toDoc(pt, v);
    const t = state.tool, l = active();
    if (t === 'move') { if (l && ['image', 'shape', 'text'].includes(l.type)) ui.drag = { kind: 'move', x0: x, y0: y, dx: 0, dy: 0 }; else host.toast('Select a photo, shape or text layer to move it'); }
    else if (t === 'marquee' || t === 'ellipse-marquee') ui.drag = { kind: 'marquee', shape: t === 'marquee' ? 'rect' : 'ellipse', ax: x, ay: y, x, y, w: 0, h: 0 };
    else if (t === 'crop') {
      if (ui.crop && x >= ui.crop.x && x <= ui.crop.x + ui.crop.w && y >= ui.crop.y && y <= ui.crop.y + ui.crop.h) ui.drag = { kind: 'cropmove', x0: x, y0: y, r0: { ...ui.crop } };
      else ui.drag = { kind: 'crop', ax: x, ay: y };
    }
    else if (t === 'heal') host.act('spot_heal', { x: Math.round(x), y: Math.round(y), size: state.brush.size });
    else if (t === 'brush') ui.drag = { kind: 'brush', pts: [[Math.round(x), Math.round(y)]] };
    else if (t === 'gradient') ui.drag = { kind: 'gradient', pts: [[Math.round(x), Math.round(y)], [Math.round(x), Math.round(y)]] };
    else if (t === 'rect-shape' || t === 'ellipse-shape') ui.drag = { kind: 'shape', a: [x, y], b: [x, y] };
    else if (t === 'type') { ui.textAt = [x, y]; host.beginEdit({ id: 'new-text', text: '', onCommit: s => { if (s.trim()) host.act('add_text', { text: s, x: Math.round(x), y: Math.round(y), size: 72, color: state.fg }); ui.textAt = null; }, onCancel: () => { ui.textAt = null; } }); }
    else if (t === 'eyedropper') {
      const q = v.s * (host.dpr || 1), cv = composite(q);
      const px = cv.getContext('2d').getImageData(clamp(Math.round(x * q), 0, cv.width - 1), clamp(Math.round(y * q), 0, cv.height - 1), 1, 1).data;
      host.act('set_color', { foreground: '#' + [px[0], px[1], px[2]].map(n => n.toString(16).padStart(2, '0')).join('') });
    }
  }
  function canvasMove(pt, v) {
    const d = ui.drag;
    if (!d) return;
    const [x, y] = toDoc(pt, v);
    if (d.kind === 'move') { d.dx = x - d.x0; d.dy = y - d.y0; }
    else if (d.kind === 'marquee') { d.x = Math.min(d.ax, x); d.y = Math.min(d.ay, y); d.w = Math.abs(x - d.ax); d.h = Math.abs(y - d.ay); }
    else if (d.kind === 'crop') ui.crop = fitRatio({ x: Math.min(d.ax, x), y: Math.min(d.ay, y), w: Math.abs(x - d.ax), h: Math.abs(y - d.ay) });
    else if (d.kind === 'cropmove') ui.crop = { ...d.r0, x: d.r0.x + x - d.x0, y: d.r0.y + y - d.y0 };
    else if (d.kind === 'brush') { const last = d.pts.at(-1); if (Math.hypot(last[0] - x, last[1] - y) > 4) d.pts.push([Math.round(x), Math.round(y)]); }
    else if (d.kind === 'gradient') d.pts[1] = [Math.round(x), Math.round(y)];
    else if (d.kind === 'shape') d.b = [x, y];
  }
  function canvasUp() {
    const d = ui.drag;
    ui.drag = null;
    if (!d) return;
    const l = active();
    if (d.kind === 'move' && (Math.abs(d.dx) > 0.5 || Math.abs(d.dy) > 0.5)) host.act('transform', { layer: l.name, x: Math.round(l.x + d.dx), y: Math.round(l.y + d.dy) });
    else if (d.kind === 'marquee') { if (d.w > 2 && d.h > 2) host.act('select', { shape: d.shape, x: Math.round(d.x), y: Math.round(d.y), width: Math.round(d.w), height: Math.round(d.h), feather: state.selection?.feather || 0 }); else host.act('deselect', {}); }
    else if (d.kind === 'brush') host.act('brush', { points: d.pts, size: state.brush.size });
    else if (d.kind === 'gradient') { if (Math.hypot(d.pts[1][0] - d.pts[0][0], d.pts[1][1] - d.pts[0][1]) > 4) host.act('gradient', { from: d.pts[0], to: d.pts[1] }); }
    else if (d.kind === 'shape') { const [x0, y0] = d.a, [x1, y1] = d.b; if (Math.abs(x1 - x0) > 3 && Math.abs(y1 - y0) > 3) host.act('add_shape', { shape: state.tool === 'ellipse-shape' ? 'ellipse' : 'rect', x: Math.round(Math.min(x0, x1)), y: Math.round(Math.min(y0, y1)), width: Math.round(Math.abs(x1 - x0)), height: Math.round(Math.abs(y1 - y0)) }); }
  }
  function fitRatio(r) {
    const ratios = { '1:1': 1, '16:9': 16 / 9, '4:5': 4 / 5, '16:10': 1.6, Original: state.doc.w / state.doc.h };
    const k = ratios[ui.cropRatio];
    if (!k) return r;
    return { ...r, h: r.w / k };
  }
  function commitCrop() {
    const r = ui.crop;
    if (!r) return;
    ui.crop = null;
    host.act('crop', { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.w), height: Math.round(r.h) });
  }

  // ---- right panels -------------------------------------------------------------
  function panelHead(p, y, title) {
    p.rect(PX, y, PANEL_W, 26, C.head);
    p.text(title, PX + 12, y + 13, { size: 11, color: '#e6e6e6', weight: 600 });
    p.line(PX, y + 25.5, W, y + 25.5, C.line);
  }
  function drawPanels(p) {
    p.rect(PX, TOP, PANEL_W, H - TOP, C.panel);
    p.line(PX + 0.5, TOP, PX + 0.5, H, C.line);
    drawProperties(p);
    drawLayers(p);
  }
  function slider(p, id, x, y, w, label, value, [lo, hi], onCommit, fmt = v => String(Math.round(v))) {
    const drag = ui.drag?.kind === 'slider' && ui.drag.id === id ? ui.drag : null;
    const v = drag ? drag.v : value;
    p.text(label, x, y + 6, { size: 11, color: C.text });
    p.text(fmt(v), x + w, y + 6, { size: 11, color: '#fff', align: 'right', family: 'Consolas, monospace' });
    const ty = y + 22;
    p.rrect(x, ty - 2, w, 4, 2, '#1c1c1c');
    const t = (v - lo) / (hi - lo);
    if (lo < 0) { const z = (0 - lo) / (hi - lo); p.rect(x + w * Math.min(z, t), ty - 2, Math.abs(t - z) * w, 4, '#5a8fd8'); }
    p.circle(x + w * t, ty, 6, '#e8e8e8', '#222');
    p.hit(x - 6, ty - 10, w + 12, 20, {
      cursor: 'ew-resize',
      down: (pt) => { ui.drag = { kind: 'slider', id, v: lo + clamp((pt.x - x) / w, 0, 1) * (hi - lo) }; },
      move: (pt) => { if (ui.drag?.id === id) ui.drag.v = lo + clamp((pt.x - x) / w, 0, 1) * (hi - lo); },
      up: () => { const d = ui.drag; ui.drag = null; if (d) onCommit(hi - lo <= 20 ? Math.round(d.v * 100) / 100 : Math.round(d.v)); },
    });
  }
  function drawProperties(p) {
    panelHead(p, TOP, 'Properties');
    const l = active();
    const x = PX + 14, w = PANEL_W - 28;
    let y = TOP + 36;
    if (!l) { p.text('No layer selected', x, y + 6, { size: 11, color: C.muted }); return; }
    const sub = (s) => { p.text(s, x, y + 6, { size: 11, color: '#fff', weight: 600 }); y += 22; };
    if (state.target === 'mask' && l.mask) {
      sub('Layer Mask · ' + l.name);
      const m = l.mask;
      p.text(m.grad ? 'Gradient mask' : m.kind === 'all' ? (m.value ? 'Reveal all' : 'Hide all') : `From selection${m.invert ? ' (inverted)' : ''}`, x, y + 6, { size: 11, color: C.muted }); y += 22;
      if (m.kind === 'poly') { slider(p, 'mfeather', x, y, w, 'Feather', m.feather || 0, [0, 250], v => host.act('set_mask', { layer: l.name, feather: v }), v => Math.round(v) + ' px'); y += 40; }
      p.button(x, y, 90, 24, 'Invert', () => host.act('invert_mask', { layer: l.name }), { theme: TB, size: 11 });
      p.button(x + 96, y, 110, 24, 'Delete mask', () => host.act('delete_mask', { layer: l.name }), { theme: TB, size: 11 });
      y += 34;
      p.text('Paint with the Brush or drag the Gradient tool to edit it.', x, y + 6, { size: 10, color: C.muted, max: w });
      return;
    }
    if (l.type === 'adjust') {
      sub(l.adj);
      const pr = l.params;
      if (l.adj === 'Color Balance') {
        ['shadows', 'midtones', 'highlights'].forEach((t, i) => p.button(x + i * 90, y - 4, 86, 22, t[0].toUpperCase() + t.slice(1), () => { ui.propTone = t; }, { theme: TB, size: 10, active: ui.propTone === t }));
        y += 26;
        ['Cyan / Red', 'Magenta / Green', 'Yellow / Blue'].forEach((lab, i) => { slider(p, 'cb' + i, x, y, w, lab, pr[ui.propTone][i], [-100, 100], v => host.act('set_adjustment', { layer: l.name, tone: ui.propTone, [['cyan_red', 'magenta_green', 'yellow_blue'][i]]: v })); y += 40; });
      } else if (l.adj === 'Photo Filter') {
        p.button(x, y - 4, w, 24, (PHOTO_FILTERS[pr.filter] ? pr.filter : 'Custom ' + pr.filter) + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, Object.keys(PHOTO_FILTERS).map(f => ({ label: f, checked: f === pr.filter })), v => host.act('set_adjustment', { layer: l.name, filter: v })), { theme: TB, size: 11 });
        y += 30;
        slider(p, 'density', x, y, w, 'Density', pr.density, [0, 100], v => host.act('set_adjustment', { layer: l.name, density: v }), v => Math.round(v) + '%');
      } else if (!Object.keys(pr).length) p.text('No settings — mask or lower the opacity to control it.', x, y + 6, { size: 11, color: C.muted, max: w });
      else for (const k of Object.keys(pr)) { slider(p, 'adj-' + k, x, y, w, k[0].toUpperCase() + k.slice(1), pr[k], ADJ_RANGES[k], v => host.act('set_adjustment', { layer: l.name, [k]: v }), k === 'gamma' ? v => v.toFixed(2) : undefined); y += 40; }
      p.text(l.clip ? '↓ Clipped to the layer below' : 'Affects every layer below', x, TOP + PROPS_H - 14, { size: 10, color: C.muted });
      return;
    }
    if (l.type === 'text') {
      sub('Type layer');
      p.field('prop-text', x, y, w, 26, l.text, t => t.trim() && t !== l.text && host.act('edit_text', { layer: l.name, text: t }), { theme: TB, size: 12 }); y += 36;
      p.button(x, y, 150, 24, l.font + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, FONTS.map(f => ({ label: f, checked: f === l.font })), v => host.act('edit_text', { layer: l.name, font: v })), { theme: TB, size: 11 });
      p.field('prop-tsize', x + 158, y, 60, 24, Math.round(l.size), v => host.act('edit_text', { layer: l.name, size: Number(v) }), { theme: TB, numeric: true });
      p.text('px', x + 224, y + 12, { size: 11, color: C.muted });
      swatchBtn(p, x + w - 24, y, l.color, c => host.act('edit_text', { layer: l.name, color: c }));
      y += 34;
      p.button(x, y, 60, 24, 'Bold', () => host.act('edit_text', { layer: l.name, weight: l.weight >= 700 ? 400 : 800 }), { theme: TB, size: 11, active: l.weight >= 700, weight: 700 });
      y += 34;
    }
    if (l.type === 'image' || l.type === 'shape' || l.type === 'text') {
      if (l.type !== 'text') sub(l.type === 'image' ? (l.smart ? 'Smart Object' : 'Pixel layer (photo)') : 'Shape · ' + (l.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'));
      const b = box(l);
      const fieldsRow = (items) => {
        items.forEach(([lab, val, fn], i) => {
          const fx = x + i * (w / items.length);
          p.text(lab, fx, y + 12, { size: 11, color: C.muted });
          p.field('prop-' + lab, fx + 16, y, w / items.length - 22, 24, val, fn, { theme: TB, numeric: true });
        });
        y += 32;
      };
      fieldsRow([['X', Math.round(l.x), v => host.act('transform', { layer: l.name, x: Number(v) })], ['Y', Math.round(l.y), v => host.act('transform', { layer: l.name, y: Number(v) })]]);
      if (l.type !== 'text') {
        fieldsRow([['W', Math.round(b.w), v => host.act('transform', { layer: l.name, width: Number(v) })], ['H', Math.round(b.h), v => host.act('transform', { layer: l.name, height: Number(v) })]]);
        fieldsRow([['∠', l.rot || 0, v => host.act('transform', { layer: l.name, rotate: Number(v) })], ['%', l.type === 'image' ? Math.round(l.w / native(l).w * 1000) / 10 : 100, v => host.act('transform', { layer: l.name, scale: Number(v) })]]);
      }
      if (l.type === 'shape') { p.text('Fill', x, y + 12, { size: 11, color: C.muted }); swatchBtn(p, x + 30, y, l.color, c => host.act('set_fill', { layer: l.name, color: c })); y += 32; }
      if (l.type === 'image') {
        const scale = l.w / native(l).w;
        if ((!l.smart && scale > l.minScale * 1.02) || scale > 1.05) p.text('⚠ Enlarged past its pixels — looks soft and blocky', x, y + 6, { size: 10, color: '#f0b85a', max: w });
        else if (l.destructive.length) p.text(`Pixels edited directly: ${l.destructive.map(d => d.adj).join(', ')}`, x, y + 6, { size: 10, color: C.muted, max: w });
      }
    }
    if (l.type === 'fill') {
      sub(l.gradient ? 'Gradient Fill' : 'Solid Color Fill');
      if (l.gradient) {
        p.text('From', x, y + 12, { size: 11, color: C.muted }); swatchBtn(p, x + 40, y, l.gradient.colors[0], c => host.act('set_fill', { layer: l.name, from_color: c }));
        p.text('To', x + 90, y + 12, { size: 11, color: C.muted }); swatchBtn(p, x + 116, y, l.gradient.colors[1], c => host.act('set_fill', { layer: l.name, to_color: c }));
      } else { p.text('Colour', x, y + 12, { size: 11, color: C.muted }); swatchBtn(p, x + 50, y, l.color, c => host.act('set_fill', { layer: l.name, color: c })); p.text(l.color, x + 84, y + 12, { size: 11, color: C.text, family: 'Consolas, monospace' }); }
      y += 34;
    }
    if (l.type === 'pixel') { sub('Pixel layer'); p.text(isEmptyPixel(l) ? 'Empty — paint, fill or heal on it.' : `${l.strokes.length} strokes · ${l.fills.length} fills · ${l.heals.length} heals · ${l.patches.length} content-aware fills`, x, y + 6, { size: 11, color: C.muted, max: w }); y += 24; }
    const fx = Object.keys(l.fx);
    if (fx.length) p.text('fx  ' + fx.map(f => f[0].toUpperCase() + f.slice(1)).join(' · '), x, Math.min(y + 8, TOP + PROPS_H - 30), { size: 10, color: '#9fc3ff', max: w });
    p.text(`Canvas ${state.doc.w} × ${state.doc.h} px · ${state.doc.ppi} ppi · ${state.doc.mode}`, x, TOP + PROPS_H - 14, { size: 10, color: C.muted, max: w });
  }

  function layerRows() {
    // Top of the panel is the top of the stack; group headers precede members.
    const rows = [];
    const list = [...state.layers].reverse();
    let lastGroup = null;
    for (const l of list) {
      if (l.group && l.group !== lastGroup) rows.push({ header: l.group });
      lastGroup = l.group;
      rows.push({ layer: l });
    }
    return rows;
  }
  function drawLayers(p) {
    const y0 = LAYERS_Y;
    panelHead(p, y0, 'Layers');
    const l = active();
    // blend + opacity
    const by = y0 + 32;
    p.button(PX + 10, by, 150, 24, (l ? BLEND_LABEL(l.blend) : 'Normal') + '  ⌄', (pt) => l && host.openMenu(pt.x, pt.y, BLENDS.map(b => ({ label: BLEND_LABEL(b), value: b, checked: b === l.blend })), v => host.act('set_layer', { layer: l.name, blend: v }), 170), { theme: TB, size: 11, disabled: !l || l.type === 'adjust' && false });
    p.text('Opacity:', PX + 170, by + 12, { size: 11, color: C.muted });
    p.field('opacity', PX + 222, by, 54, 24, l ? l.opacity + '%' : '', v => l && host.act('set_layer', { layer: l.name, opacity: Number(String(v).replace('%', '')) }), { theme: TB });
    const listY = by + 32, listH = H - listY - 32;
    const rows = layerRows();
    const maxScroll = Math.max(0, rows.length * ROW_H - listH);
    ui.scroll = clamp(ui.scroll, 0, maxScroll);
    p.line(PX, listY - 0.5, W, listY - 0.5, C.line);
    p.pushClip(PX, listY, PANEL_W, listH);
    rows.forEach((r, i) => {
      const y = listY + i * ROW_H - ui.scroll;
      if (y + ROW_H < listY || y > listY + listH) return;
      if (r.header) {
        p.rect(PX, y, PANEL_W, ROW_H, '#2d2d2d');
        p.text('▾ 📁  ' + r.header, PX + 34, y + ROW_H / 2, { size: 12, color: '#e0e0e0', weight: 600 });
        p.line(PX, y + ROW_H - 0.5, W, y + ROW_H - 0.5, '#262626');
        return;
      }
      const L0 = r.layer;
      const sel = L0.id === state.active;
      const dragging = ui.drag?.kind === 'layer' && ui.drag.id === L0.id;
      p.rect(PX, y, PANEL_W, ROW_H, sel ? C.sel : dragging ? '#3a3a3a' : C.panel);
      p.line(PX, y + ROW_H - 0.5, W, y + ROW_H - 0.5, '#262626');
      // eye
      p.text(L0.visible ? '👁' : '·', PX + 16, y + ROW_H / 2, { size: 12, color: L0.visible ? '#ddd' : '#666', align: 'center' });
      p.hit(PX + 2, y, 28, ROW_H, { cursor: 'pointer', down: () => host.act('set_layer', { layer: L0.name, visible: !L0.visible }) });
      p.line(PX + 30.5, y + 4, PX + 30.5, y + ROW_H - 4, '#262626');
      let x = PX + 36 + (L0.group ? 12 : 0);
      if (L0.clip) { p.text('↳', x + 2, y + ROW_H / 2, { size: 12, color: '#bbb' }); x += 16; }
      // thumbnail
      const tw = 36, th = 26, ty = y + (ROW_H - th) / 2;
      const targetLayer = sel && state.target === 'layer';
      thumb(p, L0, x, ty, tw, th);
      p.box(x - 1, ty - 1, tw + 2, th + 2, targetLayer ? '#fff' : '#555', targetLayer ? 1.5 : 1);
      p.hit(x, ty, tw, th, { cursor: 'pointer', down: () => { host.act('select_layer', { layer: L0.name }); } });
      x += tw + 6;
      if (L0.mask) {
        const mx = x;
        maskThumb(p, L0.mask, mx, ty, tw, th);
        const targetMask = sel && state.target === 'mask';
        p.box(mx - 1, ty - 1, tw + 2, th + 2, targetMask ? '#fff' : '#555', targetMask ? 1.5 : 1);
        p.hit(mx, ty, tw, th, { cursor: 'pointer', down: () => host.act('select_layer', { layer: L0.name, target: 'mask' }), right: (pt) => host.openMenu(pt.x, pt.y, [{ label: 'Invert mask', value: 'inv' }, { label: 'Delete Layer Mask', value: 'del' }], v => host.act(v === 'inv' ? 'invert_mask' : 'delete_mask', { layer: L0.name })) });
        x += tw + 6;
      }
      const editId = 'rename-' + L0.id;
      const fxw = Object.keys(L0.fx).length ? 22 : 0;
      if (host.edit?.id === editId) p.field(editId, x, y + 6, W - x - 8 - fxw, 22, L0.name, null, { theme: TB, size: 12 });
      else {
        p.text(L0.name, x, y + ROW_H / 2 - (L0.type === 'adjust' || L0.type === 'text' || L0.smart ? 5 : 0), { size: 12, color: L0.visible ? '#e8e8e8' : '#888', max: W - x - 12 - fxw, italic: false });
        const subtitle = L0.type === 'adjust' ? L0.adj : L0.type === 'text' ? 'Type' : L0.smart ? 'Smart Object' : '';
        if (subtitle) p.text(subtitle, x, y + ROW_H / 2 + 8, { size: 9, color: C.muted, max: W - x - 12 - fxw });
      }
      if (fxw) p.text('fx', W - 18, y + ROW_H / 2, { size: 11, color: '#9fc3ff', align: 'center', weight: 700, italic: true });
      p.hit(x, y, W - x, ROW_H, {
        cursor: 'pointer',
        down: (pt) => { host.act('select_layer', { layer: L0.name }); ui.drag = { kind: 'layer', id: L0.id, y0: pt.y, over: null }; },
        move: (pt) => { if (ui.drag?.kind === 'layer') ui.drag.over = Math.floor((pt.y - listY + ui.scroll) / ROW_H); },
        up: () => {
          const d = ui.drag; ui.drag = null;
          if (!d || d.over === null) return;
          const target = layerRows()[clamp(d.over, 0, rows.length - 1)]?.layer;
          if (target && target.id !== L0.id) host.act('reorder_layer', { layer: L0.name, [idx(target) > idx(L0) ? 'above' : 'below']: target.name });
        },
        dbl: () => host.beginEdit({ id: editId, text: L0.name, selectAll: true, onCommit: t => { if (t.trim() && t.trim() !== L0.name) host.act('rename_layer', { layer: L0.name, name: t.trim() }); } }),
        right: (pt) => host.openMenu(pt.x, pt.y, [
          { label: 'Rename…', value: 'rename' }, { label: 'Duplicate Layer', value: 'dup' }, { label: 'Delete Layer', value: 'del' }, '-',
          { label: L0.clip ? 'Release Clipping Mask' : 'Create Clipping Mask', value: 'clip', disabled: idx(L0) === 0 },
          { label: 'Convert to Smart Object', value: 'smart', disabled: L0.type !== 'image' || L0.smart },
          { label: 'Group with layer below', value: 'group', disabled: idx(L0) === 0 }, '-',
          ...Object.keys(STYLES).map(st => ({ label: (L0.fx[st] ? 'Remove ' : 'Add ') + st[0].toUpperCase() + st.slice(1), value: 'fx:' + st, disabled: L0.type === 'adjust' })),
        ], v => {
          if (v === 'rename') host.beginEdit({ id: editId, text: L0.name, selectAll: true, onCommit: t => { if (t.trim() && t.trim() !== L0.name) host.act('rename_layer', { layer: L0.name, name: t.trim() }); } });
          else if (v === 'dup') host.act('duplicate_layer', { layer: L0.name });
          else if (v === 'del') host.act('delete_layer', { layer: L0.name });
          else if (v === 'clip') host.act('set_clipping', { layer: L0.name, clip: !L0.clip });
          else if (v === 'smart') host.act('convert_to_smart', { layer: L0.name });
          else if (v === 'group') host.act('group_layers', { layers: [L0.name, state.layers[idx(L0) - 1].name] });
          else if (v.startsWith('fx:')) { const st = v.slice(3); host.act(L0.fx[st] ? 'remove_style' : 'add_style', { layer: L0.name, style: st }); }
        }, 220),
      });
    });
    if (ui.drag?.kind === 'layer' && ui.drag.over !== null) { const yy = listY + clamp(ui.drag.over, 0, rows.length) * ROW_H - ui.scroll; p.line(PX, yy, W, yy, C.accent, 2); }
    p.popClip();
    p.hit(PX, listY, PANEL_W, listH, { wheel: (pt, e) => { ui.scroll = clamp(ui.scroll + Math.sign(e.deltaY) * ROW_H, 0, maxScroll); } });
    // bottom bar
    const bb = H - 30;
    p.rect(PX, bb, PANEL_W, 30, C.head);
    p.line(PX, bb + 0.5, W, bb + 0.5, C.line);
    const btns = [
      ['fx', (pt) => l && host.openMenu(pt.x - 140, pt.y - 110, Object.keys(STYLES).map(st => ({ label: st[0].toUpperCase() + st.slice(1) + '…', value: st, checked: !!l.fx[st] })), v => host.act(l.fx[v] ? 'remove_style' : 'add_style', { layer: l.name, style: v }), 170), 'Add a layer style'],
      ['◐', () => l && host.act('add_mask', { layer: l.name }), 'Add layer mask (from the selection if there is one)'],
      ['◑', (pt) => adjustmentMenu(pt.x - 150, pt.y - 330), 'New fill or adjustment layer'],
      ['🗀', () => l && host.act('group_layers', { layers: [l.name] }), 'Group the selected layer'],
      ['＋', () => host.act('new_layer', {}), 'New empty layer'],
      ['🗑', () => l && host.act('delete_layer', { layer: l.name }), 'Delete layer'],
    ];
    btns.forEach(([ic, fn, tip], i) => {
      const x = PX + PANEL_W - 10 - (btns.length - i) * 34;
      const hov = p.hover(x, bb + 3, 30, 24);
      if (hov) p.rrect(x, bb + 3, 30, 24, 3, '#444');
      p.text(ic, x + 15, bb + 15, { size: ic === 'fx' ? 12 : 13, color: '#d0d0d0', align: 'center', weight: ic === 'fx' ? 700 : 400, italic: ic === 'fx' });
      p.hit(x, bb + 3, 30, 24, { cursor: 'pointer', down: fn });
      if (hov) { const tw2 = p.measure(tip, 11) + 16; p.rrect(Math.min(x, W - tw2 - 4), bb - 28, tw2, 22, 4, '#111'); p.text(tip, Math.min(x, W - tw2 - 4) + 8, bb - 17, { size: 11, color: '#eee' }); }
    });
  }
  function thumb(p, l, x, y, w, h) {
    p.rect(x, y, w, h, '#fff');
    for (let yy = 0; yy < h; yy += 4) for (let xx = (yy / 4) % 2 ? 4 : 0; xx < w; xx += 8) p.rect(x + xx, y + yy, 4, 4, '#ddd');
    if (l.type === 'image') p.ctx.drawImage(imageCanvas(l.src), x, y, w, h);
    else if (l.type === 'fill') {
      if (l.gradient) { const g = p.ctx.createLinearGradient(x, y, x + w, y); g.addColorStop(0, l.gradient.colors[0]); g.addColorStop(1, l.gradient.colors[1]); p.ctx.fillStyle = g; p.ctx.fillRect(x, y, w, h); }
      else p.rect(x, y, w, h, l.color);
    } else if (l.type === 'adjust') { p.rect(x, y, w, h, '#2a2a2a'); p.text({ 'Black & White': '◧', 'Hue/Saturation': '◒', 'Photo Filter': '◍', 'Color Balance': '⚖', Levels: '▁▃▆', Exposure: '±', Invert: '◩', Vibrance: '▽', 'Brightness/Contrast': '☼' }[l.adj] || '◑', x + w / 2, y + h / 2, { size: 13, color: '#ddd', align: 'center' }); }
    else if (l.type === 'text') { p.rect(x, y, w, h, '#3a3a3a'); p.text('T', x + w / 2, y + h / 2, { size: 16, color: '#eee', align: 'center', weight: 700 }); }
    else if (l.type === 'shape') { p.rect(x, y, w, h, '#3a3a3a'); if (l.shape === 'ellipse') p.circle(x + w / 2, y + h / 2, h / 2 - 4, l.color); else p.rrect(x + 6, y + 5, w - 12, h - 10, 2, l.color); }
    else if (l.type === 'pixel') {
      const s = w / state.doc.w;
      for (const f of l.fills) p.rect(x, y, w, h, f.color || '#888');
      for (const st of l.strokes) p.circle(x + st.pts[0][0] * s, y + st.pts[0][1] * (h / state.doc.h), 2, st.color);
      for (const hh of l.heals) p.circle(x + hh.x * s, y + hh.y * (h / state.doc.h), 1.5, '#d88');
    }
  }
  function maskThumb(p, m, x, y, w, h) {
    const sx = w / state.doc.w, sy = h / state.doc.h, c = p.ctx;
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    if (m.grad) { const g = c.createLinearGradient(x + m.grad.from[0] * sx, y + m.grad.from[1] * sy, x + m.grad.to[0] * sx, y + m.grad.to[1] * sy); g.addColorStop(0, '#fff'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(x, y, w, h); }
    else if (m.kind === 'all') { c.fillStyle = m.value ? '#fff' : '#000'; c.fillRect(x, y, w, h); }
    else {
      c.fillStyle = m.invert ? '#fff' : '#000'; c.fillRect(x, y, w, h);
      c.fillStyle = m.invert ? '#000' : '#fff'; c.beginPath(); m.pts.forEach(([px, py], i) => (i ? c.lineTo(x + px * sx, y + py * sy) : c.moveTo(x + px * sx, y + py * sy))); c.closePath(); c.fill();
    }
    for (const st of m.strokes || []) { c.strokeStyle = st.value ? '#fff' : '#000'; c.lineWidth = Math.max(1, st.size * sx); c.lineCap = 'round'; c.beginPath(); st.pts.forEach(([px, py], i) => (i ? c.lineTo(x + px * sx, y + py * sy) : c.moveTo(x + px * sx, y + py * sy))); c.stroke(); }
    c.restore();
  }

  function drawStatus(p) {
    const y = H - STATUS_H;
    p.rect(TOOL_W, y, PX - TOOL_W, STATUS_H, '#2b2b2b');
    p.line(TOOL_W, y + 0.5, PX, y + 0.5, C.line);
    const v = view();
    const m = p.mouse;
    const [dx, dy] = toDoc(m, v);
    const inDoc = dx >= 0 && dy >= 0 && dx <= state.doc.w && dy <= state.doc.h && m.x < PX;
    const sel = state.selection ? (() => { const b = polyBox(state.selection.pts); return `   ·   Selection ${Math.round(b.w)} × ${Math.round(b.h)} px${state.selection.feather ? ', feather ' + state.selection.feather : ''}${state.selection.inverted ? ' (inverted)' : ''}`; })() : '';
    p.text(`${Math.round(v.s * 100)}%   ·   ${state.doc.w} × ${state.doc.h} px (${(state.doc.w / state.doc.ppi).toFixed(2)} × ${(state.doc.h / state.doc.ppi).toFixed(2)} in @ ${state.doc.ppi} ppi)   ·   ${state.doc.mode}${inDoc ? `   ·   X ${Math.round(dx)}  Y ${Math.round(dy)}` : ''}${sel}`, TOOL_W + 10, y + STATUS_H / 2, { size: 10, color: '#a8a8a8', max: PX - TOOL_W - 20 });
    if (state.exports.length) { const e = state.exports.at(-1); p.text(`Exported ${e.name}.${e.format.toLowerCase()} ✓`, PX - 10, y + STATUS_H / 2, { size: 10, color: '#7fd18b', align: 'right' }); }
  }

  // ------------------------------------------------------------- keyboard
  function onKey(e) {
    if (ui.dialog) { if (e.key === 'Escape') { ui.dialog = null; return true; } if (e.key === 'Enter') { const d = ui.dialog; const vals = Object.fromEntries(d.fields.map(f => [f.key, f.value])); ui.dialog = null; d.onOk(vals); return true; } return false; }
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (state.tool === 'crop' && ui.crop && e.key === 'Enter') { commitCrop(); return true; }
    if (e.key === 'Escape') { if (ui.crop) ui.crop = null; else if (state.selection) host.act('deselect', {}); return true; }
    if (mod && k === 'd') { host.act('deselect', {}); return true; }
    if (mod && k === 'a') { host.act('select_all', {}); return true; }
    if (mod && e.shiftKey && k === 'i') { host.act('invert_selection', {}); return true; }
    if (mod && e.shiftKey && k === 'n') { host.act('new_layer', {}); return true; }
    if (mod && k === 'j') { const l = active(); if (l) host.act('duplicate_layer', { layer: l.name }); return true; }
    if (mod && k === 'i' && state.target === 'mask') { host.act('invert_mask', { layer: active().name }); return true; }
    if (mod && e.altKey && k === 'g') { const l = active(); if (l) host.act('set_clipping', { layer: l.name, clip: !l.clip }); return true; }
    if (mod && k === 'g') { const l = active(); if (l) host.act('group_layers', { layers: [l.name] }); return true; }
    if (mod && (k === '[' || k === ']')) { const l = active(); if (l) host.act('reorder_layer', { layer: l.name, to: k === ']' ? 'up' : 'down' }); return true; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && e.shiftKey && state.selection) { host.act('content_aware_fill', {}); return true; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && !mod && !state.selection) { const l = active(); if (l) host.act('delete_layer', { layer: l.name }); return true; }
    if (mod) return false;
    if (k === 'x') { host.act('set_color', { foreground: state.bg, background: state.fg }); return true; }
    if (k === 'd') { host.act('set_color', { foreground: '#000000', background: '#ffffff' }); return true; }
    if (k === '[' || k === ']') { host.act('set_brush', { size: Math.max(1, state.brush.size + (k === ']' ? 10 : -10)) }); return true; }
    const t = TOOLS.find(x => x[3].toLowerCase() === k);
    if (t) { host.act('select_tool', { tool: t[0] }); return true; }
    return false;
  }

  // ------------------------------------------------------------- describe
  function describe() {
    const d = state.doc;
    const lines = [`Photo editor document "${d.name}.psd": ${d.w} × ${d.h} px, ${d.ppi} ppi (${(d.w / d.ppi).toFixed(2)} × ${(d.h / d.ppi).toFixed(2)} in), ${d.mode}. Tool: ${TOOLS.find(t => t[0] === state.tool)[2]}. Foreground ${state.fg}, background ${state.bg}. Brush size ${state.brush.size}${state.brush.sampleAll ? ', Sample All Layers on' : ''}.`];
    if (state.selection) { const b = polyBox(state.selection.pts); lines.push(`Selection (${state.selection.shape}): bounds x ${Math.round(b.x)}, y ${Math.round(b.y)}, ${Math.round(b.w)} × ${Math.round(b.h)}${state.selection.feather ? `, feather ${state.selection.feather}px` : ''}${state.selection.inverted ? ', inverted' : ''}.`); }
    else lines.push('No selection.');
    lines.push('Layers panel (top to bottom):');
    for (const l of [...state.layers].reverse()) {
      const sel = l.id === state.active ? ` [ACTIVE${state.target === 'mask' ? ', editing mask' : ''}]` : '';
      const bits = [];
      if (!l.visible) bits.push('HIDDEN');
      if (l.opacity !== 100) bits.push(`opacity ${l.opacity}%`);
      if (l.blend !== 'normal') bits.push(`blend ${BLEND_LABEL(l.blend)}`);
      if (l.clip) bits.push('clipped to layer below');
      if (l.group) bits.push(`in group "${l.group}"`);
      if (l.type === 'image') { const b = box(l); bits.push(`photo${l.smart ? ' (Smart Object)' : ''} at x ${Math.round(b.x)}, y ${Math.round(b.y)}, ${Math.round(b.w)} × ${Math.round(b.h)}${l.rot ? `, rotated ${l.rot}°` : ''}${l.flip ? ', flipped' : ''}`); if (l.heals.length) bits.push(`${l.heals.length} heals`); if (l.patches.length) bits.push(`${l.patches.length} content-aware fills`); if (l.filters.length) bits.push('filters: ' + l.filters.map(f => f.name).join(', ')); if (l.destructive.length) bits.push('pixels adjusted: ' + l.destructive.map(x => x.adj).join(', ')); }
      if (l.type === 'pixel') bits.push(isEmptyPixel(l) ? 'empty pixel layer' : `pixel layer: ${l.fills.length} fills, ${l.strokes.length} strokes, ${l.heals.length} heals at ${l.heals.map(h => `(${Math.round(h.x)},${Math.round(h.y)}) size ${Math.round(h.size)}`).join(' ')}, ${l.patches.length} content-aware fills`);
      if (l.type === 'text') bits.push(`text "${l.text}" ${Math.round(l.size)}px ${l.font} ${l.weight >= 700 ? 'bold ' : ''}${l.color} at x ${Math.round(l.x)}, y ${Math.round(l.y)} (width ${Math.round(textWidth(l))})`);
      if (l.type === 'shape') bits.push(`${l.shape} ${l.color} at x ${Math.round(l.x)}, y ${Math.round(l.y)}, ${Math.round(l.w)} × ${Math.round(l.h)}`);
      if (l.type === 'fill') bits.push(l.gradient ? `gradient fill ${l.gradient.colors.join(' → ')}` : `solid colour fill ${l.color}`);
      if (l.type === 'adjust') bits.push(`${l.adj} adjustment ${JSON.stringify(l.params)}`);
      if (l.mask) { const m = l.mask; bits.push('mask: ' + (m.grad ? `gradient white at (${m.grad.from.map(Math.round)}) to black at (${m.grad.to.map(Math.round)})` : m.kind === 'all' ? (m.value ? 'reveal all' : 'hide all') : `${m.invert ? 'hides' : 'reveals'} a ${Math.round(polyBox(m.pts).w)} × ${Math.round(polyBox(m.pts).h)} area at (${Math.round(polyBox(m.pts).x)}, ${Math.round(polyBox(m.pts).y)})${m.feather ? `, feather ${Math.round(m.feather)}` : ''}`) + (m.strokes?.length ? `, ${m.strokes.length} painted strokes` : '')); }
      const fx = Object.entries(l.fx).map(([k, v]) => `${k} ${JSON.stringify(v)}`);
      if (fx.length) bits.push('styles: ' + fx.join('; '));
      lines.push(`  ${l.name}${sel}: ${bits.join('; ')}`);
    }
    if (state.exports.length) lines.push('Exported: ' + state.exports.map(e => `${e.name}.${e.format.toLowerCase()} ${e.w}×${e.h} q${e.quality}`).join(', '));
    return lines.join('\n');
  }

  // Where an action's control is on screen, for the example's demo pointer.
  // Returns { x, y } (plus { to } for drags) or null when it is off screen.
  function locate(name, a = {}) {
    const menuX = { File: 52, Edit: 88, Image: 131, Layer: 176, Select: 262, Filter: 307 };
    const my = MENU_H / 2, bb = H - 30, blendY = LAYERS_Y + 44;
    const button = i => ({ x: PX + PANEL_W - 10 - (6 - i) * 34 + 15, y: bb + 15 });
    const row = ref => {
      const rows = layerRows(), want = String(ref ?? active()?.name ?? '').toLowerCase();
      const i = rows.findIndex(r => r.layer?.name.toLowerCase() === want);
      const y = LAYERS_Y + 64 + i * ROW_H - ui.scroll + ROW_H / 2;
      return i < 0 || y > bb ? null : { x: PX + 150, y, eye: { x: PX + 16, y } };
    };
    const v = view(), scr = (x, y) => ({ x: v.ox + x * v.s, y: v.oy + y * v.s });
    switch (name) {
      case 'select_layer': return row(a.layer);
      case 'add_style': case 'remove_style': return button(0);
      case 'add_mask': return button(1);
      case 'add_adjustment': case 'add_fill_layer': return button(2);
      case 'new_layer': return button(4);
      case 'delete_layer': return button(5);
      case 'set_layer':
        if (a.blend !== undefined) return { x: PX + 85, y: blendY };
        if (a.opacity !== undefined) return { x: PX + 249, y: blendY };
        return a.visible !== undefined ? row(a.layer)?.eye ?? null : row(a.layer);
      case 'select_subject': case 'select_sky': case 'invert_selection': case 'deselect': return { x: menuX.Select, y: my };
      case 'export': return { x: menuX.File, y: my };
      case 'canvas_size': case 'image_size': case 'set_mode': return { x: menuX.Image, y: my };
      case 'add_text': return { ...scr(num(a.x ?? 0, 'x'), num(a.y ?? 0, 'y')), y: scr(0, num(a.y ?? 0, 'y')).y + 12 };
      case 'select': {
        const x = num(a.x ?? 0, 'x'), y = num(a.y ?? 0, 'y');
        return { ...scr(x, y), to: scr(x + num(a.width ?? 0, 'width'), y + num(a.height ?? 0, 'height')) };
      }
      default: return null;
    }
  }

  return {
    kind: 'raster',
    state,
    ui,
    actions,
    render,
    onKey,
    describe,
    locate,
    animating: () => !!state.selection || !!ui.drag || host.edit?.id === 'new-text',
    afterRestore() { ui.drag = null; ui.crop = null; ui.dialog = null; },
    dispose() { ui.cache = null; offPhoto(); },
    q: { layer: r => { try { return byRef(r); } catch { return null; } }, box, corners, regionPoly, maskAt, toneAt, healsCovering, isEmptyPixel, textWidth, native, imgToDoc, inPoly, polyBox, polyArea, hsl, clipBase, idx, edgeDist },
  };
}
