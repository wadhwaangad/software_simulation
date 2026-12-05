// Onshape-like parametric CAD: sketches on planes (lines, rectangles, circles,
// slots, arc slots, dimensions), extrude / revolve / circular pattern features,
// and an exact ray-cast CSG renderer of the resulting part.

import { W, H, clamp } from '../ui/kit.js';

const TITLE_H = 40, TOOL_H = 46, TOP = TITLE_H + TOOL_H, LEFT_W = 250;
const VX0 = LEFT_W, VY0 = TOP, VW = W - LEFT_W, VH = H - TOP;
const BLUE = '#2b6fd6';
const PLANES = {
  Top: { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
  Front: { u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] },
  Right: { u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] },
};
const VIEWS = { Isometric: [-45, 30], Top: [-90, 90], Front: [-90, 0], Right: [0, 0] };
const SKETCH_TOOLS = [['select', '↖', 'Select'], ['line', '╱', 'Line'], ['rect', '▭', 'Rectangle'], ['circle', '◯', 'Circle'], ['slot', '⊂⊃', 'Slot'], ['arcslot', '◠', 'Arc slot'], ['dimension', '↔', 'Dimension']];

// --------------------------------------------------------------- vector math
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function rotate(p, axis, ang) { // Rodrigues, axis unit, through origin
  const c = Math.cos(ang), s = Math.sin(ang);
  const kxv = cross(axis, p), kdv = dot(axis, p);
  return [p[0] * c + kxv[0] * s + axis[0] * kdv * (1 - c), p[1] * c + kxv[1] * s + axis[1] * kdv * (1 - c), p[2] * c + kxv[2] * s + axis[2] * kdv * (1 - c)];
}

// ------------------------------------------------------------ 2D geometry
function pip(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function arcPts(cx, cy, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
}
// Closed loops for one sketch entity: { pts, tags } — edge i (pts[i]→pts[i+1]) has tag tags[i].
function entityLoops(e) {
  const T = k => e.id * 16 + k;
  if (e.kind === 'rect') {
    const { x, y, w, h } = e;
    return [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], tags: [T(0), T(1), T(2), T(3)] }];
  }
  if (e.kind === 'circle') {
    const pts = arcPts(e.cx, e.cy, e.r, 0, Math.PI * 2, 72).slice(0, -1);
    return [{ pts, tags: pts.map(() => T(0)) }];
  }
  if (e.kind === 'slot') {
    const [ax, ay] = e.a, [bx, by] = e.b;
    const ang = Math.atan2(by - ay, bx - ax), r = e.r;
    const capB = arcPts(bx, by, r, ang + Math.PI / 2, ang - Math.PI / 2, 24);
    const capA = arcPts(ax, ay, r, ang - Math.PI / 2, ang - Math.PI * 1.5, 24);
    const pts = [...capB, ...capA];
    const tags = [...capB.slice(0, -1).map(() => T(1)), T(2), ...capA.slice(0, -1).map(() => T(3)), T(0)];
    return [{ pts, tags }];
  }
  if (e.kind === 'arcslot') {
    const { c: [cx, cy], R, r } = e;
    const a0 = e.a0 * Math.PI / 180, a1 = e.a1 * Math.PI / 180;
    const span = a1 - a0, n = Math.max(12, Math.ceil(Math.abs(span) / 0.08));
    const outer = arcPts(cx, cy, R + r, a0, a1, n);
    const e1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)], e0 = [cx + R * Math.cos(a0), cy + R * Math.sin(a0)];
    const s = Math.sign(span) || 1;
    const capEnd = arcPts(e1[0], e1[1], r, a1, a1 + s * Math.PI, 16).slice(1, -1);
    const inner = arcPts(cx, cy, R - r, a1, a0, n);
    const capStart = arcPts(e0[0], e0[1], r, a0 + s * Math.PI, a0 + s * 2 * Math.PI, 16).slice(1, -1);
    const pts = [...outer, ...capEnd, ...inner, ...capStart];
    const tags = [...outer.map(() => T(0)), ...capEnd.map(() => T(1)), ...inner.map(() => T(2)), ...capStart.map(() => T(3))];
    tags[outer.length - 1] = T(1);
    tags[outer.length + capEnd.length + inner.length - 1] = T(3);
    return [{ pts, tags }];
  }
  return [];
}
// Chain sketch lines into closed loops.
function lineLoops(lines) {
  const key = p => p[0].toFixed(3) + ',' + p[1].toFixed(3);
  const unused = new Set(lines.map((_, i) => i));
  const loops = [], open = [];
  while (unused.size) {
    const i0 = unused.values().next().value;
    unused.delete(i0);
    const chain = [lines[i0]];
    const pts = [lines[i0].a, lines[i0].b];
    const tags = [lines[i0].id * 16];
    let closed = false;
    for (;;) {
      const end = key(pts[pts.length - 1]);
      if (end === key(pts[0]) && chain.length > 1) { closed = true; pts.pop(); break; }
      let found = -1, flip = false;
      for (const j of unused) {
        if (key(lines[j].a) === end) { found = j; break; }
        if (key(lines[j].b) === end) { found = j; flip = true; break; }
      }
      if (found < 0) break;
      unused.delete(found);
      const l = lines[found];
      chain.push(l);
      pts.push(flip ? l.a : l.b);
      tags.push(l.id * 16);
    }
    if (closed) loops.push({ pts, tags });
    else open.push(chain);
  }
  return { loops, open };
}
function sketchProfile(sk) {
  const loops = [];
  for (const e of sk.entities) loops.push(...entityLoops(e));
  const { loops: ll, open } = lineLoops(sk.entities.filter(e => e.kind === 'line'));
  loops.push(...ll);
  return prepareRegion(loops, open.length);
}
// Region rule: overlapping shapes union; a shape fully inside another is a hole (nesting parity).
function prepareRegion(loops, openChains = 0) {
  const info = loops.map(l => {
    const xs = l.pts.map(p => p[0]), ys = l.pts.map(p => p[1]);
    return { ...l, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], depth: 0 };
  });
  for (const a of info) {
    for (const b of info) {
      if (a === b) continue;
      if (a.bb[0] >= b.bb[0] - 1e-6 && a.bb[1] >= b.bb[1] - 1e-6 && a.bb[2] <= b.bb[2] + 1e-6 && a.bb[3] <= b.bb[3] + 1e-6
        && a.pts.every((p, i) => i % 3 || pip(b.pts, p[0], p[1]))) a.depth++;
    }
  }
  return { loops: info, openChains };
}
function inRegion(region, x, y) {
  let best = -1;
  for (const l of region.loops) {
    if (x < l.bb[0] || x > l.bb[2] || y < l.bb[1] || y > l.bb[3]) continue;
    if (l.depth > best && pip(l.pts, x, y)) best = l.depth;
  }
  return best >= 0 && best % 2 === 0;
}

