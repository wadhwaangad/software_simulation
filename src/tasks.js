// Task catalog. Each task seeds a simulated application (`setup`) and grades
// the learner's work with `checks` that inspect real application state — the
// computed spreadsheet, the layer tree, the note grid, the solid geometry —
// never which buttons were pressed.
//
// The first tasks of each app follow Appendix C of DigitalCoach (Figma,
// Onshape, FL Studio, Excel); instructions are paraphrased and checks are this
// project's own. The rest widen the catalog across task types (`kind`): many
// start from an existing file that has to be fixed, changed, cleaned up,
// analysed or presented rather than built from scratch.

import { functionsUsed, refsUsed, isErr } from './apps/formula.js';

// Task types. Every task has one; the UI shows it and runs can be scoped to it.
export const KINDS = {
  build: { label: 'Build', blurb: 'Create something new from a specification.' },
  modify: { label: 'Modify', blurb: 'Change existing work to meet a new requirement.' },
  fix: { label: 'Fix', blurb: 'Find and repair the mistakes in a broken file.' },
  analyze: { label: 'Analyze', blurb: 'Work out answers from the data or model.' },
  cleanup: { label: 'Clean up', blurb: 'Tidy and organize messy input.' },
  present: { label: 'Present', blurb: 'Format and visualize results for an audience.' },
};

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

const sheetVal = (app, sheet, ref) => {
  const m = /^([A-Z])(\d+)$/.exec(ref);
  return app.q.evaluator().value(app.q.sheet(sheet)?.name ?? sheet, Number(m[2]) - 1, m[1].charCodeAt(0) - 65);
};
const fmtOf = (app, sheet, ref) => app.q.sheet(sheet)?.fmt[ref] || {};
const cellsIn = (r0, r1, cols) => rows(r0, r1).flatMap(r => cols.map(c => c + r));
const noErrors = (app, sheet, refs) => refs.every(ref => !isErr(sheetVal(app, sheet, ref)));

