import { HeadlessHost, Workspace } from '../src/workspace.js';
import { Session } from '../src/session.js';
import { TASKS, evaluate, KINDS } from '../src/tasks.js';
import { SOLUTIONS } from './solutions.js';
import { EXAMPLE, PS_EXAMPLE, EXAMPLES } from '../src/example.js';

const out = [];
let failures = 0;
const ok = (cond, name, detail = '') => {
  if (!cond) failures++;
  out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  — ' + detail : ''}`);
};

// ------------------------------------------------------------------ tasks
ok(new Set(TASKS.map(t => t.id)).size === TASKS.length, 'task ids are unique');
ok(Object.values(SOLUTIONS).every(steps => steps.every(st => Array.isArray(st) && typeof st[0] === 'string')), 'every reference step is a plain [action, args] pair (the benchmark mock replays them)');
ok(TASKS.every(t => KINDS[t.kind]), 'every task has a known type', TASKS.filter(t => !KINDS[t.kind]).map(t => t.id).join(', '));
ok(Object.keys(KINDS).every(k => TASKS.some(t => t.kind === k)), 'every task type has tasks');
for (const app of ['FL Studio', 'Photoshop']) {
  ok(TASKS.filter(t => t.app === app).length === 20, `${app} has 20 tasks`);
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
  host.app.dispose?.();
  ok(JSON.stringify(task.setup) === pristine, `${task.id}: working in the app leaves the task's starting file untouched`);
  ok(after.every(Boolean), `${task.id}: reference solution passes every check`, task.checks.map((c, i) => (after[i] ? '✓ ' : '✗ ') + c.label).join(' | '));
}