// ------------------------------------------------------------- primitives
function planeFrame(sk) {
  const P = PLANES[sk.plane];
  return { o: mul(P.n, sk.offset || 0), u: P.u, v: P.v, n: P.n };
}
function compile(features) {
  const prims = [];
  const byFeature = {};
  for (const f of features) {
    if (f.type === 'sketch') continue;
    const list = [];
    if (f.type === 'extrude' || f.type === 'revolve') {
      const sk = features.find(s => s.id === f.sketch);
      if (!sk) continue;
      const region = sketchProfile(sk);
      if (!region.loops.length) continue;
      const frame = planeFrame(sk);
      const op = f.op === 'remove' ? 'sub' : 'add';
      if (f.type === 'extrude') {
        const d = f.depth;
        const [w0, w1] = f.end === 'through' ? [-500, 500] : f.end === 'symmetric' ? [-d / 2, d / 2] : f.flip ? [-d, 0] : [0, d];
        list.push({ kind: 'prism', frame, region, w0, w1, op, fid: f.id, rots: [] });
      } else {
        const vert = f.axis !== 'horizontal';
        const axisDir = vert ? frame.v : frame.u;
        const rh = {
          loops: region.loops.map(l => {
            const pts = l.pts.map(([u, v]) => (vert ? [Math.abs(u), v] : [Math.abs(v), u]));
            const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
            return { ...l, pts, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
          }),
        };
        list.push({ kind: 'rev', axisO: frame.o, axis: axisDir, region: rh, op, fid: f.id, rots: [] });
      }
    } else if (f.type === 'pattern') {
      const src = byFeature[f.feature] || [];
      const axis = PLANES[f.axis]?.n || [0, 0, 1];
      for (let k = 1; k < f.count; k++) {
        for (const p of src) list.push({ ...p, fid: f.id, rots: [...p.rots, { axis, ang: 2 * Math.PI * k / f.count }] });
      }
    }
    byFeature[f.id] = list;
    for (const p of list) { p.aabb = primAABB(p); prims.push(p); }
  }
  return prims;
}
function applyRots(p, rots, inverse) {
  if (!rots.length) return p;
  if (inverse) { for (let i = rots.length - 1; i >= 0; i--) p = rotate(p, rots[i].axis, -rots[i].ang); }
  else for (const r of rots) p = rotate(p, r.axis, r.ang);
  return p;
}
function primCorners(p) {
  const pts = [];
  if (p.kind === 'prism') {
    const [u0, v0, u1, v1] = regionBB(p.region);
    const w0 = Math.max(p.w0, -150), w1 = Math.min(p.w1, 150);
    for (const u of [u0, u1]) for (const v of [v0, v1]) for (const w of [w0, w1]) pts.push(add(p.frame.o, add(mul(p.frame.u, u), add(mul(p.frame.v, v), mul(p.frame.n, w)))));
  } else {
    const [, h0, r1, h1] = regionBB(p.region);
    const a = p.axis, t1 = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])), t2 = cross(a, t1);
    for (const h of [h0, h1]) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) pts.push(add(p.axisO, add(mul(a, h), add(mul(t1, s1 * r1), mul(t2, s2 * r1)))));
  }
  return pts.map(q => applyRots(q, p.rots, false));
}
function regionBB(region) {
  let a = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of region.loops) a = [Math.min(a[0], l.bb[0]), Math.min(a[1], l.bb[1]), Math.max(a[2], l.bb[2]), Math.max(a[3], l.bb[3])];
  return a;
}
function primAABB(p) {
  const pts = primCorners(p);
  const lo = [0, 1, 2].map(i => Math.min(...pts.map(q => q[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(q => q[i])));
  return { lo, hi };
}
function rayBox(ro, rd, b) {
  let t0 = -1e9, t1 = 1e9;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(rd[i]) < 1e-12) { if (ro[i] < b.lo[i] - 1e-6 || ro[i] > b.hi[i] + 1e-6) return false; continue; }
    let a = (b.lo[i] - ro[i]) / rd[i], c = (b.hi[i] - ro[i]) / rd[i];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}

function primInside(p, q) {
  q = applyRots(q, p.rots, true);
  if (p.kind === 'prism') {
    const d = sub(q, p.frame.o);
    const w = dot(d, p.frame.n);
    if (w < p.w0 || w > p.w1) return false;
    return inRegion(p.region, dot(d, p.frame.u), dot(d, p.frame.v));
  }
  const d = sub(q, p.axisO);
  const h = dot(d, p.axis);
  const r = Math.hypot(...sub(d, mul(p.axis, h)));
  return inRegion(p.region, r, h);
}

// Boundary crossings → inside intervals [{t0,t1,n0,n1,f0,f1}]
function buildIntervals(cands, insideAt, rd) {
  cands.sort((a, b) => a.t - b.t);
  const out = [];
  for (let i = 0; i + 1 < cands.length; i++) {
    const a = cands[i], b = cands[i + 1];
    if (b.t - a.t < 1e-7) continue;
    if (!insideAt((a.t + b.t) / 2)) continue;
    const n0 = dot(a.n, rd) < 0 ? a.n : mul(a.n, -1), n1 = dot(b.n, rd) > 0 ? b.n : mul(b.n, -1);
    const last = out[out.length - 1];
    if (last && Math.abs(last.t1 - a.t) < 1e-7) { last.t1 = b.t; last.n1 = n1; last.f1 = b.f; }
    else out.push({ t0: a.t, t1: b.t, n0, n1, f0: a.f, f1: b.f });
  }
  return out;
}
function primIntervals(p, ro0, rd0) {
  const ro = applyRots(ro0, p.rots, true), rd = applyRots(rd0, p.rots, true);
  const unrot = n => applyRots(n, p.rots, false);
  const fbase = p.fid * 100000 + (p.rots.length ? p.rots.reduce((s, r) => s + Math.round(r.ang * 1000), 0) : 0) * 7;
  if (p.kind === 'prism') {
    const F = p.frame;
    const o = sub(ro, F.o);
    const ou = dot(o, F.u), ov = dot(o, F.v), ow = dot(o, F.n);
    const du = dot(rd, F.u), dv = dot(rd, F.v), dw = dot(rd, F.n);
    let ta, tb, na, nb;
    if (Math.abs(dw) < 1e-12) {
      if (ow < p.w0 || ow > p.w1) return [];
      ta = -1e6; tb = 1e6; na = F.n; nb = F.n;
    } else {
      const t0 = (p.w0 - ow) / dw, t1 = (p.w1 - ow) / dw;
      if (dw > 0) { ta = t0; tb = t1; na = mul(F.n, -1); nb = F.n; } else { ta = t1; tb = t0; na = F.n; nb = mul(F.n, -1); }
    }
    const cands = [{ t: ta, n: unrot(na), f: fbase + 1 }, { t: tb, n: unrot(nb), f: fbase + 2 }];
    for (const l of p.region.loops) {
      const pts = l.pts;
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i], [qx, qy] = pts[(i + 1) % pts.length];
        const ex = qx - px, ey = qy - py;
        const den = du * ey - dv * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((px - ou) * ey - (py - ov) * ex) / den;
        if (t <= ta || t >= tb) continue;
        const s = ex !== 0 && Math.abs(ex) > Math.abs(ey) ? (ou + du * t - px) / ex : (ov + dv * t - py) / ey;
        if (s < 0 || s >= 1) continue;
        const nl = Math.hypot(ex, ey);
        cands.push({ t, n: unrot(add(mul(F.u, ey / nl), mul(F.v, -ex / nl))), f: fbase + 10 + l.tags[i] });
      }
    }
    return buildIntervals(cands, t => inRegion(p.region, ou + du * t, ov + dv * t), rd0);
  }
  // revolve
  const a = p.axis, o = sub(ro, p.axisO);
  const h0 = dot(o, a), h1 = dot(rd, a);
  const c0 = sub(o, mul(a, h0)), c1 = sub(rd, mul(a, h1));
  const A2 = dot(c1, c1), B2 = 2 * dot(c0, c1), C2 = dot(c0, c0);
  const cands = [];
  const normalAt = (t, nr, nh) => {
    const radial = norm(add(c0, mul(c1, t)));
    return unrot(norm(add(mul(radial, nr), mul(a, nh))));
  };
  for (const l of p.region.loops) {
    const pts = l.pts;
    for (let i = 0; i < pts.length; i++) {
      const [r0, e0] = pts[i], [r1, e1] = pts[(i + 1) % pts.length];
      const dr = r1 - r0, dh = e1 - e0;
      if (Math.abs(r0) < 1e-9 && Math.abs(r1) < 1e-9) continue;
      const len = Math.hypot(dr, dh);
      const nr = dh / len, nh = -dr / len;
      const tag = fbase + 10 + l.tags[i];
      if (Math.abs(dh) < 1e-9) {
        if (Math.abs(h1) < 1e-12) continue;
        const t = (e0 - h0) / h1;
        const r = Math.sqrt(Math.max(0, A2 * t * t + B2 * t + C2));
        if (r >= Math.min(r0, r1) && r < Math.max(r0, r1)) cands.push({ t, n: normalAt(t, nr, nh), f: tag });
        continue;
      }
      const alpha = r0 + dr * (h0 - e0) / dh, beta = dr * h1 / dh;
      const qa = beta * beta - A2, qb = 2 * alpha * beta - B2, qc = alpha * alpha - C2;
      const roots = [];
      if (Math.abs(qa) < 1e-12) { if (Math.abs(qb) > 1e-12) roots.push(-qc / qb); }
      else {
        const disc = qb * qb - 4 * qa * qc;
        if (disc >= 0) { const sq = Math.sqrt(disc); roots.push((-qb - sq) / (2 * qa), (-qb + sq) / (2 * qa)); }
      }
      for (const t of roots) {
        const s = (h0 + h1 * t - e0) / dh;
        if (s < 0 || s >= 1 || alpha + beta * t < 0) continue;
        cands.push({ t, n: normalAt(t, nr, nh), f: tag });
      }
    }
  }
  return buildIntervals(cands, t => {
    const h = h0 + h1 * t;
    return inRegion(p.region, Math.sqrt(Math.max(0, A2 * t * t + B2 * t + C2)), h);
  }, rd0);
}
function union(A, B) {
  const all = [...A, ...B].sort((x, y) => x.t0 - y.t0);
  const out = [];
  for (const iv of all) {
    const last = out[out.length - 1];
    if (last && iv.t0 <= last.t1 + 1e-9) { if (iv.t1 > last.t1) { last.t1 = iv.t1; last.n1 = iv.n1; last.f1 = iv.f1; } }
    else out.push({ ...iv });
  }
  return out;
}
function subtract(A, B) {
  let out = A;
  for (const b of B) {
    const next = [];
    for (const a of out) {
      if (b.t1 <= a.t0 || b.t0 >= a.t1) { next.push(a); continue; }
      if (b.t0 > a.t0) next.push({ t0: a.t0, n0: a.n0, f0: a.f0, t1: b.t0, n1: mul(b.n0, -1), f1: b.f0 });
      if (b.t1 < a.t1) next.push({ t0: b.t1, n0: mul(b.n1, -1), f0: b.f1, t1: a.t1, n1: a.n1, f1: a.f1 });
    }
    out = next;
  }
  return out;
}

// Solid queries shared by rendering and task checks.
export function solidQueries(features) {
  const prims = compile(features);
  const adds = prims.filter(p => p.op === 'add');
  const inside = (q, upto = Infinity) => {
    let v = false;
    for (const p of prims) {
      if (p.fid >= upto) break;
      if (p.op === 'add') { if (!v && primInside(p, q)) v = true; }
      else if (v && primInside(p, q)) v = false;
    }
    return v;
  };
  const aabb = () => {
    if (!adds.length) return null;
    const lo = [0, 1, 2].map(i => Math.min(...adds.map(p => p.aabb.lo[i])));
    const hi = [0, 1, 2].map(i => Math.max(...adds.map(p => p.aabb.hi[i])));
    return { lo, hi };
  };
  function sample(box, n, fn) {
    const step = [0, 1, 2].map(i => (box.hi[i] - box.lo[i]) / n);
    let count = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const q = [box.lo[0] + (i + 0.5) * step[0], box.lo[1] + (j + 0.5) * step[1], box.lo[2] + (k + 0.5) * step[2]];
      if (fn(q)) count++;
    }
    return { count, cell: step[0] * step[1] * step[2] };
  }
  let cached;
  function stats() {
    if (cached) return cached;
    const box = aabb();
    if (!box) return (cached = { volume: 0, bbox: null });
    const n = 44;
    const step = [0, 1, 2].map(i => (box.hi[i] - box.lo[i]) / n);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let count = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
      const q = [box.lo[0] + (i + 0.5) * step[0], box.lo[1] + (j + 0.5) * step[1], box.lo[2] + (k + 0.5) * step[2]];
      if (!inside(q)) continue;
      count++;
      for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], q[d] - step[d] / 2); hi[d] = Math.max(hi[d], q[d] + step[d] / 2); }
    }
    const volume = count * step[0] * step[1] * step[2];
    return (cached = { volume, bbox: count ? { lo, hi, size: [0, 1, 2].map(d => hi[d] - lo[d]) } : null, aabb: box });
  }
  // Fraction of a remove feature's cut profile that overlapped material just before it.
  // Sampled in the cutter's own sketch coordinates, limited along the cut direction to
  // the depth where the part exists — so a notch on an edge reads ~0.5 and a hole ~1.
  function removedFraction(fid) {
    const cutters = prims.filter(p => p.fid === fid && p.op === 'sub');
    const box = aabb();
    if (!cutters.length || !box) return 0;
    const corners = [];
    for (const x of [box.lo[0], box.hi[0]]) for (const y of [box.lo[1], box.hi[1]]) for (const z of [box.lo[2], box.hi[2]]) corners.push([x, y, z]);
    let total = 0, solid = 0;
    for (const c of cutters) {
      if (c.kind !== 'prism') continue;
      const F = c.frame;
      const local = corners.map(q => dot(sub(applyRots(q, c.rots, true), F.o), F.n));
      const w0 = Math.max(c.w0, Math.min(...local)), w1 = Math.min(c.w1, Math.max(...local));
      if (w1 <= w0) continue;
      const [u0, v0, u1, v1] = regionBB(c.region);
      const n = 28, nw = 10;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const u = u0 + (i + 0.5) * (u1 - u0) / n, v = v0 + (j + 0.5) * (v1 - v0) / n;
        if (!inRegion(c.region, u, v)) continue;
        for (let k = 0; k < nw; k++) {
          const w = w0 + (k + 0.5) * (w1 - w0) / nw;
          const q = applyRots(add(F.o, add(mul(F.u, u), add(mul(F.v, v), mul(F.n, w)))), c.rots, false);
          total++;
          if (inside(q, fid)) solid++;
        }
      }
    }
    return total ? solid / total : 0;
  }
  return { prims, inside, stats, removedFraction, aabb, sample };
}

