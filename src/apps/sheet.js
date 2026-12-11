// Excel-like spreadsheet: ribbon, formula bar, grid with in-cell editing, point
// mode for references, fill handle, copy/paste, multiple sheets, PivotTables
// and charts. All state changes go through `actions`.

import { W, H, FONT, MONO, clamp } from '../ui/kit.js';
import {
  Evaluator, formatValue, isErr, literal, numToCol, parseRange, parseRef, rangeName, refName, shiftFormula, FUNCTION_NAMES,
} from './formula.js';

const GREEN = '#217346';
const TOP = 0, TABS_Y = 34, RIB_Y = 62, FBAR_Y = 148, GRID_Y = 176, HEAD_H = 22, ROW_H = 24, ROWHEAD_W = 46;
const FOOT_Y = H - 50, STATUS_Y = H - 26;
const MAX_ROWS = 200, MAX_COLS = 26, DEFAULT_W = 96;
const PIVOT_W = 270;
const RIBBON_TABS = ['File', 'Home', 'Insert', 'Page Layout', 'Formulas', 'Data', 'Review', 'View'];

export function create(task, host) {
  const setup = task.setup || {};
  const state = {
    sheets: (setup.sheets || [{ name: 'Sheet1', rows: [] }]).map(s => makeSheet(s)),
    active: setup.active || setup.sheets?.[0]?.name || 'Sheet1',
    sel: { r: 0, c: 0, r1: 0, c1: 0 },
    tab: 'Home',
    pivots: [],
    charts: [],
    clip: null,
    nextId: 1,
  };
  const ui = { scroll: {}, drag: null, fill: null, point: null, chartDrag: null };
  let evaluator = null;

  function makeSheet(s) {
    const cells = {}, fmt = {};
    (s.rows || []).forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v !== null && v !== undefined) cells[refName(r, c)] = String(v); }));
    if (s.headerRow !== false && s.rows?.length) s.rows[0].forEach((v, c) => { if (v !== '') fmt[refName(0, c)] = { bold: true, fill: '#e2efe7' }; });
    Object.assign(fmt, s.fmt || {});
    return { name: s.name, cells, fmt, colW: { ...(s.colW || {}) } };
  }

  // ---------------------------------------------------------------- helpers
  const ev = () => (evaluator ||= new Evaluator(state.sheets));
  const sheet = (name = state.active) => {
    const s = state.sheets.find(x => x.name.toLowerCase() === String(name).toLowerCase());
    if (!s) throw new Error(`There is no sheet named "${name}".`);
    return s;
  };
  const colW = (sh, c) => sh.colW[numToCol(c)] ?? DEFAULT_W;
  const raw = (sh, r, c) => sh.cells[refName(r, c)] ?? '';
  const value = (shName, r, c) => ev().value(shName, r, c);
  const selRange = () => {
    const s = state.sel;
    return { r0: Math.min(s.r, s.r1), c0: Math.min(s.c, s.c1), r1: Math.max(s.r, s.r1), c1: Math.max(s.c, s.c1) };
  };
  function cellArg(a, name = 'cell') {
    if (!a) throw new Error(`Missing "${name}" (for example "B2").`);
    const g = parseRange(a);
    if (!g) throw new Error(`"${a}" is not a cell reference.`);
    if (g.r1 >= MAX_ROWS || g.c1 >= MAX_COLS) throw new Error(`${a} is outside the sheet.`);
    return { sh: sheet(g.sheet || state.active), g };
  }
  const pivotOn = name => state.pivots.find(p => p.sheet === name);
  const scrollOf = name => ui.scroll[name] || 0;

  function setCell(sh, r, c, text) {
    const key = refName(r, c);
    if (text === '' || text === null || text === undefined) delete sh.cells[key];
    else sh.cells[key] = String(text);
  }

  function pivotGuard(sh, g) {
    const pv = pivotOn(sh.name);
    if (pv && pv.out && !(g.r1 < pv.out.r0 || g.r0 > pv.out.r1 || g.c1 < pv.out.c0 || g.c0 > pv.out.c1)) {
      throw new Error('You cannot change part of a PivotTable. Use the PivotTable Fields pane.');
    }
  }

  // ------------------------------------------------------------- pivots
  function refreshPivots() {
    evaluator = null;
    for (const pv of state.pivots) {
      const sh = sheet(pv.sheet);
      if (pv.out) for (let r = pv.out.r0; r <= pv.out.r1; r++) for (let c = pv.out.c0; c <= pv.out.c1; c++) { delete sh.cells[refName(r, c)]; delete sh.fmt[refName(r, c)]; }
      pv.out = null;
      const data = pivotData(pv);
      if (!data) continue;
      const r0 = 2, c0 = 0;
      const header = [pv.rows.length ? 'Row Labels' : '', ...pv.values.map(v => 'Sum of ' + v)];
      const rows = [header, ...data.rows.map(row => [row.label, ...row.values]), ['Grand Total', ...data.totals]];
      rows.forEach((row, i) => row.forEach((v, j) => {
        if (!pv.rows.length && j === 0 && i > 0 && i < rows.length - 1) return;
        setCell(sh, r0 + i, c0 + j, v === '' ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : v);
        if (i === 0 || i === rows.length - 1) sh.fmt[refName(r0 + i, c0 + j)] = { bold: true, fill: '#dde9f6' };
      }));
      pv.out = { r0, c0, r1: r0 + rows.length - 1, c1: c0 + header.length - 1 };
    }
    evaluator = null;
  }

  function pivotSource(pv) {
    const g = parseRange(pv.source);
    const shName = g.sheet || state.active;
    const ev2 = new Evaluator(state.sheets.filter(s => !state.pivots.some(p => p.sheet === s.name)));
    const fields = [];
    for (let c = g.c0; c <= g.c1; c++) fields.push(String(ev2.value(shName, g.r0, c) ?? numToCol(c)));
    const records = [];
    for (let r = g.r0 + 1; r <= g.r1; r++) {
      const rec = fields.map((_, j) => ev2.value(shName, r, g.c0 + j));
      if (rec.every(v => v === null)) continue;
      records.push(rec);
    }
    return { fields, records };
  }

  function pivotData(pv) {
    if (!pv.rows.length && !pv.values.length) return null;
    const { fields, records } = pivotSource(pv);
    const vi = pv.values.map(v => fields.indexOf(v));
    const ri = pv.rows.length ? fields.indexOf(pv.rows[0]) : -1;
    const groups = new Map();
    const totals = vi.map(() => 0);
    for (const rec of records) {
      const key = ri >= 0 ? String(rec[ri] ?? '(blank)') : '';
      if (!groups.has(key)) groups.set(key, vi.map(() => 0));
      const acc = groups.get(key);
      vi.forEach((idx, k) => { const n = typeof rec[idx] === 'number' ? rec[idx] : 0; acc[k] += n; totals[k] += n; });
    }
    const rows = ri >= 0 ? [...groups.keys()].sort((a, b) => a.localeCompare(b)).map(label => ({ label, values: groups.get(label) })) : [];
    return { rows, totals, fields };
  }

  // ------------------------------------------------------------- charts
  function chartSeries(ch) {
    if (ch.pivot) {
      const pv = state.pivots.find(p => p.id === ch.pivot);
      const data = pv && pivotData(pv);
      if (!data || !data.rows.length || !pv.values.length) return null;
      return { categories: data.rows.map(r => r.label), series: pv.values.map((v, k) => ({ name: 'Sum of ' + v, values: data.rows.map(r => r.values[k]) })) };
    }
    const g = parseRange(ch.range);
    const shName = g.sheet || ch.sheet;
    const v = (r, c) => value(shName, r, c);
    let r0 = g.r0;
    const hasHeader = g.c1 > g.c0 && typeof v(g.r0, g.c0 + 1) === 'string';
    if (hasHeader) r0++;
    const categories = [];
    const series = [];
    for (let c = g.c0 + (g.c1 > g.c0 ? 1 : 0); c <= g.c1; c++) series.push({ name: hasHeader ? String(v(g.r0, c)) : 'Series ' + (series.length + 1), values: [] });
    for (let r = r0; r <= g.r1; r++) {
      const label = g.c1 > g.c0 ? v(r, g.c0) : r - r0 + 1;
      if (label === 'Grand Total') continue;
      categories.push(String(label ?? ''));
      series.forEach((s, k) => { const n = v(r, g.c0 + (g.c1 > g.c0 ? 1 : 0) + k); s.values.push(typeof n === 'number' ? n : 0); });
    }
    return { categories, series };
  }

  // ------------------------------------------------------------- actions
  const actions = {
    select: {
      args: '{ "range": "B2" | "B2:D6" }',
      help: 'Click a cell (or drag across a range) to select it.',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        if (sh.name !== state.active) state.active = sh.name;
        state.sel = { r: g.r0, c: g.c0, r1: g.r1, c1: g.c1 };
        ensureVisible(g.r0);
      },
    },
    enter: {
      args: '{ "cell": "E2", "text": "=SUM(B2:D2)" }',
      help: 'Type text, a number, or a formula (starting with =) into a cell and press Enter.',
      run({ cell, text }) {
        const { sh, g } = cellArg(cell);
        pivotGuard(sh, g);
        setCell(sh, g.r0, g.c0, text === undefined ? '' : String(text).replace(/^\s+/, ''));
        state.active = sh.name;
        state.sel = { r: g.r0, c: g.c0, r1: g.r0, c1: g.c0 };
        refreshPivots();
      },
    },
    clear: {
      args: '{ "range": "B2:B6" }',
      help: 'Delete the contents of the selected cells.',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        pivotGuard(sh, g);
        for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) setCell(sh, r, c, '');
        refreshPivots();
      },
    },
    fill_down: {
      args: '{ "range": "E2:E6" }',
      help: 'Copy the top cell of the range down through the range (Ctrl+D, Home ▸ Fill ▸ Down, or drag the fill handle). Relative references adjust per row.',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        if (g.r1 === g.r0) throw new Error('Select the source cell and the cells below it before filling down.');
        pivotGuard(sh, g);
        for (let c = g.c0; c <= g.c1; c++) {
          const src = raw(sh, g.r0, c);
          for (let r = g.r0 + 1; r <= g.r1; r++) setCell(sh, r, c, shiftFormula(src, r - g.r0, 0));
          const f = sh.fmt[refName(g.r0, c)];
          for (let r = g.r0 + 1; r <= g.r1; r++) { if (f) sh.fmt[refName(r, c)] = { ...f }; }
        }
        state.sel = { r: g.r0, c: g.c0, r1: g.r1, c1: g.c1 };
        refreshPivots();
      },
    },
    fill_right: {
      args: '{ "range": "B7:D7" }',
      help: 'Copy the left cell of the range across the range (Ctrl+R or drag the fill handle sideways).',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        if (g.c1 === g.c0) throw new Error('Select the source cell and the cells to its right before filling right.');
        pivotGuard(sh, g);
        for (let r = g.r0; r <= g.r1; r++) {
          const src = raw(sh, r, g.c0);
          for (let c = g.c0 + 1; c <= g.c1; c++) setCell(sh, r, c, shiftFormula(src, 0, c - g.c0));
        }
        refreshPivots();
      },
    },
    copy: {
      args: '{ "range": "E2" }',
      help: 'Copy cells to the clipboard (Ctrl+C).',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        state.clip = { sheet: sh.name, ...g, cut: false };
      },
    },
    cut: {
      args: '{ "range": "E2" }',
      help: 'Cut cells (Ctrl+X); they move when you paste.',
      run({ range }) {
        const { sh, g } = cellArg(range, 'range');
        state.clip = { sheet: sh.name, ...g, cut: true };
      },
    },
    paste: {
      args: '{ "cell": "E3" | "range": "E3:E6" }',
      help: 'Paste the clipboard at the selected cell (Ctrl+V). Pasting into a larger range repeats the copied cells; relative references adjust.',
      run({ cell, range }) {
        const clip = state.clip;
        if (!clip) throw new Error('The clipboard is empty. Copy something first.');
        const { sh, g } = cellArg(cell || range, 'cell');
        const src = sheet(clip.sheet);
        const h = clip.r1 - clip.r0 + 1, w = clip.c1 - clip.c0 + 1;
        const th = Math.max(h, g.r1 - g.r0 + 1), tw = Math.max(w, g.c1 - g.c0 + 1);
        pivotGuard(sh, { r0: g.r0, c0: g.c0, r1: g.r0 + th - 1, c1: g.c0 + tw - 1 });
        const snapshot = [];
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) snapshot.push([i, j, raw(src, clip.r0 + i, clip.c0 + j), src.fmt[refName(clip.r0 + i, clip.c0 + j)]]);
        if (clip.cut) for (const [i, j] of snapshot) { setCell(src, clip.r0 + i, clip.c0 + j, ''); delete src.fmt[refName(clip.r0 + i, clip.c0 + j)]; }
        for (let i = 0; i < th; i++) for (let j = 0; j < tw; j++) {
          const [si, sj, text, f] = snapshot[(i % h) * w + (j % w)];
          const r = g.r0 + i, c = g.c0 + j;
          setCell(sh, r, c, clip.cut ? text : shiftFormula(text, r - (clip.r0 + si), c - (clip.c0 + sj)));
          if (f) sh.fmt[refName(r, c)] = { ...f }; else delete sh.fmt[refName(r, c)];
        }
        if (clip.cut) state.clip = null;
        state.active = sh.name;
        state.sel = { r: g.r0, c: g.c0, r1: g.r0 + th - 1, c1: g.c0 + tw - 1 };
        refreshPivots();
      },
    },
    format: {
      args: '{ "range": "E2:E6", "style": "bold" | "italic" | "currency" | "percent" | "number" | "general" | "more_decimals" | "fewer_decimals" }',
      help: 'Apply formatting from Home ▸ Font / Number.',
      run({ range, style }) {
        const { sh, g } = cellArg(range, 'range');
        const styles = ['bold', 'italic', 'currency', 'percent', 'number', 'general', 'more_decimals', 'fewer_decimals'];
        if (!styles.includes(style)) throw new Error(`Unknown style "${style}".`);
        const first = sh.fmt[refName(g.r0, g.c0)] || {};
        for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) {
          const key = refName(r, c);
          const f = { ...(sh.fmt[key] || {}) };
          if (style === 'bold') f.bold = !first.bold;
          else if (style === 'italic') f.italic = !first.italic;
          else if (style === 'general') { delete f.num; delete f.decimals; }
          else if (style === 'more_decimals' || style === 'fewer_decimals') {
            const base = f.decimals ?? (f.num === 'percent' ? 0 : f.num ? 2 : decimalsOf(value(sh.name, r, c)));
            f.decimals = clamp(base + (style === 'more_decimals' ? 1 : -1), 0, 8);
          } else { f.num = style; delete f.decimals; }
          sh.fmt[key] = f;
        }
      },
    },
    sort: {
      args: '{ "range": "A2:E6", "by": "E", "order": "asc" | "desc" }',
      help: 'Data ▸ Sort: reorder the rows of a range by one column (keep the header row out of the range).',
      run({ range, by, order = 'asc' }) {
        const { sh, g } = cellArg(range, 'range');
        pivotGuard(sh, g);
        const col = by ? parseRef(String(by).replace(/\d*$/, '') + '1')?.c : g.c0;
        if (col === undefined || col < g.c0 || col > g.c1) throw new Error('The sort column must be inside the range.');
        const rows = [];
        for (let r = g.r0; r <= g.r1; r++) {
          const row = [];
          for (let c = g.c0; c <= g.c1; c++) row.push(raw(sh, r, c));
          rows.push({ row, key: value(sh.name, r, col), r });
        }
        rows.sort((a, b) => {
          const x = a.key, y = b.key;
          const nx = typeof x === 'number', ny = typeof y === 'number';
          let d = nx && ny ? x - y : nx ? -1 : ny ? 1 : String(x ?? '').localeCompare(String(y ?? ''));
          return order === 'desc' ? -d : d;
        });
        // Formulas keep their relative offsets: shift each to its new row.
        rows.forEach((x, i) => x.row.forEach((t, j) => setCell(sh, g.r0 + i, g.c0 + j, shiftFormula(t, g.r0 + i - x.r, 0))));
        refreshPivots();
      },
    },
    switch_sheet: {
      args: '{ "name": "Prices" }',
      help: 'Click a sheet tab at the bottom of the window.',
      run({ name }) {
        const sh = sheet(name);
        state.active = sh.name;
        state.sel = { r: 0, c: 0, r1: 0, c1: 0 };
      },
    },
    ribbon_tab: {
      args: '{ "name": "Insert" }',
      help: 'Open a ribbon tab: Home, Insert, Formulas, Data, ...',
      transient: true,
      run({ name }) {
        const t = RIBBON_TABS.find(x => x.toLowerCase() === String(name).toLowerCase());
        if (!t) throw new Error(`There is no "${name}" tab.`);
        state.tab = t;
      },
    },
    insert_pivot: {
      args: '{ "source": "Sales!A1:F25" }',
      help: 'Insert ▸ PivotTable: create a PivotTable from a data range on a new sheet.',
      run({ source }) {
        const { sh, g } = cellArg(source || rangeName(selRange()), 'source');
        if (g.r1 - g.r0 < 1 || g.c1 === g.c0) throw new Error('Select the whole data table (with its header row) before inserting a PivotTable.');
        if (pivotOn(sh.name)) throw new Error('Select the source data, not a PivotTable.');
        let n = state.sheets.length + 1;
        while (state.sheets.some(s => s.name === 'Sheet' + n)) n++;
        const name = 'Sheet' + n;
        state.sheets.unshift({ name, cells: {}, fmt: {}, colW: { A: 130, B: 130, C: 130 } });
        const id = 'PivotTable' + state.nextId++;
        state.pivots.push({ id, sheet: name, source: sh.name + '!' + rangeName(g), rows: [], values: [], out: null });
        state.active = name;
        state.sel = { r: 2, c: 0, r1: 2, c1: 0 };
        refreshPivots();
      },
    },
    pivot_field: {
      args: '{ "field": "Region", "area": "rows" | "values" | "remove" }',
      help: 'In the PivotTable Fields pane, tick a field (text fields go to Rows, numbers to Values) or move/remove it.',
      run({ field, area }) {
        const pv = pivotOn(state.active) || state.pivots[state.pivots.length - 1];
        if (!pv) throw new Error('There is no PivotTable yet. Use Insert ▸ PivotTable.');
        const { fields, records } = pivotSource(pv);
        const f = fields.find(x => x.toLowerCase() === String(field).toLowerCase());
        if (!f) throw new Error(`The PivotTable has no field "${field}". Fields: ${fields.join(', ')}.`);
        pv.rows = pv.rows.filter(x => x !== f);
        pv.values = pv.values.filter(x => x !== f);
        if (!area) area = records.every(r => typeof r[fields.indexOf(f)] === 'number') ? 'values' : 'rows';
        if (area === 'rows') pv.rows = [f];
        else if (area === 'values') pv.values.push(f);
        else if (area !== 'remove') throw new Error('area must be "rows", "values" or "remove".');
        refreshPivots();
      },
    },
    insert_chart: {
      args: '{ "type": "column" | "bar" | "line" | "pie", "range": "A3:B7" (optional; defaults to the selection or the PivotTable) }',
      help: 'Insert ▸ Charts: chart the selected data (or the PivotTable you are in).',
      run({ type = 'column', range }) {
        if (!['column', 'bar', 'line', 'pie'].includes(type)) throw new Error(`Unknown chart type "${type}".`);
        const pv = pivotOn(state.active);
        const id = 'Chart' + state.nextId++;
        const n = state.charts.filter(c => c.sheet === state.active).length;
        const base = { id, sheet: state.active, type, x: 360 + n * 24, y: 40 + n * 24, w: 420, h: 260 };
        if (pv && !range) {
          if (!pv.values.length || !pv.rows.length) throw new Error('Add a Rows field and a Values field to the PivotTable before charting it.');
          state.charts.push({ ...base, pivot: pv.id });
        } else {
          const { sh, g } = cellArg(range || rangeName(selRange()), 'range');
          if (g.r0 === g.r1 && g.c0 === g.c1) throw new Error('Select the data to chart (labels and numbers) first.');
          state.charts.push({ ...base, sheet: sh.name, range: sh.name + '!' + rangeName(g) });
        }
      },
    },
    move_chart: {
      args: '{ "id": "Chart3", "x": 400, "y": 60 }',
      help: 'Drag a chart to move it.',
      run({ id, x, y }) {
        const ch = state.charts.find(c => c.id === id);
        if (!ch) throw new Error(`No chart "${id}".`);
        ch.x = Math.max(0, Number(x) || 0);
        ch.y = Math.max(0, Number(y) || 0);
      },
    },
    delete_chart: {
      args: '{ "id": "Chart3" }',
      help: 'Select a chart and press Delete.',
      run({ id }) {
        const i = state.charts.findIndex(c => c.id === id);
        if (i < 0) throw new Error(`No chart "${id}".`);
        state.charts.splice(i, 1);
      },
    },
    set_column_width: {
      args: '{ "column": "B", "width": 140 }',
      help: 'Drag a column header border to resize it.',
      run({ column, width }) {
        const sh = sheet();
        sh.colW[String(column).toUpperCase()] = clamp(Number(width) || DEFAULT_W, 24, 400);
      },
    },
  };

  function decimalsOf(v) {
    if (typeof v !== 'number' || Number.isInteger(v)) return 0;
    return Math.min(4, (String(v).split('.')[1] || '').length);
  }

  // ---------------------------------------------------------- geometry
  const gridRight = () => (pivotOn(state.active) ? W - PIVOT_W : W);
  const visibleRows = () => Math.floor((FOOT_Y - GRID_Y - HEAD_H) / ROW_H);
  function colX(sh, c) { let x = ROWHEAD_W; for (let i = 0; i < c; i++) x += colW(sh, i); return x; }
  function rowY(r) { return GRID_Y + HEAD_H + (r - scrollOf(state.active)) * ROW_H; }
  function cellAt(p) {
    const sh = sheet();
    let x = ROWHEAD_W, c = 0;
    while (c < MAX_COLS - 1 && x + colW(sh, c) <= p.x) { x += colW(sh, c); c++; }
    const r = clamp(Math.floor((p.y - GRID_Y - HEAD_H) / ROW_H) + scrollOf(state.active), 0, MAX_ROWS - 1);
    return { r, c };
  }
  function ensureVisible(r) {
    const s = scrollOf(state.active), n = visibleRows();
    if (r < s) ui.scroll[state.active] = r;
    else if (r >= s + n) ui.scroll[state.active] = r - n + 1;
  }

  // ------------------------------------------------------------- editing
  function startEdit(initial, enterMode) {
    const s = state.sel;
    const sh = sheet();
    if (pivotOn(sh.name)?.out) {
      const o = pivotOn(sh.name).out;
      if (s.r >= o.r0 && s.r <= o.r1 && s.c >= o.c0 && s.c <= o.c1) { host.toast('You cannot change part of a PivotTable.'); return; }
    }
    const text = initial ?? raw(sh, s.r, s.c);
    host.beginEdit({
      id: 'cell',
      text,
      arrowCommit: enterMode,
      onCommit: (t, key, shift) => {
        const cell = refName(s.r, s.c);
        if (t !== raw(sheet(), s.r, s.c)) host.act('enter', { cell: sh.name === state.active ? cell : sh.name + '!' + cell, text: t });
        moveAfterCommit(s, key, shift);
      },
    });
  }

  function moveAfterCommit(s, key, shift) {
    let { r, c } = s;
    if (key === 'Enter') r += shift ? -1 : 1;
    else if (key === 'Tab') c += shift ? -1 : 1;
    else if (key === 'ArrowDown') r++;
    else if (key === 'ArrowUp') r--;
    else if (key === 'ArrowLeft') c--;
    else if (key === 'ArrowRight') c++;
    else return;
    r = clamp(r, 0, MAX_ROWS - 1);
    c = clamp(c, 0, MAX_COLS - 1);
    host.act('select', { range: refName(r, c) });
  }

  function pointable() {
    const ed = host.edit;
    if (!ed || ed.id !== 'cell' || !ed.text.startsWith('=')) return false;
    const before = ed.text.slice(0, ed.caret).trimEnd();
    return /[=(,+\-*/^&<>:]$/.test(before) || ui.point;
  }

  function insertRef(text) {
    const ed = host.edit;
    if (ui.point) {
      ed.text = ed.text.slice(0, ui.point.pos) + text + ed.text.slice(ui.point.pos + ui.point.len);
      ui.point.len = text.length;
      ed.caret = ui.point.pos + text.length;
    } else {
      ui.point = { pos: ed.caret, len: text.length };
      ed.text = ed.text.slice(0, ed.caret) + text + ed.text.slice(ed.caret);
      ed.caret += text.length;
    }
    host.invalidate();
  }

  function autoSum() {
    const sh = sheet();
    const s = state.sel;
    const g = selRange();
    if (g.r1 > g.r0 || g.c1 > g.c0) {
      // Sum each column of the selection into the row below it.
      const r = g.r1 + 1;
      for (let c = g.c0; c <= g.c1; c++) host.act('enter', { cell: refName(r, c), text: `=SUM(${refName(g.r0, c)}:${refName(g.r1, c)})` });
      return;
    }
    const isNum = (r, c) => typeof value(sh.name, r, c) === 'number';
    let r0 = s.r - 1;
    while (r0 >= 0 && isNum(r0, s.c)) r0--;
    let text;
    if (r0 < s.r - 1) text = `=SUM(${refName(r0 + 1, s.c)}:${refName(s.r - 1, s.c)})`;
    else {
      let c0 = s.c - 1;
      while (c0 >= 0 && isNum(s.r, c0)) c0--;
      text = c0 < s.c - 1 ? `=SUM(${refName(s.r, c0 + 1)}:${refName(s.r, s.c - 1)})` : '=SUM()';
    }
    startEdit(text, false);
    if (text === '=SUM()') host.edit.caret = 5;
  }

  function insertFunction(name) {
    if (host.edit?.id === 'cell') host.insertText(name + '(');
    else { startEdit('=' + name + '(', false); }
  }

  // ------------------------------------------------------------- keyboard
  function onKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const s = state.sel;
    const g = selRange();
    if (mod) {
      const key = k.toLowerCase();
      if (key === 'c') { host.act('copy', { range: rangeName(g) }); host.toast('Copied ' + rangeName(g)); return true; }
      if (key === 'x') { host.act('cut', { range: rangeName(g) }); return true; }
      if (key === 'v') { host.act('paste', { range: rangeName(g) }); return true; }
      if (key === 'd') { host.act('fill_down', { range: rangeName(g) }); return true; }
      if (key === 'r') { host.act('fill_right', { range: rangeName(g) }); return true; }
      if (key === 'b') { host.act('format', { range: rangeName(g), style: 'bold' }); return true; }
      if (key === 'i') { host.act('format', { range: rangeName(g), style: 'italic' }); return true; }
      if (k === 'Home') { host.act('select', { range: 'A1' }); return true; }
      return false;
    }
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[k]) {
      const [dr, dc] = moves[k];
      if (e.shiftKey) {
        const r1 = clamp(s.r1 + dr, 0, MAX_ROWS - 1), c1 = clamp(s.c1 + dc, 0, MAX_COLS - 1);
        host.act('select', { range: refName(s.r, s.c) + ':' + refName(r1, c1) });
      } else host.act('select', { range: refName(clamp(s.r + dr, 0, MAX_ROWS - 1), clamp(s.c + dc, 0, MAX_COLS - 1)) });
      return true;
    }
    if (k === 'Enter') { moveAfterCommit(s, 'Enter', e.shiftKey); return true; }
    if (k === 'Tab') { moveAfterCommit(s, 'Tab', e.shiftKey); return true; }
    if (k === 'F2') { startEdit(undefined, false); return true; }
    if (k === 'Delete') { host.act('clear', { range: rangeName(g) }); return true; }
    if (k === 'Backspace') { startEdit('', true); return true; }
    if (k === 'Escape') { if (state.clip) { state.clip = null; return true; } return false; }
    if (k.length === 1) { startEdit(k, true); return true; }
    return false;
  }

  function onPasteText(text) {
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
    const s = state.sel;
    rows.forEach((row, i) => row.forEach((v, j) => host.act('enter', { cell: refName(s.r + i, s.c + j), text: v })));
    return true;
  }

  // ------------------------------------------------------------- rendering
  function render(p) {
    const sh = sheet();
    p.rect(0, 0, W, H, '#fff');
    drawTitle(p);
    drawTabs(p);
    drawRibbon(p);
    drawFormulaBar(p, sh);
    drawGrid(p, sh);
    drawCharts(p, sh);
    if (pivotOn(sh.name)) drawPivotPane(p, pivotOn(sh.name));
    drawSheetTabs(p);
    drawStatus(p, sh);
  }

  function drawTitle(p) {
    p.rect(0, TOP, W, TABS_Y, GREEN);
    p.text('AutoSave', 14, 17, { size: 11, color: '#e9f3ec' });
    p.rrect(70, 9, 30, 16, 8, '#185c37');
    p.circle(80, 17, 5, '#e9f3ec');
    p.text('Off', 106, 17, { size: 11, color: '#e9f3ec' });
    p.button(134, 6, 24, 22, '↶', () => host.undo(), { theme: TITLE_BTN, size: 14 });
    p.button(160, 6, 24, 22, '↷', () => host.redo(), { theme: TITLE_BTN, size: 14 });
    p.text((task.book || task.title) + '.xlsx  -  Excel', W / 2, 17, { size: 12, color: '#fff', align: 'center' });
    p.rrect(W - 300, 6, 220, 22, 4, '#3a8a5d');
    p.text('⌕  Search', W - 290, 17, { size: 11, color: '#d6eadc' });
    p.circle(W - 40, 17, 11, '#e9f3ec');
    p.text('LS', W - 40, 17, { size: 10, color: GREEN, align: 'center', weight: 600 });
  }

  function drawTabs(p) {
    p.rect(0, TABS_Y, W, RIB_Y - TABS_Y, '#f3f3f3');
    let x = 10;
    for (const t of RIBBON_TABS) {
      const w = p.measure(t, 12) + 22;
      const active = state.tab === t;
      const hov = p.hover(x, TABS_Y, w, RIB_Y - TABS_Y);
      if (hov && !active) p.rect(x, TABS_Y + 3, w, RIB_Y - TABS_Y - 3, '#e6e6e6');
      p.text(t, x + w / 2, TABS_Y + 14, { size: 12, color: active ? GREEN : '#333', align: 'center', weight: active ? 600 : 400 });
      if (active) p.rect(x + 8, RIB_Y - 4, w - 16, 3, GREEN);
      p.hit(x, TABS_Y, w, RIB_Y - TABS_Y, { cursor: 'pointer', down: () => host.act('ribbon_tab', { name: t }) });
      x += w;
    }
  }

  function ribbonGroups() {
    const g = () => rangeName(selRange());
    const editing = () => host.edit?.id === 'cell';
    switch (state.tab) {
      case 'Home': return [
        { label: 'Clipboard', items: [
          { icon: '📋', label: 'Paste', run: () => host.act('paste', { range: g() }) },
          { icon: '✂', label: 'Cut', run: () => host.act('cut', { range: g() }), small: true },
          { icon: '⧉', label: 'Copy', run: () => host.act('copy', { range: g() }), small: true },
        ] },
        { label: 'Font', items: [
          { icon: 'B', label: 'Bold', run: () => host.act('format', { range: g(), style: 'bold' }), font: 'bold' },
          { icon: 'I', label: 'Italic', run: () => host.act('format', { range: g(), style: 'italic' }), font: 'italic' },
        ] },
        { label: 'Number', items: [
          { icon: '$', label: 'Currency', run: () => host.act('format', { range: g(), style: 'currency' }) },
          { icon: '%', label: 'Percent', run: () => host.act('format', { range: g(), style: 'percent' }) },
          { icon: '.00', label: 'Decimals +', run: () => host.act('format', { range: g(), style: 'more_decimals' }) },
          { icon: '.0', label: 'Decimals −', run: () => host.act('format', { range: g(), style: 'fewer_decimals' }) },
          { icon: 'Ab', label: 'General', run: () => host.act('format', { range: g(), style: 'general' }) },
        ] },
        { label: 'Editing', items: [
          { icon: 'Σ', label: 'AutoSum', run: autoSum },
          { icon: '⬇', label: 'Fill Down', run: () => host.act('fill_down', { range: g() }) },
          { icon: '⌫', label: 'Clear', run: () => host.act('clear', { range: g() }) },
          { icon: '⇅', label: 'Sort A→Z', run: () => sortSelection('asc') },
        ] },
      ];
      case 'Insert': return [
        { label: 'Tables', items: [
          { icon: '▦', label: 'PivotTable', run: () => host.act('insert_pivot', { source: currentRegion() }) },
          { icon: '▤', label: 'Table', disabled: true },
        ] },
        { label: 'Charts', items: [
          { icon: '▮▮', label: 'Column', run: () => chartFromSelection('column') },
          { icon: '☰', label: 'Bar', run: () => chartFromSelection('bar') },
          { icon: '⟋', label: 'Line', run: () => chartFromSelection('line') },
          { icon: '◔', label: 'Pie', run: () => chartFromSelection('pie') },
        ] },
        { label: 'Illustrations', items: [{ icon: '🖼', label: 'Pictures', disabled: true }, { icon: '◇', label: 'Shapes', disabled: true }] },
      ];
      case 'Formulas': return [
        { label: 'Function Library', items: [
          { icon: 'fx', label: 'Insert Function', run: (pt) => fnMenu(pt, FUNCTION_NAMES), keepEdit: true },
          { icon: 'Σ', label: 'AutoSum', run: autoSum },
          { icon: '?', label: 'Logical', run: (pt) => fnMenu(pt, ['IF', 'IFERROR', 'AND', 'OR', 'NOT']), keepEdit: true },
          { icon: '🔍', label: 'Lookup & Ref', run: (pt) => fnMenu(pt, ['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'INDEX', 'MATCH']), keepEdit: true },
          { icon: 'θ', label: 'Math & Trig', run: (pt) => fnMenu(pt, ['SUM', 'SUMIF', 'SUMIFS', 'ROUND', 'ABS']), keepEdit: true },
          { icon: '∿', label: 'Statistical', run: (pt) => fnMenu(pt, ['AVERAGE', 'AVERAGEIF', 'AVERAGEIFS', 'COUNT', 'COUNTA', 'COUNTIF', 'COUNTIFS', 'MAX', 'MIN']), keepEdit: true },
        ] },
        { label: 'Defined Names', items: [{ icon: '🏷', label: 'Name Manager', disabled: true }] },
      ];
      case 'Data': return [
        { label: 'Sort & Filter', items: [
          { icon: 'A↓', label: 'Sort A→Z', run: () => sortSelection('asc') },
          { icon: 'Z↓', label: 'Sort Z→A', run: () => sortSelection('desc') },
          { icon: '⏷', label: 'Filter', disabled: true },
        ] },
        { label: 'Data Tools', items: [{ icon: '⫼', label: 'Text to Columns', disabled: true }, { icon: '✓', label: 'Validation', disabled: true }] },
      ];
      default: return [
        { label: state.tab, items: [{ icon: '◻', label: 'Options', disabled: true }, { icon: '◻', label: 'Settings', disabled: true }] },
      ];
    }
    function fnMenu(pt, names) {
      host.openMenu(pt.x, RIB_Y + 70, names.map(n => ({ label: n })), name => insertFunction(name), 170);
    }
    void editing;
  }

  function currentRegion() {
    // Excel expands a single selected cell to the surrounding data block.
    const g = selRange();
    if (g.r1 > g.r0 || g.c1 > g.c0) return state.active + '!' + rangeName(g);
    const sh = sheet();
    const has = (r, c) => r >= 0 && c >= 0 && raw(sh, r, c) !== '';
    if (!has(g.r0, g.c0)) return state.active + '!' + rangeName(g);
    let r0 = g.r0, r1 = g.r0, c0 = g.c0, c1 = g.c0;
    let grew = true;
    while (grew) {
      grew = false;
      if ([...Array(c1 - c0 + 1).keys()].some(i => has(r0 - 1, c0 + i))) { r0--; grew = true; }
      if ([...Array(c1 - c0 + 1).keys()].some(i => has(r1 + 1, c0 + i))) { r1++; grew = true; }
      if ([...Array(r1 - r0 + 1).keys()].some(i => has(r0 + i, c0 - 1))) { c0--; grew = true; }
      if ([...Array(r1 - r0 + 1).keys()].some(i => has(r0 + i, c1 + 1))) { c1++; grew = true; }
    }
    return state.active + '!' + rangeName({ r0, c0, r1, c1 });
  }

  function chartFromSelection(type) {
    if (pivotOn(state.active)) host.act('insert_chart', { type });
    else host.act('insert_chart', { type, range: currentRegion() });
  }

  function sortSelection(order) {
    const region = parseRange(currentRegion());
    const g = selRange();
    const sh = sheet();
    const headerish = typeof value(sh.name, region.r0, region.c0) === 'string' && raw(sh, region.r0, region.c0) !== '' && region.r1 > region.r0
      && (sh.fmt[refName(region.r0, region.c0)]?.bold);
    const r0 = headerish ? region.r0 + 1 : region.r0;
    host.act('sort', { range: rangeName({ ...region, r0 }), by: numToCol(clamp(g.c0, region.c0, region.c1)), order });
  }

  function drawRibbon(p) {
    p.rect(0, RIB_Y, W, FBAR_Y - RIB_Y, '#fff');
    p.line(0, FBAR_Y - 0.5, W, FBAR_Y - 0.5, '#e1e1e1');
    let x = 10;
    for (const group of ribbonGroups()) {
      const gx = x;
      for (const it of group.items) {
        const w = Math.max(54, p.measure(it.label, 10) + 14);
        const disabled = !!it.disabled;
        const hov = !disabled && p.hover(x, RIB_Y + 6, w, 60);
        if (hov) p.rrect(x, RIB_Y + 6, w, 60, 4, '#e8f1ec', '#c8dccf');
        p.text(it.icon, x + w / 2, RIB_Y + 27, { size: it.font ? 17 : 18, color: disabled ? '#b8bcc0' : '#2f5f43', align: 'center', weight: it.font === 'bold' ? 700 : 400, italic: it.font === 'italic' });
        p.text(it.label, x + w / 2, RIB_Y + 54, { size: 10, color: disabled ? '#b8bcc0' : '#333', align: 'center', max: w - 4 });
        if (!disabled) p.hit(x, RIB_Y + 6, w, 60, { cursor: 'pointer', keepEdit: !!it.keepEdit, down: (pt) => it.run(pt) });
        x += w + 2;
      }
      p.text(group.label, (gx + x) / 2, RIB_Y + 76, { size: 10, color: '#777', align: 'center' });
      x += 8;
      p.line(x - 5, RIB_Y + 8, x - 5, FBAR_Y - 8, '#e3e3e3');
    }
  }

  function drawFormulaBar(p, sh) {
    const y = FBAR_Y;
    p.rect(0, y, W, GRID_Y - y, '#fff');
    p.line(0, GRID_Y - 0.5, W, GRID_Y - 0.5, '#d6d6d6');
    const s = state.sel, g = selRange();
    const name = g.r0 === g.r1 && g.c0 === g.c1 ? refName(s.r, s.c) : rangeName(g);
    p.field('namebox', 6, y + 4, 96, 20, name, (t) => {
      try { host.act('select', { range: t.trim().toUpperCase() }); } catch { /* ignore */ }
    }, { size: 11 });
    p.text('✕', 116, y + 14, { size: 11, color: host.edit?.id === 'cell' ? '#c42b1c' : '#bbb' });
    p.text('✓', 134, y + 14, { size: 12, color: host.edit?.id === 'cell' ? '#217346' : '#bbb' });
    if (host.edit?.id === 'cell') {
      p.hit(110, y + 4, 16, 20, { keepEdit: true, cursor: 'pointer', down: () => host.cancelEdit() });
      p.hit(128, y + 4, 16, 20, { keepEdit: true, cursor: 'pointer', down: () => host.commitEdit('Enter') });
    }
    p.text('fx', 156, y + 14, { size: 13, color: '#555', italic: true, family: 'Georgia, serif' });
    p.line(176, y + 4, 176, y + 24, '#ddd');
    const ed = host.edit?.id === 'cell' ? host.edit : null;
    const content = ed ? ed.text : raw(sh, s.r, s.c);
    p.pushClip(182, y, W - 190, GRID_Y - y);
    p.text(content, 184, y + 14, { size: 12, color: '#222', family: content.startsWith('=') ? MONO : FONT });
    if (ed && host.caretOn()) {
      const cx = 184 + p.measure(ed.text.slice(0, ed.caret), 12, 400, ed.text.startsWith('=') ? MONO : FONT);
      p.line(cx, y + 6, cx, y + 22, '#222');
    }
    p.popClip();
    p.hit(180, y + 2, W - 186, GRID_Y - y - 4, {
      cursor: 'text', keepEdit: true,
      down: () => { if (!ed) startEdit(undefined, false); },
    });
  }

  function drawGrid(p, sh) {
    const right = gridRight();
    const scroll = scrollOf(sh.name);
    const nRows = visibleRows() + 1;
    const g = selRange();
    const ed = host.edit?.id === 'cell' ? host.edit : null;
    const pv = pivotOn(sh.name);
    p.rect(0, GRID_Y, right, FOOT_Y - GRID_Y, '#fff');
    p.pushClip(0, GRID_Y, right, FOOT_Y - GRID_Y);
    // column headers
    p.rect(0, GRID_Y, right, HEAD_H, '#f3f3f3');
    let x = ROWHEAD_W;
    const cols = [];
    for (let c = 0; c < MAX_COLS && x < right; c++) {
      const w = colW(sh, c);
      cols.push({ c, x, w });
      const inSel = c >= g.c0 && c <= g.c1;
      if (inSel) p.rect(x, GRID_Y, w, HEAD_H, '#d3e3d9');
      p.text(numToCol(c), x + w / 2, GRID_Y + HEAD_H / 2, { size: 11, color: inSel ? '#185c37' : '#555', align: 'center', weight: inSel ? 600 : 400 });
      p.line(x + w - 0.5, GRID_Y, x + w - 0.5, GRID_Y + HEAD_H, '#d4d4d4');
      const cc = c;
      p.hit(x, GRID_Y, w - 3, HEAD_H, { cursor: 's-resize', down: () => host.act('select', { range: refName(0, cc) + ':' + refName(MAX_ROWS - 1, cc) }) });
      p.hit(x + w - 3, GRID_Y, 6, HEAD_H, {
        cursor: 'col-resize',
        down: (pt) => { ui.colDrag = { c: cc, x0: pt.x, w0: w }; },
        move: (pt) => { if (ui.colDrag) { sh.colW[numToCol(cc)] = clamp(ui.colDrag.w0 + pt.x - ui.colDrag.x0, 24, 400); host.invalidate(); } },
        up: () => { const w2 = sh.colW[numToCol(cc)]; sh.colW[numToCol(cc)] = ui.colDrag.w0; ui.colDrag = null; host.act('set_column_width', { column: numToCol(cc), width: w2 }); },
        dbl: () => host.act('set_column_width', { column: numToCol(cc), width: autoWidth(sh, cc) }),
      });
      x += w;
    }
    p.line(0, GRID_Y + HEAD_H - 0.5, right, GRID_Y + HEAD_H - 0.5, '#c6c6c6');
    // rows
    for (let i = 0; i < nRows; i++) {
      const r = scroll + i, y = GRID_Y + HEAD_H + i * ROW_H;
      const inSel = r >= g.r0 && r <= g.r1;
      p.rect(0, y, ROWHEAD_W, ROW_H, inSel ? '#d3e3d9' : '#f3f3f3');
      p.text(String(r + 1), ROWHEAD_W / 2, y + ROW_H / 2, { size: 11, color: inSel ? '#185c37' : '#555', align: 'center', weight: inSel ? 600 : 400 });
      p.line(0, y + ROW_H - 0.5, ROWHEAD_W, y + ROW_H - 0.5, '#d4d4d4');
      const rr = r;
      p.hit(0, y, ROWHEAD_W, ROW_H, { cursor: 'e-resize', down: () => host.act('select', { range: refName(rr, 0) + ':' + refName(rr, MAX_COLS - 1) }) });
    }
    p.line(ROWHEAD_W - 0.5, GRID_Y, ROWHEAD_W - 0.5, FOOT_Y, '#c6c6c6');
    // cell fills, gridlines, text
    p.pushClip(ROWHEAD_W, GRID_Y + HEAD_H, right - ROWHEAD_W, FOOT_Y - GRID_Y - HEAD_H);
    for (let i = 0; i < nRows; i++) {
      const r = scroll + i, y = GRID_Y + HEAD_H + i * ROW_H;
      for (const { c, x: cx, w } of cols) {
        const f = sh.fmt[refName(r, c)];
        if (f?.fill) p.rect(cx, y, w, ROW_H, f.fill);
        p.line(cx + w - 0.5, y, cx + w - 0.5, y + ROW_H, '#e2e2e2');
      }
      p.line(ROWHEAD_W, y + ROW_H - 0.5, right, y + ROW_H - 0.5, '#e2e2e2');
    }
    if (pv && !pv.out) {
      const px = colX(sh, 0) + 8, py = rowY(2);
      p.rrect(px, py, 330, 150, 2, '#f7fafd', '#9bb7d6');
      p.text(pv.id, px + 165, py + 50, { size: 15, color: '#2b5797', align: 'center', weight: 600 });
      p.text('To build a report, choose fields', px + 165, py + 80, { size: 12, color: '#555', align: 'center' });
      p.text('from the PivotTable Field List', px + 165, py + 98, { size: 12, color: '#555', align: 'center' });
    }
    for (let i = 0; i < nRows; i++) {
      const r = scroll + i, y = GRID_Y + HEAD_H + i * ROW_H;
      for (let k = 0; k < cols.length; k++) {
        const { c, x: cx, w } = cols[k];
        if (ed && r === state.sel.r && c === state.sel.c) continue;
        const rv = raw(sh, r, c);
        if (rv === '') continue;
        const v = value(sh.name, r, c);
        const f = sh.fmt[refName(r, c)] || {};
        let s = formatValue(v, f);
        const isNum = typeof v === 'number';
        const align = isErr(v) || typeof v === 'boolean' ? 'center' : isNum ? 'right' : 'left';
        let span = w;
        if (!isNum && align === 'left') {
          for (let j = k + 1; j < cols.length && raw(sh, r, cols[j].c) === '' && !(ed && r === state.sel.r && cols[j].c === state.sel.c); j++) span += cols[j].w;
        } else if (isNum && p.measure(s, 12) > w - 8) s = '#'.repeat(Math.max(3, Math.floor(w / 8)));
        p.pushClip(cx, y, span, ROW_H);
        const tx = align === 'left' ? cx + 4 : align === 'right' ? cx + w - 5 : cx + w / 2;
        p.text(s, tx, y + ROW_H / 2 + 1, { size: 12, color: isErr(v) ? '#c42b1c' : f.color || '#1f1f1f', weight: f.bold ? 700 : 400, italic: f.italic, align });
        p.popClip();
      }
    }
    // copy marquee
    if (state.clip && state.clip.sheet === sh.name) {
      const c = state.clip;
      const x0 = colX(sh, c.c0), x1 = colX(sh, c.c1 + 1), y0 = rowY(c.r0), y1 = rowY(c.r1 + 1);
      const off = (performance.now() / 60) % 8;
      p.ctx.save();
      p.ctx.lineDashOffset = -off;
      p.box(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, GREEN, 2, [5, 3]);
      p.ctx.restore();
    }
    // point-mode reference highlight
    if (ed && ed.text.startsWith('=')) drawFormulaRefs(p, sh, ed.text);
    // selection
    {
      const x0 = colX(sh, g.c0), x1 = colX(sh, g.c1 + 1), y0 = rowY(g.r0), y1 = rowY(g.r1 + 1);
      if (g.r1 > g.r0 || g.c1 > g.c0) {
        p.ctx.save(); p.ctx.globalAlpha = 0.13; p.rect(x0, y0, x1 - x0, y1 - y0, GREEN); p.ctx.restore();
        const ax = colX(sh, state.sel.c), ay = rowY(state.sel.r);
        p.rect(ax, ay, colW(sh, state.sel.c), ROW_H, '#fff');
        const v = raw(sh, state.sel.r, state.sel.c) !== '' ? formatValue(value(sh.name, state.sel.r, state.sel.c), sh.fmt[refName(state.sel.r, state.sel.c)]) : '';
        const isNum = typeof value(sh.name, state.sel.r, state.sel.c) === 'number';
        p.text(v, isNum ? ax + colW(sh, state.sel.c) - 5 : ax + 4, ay + ROW_H / 2 + 1, { size: 12, align: isNum ? 'right' : 'left', max: colW(sh, state.sel.c) - 8 });
      }
      p.box(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2, GREEN, 2);
      if (!ed) {
        p.rect(x1 - 4, y1 - 4, 7, 7, '#fff');
        p.rect(x1 - 3, y1 - 3, 5, 5, GREEN);
      }
      if (ui.fill) {
        const fx1 = colX(sh, ui.fill.c1 + 1), fy1 = rowY(ui.fill.r1 + 1);
        p.box(x0 - 1, y0 - 1, fx1 - x0 + 2, fy1 - y0 + 2, '#666', 1, [3, 3]);
      }
    }
    // in-cell editor
    if (ed) {
      const s = state.sel;
      const ex = colX(sh, s.c), ey = rowY(s.r);
      const fam = ed.text.startsWith('=') ? MONO : FONT;
      const tw = p.measure(ed.text, 12, 400, fam) + 14;
      const w = Math.max(colW(sh, s.c), tw);
      p.rect(ex, ey, w, ROW_H, '#fff');
      p.box(ex - 1, ey - 1, w + 2, ROW_H + 2, GREEN, 2);
      p.text(ed.text, ex + 4, ey + ROW_H / 2 + 1, { size: 12, family: fam });
      if (host.caretOn()) {
        const cx = ex + 4 + p.measure(ed.text.slice(0, ed.caret), 12, 400, fam);
        p.line(cx, ey + 4, cx, ey + ROW_H - 4, '#111');
      }
    }
    p.popClip();
    // grid interaction
    const gx = ROWHEAD_W, gy = GRID_Y + HEAD_H, gw = right - ROWHEAD_W, gh = FOOT_Y - gy;
    p.hit(gx, gy, gw, gh, {
      cursor: 'cell',
      keepEdit: true,
      down: (pt, e) => {
        const cell = cellAt(pt);
        if (pointable()) {
          ui.drag = { start: cell, point: true };
          insertRef((sheet().name !== state.active ? '' : '') + refName(cell.r, cell.c));
          return;
        }
        if (host.edit) host.commitEdit();
        ui.point = null;
        if (e.shiftKey) { host.act('select', { range: refName(state.sel.r, state.sel.c) + ':' + refName(cell.r, cell.c) }); return; }
        ui.drag = { start: cell, cur: cell };
        host.act('select', { range: refName(cell.r, cell.c) });
      },
      move: (pt) => {
        if (!ui.drag) return;
        const cell = cellAt(pt);
        if (ui.drag.point) {
          const a = ui.drag.start;
          insertRef(a.r === cell.r && a.c === cell.c ? refName(a.r, a.c) : rangeName({ r0: Math.min(a.r, cell.r), c0: Math.min(a.c, cell.c), r1: Math.max(a.r, cell.r), c1: Math.max(a.c, cell.c) }));
          return;
        }
        ui.drag.cur = cell;
        state.sel = { r: ui.drag.start.r, c: ui.drag.start.c, r1: cell.r, c1: cell.c };
        host.invalidate();
      },
      up: () => {
        if (ui.drag && !ui.drag.point && (ui.drag.cur.r !== ui.drag.start.r || ui.drag.cur.c !== ui.drag.start.c)) {
          const a = ui.drag.start, b = ui.drag.cur;
          host.act('select', { range: refName(a.r, a.c) + ':' + refName(b.r, b.c) });
        }
        if (ui.drag?.point) ui.point = null;
        ui.drag = null;
      },
      dbl: (pt) => { const cell = cellAt(pt); state.sel = { r: cell.r, c: cell.c, r1: cell.r, c1: cell.c }; startEdit(undefined, false); },
      wheel: (pt, e) => { ui.scroll[sh.name] = clamp(scroll + Math.sign(e.deltaY) * 3, 0, MAX_ROWS - visibleRows()); },
    });
    // fill handle
    if (!ed) {
      const x1 = colX(sh, g.c1 + 1), y1 = rowY(g.r1 + 1);
      p.hit(x1 - 5, y1 - 5, 10, 10, {
        cursor: 'crosshair',
        down: () => { ui.fill = { r1: g.r1, c1: g.c1 }; },
        move: (pt) => {
          const cell = cellAt(pt);
          const down = cell.r - g.r1, across = cell.c - g.c1;
          ui.fill = down >= across ? { r1: Math.max(g.r1, cell.r), c1: g.c1 } : { r1: g.r1, c1: Math.max(g.c1, cell.c) };
        },
        up: () => {
          const f = ui.fill;
          ui.fill = null;
          if (!f) return;
          if (f.r1 > g.r1) host.act('fill_down', { range: rangeName({ r0: g.r0, c0: g.c0, r1: f.r1, c1: g.c1 }) });
          else if (f.c1 > g.c1) host.act('fill_right', { range: rangeName({ r0: g.r0, c0: g.c0, r1: g.r1, c1: f.c1 }) });
        },
      });
    }
    p.popClip();
  }

  function autoWidth(sh, c) {
    let w = 40;
    for (const key of Object.keys(sh.cells)) {
      const ref = parseRef(key);
      if (ref.c !== c) continue;
      w = Math.max(w, measureText(formatValue(value(sh.name, ref.r, ref.c), sh.fmt[key])) + 16);
    }
    return Math.min(400, w);
  }
  let measureCtx;
  function measureText(s) {
    measureCtx ||= (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')).getContext('2d');
    measureCtx.font = `12px ${FONT}`;
    return measureCtx.measureText(s).width;
  }

  const REF_COLORS = ['#2b6fd6', '#c2410c', '#7c3aed', '#0f8a5f', '#b4236b', '#a16207'];
  function drawFormulaRefs(p, sh, text) {
    const refs = text.slice(1).match(/(?:'[^']+'|[A-Za-z_][\w.]*!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?/g) || [];
    refs.forEach((r, i) => {
      const g = parseRange(r);
      if (!g || (g.sheet && g.sheet.toLowerCase() !== sh.name.toLowerCase())) return;
      const x0 = colX(sh, g.c0), x1 = colX(sh, g.c1 + 1), y0 = rowY(g.r0), y1 = rowY(g.r1 + 1);
      const col = REF_COLORS[i % REF_COLORS.length];
      p.ctx.save(); p.ctx.globalAlpha = 0.08; p.rect(x0, y0, x1 - x0, y1 - y0, col); p.ctx.restore();
      p.box(x0, y0, x1 - x0, y1 - y0, col, 1.5);
    });
  }

  function drawCharts(p, sh) {
    const right = gridRight();
    const ox = ROWHEAD_W, oy = GRID_Y + HEAD_H - scrollOf(sh.name) * ROW_H;
    p.pushClip(ROWHEAD_W, GRID_Y + HEAD_H, right - ROWHEAD_W, FOOT_Y - GRID_Y - HEAD_H);
    for (const ch of state.charts.filter(c => c.sheet === sh.name)) {
      const dx = ui.chartDrag?.id === ch.id ? ui.chartDrag.dx : 0, dy = ui.chartDrag?.id === ch.id ? ui.chartDrag.dy : 0;
      const x = ox + ch.x + dx, y = oy + ch.y + dy;
      drawChart(p, ch, x, y);
      p.hit(x, y, ch.w, ch.h, {
        cursor: 'move',
        down: (pt) => { ui.selChart = ch.id; ui.chartDrag = { id: ch.id, x0: pt.x, y0: pt.y, dx: 0, dy: 0 }; },
        move: (pt) => { if (ui.chartDrag) { ui.chartDrag.dx = pt.x - ui.chartDrag.x0; ui.chartDrag.dy = pt.y - ui.chartDrag.y0; } },
        up: () => {
          const d = ui.chartDrag; ui.chartDrag = null;
          if (d && (Math.abs(d.dx) > 2 || Math.abs(d.dy) > 2)) host.act('move_chart', { id: ch.id, x: ch.x + d.dx, y: ch.y + d.dy });
        },
        right: (pt) => host.openMenu(pt.x, pt.y, [{ label: 'Delete chart', value: 'del' }], () => host.act('delete_chart', { id: ch.id })),
      });
      if (ui.selChart === ch.id) p.box(x - 2, y - 2, ch.w + 4, ch.h + 4, '#8a8a8a', 1.5);
    }
    p.popClip();
  }

  const PALETTE = ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e'];
  function drawChart(p, ch, x, y) {
    const { w, h } = ch;
    p.ctx.save();
    p.ctx.shadowColor = 'rgba(0,0,0,.18)'; p.ctx.shadowBlur = 6; p.ctx.shadowOffsetY = 1;
    p.rect(x, y, w, h, '#fff');
    p.ctx.restore();
    p.box(x, y, w, h, '#c8c8c8');
    const data = chartSeries(ch);
    if (!data || !data.categories.length) {
      p.text('No data to chart', x + w / 2, y + h / 2, { size: 12, color: '#888', align: 'center' });
      return;
    }
    const title = ch.pivot ? 'Total' : data.series.length === 1 ? data.series[0].name : 'Chart Title';
    p.text(title, x + w / 2, y + 18, { size: 14, color: '#404040', align: 'center' });
    if (ch.pivot) p.text('PivotChart', x + 8, y + 12, { size: 9, color: '#888' });
    const px = x + 52, py = y + 38, pw = w - 70, ph = h - 84;
    const all = data.series.flatMap(s => s.values);
    if (ch.type === 'pie') {
      const vals = data.series[0].values.map(v => Math.max(0, v));
      const total = vals.reduce((a, b) => a + b, 0) || 1;
      let a = -Math.PI / 2;
      const cx = x + w / 2 - 60, cy = y + h / 2 + 10, r = Math.min(pw, ph) / 2;
      vals.forEach((v, i) => {
        const a2 = a + v / total * Math.PI * 2;
        p.ctx.beginPath(); p.ctx.moveTo(cx, cy); p.ctx.arc(cx, cy, r, a, a2); p.ctx.closePath();
        p.ctx.fillStyle = PALETTE[i % PALETTE.length]; p.ctx.fill();
        p.ctx.strokeStyle = '#fff'; p.ctx.lineWidth = 1.5; p.ctx.stroke();
        a = a2;
      });
      data.categories.forEach((c, i) => {
        p.rect(x + w - 130, y + 50 + i * 18, 10, 10, PALETTE[i % PALETTE.length]);
        p.text(c, x + w - 114, y + 55 + i * 18, { size: 11, color: '#555', max: 100 });
      });
      return;
    }
    const max = niceMax(Math.max(0, ...all));
    const steps = 5;
    const horizontal = ch.type === 'bar';
    for (let i = 0; i <= steps; i++) {
      const v = max * i / steps;
      if (horizontal) {
        const gx = px + pw * i / steps;
        p.line(gx, py, gx, py + ph, '#e4e4e4');
        p.text(shortNum(v), gx, py + ph + 12, { size: 10, color: '#666', align: 'center' });
      } else {
        const gy = py + ph - ph * i / steps;
        p.line(px, gy, px + pw, gy, '#e4e4e4');
        p.text(shortNum(v), px - 6, gy, { size: 10, color: '#666', align: 'right' });
      }
    }
    const n = data.categories.length, ns = data.series.length;
    const slot = (horizontal ? ph : pw) / n;
    data.categories.forEach((cat, i) => {
      if (horizontal) p.text(cat, px - 6, py + slot * (i + 0.5), { size: 10, color: '#555', align: 'right', max: 48 });
      else p.text(cat, px + slot * (i + 0.5), py + ph + 12, { size: 10, color: '#555', align: 'center', max: slot - 2 });
    });
    data.series.forEach((s, k) => {
      const col = PALETTE[k % PALETTE.length];
      if (ch.type === 'line') {
        p.ctx.beginPath();
        s.values.forEach((v, i) => { const lx = px + slot * (i + 0.5), ly = py + ph - (v / max) * ph; i ? p.ctx.lineTo(lx, ly) : p.ctx.moveTo(lx, ly); });
        p.ctx.strokeStyle = col; p.ctx.lineWidth = 2.5; p.ctx.stroke();
        s.values.forEach((v, i) => p.circle(px + slot * (i + 0.5), py + ph - (v / max) * ph, 3, col));
        return;
      }
      const bw = slot * 0.6 / ns;
      s.values.forEach((v, i) => {
        const len = (v / max) * (horizontal ? pw : ph);
        if (horizontal) p.rect(px, py + slot * i + slot * 0.2 + bw * k, len, bw, col);
        else p.rect(px + slot * i + slot * 0.2 + bw * k, py + ph - len, bw, len, col);
      });
    });
    if (ns > 1 || ch.pivot) data.series.forEach((s, k) => {
      p.rect(x + 14 + k * 130, y + h - 16, 10, 10, PALETTE[k % PALETTE.length]);
      p.text(s.name, x + 28 + k * 130, y + h - 11, { size: 10, color: '#555', max: 110 });
    });
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const e = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
    return 10 * e;
  }
  function shortNum(v) { return v >= 1000 ? (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k' : String(Math.round(v * 100) / 100); }

  function drawPivotPane(p, pv) {
    const x = W - PIVOT_W, y = FBAR_Y, h = FOOT_Y - FBAR_Y;
    p.rect(x, y, PIVOT_W, h, '#fafafa');
    p.line(x + 0.5, y, x + 0.5, y + h, '#d0d0d0');
    p.text('PivotTable Fields', x + 14, y + 20, { size: 15, color: '#2b2b2b', weight: 600 });
    p.text('Choose fields to add to report:', x + 14, y + 44, { size: 11, color: '#555' });
    const { fields } = pivotSource(pv);
    let fy = y + 58;
    for (const f of fields) {
      const on = pv.rows.includes(f) || pv.values.includes(f);
      const hov = p.hover(x + 10, fy, PIVOT_W - 20, 22);
      if (hov) p.rect(x + 10, fy, PIVOT_W - 20, 22, '#e8eef6');
      p.rrect(x + 16, fy + 5, 12, 12, 2, on ? '#2b5797' : '#fff', on ? '#2b5797' : '#888');
      if (on) p.text('✓', x + 18, fy + 11, { size: 10, color: '#fff' });
      p.text(f, x + 36, fy + 11, { size: 12, color: '#222' });
      p.hit(x + 10, fy, PIVOT_W - 20, 22, { cursor: 'pointer', down: () => host.act('pivot_field', { field: f, area: on ? 'remove' : undefined }) });
      fy += 23;
    }
    const by = Math.max(fy + 14, y + 220);
    p.text('Drag fields between areas below:', x + 14, by, { size: 11, color: '#555' });
    const areas = [['Filters', []], ['Columns', []], ['Rows', pv.rows], ['Σ Values', pv.values.map(v => 'Sum of ' + v)]];
    areas.forEach(([label, items], i) => {
      const ax = x + 12 + (i % 2) * 125, ay = by + 16 + Math.floor(i / 2) * 104;
      p.text(label, ax, ay + 8, { size: 11, color: '#333', weight: 600 });
      p.rrect(ax, ay + 18, 118, 76, 2, '#fff', '#cfcfcf');
      items.forEach((it, j) => {
        p.rrect(ax + 4, ay + 22 + j * 22, 110, 19, 2, '#eef3fa', '#b7c9e2');
        p.text(it, ax + 9, ay + 31 + j * 22, { size: 11, color: '#1f3b66', max: 90 });
        const field = label === 'Rows' ? pv.rows[j] : pv.values[j];
        p.hit(ax + 4, ay + 22 + j * 22, 110, 19, { cursor: 'pointer', down: (pt) => host.openMenu(pt.x, pt.y, [
          { label: 'Move to Rows', value: 'rows', disabled: label === 'Rows' },
          { label: 'Move to Values', value: 'values', disabled: label !== 'Rows' },
          { label: 'Remove Field', value: 'remove' },
        ], (area) => host.act('pivot_field', { field, area })) });
      });
    });
  }

  function drawSheetTabs(p) {
    const y = FOOT_Y;
    p.rect(0, y, W, STATUS_Y - y, '#f3f3f3');
    p.line(0, y + 0.5, W, y + 0.5, '#d0d0d0');
    p.text('◀  ▶', 12, y + 12, { size: 10, color: '#999' });
    let x = 56;
    for (const s of state.sheets) {
      const w = p.measure(s.name, 12) + 28;
      const active = s.name === state.active;
      p.rect(x, y, w, STATUS_Y - y, active ? '#fff' : '#f3f3f3');
      if (active) p.rect(x + 6, STATUS_Y - 4, w - 12, 3, GREEN);
      p.text(s.name, x + w / 2, y + 12, { size: 12, color: active ? GREEN : '#444', align: 'center', weight: active ? 600 : 400 });
      p.line(x + w - 0.5, y + 4, x + w - 0.5, STATUS_Y - 4, '#ccc');
      p.hit(x, y, w, STATUS_Y - y, { cursor: 'pointer', down: () => host.act('switch_sheet', { name: s.name }) });
      x += w;
    }
    p.text('⊕', x + 14, y + 12, { size: 15, color: '#888', align: 'center' });
  }

  function drawStatus(p, sh) {
    p.rect(0, STATUS_Y, W, H - STATUS_Y, '#f3f3f3');
    const ed = host.edit?.id === 'cell' ? host.edit : null;
    const mode = ed ? (pointable() ? 'Point' : ed.arrowCommit ? 'Enter' : 'Edit') : state.clip ? 'Select destination and press ENTER or choose Paste' : 'Ready';
    p.text(mode, 14, STATUS_Y + 13, { size: 11, color: '#444' });
    const g = selRange();
    if (g.r1 > g.r0 || g.c1 > g.c0) {
      const nums = [];
      let count = 0;
      for (let r = g.r0; r <= Math.min(g.r1, 120); r++) for (let c = g.c0; c <= g.c1; c++) {
        if (raw(sh, r, c) === '') continue;
        count++;
        const v = value(sh.name, r, c);
        if (typeof v === 'number') nums.push(v);
      }
      const parts = [];
      if (nums.length) parts.push('Average: ' + formatValue(nums.reduce((a, b) => a + b, 0) / nums.length, { decimals: 2 }).replace(/\.00$/, ''));
      if (count) parts.push('Count: ' + count);
      if (nums.length) parts.push('Sum: ' + formatValue(nums.reduce((a, b) => a + b, 0)));
      p.text(parts.join('      '), W - 160, STATUS_Y + 13, { size: 11, color: '#444', align: 'right' });
    }
    p.text('▭  ⊞  ⊟     —●——  100%', W - 14, STATUS_Y + 13, { size: 11, color: '#666', align: 'right' });
  }

  // ------------------------------------------------------------- description
  function describe() {
    const sh = sheet();
    const lines = [];
    lines.push(`Excel workbook "${task.book || task.title}". Sheets: ${state.sheets.map(s => s.name + (s.name === state.active ? ' (active)' : '')).join(', ')}. Ribbon tab: ${state.tab}.`);
    const g = selRange();
    lines.push(`Selected: ${rangeName(g)}. Formula bar shows: ${JSON.stringify(raw(sh, state.sel.r, state.sel.c))}.`);
    lines.push('Visible cells (displayed values; formulas are only visible in the formula bar of the selected cell):');
    let maxR = 0, maxC = 0;
    for (const key of Object.keys(sh.cells)) { const ref = parseRef(key); maxR = Math.max(maxR, ref.r); maxC = Math.max(maxC, ref.c); }
    for (let r = 0; r <= Math.min(maxR, 40); r++) {
      const row = [];
      for (let c = 0; c <= Math.min(maxC, 12); c++) row.push(formatValue(value(sh.name, r, c), sh.fmt[refName(r, c)]));
      if (row.some(Boolean)) lines.push(`  ${r + 1}: ` + row.map((v, c) => `${numToCol(c)}=${v === '' ? '·' : v}`).join(' | '));
    }
    const pv = pivotOn(sh.name);
    if (pv) lines.push(`PivotTable Fields pane open. Rows: [${pv.rows.join(', ')}]; Values: [${pv.values.map(v => 'Sum of ' + v).join(', ')}]. Available fields: ${pivotSource(pv).fields.join(', ')}.`);
    const charts = state.charts.filter(c => c.sheet === sh.name);
    if (charts.length) lines.push('Charts on this sheet: ' + charts.map(c => `${c.id} (${c.type}${c.pivot ? ' PivotChart' : ' of ' + c.range})`).join('; '));
    return lines.join('\n');
  }

  const app = {
    kind: 'sheet',
    state,
    ui,
    actions,
    render,
    onKey,
    onPasteText,
    describe,
    animating: () => !!state.clip,
    afterChange() { evaluator = null; },
    afterRestore() { evaluator = null; for (const s of state.sheets) if (!ui.scroll[s.name]) ui.scroll[s.name] = 0; },
    // Query helpers used by task checks.
    q: {
      sheet: (name) => state.sheets.find(s => s.name.toLowerCase() === String(name).toLowerCase()),
      raw: (sheetName, ref) => { const s = app.q.sheet(sheetName); return s ? s.cells[String(ref).toUpperCase()] ?? '' : ''; },
      value: (sheetName, ref) => { const r = parseRef(ref); return new Evaluator(state.sheets).value(app.q.sheet(sheetName)?.name ?? sheetName, r.r, r.c); },
      evaluator: () => new Evaluator(state.sheets),
      pivots: () => state.pivots,
      pivotData: (pv) => pivotData(pv),
      charts: () => state.charts,
      chartSeries: (ch) => chartSeries(ch),
    },
  };
  void literal;
  refreshPivots();
  return app;
}

const TITLE_BTN = { bg: 'transparent', hover: '#2f8a57', active: '#185c37', text: '#fff', disabled: '#9cc', border: null };