// ------------------------------------------- rubrics judge results, not paths
// Each case runs a plausible attempt and states exactly which checks it should
// pass: common mistakes must fail the right check, and other valid ways of
// doing the task must pass.
{
  const S = id => SOLUTIONS[id];
  const without = (id, ...names) => S(id).filter(st => typeof st === 'function' || !names.includes(st[0]));
  const cases = [
    // ---- FL Studio
    ['fl-beat', 'claps on beats one and three miss the backbeat', [
      ...S('fl-beat'), ['toggle_step', { channel: 'Clap', steps: [5, 13, 1, 9] }]], [false, true, true]],
    ['fl-beat', 'clap and snare can share the backbeat and add fills', [
      ...S('fl-beat'), ['toggle_step', { channel: 'Clap', steps: [13, 16] }],
      ['toggle_step', { channel: 'Snare', step: 13 }]], [true, true, true]],
    ['fl-chords', 'chords in the wrong order', [['add_channel', { instrument: 'Piano' }],
      ...[[1, ['C4', 'E4', 'G4']], [5, ['F3', 'A3', 'C4']], [9, ['A3', 'C4', 'E4']], [13, ['G3', 'B3', 'D4']]].flatMap(([s, ns]) => ns.map(p => ['add_note', { channel: 'Piano', pitch: p, start: s, length: 4 }]))], [true, false, true, false]],
    ['fl-fix-bassline', 'moving a correct note too', [['edit_note', { channel: 'Bass synth', pitch: 'E2', start: 7, new_pitch: 'F2' }], ['edit_note', { channel: 'Bass synth', pitch: 'A2', start: 15, new_pitch: 'A#2' }], ['edit_note', { channel: 'Bass synth', pitch: 'G2', start: 13, new_pitch: 'G#2' }]], [true, true, false]],
    ['fl-breakdown', 'deleting all drums is not a breakdown', [...[1, 2, 3, 4, 5, 6, 7, 8].map(bar => ['delete_clip', { track: 1, bar }])], [false, false, false]],
    ['fl-fix-mix', 'muting a channel to stop clipping', [['set_insert_volume', { insert: 'Master', db: 0 }], ...[1, 2, 4, 5].map(i => ['set_insert_volume', { insert: i, level: 0 }])], [false, false, false]],
    ['fl-trap', 'a house backbeat (snare on 5 and 13) is not half-time', [
      ...S('fl-trap').filter(([n, a]) => !(n === 'toggle_step' && a.channel === 'Snare')), ['toggle_step', { channel: 'Snare', steps: [5, 13] }]], [true, false, true, true, true]],
    ['fl-trap', 'an 808 that misses the kick fails', [
      ...S('fl-trap').filter(([n, a]) => a.channel !== '808'), ['add_note', { channel: '808', pitch: 'C2', start: 1, length: 2 }], ['add_note', { channel: '808', pitch: 'C2', start: 3, length: 2 }], ['add_note', { channel: '808', pitch: 'C2', start: 9, length: 2 }]], [true, true, true, true, false]],
    ['fl-lofi', 'triads are not seventh chords', [['set_tempo', { bpm: 85 }], ['set_swing', { percent: 40 }], ['add_channel', { instrument: 'Pad' }],
      ...[[1, ['D3', 'F3', 'A3']], [17, ['G3', 'B3', 'D4']], [33, ['C3', 'E3', 'G3']], [49, ['A2', 'C3', 'E3']]].flatMap(([start, ns]) => ns.map(pitch => ['add_note', { channel: 'Pad', pitch, start, length: 16, velocity: 60 }]))], [true, true, false, false]],
    ['fl-arp', 'a fast arpeggio with a wrong note fails the chord-tone check', [
      ...S('fl-arp').filter(([n, a]) => !(n === 'add_note' && a.start === 6)), ['add_note', { channel: 'Pluck', pitch: 'D4', start: 6, length: 1 }]], [true, false, true]],
    ['fl-bass-follow', 'a bass line in the wrong octave', [
      ...[['A2', 'E3'], ['F2', 'C3'], ['C3', 'G3'], ['G2', 'D3']].flatMap(([r, f], b) => [['add_note', { channel: 'Bass synth', pitch: r, start: b * 16 + 1, length: 6 }], ['add_note', { channel: 'Bass synth', pitch: f, start: b * 16 + 9, length: 4 }]])], [true, true, true, false]],
    ['fl-call-response', 'answering on top of the call', [
      ...[['D5', 1, 2], ['E5', 3, 2], ['D5', 5, 2], ['B4', 7, 2], ['C5', 9, 8]].map(([pitch, start, length]) => ['add_note', { channel: 'Piano', pitch, start, length }])], [false, true, false, true]],
    ['fl-stereo', 'panning everything the same way', [
      ['set_channel_pan', { channel: 'Hat', pan: 40 }], ['set_channel_pan', { channel: 'Perc', pan: 40 }], ['set_channel_pan', { channel: 'Kick', pan: 30 }], ...S('fl-stereo').slice(2)], [true, false, false, true]],
    ['fl-fix-mud', 'moving the bass instead of the pad', [
      ...[['C2', 1, 'C3'], ['C2', 9, 'C3'], ['D#2', 13, 'D#3']].map(([pitch, start, new_pitch]) => ['edit_note', { channel: 'Bass synth', pitch, start, new_pitch }]), ...S('fl-fix-mud').slice(6)], [false, true, true]],
    ['fl-fix-overlap', 'deleting the quiet note loses the melody', [
      ['delete_note', { channel: 'Lead synth', pitch: 'C5', start: 3 }], ['edit_note', { channel: 'Lead synth', pitch: 'E5', start: 5, length: 4 }], ['delete_note', { channel: 'Lead synth', pitch: 'G5', start: 9 }]], [true, true, true, false]],
    ['fl-cleanup', 'deleting a used channel is not cleanup', [['delete_channel', { channel: 'Perc' }], ['delete_channel', { channel: 'Clap' }], ['delete_channel', { channel: 'Hat' }]], [false, false, false, false]],
    ['fl-release', 'a crash at bar 1 still leaves the empty bars', [...S('fl-release').slice(5)], [false, true, true, true, true]],
    // ---- Photoshop
    ['ps-straighten', 'rotating the wrong way', [['transform', { layer: 'Background', rotate: -3 }], ['crop', { x: 64, y: 40, width: 1472, height: 920 }]], [false, true, true]],
    ['ps-straighten', 'cropping too little leaves transparent corners', [['transform', { layer: 'Background', rotate: 3 }], ['crop', { x: 16, y: 10, width: 1568, height: 980 }]], [true, false, true]],
    ['ps-retouch', 'healing straight on the photo is destructive', [['select_tool', { tool: 'heal' }],
      ...[[420, 212], [820, 750], [150, 788], [300, 1000], [470, 350]].map(([x, y]) => ['spot_heal', { x, y, size: 30 }])], [false, true, false, true]],
    ['ps-retouch', 'a huge brush over the eye is not precise', [...S('ps-retouch'), ['spot_heal', { x: 200, y: 475, size: 120 }]], [true, true, true, false]],
    ['ps-sky', 'an unclipped photo filter also tints the sky', [...without('ps-sky', 'add_adjustment'), ['select_layer', { layer: 'Sunset Sky' }], ['add_adjustment', { type: 'Photo Filter', filter: 'Warming (85)', density: 40 }]], [true, true, false]],
    ['ps-sky', 'a rectangle is not the ridge line', [['select', { shape: 'rect', x: 0, y: 0, width: 1600, height: 380 }], ['add_mask', { layer: 'Sunset Sky' }], ...S('ps-sky').slice(3)], [false, true, true]],
    ['ps-color-splash', 'forgetting to invert turns only the umbrella grey', [S('ps-color-splash')[0], ['add_adjustment', { type: 'Black & White' }]], [true, false, false]],
    ['ps-cutout', 'a dark backdrop and no shadow', [['select_subject', {}], ['add_mask', { layer: 'Product' }], ['add_fill_layer', { kind: 'solid', color: '#202020' }], ['reorder_layer', { layer: 'Color Fill 1', to: 'bottom' }], S('ps-cutout').at(-1)], [true, false, false, true]],
    ['ps-cleanup-layers', 'deleting the visible title too', [['delete_layer', { layer: 'Layer 7' }], ['delete_layer', { layer: 'Layer 2' }], ['delete_layer', { layer: 'Layer 4' }]], [true, false, false, false]],
    ['ps-social-square', 'stretching the photo to the square', [['canvas_size', { width: 1080, height: 1080 }], ['transform', { layer: 'Photo', x: 0, y: 0, width: 1080, height: 1080 }], ['align', { layer: 'Title', horizontal: 'center' }], ['transform', { layer: 'Logo', x: 660, y: 900 }]], [true, false, true, true]],
    ['ps-social-square', 'scaling up a plain photo makes it soft', [...without('ps-social-square', 'convert_to_smart').filter(st => typeof st === 'function' || st[1].scale === undefined), ['transform', { layer: 'Photo', scale: 50 }], ['transform', { layer: 'Photo', scale: 80 }], ['transform', { layer: 'Photo', x: -420, y: 0 }]], [true, false, true, true]],
    ['ps-fix-exposure', 'Image ▸ Adjustments bakes the fix into the photo', [['image_adjustment', { layer: 'Background', type: 'Exposure', exposure: 1.3 }], ['image_adjustment', { layer: 'Background', type: 'Photo Filter', density: 50 }]], [true, true, false]],
    ['ps-fix-exposure', 'Levels and Color Balance are an equally valid fix', [['add_adjustment', { type: 'Levels', white: 110, gamma: 1.2 }], ['add_adjustment', { type: 'Color Balance' }], ['set_adjustment', { layer: 'Color Balance 1', tone: 'midtones', cyan_red: 40, yellow_blue: -40 }],
      ['set_adjustment', { layer: 'Color Balance 1', tone: 'shadows', cyan_red: 30, yellow_blue: -40 }], ['set_adjustment', { layer: 'Color Balance 1', tone: 'highlights', cyan_red: 30, yellow_blue: -40 }]], [true, true, true]],
    ['ps-double-exposure', 'Multiply instead of Screen', [...S('ps-double-exposure'), ['set_layer', { layer: 'Forest', blend: 'multiply' }]], [false, true, true]],
    ['ps-neon', 'a glow in a clashing colour', [...S('ps-neon'), ['add_style', { layer: 'OPEN LATE', style: 'outer glow', color: '#3ec8ff' }]], [true, true, false, true]],
    ['ps-fix-watermark', 'squashing the logo to fit', [['set_layer', { layer: 'Logo', blend: 'screen', opacity: 60 }], ['transform', { layer: 'Logo', width: 320, height: 60, x: 1232, y: 800 }]], [true, true, false, true]],
    ['ps-before-after', 'saturating the original photo instead of the copy', [['add_adjustment', { type: 'Hue/Saturation', saturation: 35 }], ['duplicate_layer', { layer: 'Photo', name: 'After' }], ['select', { shape: 'rect', x: 800, y: 0, width: 800, height: 1000 }], ['add_mask', { layer: 'After' }]], [true, false, true, false]],
    ['ps-thumbnail', 'an unclipped vibrance also changes the creator', [...without('ps-thumbnail', 'add_adjustment'), ['select_layer', { layer: 'Creator' }], ['add_adjustment', { type: 'Vibrance', vibrance: 50 }]], [true, true, true, false, true]],
    ['ps-thumbnail', 'exporting a PNG at the wrong size', [...without('ps-thumbnail', 'export'), ['export', { format: 'PNG', width: 1920 }]], [true, true, true, true, false]],
    ['ps-vignette', 'a hard-edged vignette', [['select', { shape: 'ellipse', x: 160, y: 100, width: 1280, height: 800 }], ['invert_selection', {}], ['add_fill_layer', { kind: 'solid', color: '#000000', name: 'Vignette' }], ['set_layer', { layer: 'Vignette', opacity: 45 }]], [true, true, false, true]],
    ['ps-print-flyer', 'changing ppi without resampling', [['image_size', { ppi: 300, resample: false }], ['set_mode', { mode: 'CMYK' }]], [false, true, false, false]],
    ['ps-color-grade', 'the grade backwards (orange shadows, teal highlights)', [['add_adjustment', { type: 'Color Balance' }], ['set_adjustment', { layer: 'Color Balance 1', tone: 'shadows', cyan_red: 20, yellow_blue: -20 }], ['set_adjustment', { layer: 'Color Balance 1', tone: 'highlights', cyan_red: -20, yellow_blue: 20 }], ...S('ps-color-grade').slice(3)], [false, false, true, true]],
    ['ps-fix-mask', 'deleting the mask instead of inverting it', [['delete_mask', { layer: 'Mug' }], ...S('ps-fix-mask').slice(1)], [false, true, true]],
    ['ps-color-swap', 'a global hue shift recolours the whole scene', [['add_adjustment', { type: 'Hue/Saturation', hue: 170 }]], [true, false, true]],
    ['ps-remove-distractions', 'one giant selection is not precise', [['new_layer', { name: 'Cleanup' }], ['select', { shape: 'rect', x: 1150, y: 600, width: 300, height: 340 }], ['content_aware_fill', {}],
      ['select', { shape: 'rect', x: 1100, y: 650, width: 300, height: 250 }], ['content_aware_fill', {}]], [true, true, true, false]],
    ['ps-poster', 'a headline tucked in the corner', [...without('ps-poster', 'align'), ['align', { layer: 'Details', horizontal: 'center' }]], [true, true, false, true, true]],
  ];
  for (const [id, name, steps, expected] of cases) {
    const task = TASKS.find(t => t.id === id);
    const host = new HeadlessHost(task);
    let stepErr = null;
    for (const st of steps) { const [a, args] = typeof st === 'function' ? st(host.app) : st; const r = host.act(a, args); if (!r.ok && !stepErr) stepErr = `${a} → ${r.error}`; }
    const got = evaluate(task, host.app, { strict: true });
    host.app.dispose?.();
    ok(!stepErr && got.every((g, i) => g === expected[i]), `${id}: ${name}`, stepErr || task.checks.map((c, i) => `${got[i] ? '✓' : '✗'}${got[i] === expected[i] ? '' : '(!)'} ${c.label}`).join(' | '));
  }
}