// ======================================================================= app
export function create(task, host) {
  const state = {
    features: [],
    mode: 'part',
    sketch: null,
    tool: 'select',
    view: { az: -45, el: 30, scale: 3, px: 0, py: 0, pz: 0 },
    selFeature: null,
    selEntity: null,
    nextId: 1,
  };
  const ui = { dialog: null, pending: [], drag: null, render: null, hover: null, dim: null, savedView: null };
  for (const f of task.setup?.features || []) state.features.push({ ...JSON.parse(JSON.stringify(f)), id: state.nextId++ });

  const F = id => state.features.find(f => f.id === id);
  const byName = ref => {
    if (ref === undefined || ref === null) return null;
    return state.features.find(f => f.id === Number(ref)) || state.features.find(f => f.name.toLowerCase() === String(ref).toLowerCase()) || null;
  };
  const activeSketch = () => (state.mode === 'sketch' ? F(state.sketch) : null);
  const countOf = type => state.features.filter(f => f.type === type).length;
  const lastSketch = () => [...state.features].reverse().find(f => f.type === 'sketch');
  const num = (v, name) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error(`${name} must be a number.`); return n; };
  const pt2 = (p, name) => {
    if (!Array.isArray(p) || p.length < 2) throw new Error(`${name} must be [u, v] in mm.`);
    return [num(p[0], name), num(p[1], name)];
  };
  const requireSketch = () => {
    const sk = activeSketch();
    if (!sk) throw new Error('Start a sketch first (Sketch button, then pick a plane).');
    return sk;
  };
  function addEntity(e) {
    const sk = requireSketch();
    const ent = { id: state.nextId++, ...e };
    sk.entities.push(ent);
    state.selEntity = ent.id;
    return ent.id;
  }
  const entityByRef = (sk, ref) => {
    const e = sk.entities.find(x => x.id === Number(ref)) || sk.entities[Number(ref) - 1];
    if (!e) throw new Error(`No sketch entity "${ref}". Entities are numbered 1–${sk.entities.length}.`);
    return e;
  };

  // ----------------------------------------------------------- actions
  const actions = {
    start_sketch: {
      args: '{ "plane": "Top" | "Front" | "Right", "offset": 0 }',
      help: 'Click Sketch in the toolbar, then choose a plane (Top, Front or Right) in the dialog or feature list.',
      run({ plane, offset = 0 }) {
        if (state.mode === 'sketch') throw new Error('Finish the current sketch first.');
        const pl = Object.keys(PLANES).find(k => k.toLowerCase() === String(plane).toLowerCase());
        if (!pl) throw new Error('Choose the Top, Front or Right plane.');
        const id = state.nextId++;
        state.features.push({ id, type: 'sketch', name: 'Sketch ' + (countOf('sketch') + 1), plane: pl, offset: num(offset, 'offset'), entities: [] });
        state.mode = 'sketch';
        state.sketch = id;
        state.tool = 'line';
        state.selFeature = id;
        ui.savedView = { ...state.view };
        const [az, el] = VIEWS[pl];
        Object.assign(state.view, { az, el });
        ui.dialog = null;
      },
    },
    sketch_tool: {
      args: '{ "tool": "select" | "line" | "rect" | "circle" | "slot" | "arcslot" | "dimension" }',
      help: 'Sketch toolbar: Line (L), Rectangle (G), Circle (C), Slot, Arc slot, Dimension (D).',
      transient: true,
      run({ tool }) {
        requireSketch();
        if (!SKETCH_TOOLS.some(t => t[0] === tool)) throw new Error(`Unknown sketch tool "${tool}".`);
        state.tool = tool;
        ui.pending = [];
      },
    },
    sketch_line: {
      args: '{ "points": [[0,0],[80,0],[80,10]], "closed": false }  (sketch coordinates in mm; consecutive points are joined)',
      help: 'Line tool: click to place points; click the first point again to close the profile.',
      run({ points, from, to, closed = false }) {
        const pts = (points || [from, to]).map((p, i) => pt2(p, 'point ' + (i + 1)));
        if (pts.length < 2) throw new Error('A line needs two points.');
        if (closed) pts.push(pts[0]);
        const ids = [];
        for (let i = 0; i + 1 < pts.length; i++) {
          if (Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) < 1e-6) continue;
          ids.push(addEntity({ kind: 'line', a: pts[i], b: pts[i + 1] }));
        }
        return ids;
      },
    },
    sketch_rect: {
      args: '{ "corner": [0,0], "width": 80, "height": 10 }  or  { "from": [0,0], "to": [80,10] }',
      help: 'Rectangle tool: click one corner, then the opposite corner.',
      run({ corner, width, height, from, to }) {
        let x, y, w, h;
        if (from && to) { const a = pt2(from, 'from'), b = pt2(to, 'to'); x = Math.min(a[0], b[0]); y = Math.min(a[1], b[1]); w = Math.abs(b[0] - a[0]); h = Math.abs(b[1] - a[1]); }
        else { [x, y] = pt2(corner, 'corner'); w = num(width, 'width'); h = num(height, 'height'); if (w < 0) { x += w; w = -w; } if (h < 0) { y += h; h = -h; } }
        if (w < 0.01 || h < 0.01) throw new Error('The rectangle needs a width and height.');
        return addEntity({ kind: 'rect', x, y, w, h });
      },
    },
    sketch_circle: {
      args: '{ "center": [0,0], "diameter": 80 }',
      help: 'Circle tool: click the center, then click again to set the radius.',
      run({ center, diameter, radius }) {
        const c = pt2(center, 'center');
        const r = radius !== undefined ? num(radius, 'radius') : num(diameter, 'diameter') / 2;
        if (!(r > 0.01)) throw new Error('The circle needs a positive diameter.');
        return addEntity({ kind: 'circle', cx: c[0], cy: c[1], r });
      },
    },
    sketch_slot: {
      args: '{ "from": [30,0], "to": [45,0], "width": 8 }',
      help: 'Slot tool: click the two centerline end points; set the width with Dimension.',
      run({ from, to, width = 8 }) {
        const a = pt2(from, 'from'), b = pt2(to, 'to');
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) throw new Error('The slot needs two different end points.');
        return addEntity({ kind: 'slot', a, b, r: num(width, 'width') / 2 });
      },
    },
    sketch_arc_slot: {
      args: '{ "center": [0,0], "radius": 25, "start_angle": 0, "end_angle": 60, "width": 6 }  (angles in degrees, counter-clockwise from +u)',
      help: 'Arc slot tool: click the arc center, then the start point, then the end point.',
      run({ center, radius, start_angle, end_angle, width = 6 }) {
        const c = pt2(center, 'center');
        const R = num(radius, 'radius'), r = num(width, 'width') / 2;
        if (!(R > r)) throw new Error('The arc radius must be larger than half the slot width.');
        const a0 = num(start_angle, 'start_angle'), a1 = num(end_angle, 'end_angle');
        if (Math.abs(a1 - a0) < 1 || Math.abs(a1 - a0) >= 359) throw new Error('The arc must span between 1° and 359°.');
        return addEntity({ kind: 'arcslot', c, R, r, a0, a1 });
      },
    },
    dimension: {
      args: '{ "entity": 1, "field": "width" | "height" | "x" | "y" | "diameter" | "length" | "center_x" | "center_y" | "slot_width" | "radius" | "start_angle" | "end_angle", "value": 80 }',
      help: 'Dimension tool: click a sketch entity, then type a value for the dimension.',
      run({ entity, field, value }) {
        const sk = requireSketch();
        const e = entityByRef(sk, entity);
        const v = num(value, 'value');
        const bad = () => { throw new Error(`A ${e.kind} has no "${field}" dimension.`); };
        if (e.kind === 'rect') {
          if (field === 'width') { if (v <= 0) throw new Error('Width must be positive.'); e.w = v; }
          else if (field === 'height') { if (v <= 0) throw new Error('Height must be positive.'); e.h = v; }
          else if (field === 'x') e.x = v; else if (field === 'y') e.y = v; else bad();
        } else if (e.kind === 'circle') {
          if (field === 'diameter') { if (v <= 0) throw new Error('Diameter must be positive.'); e.r = v / 2; }
          else if (field === 'radius') e.r = v; else if (field === 'center_x' || field === 'x') e.cx = v; else if (field === 'center_y' || field === 'y') e.cy = v; else bad();
        } else if (e.kind === 'line') {
          if (field !== 'length') bad();
          const d = [e.b[0] - e.a[0], e.b[1] - e.a[1]], l = Math.hypot(...d);
          const nb = [e.a[0] + d[0] / l * v, e.a[1] + d[1] / l * v];
          for (const o of sk.entities) if (o !== e && o.kind === 'line') { if (o.a[0] === e.b[0] && o.a[1] === e.b[1]) o.a = nb; if (o.b[0] === e.b[0] && o.b[1] === e.b[1]) o.b = nb; }
          e.b = nb;
        } else if (e.kind === 'slot') {
          if (field === 'slot_width' || field === 'width') e.r = v / 2;
          else if (field === 'length') { const d = [e.b[0] - e.a[0], e.b[1] - e.a[1]], l = Math.hypot(...d); e.b = [e.a[0] + d[0] / l * v, e.a[1] + d[1] / l * v]; }
          else bad();
        } else if (e.kind === 'arcslot') {
          if (field === 'slot_width' || field === 'width') e.r = v / 2; else if (field === 'radius') e.R = v;
          else if (field === 'start_angle') e.a0 = v; else if (field === 'end_angle') e.a1 = v; else bad();
        }
        e.dims = { ...(e.dims || {}), [field]: v };
      },
    },
    delete_entity: {
      args: '{ "entity": 2 }',
      help: 'Select a sketch entity and press Delete.',
      run({ entity }) {
        const sk = requireSketch();
        const e = entityByRef(sk, entity);
        sk.entities = sk.entities.filter(x => x !== e);
        state.selEntity = null;
      },
    },
    finish_sketch: {
      args: '{}',
      help: 'Click the green ✓ (Finish sketch) at the right end of the sketch toolbar.',
      run() {
        const sk = requireSketch();
        state.mode = 'part';
        state.sketch = null;
        state.tool = 'select';
        state.selEntity = null;
        state.selFeature = sk.id;
        if (ui.savedView) { Object.assign(state.view, { az: ui.savedView.az, el: ui.savedView.el }); }
        if (!sk.entities.length) { state.features = state.features.filter(f => f !== sk); throw new Error('The sketch is empty, so it was not created.'); }
      },
    },
    extrude: {
      args: '{ "sketch": "Sketch 1", "depth": 30, "operation": "new" | "add" | "remove", "end": "blind" | "symmetric" | "through_all", "flip": false }',
      help: 'Extrude button: choose the sketch region, New/Add/Remove, the end type and depth, then ✓.',
      run({ sketch, depth = 10, operation = 'new', end = 'blind', flip = false }) {
        if (state.mode === 'sketch') throw new Error('Finish the sketch before extruding.');
        const sk = sketch !== undefined ? byName(sketch) : lastSketch();
        if (!sk || sk.type !== 'sketch') throw new Error('Choose a sketch to extrude.');
        const region = sketchProfile(sk);
        if (!region.loops.length) throw new Error(region.openChains ? `${sk.name} has no closed profile — its lines do not connect into a loop.` : `${sk.name} has no closed profile to extrude.`);
        const op = String(operation).toLowerCase();
        if (!['new', 'add', 'remove'].includes(op)) throw new Error('operation is "new", "add" or "remove".');
        const endType = String(end).toLowerCase().replace(' ', '_');
        if (!['blind', 'symmetric', 'through_all', 'through'].includes(endType)) throw new Error('end is "blind", "symmetric" or "through_all".');
        const d = num(depth, 'depth');
        if (endType !== 'through_all' && endType !== 'through' && d <= 0) throw new Error('Depth must be positive.');
        if (op === 'remove' && !state.features.some(f => f.type === 'extrude' || f.type === 'revolve')) throw new Error('There is no part to remove material from yet.');
        const id = state.nextId++;
        state.features.push({ id, type: 'extrude', name: 'Extrude ' + (countOf('extrude') + 1), sketch: sk.id, depth: d, op, end: endType === 'through_all' ? 'through' : endType, flip: !!flip });
        state.selFeature = id;
        ui.dialog = null;
      },
    },
    revolve: {
      args: '{ "sketch": "Sketch 1", "axis": "vertical" | "horizontal", "operation": "new" | "add" | "remove" }  (full 360°, about the sketch\'s vertical or horizontal axis through its origin)',
      help: 'Revolve button: choose the sketch region and the axis (the sketch\'s vertical or horizontal origin axis), then ✓.',
      run({ sketch, axis = 'vertical', operation = 'new' }) {
        if (state.mode === 'sketch') throw new Error('Finish the sketch before revolving.');
        const sk = sketch !== undefined ? byName(sketch) : lastSketch();
        if (!sk || sk.type !== 'sketch') throw new Error('Choose a sketch to revolve.');
        const region = sketchProfile(sk);
        if (!region.loops.length) throw new Error(`${sk.name} has no closed profile to revolve.`);
        const vert = axis !== 'horizontal';
        const coords = region.loops.flatMap(l => l.pts.map(p => (vert ? p[0] : p[1])));
        if (Math.min(...coords) < -1e-6 && Math.max(...coords) > 1e-6) throw new Error('The profile crosses the revolve axis. Keep it on one side of the axis.');
        const id = state.nextId++;
        state.features.push({ id, type: 'revolve', name: 'Revolve ' + (countOf('revolve') + 1), sketch: sk.id, axis: vert ? 'vertical' : 'horizontal', angle: 360, op: String(operation).toLowerCase() });
        state.selFeature = id;
        ui.dialog = null;
      },
    },
    circular_pattern: {
      args: '{ "feature": "Extrude 2", "count": 6, "axis": "Top" | "Front" | "Right" }  (axis = the normal of that plane through the origin; Top = vertical Z axis)',
      help: 'Circular pattern button: pick the feature to repeat, the axis, and the instance count, then ✓.',
      run({ feature, count = 4, axis = 'Top' }) {
        if (state.mode === 'sketch') throw new Error('Finish the sketch first.');
        const f = feature !== undefined ? byName(feature) : [...state.features].reverse().find(x => x.type === 'extrude' || x.type === 'revolve');
        if (!f || f.type === 'sketch') throw new Error('Choose an extrude or revolve feature to pattern.');
        const n = Math.round(num(count, 'count'));
        if (n < 2 || n > 36) throw new Error('Instance count must be 2–36.');
        const ax = Object.keys(PLANES).find(k => k.toLowerCase() === String(axis).toLowerCase());
        if (!ax) throw new Error('axis is "Top", "Front" or "Right".');
        const id = state.nextId++;
        state.features.push({ id, type: 'pattern', name: 'Circular pattern ' + (countOf('pattern') + 1), feature: f.id, count: n, axis: ax });
        state.selFeature = id;
        ui.dialog = null;
      },
    },
    delete_feature: {
      args: '{ "feature": "Extrude 2" }',
      help: 'Right-click a feature in the Feature list and choose Delete.',
      run({ feature }) {
        const f = byName(feature);
        if (!f) throw new Error(`No feature "${feature}".`);
        const dependents = state.features.filter(o => o.sketch === f.id || o.feature === f.id);
        if (dependents.length) throw new Error(`${dependents.map(d => d.name).join(', ')} depends on ${f.name}; delete it first.`);
        if (state.sketch === f.id) { state.mode = 'part'; state.sketch = null; state.tool = 'select'; }
        state.features = state.features.filter(o => o !== f);
        state.selFeature = null;
      },
    },
    edit_sketch: {
      args: '{ "sketch": "Sketch 1" }',
      help: 'Double-click a sketch in the Feature list to edit it.',
      run({ sketch }) {
        if (state.mode === 'sketch') throw new Error('Finish the current sketch first.');
        const sk = byName(sketch);
        if (!sk || sk.type !== 'sketch') throw new Error(`No sketch "${sketch}".`);
        state.mode = 'sketch'; state.sketch = sk.id; state.tool = 'select';
        ui.savedView = { ...state.view };
        const [az, el] = VIEWS[sk.plane];
        Object.assign(state.view, { az, el });
      },
    },
    set_view: {
      args: '{ "view": "Isometric" | "Top" | "Front" | "Right" }',
      help: 'View cube in the top-right of the graphics area (or right-drag to orbit).',
      transient: true,
      run({ view }) {
        const v = Object.keys(VIEWS).find(k => k.toLowerCase() === String(view).toLowerCase());
        if (!v) throw new Error('view is Isometric, Top, Front or Right.');
        [state.view.az, state.view.el] = VIEWS[v];
      },
    },
  };

  // --------------------------------------------------------------- camera
  function camera() {
    const az = state.view.az * Math.PI / 180, el = state.view.el * Math.PI / 180;
    const e = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    const right = [-Math.sin(az), Math.cos(az), 0];
    const fwd = mul(e, -1);
    const up = cross(right, fwd);
    const target = [state.view.px, state.view.py, state.view.pz];
    return { e, right, up, fwd, target, s: state.view.scale, cx: VX0 + VW / 2, cy: VY0 + VH / 2 + 10 };
  }
  const project = (cam, p) => { const d = sub(p, cam.target); return { x: cam.cx + dot(d, cam.right) * cam.s, y: cam.cy - dot(d, cam.up) * cam.s }; };
  function rayAt(cam, sx, sy) {
    const o = add(cam.target, add(mul(cam.right, (sx - cam.cx) / cam.s), add(mul(cam.up, (cam.cy - sy) / cam.s), mul(cam.e, 800))));
    return { o, d: cam.fwd };
  }
  function planePoint(sk, cam, sx, sy) {
    const fr = planeFrame(sk);
    const { o, d } = rayAt(cam, sx, sy);
    const den = dot(d, fr.n);
    if (Math.abs(den) < 1e-9) return null;
    const t = dot(sub(fr.o, o), fr.n) / den;
    const p = sub(add(o, mul(d, t)), fr.o);
    return [dot(p, fr.u), dot(p, fr.v)];
  }
  const uvToWorld = (sk, u, v) => { const fr = planeFrame(sk); return add(fr.o, add(mul(fr.u, u), mul(fr.v, v))); };

  // ------------------------------------------------------------ rendering
  let queryCache = { key: null, q: null };
  function queries() {
    const key = JSON.stringify(state.features);
    if (queryCache.key !== key) queryCache = { key, q: solidQueries(state.features) };
    return queryCache.q;
  }

  function renderPart(cam) {
    const key = JSON.stringify([state.features.filter(f => f.type !== 'sketch' || state.features.some(o => o.sketch === f.id)), state.view, ui.drag?.kind === 'orbit']);
    if (ui.render?.key === key) return ui.render;
    const { prims } = queries();
    const adds = prims.filter(p => p.op === 'add');
    if (!adds.length) return (ui.render = { key, canvas: null });
    // screen bounds of the part
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of adds) for (const c of primCorners(p)) { const s = project(cam, c); x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y); }
    x0 = Math.max(VX0, Math.floor(x0) - 2); y0 = Math.max(VY0, Math.floor(y0) - 2); x1 = Math.min(W, Math.ceil(x1) + 2); y1 = Math.min(H, Math.ceil(y1) + 2);
    if (x1 <= x0 || y1 <= y0) return (ui.render = { key, canvas: null });
    const fast = ui.drag?.kind === 'orbit';
    const res = fast ? 0.5 : 1;
    const w = Math.ceil((x1 - x0) * res), h = Math.ceil((y1 - y0) * res);
    const face = new Float64Array(w * h).fill(-1), depth = new Float64Array(w * h), shade = new Float32Array(w * h);
    const L = norm(add(mul(cam.e, 0.75), add(mul(cam.up, 0.55), mul(cam.right, -0.35))));
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const { o, d } = rayAt(cam, x0 + (i + 0.5) / res, y0 + (j + 0.5) / res);
        let solid = [];
        for (const p of prims) {
          if (!rayBox(o, d, p.aabb)) continue;
          if (p.op === 'sub' && !solid.length) continue;
          const iv = primIntervals(p, o, d);
          if (!iv.length) continue;
          solid = p.op === 'add' ? union(solid, iv) : subtract(solid, iv);
        }
        if (!solid.length) continue;
        const hit = solid[0];
        const k = j * w + i;
        face[k] = hit.f0;
        depth[k] = hit.t0;
        shade[k] = 0.38 + 0.62 * Math.max(0, dot(hit.n0, L)) + 0.08 * Math.max(0, dot(hit.n0, cam.e));
      }
    }
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(w, h);
    const base = [170, 189, 207];
    for (let k = 0; k < w * h; k++) {
      if (face[k] < 0) continue;
      const i = k % w, j = (k / w) | 0;
      const edge = (i + 1 < w && (face[k + 1] !== face[k] || Math.abs(depth[k + 1] - depth[k]) > 3 / res)) || (j + 1 < h && (face[k + w] !== face[k] || Math.abs(depth[k + w] - depth[k]) > 3 / res))
        || (i > 0 && face[k - 1] < 0) || (j > 0 && face[k - w] < 0) || i + 1 >= w || j + 1 >= h || (i + 1 < w && face[k + 1] < 0) || (j + 1 < h && face[k + w] < 0);
      const s = Math.min(1.15, shade[k]);
      const o4 = k * 4;
      if (edge) { img.data[o4] = 52; img.data[o4 + 1] = 62; img.data[o4 + 2] = 74; }
      else { img.data[o4] = base[0] * s; img.data[o4 + 1] = base[1] * s; img.data[o4 + 2] = base[2] * s; }
      img.data[o4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return (ui.render = { key, canvas: cv, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  function render(p) {
    p.rect(0, 0, W, H, '#fff');
    drawViewport(p);
    drawTitle(p);
    drawToolbar(p);
    drawFeatureList(p);
    if (ui.dialog) drawDialog(p);
    if (ui.dim) drawDimEditor(p);
  }

  function drawTitle(p) {
    p.rect(0, 0, W, TITLE_H, '#fff');
    p.line(0, TITLE_H - 0.5, W, TITLE_H - 0.5, '#e1e4e8');
    p.text('onshape', 16, TITLE_H / 2, { size: 17, color: '#1a3c6e', weight: 700 });
    p.text('☰', 100, TITLE_H / 2, { size: 15, color: '#5f6b77' });
    p.text(task.book || task.title, 130, TITLE_H / 2, { size: 13, color: '#24313d', weight: 600 });
    p.text('Main', 130 + p.measure(task.book || task.title, 13, 600) + 14, TITLE_H / 2, { size: 11, color: '#7b8794' });
    p.rrect(W - 118, 8, 70, 24, 4, '#2b6fd6');
    p.text('Share', W - 83, TITLE_H / 2, { size: 12, color: '#fff', align: 'center', weight: 600 });
    p.circle(W - 24, TITLE_H / 2, 12, '#e0e6ee');
    p.text('L', W - 24, TITLE_H / 2, { size: 11, color: '#3d4b59', align: 'center', weight: 600 });
  }

  function toolBtn(p, x, label, icon, onClick, o = {}) {
    const w = o.w || Math.max(58, p.measure(label, 10) + 16);
    const hov = !o.disabled && p.hover(x, TITLE_H + 3, w, TOOL_H - 6);
    if (o.active) p.rrect(x, TITLE_H + 3, w, TOOL_H - 6, 4, '#dbe8fb');
    else if (hov) p.rrect(x, TITLE_H + 3, w, TOOL_H - 6, 4, '#eef2f7');
    const col = o.disabled ? '#b5bec8' : o.color || '#2f3d4b';
    p.text(icon, x + w / 2, TITLE_H + 17, { size: 15, color: col, align: 'center' });
    p.text(label, x + w / 2, TITLE_H + 34, { size: 10, color: col, align: 'center', max: w - 4 });
    if (!o.disabled) p.hit(x, TITLE_H + 3, w, TOOL_H - 6, { cursor: 'pointer', down: onClick });
    return x + w + 2;
  }

  function drawToolbar(p) {
    p.rect(0, TITLE_H, W, TOOL_H, '#f7f8fa');
    p.line(0, TOP - 0.5, W, TOP - 0.5, '#dde1e6');
    let x = 8;
    x = toolBtn(p, x, 'Undo', '↶', () => host.undo(), { w: 44 });
    x = toolBtn(p, x, 'Redo', '↷', () => host.redo(), { w: 44 });
    p.line(x + 3, TITLE_H + 8, x + 3, TOP - 8, '#dde1e6'); x += 8;
    if (state.mode === 'sketch') {
      for (const [id, icon, label] of SKETCH_TOOLS) x = toolBtn(p, x, label, icon, () => host.act('sketch_tool', { tool: id }), { active: state.tool === id });
      p.line(x + 3, TITLE_H + 8, x + 3, TOP - 8, '#dde1e6'); x += 8;
      toolBtn(p, x, 'Finish sketch', '✓', () => host.act('finish_sketch', {}), { color: '#1e8a4c', w: 84 });
      p.text(`Sketching on ${F(state.sketch)?.plane} plane — ${F(state.sketch)?.name}`, W - 14, TITLE_H + TOOL_H / 2, { size: 11, color: '#5f6b77', align: 'right' });
      return;
    }
    x = toolBtn(p, x, 'Sketch', '✎', () => openDialog('sketch'), { active: ui.dialog?.type === 'sketch' });
    x = toolBtn(p, x, 'Extrude', '⬆', () => openDialog('extrude'), { active: ui.dialog?.type === 'extrude' });
    x = toolBtn(p, x, 'Revolve', '⟳', () => openDialog('revolve'), { active: ui.dialog?.type === 'revolve' });
    x = toolBtn(p, x, 'Sweep', '〰', null, { disabled: true });
    x = toolBtn(p, x, 'Fillet', '◜', null, { disabled: true });
    x = toolBtn(p, x, 'Chamfer', '◸', null, { disabled: true });
    x = toolBtn(p, x, 'Shell', '◫', null, { disabled: true });
    p.line(x + 3, TITLE_H + 8, x + 3, TOP - 8, '#dde1e6'); x += 8;
    x = toolBtn(p, x, 'Linear pattern', '⋯', null, { disabled: true, w: 84 });
    x = toolBtn(p, x, 'Circular pattern', '✲', () => openDialog('pattern'), { active: ui.dialog?.type === 'pattern', w: 92 });
    x = toolBtn(p, x, 'Measure', '📏', null, { disabled: true });
  }

  function openDialog(type) {
    if (state.mode === 'sketch') return;
    const sketches = state.features.filter(f => f.type === 'sketch');
    const last = sketches[sketches.length - 1];
    const solids = state.features.filter(f => f.type === 'extrude' || f.type === 'revolve');
    if (type === 'sketch') ui.dialog = { type, plane: 'Top', offset: 0 };
    else if (type === 'extrude') {
      if (!last) { host.toast('Create a sketch first.'); return; }
      const unused = [...sketches].reverse().find(s => !state.features.some(f => f.sketch === s.id)) || last;
      ui.dialog = { type, sketch: unused.id, depth: 25, op: solids.length ? 'remove' : 'new', end: solids.length ? 'through' : 'blind', flip: false };
    } else if (type === 'revolve') {
      if (!last) { host.toast('Create a sketch first.'); return; }
      ui.dialog = { type, sketch: last.id, axis: 'vertical', op: solids.length ? 'add' : 'new' };
    } else if (type === 'pattern') {
      const feats = state.features.filter(f => f.type === 'extrude' || f.type === 'revolve');
      if (!feats.length) { host.toast('Create an extrude or revolve to pattern first.'); return; }
      ui.dialog = { type, feature: feats[feats.length - 1].id, count: 4, axis: 'Top' };
    }
    host.invalidate();
  }

  function drawDialog(p) {
    const d = ui.dialog;
    const x = 8, y = TOP + 8, w = LEFT_W - 16;
    const rows = { sketch: 4, extrude: 6, revolve: 4, pattern: 4 }[d.type];
    const h = 46 + rows * 34 + 10;
    p.ctx.save(); p.ctx.shadowColor = 'rgba(0,0,0,.18)'; p.ctx.shadowBlur = 12;
    p.rrect(x, y, w, h, 5, '#fff');
    p.ctx.restore();
    p.rrect(x, y, w, h, 5, null, '#c9d2dc');
    p.hit(x, y, w, h, { down: () => {} });
    const title = { sketch: 'Sketch', extrude: 'Extrude', revolve: 'Revolve', pattern: 'Circular pattern' }[d.type];
    p.text(title, x + 12, y + 18, { size: 13, color: '#1f2d3a', weight: 700 });
    p.button(x + w - 62, y + 6, 26, 24, '✓', () => confirmDialog(), { theme: { bg: '#1e8a4c', hover: '#23a05a', text: '#fff' }, size: 14 });
    p.button(x + w - 32, y + 6, 26, 24, '✕', () => { ui.dialog = null; }, { theme: { bg: '#fff', hover: '#fde8e6', text: '#c4392d' }, size: 13, border: '#e3c5c2' });
    let ry = y + 42;
    const seg = (label, options, value, set) => {
      p.text(label, x + 12, ry + 12, { size: 11, color: '#5f6b77' });
      const bw = (w - 92) / options.length;
      options.forEach(([v, l], i) => p.button(x + 84 + i * bw, ry, bw - 2, 24, l, () => { set(v); }, { theme: { bg: '#f2f5f8', hover: '#e4ebf3', active: '#2b6fd6', activeText: '#fff', text: '#2f3d4b' }, active: value === v, size: 10 }));
      ry += 34;
    };
    const pick = (label, value, items, set) => {
      p.text(label, x + 12, ry + 12, { size: 11, color: '#5f6b77' });
      p.button(x + 84, ry, w - 92, 24, value + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, items, set, 170), { theme: { bg: '#f2f5f8', hover: '#e4ebf3', text: '#2f3d4b' }, size: 11 });
      ry += 34;
    };
    const numField = (label, id, value, set, unit = 'mm') => {
      p.text(label, x + 12, ry + 12, { size: 11, color: '#5f6b77' });
      p.field(id, x + 84, ry, w - 92, 24, value + (unit ? ' ' + unit : ''), (t) => { const n = parseFloat(t); if (Number.isFinite(n)) set(n); }, { size: 11 });
      ry += 34;
    };
    const sketchItems = state.features.filter(f => f.type === 'sketch').map(s => ({ label: s.name, value: s.id }));
    if (d.type === 'sketch') {
      p.text('Select a plane:', x + 12, ry + 12, { size: 11, color: '#5f6b77' });
      ry += 26;
      seg('Plane', [['Top', 'Top'], ['Front', 'Front'], ['Right', 'Right']], d.plane, v => { d.plane = v; });
      numField('Offset', 'dlg-offset', d.offset, v => { d.offset = v; });
    } else if (d.type === 'extrude') {
      seg('Operation', [['new', 'New'], ['add', 'Add'], ['remove', 'Remove']], d.op, v => { d.op = v; });
      pick('Region', F(d.sketch)?.name || '—', sketchItems, v => { d.sketch = v; });
      seg('End type', [['blind', 'Blind'], ['symmetric', 'Symmetric'], ['through', 'Through all']], d.end, v => { d.end = v; });
      if (d.end !== 'through') numField('Depth', 'dlg-depth', d.depth, v => { d.depth = v; });
      else { p.text('Depth', x + 12, ry + 12, { size: 11, color: '#b5bec8' }); p.text('through all', x + 90, ry + 12, { size: 11, color: '#b5bec8' }); ry += 34; }
      seg('Direction', [[false, 'Normal'], [true, 'Flip ⇅']], d.flip, v => { d.flip = v; });
    } else if (d.type === 'revolve') {
      seg('Operation', [['new', 'New'], ['add', 'Add'], ['remove', 'Remove']], d.op, v => { d.op = v; });
      pick('Region', F(d.sketch)?.name || '—', sketchItems, v => { d.sketch = v; });
      seg('Axis', [['vertical', 'Sketch V axis'], ['horizontal', 'Sketch H axis']], d.axis, v => { d.axis = v; });
      p.text('Revolve type', x + 12, ry + 12, { size: 11, color: '#5f6b77' }); p.text('Full (360°)', x + 90, ry + 12, { size: 11, color: '#2f3d4b' }); ry += 34;
    } else if (d.type === 'pattern') {
      const feats = state.features.filter(f => f.type === 'extrude' || f.type === 'revolve');
      pick('Feature', F(d.feature)?.name || '—', feats.map(f => ({ label: f.name, value: f.id })), v => { d.feature = v; });
      seg('Axis', [['Top', 'Z (Top)'], ['Front', 'Y (Front)'], ['Right', 'X (Right)']], d.axis, v => { d.axis = v; });
      numField('Instances', 'dlg-count', d.count, v => { d.count = Math.round(v); }, '');
      p.text('Equal spacing over 360°', x + 84, ry + 4, { size: 10, color: '#7b8794' });
    }
  }

  function confirmDialog() {
    const d = ui.dialog;
    if (d.type === 'sketch') host.act('start_sketch', { plane: d.plane, offset: d.offset });
    else if (d.type === 'extrude') host.act('extrude', { sketch: d.sketch, depth: d.depth, operation: d.op, end: d.end === 'through' ? 'through_all' : d.end, flip: d.flip });
    else if (d.type === 'revolve') host.act('revolve', { sketch: d.sketch, axis: d.axis, operation: d.op });
    else if (d.type === 'pattern') host.act('circular_pattern', { feature: d.feature, count: d.count, axis: d.axis });
  }

  function drawFeatureList(p) {
    p.rect(0, TOP, LEFT_W, H - TOP, '#f7f8fa');
    p.line(LEFT_W - 0.5, TOP, LEFT_W - 0.5, H, '#dde1e6');
    const feats = state.features;
    p.text(`Features (${feats.length})`, 14, TOP + 20, { size: 12, color: '#1f2d3a', weight: 700 });
    let y = TOP + 38;
    const row = (icon, label, opts = {}) => {
      const hov = p.hover(0, y, LEFT_W, 24);
      if (opts.sel) p.rect(0, y, LEFT_W, 24, '#dbe8fb'); else if (hov && opts.click) p.rect(0, y, LEFT_W, 24, '#eef2f7');
      p.text(icon, 20, y + 12, { size: 12, color: opts.iconColor || '#5f6b77', align: 'center' });
      p.text(label, 36, y + 12, { size: 12, color: opts.color || '#2f3d4b', max: LEFT_W - 50 });
      if (opts.click || opts.right) p.hit(0, y, LEFT_W, 24, { cursor: 'pointer', down: opts.click || (() => {}), right: opts.right, dbl: opts.dbl });
      y += 24;
    };
    row('⊹', 'Origin');
    for (const pl of ['Top', 'Front', 'Right']) {
      row('▱', pl, {
        sel: ui.dialog?.type === 'sketch' && ui.dialog.plane === pl,
        click: () => { if (ui.dialog?.type === 'sketch') ui.dialog.plane = pl; else if (state.mode === 'part') { ui.dialog = { type: 'sketch', plane: pl, offset: 0 }; } },
      });
    }
    p.line(10, y + 4.5, LEFT_W - 10, y + 4.5, '#e1e4e8');
    y += 10;
    if (!feats.length) p.text('No features yet', 36, y + 12, { size: 11, color: '#9aa5b1', italic: true });
    for (const f of feats) {
      const icon = { sketch: '✎', extrude: '⬆', revolve: '⟳', pattern: '✲' }[f.type];
      const extra = f.type === 'sketch' ? ` (${f.plane})` : f.type === 'extrude' ? ` · ${f.op}` : f.type === 'pattern' ? ` · ×${f.count}` : '';
      row(icon, f.name + extra, {
        sel: state.selFeature === f.id,
        iconColor: f.type === 'sketch' ? '#2b6fd6' : f.op === 'remove' ? '#c4392d' : '#1e8a4c',
        color: state.sketch === f.id ? BLUE : undefined,
        click: () => { state.selFeature = f.id; if (ui.dialog?.type === 'extrude' && f.type === 'sketch') ui.dialog.sketch = f.id; if (ui.dialog?.type === 'pattern' && f.type !== 'sketch') ui.dialog.feature = f.id; host.invalidate(); },
        right: (pt) => host.openMenu(pt.x, pt.y, [{ label: 'Delete ' + f.name, value: 'del' }, ...(f.type === 'sketch' ? [{ label: 'Edit sketch', value: 'edit' }] : [])], v => v === 'del' ? host.act('delete_feature', { feature: f.id }) : host.act('edit_sketch', { sketch: f.id })),
        dbl: () => { if (f.type === 'sketch' && state.mode === 'part') host.act('edit_sketch', { sketch: f.id }); },
      });
    }
    // Part summary
    const st = queries().stats();
    const by = H - 92;
    p.line(10, by - 8.5, LEFT_W - 10, by - 8.5, '#e1e4e8');
    p.text('Parts (' + (st.bbox ? 1 : 0) + ')', 14, by + 6, { size: 12, color: '#1f2d3a', weight: 700 });
    if (st.bbox) {
      const s = st.bbox.size.map(v => Math.round(v));
      p.text('Part 1', 36, by + 28, { size: 12, color: '#2f3d4b' });
      p.text(`Bounding box  ${s[0]} × ${s[1]} × ${s[2]} mm`, 14, by + 50, { size: 10, color: '#7b8794' });
      p.text(`Volume ≈ ${Math.round(st.volume / 1000 * 10) / 10} cm³`, 14, by + 66, { size: 10, color: '#7b8794' });
    }
  }

  function drawViewport(p) {
    const c = p.ctx;
    const g = c.createLinearGradient(0, VY0, 0, H);
    g.addColorStop(0, '#fdfdfe'); g.addColorStop(1, '#e3e8ee');
    c.fillStyle = g; c.fillRect(VX0, VY0, VW, VH);
    const cam = camera();
    const sk = activeSketch();
    p.pushClip(VX0, VY0, VW, VH);
    // background interaction
    p.hit(VX0, VY0, VW, VH, {
      cursor: sk ? (state.tool === 'select' || state.tool === 'dimension' ? 'default' : 'crosshair') : 'default',
      down: (pt, e) => viewportDown(pt, e, cam),
      move: (pt) => viewportMove(pt),
      up: () => viewportUp(),
      right: (pt) => { ui.drag = { kind: 'orbit', x: pt.x, y: pt.y, az: state.view.az, el: state.view.el }; },
      wheel: (pt, e) => { state.view.scale = clamp(state.view.scale * (e.deltaY < 0 ? 1.12 : 0.89), 0.4, 30); },
    });
    // planes
    if (!sk) {
      for (const [name, P] of Object.entries(PLANES)) {
        const s = 40;
        const corners = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([u, v]) => project(cam, add(mul(P.u, u), mul(P.v, v))));
        c.beginPath(); corners.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.closePath();
        const hi = ui.dialog?.type === 'sketch' && ui.dialog.plane === name;
        c.fillStyle = hi ? 'rgba(43,111,214,.16)' : 'rgba(150,170,195,.07)'; c.fill();
        c.strokeStyle = hi ? BLUE : 'rgba(120,140,165,.55)'; c.lineWidth = hi ? 1.5 : 1; c.stroke();
        p.text(name, corners[3].x + 4, corners[3].y + 10, { size: 10, color: hi ? BLUE : '#7b8794' });
      }
    }
    // part
    const r = renderPart(cam);
    if (r.canvas) {
      c.save();
      if (sk) c.globalAlpha = 0.55;
      c.imageSmoothingEnabled = true;
      c.drawImage(r.canvas, r.x, r.y, r.w, r.h);
      c.restore();
    }
    // origin triad
    const o = project(cam, [0, 0, 0]);
    [[[1, 0, 0], '#d24b3f'], [[0, 1, 0], '#3aa456'], [[0, 0, 1], '#2b6fd6']].forEach(([a, col]) => { const q = project(cam, mul(a, 12)); p.line(o.x, o.y, q.x, q.y, col, 1.5); });
    // sketch grid
    if (sk) drawSketchGrid(p, cam, sk);
    // sketches
    for (const f of state.features) {
      if (f.type !== 'sketch') continue;
      const active = sk && f.id === sk.id;
      const used = state.features.some(o2 => o2.sketch === f.id);
      if (!active && used) continue;
      drawSketchEntities(p, cam, f, active);
    }
    if (sk) drawSketchPreview(p, cam, sk);
    // view cube
    drawViewCube(p, cam);
    p.text(`${state.mode === 'sketch' ? 'Sketch mode' : 'Part Studio 1'}   ·   right-drag to rotate · scroll to zoom`, VX0 + 12, H - 14, { size: 10, color: '#7b8794' });
    p.popClip();
  }

  function drawViewCube(p, cam) {
    const x = W - 120, y = VY0 + 14;
    const names = Object.keys(VIEWS);
    p.rrect(x - 4, y - 4, 112, 4 * 24 + 8, 5, 'rgba(255,255,255,.8)', '#d5dce4');
    names.forEach((n, i) => {
      const active = state.view.az === VIEWS[n][0] && state.view.el === VIEWS[n][1];
      p.button(x, y + i * 24, 104, 22, n, () => host.act('set_view', { view: n }), { size: 10, active, theme: { bg: 'transparent', hover: '#e4ebf3', active: '#dbe8fb', text: '#2f3d4b' } });
    });
    void cam;
  }

  function sketchSnapStep() { return state.view.scale >= 6 ? 1 : state.view.scale >= 2.5 ? 5 : 10; }
  function drawSketchGrid(p, cam, sk) {
    const step = sketchSnapStep();
    const fr = planeFrame(sk);
    const c = p.ctx;
    const span = Math.max(VW, VH) / state.view.scale / 2 + step;
    const center = planePoint(sk, cam, VX0 + VW / 2, VY0 + VH / 2) || [0, 0];
    c.save();
    c.lineWidth = 1;
    for (let k = -Math.ceil(span / step); k <= Math.ceil(span / step); k++) {
      const u = Math.round(center[0] / step) * step + k * step, v = Math.round(center[1] / step) * step + k * step;
      const major = (val) => Math.abs(val % (step * 5)) < 1e-6;
      let a = project(cam, add(fr.o, add(mul(fr.u, u), mul(fr.v, center[1] - span)))), b = project(cam, add(fr.o, add(mul(fr.u, u), mul(fr.v, center[1] + span))));
      c.strokeStyle = u === 0 ? 'rgba(43,111,214,.45)' : major(u) ? 'rgba(80,100,130,.16)' : 'rgba(80,100,130,.07)';
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      a = project(cam, add(fr.o, add(mul(fr.u, center[0] - span), mul(fr.v, v)))); b = project(cam, add(fr.o, add(mul(fr.u, center[0] + span), mul(fr.v, v))));
      c.strokeStyle = v === 0 ? 'rgba(43,111,214,.45)' : major(v) ? 'rgba(80,100,130,.16)' : 'rgba(80,100,130,.07)';
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
    }
    c.restore();
    p.text(`grid ${step} mm`, W - 14, H - 14, { size: 10, color: '#7b8794', align: 'right' });
  }

  function entityPath(c, cam, sk, e) {
    const P = (u, v) => project(cam, uvToWorld(sk, u, v));
    c.beginPath();
    if (e.kind === 'line') { const a = P(...e.a), b = P(...e.b); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); return; }
    for (const loop of entityLoops(e)) {
      loop.pts.forEach(([u, v], i) => { const q = P(u, v); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
      c.closePath();
    }
  }

  function drawSketchEntities(p, cam, sk, active) {
    const c = p.ctx;
    const region = sketchProfile(sk);
    if (active && region.loops.length) {
      c.save();
      c.beginPath();
      for (const l of region.loops) l.pts.forEach(([u, v], i) => { const q = project(cam, uvToWorld(sk, u, v)); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
      c.fillStyle = 'rgba(43,111,214,.10)';
      c.fill('evenodd');
      c.restore();
    }
    sk.entities.forEach((e, i) => {
      entityPath(c, cam, sk, e);
      const sel = active && state.selEntity === e.id;
      const hov = active && ui.hover === e.id;
      c.strokeStyle = sel ? '#f08c00' : hov ? '#4f8de8' : active ? '#1f2d3a' : '#6a87ad';
      c.lineWidth = sel || hov ? 2.5 : 1.5;
      c.stroke();
      if (active) {
        const lab = entityLabelPos(cam, sk, e);
        p.rrect(lab.x - 9, lab.y - 8, 18, 16, 8, sel ? '#f08c00' : '#e9eef4');
        p.text(String(i + 1), lab.x, lab.y, { size: 9, color: sel ? '#fff' : '#5f6b77', align: 'center' });
        drawDims(p, cam, sk, e);
      }
    });
    if (active) {
      const { open } = lineLoops(sk.entities.filter(e => e.kind === 'line'));
      for (const chain of open) for (const l of chain) for (const q of [l.a, l.b]) { const s = project(cam, uvToWorld(sk, ...q)); p.circle(s.x, s.y, 3, '#fff', '#c4392d', 1.5); }
    }
  }
  function entityLabelPos(cam, sk, e) {
    const P = (u, v) => project(cam, uvToWorld(sk, u, v));
    if (e.kind === 'line') return P((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2);
    if (e.kind === 'rect') return P(e.x + e.w / 2, e.y + e.h / 2);
    if (e.kind === 'circle') return P(e.cx, e.cy);
    if (e.kind === 'slot') return P((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2);
    const m = (e.a0 + e.a1) / 2 * Math.PI / 180;
    return P(e.c[0] + e.R * Math.cos(m), e.c[1] + e.R * Math.sin(m));
  }
  function drawDims(p, cam, sk, e) {
    if (!e.dims) return;
    const P = (u, v) => project(cam, uvToWorld(sk, u, v));
    const tag = (q, s) => { const w = p.measure(s, 10) + 8; p.rrect(q.x - w / 2, q.y - 8, w, 16, 3, '#fff', '#9fb3cc'); p.text(s, q.x, q.y, { size: 10, color: '#1a3c6e', align: 'center' }); };
    const d = e.dims;
    if (e.kind === 'rect') {
      if (d.width !== undefined) tag(P(e.x + e.w / 2, e.y - 4 / state.view.scale * 4), String(d.width));
      if (d.height !== undefined) tag(P(e.x + e.w + 18 / state.view.scale, e.y + e.h / 2), String(d.height));
    } else if (e.kind === 'circle' && (d.diameter !== undefined || d.radius !== undefined)) {
      tag(P(e.cx + e.r * 0.7, e.cy + e.r * 0.7), d.diameter !== undefined ? 'Ø' + d.diameter : 'R' + d.radius);
    } else if (e.kind === 'line' && d.length !== undefined) {
      tag(P((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2 + 12 / state.view.scale), String(d.length));
    } else if ((e.kind === 'slot' || e.kind === 'arcslot') && (d.width !== undefined || d.slot_width !== undefined)) {
      const q = entityLabelPos(cam, sk, e);
      tag({ x: q.x, y: q.y - 18 }, 'w ' + (d.width ?? d.slot_width));
    }
  }

  // ------------------------------------------------------ sketch interaction
  function snapUV(sk, cam, pt) {
    const uv = planePoint(sk, cam, pt.x, pt.y);
    if (!uv) return null;
    const cands = [[0, 0]];
    for (const e of sk.entities) {
      if (e.kind === 'line') cands.push(e.a, e.b);
      else if (e.kind === 'rect') cands.push([e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]);
      else if (e.kind === 'circle') cands.push([e.cx, e.cy]);
      else if (e.kind === 'slot') cands.push(e.a, e.b);
      else if (e.kind === 'arcslot') cands.push(e.c);
    }
    for (const q of ui.pending) cands.push(q);
    for (const q of cands) {
      const s = project(cam, uvToWorld(sk, q[0], q[1]));
      if (Math.hypot(s.x - pt.x, s.y - pt.y) < 9) return { uv: [q[0], q[1]], snapped: true };
    }
    const step = sketchSnapStep();
    return { uv: [Math.round(uv[0] / step) * step, Math.round(uv[1] / step) * step], snapped: false };
  }
  let hitCtx = null;
  function entityNear(sk, cam, pt) {
    let best = null;
    const bd = 8;
    const c = hitCtx ||= document.createElement('canvas').getContext('2d');
    for (const e of sk.entities) {
      entityPath(c, cam, sk, e);
      c.lineWidth = 2 * bd;
      if (c.isPointInStroke(pt.x, pt.y)) { best = e; break; }
    }
    return best;
  }
  const r1 = v => Math.round(v * 100) / 100;
  function viewportDown(pt, e, cam) {
    const sk = activeSketch();
    if (!sk || e.button === 1) { ui.drag = { kind: 'orbit', x: pt.x, y: pt.y, az: state.view.az, el: state.view.el, pan: e.button === 1 || e.shiftKey, px: state.view.px, py: state.view.py, pz: state.view.pz }; return; }
    if (state.tool === 'select' || state.tool === 'dimension') {
      const ent = entityNear(sk, cam, pt);
      state.selEntity = ent?.id ?? null;
      if (ent && state.tool === 'dimension') ui.dim = { entity: ent.id, x: Math.min(pt.x + 12, W - 230), y: Math.min(pt.y + 12, H - 200) };
      else ui.dim = null;
      host.invalidate();
      return;
    }
    const s = snapUV(sk, cam, pt);
    if (!s) return;
    const q = s.uv;
    const pend = ui.pending;
    if (state.tool === 'line') {
      if (pend.length && Math.hypot(q[0] - pend[pend.length - 1][0], q[1] - pend[pend.length - 1][1]) > 1e-6) {
        host.act('sketch_line', { from: pend[pend.length - 1].map(r1), to: q.map(r1) });
        const start = pend[0];
        if (pend.length > 1 && Math.abs(q[0] - start[0]) < 1e-6 && Math.abs(q[1] - start[1]) < 1e-6) { ui.pending = []; return; }
        ui.pending = [...pend, q];
        return;
      }
      ui.pending = [q];
    } else if (state.tool === 'rect') {
      if (pend.length) { ui.pending = []; host.act('sketch_rect', { from: pend[0].map(r1), to: q.map(r1) }); }
      else ui.pending = [q];
    } else if (state.tool === 'circle') {
      if (pend.length) { ui.pending = []; host.act('sketch_circle', { center: pend[0].map(r1), diameter: r1(2 * Math.hypot(q[0] - pend[0][0], q[1] - pend[0][1])) }); }
      else ui.pending = [q];
    } else if (state.tool === 'slot') {
      if (pend.length) { ui.pending = []; host.act('sketch_slot', { from: pend[0].map(r1), to: q.map(r1), width: 8 }); }
      else ui.pending = [q];
    } else if (state.tool === 'arcslot') {
      if (pend.length === 2) {
        const [c, a] = pend;
        const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]) * 180 / Math.PI;
        let a1 = Math.atan2(q[1] - c[1], q[0] - c[0]) * 180 / Math.PI;
        if (a1 <= a0) a1 += 360;
        ui.pending = [];
        host.act('sketch_arc_slot', { center: c.map(r1), radius: r1(Math.hypot(a[0] - c[0], a[1] - c[1])), start_angle: r1(a0), end_angle: r1(a1), width: 6 });
      } else ui.pending = [...pend, q];
    }
  }
  function viewportMove(pt) {
    const d = ui.drag;
    if (!d) return;
    if (d.kind === 'orbit') {
      if (d.pan) {
        const cam = camera();
        const dx = (pt.x - d.x) / state.view.scale, dy = (pt.y - d.y) / state.view.scale;
        const delta = add(mul(cam.right, -dx), mul(cam.up, dy));
        state.view.px = d.px + delta[0]; state.view.py = d.py + delta[1]; state.view.pz = d.pz + delta[2];
      } else if (!activeSketch()) {
        state.view.az = d.az - (pt.x - d.x) * 0.4;
        state.view.el = clamp(d.el + (pt.y - d.y) * 0.4, -89, 90);
      }
    }
  }
  function viewportUp() { if (ui.drag?.kind === 'orbit') { ui.drag = null; ui.render = null; } else ui.drag = null; }

  function drawSketchPreview(p, cam, sk) {
    const m = p.mouse;
    if (!(m.x >= VX0 && m.y >= VY0)) return;
    if (state.tool === 'select' || state.tool === 'dimension') {
      const e = entityNear(sk, cam, m);
      ui.hover = e?.id ?? null;
      return;
    }
    const s = snapUV(sk, cam, m);
    if (!s) return;
    const q = s.uv;
    const P = (u, v) => project(cam, uvToWorld(sk, u, v));
    const c = p.ctx;
    const pend = ui.pending;
    const sq = P(...q);
    p.circle(sq.x, sq.y, s.snapped ? 5 : 3, s.snapped ? '#f08c00' : BLUE);
    p.text(`${r1(q[0])}, ${r1(q[1])}`, sq.x + 10, sq.y - 10, { size: 10, color: '#1a3c6e' });
    if (!pend.length) return;
    c.save(); c.strokeStyle = BLUE; c.setLineDash([4, 3]); c.lineWidth = 1.5;
    const a = pend[0];
    if (state.tool === 'line') { const pa = P(...pend[pend.length - 1]); c.beginPath(); c.moveTo(pa.x, pa.y); c.lineTo(sq.x, sq.y); c.stroke(); p.text(`${r1(Math.hypot(q[0] - pend[pend.length - 1][0], q[1] - pend[pend.length - 1][1]))} mm`, (pa.x + sq.x) / 2 + 6, (pa.y + sq.y) / 2 - 8, { size: 10, color: BLUE }); }
    else if (state.tool === 'rect') { entityPath(c, cam, sk, { kind: 'rect', x: Math.min(a[0], q[0]), y: Math.min(a[1], q[1]), w: Math.abs(q[0] - a[0]), h: Math.abs(q[1] - a[1]), id: 0 }); c.stroke(); p.text(`${r1(Math.abs(q[0] - a[0]))} × ${r1(Math.abs(q[1] - a[1]))}`, sq.x + 10, sq.y + 12, { size: 10, color: BLUE }); }
    else if (state.tool === 'circle') { const r = Math.hypot(q[0] - a[0], q[1] - a[1]); if (r > 0) { entityPath(c, cam, sk, { kind: 'circle', cx: a[0], cy: a[1], r, id: 0 }); c.stroke(); p.text(`Ø ${r1(2 * r)}`, sq.x + 10, sq.y + 12, { size: 10, color: BLUE }); } }
    else if (state.tool === 'slot') { if (Math.hypot(q[0] - a[0], q[1] - a[1]) > 0) { entityPath(c, cam, sk, { kind: 'slot', a, b: q, r: 4, id: 0 }); c.stroke(); } }
    else if (state.tool === 'arcslot') {
      const pc = P(...a);
      if (pend.length === 1) { c.beginPath(); c.moveTo(pc.x, pc.y); c.lineTo(sq.x, sq.y); c.stroke(); p.text('click the arc start', sq.x + 10, sq.y + 12, { size: 10, color: BLUE }); }
      else {
        const st = pend[1];
        const a0 = Math.atan2(st[1] - a[1], st[0] - a[0]) * 180 / Math.PI;
        let a1 = Math.atan2(q[1] - a[1], q[0] - a[0]) * 180 / Math.PI;
        if (a1 <= a0) a1 += 360;
        const R = Math.hypot(st[0] - a[0], st[1] - a[1]);
        if (R > 3 && a1 - a0 > 1) { entityPath(c, cam, sk, { kind: 'arcslot', c: a, R, r: 3, a0, a1, id: 0 }); c.stroke(); }
      }
    }
    c.restore();
  }

  function drawDimEditor(p) {
    const sk = activeSketch();
    const e = sk?.entities.find(x => x.id === ui.dim.entity);
    if (!e) { ui.dim = null; return; }
    const idx = sk.entities.indexOf(e) + 1;
    const fields = {
      rect: [['width', e.w], ['height', e.h], ['x', e.x], ['y', e.y]],
      circle: [['diameter', 2 * e.r], ['center_x', e.cx], ['center_y', e.cy]],
      line: [['length', Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])]],
      slot: [['width', 2 * e.r], ['length', Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])]],
      arcslot: [['width', 2 * e.r], ['radius', e.R], ['start_angle', e.a0], ['end_angle', e.a1]],
    }[e.kind];
    const { x, y } = ui.dim;
    const h = 36 + fields.length * 30 + 8;
    p.ctx.save(); p.ctx.shadowColor = 'rgba(0,0,0,.2)'; p.ctx.shadowBlur = 10;
    p.rrect(x, y, 220, h, 5, '#fff'); p.ctx.restore();
    p.rrect(x, y, 220, h, 5, null, '#9fb3cc');
    p.hit(x, y, 220, h, { down: () => {} });
    p.text(`Dimension · ${e.kind} #${idx}`, x + 10, y + 16, { size: 11, weight: 700, color: '#1f2d3a' });
    p.button(x + 194, y + 4, 22, 22, '✕', () => { ui.dim = null; }, { size: 11 });
    fields.forEach(([f, v], i) => {
      const fy = y + 34 + i * 30;
      p.text(f.replace('_', ' '), x + 10, fy + 12, { size: 11, color: '#5f6b77' });
      p.field('dim-' + f, x + 100, fy, 110, 24, r1(v), t => host.act('dimension', { entity: idx, field: f, value: Number(t) }), { numeric: true, size: 11 });
    });
  }

  // ---------------------------------------------------------------- keys
  function onKey(e) {
    const k = e.key;
    if (k === 'Escape') {
      if (ui.dim) { ui.dim = null; return true; }
      if (ui.pending.length) { ui.pending = []; return true; }
      if (ui.dialog) { ui.dialog = null; return true; }
      if (state.mode === 'sketch' && state.tool !== 'select') { host.act('sketch_tool', { tool: 'select' }); return true; }
      return false;
    }
    if (k === 'Enter' && ui.dialog) { confirmDialog(); return true; }
    if (state.mode === 'sketch') {
      const map = { l: 'line', g: 'rect', c: 'circle', d: 'dimension', s: 'select' };
      if (map[k.toLowerCase()] && !e.ctrlKey) { host.act('sketch_tool', { tool: map[k.toLowerCase()] }); return true; }
      if ((k === 'Delete' || k === 'Backspace') && state.selEntity) {
        const sk = activeSketch();
        host.act('delete_entity', { entity: sk.entities.findIndex(x => x.id === state.selEntity) + 1 });
        return true;
      }
    } else if ((k === 'Delete' || k === 'Backspace') && state.selFeature) { host.act('delete_feature', { feature: state.selFeature }); return true; }
    if (k === 'Home' || k === 'i') { host.act('set_view', { view: 'Isometric' }); return true; }
    return false;
  }

  // ------------------------------------------------------------ describe
  function describeEntity(e, i) {
    const f = v => r1(v);
    if (e.kind === 'line') return `${i}: line (${f(e.a[0])},${f(e.a[1])})→(${f(e.b[0])},${f(e.b[1])}) length ${f(Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]))}`;
    if (e.kind === 'rect') return `${i}: rectangle corner (${f(e.x)},${f(e.y)}) width ${f(e.w)} height ${f(e.h)}`;
    if (e.kind === 'circle') return `${i}: circle center (${f(e.cx)},${f(e.cy)}) diameter ${f(2 * e.r)}`;
    if (e.kind === 'slot') return `${i}: slot (${f(e.a[0])},${f(e.a[1])})→(${f(e.b[0])},${f(e.b[1])}) width ${f(2 * e.r)}`;
    return `${i}: arc slot center (${f(e.c[0])},${f(e.c[1])}) radius ${f(e.R)} from ${f(e.a0)}° to ${f(e.a1)}° width ${f(2 * e.r)}`;
  }
  function describe() {
    const lines = [`Onshape Part Studio "${task.book || task.title}". Mode: ${state.mode === 'sketch' ? `editing ${F(state.sketch).name} on the ${F(state.sketch).plane} plane (tool: ${state.tool})` : 'part'}. Units: mm.`];
    if (ui.dialog) lines.push(`Open dialog: ${ui.dialog.type}.`);
    lines.push('Feature list: ' + (state.features.length ? '' : '(empty)'));
    for (const f of state.features) {
      if (f.type === 'sketch') {
        const reg = sketchProfile(f);
        lines.push(`  ${f.name} on ${f.plane}${f.offset ? ` offset ${f.offset}` : ''}: ${f.entities.length} entities, ${reg.loops.length} closed profile(s)${reg.openChains ? `, ${reg.openChains} OPEN line chain(s)` : ''}`);
        f.entities.forEach((e, i) => lines.push('     ' + describeEntity(e, i + 1)));
      } else if (f.type === 'extrude') lines.push(`  ${f.name}: ${f.op} from ${F(f.sketch)?.name}, ${f.end === 'through' ? 'through all' : f.end + ' ' + f.depth + ' mm'}${f.flip ? ' (flipped)' : ''}`);
      else if (f.type === 'revolve') lines.push(`  ${f.name}: ${f.op} from ${F(f.sketch)?.name} about the sketch ${f.axis} axis, 360°`);
      else lines.push(`  ${f.name}: ${f.count} instances of ${F(f.feature)?.name} around the ${f.axis}-plane normal`);
    }
    const st = queries().stats();
    if (st.bbox) lines.push(`Part 1 bounding box ≈ ${st.bbox.size.map(v => Math.round(v)).join(' × ')} mm (X × Y × Z), volume ≈ ${Math.round(st.volume / 100) / 10} cm³.`);
    else lines.push('No solid part yet.');
    lines.push('Sketch coordinates: Top plane u=X v=Y; Front plane u=X v=Z; Right plane u=Y v=Z. Origin is (0,0).');
    return lines.join('\n');
  }

  return {
    kind: 'cad',
    state,
    ui,
    actions,
    render,
    onKey,
    describe,
    afterRestore() { ui.render = null; ui.pending = []; ui.dim = null; },
    afterChange() { if (ui.dim && !activeSketch()) ui.dim = null; },
    q: { features: () => state.features, solid: () => queries(), feature: F, profile: sketchProfile },
  };
}
