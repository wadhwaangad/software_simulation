// Task catalog. Each task seeds a simulated application (`setup`) and grades
// the learner's work with `checks` that inspect real application state — the
// computed spreadsheet, the layer tree, the note grid, the solid geometry —
// never which buttons were pressed.
//
// Task names follow Appendix C of DigitalCoach (Figma, Onshape, FL Studio,
// Excel); instructions are paraphrased and checks are this project's own.

import { functionsUsed, refsUsed, isErr } from './apps/formula.js';

// ------------------------------------------------------------ check helpers
const near = (a, b, tol = 0.011) => typeof a === 'number' && Math.abs(a - b) <= tol;
const textEq = (a, b) => typeof a === 'string' && a.trim().toLowerCase() === String(b).toLowerCase();
const rows = (r0, r1) => Array.from({ length: r1 - r0 + 1 }, (_, i) => r0 + i);
const isFormula = s => typeof s === 'string' && s.startsWith('=');

function sheetCheck(fn) {
  return app => {
    const ev = app.q.evaluator();
    const val = (sheet, ref) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const c = m[1].charCodeAt(0) - 65, r = Number(m[2]) - 1;
      return ev.value(app.q.sheet(sheet)?.name ?? sheet, r, c);
    };
    return fn({ val, raw: app.q.raw, app });
  };
}

// Design helpers
const D = app => app.q;
const topFrames = app => D(app).nodes().filter(n => n.type === 'frame' && !n.parent);
const containersOf = app => D(app).nodes().filter(n => n.type === 'frame' || n.type === 'component');
const shapesIn = (app, n) => D(app).descendants(n).filter(x => x.type === 'rect' || x.type === 'ellipse' || x.type === 'path');
const isCurved = n => n.type === 'path' && n.points.some(p => p.hx || p.hy);

// DAW helpers
const chans = app => app.state.channels;
const chanByInst = (app, inst) => chans(app).filter(c => c.inst === inst);
const stepsOf = (p, c) => (c ? p.steps[c.id] || [] : []);
const notesOf = (p, c) => (c ? p.notes[c.id] || [] : []);
const drumCount = (app, p, names) => Math.max(0, ...names.flatMap(n => chanByInst(app, n)).map(c => stepsOf(p, c).length));

// CAD helpers
const solid = app => app.q.solid();
const feats = app => app.q.features();
const sketchOf = (app, f) => feats(app).find(s => s.id === f.sketch);
const bboxSize = app => solid(app).stats().bbox?.size;

