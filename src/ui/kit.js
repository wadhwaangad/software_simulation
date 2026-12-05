// Immediate-mode canvas painter with hit regions. Apps draw their whole window
// every frame and register interactive regions while drawing; the host routes
// pointer events to the topmost region under the cursor.

export const W = 1200;
export const H = 720;
export const FONT = '"Segoe UI", Inter, system-ui, -apple-system, Roboto, Arial, sans-serif';
export const MONO = 'Consolas, "SF Mono", Menlo, monospace';

export class Painter {
  constructor(ctx, host) {
    this.ctx = ctx;
    this.host = host;
    this.regions = [];
    this.clips = [];
    this.mouse = { x: -1, y: -1 };
  }

  begin() { this.regions = []; this.clips = []; }

  rect(x, y, w, h, fill) {
    if (!fill) return;
    this.ctx.fillStyle = fill;
    this.ctx.fillRect(x, y, w, h);
  }

  box(x, y, w, h, stroke, lw = 1, dash) {
    const c = this.ctx;
    c.save();
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    if (dash) c.setLineDash(dash);
    c.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
    c.restore();
  }

  rrect(x, y, w, h, r, fill, stroke, lw = 1) {
    const c = this.ctx;
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }

  line(x1, y1, x2, y2, color, lw = 1, dash) {
    const c = this.ctx;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = lw;
    if (dash) c.setLineDash(dash);
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.restore();
  }

  circle(x, y, r, fill, stroke, lw = 1) {
    const c = this.ctx;
    c.beginPath();
    c.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }

