// Figma-like vector design editor: layers, frames, shapes, pen paths, text,
// groups, components and variants, auto layout, constraints, fills, and
// prototype interactions with a Smart Animate preview.

import { W, H, FONT, DARK, clamp } from '../ui/kit.js';

const TOOLBAR_H = 48, LEFT_W = 240, RIGHT_W = 260;
const CX0 = LEFT_W, CX1 = W - RIGHT_W, CY0 = TOOLBAR_H;
const BLUE = '#0d99ff', PURPLE = '#9747ff';
const TOOLS = [
  ['move', '↖', 'Move', 'V'], ['frame', '#', 'Frame', 'F'], ['rectangle', '▭', 'Rectangle', 'R'], ['ellipse', '◯', 'Ellipse', 'O'],
  ['pen', '✒', 'Pen', 'P'], ['text', 'T', 'Text', 'T'], ['hand', '✋', 'Hand', 'H'],
];
const SWATCHES = ['#ffffff', '#1e1e1e', '#f24e1e', '#ff7262', '#ffc700', '#0fa958', '#1abcfe', '#315c53', '#a259ff', '#f5e6c8', '#d98974', '#9ebdb2'];
const TYPE_ICON = { frame: '#', rect: '▭', ellipse: '◯', text: 'T', path: '✎', group: '⧉', component: '❖', set: '◈' };
const CONTAINERS = new Set(['frame', 'component']);