// ------------------------------------------------- scripted example session
{
  const task = TASKS.find(t => t.id === EXAMPLE.task);
  ok(!!task && task.app === 'FL Studio', 'example: task exists and is an FL Studio task');
  const host = new HeadlessHost(task);
  const snare = () => [...(host.app.q.pattern(host.app.state.current).steps[host.app.state.channels.find(c => c.name === 'Snare').id] || [])];
  const seen = [];
  let err = null, located = 0, total = 0; const lost = [];
  EXAMPLE.steps.forEach((step, i) => {
    for (const [name, args] of step.actions) {
      total++;
      if (host.app.locate(name, args)) located++; else lost.push(name + ' ' + JSON.stringify(args));
      const r = host.act(name, args);
      if (!r.ok && !err) err = `step ${i + 1} ${name} → ${r.error}`;
    }
    seen.push({ snare: snare(), rubric: evaluate(task, host.app) });
  });
  ok(!err, 'example: every scripted action succeeds', err);
  ok(located === total, 'example: the demo pointer can find every control it uses', `${located}/${total} missing ${lost.join(', ')}`);
  ok(JSON.stringify(seen[2].snare) === '[4,12]' && !seen[2].rubric[1], 'example: the learner\'s house backbeat fails the half-time check (the mistake)', JSON.stringify(seen[2]));
  ok(JSON.stringify(seen[3].snare) === '[8]' && seen[3].rubric[1], 'example: after the diagnosis the snare is half-time', JSON.stringify(seen[3]));
  ok(EXAMPLE.steps.some(s => s.move === 'Diagnosis') && EXAMPLE.steps.at(-1).move === 'Confirmation', 'example: follows the coaching arc through diagnosis to confirmation');
  {
    const st = host.app.state, melody = st.patterns.find(p => p.name === 'Melody'), trap = st.patterns.find(p => p.name === 'Trap');
    const bars = id => st.clips.filter(c => c.pattern === id).flatMap(c => Array.from({ length: c.len }, (_, k) => c.bar + k)).sort((a, b) => a - b);
    ok(st.mode === 'song' && JSON.stringify(bars(trap.id)) === '[2,3,4,5]' && JSON.stringify(bars(melody.id)) === '[0,1,2,3,4,5]',
      'example: ends in SONG mode with a melody intro and the beat dropping at bar 3', JSON.stringify({ trap: bars(trap.id), melody: bars(melody.id) }));
  }
  ok(evaluate(task, host.app).every(Boolean), 'example: session ends with every rubric check passed');
  host.app.dispose?.();
}