  font(size = 12, weight = 400, family = FONT, italic = false) {
    return `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
  }

  measure(s, size = 12, weight = 400, family = FONT) {
    this.ctx.font = this.font(size, weight, family);
    return this.ctx.measureText(String(s)).width;
  }

  text(s, x, y, o = {}) {
    const c = this.ctx;
    const { size = 12, color = '#222', weight = 400, align = 'left', baseline = 'middle', max, italic, family = FONT } = o;
    c.font = this.font(size, weight, family, italic);
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = baseline;
    s = String(s ?? '');
    if (max && c.measureText(s).width > max) {
      while (s.length > 1 && c.measureText(s + '…').width > max) s = s.slice(0, -1);
      s += '…';
    }
    c.fillText(s, x, y);
    return c.measureText(s).width;
  }

  hover(x, y, w, h) {
    const m = this.mouse;
    if (!(m.x >= x && m.x < x + w && m.y >= y && m.y < y + h)) return false;
    const cl = this.clips.at(-1);
    return !cl || (m.x >= cl.x && m.x < cl.x + cl.w && m.y >= cl.y && m.y < cl.y + cl.h);
  }

  // handler: function (pointer down) or { down, move, up, dbl, right, wheel, cursor, keepEdit }
  hit(x, y, w, h, handler) {
    const hnd = typeof handler === 'function' ? { down: handler } : handler;
    let r = { x, y, w, h, ...hnd };
    const cl = this.clips.at(-1);
    if (cl) {
      const x0 = Math.max(x, cl.x), y0 = Math.max(y, cl.y);
      const x1 = Math.min(x + w, cl.x + cl.w), y1 = Math.min(y + h, cl.y + cl.h);
      if (x1 <= x0 || y1 <= y0) return r;
      r = { ...r, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    this.regions.push(r);
    return r;
  }

  pushClip(x, y, w, h) {
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    const prev = this.clips.at(-1);
    if (prev) {
      const x0 = Math.max(x, prev.x), y0 = Math.max(y, prev.y);
      w = Math.max(0, Math.min(x + w, prev.x + prev.w) - x0);
      h = Math.max(0, Math.min(y + h, prev.y + prev.h) - y0);
      x = x0; y = y0;
    }
    this.clips.push({ x, y, w, h });
  }

  popClip() { this.ctx.restore(); this.clips.pop(); }

  find(x, y) {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r;
    }
    return null;
  }

  // Generic themed button. theme: { bg, hover, active, text, border, activeText }
  button(x, y, w, h, label, onClick, o = {}) {
    const t = o.theme || LIGHT;
    const hov = !o.disabled && this.hover(x, y, w, h);
    const bg = o.active ? t.active : hov ? t.hover : t.bg;
    this.rrect(x, y, w, h, o.radius ?? 4, bg, o.border ?? t.border);
    const color = o.disabled ? t.disabled : o.active ? (t.activeText || t.text) : t.text;
    if (o.icon && o.stack) {
      this.text(o.icon, x + w / 2, y + h / 2 - 8, { size: o.iconSize || 18, color, align: 'center', family: o.iconFamily });
      this.text(label, x + w / 2, y + h - 11, { size: o.size || 10, color, align: 'center', max: w - 4 });
    } else if (o.icon) {
      this.text(o.icon, x + 8, y + h / 2, { size: o.iconSize || 13, color, family: o.iconFamily });
      this.text(label, x + 26, y + h / 2, { size: o.size || 11, color, weight: o.weight || 400, max: w - 30 });
    } else {
      this.text(label, x + w / 2, y + h / 2 + 0.5, { size: o.size || 11, color, align: 'center', weight: o.weight || 400, max: w - 6, family: o.family });
    }
    if (!o.disabled && onClick) this.hit(x, y, w, h, { down: onClick, cursor: 'pointer', keepEdit: o.keepEdit });
  }

  // Single-line editable field backed by the host edit buffer.
  field(id, x, y, w, h, value, onCommit, o = {}) {
    const ed = this.host.edit;
    const editing = ed && ed.id === id;
    const t = o.theme || LIGHT;
    this.rrect(x, y, w, h, o.radius ?? 3, o.bg ?? t.fieldBg, editing ? (t.focus || '#2f7ee8') : (o.border ?? t.fieldBorder), editing ? 1.5 : 1);
    const text = editing ? ed.text : String(value ?? '');
    const size = o.size || 11;
    const pad = o.pad ?? 6;
    this.pushClip(x + 1, y + 1, w - 2, h - 2);
    if (o.prefix) this.text(o.prefix, x + pad, y + h / 2, { size: size - 1, color: t.muted });
    const tx = x + pad + (o.prefix ? this.measure(o.prefix, size - 1) + 6 : 0);
    let shift = 0;
    if (editing) {
      const caretX = this.measure(text.slice(0, ed.caret), size, 400, o.family);
      shift = Math.max(0, caretX - (w - (tx - x) - pad - 4));
    }
    this.text(text, tx - shift, y + h / 2, { size, color: o.color || t.text, family: o.family, max: editing ? undefined : x + w - tx - pad });
    if (editing && this.host.caretOn()) {
      const cx = tx - shift + this.measure(text.slice(0, ed.caret), size, 400, o.family);
      this.line(cx, y + 4, cx, y + h - 4, o.color || t.text, 1);
    }
    this.popClip();
    if (!o.readonly) {
      this.hit(x, y, w, h, {
        cursor: 'text',
        keepEdit: true,
        down: () => {
          if (editing) return;
          this.host.beginEdit({ id, text: String(value ?? ''), onCommit, numeric: o.numeric, selectAll: true });
        },
      });
    }
  }
}

export const LIGHT = {
  bg: '#ffffff', hover: '#eef1f4', active: '#dfe8f5', text: '#25282c', disabled: '#a7adb4', border: null,
  fieldBg: '#fff', fieldBorder: '#d4d8dd', focus: '#2f7ee8', muted: '#80868d',
};
export const DARK = {
  bg: '#383838', hover: '#454545', active: '#0c8ce9', activeText: '#fff', text: '#e8e8e8', disabled: '#777', border: null,
  fieldBg: '#2c2c2c', fieldBorder: '#4a4a4a', focus: '#0c8ce9', muted: '#9a9a9a',
};

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
export function round(v, d = 0) { const k = 10 ** d; return Math.round(v * k) / k; }