export function create(task, host) {
  const state = {
    nodes: {},
    order: [],
    sel: [],
    tool: 'move',
    panel: 'design',
    nextId: 1,
    view: { x: -60, y: -40, zoom: 1 },
    lastDup: null,
    counters: {},
  };
  const ui = { drag: null, pen: null, marquee: null, textAt: null, preview: null, hoverId: null };

  // ------------------------------------------------------------ model utils
  const N = id => state.nodes[id];
  const kids = n => (n.children || []).map(N).filter(Boolean);
  const siblingsOf = n => (n.parent ? N(n.parent).children : state.order);
  function nextName(base) {
    state.counters[base] = (state.counters[base] || 0) + 1;
    return base + ' ' + state.counters[base];
  }
  function add(node, parentId = null) {
    const id = state.nextId++;
    const given = Object.fromEntries(Object.entries(node).filter(([, v]) => v !== undefined));
    const n = {
      x: 0, y: 0, w: 100, h: 100, rot: 0, opacity: 1, fill: '#d9d9d9', fillType: 'solid', radius: 0, children: [],
      constraints: { h: 'left', v: 'left' }, sizing: 'fixed', interactions: [], ...given, id, parent: parentId,
    };
    n.name = given.name || nextName({ rect: 'Rectangle', ellipse: 'Ellipse', frame: 'Frame', path: 'Vector', group: 'Group', text: 'Text', component: 'Component', set: 'Component set' }[node.type]);
    if (n.type === 'text') { n.fill = node.fill || '#1e1e1e'; n.fontSize = node.fontSize || 16; n.fontWeight = node.fontWeight || 400; }
    state.nodes[id] = n;
    (parentId ? N(parentId).children : state.order).push(id);
    return n;
  }
  function remove(id) {
    const n = N(id);
    if (!n) return;
    for (const c of [...(n.children || [])]) remove(c);
    const sib = siblingsOf(n);
    const i = sib.indexOf(id);
    if (i >= 0) sib.splice(i, 1);
    delete state.nodes[id];
    state.sel = state.sel.filter(s => s !== id);
  }
  function descendants(n, out = []) { for (const c of kids(n)) { out.push(c); descendants(c, out); } return out; }
  function ancestors(n) { const out = []; let p = n.parent && N(n.parent); while (p) { out.push(p); p = p.parent && N(p.parent); } return out; }
  function translate(n, dx, dy) {
    n.x += dx; n.y += dy;
    if (n.points) n.points = n.points.map(pt => ({ ...pt, x: pt.x + dx, y: pt.y + dy }));
    for (const c of kids(n)) translate(c, dx, dy);
  }
  function bounds(list) {
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function fitToChildren(n) {
    const b = bounds(kids(n));
    if (b) Object.assign(n, b);
  }
  function pathBounds(points) {
    const xs = points.flatMap(p => [p.x, p.x + (p.hx || 0), p.x - (p.hx || 0)]);
    const ys = points.flatMap(p => [p.y, p.y + (p.hy || 0), p.y - (p.hy || 0)]);
    const x = Math.min(...points.map(p => p.x)), y = Math.min(...points.map(p => p.y));
    void xs; void ys;
    return { x, y, w: Math.max(1, Math.max(...points.map(p => p.x)) - x), h: Math.max(1, Math.max(...points.map(p => p.y)) - y) };
  }
  // Resize a node to a new box, scaling path points and applying children's constraints.
  function resize(n, box) {
    const old = { x: n.x, y: n.y, w: n.w, h: n.h };
    if (n.type === 'path') {
      const sx = box.w / Math.max(1, old.w), sy = box.h / Math.max(1, old.h);
      n.points = n.points.map(pt => ({ ...pt, x: box.x + (pt.x - old.x) * sx, y: box.y + (pt.y - old.y) * sy, hx: (pt.hx || 0) * sx, hy: (pt.hy || 0) * sy }));
    }
    Object.assign(n, box);
    if (CONTAINERS.has(n.type) && !n.autoLayout) {
      for (const c of kids(n)) {
        const cb = { x: c.x, y: c.y, w: c.w, h: c.h };
        const ax = (k, pos, size, o0, os, ns, np) => {
          if (k === 'right') return [np + ns - (o0 + os - pos), size];
          if (k === 'leftright') { const l = pos - o0, r = o0 + os - (pos + size); return [np + l, Math.max(1, ns - l - r)]; }
          if (k === 'center') return [np + (pos + size / 2 - o0) / os * ns - size / 2, size];
          if (k === 'scale') return [np + (pos - o0) / os * ns, size * ns / os];
          return [np + (pos - o0), size];
        };
        const [nx, nw] = ax(c.constraints?.h, cb.x, cb.w, old.x, old.w, box.w, box.x);
        const [ny, nh] = ax(c.constraints?.v, cb.y, cb.h, old.y, old.h, box.h, box.y);
        if (nw !== cb.w || nh !== cb.h) resize(c, { x: nx, y: ny, w: nw, h: nh });
        else translate(c, nx - cb.x, ny - cb.y);
      }
    } else if (n.type === 'group') {
      const sx = box.w / Math.max(1, old.w), sy = box.h / Math.max(1, old.h);
      for (const c of kids(n)) resize(c, { x: box.x + (c.x - old.x) * sx, y: box.y + (c.y - old.y) * sy, w: c.w * sx, h: c.h * sy });
    }
  }
  function layoutAll() {
    const visit = n => {
      for (const c of kids(n)) visit(c);
      if (n.autoLayout) applyAutoLayout(n);
      if (n.type === 'group' || n.type === 'set') {
        if (n.type === 'set') { const b = bounds(kids(n)); if (b) Object.assign(n, { x: b.x - 20, y: b.y - 20, w: b.w + 40, h: b.h + 40 }); }
        else fitToChildren(n);
      }
    };
    for (const id of state.order) visit(N(id));
  }
  function applyAutoLayout(n) {
    const al = n.autoLayout;
    const items = kids(n);
    const vertical = al.dir !== 'horizontal';
    let cur = (vertical ? n.y : n.x) + al.pad;
    let cross = 0;
    for (const c of items) {
      if (c.sizing === 'fill') resize(c, vertical ? { x: c.x, y: c.y, w: n.w - 2 * al.pad, h: c.h } : { x: c.x, y: c.y, w: c.w, h: n.h - 2 * al.pad });
      const tx = vertical ? n.x + al.pad : cur, ty = vertical ? cur : n.y + al.pad;
      translate(c, tx - c.x, ty - c.y);
      cur += (vertical ? c.h : c.w) + al.gap;
      cross = Math.max(cross, vertical ? c.w : c.h);
    }
    const main = items.length ? cur - al.gap + al.pad - (vertical ? n.y : n.x) : al.pad * 2;
    if (vertical) { n.h = main; n.w = Math.max(n.w, cross + 2 * al.pad); }
    else { n.w = main; n.h = Math.max(n.h, cross + 2 * al.pad); }
  }

  // ------------------------------------------------------- hit testing
  function localPoint(n, wx, wy) {
    if (!n.rot) return { x: wx, y: wy };
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2, a = -n.rot * Math.PI / 180;
    const dx = wx - cx, dy = wy - cy;
    return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
  }
  function hitNode(n, wx, wy) {
    const p = localPoint(n, wx, wy);
    if (n.type === 'ellipse') {
      const rx = n.w / 2, ry = n.h / 2, dx = (p.x - n.x - rx) / rx, dy = (p.y - n.y - ry) / ry;
      return dx * dx + dy * dy <= 1;
    }
    const pad = n.type === 'path' || n.h < 6 || n.w < 6 ? 4 : 0;
    return p.x >= n.x - pad && p.x <= n.x + n.w + pad && p.y >= n.y - pad && p.y <= n.y + n.h + pad;
  }
  // Deepest leaf under the point, then the selectable ancestor (Figma's rules).
  function pick(wx, wy, deep = false) {
    const walk = (ids) => {
      for (let i = ids.length - 1; i >= 0; i--) {
        const n = N(ids[i]);
        if (!n) continue;
        if (n.children?.length) {
          const inner = walk(n.children);
          if (inner) return inner;
        }
        if (n.type !== 'group' && n.type !== 'set' && hitNode(n, wx, wy)) return n;
      }
      return null;
    };
    const leaf = walk(state.order);
    if (!leaf || deep) return leaf;
    let n = leaf;
    // climb to the child of the nearest top-level frame / or the top-level object
    const chain = [n, ...ancestors(n)];
    const top = chain[chain.length - 1];
    if (top.type === 'frame' && chain.length > 1) {
      return chain[chain.length - 2];
    }
    if (top.type === 'set') {
      return chain.length > 1 ? chain[chain.length - 2] : top;
    }
    return top;
  }
  function containerAt(wx, wy) {
    let found = null;
    const walk = ids => {
      for (let i = ids.length - 1; i >= 0; i--) {
        const n = N(ids[i]);
        if (!n) continue;
        if ((CONTAINERS.has(n.type) || n.type === 'set') && hitNode(n, wx, wy)) {
          if (CONTAINERS.has(n.type)) found = n;
          walk(n.children);
          return;
        }
      }
    };
    walk(state.order);
    return found;
  }
  function byRef(ref) {
    if (ref === undefined || ref === null) return null;
    if (typeof ref === 'number' || /^\d+$/.test(String(ref))) return N(Number(ref));
    const s = String(ref).replace(/^#/, '');
    if (/^\d+$/.test(s)) return N(Number(s));
    const all = Object.values(state.nodes);
    return all.find(n => n.name === ref) || all.find(n => n.name.toLowerCase() === String(ref).toLowerCase()) || null;
  }
  function requireSel(min = 1) {
    const nodes = state.sel.map(N).filter(Boolean);
    if (nodes.length < min) throw new Error(min > 1 ? `Select at least ${min} layers first.` : 'Select a layer first.');
    return nodes;
  }
  function attachToContainer(n) {
    const c = containerAt(n.x + n.w / 2, n.y + n.h / 2);
    if (c && c.id !== n.id && !ancestors(c).includes(n)) {
      const sib = siblingsOf(n);
      sib.splice(sib.indexOf(n.id), 1);
      n.parent = c.id;
      c.children.push(n.id);
    }
  }
  function smoothPoints(pts, closed) {
    return pts.map((p, i) => {
      const prev = pts[i - 1] || (closed ? pts[pts.length - 1] : p), next = pts[i + 1] || (closed ? pts[0] : p);
      return { x: p.x, y: p.y, hx: (next.x - prev.x) / 4, hy: (next.y - prev.y) / 4 };
    });
  }
  const hex = c => {
    const s = String(c || '').trim();
    if (/^#?[0-9a-f]{6}$/i.test(s)) return '#' + s.replace('#', '').toLowerCase();
    if (/^#?[0-9a-f]{3}$/i.test(s)) return '#' + s.replace('#', '').split('').map(ch => ch + ch).join('').toLowerCase();
    throw new Error(`"${c}" is not a hex color like #315c53.`);
  };

  // ------------------------------------------------------------- actions
  const done = () => layoutAll();
  const actions = {
    select_tool: {
      args: '{ "tool": "move" | "frame" | "rectangle" | "ellipse" | "pen" | "text" | "hand" }',
      help: 'Pick a tool in the top toolbar (shortcuts V, F, R, O, P, T, H).',
      transient: true,
      run({ tool }) {
        if (!TOOLS.some(t => t[0] === tool)) throw new Error(`Unknown tool "${tool}".`);
        state.tool = tool;
        ui.pen = null;
      },
    },
    create: {
      args: '{ "type": "frame" | "rectangle" | "ellipse", "x": 100, "y": 80, "w": 200, "h": 120, "name": "optional" }',
      help: 'With the Frame/Rectangle/Ellipse tool, drag on the canvas. Shapes drawn on top of a frame go inside it.',
      run({ type, x, y, w = 100, h = 100, name }) {
        const t = { rectangle: 'rect', rect: 'rect', ellipse: 'ellipse', frame: 'frame' }[type];
        if (!t) throw new Error(`Cannot create "${type}".`);
        [x, y, w, h] = [x, y, w, h].map(Number);
        if (![x, y, w, h].every(Number.isFinite)) throw new Error('x, y, w and h must be numbers.');
        const n = add({ type: t, x, y, w: Math.max(1, w), h: Math.max(1, h), name, fill: t === 'frame' ? '#ffffff' : '#d9d9d9' });
        if (t !== 'frame') attachToContainer(n);
        else {
          // Figma moves shapes fully inside a new top-level frame into it.
          for (const id of [...state.order]) {
            const o = N(id);
            if (o.id === n.id || o.type === 'frame' || o.type === 'set') continue;
            if (o.x >= n.x && o.y >= n.y && o.x + o.w <= n.x + n.w && o.y + o.h <= n.y + n.h) {
              state.order.splice(state.order.indexOf(id), 1); o.parent = n.id; n.children.push(id);
            }
          }
        }
        state.sel = [n.id];
        state.tool = 'move';
        done();
        return n.id;
      },
    },
    add_text: {
      args: '{ "x": 120, "y": 90, "text": "COMMUNITY NIGHT", "size": 32 }',
      help: 'With the Text tool (T), click on the canvas and type.',
      run({ x, y, text, size }) {
        if (!text || !String(text).trim()) throw new Error('Text cannot be empty.');
        const fs = Number(size) || 16;
        const n = add({ type: 'text', x: Number(x), y: Number(y), text: String(text), name: String(text).slice(0, 30), fontSize: fs });
        measureTextNode(n);
        attachToContainer(n);
        state.sel = [n.id];
        state.tool = 'move';
        done();
        return n.id;
      },
    },
    draw_path: {
      args: '{ "points": [[x,y], [x,y], ...], "curved": true | false, "closed": false }',
      help: 'With the Pen tool (P), click to place points; drag while clicking to bend a curve; click the first point to close or press Enter to finish.',
      run({ points, curved = false, closed = false }) {
        if (!Array.isArray(points) || points.length < 2) throw new Error('A path needs at least 2 points.');
        let pts = points.map(p => Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]), hx: Number(p[2]) || 0, hy: Number(p[3]) || 0 } : { x: Number(p.x), y: Number(p.y), hx: Number(p.hx) || 0, hy: Number(p.hy) || 0 });
        if (pts.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) throw new Error('Point coordinates must be numbers.');
        if (curved && pts.every(p => !p.hx && !p.hy)) pts = smoothPoints(pts, closed);
        const n = add({ type: 'path', points: pts, closed: !!closed, fill: closed ? '#d9d9d9' : null, stroke: '#1e1e1e', strokeWidth: 2, ...pathBounds(pts) });
        attachToContainer(n);
        state.sel = [n.id];
        state.tool = 'move';
        done();
        return n.id;
      },
    },
    select: {
      args: '{ "layers": ["Ellipse 1", 7] }  (names or #ids; [] clears)',
      help: 'Click a layer on the canvas or in the Layers panel; Shift+click adds to the selection.',
      run({ layers, layer, add: additive }) {
        const list = layers ?? (layer !== undefined ? [layer] : []);
        const ids = list.map(r => { const n = byRef(r); if (!n) throw new Error(`No layer named "${r}".`); return n.id; });
        state.sel = additive ? [...new Set([...state.sel, ...ids])] : ids;
      },
    },
    move: {
      args: '{ "dx": 20, "dy": 0 }',
      help: 'Drag the selected layers (or nudge with arrow keys).',
      run({ dx = 0, dy = 0 }) {
        const nodes = requireSel();
        for (const n of nodes) {
          if (ancestors(n).some(a => a.autoLayout)) throw new Error(`"${n.name}" is inside an auto layout frame; its position is set by auto layout.`);
          translate(n, Number(dx) || 0, Number(dy) || 0);
        }
        const last = state.lastDup;
        if (last && last.ids.join() === state.sel.join()) { last.dx += Number(dx) || 0; last.dy += Number(dy) || 0; }
        done();
      },
    },
    set_props: {
      args: '{ "x": 0, "y": 0, "w": 100, "h": 100, "rotation": 45, "radius": 8, "name": "Bottle", "text": "...", "font_size": 32, "font_weight": 700 }  (any subset; applies to the selection)',
      help: 'Edit the fields in the Design panel on the right (X, Y, W, H, rotation, corner radius, text).',
      run(a) {
        const nodes = requireSel();
        for (const n of nodes) {
          if (a.x !== undefined || a.y !== undefined) translate(n, (a.x ?? n.x) - n.x, (a.y ?? n.y) - n.y);
          if (a.w !== undefined || a.h !== undefined) {
            if (n.type === 'text') throw new Error('Text boxes size to their content; change the font size instead.');
            resize(n, { x: n.x, y: n.y, w: Math.max(1, Number(a.w ?? n.w)), h: Math.max(1, Number(a.h ?? n.h)) });
          }
          if (a.rotation !== undefined) n.rot = ((Number(a.rotation) % 360) + 360) % 360;
          if (a.radius !== undefined) n.radius = Math.max(0, Number(a.radius));
          if (a.name !== undefined) n.name = String(a.name);
          if (n.type === 'text') {
            if (a.text !== undefined) { n.text = String(a.text); if (!a.name) n.name = n.text.slice(0, 30); }
            if (a.font_size !== undefined) n.fontSize = clamp(Number(a.font_size), 4, 400);
            if (a.font_weight !== undefined) n.fontWeight = Number(a.font_weight) >= 600 ? 700 : 400;
            measureTextNode(n);
          }
        }
        done();
      },
    },
    set_fill: {
      args: '{ "color": "#315c53" | "image" }',
      help: 'Fill section in the Design panel: click a swatch, type a hex value, or choose Image.',
      run({ color }) {
        const nodes = requireSel();
        for (const n of nodes) {
          if (n.type === 'group' || n.type === 'set') throw new Error('Groups have no fill; select the shapes inside.');
          if (color === 'image') { if (n.type === 'text') throw new Error('Text cannot use an image fill.'); n.fillType = 'image'; }
          else { n.fill = hex(color); n.fillType = 'solid'; }
        }
      },
    },
    set_stroke: {
      args: '{ "color": "#1e1e1e" | "none", "width": 2 }',
      help: 'Stroke section in the Design panel.',
      run({ color, width }) {
        for (const n of requireSel()) {
          n.stroke = color === 'none' ? null : hex(color ?? n.stroke ?? '#1e1e1e');
          if (width !== undefined) n.strokeWidth = clamp(Number(width), 0, 50);
        }
      },
    },
    set_opacity: {
      args: '{ "percent": 40 }',
      help: 'Layer section in the Design panel: opacity percentage.',
      run({ percent, value }) {
        const v = Number(percent ?? value);
        if (!Number.isFinite(v)) throw new Error('Opacity must be a number from 0 to 100.');
        for (const n of requireSel()) n.opacity = clamp(v, 0, 100) / 100;
      },
    },
    align: {
      args: '{ "how": "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" }',
      help: 'Alignment buttons at the top of the Design panel. One layer aligns inside its frame; several align to each other.',
      run({ how }) {
        const nodes = requireSel();
        let ref;
        if (nodes.length === 1) {
          const parent = nodes[0].parent && N(nodes[0].parent);
          if (!parent) throw new Error('Select two or more layers, or a layer inside a frame, to align.');
          if (parent.type === 'group') ref = bounds(kids(parent)); else ref = parent;
        } else ref = bounds(nodes);
        for (const n of nodes) {
          const dx = how === 'left' ? ref.x - n.x : how === 'right' ? ref.x + ref.w - n.x - n.w : how === 'hcenter' ? ref.x + ref.w / 2 - n.x - n.w / 2 : 0;
          const dy = how === 'top' ? ref.y - n.y : how === 'bottom' ? ref.y + ref.h - n.y - n.h : how === 'vcenter' ? ref.y + ref.h / 2 - n.y - n.h / 2 : 0;
          if (!['left', 'right', 'hcenter', 'top', 'bottom', 'vcenter'].includes(how)) throw new Error(`Unknown alignment "${how}".`);
          translate(n, dx, dy);
        }
        done();
      },
    },
    group: {
      args: '{}',
      help: 'Group the selected layers (Ctrl+G).',
      run() {
        const nodes = requireSel(2);
        const parentId = nodes[0].parent;
        if (nodes.some(n => n.parent !== parentId)) throw new Error('Grouped layers must share the same parent.');
        const sib = parentId ? N(parentId).children : state.order;
        const idx = Math.max(...nodes.map(n => sib.indexOf(n.id)));
        const g = add({ type: 'group', fill: null }, parentId);
        sib.splice(sib.indexOf(g.id), 1);
        sib.splice(idx + 1, 0, g.id);
        const ordered = sib.filter(id => nodes.some(n => n.id === id));
        for (const id of ordered) { sib.splice(sib.indexOf(id), 1); N(id).parent = g.id; g.children.push(id); }
        fitToChildren(g);
        state.sel = [g.id];
        done();
      },
    },
    ungroup: {
      args: '{}',
      help: 'Ungroup the selected group (Ctrl+Shift+G).',
      run() {
        const g = requireSel()[0];
        if (g.type !== 'group') throw new Error('Select a group to ungroup.');
        const sib = siblingsOf(g);
        const at = sib.indexOf(g.id);
        const ids = [...g.children];
        for (const id of ids) N(id).parent = g.parent;
        sib.splice(at, 1, ...ids);
        g.children = [];
        delete state.nodes[g.id];
        state.sel = ids;
        done();
      },
    },
    duplicate: {
      args: '{ "dx": 10, "dy": 10 }  (optional offset)',
      help: 'Duplicate the selection (Ctrl+D). Moving a duplicate and duplicating again repeats the same offset.',
      run({ dx, dy } = {}) {
        const nodes = requireSel();
        const last = state.lastDup;
        const off = dx !== undefined || dy !== undefined ? { dx: Number(dx) || 0, dy: Number(dy) || 0 }
          : last && last.ids.join() === state.sel.join() ? { dx: last.dx, dy: last.dy } : { dx: 10, dy: 10 };
        const clone = (n, parentId) => {
          const copy = JSON.parse(JSON.stringify(n));
          delete copy.id;
          copy.children = [];
          copy.interactions = [];
          const c = add({ ...copy, name: n.name }, parentId);
          for (const k of kids(n)) clone(k, c.id);
          return c;
        };
        const ids = nodes.map(n => {
          const c = clone(n, n.parent);
          translate(c, off.dx, off.dy);
          return c.id;
        });
        state.sel = ids;
        state.lastDup = { ids, dx: off.dx, dy: off.dy };
        done();
      },
    },
    delete: {
      args: '{}',
      help: 'Delete the selected layers (Delete key).',
      run() { for (const n of requireSel()) remove(n.id); state.sel = []; done(); },
    },
    arrange: {
      args: '{ "to": "front" | "back" | "forward" | "backward" }',
      help: 'Change stacking order (Ctrl+] / Ctrl+[) or drag in the Layers panel.',
      run({ to }) {
        for (const n of requireSel()) {
          const sib = siblingsOf(n), i = sib.indexOf(n.id);
          sib.splice(i, 1);
          const j = to === 'front' ? sib.length : to === 'back' ? 0 : to === 'forward' ? Math.min(sib.length, i + 1) : Math.max(0, i - 1);
          sib.splice(j, 0, n.id);
        }
      },
    },
    create_component: {
      args: '{}',
      help: 'Turn the selection into a component (Ctrl+Alt+K or the ❖ button in the toolbar).',
      run() {
        const nodes = requireSel();
        let n = nodes[0];
        if (nodes.length > 1) { actions.group.run(); n = N(state.sel[0]); }
        if (n.type === 'component') throw new Error('This is already a component.');
        if (n.type === 'set') throw new Error('Select a layer, not a component set.');
        if (n.type === 'frame' || n.type === 'group') {
          n.type = 'component';
          if (n.fill === null) n.fill = '#ffffff00';
          if (/^(Frame|Group) \d+$/.test(n.name)) n.name = nextName('Component');
        } else {
          const sib = siblingsOf(n), at = sib.indexOf(n.id);
          const c = add({ type: 'component', x: n.x, y: n.y, w: n.w, h: n.h, fill: '#ffffff00' }, n.parent);
          sib.splice(sib.indexOf(c.id), 1);
          sib.splice(at, 1, c.id);
          n.parent = c.id;
          c.children.push(n.id);
          n = c;
        }
        state.sel = [n.id];
        done();
      },
    },
    add_variant: {
      args: '{}',
      help: 'With a component selected, click "+ Add variant" in the Design panel. Creates a component set with a copy you can change.',
      run() {
        const n = requireSel()[0];
        let comp = n.type === 'component' ? n : n.type === 'set' ? kids(n).at(-1) : null;
        if (!comp) throw new Error('Select a component to add a variant.');
        let set = comp.parent && N(comp.parent)?.type === 'set' ? N(comp.parent) : null;
        if (!set) {
          const sib = siblingsOf(comp), at = sib.indexOf(comp.id);
          set = add({ type: 'set', name: comp.name, fill: null, x: comp.x - 20, y: comp.y - 20, w: comp.w + 40, h: comp.h + 40 }, comp.parent);
          sib.splice(sib.indexOf(set.id), 1);
          sib.splice(at, 1, set.id);
          comp.parent = set.id;
          set.children.push(comp.id);
          comp.variant = 'Default';
          comp.name = 'Property 1=Default';
        }
        const last = kids(set).at(-1);
        actions.select.run({ layers: [last.id] });
        const before = state.lastDup;
        state.lastDup = null;
        actions.duplicate.run({ dx: last.w + 40, dy: 0 });
        state.lastDup = before;
        const v = N(state.sel[0]);
        const k = kids(set).length;
        v.variant = 'Variant' + k;
        v.name = 'Property 1=Variant' + k;
        done();
      },
    },
    auto_layout: {
      args: '{ "direction": "vertical" | "horizontal", "gap": 12, "padding": 16 }  (or { "remove": true })',
      help: 'Shift+A, or the "+" in the Auto layout section. With several loose layers selected it wraps them in a new auto layout frame.',
      run({ direction = 'vertical', gap = 12, padding = 16, remove: off }) {
        const nodes = requireSel();
        let f = nodes[0];
        if (off) { if (!f.autoLayout) throw new Error('This frame has no auto layout.'); f.autoLayout = null; return; }
        if (nodes.length > 1 || !CONTAINERS.has(f.type)) {
          const parentId = nodes[0].parent;
          if (nodes.some(n => n.parent !== parentId)) throw new Error('Select layers that share the same parent.');
          const b = bounds(nodes);
          const sib = parentId ? N(parentId).children : state.order;
          const at = Math.max(...nodes.map(n => sib.indexOf(n.id)));
          f = add({ type: 'frame', x: b.x - padding, y: b.y - padding, w: b.w + 2 * padding, h: b.h + 2 * padding, fill: '#ffffff' }, parentId);
          sib.splice(sib.indexOf(f.id), 1);
          sib.splice(at + 1 - nodes.length + 1, 0, f.id);
          const sorted = [...nodes].sort((a, b2) => direction === 'horizontal' ? a.x - b2.x : a.y - b2.y);
          for (const n of sorted) { sib.splice(sib.indexOf(n.id), 1); n.parent = f.id; f.children.push(n.id); }
        }
        f.autoLayout = { dir: direction === 'horizontal' ? 'horizontal' : 'vertical', gap: Number(gap) || 0, pad: Number(padding) || 0 };
        state.sel = [f.id];
        done();
      },
    },
    set_constraints: {
      args: '{ "horizontal": "left" | "right" | "leftright" | "center" | "scale", "vertical": "top" | "bottom" | "topbottom" | "center" | "scale" }',
      help: 'Constraints section (for layers inside a frame without auto layout): how the layer responds when the frame resizes.',
      run({ horizontal, vertical }) {
        const map = { left: 'left', right: 'right', leftright: 'leftright', 'left & right': 'leftright', center: 'center', scale: 'scale', top: 'left', bottom: 'right', topbottom: 'leftright', 'top & bottom': 'leftright' };
        for (const n of requireSel()) {
          const p = n.parent && N(n.parent);
          if (!p || !CONTAINERS.has(p.type)) throw new Error('Constraints apply to layers inside a frame.');
          if (p.autoLayout) throw new Error('Inside auto layout, use resizing (Fixed / Fill container) instead of constraints.');
          if (horizontal) { if (!map[horizontal]) throw new Error(`Unknown constraint "${horizontal}".`); n.constraints.h = map[horizontal]; }
          if (vertical) { if (!map[vertical]) throw new Error(`Unknown constraint "${vertical}".`); n.constraints.v = map[vertical]; }
        }
      },
    },
    set_resizing: {
      args: '{ "mode": "fixed" | "fill" }',
      help: 'Resizing in the Auto layout child section: "Fill container" stretches the layer to the frame width.',
      run({ mode }) {
        for (const n of requireSel()) {
          const p = n.parent && N(n.parent);
          if (!p?.autoLayout) throw new Error('Fill container only applies to layers inside an auto layout frame.');
          if (!['fixed', 'fill'].includes(mode)) throw new Error('mode must be "fixed" or "fill".');
          n.sizing = mode;
        }
        done();
      },
    },
    resize_frame: {
      args: '{ "w": 420 }  (resize a selected frame to test constraints)',
      help: 'Drag a frame\'s corner handle. Children follow their constraints.',
      run({ w, h }) {
        const n = requireSel()[0];
        resize(n, { x: n.x, y: n.y, w: Number(w ?? n.w), h: Number(h ?? n.h) });
        done();
      },
    },
    add_interaction: {
      args: '{ "trigger": "click" | "after_delay", "delay": 800, "target": "Property 1=Variant2", "animation": "instant" | "dissolve" | "smart_animate" }',
      help: 'Prototype tab: with a frame or variant selected, click "+" next to Interactions and pick the trigger, destination and animation.',
      run({ trigger = 'click', delay = 800, target, animation = 'instant', replace }) {
        const n = requireSel()[0];
        if (!CONTAINERS.has(n.type)) throw new Error('Interactions start from a frame or a component variant.');
        const t = byRef(target);
        if (!t || !CONTAINERS.has(t.type)) throw new Error('Choose a destination frame or variant.');
        if (t.id === n.id) throw new Error('A layer cannot navigate to itself.');
        if (!['click', 'after_delay'].includes(trigger)) throw new Error('trigger must be "click" or "after_delay".');
        if (!['instant', 'dissolve', 'smart_animate'].includes(animation)) throw new Error('animation must be "instant", "dissolve" or "smart_animate".');
        n.interactions = n.interactions.filter(i => i.trigger !== trigger && i.trigger !== replace);
        n.interactions.push({ trigger, delay: Number(delay) || 800, target: t.id, animation, action: n.parent && N(n.parent).type === 'set' ? 'change_to' : 'navigate' });
      },
    },
    remove_interactions: {
      args: '{}',
      help: 'Prototype tab: remove the interactions of the selected frame.',
      run() { for (const n of requireSel()) n.interactions = []; },
    },
    panel: {
      args: '{ "tab": "design" | "prototype" }',
      help: 'Switch the right sidebar between Design and Prototype.',
      transient: true,
      run({ tab }) {
        if (!['design', 'prototype'].includes(tab)) throw new Error('tab must be "design" or "prototype".');
        state.panel = tab;
      },
    },
    preview: {
      args: '{ "on": true | false }',
      help: 'Click ▶ (Present) in the top-right to play the prototype.',
      transient: true,
      quiet: false,
      run({ on = true }) {
        if (!on) { ui.preview = null; return; }
        const start = findPreviewStart();
        if (!start) throw new Error('Create a frame or a component to preview.');
        ui.preview = { current: start.id, from: null, t0: performance.now(), lastSwitch: performance.now(), count: 0 };
        state.previewed = true;
      },
    },
  };

  function findPreviewStart() {
    const sel = state.sel.map(N).filter(Boolean)[0];
    const top = sel ? [sel, ...ancestors(sel)].pop() : null;
    const cand = top || state.order.map(N).find(n => n.type === 'frame' || n.type === 'set' || n.type === 'component');
    if (!cand) return null;
    if (cand.type === 'set') return kids(cand)[0];
    return cand;
  }

  let measureCtx;
  function measureTextNode(n) {
    measureCtx ||= (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')).getContext('2d');
    measureCtx.font = `${n.fontWeight || 400} ${n.fontSize}px ${FONT}`;
    n.w = Math.max(4, Math.ceil(measureCtx.measureText(n.text || ' ').width));
    n.h = Math.ceil(n.fontSize * 1.25);
  }

  // ---------------------------------------------------------- view math
  const toScreen = (x, y) => ({ x: CX0 + (x - state.view.x) * state.view.zoom, y: CY0 + (y - state.view.y) * state.view.zoom });
  const toWorld = (sx, sy) => ({ x: (sx - CX0) / state.view.zoom + state.view.x, y: (sy - CY0) / state.view.zoom + state.view.y });

  // --------------------------------------------------------------- render
  function render(p) {
    p.rect(0, 0, W, H, '#e5e5e5');
    drawCanvas(p);
    drawLayers(p);
    drawRight(p);
    drawToolbar(p);
    if (ui.preview) drawPreview(p);
  }

  function drawToolbar(p) {
    p.rect(0, 0, W, TOOLBAR_H, '#2c2c2c');
    p.text('❖', 20, 24, { size: 18, color: '#fff' });
    p.text('⌄', 38, 26, { size: 11, color: '#aaa' });
    TOOLS.forEach(([id, icon, label, key], i) => {
      const x = 60 + i * 40;
      const active = state.tool === id;
      p.button(x, 8, 34, 32, '', () => host.act('select_tool', { tool: id }), { theme: { ...DARK, bg: '#2c2c2c' }, active });
      p.text(icon, x + 17, 24, { size: id === 'text' ? 16 : 15, color: active ? '#fff' : '#e6e6e6', align: 'center', weight: id === 'text' ? 600 : 400 });
      if (p.hover(x, 8, 34, 32)) drawTip(p, x + 17, 46, `${label}  ${key}`);
    });
    const selIds = state.sel;
    const cx = 60 + TOOLS.length * 40 + 12;
    p.line(cx - 6, 12, cx - 6, 36, '#444');
    p.button(cx, 8, 34, 32, '', () => host.act('create_component', {}), { theme: { ...DARK, bg: '#2c2c2c' }, disabled: !selIds.length });
    p.text('❖', cx + 17, 24, { size: 15, color: selIds.length ? '#d9c3ff' : '#666', align: 'center' });
    if (p.hover(cx, 8, 34, 32)) drawTip(p, cx + 17, 46, 'Create component  Ctrl+Alt+K');
    p.text('Drafts  /  ' + (task.book || task.title), W / 2, 24, { size: 12, color: '#fff', align: 'center' });
    p.circle(W - 210, 24, 13, '#f24e1e');
    p.text('L', W - 210, 24, { size: 12, color: '#fff', align: 'center', weight: 600 });
    p.button(W - 186, 10, 34, 28, '▶', () => host.act('preview', { on: true }), { theme: { ...DARK, bg: '#2c2c2c' }, size: 13 });
    if (p.hover(W - 186, 10, 34, 28)) drawTip(p, W - 169, 46, 'Present prototype');
    p.button(W - 144, 10, 64, 28, 'Share', null, { theme: { ...DARK, bg: '#0c8ce9', hover: '#0c8ce9' }, radius: 5, weight: 600 });
    p.button(W - 72, 10, 62, 28, Math.round(state.view.zoom * 100) + '% ⌄', (pt) => host.openMenu(pt.x - 100, 44, [
      { label: 'Zoom in', value: 1.25, hint: 'Ctrl +' }, { label: 'Zoom out', value: 0.8, hint: 'Ctrl −' }, { label: 'Zoom to 100%', value: 'reset' }, { label: 'Zoom to fit', value: 'fit', hint: 'Shift 1' },
    ], v => zoomBy(v)), { theme: { ...DARK, bg: '#2c2c2c' }, size: 11 });
  }

  function drawTip(p, x, y, s) {
    const w = p.measure(s, 11) + 14;
    p.rrect(x - w / 2, y, w, 22, 4, '#1e1e1e');
    p.text(s, x, y + 11, { size: 11, color: '#fff', align: 'center' });
  }

  function zoomBy(v) {
    if (v === 'reset') state.view.zoom = 1;
    else if (v === 'fit') {
      const b = bounds(state.order.map(N));
      if (b) {
        state.view.zoom = clamp(Math.min((CX1 - CX0 - 80) / b.w, (H - CY0 - 80) / b.h), 0.1, 4);
        state.view.x = b.x - ((CX1 - CX0) / state.view.zoom - b.w) / 2;
        state.view.y = b.y - ((H - CY0) / state.view.zoom - b.h) / 2;
      }
    } else {
      const cx = (CX0 + CX1) / 2, cy = (CY0 + H) / 2;
      const before = toWorld(cx, cy);
      state.view.zoom = clamp(state.view.zoom * v, 0.1, 8);
      const after = toWorld(cx, cy);
      state.view.x += before.x - after.x; state.view.y += before.y - after.y;
    }
    host.invalidate();
  }

  function drawCanvas(p) {
    const c = p.ctx;
    p.rect(CX0, CY0, CX1 - CX0, H - CY0, '#e5e5e5');
    p.pushClip(CX0, CY0, CX1 - CX0, H - CY0);
    // background interaction for creation/marquee/pan
    p.hit(CX0, CY0, CX1 - CX0, H - CY0, {
      cursor: state.tool === 'move' ? 'default' : state.tool === 'hand' ? 'grab' : state.tool === 'text' ? 'text' : 'crosshair',
      down: canvasDown, move: canvasMove, up: canvasUp, dbl: canvasDbl,
      wheel: (pt, e) => {
        if (e.ctrlKey || e.metaKey) {
          const before = toWorld(pt.x, pt.y);
          state.view.zoom = clamp(state.view.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.1, 8);
          const after = toWorld(pt.x, pt.y);
          state.view.x += before.x - after.x; state.view.y += before.y - after.y;
        } else { state.view.x += e.deltaX / state.view.zoom; state.view.y += e.deltaY / state.view.zoom; }
      },
    });
    c.save();
    c.translate(CX0, CY0);
    c.scale(state.view.zoom, state.view.zoom);
    c.translate(-state.view.x, -state.view.y);
    for (const id of state.order) drawNode(p, N(id), 1, ui.drag?.kind === 'move' ? ui.drag : null);
    c.restore();
    // frame labels
    for (const id of state.order) {
      const n = N(id);
      if (!['frame', 'component', 'set'].includes(n.type)) continue;
      const off = ui.drag?.kind === 'move' && dragIds().has(n.id) ? { x: ui.drag.dx, y: ui.drag.dy } : { x: 0, y: 0 };
      const s = toScreen(n.x + off.x, n.y + off.y);
      const col = n.type === 'frame' ? (state.sel.includes(n.id) ? BLUE : '#666') : PURPLE;
      p.text((n.type === 'component' ? '❖ ' : n.type === 'set' ? '◈ ' : '') + n.name, s.x, s.y - 9, { size: 11, color: col, max: Math.max(40, n.w * state.view.zoom) });
      p.hit(s.x, s.y - 18, Math.min(p.measure(n.name, 11) + 16, Math.max(40, n.w * state.view.zoom)), 16, { cursor: 'default', down: (pt, e) => { selectFromCanvas(n, e.shiftKey); startMove(pt); }, move: canvasMove, up: canvasUp });
    }
    if (state.order.length === 0 && !ui.pen && !ui.drag) {
      p.text('Pick a tool in the toolbar and draw on the canvas', (CX0 + CX1) / 2, (CY0 + H) / 2, { size: 13, color: '#8a8a8a', align: 'center' });
    }
    // hover outline
    if (!ui.drag && state.tool === 'move' && p.hover(CX0, CY0, CX1 - CX0, H - CY0)) {
      const w = toWorld(p.mouse.x, p.mouse.y);
      const n = pick(w.x, w.y);
      if (n && !state.sel.includes(n.id)) outline(p, n, n.type === 'component' || n.type === 'set' ? PURPLE : BLUE, 1);
    }
    drawSelection(p);
    if (ui.pen) drawPenPreview(p);
    if (ui.drag?.kind === 'create') {
      const a = toScreen(Math.min(ui.drag.x0, ui.drag.x1), Math.min(ui.drag.y0, ui.drag.y1));
      const b = toScreen(Math.max(ui.drag.x0, ui.drag.x1), Math.max(ui.drag.y0, ui.drag.y1));
      if (ui.drag.type === 'ellipse') { c.beginPath(); c.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, (b.x - a.x) / 2, (b.y - a.y) / 2, 0, 0, Math.PI * 2); c.fillStyle = '#d9d9d9'; c.fill(); c.strokeStyle = BLUE; c.stroke(); }
      else { p.rect(a.x, a.y, b.x - a.x, b.y - a.y, ui.drag.type === 'frame' ? '#fff' : '#d9d9d9'); p.box(a.x, a.y, b.x - a.x, b.y - a.y, BLUE); }
      sizeBadge(p, a.x, b.y, (b.x - a.x) / state.view.zoom, (b.y - a.y) / state.view.zoom);
    }
    if (ui.drag?.kind === 'marquee') {
      const x = Math.min(ui.drag.sx0, ui.drag.sx1), y = Math.min(ui.drag.sy0, ui.drag.sy1);
      c.save(); c.globalAlpha = 0.1; p.rect(x, y, Math.abs(ui.drag.sx1 - ui.drag.sx0), Math.abs(ui.drag.sy1 - ui.drag.sy0), BLUE); c.restore();
      p.box(x, y, Math.abs(ui.drag.sx1 - ui.drag.sx0), Math.abs(ui.drag.sy1 - ui.drag.sy0), BLUE);
    }
    if (ui.textAt) {
      const s = toScreen(ui.textAt.x, ui.textAt.y);
      const ed = host.edit?.id === 'text:new' ? host.edit : null;
      const t = ed?.text ?? '';
      const fs = 16 * state.view.zoom;
      p.text(t, s.x, s.y, { size: fs, color: '#1e1e1e', baseline: 'top' });
      const w = p.measure(t, fs);
      p.box(s.x - 2, s.y - 2, w + 6, fs * 1.25 + 4, BLUE);
      if (host.caretOn()) p.line(s.x + p.measure(t.slice(0, ed?.caret ?? 0), fs), s.y, s.x + p.measure(t.slice(0, ed?.caret ?? 0), fs), s.y + fs * 1.2, '#1e1e1e');
    }
    p.popClip();
  }

  function sizeBadge(p, x, y, w, h) {
    const s = `${Math.round(w)} × ${Math.round(h)}`;
    const tw = p.measure(s, 10) + 10;
    p.rrect(x, y + 6, tw, 18, 3, BLUE);
    p.text(s, x + 5, y + 15, { size: 10, color: '#fff' });
  }

  function dragIds() {
    const set = new Set();
    if (ui.drag?.kind !== 'move') return set;
    for (const id of state.sel) { set.add(id); const n = N(id); if (n) for (const d of descendants(n)) set.add(d.id); }
    return set;
  }

  function drawNode(p, n, parentAlpha, drag, override) {
    if (!n) return;
    const c = p.ctx;
    const moving = drag && (state.sel.includes(n.id));
    if (moving) { c.save(); c.translate(drag.dx, drag.dy); }
    const resizing = ui.drag?.kind === 'resize' && ui.drag.id === n.id ? ui.drag.box : null;
    const box = resizing || n;
    const alpha = parentAlpha * (override?.opacity ?? n.opacity);
    c.save();
    c.globalAlpha = alpha;
    if (n.rot) { const cx = box.x + box.w / 2, cy = box.y + box.h / 2; c.translate(cx, cy); c.rotate(n.rot * Math.PI / 180); c.translate(-cx, -cy); }
    const fill = n.fillType === 'image' ? imageFill(c, box) : n.fill;
    if (n.type === 'rect' || n.type === 'frame' || n.type === 'component') {
      if (fill) p.rrect(box.x, box.y, box.w, box.h, n.radius || 0.001, fill);
      if (n.stroke) p.rrect(box.x, box.y, box.w, box.h, n.radius || 0.001, null, n.stroke, n.strokeWidth || 1);
      if (n.fillType === 'image') { c.globalAlpha = alpha * 0.9; drawMountain(p, box); }
    } else if (n.type === 'ellipse') {
      c.beginPath(); c.ellipse(box.x + box.w / 2, box.y + box.h / 2, Math.max(0.5, box.w / 2), Math.max(0.5, box.h / 2), 0, 0, Math.PI * 2);
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (n.stroke) { c.strokeStyle = n.stroke; c.lineWidth = n.strokeWidth || 1; c.stroke(); }
    } else if (n.type === 'text') {
      const editing = host.edit?.id === 'text:' + n.id ? host.edit : null;
      const t = editing ? editing.text : n.text;
      p.text(t, box.x, box.y + n.fontSize * 0.08, { size: n.fontSize, color: n.fill || '#1e1e1e', weight: n.fontWeight, baseline: 'top' });
      if (editing && host.caretOn()) { const cx = box.x + p.measure(t.slice(0, editing.caret), n.fontSize, n.fontWeight); p.line(cx, box.y, cx, box.y + n.fontSize * 1.2, '#111', 1 / state.view.zoom); }
    } else if (n.type === 'path') {
      tracePath(c, n.points, n.closed);
      if (n.closed && fill) { c.fillStyle = fill; c.fill(); }
      c.strokeStyle = n.stroke || '#1e1e1e'; c.lineWidth = n.strokeWidth || 2; c.lineCap = 'round'; c.stroke();
    } else if (n.type === 'set') {
      p.box(n.x, n.y, n.w, n.h, PURPLE, 1.2, [5, 4]);
    }
    c.restore();
    if (n.children?.length) {
      const clipKids = n.type === 'frame' || n.type === 'component';
      if (clipKids) { c.save(); c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip(); }
      for (const id of n.children) drawNode(p, N(id), alpha, moving ? null : drag);
      if (clipKids) c.restore();
    }
    if (moving) c.restore();
  }

  function imageFill(c, b) {
    const g = c.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    g.addColorStop(0, '#9ec5e8'); g.addColorStop(0.6, '#d8e8f0'); g.addColorStop(0.61, '#7fa77a'); g.addColorStop(1, '#4f7a52');
    return g;
  }
  function drawMountain(p, b) {
    const c = p.ctx;
    c.save(); c.beginPath(); c.rect(b.x, b.y, b.w, b.h); c.clip();
    c.fillStyle = '#5f7f8f';
    c.beginPath(); c.moveTo(b.x, b.y + b.h * 0.62); c.lineTo(b.x + b.w * 0.35, b.y + b.h * 0.3); c.lineTo(b.x + b.w * 0.6, b.y + b.h * 0.62); c.fill();
    c.fillStyle = '#f4d27a'; c.beginPath(); c.arc(b.x + b.w * 0.78, b.y + b.h * 0.25, Math.min(b.w, b.h) * 0.09, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  function tracePath(c, pts, closed) {
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    const seg = (a, b) => {
      if (a.hx || a.hy || b.hx || b.hy) c.bezierCurveTo(a.x + (a.hx || 0), a.y + (a.hy || 0), b.x - (b.hx || 0), b.y - (b.hy || 0), b.x, b.y);
      else c.lineTo(b.x, b.y);
    };
    for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
    if (closed) { seg(pts[pts.length - 1], pts[0]); c.closePath(); }
  }

  function outline(p, n, color, lw) {
    const off = ui.drag?.kind === 'move' && dragIds().has(n.id) ? { x: ui.drag.dx, y: ui.drag.dy } : { x: 0, y: 0 };
    const box = ui.drag?.kind === 'resize' && ui.drag.id === n.id ? ui.drag.box : n;
    const c = p.ctx;
    c.save();
    c.translate(CX0, CY0); c.scale(state.view.zoom, state.view.zoom); c.translate(-state.view.x + off.x, -state.view.y + off.y);
    c.lineWidth = lw / state.view.zoom; c.strokeStyle = color;
    if (n.rot) { const cx = box.x + box.w / 2, cy = box.y + box.h / 2; c.translate(cx, cy); c.rotate(n.rot * Math.PI / 180); c.translate(-cx, -cy); }
    if (n.type === 'ellipse') { c.beginPath(); c.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2); c.stroke(); }
    else if (n.type === 'path') { tracePath(c, n.points, n.closed); c.stroke(); }
    else c.strokeRect(box.x, box.y, box.w, box.h);
    c.restore();
  }

  function drawSelection(p) {
    const nodes = state.sel.map(N).filter(Boolean);
    if (!nodes.length) return;
    for (const n of nodes) outline(p, n, n.type === 'component' || n.type === 'set' ? PURPLE : BLUE, 1.5);
    const off = ui.drag?.kind === 'move' ? { x: ui.drag.dx, y: ui.drag.dy } : { x: 0, y: 0 };
    const b0 = nodes.length === 1 && ui.drag?.kind === 'resize' ? ui.drag.box : bounds(nodes);
    const b = { x: b0.x + off.x, y: b0.y + off.y, w: b0.w, h: b0.h };
    const a = toScreen(b.x, b.y), z = toScreen(b.x + b.w, b.y + b.h);
    if (nodes.length > 1) p.box(a.x, a.y, z.x - a.x, z.y - a.y, BLUE, 1);
    if (nodes.length === 1 && nodes[0].type !== 'text' && !ancestors(nodes[0]).some(x => x.autoLayout)) {
      const n = nodes[0];
      for (const [hx, hy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const sx = hx ? z.x : a.x, sy = hy ? z.y : a.y;
        p.rect(sx - 4, sy - 4, 8, 8, '#fff');
        p.box(sx - 4, sy - 4, 8, 8, BLUE, 1);
        p.hit(sx - 6, sy - 6, 12, 12, {
          cursor: hx === hy ? 'nwse-resize' : 'nesw-resize',
          down: (pt) => { ui.drag = { kind: 'resize', id: n.id, hx, hy, start: toWorld(pt.x, pt.y), orig: { x: n.x, y: n.y, w: n.w, h: n.h }, box: { x: n.x, y: n.y, w: n.w, h: n.h } }; },
          move: (pt, e) => {
            const d = ui.drag; if (!d) return;
            const w = toWorld(pt.x, pt.y);
            let { x, y, w: bw, h: bh } = d.orig;
            const dx = w.x - d.start.x, dy = w.y - d.start.y;
            if (d.hx) bw += dx; else { x += dx; bw -= dx; }
            if (d.hy) bh += dy; else { y += dy; bh -= dy; }
            if (e.shiftKey) { const k = Math.max(bw / d.orig.w, bh / d.orig.h); bw = d.orig.w * k; bh = d.orig.h * k; }
            if (bw < 1) { x += bw - 1; bw = 1; }
            if (bh < 1) { y += bh - 1; bh = 1; }
            d.box = { x: Math.round(x), y: Math.round(y), w: Math.round(bw), h: Math.round(bh) };
          },
          up: () => {
            const d = ui.drag; ui.drag = null;
            if (!d) return;
            const bx = d.box;
            host.act('set_props', { x: bx.x, y: bx.y, w: bx.w, h: bx.h });
          },
        });
      }
    }
    sizeBadge(p, (a.x + z.x) / 2 - 30, z.y, b.w, b.h);
  }

  function drawPenPreview(p) {
    const pts = ui.pen.points;
    if (!pts.length) return;
    const c = p.ctx;
    c.save();
    c.translate(CX0, CY0); c.scale(state.view.zoom, state.view.zoom); c.translate(-state.view.x, -state.view.y);
    const m = toWorld(p.mouse.x, p.mouse.y);
    tracePath(c, ui.pen.dragging ? pts : [...pts, { x: m.x, y: m.y }], false);
    c.strokeStyle = BLUE; c.lineWidth = 1.5 / state.view.zoom; c.stroke();
    c.restore();
    pts.forEach((pt, i) => {
      const s = toScreen(pt.x, pt.y);
      if (pt.hx || pt.hy) {
        const h1 = toScreen(pt.x + pt.hx, pt.y + pt.hy), h0 = toScreen(pt.x - pt.hx, pt.y - pt.hy);
        p.line(h0.x, h0.y, h1.x, h1.y, BLUE);
        p.circle(h1.x, h1.y, 3, '#fff', BLUE); p.circle(h0.x, h0.y, 3, '#fff', BLUE);
      }
      p.rect(s.x - 3.5, s.y - 3.5, 7, 7, i === 0 ? BLUE : '#fff');
      p.box(s.x - 3.5, s.y - 3.5, 7, 7, BLUE);
    });
  }

  // ------------------------------------------------------ canvas pointer
  function selectFromCanvas(n, shift) {
    if (shift) host.act('select', { layers: state.sel.includes(n.id) ? state.sel.filter(i => i !== n.id) : [...state.sel, n.id] });
    else if (!state.sel.includes(n.id)) host.act('select', { layers: [n.id] });
  }
  function startMove(pt) {
    const nodes = state.sel.map(N).filter(Boolean);
    if (!nodes.length || nodes.some(n => ancestors(n).some(a => a.autoLayout))) { ui.drag = null; return; }
    ui.drag = { kind: 'move', sx: pt.x, sy: pt.y, dx: 0, dy: 0 };
  }
  function canvasDown(pt, e) {
    const w = toWorld(pt.x, pt.y);
    if (state.tool === 'hand' || e.button === 1) { ui.drag = { kind: 'pan', sx: pt.x, sy: pt.y, vx: state.view.x, vy: state.view.y }; return; }
    if (state.tool === 'move') {
      const n = pick(w.x, w.y);
      if (n) { selectFromCanvas(n, e.shiftKey); startMove(pt); }
      else {
        if (!e.shiftKey && state.sel.length) host.act('select', { layers: [] });
        ui.drag = { kind: 'marquee', sx0: pt.x, sy0: pt.y, sx1: pt.x, sy1: pt.y };
      }
      return;
    }
    if (['frame', 'rectangle', 'ellipse'].includes(state.tool)) {
      const s = snap(w);
      ui.drag = { kind: 'create', type: state.tool, x0: s.x, y0: s.y, x1: s.x, y1: s.y };
      return;
    }
    if (state.tool === 'text') {
      const s = snap(w);
      ui.textAt = s;
      host.beginEdit({
        id: 'text:new', text: '',
        onCommit: (t) => { const at = ui.textAt; ui.textAt = null; if (t.trim()) host.act('add_text', { x: at.x, y: at.y, text: t, size: 16 }); else host.act('select_tool', { tool: 'move' }); },
        onCancel: () => { ui.textAt = null; },
      });
      return;
    }
    if (state.tool === 'pen') {
      ui.pen ||= { points: [] };
      const pts = ui.pen.points;
      if (pts.length >= 2) {
        const f = toScreen(pts[0].x, pts[0].y);
        if (Math.hypot(f.x - pt.x, f.y - pt.y) < 8) { finishPen(true); return; }
      }
      const s = snap(w);
      pts.push({ x: s.x, y: s.y, hx: 0, hy: 0 });
      ui.pen.dragging = true;
    }
  }
  function canvasMove(pt, e) {
    const d = ui.drag;
    if (ui.pen?.dragging) {
      const pts = ui.pen.points, last = pts[pts.length - 1], w = toWorld(pt.x, pt.y);
      if (Math.hypot(w.x - last.x, w.y - last.y) * state.view.zoom > 4) { last.hx = Math.round(w.x - last.x); last.hy = Math.round(w.y - last.y); }
      return;
    }
    if (!d) return;
    if (d.kind === 'pan') { state.view.x = d.vx - (pt.x - d.sx) / state.view.zoom; state.view.y = d.vy - (pt.y - d.sy) / state.view.zoom; }
    else if (d.kind === 'move') {
      d.dx = Math.round((pt.x - d.sx) / state.view.zoom); d.dy = Math.round((pt.y - d.sy) / state.view.zoom);
      if (e.shiftKey) { if (Math.abs(d.dx) > Math.abs(d.dy)) d.dy = 0; else d.dx = 0; }
    } else if (d.kind === 'create') { const s = snap(toWorld(pt.x, pt.y)); d.x1 = s.x; d.y1 = s.y; if (e.shiftKey) { const k = Math.max(Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); d.x1 = d.x0 + Math.sign(d.x1 - d.x0 || 1) * k; d.y1 = d.y0 + Math.sign(d.y1 - d.y0 || 1) * k; } }
    else if (d.kind === 'marquee') { d.sx1 = pt.x; d.sy1 = pt.y; }
  }
  function canvasUp() {
    if (ui.pen?.dragging) { ui.pen.dragging = false; return; }
    const d = ui.drag;
    ui.drag = null;
    if (!d) return;
    if (d.kind === 'move' && (d.dx || d.dy)) host.act('move', { dx: d.dx, dy: d.dy });
    else if (d.kind === 'create') {
      let x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      if (w < 3 && h < 3) { w = d.type === 'frame' ? 360 : 100; h = d.type === 'frame' ? 480 : 100; }
      host.act('create', { type: d.type, x, y, w, h });
    } else if (d.kind === 'marquee') {
      const a = toWorld(Math.min(d.sx0, d.sx1), Math.min(d.sy0, d.sy1)), b = toWorld(Math.max(d.sx0, d.sx1), Math.max(d.sy0, d.sy1));
      if (b.x - a.x < 2 && b.y - a.y < 2) return;
      // Inside a frame, the marquee picks the frame's children (as in Figma).
      const pool = [];
      for (const id of state.order) {
        const n = N(id);
        if (n.type === 'frame' && n.x <= a.x && n.y <= a.y && n.x + n.w >= b.x && n.y + n.h >= b.y) pool.push(...kids(n));
        else pool.push(n);
      }
      const hits = pool.filter(n => n.x >= a.x && n.y >= a.y && n.x + n.w <= b.x && n.y + n.h <= b.y).map(n => n.id);
      if (hits.length) host.act('select', { layers: hits });
    }
  }
  function canvasDbl(pt) {
    if (state.tool !== 'move') return;
    const w = toWorld(pt.x, pt.y);
    const leaf = pick(w.x, w.y, true);
    if (!leaf) return;
    if (leaf.type === 'text' && state.sel.includes(leaf.id)) { editText(leaf); return; }
    host.act('select', { layers: [leaf.id] });
    if (leaf.type === 'text') editText(leaf);
  }
  function editText(n) {
    host.beginEdit({ id: 'text:' + n.id, text: n.text, onCommit: (t) => { if (t !== n.text) host.act('set_props', { text: t }); } });
  }
  function finishPen(closed) {
    const pts = ui.pen?.points || [];
    ui.pen = null;
    if (pts.length >= 2) host.act('draw_path', { points: pts.map(p => [p.x, p.y, p.hx, p.hy]), closed });
  }
  const snap = w => ({ x: Math.round(w.x), y: Math.round(w.y) });

  // ---------------------------------------------------------- left panel
  function drawLayers(p) {
    p.rect(0, TOOLBAR_H, LEFT_W, H - TOOLBAR_H, '#fff');
    p.line(LEFT_W - 0.5, TOOLBAR_H, LEFT_W - 0.5, H, '#e6e6e6');
    p.text('Layers', 16, TOOLBAR_H + 22, { size: 11, color: '#1e1e1e', weight: 600 });
    p.text('Assets', 72, TOOLBAR_H + 22, { size: 11, color: '#8a8a8a' });
    p.line(0, TOOLBAR_H + 40.5, LEFT_W, TOOLBAR_H + 40.5, '#eee');
    p.text('Pages', 16, TOOLBAR_H + 58, { size: 11, color: '#1e1e1e', weight: 600 });
    p.rrect(8, TOOLBAR_H + 68, LEFT_W - 16, 26, 4, '#f2f2f2');
    p.text('Page 1', 24, TOOLBAR_H + 81, { size: 11, color: '#1e1e1e' });
    p.line(0, TOOLBAR_H + 104.5, LEFT_W, TOOLBAR_H + 104.5, '#eee');
    let y = TOOLBAR_H + 112;
    p.pushClip(0, y, LEFT_W, H - y);
    const rows = [];
    const walk = (ids, depth) => { for (let i = ids.length - 1; i >= 0; i--) { const n = N(ids[i]); if (!n) continue; rows.push([n, depth]); walk(n.children || [], depth + 1); } };
    walk(state.order, 0);
    for (const [n, depth] of rows) {
      const sel = state.sel.includes(n.id);
      const inSel = !sel && ancestors(n).some(a => state.sel.includes(a.id));
      if (sel) p.rect(0, y, LEFT_W, 28, '#daebf7');
      else if (inSel) p.rect(0, y, LEFT_W, 28, '#eef6fc');
      else if (p.hover(0, y, LEFT_W, 28)) p.rect(0, y, LEFT_W, 28, '#f5f5f5');
      const x = 14 + depth * 16;
      if (n.children?.length) p.text('⌄', x - 10, y + 13, { size: 10, color: '#999' });
      const col = n.type === 'component' || n.type === 'set' ? PURPLE : '#555';
      p.text(TYPE_ICON[n.type], x + 4, y + 14, { size: n.type === 'text' ? 11 : 12, color: col, align: 'center', weight: n.type === 'frame' || n.type === 'text' ? 600 : 400 });
      p.text(n.name, x + 18, y + 14, { size: 11, color: n.type === 'component' || n.type === 'set' ? PURPLE : '#1e1e1e', weight: depth === 0 && n.type !== 'text' ? 600 : 400, max: LEFT_W - x - 46 });
      if (n.opacity < 1) p.text(Math.round(n.opacity * 100) + '%', LEFT_W - 12, y + 14, { size: 10, color: '#999', align: 'right' });
      p.hit(0, y, LEFT_W, 28, { cursor: 'pointer', down: (pt, e) => host.act('select', { layers: e.shiftKey ? [...new Set([...state.sel, n.id])] : [n.id] }), dbl: () => renameLayer(n, x + 18, y) });
      y += 28;
    }
    if (host.edit?.id === 'rename') {
      const ed = host.edit;
      p.rect(ed.x, ed.y + 3, LEFT_W - ed.x - 8, 22, '#fff');
      p.box(ed.x, ed.y + 3, LEFT_W - ed.x - 8, 22, BLUE);
      p.text(ed.text, ed.x + 4, ed.y + 14, { size: 11 });
    }
    p.popClip();
  }
  function renameLayer(n, x, y) {
    host.beginEdit({ id: 'rename', text: n.name, x, y, selectAll: true, onCommit: (t) => { if (t.trim() && t !== n.name) { host.act('select', { layers: [n.id] }); host.act('set_props', { name: t.trim() }); } } });
  }

  // --------------------------------------------------------- right panel
  function drawRight(p) {
    const x0 = CX1;
    p.rect(x0, TOOLBAR_H, RIGHT_W, H - TOOLBAR_H, '#fff');
    p.line(x0 + 0.5, TOOLBAR_H, x0 + 0.5, H, '#e6e6e6');
    ['design', 'prototype'].forEach((t, i) => {
      const tx = x0 + 14 + i * 64;
      p.text(t[0].toUpperCase() + t.slice(1), tx, TOOLBAR_H + 22, { size: 11, color: state.panel === t ? '#1e1e1e' : '#8a8a8a', weight: state.panel === t ? 600 : 400 });
      p.hit(tx - 6, TOOLBAR_H + 6, 60, 32, { cursor: 'pointer', down: () => host.act('panel', { tab: t }) });
    });
    p.line(x0, TOOLBAR_H + 40.5, W, TOOLBAR_H + 40.5, '#eee');
    const nodes = state.sel.map(N).filter(Boolean);
    let y = TOOLBAR_H + 48;
    if (state.panel === 'prototype') { drawPrototypePanel(p, x0, y, nodes); return; }
    if (!nodes.length) {
      p.text('Page', x0 + 14, y + 14, { size: 11, weight: 600, color: '#1e1e1e' });
      p.rrect(x0 + 14, y + 28, 18, 18, 3, '#e5e5e5', '#ccc');
      p.text('E5E5E5', x0 + 40, y + 37, { size: 11, color: '#333' });
      p.text('Select a layer to edit its properties.', x0 + 14, y + 74, { size: 11, color: '#8a8a8a' });
      return;
    }
    const n = nodes[0];
    // alignment row
    const aligns = [['left', '⫷'], ['hcenter', '⫿'], ['right', '⫸'], ['top', '⊤'], ['vcenter', '⊝'], ['bottom', '⊥']];
    aligns.forEach(([how, icon], i) => {
      const bx = x0 + 10 + i * 40;
      p.button(bx, y, 34, 26, icon, () => host.act('align', { how }), { size: 14, theme: PANEL_BTN });
      if (p.hover(bx, y, 34, 26)) drawTip(p, bx + 17, y + 30, 'Align ' + { left: 'left', hcenter: 'horizontal centers', right: 'right', top: 'top', vcenter: 'vertical centers', bottom: 'bottom' }[how]);
    });
    y += 36;
    p.line(x0, y + 0.5, W, y + 0.5, '#eee');
    y += 8;
    const label = nodes.length > 1 ? `${nodes.length} layers` : `${{ rect: 'Rectangle', ellipse: 'Ellipse', frame: 'Frame', text: 'Text', path: 'Vector', group: 'Group', component: 'Component', set: 'Component set' }[n.type]}`;
    p.text(label, x0 + 14, y + 10, { size: 11, weight: 600, color: n.type === 'component' || n.type === 'set' ? PURPLE : '#1e1e1e' });
    if (nodes.length > 1) p.button(W - 80, y, 66, 22, 'Group ⌘G', () => host.act('group', {}), { size: 10, theme: PANEL_BTN, border: '#e2e2e2' });
    else if (n.type === 'group') p.button(W - 80, y, 66, 22, 'Ungroup', () => host.act('ungroup', {}), { size: 10, theme: PANEL_BTN, border: '#e2e2e2' });
    y += 22;
    if (nodes.length === 1) {
      const num = (id, lbl, val, apply) => (fx, fy, fw) => p.field(id, fx, fy, fw, 24, Math.round(val * 10) / 10, (t) => apply(Number(t)), { prefix: lbl, numeric: true, theme: PANEL_FIELD });
      num('f-x', 'X', n.x, v => host.act('set_props', { x: v }))(x0 + 14, y, 110);
      num('f-y', 'Y', n.y, v => host.act('set_props', { y: v }))(x0 + 134, y, 110);
      y += 30;
      if (n.type !== 'text') {
        num('f-w', 'W', n.w, v => host.act('set_props', { w: v }))(x0 + 14, y, 110);
        num('f-h', 'H', n.h, v => host.act('set_props', { h: v }))(x0 + 134, y, 110);
        y += 30;
      }
      num('f-r', '⟲', n.rot || 0, v => host.act('set_props', { rotation: v }))(x0 + 14, y, 110);
      if (['rect', 'frame', 'component'].includes(n.type)) num('f-rad', '◜', n.radius || 0, v => host.act('set_props', { radius: v }))(x0 + 134, y, 110);
      y += 34;
    }
    p.line(x0, y + 0.5, W, y + 0.5, '#eee');
    y += 8;
    // Auto layout / resizing / constraints
    if (nodes.length === 1 && CONTAINERS.has(n.type)) {
      p.text('Auto layout', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
      if (!n.autoLayout) p.button(W - 40, y, 26, 22, '+', () => host.act('auto_layout', {}), { theme: PANEL_BTN, size: 15 });
      else {
        p.button(W - 40, y, 26, 22, '−', () => host.act('auto_layout', { remove: true }), { theme: PANEL_BTN, size: 15 });
        y += 26;
        p.button(x0 + 14, y, 30, 24, '↓', () => host.act('auto_layout', { direction: 'vertical', gap: n.autoLayout.gap, padding: n.autoLayout.pad }), { theme: PANEL_BTN, active: n.autoLayout.dir === 'vertical' });
        p.button(x0 + 46, y, 30, 24, '→', () => host.act('auto_layout', { direction: 'horizontal', gap: n.autoLayout.gap, padding: n.autoLayout.pad }), { theme: PANEL_BTN, active: n.autoLayout.dir === 'horizontal' });
        p.field('al-gap', x0 + 84, y, 76, 24, n.autoLayout.gap, t => host.act('auto_layout', { direction: n.autoLayout.dir, gap: Number(t), padding: n.autoLayout.pad }), { prefix: 'Gap', numeric: true, theme: PANEL_FIELD });
        p.field('al-pad', x0 + 166, y, 80, 24, n.autoLayout.pad, t => host.act('auto_layout', { direction: n.autoLayout.dir, gap: n.autoLayout.gap, padding: Number(t) }), { prefix: 'Pad', numeric: true, theme: PANEL_FIELD });
      }
      y += 32;
      p.line(x0, y + 0.5, W, y + 0.5, '#eee');
      y += 8;
    } else if (nodes.length > 1) {
      p.text('Auto layout', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
      p.button(W - 40, y, 26, 22, '+', () => host.act('auto_layout', {}), { theme: PANEL_BTN, size: 15 });
      y += 32;
    }
    const parent = n.parent && N(n.parent);
    if (nodes.length === 1 && parent && CONTAINERS.has(parent.type)) {
      if (parent.autoLayout) {
        p.text('Resizing', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
        y += 20;
        p.button(x0 + 14, y, 110, 24, n.sizing === 'fill' ? 'Fill container ⌄' : 'Fixed width ⌄', (pt) => host.openMenu(pt.x, pt.y, [
          { label: 'Fixed width', value: 'fixed', checked: n.sizing !== 'fill' }, { label: 'Fill container', value: 'fill', checked: n.sizing === 'fill' },
        ], v => host.act('set_resizing', { mode: v })), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
        y += 32;
      } else {
        p.text('Constraints', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
        y += 20;
        const H_LABEL = { left: 'Left', right: 'Right', leftright: 'Left & right', center: 'Center', scale: 'Scale' };
        const V_LABEL = { left: 'Top', right: 'Bottom', leftright: 'Top & bottom', center: 'Center', scale: 'Scale' };
        p.button(x0 + 14, y, 110, 24, '↔ ' + H_LABEL[n.constraints.h] + ' ⌄', (pt) => host.openMenu(pt.x, pt.y,
          Object.entries(H_LABEL).map(([v, l]) => ({ label: l, value: v, checked: n.constraints.h === v })), v => host.act('set_constraints', { horizontal: v })), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
        p.button(x0 + 134, y, 110, 24, '↕ ' + V_LABEL[n.constraints.v] + ' ⌄', (pt) => host.openMenu(pt.x, pt.y,
          Object.entries(V_LABEL).map(([v, l]) => ({ label: l, value: v === 'left' ? 'top' : v === 'right' ? 'bottom' : v === 'leftright' ? 'topbottom' : v, checked: n.constraints.v === v })), v => host.act('set_constraints', { vertical: v })), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
        y += 32;
      }
      p.line(x0, y + 0.5, W, y + 0.5, '#eee');
      y += 8;
    }
    // Component / variants
    if (nodes.length === 1 && (n.type === 'component' || n.type === 'set')) {
      p.button(x0 + 14, y, RIGHT_W - 28, 26, '+ Add variant', () => host.act('add_variant', {}), { theme: { ...PANEL_BTN, text: PURPLE }, border: '#e3d5ff', size: 11 });
      y += 34;
    }
    // Layer opacity
    p.text('Layer', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
    y += 20;
    p.field('f-op', x0 + 14, y, 110, 24, Math.round((n.opacity ?? 1) * 100) + '%', t => host.act('set_opacity', { percent: Number(String(t).replace('%', '')) }), { prefix: '◐', theme: PANEL_FIELD });
    y += 32;
    // Text
    if (nodes.length === 1 && n.type === 'text') {
      p.line(x0, y + 0.5, W, y + 0.5, '#eee');
      y += 8;
      p.text('Text', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
      y += 20;
      p.field('f-fs', x0 + 14, y, 110, 24, n.fontSize, t => host.act('set_props', { font_size: Number(t) }), { prefix: 'Size', numeric: true, theme: PANEL_FIELD });
      p.button(x0 + 134, y, 110, 24, n.fontWeight >= 600 ? 'Bold ⌄' : 'Regular ⌄', (pt) => host.openMenu(pt.x, pt.y, [{ label: 'Regular', value: 400 }, { label: 'Bold', value: 700 }], v => host.act('set_props', { font_weight: v })), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
      y += 32;
    }
    // Fill
    if (!(nodes.length === 1 && (n.type === 'group' || n.type === 'set'))) {
      p.line(x0, y + 0.5, W, y + 0.5, '#eee');
      y += 8;
      p.text(n.type === 'text' ? 'Fill (text color)' : 'Fill', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
      y += 20;
      const fill = n.fillType === 'image' ? 'Image' : (n.fill || '').replace('#', '').toUpperCase().slice(0, 6);
      p.rrect(x0 + 14, y + 3, 18, 18, 3, n.fillType === 'image' ? '#8fb3c9' : n.fill || '#fff', '#ccc');
      p.field('f-fill', x0 + 38, y, 100, 24, fill, t => host.act('set_fill', { color: t.trim().toLowerCase() === 'image' ? 'image' : t }), { theme: PANEL_FIELD });
      p.button(x0 + 146, y, 98, 24, '🖼 Image', () => host.act('set_fill', { color: 'image' }), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
      y += 30;
      SWATCHES.forEach((s, i) => {
        const sx = x0 + 14 + (i % 6) * 38, sy = y + Math.floor(i / 6) * 26;
        p.rrect(sx, sy, 30, 20, 3, s, '#d6d6d6');
        p.hit(sx, sy, 30, 20, { cursor: 'pointer', down: () => host.act('set_fill', { color: s }) });
      });
      y += 56;
    }
    if (nodes.length === 1 && n.type === 'path') {
      p.text('Stroke', x0 + 14, y + 10, { size: 11, weight: 600, color: '#1e1e1e' });
      y += 20;
      p.field('f-sw', x0 + 14, y, 110, 24, n.strokeWidth || 2, t => host.act('set_stroke', { width: Number(t) }), { prefix: 'Weight', numeric: true, theme: PANEL_FIELD });
      p.field('f-sc', x0 + 134, y, 110, 24, (n.stroke || '#1e1e1e').replace('#', '').toUpperCase(), t => host.act('set_stroke', { color: t }), { prefix: '■', theme: PANEL_FIELD });
    }
  }

  function drawPrototypePanel(p, x0, y, nodes) {
    const n = nodes[0];
    if (!n || !CONTAINERS.has(n.type)) {
      p.text('Select a frame or a component variant', x0 + 14, y + 14, { size: 11, color: '#8a8a8a' });
      p.text('to add prototype interactions.', x0 + 14, y + 32, { size: 11, color: '#8a8a8a' });
      return;
    }
    p.text('Interactions', x0 + 14, y + 12, { size: 11, weight: 600, color: '#1e1e1e' });
    const targets = Object.values(state.nodes).filter(t => CONTAINERS.has(t.type) && t.id !== n.id);
    p.button(W - 40, y, 26, 22, '+', (pt) => {
      if (!targets.length) { host.toast('Create another frame or variant to navigate to.'); return; }
      host.openMenu(pt.x - 150, pt.y + 12, targets.map(t => ({ label: 'Navigate to ' + t.name, value: t.id })), id => host.act('add_interaction', { trigger: 'click', target: id, animation: 'instant' }), 230);
    }, { theme: PANEL_BTN, size: 15 });
    y += 30;
    if (!n.interactions.length) p.text('No interactions yet. Click + to add one.', x0 + 14, y + 10, { size: 11, color: '#8a8a8a' });
    for (const it of n.interactions) {
      const t = N(it.target);
      p.rrect(x0 + 10, y, RIGHT_W - 20, 118, 5, '#f7f7f7', '#e6e6e6');
      const row = (ly, lbl, val, items, apply) => {
        p.text(lbl, x0 + 20, ly + 12, { size: 11, color: '#6b6b6b' });
        p.button(x0 + 96, ly, RIGHT_W - 116, 24, val + '  ⌄', (pt) => host.openMenu(pt.x, pt.y, items, apply, 200), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
      };
      const upd = (patch) => host.act('add_interaction', { trigger: it.trigger, delay: it.delay, target: it.target, animation: it.animation, ...patch });
      row(y + 6, 'Trigger', it.trigger === 'click' ? 'On click' : `After delay ${it.delay}ms`, [{ label: 'On click', value: 'click' }, { label: 'After delay (800ms)', value: 'after_delay' }], v => upd({ trigger: v, replace: it.trigger }));
      row(y + 34, it.action === 'change_to' ? 'Change to' : 'Navigate to', t ? t.name : '—', targets.map(o => ({ label: o.name, value: o.id })), v => upd({ target: v }));
      row(y + 62, 'Animation', { instant: 'Instant', dissolve: 'Dissolve', smart_animate: 'Smart animate' }[it.animation], [
        { label: 'Instant', value: 'instant' }, { label: 'Dissolve', value: 'dissolve' }, { label: 'Smart animate', value: 'smart_animate' },
      ], v => upd({ animation: v }));
      if (it.trigger === 'after_delay') p.field('delay-' + it.trigger, x0 + 96, y + 90, 90, 22, it.delay, v => upd({ delay: Number(v) }), { prefix: 'ms', numeric: true, theme: PANEL_FIELD });
      y += 126;
    }
    if (n.interactions.length) p.button(x0 + 14, y, 140, 24, 'Remove interactions', () => host.act('remove_interactions', {}), { theme: PANEL_BTN, border: '#e2e2e2', size: 11 });
  }

  // ----------------------------------------------------------- preview
  function drawPreview(p) {
    const pv = ui.preview;
    const now = performance.now();
    const cur = N(pv.current);
    if (!cur) { ui.preview = null; return; }
    p.rect(0, 0, W, H, '#1e1e1e');
    p.text('Prototype preview', 20, 24, { size: 12, color: '#ccc' });
    p.button(W - 90, 10, 76, 28, 'Close ✕', () => host.act('preview', { on: false }), { theme: DARK, size: 11 });
    const delay = cur.interactions.find(i => i.trigger === 'after_delay');
    const DUR = 400;
    if (delay && !pv.from && now - pv.lastSwitch > delay.delay) {
      pv.from = pv.current; pv.current = delay.target; pv.anim = delay.animation; pv.lastSwitch = now; pv.count++;
    }
    let t = 1;
    if (pv.from) { t = Math.min(1, (now - pv.lastSwitch) / DUR); if (t >= 1) { pv.from = null; pv.lastSwitch = now; } }
    const shown = N(pv.current);
    const scale = Math.min((W - 120) / shown.w, (H - 120) / shown.h, 2);
    const ox = (W - shown.w * scale) / 2, oy = (H - shown.h * scale) / 2 + 10;
    const c = p.ctx;
    c.save();
    c.beginPath(); c.rect(ox, oy, shown.w * scale, shown.h * scale); c.clip();
    c.translate(ox, oy); c.scale(scale, scale); c.translate(-shown.x, -shown.y);
    const from = pv.from && N(pv.from);
    if (from && pv.anim === 'smart_animate') drawSmart(p, from, shown, easeInOut(t));
    else if (from && pv.anim === 'dissolve') {
      c.save(); c.translate(shown.x - from.x, shown.y - from.y); c.globalAlpha = 1 - t; drawNode(p, from, 1, null); c.restore();
      c.globalAlpha = t; drawNode(p, shown, 1, null);
    } else drawNode(p, shown, 1, null);
    c.restore();
    const ints = shown.interactions.filter(i => i.trigger === 'click');
    if (ints.length) p.hit(ox, oy, shown.w * scale, shown.h * scale, { cursor: 'pointer', down: () => { pv.from = pv.current; pv.current = ints[0].target; pv.anim = ints[0].animation; pv.lastSwitch = performance.now(); } });
    p.hit(0, 0, W, H, { down: () => {} });
    p.button(W - 90, 10, 76, 28, 'Close ✕', () => host.act('preview', { on: false }), { theme: DARK, size: 11 });
    if (!shown.interactions.length) p.text('This frame has no interactions. Add them in the Prototype tab.', W / 2, H - 30, { size: 12, color: '#aaa', align: 'center' });
  }
  const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  function drawSmart(p, a, b, t) {
    const c = p.ctx;
    const mapA = new Map(descendants(a).map(n => [n.name, n]));
    p.rrect(b.x, b.y, b.w, b.h, b.radius || 0.001, b.fill);
    for (const nb of descendants(b)) {
      if (nb.type === 'group') continue;
      const na = mapA.get(nb.name);
      if (!na) { c.save(); c.globalAlpha = t; drawNode(p, { ...nb, children: [] }, 1, null); c.restore(); continue; }
      const lerp = (u, v) => u + (v - u) * t;
      const ax = na.x - a.x + b.x, ay = na.y - a.y + b.y;
      const mid = { ...nb, children: [], x: lerp(ax, nb.x), y: lerp(ay, nb.y), w: lerp(na.w, nb.w), h: lerp(na.h, nb.h), rot: lerp(na.rot || 0, nb.rot || 0), opacity: lerp(na.opacity, nb.opacity) };
      if (nb.type === 'path') mid.points = nb.points;
      drawNode(p, mid, 1, null);
    }
  }

  // -------------------------------------------------------------- keys
  function onKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ui.preview) { if (e.key === 'Escape') host.act('preview', { on: false }); return true; }
    if (ui.pen) {
      if (e.key === 'Enter' || e.key === 'Escape') { finishPen(false); return true; }
      if (e.key === 'Backspace') { ui.pen.points.pop(); if (!ui.pen.points.length) ui.pen = null; return true; }
    }
    if (mod && e.altKey && k === 'k') { host.act('create_component', {}); return true; }
    if (mod && e.shiftKey && k === 'g') { host.act('ungroup', {}); return true; }
    if (mod && k === 'g') { host.act('group', {}); return true; }
    if (mod && k === 'd') { host.act('duplicate', {}); return true; }
    if (mod && k === 'a') { host.act('select', { layers: [...state.order] }); return true; }
    if (mod && (k === '=' || k === '+')) { zoomBy(1.25); return true; }
    if (mod && k === '-') { zoomBy(0.8); return true; }
    if (mod && k === ']') { host.act('arrange', { to: e.shiftKey ? 'front' : 'forward' }); return true; }
    if (mod && k === '[') { host.act('arrange', { to: e.shiftKey ? 'back' : 'backward' }); return true; }
    if (mod) return false;
    if (e.shiftKey && k === 'a') { host.act('auto_layout', {}); return true; }
    if (e.shiftKey && e.key === '!') { zoomBy('fit'); return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (state.sel.length) host.act('delete', {}); return true; }
    if (e.key === 'Escape') { if (state.sel.length) { const n = N(state.sel[0]); host.act('select', { layers: n?.parent ? [n.parent] : [] }); } return true; }
    if (e.key === 'Enter') { const n = N(state.sel[0]); if (n?.type === 'text') editText(n); else if (n?.children?.length) host.act('select', { layers: [...n.children] }); return true; }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[k] && state.sel.length) { const s = e.shiftKey ? 10 : 1; host.act('move', { dx: arrows[k][0] * s, dy: arrows[k][1] * s }); return true; }
    const tool = TOOLS.find(t => t[3].toLowerCase() === k);
    if (tool) { host.act('select_tool', { tool: tool[0] }); return true; }
    return false;
  }

  // ------------------------------------------------------------- describe
  function describe() {
    const lines = [`Figma design file "${task.book || task.title}". Tool: ${state.tool}. Right panel tab: ${state.panel}. Zoom ${Math.round(state.view.zoom * 100)}%.`];
    lines.push('Layers (top of list = front):');
    const walk = (ids, d) => {
      for (let i = ids.length - 1; i >= 0; i--) {
        const n = N(ids[i]);
        if (!n) continue;
        const bits = [`#${n.id} ${n.type} "${n.name}"`, `x=${Math.round(n.x)} y=${Math.round(n.y)} w=${Math.round(n.w)} h=${Math.round(n.h)}`];
        if (n.type !== 'group' && n.type !== 'set') bits.push(n.fillType === 'image' ? 'fill=image' : n.fill ? `fill=${n.fill}` : 'no fill');
        if (n.opacity < 1) bits.push(`opacity=${Math.round(n.opacity * 100)}%`);
        if (n.rot) bits.push(`rotation=${Math.round(n.rot)}°`);
        if (n.type === 'text') bits.push(`text="${n.text}" size=${n.fontSize}`);
        if (n.type === 'path') bits.push(`${n.points.length} points${n.points.some(q => q.hx || q.hy) ? ', curved' : ''}${n.closed ? ', closed' : ''}`);
        if (n.autoLayout) bits.push(`auto layout ${n.autoLayout.dir} gap=${n.autoLayout.gap} padding=${n.autoLayout.pad}`);
        if (n.parent && N(n.parent)?.autoLayout && n.sizing === 'fill') bits.push('fill container');
        if (n.parent && CONTAINERS.has(N(n.parent)?.type) && !N(n.parent).autoLayout && (n.constraints.h !== 'left' || n.constraints.v !== 'left')) bits.push(`constraints=${n.constraints.h}/${n.constraints.v}`);
        for (const it of n.interactions) bits.push(`interaction: ${it.trigger}${it.trigger === 'after_delay' ? ' ' + it.delay + 'ms' : ''} → ${N(it.target)?.name} (${it.animation})`);
        if (state.sel.includes(n.id)) bits.push('[SELECTED]');
        lines.push('  '.repeat(d + 1) + bits.join(', '));
        walk(n.children || [], d + 1);
      }
    };
    walk(state.order, 0);
    if (!state.order.length) lines.push('  (empty canvas)');
    lines.push('Canvas coordinates are design units; the visible canvas spans about x ' + Math.round(state.view.x) + '..' + Math.round(state.view.x + (CX1 - CX0) / state.view.zoom) + ', y ' + Math.round(state.view.y) + '..' + Math.round(state.view.y + (H - CY0) / state.view.zoom) + '.');
    return lines.join('\n');
  }

  // Initial document from the task.
  for (const spec of task.setup?.nodes || []) {
    const build = (s, parentId) => {
      const { children, type, ...rest } = s;
      const n = add({ type, ...rest }, parentId);
      if (type === 'text') measureTextNode(n);
      for (const c of children || []) build(c, n.id);
      return n;
    };
    build(spec, null);
  }
  if (task.setup?.view) Object.assign(state.view, task.setup.view);
  layoutAll();
  state.counters = { ...state.counters };

  return {
    kind: 'design',
    state,
    ui,
    actions,
    render,
    onKey,
    describe,
    animating: () => !!ui.preview || !!ui.pen || !!host.edit,
    afterRestore() { ui.drag = null; },
    q: { nodes: () => Object.values(state.nodes), node: N, kids, descendants, ancestors },
  };
}

const PANEL_BTN = { bg: '#fff', hover: '#f0f0f0', active: '#e5f4ff', text: '#1e1e1e', disabled: '#b3b3b3', border: null };
const PANEL_FIELD = { fieldBg: '#fff', fieldBorder: '#e6e6e6', focus: '#0d99ff', text: '#1e1e1e', muted: '#8a8a8a' };