export const TASKS = [
  // ============================================================== Excel
  {
    id: 'excel-sumifs', app: 'Excel', title: 'SUMIFS Revenue Analysis', book: 'Regional Revenue',
    goal: 'The raw sales log is in A1:E16. Fill the summary table H2:I5 with the total revenue for each region (column G) in each quarter (row 1) using SUMIFS. Write one formula that refers to the region and quarter labels so it can be filled across the whole table.',
    setup: {
      sheets: [{
        name: 'Sales',
        colW: { A: 70, B: 76, C: 76, D: 70, E: 84, F: 30, G: 86, H: 104, I: 104 },
        rows: [
          ['Date', 'Region', 'Product', 'Quarter', 'Revenue', '', 'Region', 'Q1', 'Q2'],
          ['Jan 08', 'West', 'Audio', 'Q1', 2880, '', 'North'],
          ['Jan 19', 'East', 'Video', 'Q1', 3240, '', 'South'],
          ['Feb 02', 'North', 'Audio', 'Q1', 1460, '', 'East'],
          ['Feb 14', 'South', 'Video', 'Q1', 2150, '', 'West'],
          ['Mar 03', 'West', 'Video', 'Q1', 4120],
          ['Mar 21', 'East', 'Audio', 'Q1', 1980],
          ['Apr 03', 'West', 'Audio', 'Q2', 3310],
          ['Apr 18', 'North', 'Video', 'Q2', 2770],
          ['Apr 27', 'East', 'Video', 'Q2', 5580],
          ['May 02', 'South', 'Audio', 'Q2', 1440],
          ['May 16', 'West', 'Video', 'Q2', 3960],
          ['May 30', 'North', 'Audio', 'Q2', 2210],
          ['Jun 07', 'East', 'Audio', 'Q2', 3360],
          ['Jun 15', 'South', 'Video', 'Q2', 2640],
          ['Jun 28', 'West', 'Audio', 'Q2', 1890],
        ],
      }],
    },
    checks: [
      { label: 'All eight summary totals are correct', test: sheetCheck(({ val }) => {
        const data = rows(2, 16).map(r => [val('Sales', 'B' + r), val('Sales', 'D' + r), val('Sales', 'E' + r)]);
        return rows(2, 5).every(r => ['H', 'I'].every(col => {
          const region = val('Sales', 'G' + r), q = val('Sales', col + '1');
          const expected = data.filter(d => d[0] === region && d[1] === q).reduce((s, d) => s + d[2], 0);
          return near(val('Sales', col + r), expected);
        }));
      }) },
      { label: 'Totals are calculated with SUMIFS', test: sheetCheck(({ raw }) => rows(2, 5).every(r => ['H', 'I'].every(c => functionsUsed(raw('Sales', c + r)).includes('SUMIFS')))) },
      { label: 'Criteria refer to the region and quarter labels', test: sheetCheck(({ raw }) => rows(2, 5).every(r => ['H', 'I'].every(c => {
        const refs = refsUsed(raw('Sales', c + r));
        return refs.includes('G' + r) && refs.includes(c + '1');
      }))) },
    ],
  },
  {
    id: 'excel-vlookup', app: 'Excel', title: 'VLOOKUP Price Lookup', book: 'Order Lines',
    goal: 'On the Orders sheet, fill Category, Unit Price and Tax Rate (D2:F9) by looking up each Product ID in the Prices sheet with VLOOKUP (exact match). Then calculate each line Total in G2:G9 as Qty × Unit Price × (1 + Tax Rate).',
    setup: {
      sheets: [
        {
          name: 'Orders',
          colW: { A: 70, B: 90, C: 56, D: 100, E: 92, F: 86, G: 92 },
          rows: [
            ['Order', 'Product ID', 'Qty', 'Category', 'Unit Price', 'Tax Rate', 'Total'],
            [1001, 'P-101', 4], [1002, 'P-310', 2], [1003, 'P-117', 6], [1004, 'P-404', 3],
            [1005, 'P-222', 5], [1006, 'P-150', 1], [1007, 'P-101', 2], [1008, 'P-117', 10],
          ],
        },
        {
          name: 'Prices',
          colW: { A: 90, B: 120, C: 100, D: 90, E: 80 },
          rows: [
            ['Product ID', 'Product', 'Category', 'Unit Price', 'Tax Rate'],
            ['P-310', 'Desk lamp', 'Lighting', 38, 0.08],
            ['P-101', 'Ceramic mug', 'Kitchen', 12.5, 0.05],
            ['P-222', 'Canvas tote', 'Bags', 16, 0.07],
            ['P-117', 'Notebook set', 'Stationery', 8.25, 0],
            ['P-404', 'Travel tumbler', 'Kitchen', 21, 0.05],
            ['P-150', 'Wall clock', 'Decor', 27, 0.08],
          ],
        },
      ],
    },
    checks: [
      { label: 'Category, price and tax rate match the price list', test: sheetCheck(({ val }) => {
        const prices = new Map(rows(2, 7).map(r => [val('Prices', 'A' + r), [val('Prices', 'C' + r), val('Prices', 'D' + r), val('Prices', 'E' + r)]]));
        return rows(2, 9).every(r => {
          const p = prices.get(val('Orders', 'B' + r));
          return p && textEq(val('Orders', 'D' + r), p[0]) && near(val('Orders', 'E' + r), p[1]) && near(val('Orders', 'F' + r), p[2]);
        });
      }) },
      { label: 'Lookups use VLOOKUP with exact match', test: sheetCheck(({ raw }) => rows(2, 9).every(r => ['D', 'E', 'F'].every(c => {
        const f = raw('Orders', c + r);
        return functionsUsed(f).includes('VLOOKUP') && /,\s*(FALSE|0)\s*\)\s*$/i.test(f);
      }))) },
      { label: 'Line totals include tax', test: sheetCheck(({ val, raw }) => rows(2, 9).every(r => {
        const q = val('Orders', 'C' + r), pr = val('Orders', 'E' + r), t = val('Orders', 'F' + r);
        return isFormula(raw('Orders', 'G' + r)) && typeof pr === 'number' && typeof t === 'number' && near(val('Orders', 'G' + r), q * pr * (1 + t), 0.011);
      })) },
    ],
  },
  {
    id: 'excel-pivot', app: 'Excel', title: 'Pivot Table & Charts', book: 'Sales by Rep',
    goal: 'Answer two business questions with PivotTables built from the Sales sheet. First, make a PivotTable of total Revenue by Region, add a column or bar chart of it, and type the top region into I1. Second, make another PivotTable of total Revenue by Rep and type the top rep into I2.',
    setup: {
      sheets: [{
        name: 'Sales',
        colW: { A: 70, B: 76, C: 80, D: 60, E: 56, F: 80, G: 24, H: 90, I: 100 },
        rows: [
          ['Region', 'Rep', 'Product', 'Month', 'Units', 'Revenue', '', 'Top region:', ''],
          ['North', 'Avery', 'Audio', 'Jan', 12, 2160, '', 'Top rep:'], ['South', 'Blake', 'Video', 'Jan', 9, 2790], ['East', 'Casey', 'Audio', 'Jan', 15, 2700],
          ['West', 'Devon', 'Video', 'Jan', 14, 4340], ['North', 'Avery', 'Video', 'Feb', 8, 2480], ['South', 'Blake', 'Audio', 'Feb', 11, 1980],
          ['East', 'Casey', 'Video', 'Feb', 7, 2170], ['West', 'Devon', 'Audio', 'Feb', 16, 2880], ['North', 'Emery', 'Audio', 'Mar', 10, 1800],
          ['South', 'Blake', 'Video', 'Mar', 12, 3720], ['East', 'Finley', 'Audio', 'Mar', 9, 1620], ['West', 'Devon', 'Video', 'Mar', 13, 4030],
          ['North', 'Emery', 'Video', 'Apr', 6, 1860], ['South', 'Gray', 'Audio', 'Apr', 14, 2520], ['East', 'Finley', 'Video', 'Apr', 11, 3410],
          ['West', 'Harper', 'Audio', 'Apr', 10, 1800], ['North', 'Avery', 'Audio', 'May', 13, 2340], ['South', 'Gray', 'Video', 'May', 5, 1550],
          ['East', 'Casey', 'Audio', 'May', 12, 2160], ['West', 'Harper', 'Video', 'May', 9, 2790],
        ],
        fmt: { H1: { bold: true }, I1: { fill: '#fff4cc' }, H2: { bold: true }, I2: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'PivotTable totals Revenue by Region', test: app => app.q.pivots().some(p => p.rows.includes('Region') && p.values.includes('Revenue')) },
      { label: 'A column or bar chart shows the regional totals', test: app => app.q.charts().some(ch => {
        if (!['column', 'bar'].includes(ch.type)) return false;
        const s = app.q.chartSeries(ch);
        return s && ['North', 'South', 'East', 'West'].every(r => s.categories.includes(r)) && s.series.some(x => x.values.some(v => v > 5000));
      }) },
      { label: 'I1 names the top region', test: sheetCheck(({ val }) => {
        const totals = {};
        rows(2, 21).forEach(r => { totals[val('Sales', 'A' + r)] = (totals[val('Sales', 'A' + r)] || 0) + val('Sales', 'F' + r); });
        const top = Object.entries(totals).sort((a, b) => b[1] - a[1])[0][0];
        return textEq(val('Sales', 'I1'), top);
      }) },
      { label: 'A second PivotTable totals Revenue by Rep', test: app => app.q.pivots().some(p => p.rows.includes('Rep') && p.values.includes('Revenue')) },
      { label: 'I2 names the top rep', test: sheetCheck(({ val }) => {
        const totals = {};
        rows(2, 21).forEach(r => { totals[val('Sales', 'B' + r)] = (totals[val('Sales', 'B' + r)] || 0) + val('Sales', 'F' + r); });
        const top = Object.entries(totals).sort((a, b) => b[1] - a[1])[0][0];
        return textEq(val('Sales', 'I2'), top);
      }) },
    ],
  },
  {
    id: 'sales', app: 'Excel', group: 'Excel practice', title: 'Monthly sales summary', book: 'Q2 Regional Sales',
    goal: 'Calculate each region\'s total sales (Jan–Mar) in column E with a formula, then put the name of the top-performing region in B10.',
    setup: {
      sheets: [{
        name: 'Sheet1',
        colW: { A: 120 },
        rows: [['Region', 'Jan', 'Feb', 'Mar', 'Total'], ['North', 1200, 1450, 1320], ['South', 980, 1100, 1250], ['East', 1560, 1420, 1670], ['West', 1120, 1280, 1190], ['Central', 1390, 1510, 1460], [], [], [], ['Top region']],
        fmt: { A10: { bold: true }, B10: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'Each region total is correct', test: sheetCheck(({ val }) => rows(2, 6).every(r => near(val('Sheet1', 'E' + r), ['B', 'C', 'D'].reduce((s, c) => s + val('Sheet1', c + r), 0)))) },
      { label: 'B10 names the top region', test: sheetCheck(({ val }) => textEq(val('Sheet1', 'B10'), 'East')) },
      { label: 'Totals use formulas that reference their row', test: sheetCheck(({ raw }) => rows(2, 6).every(r => refsUsed(raw('Sheet1', 'E' + r)).some(x => x.endsWith(String(r))))) },
    ],
  },
  {
    id: 'budget', app: 'Excel', group: 'Excel practice', title: 'Department budget review', book: 'Department Budget',
    goal: 'In column D calculate each line\'s variance (Spent − Budget) with a formula. In column E label each line "Review" if it is over budget or "On track" otherwise. Put the category with the largest overspend in B10.',
    setup: {
      sheets: [{
        name: 'Sheet1', colW: { A: 140 },
        rows: [['Category', 'Budget', 'Spent', 'Variance', 'Status'], ['Marketing', 12000, 13850], ['Travel', 6500, 4920], ['Software', 4200, 5175], ['Training', 3000, 3250], ['Supplies', 1800, 1460], [], [], [], ['Largest overspend']],
        fmt: { A10: { bold: true }, B10: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'Variances are calculated with formulas', test: sheetCheck(({ val, raw }) => rows(2, 6).every(r => isFormula(raw('Sheet1', 'D' + r)) && near(val('Sheet1', 'D' + r), val('Sheet1', 'C' + r) - val('Sheet1', 'B' + r)))) },
      { label: 'Each line is labelled Review or On track', test: sheetCheck(({ val }) => rows(2, 6).every(r => textEq(val('Sheet1', 'E' + r), val('Sheet1', 'C' + r) > val('Sheet1', 'B' + r) ? 'Review' : 'On track'))) },
      { label: 'B10 names the largest overspend', test: sheetCheck(({ val }) => textEq(val('Sheet1', 'B10'), 'Marketing')) },
    ],
  },
  {
    id: 'inventory', app: 'Excel', group: 'Excel practice', title: 'Stockroom inventory triage', book: 'Stockroom Inventory',
    goal: 'Calculate each item\'s stock value in column E (On hand × Unit cost) with a formula you fill down, and put the item that is furthest below its reorder point in B10.',
    setup: {
      sheets: [{
        name: 'Sheet1', colW: { A: 140 },
        rows: [['Item', 'On hand', 'Reorder at', 'Unit cost', 'Stock value'], ['HDMI cable', 18, 12, 8.5], ['USB hub', 7, 12, 24], ['Laptop stand', 14, 8, 32], ['Webcam', 5, 8, 49], ['Wireless mouse', 22, 15, 18], [], [], [], ['Most urgent item']],
        fmt: { A10: { bold: true }, B10: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'Stock values are correct', test: sheetCheck(({ val }) => rows(2, 6).every(r => near(val('Sheet1', 'E' + r), val('Sheet1', 'B' + r) * val('Sheet1', 'D' + r)))) },
      { label: 'B10 names the most urgent reorder', test: sheetCheck(({ val }) => textEq(val('Sheet1', 'B10'), 'USB hub')) },
      { label: 'Values use one relative formula filled down', test: sheetCheck(({ raw }) => rows(2, 6).every(r => { const refs = refsUsed(raw('Sheet1', 'E' + r)); return refs.includes('B' + r) && refs.includes('D' + r); })) },
    ],
  },
  {
    id: 'project', app: 'Excel', group: 'Excel practice', title: 'Project status board', book: 'Launch Project Board',
    goal: 'Set each Status in column D from its Progress in column E (100 = "Complete", 60–99 = "In progress", below 60 = "Blocked"), then calculate the average progress in B10 with a formula.',
    setup: {
      sheets: [{
        name: 'Sheet1', colW: { A: 140 },
        rows: [['Workstream', 'Owner', 'Due', 'Status', 'Progress'], ['Research', 'Ari', 'Jun 12', '', 100], ['Design', 'Morgan', 'Jun 18', '', 80], ['Prototype', 'Sam', 'Jun 25', '', 55], ['User testing', 'Lee', 'Jul 02', '', 35], ['Launch prep', 'Ari', 'Jul 10', '', 20], [], [], [], ['Average progress']],
        fmt: { A10: { bold: true }, B10: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'Statuses match progress', test: sheetCheck(({ val }) => rows(2, 6).every(r => { const p = val('Sheet1', 'E' + r); return textEq(val('Sheet1', 'D' + r), p >= 100 ? 'Complete' : p >= 60 ? 'In progress' : 'Blocked'); })) },
      { label: 'B10 shows the average progress (58)', test: sheetCheck(({ val }) => near(val('Sheet1', 'B10'), 58)) },
      { label: 'The average is a formula over E2:E6', test: sheetCheck(({ raw }) => { const refs = refsUsed(raw('Sheet1', 'B10')); return refs.includes('E2') && refs.includes('E6'); }) },
    ],
  },

  // ============================================================== Figma
  {
    id: 'figma-poster', app: 'Figma', title: 'Community Event Poster', book: 'Community Poster',
    goal: 'Design an event poster in a frame at least 300 × 400. Add a headline text of 32 px or larger centered horizontally in the frame, at least two graphic shapes, and a coordinated palette of three or more fill colors.',
    setup: { nodes: [] },
    checks: [
      { label: 'Poster frame at least 300 × 400', test: app => topFrames(app).some(f => f.w >= 299 && f.h >= 399) },
      { label: 'Headline of 32 px or larger in the frame', test: app => topFrames(app).some(f => D(app).descendants(f).some(t => t.type === 'text' && t.fontSize >= 32)) },
      { label: 'At least two graphic shapes in the frame', test: app => topFrames(app).some(f => shapesIn(app, f).length >= 2) },
      { label: 'Palette of three or more fill colors', test: app => topFrames(app).some(f => new Set([f, ...D(app).descendants(f)].filter(n => n.fill && n.fillType !== 'image' && n.type !== 'group' && n.fill.toLowerCase() !== '#d9d9d9').map(n => n.fill.toLowerCase().slice(0, 7))).size >= 3) },
      { label: 'Headline centered horizontally', test: app => topFrames(app).some(f => D(app).descendants(f).some(t => t.type === 'text' && t.fontSize >= 32 && Math.abs(t.x + t.w / 2 - (f.x + f.w / 2)) <= 3)) },
    ],
  },
  {
    id: 'figma-potion', app: 'Figma', title: 'Potion Bottle', book: 'Potion Bottle',
    goal: 'Inside a frame, build a potion bottle from at least three geometric shapes (for example an ellipse body, a rectangle neck and a cork). Draw a vector path with the Pen tool for a detail like the liquid line, then group the bottle parts and center-align them horizontally.',
    setup: { nodes: [] },
    checks: [
      { label: 'Frame with three or more geometric shapes', test: app => containersOf(app).some(f => D(app).descendants(f).filter(n => n.type === 'rect' || n.type === 'ellipse').length >= 3) },
      { label: 'Vector path with three or more points in the frame', test: app => containersOf(app).some(f => D(app).descendants(f).some(n => n.type === 'path' && n.points.length >= 3)) },
      { label: 'Bottle parts grouped', test: app => D(app).nodes().some(g => g.type === 'group' && g.parent && D(app).descendants(g).filter(n => n.type !== 'group').length >= 3) },
      { label: 'Parts center-aligned in the group', test: app => D(app).nodes().some(g => {
        if (g.type !== 'group') return false;
        const parts = D(app).kids(g).filter(n => n.type === 'rect' || n.type === 'ellipse');
        if (parts.length < 2) return false;
        const cx = parts.map(n => n.x + n.w / 2);
        return Math.max(...cx) - Math.min(...cx) <= 2;
      }) },
    ],
  },
  {
    id: 'figma-loading', app: 'Figma', title: 'Loading Animation', book: 'Loading Spinner',
    goal: 'Make a looping loading animation: build a component from at least three ellipses, add a second variant where the dots change (position, size or opacity), connect the variants with After delay interactions using Smart animate, and loop back to the first variant.',
    setup: { nodes: [] },
    checks: [
      { label: 'Component with three or more ellipses', test: app => D(app).nodes().some(c => c.type === 'component' && D(app).descendants(c).filter(n => n.type === 'ellipse').length >= 3) },
      { label: 'Two or more variants that differ', test: app => D(app).nodes().some(set => {
        if (set.type !== 'set') return false;
        const vs = D(app).kids(set);
        if (vs.length < 2) return false;
        const sig = v => D(app).descendants(v).filter(n => n.type === 'ellipse').map(n => [n.name, Math.round(n.x - v.x), Math.round(n.y - v.y), Math.round(n.w), Math.round(n.opacity * 100), n.fill].join()).sort().join('|');
        return new Set(vs.map(sig)).size >= 2;
      }) },
      { label: 'After delay → Smart animate between variants', test: app => D(app).nodes().some(v => v.type === 'component' && v.interactions.some(i => i.trigger === 'after_delay' && i.animation === 'smart_animate' && D(app).node(i.target)?.parent === v.parent && v.parent)) },
      { label: 'Animation loops back to the start', test: app => {
        const nodes = D(app).nodes().filter(v => v.type === 'component' && v.parent && D(app).node(v.parent)?.type === 'set');
        return nodes.some(start => {
          const seen = new Set();
          let cur = start;
          while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            const it = cur.interactions.find(i => i.trigger === 'after_delay');
            cur = it && D(app).node(it.target);
            if (cur && cur.id === start.id) return seen.size >= 2;
          }
          return false;
        });
      } },
    ],
  },
  {
    id: 'figma-card', app: 'Figma', title: 'Responsive Card', book: 'Podcast Card',
    goal: 'Turn the loose podcast-card layers into a responsive card: wrap them in an Auto Layout frame, give the Cover rectangle an image fill, make at least one layer stretch with the card (Fill container), and turn the card into a component.',
    setup: {
      view: { x: -80, y: -60, zoom: 1 },
      nodes: [
        { type: 'rect', name: 'Cover', x: 120, y: 60, w: 260, h: 150, radius: 8 },
        { type: 'text', name: 'Episode 08', text: 'PODCAST · EPISODE 08', x: 120, y: 226, fontSize: 11, fill: '#6b7a73' },
        { type: 'text', name: 'Title', text: 'Designing for the everyday', x: 120, y: 246, fontSize: 20, fontWeight: 700, fill: '#203a33' },
        { type: 'rect', name: 'Play button', x: 120, y: 284, w: 96, h: 32, radius: 16, fill: '#315c53' },
      ],
    },
    checks: [
      { label: 'Card layers are in an Auto Layout frame', test: app => containersOf(app).some(f => f.autoLayout && D(app).kids(f).filter(k => ['Cover', 'Episode 08', 'Title', 'Play button'].includes(k.name)).length >= 3) },
      { label: 'Cover uses an image fill', test: app => D(app).nodes().some(n => n.name === 'Cover' && n.fillType === 'image') },
      { label: 'A layer stretches with the card', test: app => D(app).nodes().some(n => {
        const p = n.parent && D(app).node(n.parent);
        return p && ((p.autoLayout && n.sizing === 'fill') || (!p.autoLayout && ['leftright', 'scale'].includes(n.constraints?.h)));
      }) },
      { label: 'The card is a component', test: app => D(app).nodes().some(c => c.type === 'component' && (c.autoLayout || D(app).descendants(c).some(d => d.autoLayout)) && D(app).descendants(c).some(d => d.name === 'Cover')) },
    ],
  },
  {
    id: 'figma-vase', app: 'Figma', title: 'Flower Vase', book: 'Flower Vase',
    goal: 'In a frame, illustrate a glass vase with a flower: make the vase shape semi-transparent (80% opacity or less), arrange at least five matching petals around a center, and draw at least two curved stems with the Pen tool.',
    setup: { nodes: [] },
    checks: [
      { label: 'Semi-transparent vase (≤ 80% opacity)', test: app => D(app).nodes().some(n => ['rect', 'ellipse', 'path'].includes(n.type) && n.opacity <= 0.8 && n.w * n.h >= 2500) },
      { label: 'Five or more petals around a center', test: app => {
        const ells = D(app).nodes().filter(n => n.type === 'ellipse');
        const groups = new Map();
        for (const e of ells) { const k = Math.round(e.w / 3) + 'x' + Math.round(e.h / 3); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
        return [...groups.values()].some(g => {
          if (g.length < 5) return false;
          const cx = g.reduce((s, e) => s + e.x + e.w / 2, 0) / g.length, cy = g.reduce((s, e) => s + e.y + e.h / 2, 0) / g.length;
          const d = g.map(e => Math.hypot(e.x + e.w / 2 - cx, e.y + e.h / 2 - cy));
          const mean = d.reduce((a, b) => a + b, 0) / d.length;
          const angles = new Set(g.map(e => Math.round(Math.atan2(e.y + e.h / 2 - cy, e.x + e.w / 2 - cx) / (Math.PI / 12))));
          return mean > 4 && d.every(x => Math.abs(x - mean) <= mean * 0.35) && angles.size >= 5;
        });
      } },
      { label: 'Two or more curved stems', test: app => D(app).nodes().filter(isCurved).length >= 2 },
      { label: 'Illustration sits in a frame', test: app => topFrames(app).some(f => { const d = D(app).descendants(f); return d.some(isCurved) && d.filter(n => n.type === 'ellipse').length >= 5; }) },
    ],
  },

  // ============================================================== Onshape
  {
    id: 'onshape-bracket', app: 'Onshape', title: 'Saddle Bracket', book: 'Saddle Bracket',
    goal: 'Model a pipe saddle bracket. On the Front plane sketch an 80 mm wide × 40 mm tall rectangle centered left-right on the origin with its bottom edge on the origin, and extrude it 30 mm. Cut a Ø40 mm semicircular notch centered on the middle of the bottom edge, then add two Ø8 mm mounting holes straight through the top.',
    setup: { features: [] },
    checks: [
      { label: 'Profile sketched on Front and extruded', test: app => feats(app).some(f => f.type === 'extrude' && f.op !== 'remove' && sketchOf(app, f)?.plane === 'Front') && !!bboxSize(app) },
      { label: 'Block is 80 × 30 × 40 mm', test: app => {
        const st = solid(app).stats();
        if (!st.bbox) return false;
        const [x, y, z] = st.bbox.size;
        return Math.abs(x - 80) <= 2 && Math.abs(y - 30) <= 2 && Math.abs(z - 40) <= 2;
      } },
      { label: 'Ø40 semicircular notch on the bottom edge', test: app => feats(app).some(f => {
        if (f.type !== 'extrude' || f.op !== 'remove') return false;
        const sk = sketchOf(app, f);
        if (!sk?.entities.some(e => e.kind === 'circle' && Math.abs(e.r * 2 - 40) <= 1.5)) return false;
        const fr = solid(app).removedFraction(f.id);
        return fr > 0.3 && fr < 0.7;
      }) },
      { label: 'Two Ø8 mounting holes through the top', test: app => {
        let holes = 0;
        for (const f of feats(app)) {
          if (f.type !== 'extrude' || f.op !== 'remove') continue;
          const sk = sketchOf(app, f);
          if (sk?.plane !== 'Top') continue;
          const n = sk.entities.filter(e => e.kind === 'circle' && Math.abs(e.r * 2 - 8) <= 1).length;
          if (n && solid(app).removedFraction(f.id) > 0.75) holes += n;
          for (const p of feats(app)) if (p.type === 'pattern' && p.feature === f.id && n) holes += n * (p.count - 1);
        }
        return holes >= 2;
      } },
    ],
  },
  {
    id: 'onshape-cam', app: 'Onshape', title: 'Geneva Cam', book: 'Geneva Wheel',
    goal: 'Model a Geneva wheel. Sketch a Ø80 mm circle centered on the origin on the Top plane and extrude it 10 mm. Cut one radial slot (a slot or rectangle about 8 mm wide) inward from the rim, then use a circular pattern around the vertical axis so there are at least four evenly spaced slots.',
    setup: { features: [] },
    checks: [
      { label: 'Ø80 × 10 mm disk', test: app => {
        const s = bboxSize(app);
        return !!s && Math.abs(s[0] - 80) <= 2 && Math.abs(s[1] - 80) <= 2 && Math.abs(s[2] - 10) <= 1.5 && feats(app).some(f => f.type === 'extrude' && sketchOf(app, f)?.entities.some(e => e.kind === 'circle'));
      } },
      { label: 'Radial slot cut in from the rim', test: app => feats(app).some(f => {
        if (f.type !== 'extrude' || f.op !== 'remove') return false;
        if (!sketchOf(app, f)?.entities.some(e => e.kind === 'slot' || e.kind === 'rect')) return false;
        const fr = solid(app).removedFraction(f.id);
        return fr > 0.15 && fr < 0.97;
      }) },
      { label: 'Circular pattern makes 4+ slots', test: app => feats(app).some(p => {
        if (p.type !== 'pattern' || p.count < 4 || p.axis !== 'Top') return false;
        const target = feats(app).find(f => f.id === p.feature);
        return target?.op === 'remove' && solid(app).removedFraction(p.id) > 0.1;
      }) },
    ],
  },
  {
    id: 'onshape-hub', app: 'Onshape', title: 'Hub', book: 'Wheel Hub',
    goal: 'Model a hub by revolving its half-profile: on the Front plane sketch a 30 × 30 mm rectangle from 10 mm to 40 mm right of the origin, resting on the origin, and revolve it about the vertical axis (Ø80 outer, Ø20 bore, 30 mm tall). Then cut at least three curved (arc) slots through the hub around its center, using a circular pattern if you like.',
    setup: { features: [] },
    checks: [
      { label: 'Revolved hub body', test: app => feats(app).some(f => f.type === 'revolve' && f.op !== 'remove') && !!bboxSize(app) },
      { label: 'Ø80 outer, Ø20 bore, 30 mm tall', test: app => {
        const s = bboxSize(app);
        if (!s || Math.abs(s[0] - 80) > 2 || Math.abs(s[1] - 80) > 2 || Math.abs(s[2] - 30) > 1.5) return false;
        const { inside } = solid(app);
        const z = (solid(app).stats().bbox.lo[2] + solid(app).stats().bbox.hi[2]) / 2;
        const ring = a => [11.5 * Math.cos(a), 11.5 * Math.sin(a), z];
        return !inside([0, 0, z]) && !inside([8.5, 0, z]) && [0, 1, 2, 3, 4, 5].filter(k => inside(ring(k * Math.PI / 3 + 0.2))).length >= 4;
      } },
      { label: 'Three or more curved slots cut through', test: app => {
        let slots = 0;
        for (const f of feats(app)) {
          if (f.type !== 'extrude' || f.op !== 'remove') continue;
          const n = sketchOf(app, f)?.entities.filter(e => e.kind === 'arcslot').length || 0;
          if (!n || solid(app).removedFraction(f.id) < 0.5) continue;
          slots += n;
          for (const p of feats(app)) if (p.type === 'pattern' && p.feature === f.id && solid(app).removedFraction(p.id) > 0.4) slots += n * (p.count - 1);
        }
        return slots >= 3;
      } },
    ],
  },

  // ============================================================ FL Studio
  {
    id: 'fl-beat', app: 'FL Studio', title: 'Beat', book: 'First Beat',
    goal: 'Program a drum beat in the Channel rack (at least four kicks, a clap or snare backbeat, and four or more hi-hats), add a Bass synth from the Browser and write a bass line of at least four notes in its Piano roll, then arrange the pattern in the Playlist so the beat and bass play for at least four bars.',
    setup: { channels: ['Kick', 'Clap', 'Hat', 'Snare'], patterns: [{ name: 'Pattern 1' }], view: 'Channel rack' },
    checks: [
      { label: 'Drum beat: kicks, backbeat and hats', test: app => app.state.patterns.some(p => drumCount(app, p, ['Kick']) >= 4 && drumCount(app, p, ['Clap', 'Snare']) >= 2 && drumCount(app, p, ['Hat', 'Open hat']) >= 4) },
      { label: 'Bass line of four or more notes', test: app => app.state.patterns.some(p => chanByInst(app, 'Bass synth').some(c => notesOf(p, c).length >= 4)) },
      { label: 'Beat and bass arranged for 4+ bars', test: app => {
        const bars = kind => {
          const s = new Set();
          for (const clip of app.state.clips) {
            const p = app.q.pattern(clip.pattern);
            const ok = kind === 'drums' ? drumCount(app, p, ['Kick']) >= 1 : chanByInst(app, 'Bass synth').some(c => notesOf(p, c).length);
            if (ok) for (let b = clip.bar; b < clip.bar + clip.len; b++) s.add(b);
          }
          return s;
        };
        const d = bars('drums'), b = bars('bass');
        return [...d].filter(x => b.has(x)).length >= 4;
      } },
    ],
  },
  {
    id: 'fl-melody', app: 'FL Studio', title: 'Melody', book: 'Melody Sketch',
    goal: 'Write a melody for the Lead synth in the Piano roll: at least eight notes using four or more different pitches, with at least two different note lengths and three or more different velocities for dynamics. Then place the pattern in the Playlist.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth'],
      patterns: [{ name: 'Pattern 1', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] } }],
      view: 'Channel rack',
    },
    checks: [
      { label: 'Eight or more lead notes, four or more pitches', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => notesOf(p, c).length >= 8 && new Set(notesOf(p, c).map(n => n.pitch)).size >= 4)) },
      { label: 'Two or more note lengths', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => new Set(notesOf(p, c).map(n => n.len)).size >= 2)) },
      { label: 'Three or more velocities (dynamics)', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => new Set(notesOf(p, c).map(n => n.vel)).size >= 3)) },
      { label: 'Melody placed in the Playlist', test: app => app.state.clips.some(cl => chanByInst(app, 'Lead synth').some(c => notesOf(app.q.pattern(cl.pattern), c).length >= 1)) },
    ],
  },
  {
    id: 'fl-song', app: 'FL Studio', title: 'Song Track', book: 'Song Arrangement',
    goal: 'Arrange the Beat, Bass and Melody patterns into a song in the Playlist: use all three patterns, give each pattern its own track, make the song at least 16 bars long, and start with fewer parts than the busiest section so the song builds up.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Bass', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 6, len: 2, vel: 90 }, { pitch: 39, start: 8, len: 3, vel: 100 }, { pitch: 41, start: 12, len: 4, vel: 95 }] } },
        { name: 'Melody', notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 75, start: 2, len: 2, vel: 90 }, { pitch: 79, start: 4, len: 4, vel: 110 }, { pitch: 77, start: 8, len: 2, vel: 85 }, { pitch: 75, start: 10, len: 2, vel: 80 }, { pitch: 72, start: 12, len: 4, vel: 100 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }],
      view: 'Playlist',
    },
    checks: [
      { label: 'All three patterns are used', test: app => new Set(app.state.clips.map(c => c.pattern)).size >= 3 },
      { label: 'Song is at least 16 bars long', test: app => Math.max(0, ...app.state.clips.map(c => c.bar + c.len)) >= 16 },
      { label: 'Each pattern has its own track', test: app => {
        const byTrack = new Map();
        for (const c of app.state.clips) { if (!byTrack.has(c.track)) byTrack.set(c.track, new Set()); byTrack.get(c.track).add(c.pattern); }
        const pats = [...byTrack.values()];
        return pats.length >= 3 && pats.every(s => s.size === 1) && new Set(pats.map(s => [...s][0])).size === pats.length;
      } },
      { label: 'Intro builds up to a fuller section', test: app => {
        const end = Math.max(0, ...app.state.clips.map(c => c.bar + c.len));
        const active = b => new Set(app.state.clips.filter(c => b >= c.bar && b < c.bar + c.len).map(c => c.pattern)).size;
        const counts = Array.from({ length: end }, (_, b) => active(b));
        return end > 0 && counts[0] >= 1 && counts[0] < Math.max(...counts);
      } },
    ],
  },
  {
    id: 'fl-mixer', app: 'FL Studio', title: 'Mixer', book: 'Mixdown',
    goal: 'Mix the song: route at least four channels to their own Mixer inserts, put Fruity Reeverb 2 and Fruity Delay 3 on inserts that have instruments routed to them, and balance the levels by moving at least two insert faders (keep every fader at +3 dB or below).',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Music', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 4, vel: 100 }, { pitch: 39, start: 8, len: 4, vel: 100 }], 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 76, start: 4, len: 2, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }, { pattern: 1, track: 0, bar: 1, len: 1 }, { pattern: 1, track: 0, bar: 2, len: 1 }, { pattern: 1, track: 0, bar: 3, len: 1 }, { pattern: 2, track: 1, bar: 0, len: 1 }, { pattern: 2, track: 1, bar: 2, len: 1 }],
      mode: 'song',
      view: 'Mixer',
    },
    checks: [
      { label: 'Four or more channels on their own inserts', test: app => {
        const routed = chans(app).filter(c => c.insert > 0);
        const counts = {};
        routed.forEach(c => { counts[c.insert] = (counts[c.insert] || 0) + 1; });
        return routed.filter(c => counts[c.insert] === 1).length >= 4;
      } },
      { label: 'Reverb on a routed insert', test: app => app.state.inserts.some((ins, i) => i > 0 && ins.fx.some(f => /Reeverb/.test(f.name)) && chans(app).some(c => c.insert === i)) },
      { label: 'Delay on a routed insert', test: app => app.state.inserts.some((ins, i) => i > 0 && ins.fx.some(f => /Delay/.test(f.name)) && chans(app).some(c => c.insert === i)) },
      { label: 'Levels balanced (2+ faders moved, none above +3 dB)', test: app => {
        const db = v => app.q.faderToDb(v);
        const moved = app.state.inserts.filter((ins, i) => i > 0 && chans(app).some(c => c.insert === i) && Math.abs(db(ins.vol)) >= 1).length;
        return moved >= 2 && app.state.inserts.every(ins => db(ins.vol) <= 3.05);
      } },
    ],
  },
];

export function evaluate(task, app) {
  return task.checks.map(c => {
    try { return !!c.test(app); } catch (e) { void isErr; return false; }
  });
}

export const APP_ORDER = ['Figma', 'Onshape', 'FL Studio', 'Excel', 'Excel practice'];