// Design helpers
const D = app => app.q;
const DEFAULT_NAME = /^(Rectangle|Ellipse|Text|Vector|Frame|Group|Component) \d+$/;
const byLayerName = (app, name, root) => (root ? D(app).descendants(root) : D(app).nodes()).filter(n => n.name.trim().toLowerCase() === name.toLowerCase());
const luminance = hex => {
  const m = /^#?([0-9a-f]{6})/i.exec(hex || '');
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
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
const bbox = app => solid(app).stats().bbox;
const inside = (app, p) => solid(app).inside(p);
// Material all around a circle of radius r about (cx, cy) at height z (in the XY plane).
const ringSolid = (app, cx, cy, r, z, n = 12) => Array.from({ length: n }, (_, k) => k * 2 * Math.PI / n).every(a => inside(app, [cx + r * Math.cos(a), cy + r * Math.sin(a), z]));
// A vertical hole: empty along its axis at several heights, solid just outside its radius.
const throughHole = (app, cx, cy, d) => {
  const b = bbox(app);
  if (!b) return false;
  const [z0, z1] = [b.lo[2], b.hi[2]];
  return [0.1, 0.5, 0.9].every(t => !inside(app, [cx, cy, z0 + t * (z1 - z0)])) && ringSolid(app, cx, cy, d / 2 + 1.5, (z0 + z1) / 2);
};
const centeredXY = (app, tol = 2) => { const b = bbox(app); return !!b && Math.abs(b.lo[0] + b.hi[0]) / 2 <= tol && Math.abs(b.lo[1] + b.hi[1]) / 2 <= tol; };

// More DAW helpers
const C_MINOR = new Set([0, 2, 3, 5, 7, 8, 10]);
const stepSet = (app, p, name) => new Set(stepsOf(p, chans(app).find(c => c.name === name)));
const sameSet = (a, b) => a.size === b.length && b.every(x => a.has(x));
const patByName = (app, name) => app.state.patterns.find(p => p.name.toLowerCase() === name.toLowerCase());
const dbOf = (app, v) => app.q.faderToDb(v);

export const TASKS = [
  // ============================================================== Excel
  {
    id: 'excel-sumifs', kind: 'build', app: 'Excel', title: 'SUMIFS Revenue Analysis', book: 'Regional Revenue',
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
    id: 'excel-vlookup', kind: 'build', app: 'Excel', title: 'VLOOKUP Price Lookup', book: 'Order Lines',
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
    id: 'excel-pivot', kind: 'analyze', app: 'Excel', title: 'Pivot Table & Charts', book: 'Sales by Rep',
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
      { label: 'A column or bar chart shows the regional totals', test: (app, setup) => {
        const source = setup.sheets.find(s => s.name === 'Sales');
        const [headers, ...sales] = source.rows;
        const regionCol = headers.indexOf('Region'), revenueCol = headers.indexOf('Revenue');
        const totals = new Map();
        for (const row of sales) {
          const region = row[regionCol];
          totals.set(region, (totals.get(region) || 0) + row[revenueCol]);
        }
        return app.q.charts().some(ch => {
          if (!['column', 'bar'].includes(ch.type)) return false;
          const data = app.q.chartSeries(ch);
          if (!data || data.categories.length !== totals.size || new Set(data.categories).size !== totals.size) return false;
          return data.series.some(series => data.categories.every((region, i) => near(series.values[i], totals.get(region))));
        });
      } },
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
    id: 'sales', kind: 'analyze', app: 'Excel', group: 'Excel practice', title: 'Monthly sales summary', book: 'Q2 Regional Sales',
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
    id: 'budget', kind: 'analyze', app: 'Excel', group: 'Excel practice', title: 'Department budget review', book: 'Department Budget',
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
    id: 'inventory', kind: 'build', app: 'Excel', group: 'Excel practice', title: 'Stockroom inventory triage', book: 'Stockroom Inventory',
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
    id: 'project', kind: 'build', app: 'Excel', group: 'Excel practice', title: 'Project status board', book: 'Launch Project Board',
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
  {
    id: 'excel-fix-commission', kind: 'fix', app: 'Excel', title: 'Fix the Commission Report', book: 'Sales Commission',
    goal: 'This commission report was filled down carelessly and its numbers are wrong. Find and fix the errors: every rep\'s commission (column C) must be their Sales × the commission rate in G1, the total in B9 must include every rep, and Share of sales (column D) must show each rep\'s share of the total, with no error values left in the report.',
    setup: {
      sheets: [{
        name: 'Commission',
        colW: { A: 90, B: 96, C: 110, D: 110, E: 30, F: 130, G: 70 },
        rows: [
          ['Rep', 'Sales', 'Commission', 'Share of sales', '', 'Commission rate', 0.06],
          ['Avery', 18400, '=B2*G1', '=B2/B9'],
          ['Blake', 22950, '=B3*G2', '=B3/B10'],
          ['Casey', 15300, '=B4*G3', '=B4/B11'],
          ['Devon', 27100, '=B5*G4', '=B5/B12'],
          ['Emery', 19850, '=B6*G5', '=B6/B13'],
          ['Finley', 24600, '=B7*G6', '=B7/B14'],
          [],
          ['Total', '=SUM(B2:B6)', '=SUM(C2:C7)'],
        ],
        fmt: { G1: { num: 'percent', fill: '#fff4cc' }, A9: { bold: true }, B9: { bold: true }, C9: { bold: true }, ...Object.fromEntries(rows(2, 7).map(r => ['D' + r, { num: 'percent', decimals: 1 }])) },
      }],
    },
    checks: [
      { label: 'Every commission is Sales × the rate in G1', test: sheetCheck(({ val, raw }) => rows(2, 7).every(r => near(val('Commission', 'C' + r), val('Commission', 'B' + r) * val('Commission', 'G1')) && refsUsed(raw('Commission', 'C' + r)).includes('G1'))) },
      { label: 'B9 totals the sales of every rep', test: sheetCheck(({ val, raw }) => isFormula(raw('Commission', 'B9')) && near(val('Commission', 'B9'), rows(2, 7).reduce((s, r) => s + val('Commission', 'B' + r), 0))) },
      { label: 'Shares of sales are correct', test: sheetCheck(({ val }) => {
        const total = rows(2, 7).reduce((s, r) => s + val('Commission', 'B' + r), 0);
        return rows(2, 7).every(r => near(val('Commission', 'D' + r), val('Commission', 'B' + r) / total, 0.0005));
      }) },
      { label: 'No error values remain', test: app => noErrors(app, 'Commission', cellsIn(1, 9, ['A', 'B', 'C', 'D', 'G'])) && near(sheetVal(app, 'Commission', 'C9'), sheetVal(app, 'Commission', 'B9') * sheetVal(app, 'Commission', 'G1')) },
    ],
  },
  {
    id: 'excel-fix-lookups', kind: 'fix', app: 'Excel', title: 'Repair Broken Lookups', book: 'Kitchen Invoice',
    goal: 'The invoice lookups are broken: some descriptions show #N/A and the unit prices are wrong. Fix the formulas so every line shows the right Description and Unit price from the Catalog sheet (exact matches), every Line total is Qty × Unit price, and E10 shows the invoice total.',
    setup: {
      sheets: [
        {
          name: 'Invoice',
          colW: { A: 84, B: 50, C: 120, D: 90, E: 96 },
          rows: [
            ['Item code', 'Qty', 'Description', 'Unit price', 'Line total'],
            ...[['M-105', 4], ['P-480', 1], ['K-210', 2], ['B-060', 6], ['S-120', 3], ['T-330', 1], ['L-390', 2], ['C-240', 10]].map(([code, qty], i) => {
              const r = i + 2;
              return [code, qty, `=VLOOKUP(A${r},Catalog!A${r}:C${r + 7},2,FALSE)`, `=VLOOKUP(A${r},Catalog!$A$2:$C$9,2)`, `=B${r}*D${r}`];
            }),
            ['Total'],
          ],
          fmt: { A10: { bold: true }, E10: { bold: true, fill: '#fff4cc' } },
        },
        {
          name: 'Catalog',
          colW: { A: 84, B: 120, C: 80 },
          rows: [
            ['Code', 'Description', 'Price'],
            ['K-210', 'Kettle', 34], ['M-105', 'Mug', 9.5], ['T-330', 'Teapot', 28], ['S-120', 'Spoon set', 12],
            ['P-480', 'Pan', 45], ['B-060', 'Bowl', 7.25], ['C-240', 'Coaster pack', 6], ['L-390', 'Ladle', 11],
          ],
        },
      ],
    },
    checks: [
      { label: 'Every description matches the catalog', test: sheetCheck(({ val }) => {
        const cat = new Map(rows(2, 9).map(r => [val('Catalog', 'A' + r), val('Catalog', 'B' + r)]));
        return rows(2, 9).every(r => textEq(val('Invoice', 'C' + r), cat.get(val('Invoice', 'A' + r))));
      }) },
      { label: 'Every unit price matches the catalog', test: sheetCheck(({ val }) => {
        const cat = new Map(rows(2, 9).map(r => [val('Catalog', 'A' + r), val('Catalog', 'C' + r)]));
        return rows(2, 9).every(r => near(val('Invoice', 'D' + r), cat.get(val('Invoice', 'A' + r))));
      }) },
      { label: 'Line totals and the invoice total in E10 are right', test: sheetCheck(({ val, raw }) => {
        const lines = rows(2, 9).map(r => val('Invoice', 'B' + r) * val('Invoice', 'D' + r));
        return lines.every((t, i) => near(val('Invoice', 'E' + (i + 2)), t)) && isFormula(raw('Invoice', 'E10')) && near(val('Invoice', 'E10'), lines.reduce((a, b) => a + b, 0));
      }) },
      { label: 'No #N/A or other errors on the invoice', test: app => noErrors(app, 'Invoice', cellsIn(2, 10, ['C', 'D', 'E'])) && typeof sheetVal(app, 'Invoice', 'D2') === 'number' },
    ],
  },
  {
    id: 'excel-clean-contacts', kind: 'cleanup', app: 'Excel', title: 'Clean Up a Contact List', book: 'Customer Contacts',
    goal: 'The contact list was pasted from several systems, so names, emails and cities have stray spaces and mixed capitals. With formulas (so they update if the raw data changes), fill D2:D9 with clean names in Proper Case with no extra spaces, E2:E9 with clean emails in lower case with no spaces, and F2:F9 with clean cities in Proper Case. Then count the Toronto contacts in I1 with a formula.',
    setup: {
      sheets: [{
        name: 'Contacts',
        colW: { A: 130, B: 200, C: 100, D: 120, E: 180, F: 100, G: 20, H: 140, I: 60 },
        rows: [
          ['Name (raw)', 'Email (raw)', 'City (raw)', 'Clean name', 'Clean email', 'Clean city', '', 'Contacts in Toronto'],
          ['  aLICE   smith', 'Alice.Smith@Example.COM ', ' toronto'],
          ['BOB JONES ', ' bob.jones@example.com', 'Vancouver'],
          ['carla   diaz', 'CARLA.DIAZ@EXAMPLE.COM', 'TORONTO '],
          ['dev patel', 'Dev.Patel@example.com', 'montreal'],
          ['  erin o\'neil', 'erin.oneil@EXAMPLE.com  ', ' Toronto'],
          ['FRANK  LI', 'frank.li@example.com', 'vancouver '],
          ['grace kim ', ' GRACE.KIM@example.com', 'Toronto'],
          ['  hiro tanaka ', 'Hiro.Tanaka@Example.com', 'MONTREAL'],
        ],
        fmt: { I1: { fill: '#fff4cc' } },
      }],
    },
    checks: [
      { label: 'Names are trimmed and in Proper Case', test: sheetCheck(({ val }) => ['Alice Smith', 'Bob Jones', 'Carla Diaz', 'Dev Patel', 'Erin O\'Neil', 'Frank Li', 'Grace Kim', 'Hiro Tanaka'].every((n, i) => val('Contacts', 'D' + (i + 2)) === n)) },
      { label: 'Emails are trimmed and lower case', test: sheetCheck(({ val }) => rows(2, 9).every(r => val('Contacts', 'E' + r) === String(val('Contacts', 'B' + r)).trim().toLowerCase())) },
      { label: 'Cities are trimmed and in Proper Case', test: sheetCheck(({ val }) => rows(2, 9).every(r => { const c = String(val('Contacts', 'C' + r)).trim().toLowerCase(); return val('Contacts', 'F' + r) === c[0].toUpperCase() + c.slice(1); })) },
      { label: 'Clean columns are formulas', test: sheetCheck(({ raw }) => cellsIn(2, 9, ['D', 'E', 'F']).every(ref => isFormula(raw('Contacts', ref)))) },
      { label: 'I1 counts 4 Toronto contacts with a formula', test: sheetCheck(({ val, raw }) => isFormula(raw('Contacts', 'I1')) && val('Contacts', 'I1') === 4) },
    ],
  },
  {
    id: 'excel-analyze-staff', kind: 'analyze', app: 'Excel', title: 'Answer Questions About Staff Data', book: 'Staff Directory',
    goal: 'HR has five questions about the staff table (A1:E13). Answer each one in the yellow cells H2:H6 with a formula, so the answers update when the data changes: the average Engineering salary, how many people are rated 4 or higher, who is paid the most, the median salary, and how many Sales staff started before 2020.',
    setup: {
      sheets: [{
        name: 'Staff',
        colW: { A: 80, B: 104, C: 80, D: 76, E: 60, F: 24, G: 270, H: 110 },
        rows: [
          ['Name', 'Department', 'Salary', 'Start year', 'Rating', '', 'Question', 'Answer'],
          ['Avery', 'Engineering', 98000, 2018, 4, '', 'Average Engineering salary'],
          ['Blake', 'Sales', 64000, 2021, 3, '', 'Staff rated 4 or higher'],
          ['Casey', 'Engineering', 105000, 2016, 5, '', 'Highest-paid person'],
          ['Devon', 'Marketing', 71000, 2019, 4, '', 'Median salary'],
          ['Emery', 'Sales', 69000, 2017, 4, '', 'Sales staff who started before 2020'],
          ['Finley', 'Engineering', 87000, 2022, 3], ['Gray', 'Support', 52000, 2020, 2], ['Harper', 'Sales', 72000, 2019, 5],
          ['Indy', 'Marketing', 66000, 2023, 3], ['Jules', 'Engineering', 112000, 2015, 4], ['Kai', 'Support', 55000, 2018, 3], ['Lane', 'Sales', 61000, 2022, 4],
        ],
        fmt: Object.fromEntries(rows(2, 6).map(r => ['H' + r, { fill: '#fff4cc' }])),
      }],
    },
    checks: (() => {
      const data = val => rows(2, 13).map(r => ({ name: val('Staff', 'A' + r), dept: val('Staff', 'B' + r), pay: val('Staff', 'C' + r), year: val('Staff', 'D' + r), rating: val('Staff', 'E' + r) }));
      const answer = (cell, label, expected, cmp = near) => ({ label, test: sheetCheck(({ val, raw }) => isFormula(raw('Staff', cell)) && cmp(val('Staff', cell), expected(data(val)))) });
      return [
        answer('H2', 'H2: average Engineering salary', d => { const e = d.filter(x => x.dept === 'Engineering'); return e.reduce((s, x) => s + x.pay, 0) / e.length; }),
        answer('H3', 'H3: number of staff rated 4 or higher', d => d.filter(x => x.rating >= 4).length),
        answer('H4', 'H4: name of the highest-paid person', d => d.reduce((a, b) => (b.pay > a.pay ? b : a)).name, textEq),
        answer('H5', 'H5: median salary', d => { const s = d.map(x => x.pay).sort((a, b) => a - b); return (s[5] + s[6]) / 2; }),
        answer('H6', 'H6: Sales staff who started before 2020', d => d.filter(x => x.dept === 'Sales' && x.year < 2020).length),
      ];
    })(),
  },
  {
    id: 'excel-present-report', kind: 'present', app: 'Excel', title: 'Prepare a Report for Leadership', book: 'Monthly P&L',
    goal: 'Get the monthly report ready for the leadership meeting. Calculate Profit (Revenue − Costs) and Margin (Profit ÷ Revenue) for every month, and fill the Total row (row 14) — its margin must come from the totals, not an average of the months. Format Revenue, Costs and Profit as currency and Margin as a percentage, make the Total row bold, and add a line chart of Revenue and Profit by month.',
    setup: {
      sheets: [{
        name: 'Report',
        colW: { A: 70, B: 100, C: 100, D: 100, E: 80 },
        rows: [
          ['Month', 'Revenue', 'Costs', 'Profit', 'Margin'],
          ...[['Jan', 42000, 31500], ['Feb', 39800, 30900], ['Mar', 45600, 33100], ['Apr', 47200, 34800], ['May', 51300, 36200], ['Jun', 49900, 35700],
            ['Jul', 46100, 34900], ['Aug', 44800, 34100], ['Sep', 50200, 35600], ['Oct', 53800, 37400], ['Nov', 58600, 40300], ['Dec', 61900, 42800]],
          ['Total'],
        ],
      }],
    },
    checks: [
      { label: 'Profit and Margin are calculated for every month', test: sheetCheck(({ val, raw }) => rows(2, 13).every(r => {
        const rev = val('Report', 'B' + r), cost = val('Report', 'C' + r);
        return isFormula(raw('Report', 'D' + r)) && isFormula(raw('Report', 'E' + r)) && near(val('Report', 'D' + r), rev - cost) && near(val('Report', 'E' + r), (rev - cost) / rev, 0.0005);
      })) },
      { label: 'Total row sums the months; margin comes from the totals', test: sheetCheck(({ val }) => {
        const sum = c => rows(2, 13).reduce((s, r) => s + val('Report', c + r), 0);
        return near(val('Report', 'B14'), sum('B')) && near(val('Report', 'C14'), sum('C')) && near(val('Report', 'D14'), sum('B') - sum('C')) && near(val('Report', 'E14'), (sum('B') - sum('C')) / sum('B'), 0.0005);
      }) },
      { label: 'Revenue, Costs and Profit formatted as currency', test: app => cellsIn(2, 14, ['B', 'C', 'D']).every(ref => fmtOf(app, 'Report', ref).num === 'currency') },
      { label: 'Margin formatted as a percentage', test: app => cellsIn(2, 14, ['E']).every(ref => fmtOf(app, 'Report', ref).num === 'percent') },
      { label: 'Total row is bold', test: app => ['A', 'B', 'C', 'D', 'E'].every(c => fmtOf(app, 'Report', c + '14').bold) },
      { label: 'Line chart of Revenue and Profit by month', test: app => app.q.charts().some(ch => {
        if (ch.type !== 'line') return false;
        const s = app.q.chartSeries(ch);
        return s && s.categories.length === 12 && s.categories[0] === 'Jan' && ['Revenue', 'Profit'].every(n => s.series.some(x => x.name === n && x.values.some(v => v > 0)));
      }) },
    ],
  },
  {
    id: 'excel-loan', kind: 'build', app: 'Excel', title: 'Loan Repayment Schedule', book: 'Car Loan',
    goal: 'Build a repayment schedule for this loan. In B4 calculate the monthly payment with PMT so it shows as a positive amount. Then fill the 24-month schedule in rows 7–30: the first opening balance is the loan amount; each month\'s interest is the opening balance × the annual rate ÷ 12; principal is the payment − interest; closing balance is opening − principal; and each month opens with the previous month\'s closing balance. Month 24 should close at 0.',
    setup: {
      sheets: [{
        name: 'Loan',
        headerRow: false,
        colW: { A: 120, B: 120, C: 100, D: 100, E: 120 },
        rows: [
          ['Loan amount', 25000], ['Annual rate', 0.06], ['Years', 2], ['Monthly payment', ''], [],
          ['Month', 'Opening balance', 'Interest', 'Principal', 'Closing balance'],
          ...rows(1, 24).map(m => [m]),
        ],
        fmt: {
          A1: { bold: true }, A2: { bold: true }, A3: { bold: true }, A4: { bold: true }, B1: { num: 'currency' }, B2: { num: 'percent', decimals: 1 }, B4: { num: 'currency', fill: '#fff4cc' },
          ...Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(c => [c + '6', { bold: true, fill: '#e2efe7' }])),
        },
      }],
    },
    checks: (() => {
      const pmt = val => { const r = val('Loan', 'B2') / 12, n = val('Loan', 'B3') * 12, p = val('Loan', 'B1'); return r * p / (1 - (1 + r) ** -n); };
      return [
        { label: 'B4 shows the monthly payment from PMT', test: sheetCheck(({ val, raw }) => functionsUsed(raw('Loan', 'B4')).includes('PMT') && near(val('Loan', 'B4'), pmt(val), 0.02)) },
        { label: 'Interest uses the locked annual rate every month', test: sheetCheck(({ val, raw }) => rows(7, 30).every(r => refsUsed(raw('Loan', 'C' + r)).includes('B2') && typeof val('Loan', 'B' + r) === 'number' && near(val('Loan', 'C' + r), val('Loan', 'B' + r) * val('Loan', 'B2') / 12, 0.02))) },
        { label: 'Balances roll forward month to month', test: sheetCheck(({ val, raw }) => isFormula(raw('Loan', 'B7')) && near(val('Loan', 'B7'), val('Loan', 'B1')) && rows(7, 30).every(r =>
          near(val('Loan', 'D' + r), val('Loan', 'B4') - val('Loan', 'C' + r), 0.02) && near(val('Loan', 'E' + r), val('Loan', 'B' + r) - val('Loan', 'D' + r), 0.02) && (r === 7 || (isFormula(raw('Loan', 'B' + r)) && near(val('Loan', 'B' + r), val('Loan', 'E' + (r - 1)), 0.02))))) },
        { label: 'The loan is paid off after 24 months', test: sheetCheck(({ val }) => near(val('Loan', 'E30'), 0, 0.05) && near(val('Loan', 'B30'), val('Loan', 'D30'), 0.05)) },
      ];
    })(),
  },
  {
    id: 'excel-modify-tracker', kind: 'modify', app: 'Excel', title: 'Add a Month to the Sales Tracker', book: 'Regional Tracker',
    goal: 'April\'s numbers have arrived on the April sheet, in a different order. Bring them into column E of the Tracker with a lookup, update the Total column so it includes April, add Growth in column G as April vs March ((Apr − Mar) ÷ Mar) formatted as a percentage, and finally sort the regions by Total, highest first.',
    setup: {
      sheets: [
        {
          name: 'Tracker',
          colW: { A: 90, B: 76, C: 76, D: 76, E: 76, F: 86, G: 80 },
          rows: [
            ['Region', 'Jan', 'Feb', 'Mar', 'Apr', 'Total', 'Growth'],
            ['North', 1200, 1450, 1320, '', '=SUM(B2:D2)'], ['South', 980, 1100, 1250, '', '=SUM(B3:D3)'], ['East', 1560, 1420, 1670, '', '=SUM(B4:D4)'],
            ['West', 1120, 1280, 1190, '', '=SUM(B5:D5)'], ['Central', 1390, 1510, 1460, '', '=SUM(B6:D6)'],
          ],
        },
        { name: 'April', colW: { A: 90, B: 90 }, rows: [['Region', 'April sales'], ['West', 1400], ['East', 1820], ['Central', 1300], ['North', 1510], ['South', 1190]] },
      ],
    },
    checks: (() => {
      const JAN = { North: 1200, South: 980, East: 1560, West: 1120, Central: 1390 };
      const APR = { West: 1400, East: 1820, Central: 1300, North: 1510, South: 1190 };
      return [
        { label: 'April figures looked up from the April sheet', test: sheetCheck(({ val, raw }) => rows(2, 6).every(r => near(val('Tracker', 'E' + r), APR[val('Tracker', 'A' + r)]) && /april!/i.test(raw('Tracker', 'E' + r)))) },
        { label: 'Totals include January to April', test: sheetCheck(({ val, raw }) => rows(2, 6).every(r => isFormula(raw('Tracker', 'F' + r)) && typeof val('Tracker', 'E' + r) === 'number' && near(val('Tracker', 'F' + r), ['B', 'C', 'D', 'E'].reduce((s, c) => s + val('Tracker', c + r), 0)))) },
        { label: 'Growth vs March is right and shown as a percentage', test: app => rows(2, 6).every(r => {
          const v = c => sheetVal(app, 'Tracker', c + r);
          return typeof v('E') === 'number' && near(v('G'), (v('E') - v('D')) / v('D'), 0.0005) && fmtOf(app, 'Tracker', 'G' + r).num === 'percent';
        }) },
        { label: 'Regions sorted by Total, highest first, rows intact', test: sheetCheck(({ val }) => {
          const t = rows(2, 6).map(r => val('Tracker', 'F' + r));
          return rows(2, 6).every(r => val('Tracker', 'B' + r) === JAN[val('Tracker', 'A' + r)] && typeof val('Tracker', 'E' + r) === 'number') && t.every((x, i) => i === 0 || t[i - 1] >= x);
        }) },
      ];
    })(),
  },

  // ============================================================== Figma
  {
    id: 'figma-poster', kind: 'build', app: 'Figma', title: 'Community Event Poster', book: 'Community Poster',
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
    id: 'figma-potion', kind: 'build', app: 'Figma', title: 'Potion Bottle', book: 'Potion Bottle',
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
    id: 'figma-loading', kind: 'build', app: 'Figma', title: 'Loading Animation', book: 'Loading Spinner',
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
    id: 'figma-card', kind: 'modify', app: 'Figma', title: 'Responsive Card', book: 'Podcast Card',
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
    id: 'figma-vase', kind: 'build', app: 'Figma', title: 'Flower Vase', book: 'Flower Vase',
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
  {
    id: 'figma-fix-buttons', kind: 'fix', app: 'Figma', title: 'Fix Inconsistent Buttons', book: 'Toolbar Buttons',
    goal: 'The three buttons in the Toolbar frame (Save, Share and Export) were nudged by hand and no longer match. Make them consistent: all exactly 120 × 40, all the same blue as Save (#0D99FF), top edges aligned, and equal spacing between them. Keep them inside the Toolbar frame.',
    setup: {
      nodes: [{
        type: 'frame', name: 'Toolbar', x: 0, y: 0, w: 520, h: 120, fill: '#ffffff', children: [
          { type: 'rect', name: 'Save', x: 24, y: 40, w: 120, h: 40, radius: 8, fill: '#0d99ff' },
          { type: 'rect', name: 'Share', x: 160, y: 46, w: 104, h: 36, radius: 8, fill: '#0b8de6' },
          { type: 'rect', name: 'Export', x: 300, y: 38, w: 128, h: 44, radius: 8, fill: '#0d99ff' },
        ],
      }],
    },
    checks: (() => {
      const buttons = app => {
        const bar = byLayerName(app, 'Toolbar').find(n => n.type === 'frame');
        const list = bar && ['Save', 'Share', 'Export'].map(n => byLayerName(app, n, bar)[0]);
        return list && list.every(Boolean) ? list : null;
      };
      return [
        { label: 'All three buttons are 120 × 40', test: app => buttons(app)?.every(b => Math.abs(b.w - 120) <= 0.5 && Math.abs(b.h - 40) <= 0.5) },
        { label: 'All buttons use #0D99FF', test: app => buttons(app)?.every(b => b.fill?.toLowerCase().slice(0, 7) === '#0d99ff' && b.fillType !== 'image') },
        { label: 'Top edges aligned', test: app => { const b = buttons(app); return !!b && Math.max(...b.map(x => x.y)) - Math.min(...b.map(x => x.y)) <= 0.5; } },
        { label: 'Equal spacing between the buttons', test: app => {
          const b = buttons(app)?.slice().sort((p, q) => p.x - q.x);
          if (!b) return false;
          const gaps = [b[1].x - (b[0].x + b[0].w), b[2].x - (b[1].x + b[1].w)];
          return gaps.every(g => g > 0) && Math.abs(gaps[0] - gaps[1]) <= 1;
        } },
      ];
    })(),
  },
  {
    id: 'figma-fix-header', kind: 'fix', app: 'Figma', title: 'Fix a Header That Breaks When Resized', book: 'Responsive Header',
    goal: 'The Header frame breaks when it gets wider: the Menu button drifts away from the right edge and the Search bar doesn\'t grow. Fix the constraints so Logo stays pinned to the left, Menu stays pinned to the right, and Search stretches with the frame (Left & right). Then resize the Header to 800 wide to check that the layout holds.',
    setup: {
      nodes: [{
        type: 'frame', name: 'Header', x: 0, y: 0, w: 400, h: 64, fill: '#ffffff', children: [
          { type: 'rect', name: 'Logo', x: 16, y: 16, w: 32, h: 32, radius: 6, fill: '#315c53' },
          { type: 'rect', name: 'Search', x: 64, y: 16, w: 272, h: 32, radius: 16, fill: '#eeeeee' },
          { type: 'rect', name: 'Menu', x: 352, y: 16, w: 32, h: 32, radius: 6, fill: '#1e1e1e' },
        ],
      }],
    },
    checks: (() => {
      const part = (app, name) => { const h = byLayerName(app, 'Header').find(n => n.type === 'frame'); return h && { h, n: byLayerName(app, name, h)[0] }; };
      return [
        { label: 'Menu is constrained to the right', test: app => part(app, 'Menu')?.n?.constraints.h === 'right' },
        { label: 'Search stretches left & right', test: app => ['leftright', 'scale'].includes(part(app, 'Search')?.n?.constraints.h) },
        { label: 'At 800 wide the layout holds', test: app => {
          const m = part(app, 'Menu'), s = part(app, 'Search'), l = part(app, 'Logo');
          if (!m?.n || !s?.n || !l?.n) return false;
          const H = m.h;
          return Math.abs(H.w - 800) <= 2 && Math.abs(H.x + H.w - (m.n.x + m.n.w) - 16) <= 1.5 && Math.abs(l.n.x - H.x - 16) <= 1.5 && s.n.w >= 600 && m.n.w === 32;
        } },
      ];
    })(),
  },
  {
    id: 'figma-dark-mode', kind: 'modify', app: 'Figma', title: 'Make a Dark-Mode Variant', book: 'Summary Card',
    goal: 'Create a dark-mode version of the Light card: duplicate the frame, name the copy "Dark", give it a dark background, and make every text layer in it light so it stays readable. Keep the original Light card unchanged, and place the two cards side by side without overlapping.',
    setup: {
      nodes: [{
        type: 'frame', name: 'Light', x: 0, y: 0, w: 360, h: 220, fill: '#ffffff', radius: 12, children: [
          { type: 'text', name: 'Heading', text: 'Weekly summary', x: 24, y: 24, fontSize: 22, fontWeight: 700, fill: '#1e1e1e' },
          { type: 'text', name: 'Body', text: 'You completed 12 tasks this week.', x: 24, y: 64, fontSize: 14, fill: '#444444' },
          { type: 'text', name: 'Caption', text: '3 more than last week', x: 24, y: 88, fontSize: 12, fill: '#6b7a73' },
          { type: 'rect', name: 'Button', x: 24, y: 150, w: 140, h: 40, radius: 8, fill: '#0d99ff' },
        ],
      }],
    },
    checks: (() => {
      const card = (app, name) => topFrames(app).find(f => f.name.trim().toLowerCase() === name.toLowerCase());
      const texts = (app, f) => D(app).descendants(f).filter(n => n.type === 'text');
      return [
        { label: 'A "Dark" copy with the same layers', test: app => { const d = card(app, 'Dark'); return !!d && ['Heading', 'Body', 'Caption', 'Button'].every(n => byLayerName(app, n, d).length); } },
        { label: 'Dark card has a dark background', test: app => { const d = card(app, 'Dark'); return !!d && luminance(d.fill) < 0.05; } },
        { label: 'Every text in the Dark card is light', test: app => { const d = card(app, 'Dark'); return !!d && texts(app, d).length >= 3 && texts(app, d).every(t => luminance(t.fill) > 0.5); } },
        { label: 'Light card unchanged; cards don\'t overlap', test: app => {
          const l = card(app, 'Light'), d = card(app, 'Dark');
          return !!l && !!d && luminance(l.fill) > 0.9 && texts(app, l).every(t => luminance(t.fill) < 0.2) && !overlaps(l, d);
        } },
      ];
    })(),
  },
  {
    id: 'figma-cleanup-layers', kind: 'cleanup', app: 'Figma', title: 'Organize a Messy Layers Panel', book: 'Profile Header',
    goal: 'This profile header is a mess of default-named loose layers. Clean it up: delete the two stray layers that aren\'t part of the design (an invisible ellipse and a tiny rectangle far off to the side), give every remaining layer a descriptive name (no default names like "Rectangle 3"), group the avatar with the name and role text into a group called "Identity", and put everything in a frame called "Profile header".',
    setup: {
      view: { x: -60, y: -60, zoom: 1 },
      nodes: [
        { type: 'rect', name: 'Rectangle 3', x: 0, y: 0, w: 400, h: 110, fill: '#9ec5b8' },
        { type: 'ellipse', name: 'Ellipse 7', x: 24, y: 70, w: 80, h: 80, fill: '#315c53' },
        { type: 'text', name: 'Text 2', text: 'Jordan Rivera', x: 120, y: 118, fontSize: 20, fontWeight: 700, fill: '#203a33' },
        { type: 'text', name: 'Text 5', text: 'Product designer · Lisbon', x: 120, y: 146, fontSize: 13, fill: '#6b7a73' },
        { type: 'ellipse', name: 'Ellipse 9', x: 340, y: 20, w: 30, h: 30, opacity: 0, fill: '#ffffff' },
        { type: 'rect', name: 'Rectangle 12', x: 760, y: 420, w: 1, h: 1, fill: '#d9d9d9' },
      ],
    },
    checks: [
      { label: 'Stray layers deleted', test: app => D(app).nodes().length >= 4 && !D(app).nodes().some(n => n.opacity === 0 || (n.type !== 'text' && n.w * n.h < 4)) },
      { label: 'No default layer names left', test: app => D(app).nodes().length >= 4 && !D(app).nodes().some(n => DEFAULT_NAME.test(n.name.trim())) },
      { label: '"Identity" group holds the avatar, name and role', test: app => D(app).nodes().some(g => g.type === 'group' && g.name.trim().toLowerCase() === 'identity' && D(app).descendants(g).some(n => n.type === 'ellipse' && n.w === 80) && D(app).descendants(g).filter(n => n.type === 'text').length >= 2) },
      { label: 'Everything is inside a "Profile header" frame', test: app => {
        const f = D(app).nodes().find(n => (n.type === 'frame' || n.type === 'component') && n.name.trim().toLowerCase() === 'profile header');
        if (!f || f.parent) return false;
        const inF = D(app).descendants(f);
        return D(app).nodes().filter(n => n.type !== 'group' && n !== f).every(n => inF.includes(n));
      } },
    ],
  },
  {
    id: 'figma-login', kind: 'build', app: 'Figma', title: 'Mobile Login Screen', book: 'Login Screen',
    goal: 'Design a mobile login screen in a 375 × 812 frame. Add a title of 28 px or larger at the top, then an email field and a password field below it: two rectangles of the same size, at least 280 wide and 40–56 tall, with their left edges aligned. Below the fields add a Log in button: a rectangle exactly as wide as the fields, left-aligned with them, with a colored fill. Keep at least 16 px of margin on both sides.',
    setup: { nodes: [] },
    checks: (() => {
      const phone = app => topFrames(app).find(f => Math.abs(f.w - 375) <= 1 && Math.abs(f.h - 812) <= 1);
      const parts = app => {
        const f = phone(app);
        if (!f) return null;
        const rects = D(app).descendants(f).filter(n => n.type === 'rect' && n.w >= 280 && n.h >= 40 && n.h <= 64).sort((a, b) => a.y - b.y);
        if (rects.length < 3) return null;
        const button = rects[rects.length - 1], fields = rects.slice(0, -1);
        return { f, fields, button };
      };
      const neutral = c => !c || ['#d9d9d9', '#ffffff', '#fff', '#eeeeee', '#f5f5f5'].includes(c.toLowerCase().slice(0, 7));
      return [
        { label: '375 × 812 phone frame', test: app => !!phone(app) },
        { label: 'Two matching, left-aligned input fields', test: app => {
          const p = parts(app);
          return !!p && p.fields.length >= 2 && p.fields.every(x => x.h <= 56 && Math.abs(x.w - p.fields[0].w) <= 1 && Math.abs(x.h - p.fields[0].h) <= 1 && Math.abs(x.x - p.fields[0].x) <= 1);
        } },
        { label: 'Colored button as wide as the fields, below them', test: app => {
          const p = parts(app);
          if (!p) return false;
          const last = p.fields[p.fields.length - 1];
          return Math.abs(p.button.w - p.fields[0].w) <= 1 && Math.abs(p.button.x - p.fields[0].x) <= 1 && p.button.y >= last.y + last.h && p.button.fillType !== 'image' && !neutral(p.button.fill) && p.button.fill !== last.fill;
        } },
        { label: 'Title of 28 px or larger above the fields', test: app => {
          const p = parts(app);
          return !!p && D(app).descendants(p.f).some(t => t.type === 'text' && t.fontSize >= 28 && t.y + t.h <= p.fields[0].y);
        } },
        { label: 'At least 16 px side margins', test: app => { const p = parts(app); return !!p && [...p.fields, p.button].every(x => x.x >= p.f.x + 16 - 0.5 && x.x + x.w <= p.f.x + p.f.w - 16 + 0.5); } },
      ];
    })(),
  },
  {
    id: 'figma-onboarding', kind: 'build', app: 'Figma', title: 'Click-Through Onboarding Prototype', book: 'Onboarding Flow',
    goal: 'Prototype a three-screen onboarding flow. Make three frames named Step 1, Step 2 and Step 3, each with a heading text. In the Prototype tab, add On click interactions so Step 1 goes to Step 2 and Step 2 goes to Step 3, each with a Dissolve or Smart animate transition, and make Step 3 go back to Step 1 on click so the flow can restart. Then preview it.',
    setup: { nodes: [] },
    checks: (() => {
      const step = (app, k) => topFrames(app).find(f => f.name.trim().toLowerCase() === 'step ' + k);
      const link = (app, a, b, animated) => {
        const fa = step(app, a), fb = step(app, b);
        return !!fa && !!fb && fa.interactions.some(i => i.trigger === 'click' && i.target === fb.id && (!animated || i.animation !== 'instant'));
      };
      return [
        { label: 'Frames Step 1–3, each with a heading', test: app => [1, 2, 3].every(k => { const f = step(app, k); return f && D(app).descendants(f).some(t => t.type === 'text' && t.fontSize >= 18); }) },
        { label: 'Step 1 → Step 2 → Step 3 on click', test: app => link(app, 1, 2) && link(app, 2, 3) },
        { label: 'Transitions are animated', test: app => link(app, 1, 2, true) && link(app, 2, 3, true) },
        { label: 'Step 3 returns to Step 1', test: app => link(app, 3, 1) },
      ];
    })(),
  },

  // ============================================================== Onshape
  {
    id: 'onshape-bracket', kind: 'build', app: 'Onshape', title: 'Saddle Bracket', book: 'Saddle Bracket',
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
    id: 'onshape-cam', kind: 'build', app: 'Onshape', title: 'Geneva Cam', book: 'Geneva Wheel',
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
    id: 'onshape-hub', kind: 'build', app: 'Onshape', title: 'Hub', book: 'Wheel Hub',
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
  {
    id: 'onshape-plate', kind: 'build', app: 'Onshape', title: 'Mounting Plate', book: 'Mounting Plate',
    goal: 'Model a mounting plate. On the Top plane sketch a 100 × 60 mm rectangle centered on the origin and extrude it 8 mm. Then cut a Ø30 mm hole through the center and four Ø6 mm holes through the corners, each 10 mm in from both edges.',
    setup: { features: [] },
    checks: [
      { label: 'Plate is 100 × 60 × 8 mm', test: app => { const s = bboxSize(app); return !!s && Math.abs(s[0] - 100) <= 2.5 && Math.abs(s[1] - 60) <= 2 && Math.abs(s[2] - 8) <= 1; } },
      { label: 'Plate is centered on the origin', test: app => !!bboxSize(app) && Math.abs(bboxSize(app)[0] - 100) <= 2.5 && centeredXY(app) },
      { label: 'Ø30 hole through the center', test: app => throughHole(app, 0, 0, 30) && !inside(app, [13.5, 0, bbox(app).lo[2] + 4]) },
      { label: 'Four Ø6 corner holes, 10 mm from the edges', test: app => [[-40, -20], [40, -20], [-40, 20], [40, 20]].every(([x, y]) => throughHole(app, x, y, 6) && !inside(app, [x + 2.5, y, bbox(app).lo[2] + 4])) },
    ],
  },
  {
    id: 'onshape-shaft', kind: 'build', app: 'Onshape', title: 'Stepped Shaft', book: 'Stepped Shaft',
    goal: 'Model a stepped shaft by revolving a profile drawn with the Line tool. On the Front plane, sketch a closed outline of the shaft\'s right half, standing on the origin: Ø30 mm for the first 40 mm of height and Ø20 mm for the next 30 mm (70 mm tall in total). Revolve it about the vertical axis.',
    setup: { features: [] },
    checks: [
      { label: 'Revolved from a sketch drawn with lines', test: app => feats(app).some(f => f.type === 'revolve' && f.op !== 'remove' && (sketchOf(app, f)?.entities.filter(e => e.kind === 'line').length || 0) >= 4) && !!bboxSize(app) },
      { label: 'Shaft is 70 mm long and Ø30 at most', test: app => { const s = bboxSize(app); return !!s && Math.abs(s[2] - 70) <= 1.5 && Math.abs(s[0] - 30) <= 2 && Math.abs(s[1] - 30) <= 2 && Math.abs(bbox(app).lo[2]) <= 1.5; } },
      { label: 'Ø30 section over the first 40 mm', test: app => ringSolid(app, 0, 0, 14, 20) && !inside(app, [16, 0, 20]) && ringSolid(app, 0, 0, 14, 4) },
      { label: 'Ø20 section over the top 30 mm', test: app => ringSolid(app, 0, 0, 9, 55) && !inside(app, [11, 0, 55]) && !inside(app, [0, 11, 66]) },
    ],
  },
  {
    id: 'onshape-knob', kind: 'build', app: 'Onshape', title: 'Control Knob', book: 'Control Knob',
    goal: 'Model a control knob. Start with a Ø40 × 15 mm disk on the Top plane, centered on the origin. Add a Ø16 mm boss 10 mm tall on top of the disk: sketch on a plane offset 15 mm from Top and extrude with Add. Finally cut eight evenly spaced grip notches around the rim: cut one Ø6 mm notch centered on the rim edge through the disk, then circular-pattern it to 8.',
    setup: { features: [] },
    checks: [
      { label: 'Ø40 × 15 mm base disk', test: app => {
        const b = bbox(app);
        // Sample between the grip notches (which sit every 45° from +X).
        const at = (r, deg, z) => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180), z];
        return !!b && Math.abs(b.lo[2]) <= 1 && [22.5, 112.5, 202.5, 292.5].every(d => inside(app, at(18, d, 7.5)) && !inside(app, at(21.5, d, 7.5)) && !inside(app, at(18, d, 16)));
      } },
      { label: 'Ø16 boss on top, 25 mm overall', test: app => { const s = bboxSize(app); return !!s && Math.abs(s[2] - 25) <= 1.5 && ringSolid(app, 0, 0, 7, 20) && !inside(app, [9, 0, 20]) && !inside(app, [0, -9, 20]); } },
      { label: 'Eight evenly spaced grip notches', test: app => {
        if (!bbox(app)) return false;
        const n = 360, hits = Array.from({ length: n }, (_, k) => inside(app, [19 * Math.cos(k * 2 * Math.PI / n), 19 * Math.sin(k * 2 * Math.PI / n), 7.5]));
        let gaps = 0;
        for (let k = 0; k < n; k++) if (!hits[k] && hits[(k + n - 1) % n]) gaps++;
        return gaps >= 8 && hits.filter(Boolean).length > n * 0.5;
      } },
    ],
  },
  {
    id: 'onshape-modify-bracket', kind: 'modify', app: 'Onshape', title: 'Apply a Design Change', book: 'Clamp Bracket',
    goal: 'An engineering change order came in for this bracket: it must be 90 mm wide instead of 60 and stay centered on the origin, and its hole must grow from Ø8 to Ø12 mm. Make the change by editing the existing sketches (double-click a sketch in the Feature list, then change its dimensions) rather than remodelling the part, so the feature history stays intact.',
    setup: {
      features: [
        { type: 'sketch', name: 'Sketch 1', plane: 'Front', offset: 0, entities: [{ id: 1001, kind: 'rect', x: -30, y: 0, w: 60, h: 30 }] },
        { type: 'extrude', name: 'Extrude 1', sketch: 1, depth: 20, op: 'new', end: 'blind', flip: false },
        { type: 'sketch', name: 'Sketch 2', plane: 'Front', offset: 0, entities: [{ id: 1002, kind: 'circle', cx: 0, cy: 15, r: 4 }] },
        { type: 'extrude', name: 'Extrude 2', sketch: 3, depth: 10, op: 'remove', end: 'through', flip: false },
      ],
    },
    checks: (() => {
      const midY = app => { const b = bbox(app); return (b.lo[1] + b.hi[1]) / 2; };
      return [
        { label: 'Bracket is 90 mm wide and centered', test: app => { const b = bbox(app); return !!b && Math.abs(b.size[0] - 90) <= 2.5 && Math.abs(b.size[2] - 30) <= 1.5 && Math.abs(b.lo[0] + b.hi[0]) / 2 <= 2; } },
        { label: 'Hole is Ø12 and goes through', test: app => {
          const b = bbox(app);
          if (!b) return false;
          const y = midY(app);
          return !inside(app, [5.4, y, 15]) && !inside(app, [0, b.lo[1] + 1, 15]) && !inside(app, [0, b.hi[1] - 1, 15]) && inside(app, [7.5, y, 15]) && inside(app, [0, y, 22.5]);
        } },
        { label: 'Changed by editing the original sketches', test: app => {
          const f = feats(app);
          const ex = f.filter(x => x.type === 'extrude');
          const s1 = f.find(x => x.name === 'Sketch 1'), s2 = f.find(x => x.name === 'Sketch 2');
          return ex.length === 2 && !!s1 && !!s2 && ex.some(x => x.sketch === s1.id && x.op === 'new') && ex.some(x => x.sketch === s2.id && x.op === 'remove')
            && s1.entities.some(e => e.kind === 'rect' && Math.abs(e.w - 90) <= 0.5) && s2.entities.some(e => e.kind === 'circle' && Math.abs(e.r - 6) <= 0.25);
        } },
      ];
    })(),
  },
  {
    id: 'onshape-fix-plate', kind: 'fix', app: 'Onshape', title: 'Fix a Faulty Cover Plate', book: 'Cover Plate',
    goal: 'This cover plate was modeled with two mistakes. The 80 × 50 × 10 mm plate should be centered on the origin but isn\'t, and the four Ø6 mm holes are only 4 mm deep instead of going all the way through. Fix both: center the plate by editing its sketch, and recut the holes with the Through all end type so they stay through even if the plate gets thicker.',
    setup: {
      features: [
        { type: 'sketch', name: 'Sketch 1', plane: 'Top', offset: 0, entities: [{ id: 1001, kind: 'rect', x: -20, y: -20, w: 80, h: 50 }] },
        { type: 'extrude', name: 'Extrude 1', sketch: 1, depth: 10, op: 'new', end: 'blind', flip: false },
        { type: 'sketch', name: 'Sketch 2', plane: 'Top', offset: 0, entities: [[-28, -15], [28, -15], [-28, 15], [28, 15]].map(([cx, cy], i) => ({ id: 1002 + i, kind: 'circle', cx, cy, r: 3 })) },
        { type: 'extrude', name: 'Extrude 2', sketch: 3, depth: 4, op: 'remove', end: 'blind', flip: false },
      ],
    },
    checks: [
      { label: '80 × 50 × 10 mm plate centered on the origin', test: app => { const s = bboxSize(app); return !!s && Math.abs(s[0] - 80) <= 2 && Math.abs(s[1] - 50) <= 2 && Math.abs(s[2] - 10) <= 1 && centeredXY(app); } },
      { label: 'All four Ø6 holes go through', test: app => [[-28, -15], [28, -15], [-28, 15], [28, 15]].every(([x, y]) => throughHole(app, x, y, 6)) },
      { label: 'Holes are cut Through all', test: app => feats(app).some(f => f.type === 'extrude' && f.op === 'remove' && f.end === 'through' && (sketchOf(app, f)?.entities.filter(e => e.kind === 'circle' && Math.abs(e.r - 3) <= 0.25).length || 0) >= 4) },
    ],
  },

  // ============================================================ FL Studio
  {
    id: 'fl-beat', kind: 'build', app: 'FL Studio', title: 'Beat', book: 'First Beat',
    goal: 'Program a drum beat in the Channel rack (at least four kicks, a clap or snare backbeat, and four or more hi-hats), add a Bass synth from the Browser and write a bass line of at least four notes in its Piano roll, then arrange the pattern in the Playlist so the beat and bass play for at least four bars.',
    setup: { channels: ['Kick', 'Clap', 'Hat', 'Snare'], patterns: [{ name: 'Pattern 1' }], view: 'Channel rack' },
    checks: [
      { label: 'Drum beat: kicks, backbeat and hats', test: app => app.state.patterns.some(p => {
        const backbeat = chans(app).filter(c => c.inst === 'Clap' || c.inst === 'Snare');
        // Beats two and four are zero-based steps 4 and 12 in the channel rack.
        return [4, 12].every(step => backbeat.some(c => stepsOf(p, c).includes(step)))
          && drumCount(app, p, ['Kick']) >= 4 && drumCount(app, p, ['Hat', 'Open hat']) >= 4;
      }) },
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
    id: 'fl-melody', kind: 'build', app: 'FL Studio', title: 'Melody', book: 'Melody Sketch',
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
    id: 'fl-song', kind: 'build', app: 'FL Studio', title: 'Song Track', book: 'Song Arrangement',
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
    id: 'fl-mixer', kind: 'modify', app: 'FL Studio', title: 'Mixer', book: 'Mixdown',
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
  {
    id: 'fl-fix-groove', kind: 'fix', app: 'FL Studio', title: 'Fix an Off-Beat Groove', book: 'House Groove',
    goal: 'This house groove sounds wrong. Fix the Groove pattern so the kick plays on every beat (steps 1, 5, 9 and 13) and nowhere else, and the snare plays only on beats 2 and 4 (steps 5 and 13). Leave the hi-hats as they are, then set the tempo to a house tempo between 120 and 128 BPM.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat'],
      patterns: [{ name: 'Groove', steps: { Kick: [2, 6, 10, 14], Snare: [0, 8], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } }],
      tempo: 90,
      view: 'Channel rack',
    },
    checks: [
      { label: 'Kick on every beat and nowhere else', test: app => sameSet(stepSet(app, patByName(app, 'Groove'), 'Kick'), [0, 4, 8, 12]) },
      { label: 'Snare only on beats 2 and 4; hats untouched', test: app => { const p = patByName(app, 'Groove'); return sameSet(stepSet(app, p, 'Snare'), [4, 12]) && sameSet(stepSet(app, p, 'Hat'), [0, 2, 4, 6, 8, 10, 12, 14]); } },
      { label: 'Tempo is 120–128 BPM', test: app => app.state.tempo >= 120 && app.state.tempo <= 128 },
    ],
  },
  {
    id: 'fl-fix-bassline', kind: 'fix', app: 'FL Studio', title: 'Find the Wrong Notes', book: 'Minor Bassline',
    goal: 'Two notes in this C minor bass line clash with the key (C minor uses C, D, E♭, F, G, A♭ and B♭). Find them in the Bass synth\'s Piano roll and move each one up or down a semitone to a note that is in the key, without changing the rhythm or any of the other notes.',
    setup: {
      channels: ['Kick', 'Hat', 'Bass synth'],
      patterns: [{
        name: 'Bassline',
        steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] },
        notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 4, len: 2, vel: 90 }, { pitch: 40, start: 6, len: 2, vel: 95 }, { pitch: 41, start: 8, len: 3, vel: 100 }, { pitch: 43, start: 12, len: 2, vel: 95 }, { pitch: 45, start: 14, len: 2, vel: 90 }] },
      }],
      view: 'Piano roll',
    },
    checks: (() => {
      const ORIG = [[36, 0, 3], [36, 4, 2], [40, 6, 2], [41, 8, 3], [43, 12, 2], [45, 14, 2]];
      const bass = app => notesOf(patByName(app, 'Bassline'), chanByInst(app, 'Bass synth')[0]);
      const fixedAt = (app, start, orig) => { const n = bass(app).filter(x => x.start === start); return n.length === 1 && C_MINOR.has(n[0].pitch % 12) && Math.abs(n[0].pitch - orig) === 1; };
      return [
        { label: 'The clash at step 7 is fixed', test: app => fixedAt(app, 6, 40) },
        { label: 'The clash at step 15 is fixed', test: app => fixedAt(app, 14, 45) },
        { label: 'Whole line in key; rhythm and other notes unchanged', test: app => {
          const b = bass(app);
          return b.length === ORIG.length && b.every(n => C_MINOR.has(n.pitch % 12)) && ORIG.every(([p, s, l]) => b.some(n => n.start === s && n.len === l && (Math.abs(n.pitch - p) <= 1) && (C_MINOR.has(p % 12) ? n.pitch === p : true)));
        } },
      ];
    })(),
  },
  {
    id: 'fl-transpose', kind: 'modify', app: 'FL Studio', title: 'Transpose and Re-Tempo a Hook', book: 'Vocal Hook',
    goal: 'The singer needs the hook in a higher key. Transpose every Lead synth note in the Hook pattern up a whole step (2 semitones) without changing the rhythm, slow the track down to 100 BPM, and make the last note an accent with a velocity of 120 or more.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth'],
      patterns: [{
        name: 'Hook',
        steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] },
        notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 76, start: 2, len: 2, vel: 95 }, { pitch: 79, start: 4, len: 4, vel: 105 }, { pitch: 76, start: 8, len: 2, vel: 90 }, { pitch: 74, start: 10, len: 2, vel: 90 }, { pitch: 72, start: 12, len: 4, vel: 100 }] },
      }],
      view: 'Piano roll',
    },
    checks: (() => {
      const ORIG = [[72, 0, 2], [76, 2, 2], [79, 4, 4], [76, 8, 2], [74, 10, 2], [72, 12, 4]];
      const lead = app => notesOf(patByName(app, 'Hook'), chanByInst(app, 'Lead synth')[0]);
      return [
        { label: 'Every note up a whole step, same rhythm', test: app => { const l = lead(app); return l.length === ORIG.length && ORIG.every(([p, s, len]) => l.some(n => n.start === s && n.len === len && n.pitch === p + 2)); } },
        { label: 'Tempo is 100 BPM', test: app => app.state.tempo === 100 },
        { label: 'Last note accented (velocity ≥ 120)', test: app => { const l = lead(app); const last = l.reduce((a, b) => (b.start > a.start ? b : a), l[0]); return !!last && last.start === 12 && last.vel >= 120; } },
      ];
    })(),
  },
  {
    id: 'fl-chords', kind: 'build', app: 'FL Studio', title: 'Chord Progression', book: 'Pop Chords',
    goal: 'Write the pop progression C – G – Am – F on a Piano. Add Piano from the Browser, then in its Piano roll place a three-note chord at the start of each beat (steps 1, 5, 9 and 13), each lasting exactly one beat (4 steps). Use the C major, G major, A minor and F major triads in that order. Then put the pattern in the Playlist.',
    setup: {
      channels: ['Kick', 'Hat'],
      patterns: [{ name: 'Chords', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] } }],
      view: 'Channel rack',
    },
    checks: (() => {
      const pianoNotes = (app, p) => chanByInst(app, 'Piano').flatMap(c => notesOf(p, c));
      const chordAt = (notes, s) => notes.filter(n => n.start === s);
      const best = (app, test) => app.state.patterns.some(p => test(pianoNotes(app, p)));
      const TRIADS = [[0, 4, 7], [7, 11, 2], [9, 0, 4], [5, 9, 0]];
      return [
        { label: 'Three-note chords on all four beats', test: app => best(app, n => [0, 4, 8, 12].every(s => chordAt(n, s).length >= 3)) },
        { label: 'Chords are C, G, Am and F in order', test: app => best(app, n => [0, 4, 8, 12].every((s, i) => { const pcs = new Set(chordAt(n, s).map(x => x.pitch % 12)); return sameSet(pcs, TRIADS[i]); })) },
        { label: 'Each chord lasts one beat', test: app => best(app, n => [0, 4, 8, 12].every(s => chordAt(n, s).length >= 3 && chordAt(n, s).every(x => x.len === 4))) },
        { label: 'Chords placed in the Playlist', test: app => app.state.clips.some(cl => pianoNotes(app, app.q.pattern(cl.pattern)).length >= 9) },
      ];
    })(),
  },
  {
    id: 'fl-fix-mix', kind: 'fix', app: 'FL Studio', title: 'Stop the Mix Clipping', book: 'Clipping Mix',
    goal: 'This mix is clipping: several insert faders and the Master are pushed all the way up. Pull every fader down to 0 dB or below without silencing any channel, remove the stray plugin from the insert that has nothing routed to it, and put a Fruity Limiter on the Master to catch peaks.',
    setup: {
      channels: [{ name: 'Kick', insert: 1 }, { name: 'Snare', insert: 2 }, { name: 'Hat', insert: 3 }, { name: 'Bass synth', insert: 4 }, { name: 'Lead synth', insert: 5 }],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Music', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 4, vel: 100 }, { pitch: 39, start: 8, len: 4, vel: 100 }], 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 75, start: 4, len: 2, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }, { pattern: 1, track: 0, bar: 1, len: 1 }, { pattern: 2, track: 1, bar: 0, len: 1 }, { pattern: 2, track: 1, bar: 1, len: 1 }],
      inserts: [
        { index: 0, vol: 1 }, { index: 1, name: 'Kick', vol: 1 }, { index: 2, name: 'Snare', vol: 0.95 }, { index: 3, name: 'Hat', vol: 0.8 },
        { index: 4, name: 'Bass synth', vol: 1 }, { index: 5, name: 'Lead synth', vol: 0.9 }, { index: 7, fx: [{ name: 'Fruity Reeverb 2', mix: 0.35 }] },
      ],
      mode: 'song',
      view: 'Mixer',
    },
    checks: [
      { label: 'Every fader at 0 dB or below, none silenced', test: app => app.state.inserts.every(ins => dbOf(app, ins.vol) <= 0.05) && app.state.inserts.filter((ins, i) => i === 0 || chans(app).some(c => c.insert === i)).every(ins => dbOf(app, ins.vol) > -30) },
      { label: 'No plugins on empty inserts', test: app => app.state.inserts.every((ins, i) => i === 0 || !ins.fx.length || chans(app).some(c => c.insert === i)) },
      { label: 'Fruity Limiter on the Master', test: app => app.state.inserts[0].fx.some(f => /Limiter/.test(f.name)) },
    ],
  },
  {
    id: 'fl-breakdown', kind: 'modify', app: 'FL Studio', title: 'Add a Breakdown and a Fill', book: 'Loop to Song',
    goal: 'Turn this 8-bar loop into something with movement. Make a breakdown in bars 5 and 6 by removing the Drums and Bass clips there so only the Lead plays. Then create a new pattern called Fill with a snare roll (at least 8 snare hits) and place it on its own track at bar 8, replacing the Drums clip in that bar.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Drums', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [2, 6, 10, 14] } },
        { name: 'Bass', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 6, len: 2, vel: 90 }, { pitch: 43, start: 8, len: 3, vel: 100 }, { pitch: 41, start: 12, len: 4, vel: 95 }] } },
        { name: 'Lead', notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 4, vel: 100 }, { pitch: 75, start: 4, len: 4, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }, { pitch: 77, start: 12, len: 4, vel: 90 }] } },
      ],
      clips: [0, 1, 2].flatMap(track => rows(0, 7).map(bar => ({ pattern: track + 1, track, bar, len: 1 }))),
      mode: 'song',
      view: 'Playlist',
    },
    checks: (() => {
      const P = (app, name) => patByName(app, name)?.id;
      const at = (app, bar) => app.state.clips.filter(c => bar >= c.bar && bar < c.bar + c.len);
      const has = (app, bar, name) => at(app, bar).some(c => c.pattern === P(app, name));
      const fill = app => patByName(app, 'Fill');
      return [
        { label: 'Bars 5–6 are a Lead-only breakdown; the rest of the loop is intact', test: app => [4, 5].every(b => has(app, b, 'Lead') && !has(app, b, 'Drums') && !has(app, b, 'Bass')) && [0, 1, 2, 3, 6].every(b => has(app, b, 'Drums') && has(app, b, 'Bass') && has(app, b, 'Lead')) },
        { label: 'Fill pattern has a snare roll of 8+ hits', test: app => { const f = fill(app); return !!f && chanByInst(app, 'Snare').some(c => stepsOf(f, c).length >= 8); } },
        { label: 'Fill replaces Drums in bar 8 on its own track', test: app => {
          const f = fill(app);
          if (!f) return false;
          const clip = app.state.clips.find(c => c.pattern === f.id && c.bar <= 7 && c.bar + c.len > 7);
          return !!clip && !has(app, 7, 'Drums') && has(app, 7, 'Lead') && app.state.clips.filter(c => c.track === clip.track).every(c => c.pattern === f.id);
        } },
      ];
    })(),
  },
];

export function evaluate(task, app, { strict = false } = {}) {
  return task.checks.map(check => {
    try {
      return !!check.test(app, task.setup);
    } catch (error) {
      if (strict) throw new Error(`Grader failed for ${task.id} (${check.label}): ${error?.message || error}`, { cause: error });
      return false;
    }
  });
}

export const APP_ORDER = ['Figma', 'Onshape', 'FL Studio', 'Excel', 'Excel practice'];