// ------------------------------------------- scripted Photoshop example
{
  const task = TASKS.find(t => t.id === PS_EXAMPLE.task);
  ok(!!task && task.app === 'Photoshop' && EXAMPLES.Photoshop === PS_EXAMPLE && EXAMPLES['FL Studio'] === EXAMPLE, 'Photoshop example: exists and is registered per app');
  const host = new HeadlessHost(task);
  const seen = [];
  let err = null, located = 0, total = 0; const lost = [];
  PS_EXAMPLE.steps.forEach((step, i) => {
    for (const [name, args] of step.actions) {
      total++;
      if (host.app.locate(name, args)) located++; else lost.push(name + ' ' + JSON.stringify(args));
      const r = host.act(name, args);
      if (!r.ok && !err) err = `step ${i + 1} ${name} → ${r.error}`;
    }
    seen.push(evaluate(task, host.app));
  });
  ok(!err, 'Photoshop example: every scripted action succeeds', err);
  ok(located === total, 'Photoshop example: the demo pointer can find every control it uses', `${located}/${total} missing ${lost.join(', ')}`);
  ok(seen[1][1] && !seen[1][0], 'Photoshop example: the stroke added before the mask outlines the whole photo (the mistake)', JSON.stringify(seen[1]));
  ok(seen[2][0] && seen[2][1], 'Photoshop example: after the diagnosis the creator is cut out and the stroke follows her', JSON.stringify(seen[2]));
  ok(PS_EXAMPLE.steps.some(s => s.move === 'Diagnosis') && PS_EXAMPLE.steps.at(-1).move === 'Confirmation', 'Photoshop example: follows the coaching arc through diagnosis to confirmation');
  ok(evaluate(task, host.app).every(Boolean), 'Photoshop example: session ends with every rubric check passed');
  host.app.dispose?.();
}

