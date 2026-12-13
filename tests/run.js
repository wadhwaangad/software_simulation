import { Evaluator, parse, shiftFormula, formatValue, isErr } from '../src/apps/formula.js';
import { HeadlessHost, Workspace } from '../src/workspace.js';
import { Session } from '../src/session.js';
import { TASKS, evaluate, KINDS } from '../src/tasks.js';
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

  const more = {
    A1: '  aLICE   smith ', A2: "erin o'neil", A3: 'Hello World', B1: '4', B2: '9', B3: '1', B4: '7',
    C1: '=TRIM(A1)', C2: '=PROPER(TRIM(A1))', C3: '=PROPER(A2)', C4: '=LEFT(A3,5)', C5: '=RIGHT(A3,5)', C6: '=MID(A3,7,3)',
    C7: '=FIND("World",A3)', C8: '=SUBSTITUTE(A3,"World","There")', C9: '=MEDIAN(B1:B4)', C10: '=LARGE(B1:B4,2)', C11: '=SMALL(B1:B4,1)',
    C12: '=RANK(9,B1:B4)', C13: '=SUMPRODUCT(B1:B2,B3:B4)', C14: '=ROUND(-PMT(0.06/12,24,25000),2)', C15: '=MOD(-7,3)', C16: '=ROUNDUP(2.01,0)',
    C17: '=IFS(B1>5,"big",B1>2,"mid",TRUE,"small")', C18: '=MAXIFS(B1:B4,B1:B4,"<8")', C19: '=TEXTJOIN("-",TRUE,B1:B4)', C20: '=ISNUMBER(B1)', C21: '=INT(-2.5)', C22: '=VALUE(" 42 ")',
  };
  const ev2 = new Evaluator([{ name: 'S', cells: more }]);
  const w = ref => { const m = /^([A-Z])(\d+)$/.exec(ref); return ev2.value('S', Number(m[2]) - 1, m[1].charCodeAt(0) - 65); };
  ok(w('C1') === 'aLICE smith', 'TRIM collapses inner spaces', w('C1'));
  ok(w('C2') === 'Alice Smith', 'PROPER(TRIM())', w('C2'));
  ok(w('C3') === "Erin O'Neil", 'PROPER capitalizes after an apostrophe', w('C3'));
  ok(w('C4') === 'Hello' && w('C5') === 'World' && w('C6') === 'Wor', 'LEFT / RIGHT / MID');
  ok(w('C7') === 7 && w('C8') === 'Hello There', 'FIND / SUBSTITUTE');
  ok(w('C9') === 5.5 && w('C10') === 7 && w('C11') === 1 && w('C12') === 1, 'MEDIAN / LARGE / SMALL / RANK');
  ok(w('C13') === 4 * 1 + 9 * 7, 'SUMPRODUCT', String(w('C13')));
  ok(w('C14') === 1108.02, 'PMT matches Excel', String(w('C14')));
  ok(w('C15') === 2 && w('C16') === 3 && w('C21') === -3, 'MOD / ROUNDUP / INT follow Excel signs');
  ok(w('C17') === 'mid' && w('C18') === 7, 'IFS / MAXIFS');
  ok(w('C19') === '4-9-1-7' && w('C20') === true && w('C22') === 42, 'TEXTJOIN / ISNUMBER / VALUE');
}

// ------------------------------------------------------------------ tasks
ok(new Set(TASKS.map(t => t.id)).size === TASKS.length, 'task ids are unique');
ok(TASKS.every(t => KINDS[t.kind]), 'every task has a known type', TASKS.filter(t => !KINDS[t.kind]).map(t => t.id).join(', '));
ok(Object.keys(KINDS).every(k => TASKS.some(t => t.kind === k)), 'every task type has tasks');
for (const app of ['Excel', 'Figma', 'Onshape', 'FL Studio']) {
  const kinds = new Set(TASKS.filter(t => t.app === app).map(t => t.kind));
  ok(kinds.size >= 3, `${app} offers at least three task types`, [...kinds].join(', '));
}
for (const task of TASKS) {
  const pristine = JSON.stringify(task.setup);
  const host = new HeadlessHost(task);
  const initial = evaluate(task, host.app, { strict: true });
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
  const after = evaluate(task, host.app, { strict: true });
  ok(JSON.stringify(task.setup) === pristine, `${task.id}: working in the app leaves the task's starting file untouched`);
  ok(after.every(Boolean), `${task.id}: reference solution passes every check`, task.checks.map((c, i) => (after[i] ? '✓ ' : '✗ ') + c.label).join(' | '));
}

