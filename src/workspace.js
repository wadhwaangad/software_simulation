// The workspace host owns the canvas, routes input to the active app, keeps the
// undo history, and runs every state change through `act()` so that human UI
// interactions and simulated-learner actions are logged identically.

import { Painter, FONT, W, H } from './ui/kit.js';
import { createApp } from './apps/index.js';

function restoreState(app, snapshot) {
  const restored = JSON.parse(snapshot);
  // App actions and query helpers retain the original state object.
  for (const key of Object.keys(app.state)) {
    if (!Object.hasOwn(restored, key)) delete app.state[key];
  }
  Object.assign(app.state, restored);
  app.afterRestore?.();
}

export class Workspace {
  constructor(canvas, { onAction, onChange } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.painter = new Painter(this.ctx, this);
    this.onAction = onAction || (() => {});
    this.onChange = onChange || (() => {});
    this.edit = null;
    this.menu = null;
    this.toastMsg = null;
    this.capture = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = true;
    this.blinkStart = performance.now();
    this.resize();
    this.bind();
    const loop = () => {
      if (this.dirty || this.edit || this.app?.animating?.() || this.toastMsg || this.ghostBusy()) this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.dpr = dpr;
    this.invalidate();
  }

  load(task) {
    this.app?.dispose?.();
    this.task = task;
    this.app = createApp(task, this);
    this.edit = null;
    this.menu = null;
    this.undoStack = [];
    this.redoStack = [];
    this.invalidate();
    this.onChange();
  }

  invalidate() { this.dirty = true; }

  // ------------------------------------------------------------ demo pointer
  // An animated pointer that the scripted example drives, so viewers can see
  // where each action happens. It is drawn over the app but left out of the
  // screenshots the coach receives.
  ghostTo(x, y, ms = 600) {
    const g = (this.ghost ||= { x: W * 0.62, y: H * 0.7, ripples: [], down: false });
    const now = performance.now();
    const cur = this.ghostPos(now);
    g.anim = { from: cur, to: { x, y }, t0: now, ms };
    this.invalidate();
    return new Promise(r => setTimeout(r, ms));
  }
  ghostPress(down) { if (!this.ghost) return; this.ghost.down = down; if (down) this.ghost.ripples.push(performance.now()); this.invalidate(); }
  ghostClick() { this.ghostPress(true); setTimeout(() => this.ghostPress(false), 140); }
  ghostHide() { this.ghost = null; this.invalidate(); }
  ghostPos(now = performance.now()) {
    const g = this.ghost;
    if (!g) return null;
    if (g.anim) {
      const { from, to, t0, ms } = g.anim;
      const t = Math.min(1, (now - t0) / ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      // A slight arc reads as a hand moving rather than a robot sliding.
      const arc = Math.sin(t * Math.PI) * Math.min(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.08);
      g.x = from.x + (to.x - from.x) * e;
      g.y = from.y + (to.y - from.y) * e - arc;
      if (t >= 1) g.anim = null;
    }
    return { x: g.x, y: g.y };
  }
  ghostBusy() {
    const g = this.ghost;
    if (!g) return false;
    const now = performance.now();
    g.ripples = g.ripples.filter(t => now - t < 650);
    return !!g.anim || g.ripples.length > 0 || g.down;
  }
  drawGhost(c) {
    const g = this.ghost;
    if (!g) return;
    const now = performance.now();
    const { x, y } = this.ghostPos(now);
    for (const t0 of g.ripples) {
      const t = (now - t0) / 650;
      if (t >= 1) continue;
      c.beginPath();
      c.arc(x, y, 6 + t * 26, 0, Math.PI * 2);
      c.strokeStyle = `rgba(255, 140, 60, ${0.85 * (1 - t)})`;
      c.lineWidth = 3 * (1 - t) + 1;
      c.stroke();
    }
    c.save();
    c.translate(x, y);
    const k = g.down ? 0.88 : 1;
    c.scale(k, k);
    c.shadowColor = 'rgba(0,0,0,.45)';
    c.shadowBlur = 8;
    c.shadowOffsetY = 2;
    c.beginPath();
    c.moveTo(0, 0); c.lineTo(0, 22); c.lineTo(5.5, 17); c.lineTo(9.5, 26); c.lineTo(13, 24.5); c.lineTo(9, 16); c.lineTo(16, 16);
    c.closePath();
    c.fillStyle = '#ffffff';
    c.fill();
    c.shadowColor = 'transparent';
    c.lineWidth = 1.6;
    c.lineJoin = 'round';
    c.strokeStyle = '#111';
    c.stroke();
    if (g.down) { c.beginPath(); c.arc(0, 0, 5, 0, Math.PI * 2); c.fillStyle = 'rgba(255,140,60,.9)'; c.fill(); }
    c.restore();
  }
  caretOn() { return Math.floor((performance.now() - this.blinkStart) / 530) % 2 === 0; }

  // ---- actions -----------------------------------------------------------
  act(name, args = {}, source = 'ui') {
    const spec = this.app.actions[name];
    if (!spec) {
      const error = `Unknown action "${name}".`;
      this.onAction({ name, args, source, ok: false, error });
      return { ok: false, error };
    }
    const before = JSON.stringify(this.app.state);
    try {
      const result = spec.run(args || {});
      const after = JSON.stringify(this.app.state);
      if (after !== before && !spec.transient) {
        this.undoStack.push(before);
        if (this.undoStack.length > 150) this.undoStack.shift();
        this.redoStack = [];
      }
      if (!spec.quiet) this.onAction({ name, args, source, ok: true });
      this.app.afterChange?.();
      this.invalidate();
      this.onChange();
      return { ok: true, result };
    } catch (err) {
      restoreState(this.app, before);
      const error = err?.message || String(err);
      this.onAction({ name, args, source, ok: false, error });
      if (source === 'ui') this.toast(error);
      this.invalidate();
      return { ok: false, error };
    }
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return this.toast('Nothing to undo');
    this.redoStack.push(JSON.stringify(this.app.state));
    restoreState(this.app, prev);
    this.onAction({ name: 'undo', args: {}, source: 'ui', ok: true });
    this.invalidate();
    this.onChange();
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return this.toast('Nothing to redo');
    this.undoStack.push(JSON.stringify(this.app.state));
    restoreState(this.app, next);
    this.onAction({ name: 'redo', args: {}, source: 'ui', ok: true });
    this.invalidate();
    this.onChange();
  }

  toast(msg) {
    this.toastMsg = { msg, until: performance.now() + 2600 };
    this.invalidate();
  }

  // ---- text editing --------------------------------------------------------
  beginEdit(ed) {
    if (this.edit) this.commitEdit();
    this.edit = { caret: ed.text.length, ...ed };
    if (ed.selectAll) this.edit.replaceOnType = true;
    this.blinkStart = performance.now();
    this.invalidate();
  }

  commitEdit(key, shift) {
    const ed = this.edit;
    if (!ed) return;
    this.edit = null;
    if (ed.numeric && ed.text.trim() !== '' && !Number.isFinite(Number(ed.text))) {
      this.toast('Enter a number');
      this.invalidate();
      return;
    }
    ed.onCommit?.(ed.text, key, shift);
    this.invalidate();
  }

  cancelEdit() {
    const ed = this.edit;
    this.edit = null;
    ed?.onCancel?.();
    this.invalidate();
  }

  insertText(s) {
    const ed = this.edit;
    if (!ed) return;
    if (ed.replaceOnType) { ed.text = ''; ed.caret = 0; ed.replaceOnType = false; }
    ed.text = ed.text.slice(0, ed.caret) + s + ed.text.slice(ed.caret);
    ed.caret += s.length;
    ed.onInput?.(ed.text);
    this.blinkStart = performance.now();
    this.invalidate();
  }

  editKey(e) {
    const ed = this.edit;
    const k = e.key;
    if (k === 'Enter' || k === 'Tab') { this.commitEdit(k, e.shiftKey); return true; }
    if (k === 'Escape') { this.cancelEdit(); return true; }
    if (ed.arrowCommit && /^Arrow/.test(k)) { this.commitEdit(k, e.shiftKey); return true; }
    if (k.length === 1 && !e.ctrlKey && !e.metaKey) { this.insertText(k); return true; }
    const selectedAll = ed.replaceOnType;
    ed.replaceOnType = false;
    if (k === 'Backspace') {
      if (selectedAll) { ed.text = ''; ed.caret = 0; }
      else if (ed.caret > 0) { ed.text = ed.text.slice(0, ed.caret - 1) + ed.text.slice(ed.caret); ed.caret--; }
    } else if (k === 'Delete') {
      ed.text = ed.text.slice(0, ed.caret) + ed.text.slice(ed.caret + 1);
    } else if (k === 'ArrowLeft') ed.caret = Math.max(0, ed.caret - 1);
    else if (k === 'ArrowRight') ed.caret = Math.min(ed.text.length, ed.caret + 1);
    else if (k === 'Home') ed.caret = 0;
    else if (k === 'End') ed.caret = ed.text.length;
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'a') { ed.replaceOnType = true; ed.caret = ed.text.length; }
    else { ed.replaceOnType = selectedAll; return false; }
    ed.onInput?.(ed.text);
    this.blinkStart = performance.now();
    this.invalidate();
    return true;
  }

  // ---- popup menus ---------------------------------------------------------
  // items: [{ label, value, checked, disabled, hint }] or '-' for separators
  openMenu(x, y, items, onPick, width = 190) {
    this.menu = { x, y, items, onPick, width };
    this.invalidate();
  }

  drawMenu(p) {
    const m = this.menu;
    const rowH = 26;
    const h = m.items.reduce((s, it) => s + (it === '-' ? 7 : rowH), 8);
    const x = Math.min(m.x, W - m.width - 4);
    const y = m.y + h > H - 4 ? Math.max(4, m.y - h) : m.y;
    const c = this.ctx;
    c.save();
    c.shadowColor = 'rgba(0,0,0,.22)';
    c.shadowBlur = 16;
    c.shadowOffsetY = 4;
    p.rrect(x, y, m.width, h, 6, '#fff');
    c.restore();
    p.rrect(x, y, m.width, h, 6, null, '#d5d9de');
    p.hit(x, y, m.width, h, { down: () => {} });
    let cy = y + 4;
    for (const it of m.items) {
      if (it === '-') { p.line(x + 8, cy + 3.5, x + m.width - 8, cy + 3.5, '#e4e6ea'); cy += 7; continue; }
      const hov = !it.disabled && p.hover(x + 4, cy, m.width - 8, rowH);
      if (hov) p.rrect(x + 4, cy, m.width - 8, rowH, 4, '#e8f0fd');
      if (it.checked) p.text('✓', x + 12, cy + rowH / 2, { size: 12, color: '#1a63d1' });
      p.text(it.label, x + 30, cy + rowH / 2, { size: 12, color: it.disabled ? '#a7adb4' : '#25282c', max: m.width - 40 });
      if (it.hint) p.text(it.hint, x + m.width - 12, cy + rowH / 2, { size: 11, color: '#8a9096', align: 'right' });
      if (!it.disabled) {
        p.hit(x + 4, cy, m.width - 8, rowH, {
          cursor: 'pointer',
          down: () => { const pick = m.onPick; this.menu = null; pick(it.value ?? it.label, it); this.invalidate(); },
        });
      }
      cy += rowH;
    }
  }

  // ---- render --------------------------------------------------------------
  render({ capture = false } = {}) {
    this.dirty = false;
    const c = this.ctx;
    const p = this.painter;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    p.begin();
    if (this.app) this.app.render(p);
    if (this.menu) this.drawMenu(p);
    if (this.toastMsg) {
      if (performance.now() > this.toastMsg.until) this.toastMsg = null;
      else {
        const msg = this.toastMsg.msg;
        const w = Math.min(W - 80, p.measure(msg, 13) + 36);
        const x = (W - w) / 2, y = H - 64;
        p.rrect(x, y, w, 34, 8, 'rgba(28,30,34,.92)');
        p.text(msg, W / 2, y + 17, { size: 13, color: '#fff', align: 'center', max: w - 24 });
      }
    }
    if (!capture && this.ghost) this.drawGhost(c);
  }

  // Downscaled JPEG of the whole application window, as the coach sees it.
  screenshot(width = W, quality = 0.82) {
    this.render({ capture: true });
    const out = document.createElement('canvas');
    out.width = width;
    out.height = Math.round(width * H / W);
    const oc = out.getContext('2d');
    oc.imageSmoothingQuality = 'high';
    oc.drawImage(this.canvas, 0, 0, out.width, out.height);
    if (this.ghost) this.invalidate();
    return out.toDataURL('image/jpeg', quality);
  }

  // ---- input binding ---------------------------------------------------------
  point(e) {
    const b = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - b.left) * W / b.width, y: (e.clientY - b.top) * H / b.height };
  }

  bind() {
    const cv = this.canvas;
    cv.tabIndex = 0;
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      cv.focus();
      const p = this.point(e);
      this.painter.mouse = p;
      const r = this.painter.find(p.x, p.y);
      if (this.menu && !this.menuContains(p)) { this.menu = null; this.invalidate(); return; }
      if (this.edit && !(r && r.keepEdit)) this.commitEdit();
      if (!r) { this.app?.blankDown?.(p, e); this.invalidate(); return; }
      if (e.button === 2) { r.right?.(p, e); this.invalidate(); return; }
      if (r.down) {
        r.down(p, e);
        this.capture = r;
        cv.setPointerCapture(e.pointerId);
      }
      this.invalidate();
    });
    cv.addEventListener('pointermove', e => {
      const p = this.point(e);
      this.painter.mouse = p;
      if (this.capture?.move) this.capture.move(p, e);
      else if (!this.capture) {
        const r = this.painter.find(p.x, p.y);
        cv.style.cursor = r?.cursor || this.app?.cursor?.(p) || 'default';
      }
      this.invalidate();
    });
    const up = e => {
      const r = this.capture;
      this.capture = null;
      if (r?.up) r.up(this.point(e), e);
      this.invalidate();
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.painter.mouse = { x: -1, y: -1 }; this.invalidate(); });
    cv.addEventListener('dblclick', e => {
      const p = this.point(e);
      const r = this.painter.find(p.x, p.y);
      r?.dbl?.(p, e);
      this.invalidate();
    });
    cv.addEventListener('wheel', e => {
      const p = this.point(e);
      const r = this.painter.find(p.x, p.y);
      if (r?.wheel) { e.preventDefault(); r.wheel(p, e); this.invalidate(); }
    }, { passive: false });
    cv.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      if (this.menu && e.key === 'Escape') { this.menu = null; this.invalidate(); e.preventDefault(); return; }
      if (this.edit) {
        if (mod && e.key.toLowerCase() === 'v') return; // paste event handles it
        if (this.editKey(e)) e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
      if (this.app?.onKey?.(e)) { e.preventDefault(); this.invalidate(); }
    });
    document.addEventListener('paste', e => {
      if (document.activeElement !== cv) return;
      const text = e.clipboardData?.getData('text') || '';
      if (this.edit) { this.insertText(text.replace(/\r?\n/g, ' ')); e.preventDefault(); }
      else if (this.app?.onPasteText?.(text)) e.preventDefault();
    });
    window.addEventListener('resize', () => this.resize());
  }

  menuContains(p) {
    if (!this.menu) return false;
    const m = this.menu;
    const h = m.items.reduce((s, it) => s + (it === '-' ? 7 : 26), 8);
    const x = Math.min(m.x, W - m.width - 4);
    const y = m.y + h > H - 4 ? Math.max(4, m.y - h) : m.y;
    return p.x >= x && p.x <= x + m.width && p.y >= y && p.y <= y + h;
  }
}

// Minimal host used by tests and headless evaluation: same act() semantics, no canvas.
export class HeadlessHost {
  constructor(task) {
    this.task = task;
    this.log = [];
    this.app = createApp(task, this);
  }
  invalidate() {}
  toast() {}
  openMenu() {}
  beginEdit() {}
  act(name, args = {}, source = 'test') {
    const spec = this.app.actions[name];
    if (!spec) return { ok: false, error: `Unknown action "${name}".` };
    const before = JSON.stringify(this.app.state);
    try {
      const result = spec.run(args);
      this.app.afterChange?.();
      this.log.push({ name, args, source, ok: true });
      return { ok: true, result };
    } catch (err) {
      restoreState(this.app, before);
      this.log.push({ name, args, source, ok: false, error: err.message });
      return { ok: false, error: err.message };
    }
  }
}

export { FONT, W, H };