// ---------------------------------------------------- error handling rules
{
  const m = new HeadlessHost(TASKS.find(t => t.id === 'fl-beat'));
  const nope = m.act('toggle_step', { channel: 'Bass synth', step: 1 });
  ok(!nope.ok && /Channel rack/.test(nope.error), 'FL: unknown channel names the available channels', nope.error);
  const dup = m.act('new_pattern', { name: 'pattern 1' });
  ok(!dup.ok && m.app.state.patterns.length === 1, 'FL: duplicate pattern names are refused');
  const p = new HeadlessHost(TASKS.find(t => t.id === 'ps-cutout'));
  const before = JSON.stringify(p.app.state);
  const noSel = p.act('content_aware_fill', {});
  ok(!noSel.ok && /selection/i.test(noSel.error) && JSON.stringify(p.app.state) === before, 'Photoshop: Content-Aware Fill without a selection explains what to do and changes nothing', noSel.error);
  const badLayer = p.act('set_layer', { layer: 'Nope', opacity: 10 });
  ok(!badLayer.ok && /Product/.test(badLayer.error), 'Photoshop: unknown layer names list the real layers', badLayer.error);
  p.act('select_subject', {});
  p.act('add_mask', { layer: 'Product' });
  const twice = p.act('add_mask', { layer: 'Product' });
  ok(!twice.ok && /already has a mask/.test(twice.error), 'Photoshop: a second mask is refused');
  const fill = p.act('fill', { color: '#000000' });
  ok(!fill.ok && /pixel layer/.test(fill.error), 'Photoshop: painting needs a pixel layer', fill.error);
  // Transforms carry masks along with the photo.
  const l = p.app.q.layer('Product');
  const same = () => p.app.q.regionPoly(l, 'subject').every(([x, y], i) => Math.hypot(x - l.mask.pts[i][0], y - l.mask.pts[i][1]) < 0.5);
  p.act('transform', { layer: 'Product', x: l.x + 120, y: l.y - 400 });
  ok(same() && l.mask.pts[0][1] !== p.app.q.native(l).regions.subject[0][1] * 1000, 'Photoshop: masks move with their layer');
  p.act('transform', { layer: 'Product', scale: 50, rotate: 20, flip: true });
  const poly = p.app.q.regionPoly(l, 'subject');
  let agree = 0, n = 0;
  for (let y = 0; y < 1000; y += 20) for (let x = 0; x < 1400; x += 20) { n++; if (p.app.q.inPoly(l.mask.pts, x, y) === p.app.q.inPoly(poly, x, y)) agree++; }
  ok(agree / n > 0.995, 'Photoshop: masks follow scale, rotation and flip', `${agree}/${n}`);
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