// ------------------------------------------- rubrics judge results, not paths
// Each case runs a plausible attempt and states exactly which checks it should
// pass: common mistakes must fail the right check, and other valid ways of
// doing the task must pass.
{
  const chartFromRange = pairs => [
    ...pairs.flatMap(([region, amount], i) => [
      ['enter', { cell: 'K' + (i + 1), text: region }],
      ['enter', { cell: 'L' + (i + 1), text: String(amount) }],
    ]),
    ['insert_chart', { type: 'bar', range: 'K1:L' + pairs.length }],
  ];
  const cases = [
    ['excel-pivot', 'correct region labels with incorrect amounts fail the chart check', [
      ...SOLUTIONS['excel-pivot'].filter(([name]) => name !== 'insert_chart'),
      ...chartFromRange([['North', 6000], ['South', 0], ['East', 0], ['West', 0]])], [true, false, true, true, true]],
    ['excel-pivot', 'a correctly ordered label/value pairing works in any region order', [
      ...chartFromRange([['West', 15840], ['East', 12060], ['North', 10640], ['South', 12560]])], [false, true, false, false, false]],
    ['excel-pivot', 'a chart based on edited sales is checked against the original assignment', [
      ['enter', { cell: 'F2', text: '1' }], ...SOLUTIONS['excel-pivot']], [true, false, true, true, true]],
    ['fl-beat', 'claps on beats one and three miss the backbeat', [
      ...SOLUTIONS['fl-beat'], ['toggle_step', { channel: 'Clap', steps: [5, 13, 1, 9] }]], [false, true, true]],
    ['fl-beat', 'clap and snare can share the backbeat and add fills', [
      ...SOLUTIONS['fl-beat'], ['toggle_step', { channel: 'Clap', steps: [13, 16] }],
      ['toggle_step', { channel: 'Snare', step: 13 }]], [true, true, true]],
    ['excel-fix-commission', 'unlocked rate reference still fails', [
      ['enter', { cell: 'C2', text: '=B2*G1' }], ['fill_down', { range: 'C2:C7' }], ['enter', { cell: 'B9', text: '=SUM(B2:B7)' }],
      ['enter', { cell: 'D2', text: '=B2/$B$9' }], ['fill_down', { range: 'D2:D7' }]], [false, true, true, false]],
    ['excel-fix-lookups', 'XLOOKUP is an equally valid repair', [
      ['enter', { cell: 'C2', text: '=XLOOKUP(A2,Catalog!$A$2:$A$9,Catalog!$B$2:$B$9)' }], ['enter', { cell: 'D2', text: '=XLOOKUP(A2,Catalog!$A$2:$A$9,Catalog!$C$2:$C$9)' }],
      ['fill_down', { range: 'C2:D9' }], ['enter', { cell: 'E10', text: '=SUM(E2:E9)' }]], [true, true, true, true]],
    ['excel-clean-contacts', 'typed-in values are not formulas', [
      ...['Alice Smith', 'Bob Jones', 'Carla Diaz', 'Dev Patel', 'Erin O\'Neil', 'Frank Li', 'Grace Kim', 'Hiro Tanaka'].map((n, i) => ['enter', { cell: 'D' + (i + 2), text: n }]),
      ['enter', { cell: 'I1', text: '4' }]], [true, false, false, false, false]],
    ['excel-analyze-staff', 'typed answers do not count', [['enter', { cell: 'H2', text: '100500' }], ['enter', { cell: 'H5', text: '=MEDIAN(C2:C13)' }]], [false, false, false, true, false]],
    ['excel-present-report', 'averaging the monthly margins is wrong', [
      ['enter', { cell: 'D2', text: '=B2-C2' }], ['enter', { cell: 'E2', text: '=D2/B2' }], ['fill_down', { range: 'D2:E13' }],
      ['enter', { cell: 'B14', text: '=SUM(B2:B13)' }], ['fill_right', { range: 'B14:D14' }], ['enter', { cell: 'E14', text: '=AVERAGE(E2:E13)' }]], [true, false, false, false, false, false]],
    ['excel-modify-tracker', 'sorting only the Region column scrambles the rows', [
      ['enter', { cell: 'E2', text: '=VLOOKUP(A2,April!$A$2:$B$6,2,FALSE)' }], ['fill_down', { range: 'E2:E6' }],
      ['enter', { cell: 'F2', text: '=SUM(B2:E2)' }], ['fill_down', { range: 'F2:F6' }], ['sort', { range: 'A2:A6', by: 'A', order: 'desc' }]], [true, true, false, false]],
    ['figma-fix-buttons', 'auto layout is an equally valid fix', [
      ['select', { layers: ['Save', 'Share', 'Export'] }], ['set_props', { w: 120, h: 40 }], ['set_fill', { color: '#0d99ff' }],
      ['auto_layout', { direction: 'horizontal', gap: 16, padding: 0 }]], [true, true, true, true]],
    ['figma-fix-header', 'resizing without constraints breaks the layout', [['select', { layers: ['Header'] }], ['resize_frame', { w: 800 }]], [false, false, false]],
    ['figma-dark-mode', 'recoloring the original instead of a copy', [['select', { layers: ['Light'] }], ['set_fill', { color: '#111111' }], ['set_props', { name: 'Dark' }]], [true, true, false, false]],
    ['onshape-fix-plate', 'a 10 mm blind cut goes through but is not Through all', [
      ['edit_sketch', { sketch: 'Sketch 1' }], ['dimension', { entity: 1, field: 'x', value: -40 }], ['dimension', { entity: 1, field: 'y', value: -25 }], ['finish_sketch', {}],
      ['delete_feature', { feature: 'Extrude 2' }], ['extrude', { sketch: 'Sketch 2', operation: 'remove', depth: 10 }]], [true, true, false]],
    ['onshape-modify-bracket', 'widening without re-centering', [['edit_sketch', { sketch: 'Sketch 1' }], ['dimension', { entity: 1, field: 'width', value: 90 }], ['finish_sketch', {}]], [false, false, false]],
    ['onshape-plate', 'patterned corner holes count the same', [
      ['start_sketch', { plane: 'Top' }], ['sketch_rect', { from: [-50, -30], to: [50, 30] }], ['finish_sketch', {}], ['extrude', { depth: 8 }],
      ['start_sketch', { plane: 'Top' }], ['sketch_circle', { center: [0, 0], diameter: 30 }], ['finish_sketch', {}], ['extrude', { operation: 'remove', end: 'through_all' }],
      ['start_sketch', { plane: 'Top' }], ['sketch_circle', { center: [40, 20], diameter: 6 }], ['sketch_circle', { center: [-40, -20], diameter: 6 }], ['finish_sketch', {}],
      ['extrude', { operation: 'remove', end: 'through_all' }], ['start_sketch', { plane: 'Top' }], ['sketch_circle', { center: [-40, 20], diameter: 6 }], ['sketch_circle', { center: [40, -20], diameter: 6 }],
      ['finish_sketch', {}], ['extrude', { operation: 'remove', end: 'through_all' }]], [true, true, true, true]],
    ['fl-chords', 'chords in the wrong order', [['add_channel', { instrument: 'Piano' }],
      ...[[1, ['C4', 'E4', 'G4']], [5, ['F3', 'A3', 'C4']], [9, ['A3', 'C4', 'E4']], [13, ['G3', 'B3', 'D4']]].flatMap(([s, ns]) => ns.map(p => ['add_note', { channel: 'Piano', pitch: p, start: s, length: 4 }]))], [true, false, true, false]],
    ['fl-fix-bassline', 'moving a correct note too', [['edit_note', { channel: 'Bass synth', pitch: 'E2', start: 7, new_pitch: 'F2' }], ['edit_note', { channel: 'Bass synth', pitch: 'A2', start: 15, new_pitch: 'A#2' }], ['edit_note', { channel: 'Bass synth', pitch: 'G2', start: 13, new_pitch: 'G#2' }]], [true, true, false]],
    ['fl-breakdown', 'deleting all drums is not a breakdown', [...[1, 2, 3, 4, 5, 6, 7, 8].map(bar => ['delete_clip', { track: 1, bar }])], [false, false, false]],
    ['fl-fix-mix', 'muting a channel to stop clipping', [['set_insert_volume', { insert: 'Master', db: 0 }], ...[1, 2, 4, 5].map(i => ['set_insert_volume', { insert: i, level: 0 }])], [false, false, false]],
  ];
  for (const [id, name, steps, expected] of cases) {
    const task = TASKS.find(t => t.id === id);
    const host = new HeadlessHost(task);
    let stepErr = null;
    for (const [a, args] of steps) { const r = host.act(a, args); if (!r.ok && !stepErr) stepErr = `${a} → ${r.error}`; }
    const got = evaluate(task, host.app, { strict: true });
    ok(!stepErr && got.every((g, i) => g === expected[i]), `${id}: ${name}`, stepErr || task.checks.map((c, i) => `${got[i] ? '✓' : '✗'}${got[i] === expected[i] ? '' : '(!)'} ${c.label}`).join(' | '));
  }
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

{
  const task = TASKS.find(t => t.id === 'fl-beat');
  const clean = new HeadlessHost(task);
  for (const [name, args] of SOLUTIONS[task.id]) clean.act(name, args);
  const expected = JSON.stringify(clean.app.state);
  const workspace = new Workspace(document.createElement('canvas'));
  workspace.load(task);
  for (const [label, host] of [['workspace', workspace], ['headless', new HeadlessHost(task)]]) {
    const first = JSON.stringify(host.app.state);
    const bad = host.act('toggle_step', { channel: 'Kick', steps: [16, 17] });
    ok(!bad.ok && JSON.stringify(host.app.state) === first, label + ': partly applied action rolls back');
    for (const [name, args] of SOLUTIONS[task.id]) host.act(name, args);
    const rubric = evaluate(task, host.app, { strict: true });
    const exported = new Session().export({ task, settings: {}, rubric, state: host.app.state, conversation: [], runs: [] });
    ok(rubric.every(Boolean) && JSON.stringify(exported.finalState) === expected, label + ': grading and export agree after a failed action and recovery');
  }
  workspace.undo();
  ok(!evaluate(task, workspace.app, { strict: true })[2] && workspace.app.state.clips.length === 3, 'undo restores the last arrangement and its grade');
  workspace.redo();
  ok(evaluate(task, workspace.app, { strict: true }).every(Boolean) && JSON.stringify(workspace.app.state) === expected, 'redo restores the solved arrangement');
  workspace.undo();
  const placed = workspace.act('place_clip', { track: 1, bar: 4, pattern: 'Pattern 1' });
  ok(placed.ok && JSON.stringify(workspace.app.state) === expected, 'new actions after undo use the restored arrangement');
}

{
  const broken = { id: 'broken-check', checks: [{ label: 'bad check', test() { throw new Error('missing fixture'); } }] };
  let message = '';
  try { evaluate(broken, {}, { strict: true }); } catch (error) { message = error.message; }
  ok(message.includes('broken-check') && message.includes('bad check') && message.includes('missing fixture'), 'strict grading identifies the failed check and cause');
  ok(evaluate(broken, {})[0] === false, 'interactive grading can continue after a grader error');
}

const el = document.getElementById('out');
el.textContent = `${failures ? failures + ' FAILED' : 'ALL PASSED'}  (${out.length} assertions)\n\n` + out.join('\n');
el.className = failures ? 'fail' : 'pass';
document.title = failures ? 'FAIL' : 'PASS';
