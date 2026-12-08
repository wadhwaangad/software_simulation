import { Evaluator, parse, shiftFormula, formatValue, isErr } from '../src/apps/formula.js';
import { HeadlessHost } from '../src/workspace.js';
import { TASKS, evaluate } from '../src/tasks.js';
import { SOLUTIONS } from './solutions.js';
import { EXAMPLE } from '../src/example.js';

const out = [];
let failures = 0;
const ok = (cond, name, detail = '') => {
  if (!cond) failures++;
  out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + detail : ''}`);
};

// ------------------------------------------------------------ formula engine
{
  const cells = {
    A1: 'Region', B1: 'Q', C1: 'Rev',
    A2: 'West', B2: 'Q1', C2: '100',
    A3: 'East', B3: 'Q2', C3: '250',
    A4: 'West', B4: 'Q2', C4: '50',
    D1: '=SUM(C2:C4)', D2: '=SUMIFS(C2:C4,A2:A4,"West",B2:B4,"Q2")', D3: '=SUM(A2:C4)',
    D4: '=AVERAGE(C2:C4)', D5: '=IF(C3>200,"big","small")', D6: '=VLOOKUP("East",A2:C4,3,FALSE)',
    D7: '=C2/0', D8: '=D9', D9: '=D8', D10: '=SUMIF(A2:A4,"West",C2:C4)', D11: '=COUNTIF(C2:C4,">=100")',
    D12: '=-2^2', D13: '="a"&1+1', D14: '=INDEX(A2:A4,MATCH(MAX(C2:C4),C2:C4,0))', D15: '=Other!A1*2',
    D16: '=ROUND(10/3,2)', D17: '=VLOOKUP("Zed",A2:C4,2,FALSE)', D18: '=NOPE(1)', D19: '=10%*50', D20: '=MAX(C2:C4)-MIN(C2:C4)', D21: '=SUMIFS(C:C,A:A,"West",B:B,"Q2")', D22: '=SUM(Other!A:A)',
  };
  const ev = new Evaluator([{ name: 'Sheet1', cells }, { name: 'Other', cells: { A1: '21' } }]);
  const v = ref => { const m = /^([A-Z])(\d+)$/.exec(ref); return ev.value('Sheet1', Number(m[2]) - 1, m[1].charCodeAt(0) - 65); };
  ok(v('D1') === 400, 'SUM over a column range');
  ok(v('D2') === 50, 'SUMIFS with two criteria');
  ok(v('D3') === 400, 'SUM over a 2D range skips text');
  ok(Math.abs(v('D4') - 133.333) < 0.01, 'AVERAGE');
  ok(v('D5') === 'big', 'IF with strings');
  ok(v('D6') === 250, 'VLOOKUP exact');
  ok(isErr(v('D7')) && v('D7').err === '#DIV/0!', 'division by zero error');
  ok(isErr(v('D8')) && v('D8').err === '#CIRC!', 'circular reference detected');
  ok(v('D10') === 150, 'SUMIF');
  ok(v('D11') === 2, 'COUNTIF with operator criterion');
  ok(v('D12') === 4, 'unary minus binds tighter than ^ (Excel semantics)');
  ok(v('D13') === 'a2', 'concatenation precedence');
  ok(v('D14') === 'East', 'INDEX/MATCH');
  ok(v('D15') === 42, 'cross-sheet reference');
  ok(v('D16') === 3.33, 'ROUND');
  ok(isErr(v('D17')) && v('D17').err === '#N/A', 'VLOOKUP miss is #N/A');
  ok(isErr(v('D18')) && v('D18').err === '#NAME?', 'unknown function is #NAME?');
  ok(Math.abs(v('D19') - 5) < 1e-9, 'percent literal');
  ok(v('D20') === 200, 'MAX - MIN');
  ok(shiftFormula('=SUM(B2:D2)', 1, 0) === '=SUM(B3:D3)', 'relative refs shift on fill down');
  ok(v('D21') === 50, 'whole-column ranges (C:C) in SUMIFS');
  ok(v('D22') === 21, 'sheet-qualified whole-column range');
  ok(shiftFormula('=SUMIFS(E:E,$B:$B,G2)', 1, 1) === '=SUMIFS(F:F,$B:$B,H3)', 'column ranges shift horizontally only');
  ok(shiftFormula('=$A$1+A$1+$A1+A1', 2, 1) === '=$A$1+B$1+$A3+B3', 'absolute/mixed refs respected');
  ok(shiftFormula('=VLOOKUP($B2,Prices!$A$2:$E$7,3,FALSE)', 3, 0) === '=VLOOKUP($B5,Prices!$A$2:$E$7,3,FALSE)', 'sheet-qualified refs shift');
  ok(shiftFormula('="B2"&B2', 1, 0) === '="B2"&B3', 'string literals are not shifted');
  ok(formatValue(1234.5, { num: 'currency' }) === '$1,234.50', 'currency format');
  ok(formatValue(0.25, { num: 'percent' }) === '25%', 'percent format');
  let threw = false;
  try { parse('SUM(1,'); } catch { threw = true; }
  ok(threw, 'syntax errors are reported');
}

// ------------------------------------------------------------------ tasks
for (const task of TASKS) {
  const host = new HeadlessHost(task);
  const initial = evaluate(task, host.app);
  ok(initial.every(x => !x), `${task.id}: nothing passes before any work`, JSON.stringify(initial));
  ok(typeof host.app.describe() === 'string' && host.app.describe().length > 20, `${task.id}: describe() returns a screen summary`);
  const steps = SOLUTIONS[task.id];
  if (!steps) { ok(false, `${task.id}: has a reference solution`); continue; }
  let stepErr = null;
  for (const step of steps) {
    const [name, args] = typeof step === 'function' ? step(host.app) : step;
    const r = host.act(name, args);
    if (!r.ok) { stepErr = `${name} ${JSON.stringify(args)} → ${r.error}`; break; }
  }
  ok(!stepErr, `${task.id}: reference solution runs through the action API`, stepErr);
  const after = evaluate(task, host.app);
  ok(after.every(Boolean), `${task.id}: reference solution passes every check`, task.checks.map((c, i) => (after[i] ? '✓ ' : '✗ ') + c.label).join(' | '));
}

// ------------------------------------------------- scripted example session
{
  const task = TASKS.find(t => t.id === EXAMPLE.task);
  ok(!!task, 'example: task exists');
  const host = new HeadlessHost(task);
  const v = ref => { const m = /^([A-Z])(\d+)$/.exec(ref); return host.app.q.evaluator().value('Sales', Number(m[2]) - 1, m[1].charCodeAt(0) - 65); };
  const seen = [];
  let err = null;
  EXAMPLE.steps.forEach((step, i) => {
    for (const [name, args] of step.actions) { const r = host.act(name, args); if (!r.ok && !err) err = `step ${i + 1} ${name} → ${r.error}`; }
    seen.push({ H2: v('H2'), I2: v('I2'), I4: v('I4') });
  });
  ok(!err, 'example: every scripted action succeeds', err);
  ok(seen[1].H2 === 1460, 'example: H2 shows 1460 as the learner says', String(seen[1].H2));
  ok(seen[2].I2 === 0, 'example: unlocked fill-right gives 0 in I2 (the mistake)', String(seen[2].I2));
  ok(seen[5].I4 === 8940, 'example: East Q2 is 8940 as the learner says', String(seen[5].I4));
  ok(evaluate(task, host.app).every(Boolean), 'example: session ends with every rubric check passed');
}

// ---------------------------------------------------- error handling rules
{
  const host = new HeadlessHost(TASKS.find(t => t.id === 'onshape-cam'));
  const r = host.act('extrude', { depth: 10 });
  ok(!r.ok && /sketch/i.test(r.error), 'CAD: extruding without a sketch gives a helpful error', r.error);
  const s = new HeadlessHost(TASKS.find(t => t.id === 'excel-pivot'));
  s.act('insert_pivot', { source: 'Sales!A1:F21' });
  s.act('pivot_field', { field: 'Region' });
  const blocked = s.act('enter', { cell: 'A4', text: 'x' });
  ok(!blocked.ok, 'Excel: PivotTable cells are protected');
  const d = new HeadlessHost(TASKS.find(t => t.id === 'figma-card'));
  const before = JSON.stringify(d.app.state);
  const bad = d.act('group', {});
  ok(!bad.ok && JSON.stringify(d.app.state) === before, 'Figma: failed actions leave state untouched');
  const m = new HeadlessHost(TASKS.find(t => t.id === 'fl-beat'));
  const nope = m.act('toggle_step', { channel: 'Bass synth', step: 1 });
  ok(!nope.ok && /Channel rack/.test(nope.error), 'FL: unknown channel names the available channels', nope.error);
}

const el = document.getElementById('out');
el.textContent = `${failures ? failures + ' FAILED' : 'ALL PASSED'}  (${out.length} assertions)\n\n` + out.join('\n');
el.className = failures ? 'fail' : 'pass';
document.title = failures ? 'FAIL' : 'PASS';
