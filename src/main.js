// Page controller: task selection, rubric display, human coaching chat,
// simulated-learner evaluation runs, telemetry panels and export.

import { Workspace } from './workspace.js';
import { W, H } from './ui/kit.js';
import { TASKS, evaluate, APP_ORDER, KINDS } from './tasks.js';
import { coachTurn } from './coach.js';
import { learnerTurn, OPENERS, PERSONAS, DEFAULT_LEARNER_MODEL } from './learner.js';
import { EXAMPLES } from './example.js';
import { Session, loadHistory, saveRun, clearHistory, historyCSV, download } from './session.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ------------------------------------------------------------------ settings
const SETTINGS_KEY = 'digitalCoachSettings.v3';
const DEFAULTS = { endpoint: 'https://openrouter.ai/api/v1', coachModel: 'google/gemini-2.5-flash', learnerModel: DEFAULT_LEARNER_MODEL, coachContext: 'actions', learnerVision: true, seed: 20261202 };
const settings = { ...DEFAULTS, ...safeJSON(localStorage.getItem(SETTINGS_KEY)) };
settings.learnerModel ||= DEFAULT_LEARNER_MODEL;
let apiKey = sessionStorage.getItem('digitalCoachKey') || '';
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
const llmSettings = () => ({ ...settings, apiKey });

// -------------------------------------------------------------------- state
const session = new Session();
let task = null;
let rubric = [];
let conversation = [];      // [{ role: 'learner' | 'coach', text, image?, actions?, sim? }]
let pendingActions = [];    // UI actions since the last learner message
let run = null;             // active evaluation
let busy = false;
let lastSnapshotActions = 0;
let actionCounter = 0;

const ws = new Workspace($('#workspace'), {
  onAction: (a) => {
    actionCounter++;
    const summary = summarize(a);
    session.log('action', { source: a.source, name: a.name, args: a.args, ok: a.ok, error: a.error, summary });
    if (a.source === 'ui') pendingActions.push({ name: a.name, args: a.args, ok: a.ok, error: a.error, summary });
    if (pendingActions.length > 40) pendingActions.shift();
  },
  onChange: () => updateRubric(),
});

function summarize(a) {
  const args = a.args && Object.keys(a.args).length ? ' ' + JSON.stringify(a.args).replace(/"(\w+)":/g, '$1:').slice(0, 140) : '';
  return a.name + args;
}

// ------------------------------------------------------------------- tasks
function buildPicker() {
  const sel = $('#task-select');
  const groups = {};
  for (const name of APP_ORDER) { groups[name] = el('optgroup'); groups[name].label = name; sel.append(groups[name]); }
  for (const t of TASKS) {
    const o = el('option', null, `${t.title} · ${KINDS[t.kind].label}`);
    o.value = t.id;
    groups[t.group || t.app].append(o);
  }
  sel.onchange = () => { if (!run && !demo) loadTask(sel.value); };
}

function loadTask(id) {
  task = TASKS.find(t => t.id === id) || TASKS[0];
  $('#task-select').value = task.id;
  history.replaceState(null, '', '#' + task.id);
  $('#task-title').textContent = task.title;
  $('#task-goal').textContent = task.goal;
  const badge = $('#app-badge');
  badge.textContent = task.app;
  badge.className = 'badge ' + task.app.split(' ')[0];
  const kind = $('#kind-badge');
  kind.textContent = KINDS[task.kind].label;
  kind.title = KINDS[task.kind].blurb;
  kind.className = 'badge kind ' + task.kind;
  rubric = [];
  ws.load(task);
  conversation = [];
  pendingActions = [];
  renderWelcome();
  session.log('task_loaded', { task: task.id });
  snapshot('Task start');
}

// While an example plays, the rubric is still evaluated (and milestones
// logged) after every action, but the chips stay pending: `rubricHeld` is the
// number of checks revealed so far, or null when the rubric shows live.
let rubricHeld = null;
function renderRubric(prev = rubric) {
  const shown = rubricHeld ?? Infinity;
  $('#rubric').replaceChildren(...task.checks.map((c, i) => {
    if (i >= shown) return el('li', 'pending', c.label);
    const li = el('li', rubric[i] ? 'done' : '', c.label);
    if (rubric[i] && (rubricHeld !== null ? i === shown - 1 : prev.length && !prev[i])) li.classList.add('flash');
    return li;
  }));
  const n = rubric.slice(0, shown).filter(Boolean).length;
  $('#score-text').textContent = rubricHeld === 0 ? `– / ${rubric.length}` : `${n} / ${rubric.length}`;
  $('#score-bar').style.width = (rubric.length ? n / rubric.length * 100 : 0) + '%';
  $('#score-note').textContent = rubricHeld === 0 ? 'checked when the example ends' : 'rubric checks';
}
function updateRubric() {
  if (!task || !ws.app) return;
  const prev = rubric;
  rubric = evaluate(task, ws.app);
  renderRubric(prev);
  if (prev.length === rubric.length) {
    rubric.forEach((pass, i) => {
      if (pass !== prev[i]) {
        session.log('milestone', { check: task.checks[i].label, passed: pass, turn: run?.turn ?? null });
        if (pass && run) run.milestones.push({ label: task.checks[i].label, turn: run.turn });
        if (pass) snapshot('✓ ' + task.checks[i].label);
      }
    });
  }
}
const allPassed = () => rubric.length > 0 && rubric.every(Boolean);

// --------------------------------------------------------------- snapshots
function snapshot(label) {
  if (!ws.app) return;
  session.snapshot(ws.screenshot(900, 0.7), label, { task: task.id, passed: rubric.filter(Boolean).length, total: task.checks.length });
  lastSnapshotActions = actionCounter;
}
setInterval(() => { if (!run && actionCounter > lastSnapshotActions + 2) snapshot('Periodic'); }, 20000);

// -------------------------------------------------------------------- chat
function renderWelcome() {
  const box = $('#messages');
  box.replaceChildren();
  const w = el('div', 'welcome');
  w.append(el('b', null, 'Your coach can see this window.'));
  w.append(el('span', null, 'Work in the app and ask whenever you want help. Each message sends a screenshot of what you see.'));
  const starters = el('div', 'starters');
  for (const s of ['What should I do first?', 'What am I looking at on this screen?', 'I tried something. Did it work?']) {
    const b = el('button', null, s);
    b.type = 'button';
    b.onclick = () => { $('#prompt').value = s; sendHuman(); };
    starters.append(b);
  }
  w.append(starters);
  const demos = el('div', 'example-row');
  for (const [app, label, tip] of [['FL Studio', '▶ FL Studio example', 'A scripted coach and learner build a trap beat, with a melody and a drop. No API key needed.'],
    ['Photoshop', '▶ Photoshop example', 'A scripted coach and learner make a video thumbnail pop. No API key needed.']]) {
    const demo = el('button', 'example-btn', label);
    demo.type = 'button';
    demo.title = tip;
    demo.onclick = () => playExample(app);
    demos.append(demo);
  }
  w.append(demos);
  box.append(w);
  updateContextNote();
}

function bubble(role, text, opts = {}) {
  const box = $('#messages');
  box.querySelector('.welcome')?.remove();
  const m = el('div', `msg ${role}${opts.sim ? ' sim' : ''}${opts.err ? ' err' : ''}`);
  if (role !== 'system') m.append(el('span', 'who', opts.who || (role === 'coach' ? 'Coach' : 'You')));
  appendRich(m, text);
  if (opts.actions?.length) {
    const chips = el('div', 'chips');
    for (const a of opts.actions) {
      const c = el('span', 'chip' + (a.ok ? '' : ' fail'), '▸ ' + a.summary);
      c.title = a.ok ? a.summary : `${a.summary}\nFailed: ${a.error}`;
      chips.append(c);
    }
    m.append(chips);
  }
  if (opts.meta) m.append(el('span', 'meta', opts.meta));
  box.append(m);
  box.scrollTop = box.scrollHeight;
  return m;
}
function appendRich(node, text) {
  // **bold** only; everything else as plain text.
  String(text).split(/(\*\*[^*]+\*\*)/g).forEach(part => {
    if (/^\*\*[^*]+\*\*$/.test(part)) node.append(el('b', null, part.slice(2, -2)));
    else if (part) node.append(document.createTextNode(part));
  });
}

function setStatus(text, thinking = false) {
  const s = $('#coach-status');
  s.textContent = text;
  s.classList.toggle('thinking', thinking);
}
function idleStatus() {
  setStatus(apiKey ? `${settings.coachModel} · ready` : 'Add an API key in Settings to start');
}
function updateContextNote() {
  $('#context-note').textContent = {
    screenshot: 'The coach sees a screenshot of the app window with every learner message.',
    actions: 'The coach sees a screenshot plus the learner\'s action trace since its last reply.',
    full: 'The coach sees a screenshot, the action trace, and a text summary of the UI.',
  }[settings.coachContext];
}

function ensureKey() {
  if (apiKey || /localhost|127\.0\.0\.1/.test(settings.endpoint)) return true;
  openSettings();
  $('#api-key').focus();
  return false;
}

async function askCoach(signal) {
  setStatus('Looking at the screen', true);
  const t = performance.now();
  try {
    const r = await coachTurn({ settings: llmSettings(), task, phase: currentPhase(), history: conversation, uiText: ws.app.describe(), signal });
    conversation.push({ role: 'coach', text: r.text });
    bubble('coach', r.text, { meta: `${(r.latencyMs / 1000).toFixed(1)} s${r.usage.completion ? ` · ${r.usage.prompt}+${r.usage.completion} tokens` : ''}` });
    session.log('coach_message', { text: r.text, latencyMs: r.latencyMs, usage: r.usage, model: settings.coachModel });
    if (run) { run.coachWords.push(r.text.split(/\s+/).filter(Boolean).length); run.latency.push(r.latencyMs); run.prompt += r.usage.prompt; run.completion += r.usage.completion; }
    return r;
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    bubble('system', 'Coach error: ' + e.message, { err: true });
    session.log('error', { where: 'coach', message: e.message, ms: Math.round(performance.now() - t) });
    throw e;
  } finally { idleStatus(); }
}

async function sendHuman() {
  const input = $('#prompt');
  const text = input.value.trim();
  if (!text || busy || run || demo) return;
  if (!ensureKey()) return;
  busy = true;
  $('#send').disabled = true;
  input.value = '';
  const actions = pendingActions.splice(0);
  const image = ws.screenshot(1200);
  conversation.push({ role: 'learner', text, image, actions });
  bubble('learner', text, { actions: settings.coachContext === 'screenshot' ? [] : actions.slice(-8) });
  session.log('learner_message', { text, source: 'human', actionsSinceLast: actions.length });
  snapshot('Learner asked');
  try { await askCoach(); } catch { /* shown in chat */ }
  busy = false;
  $('#send').disabled = false;
  input.focus();
}

// --------------------------------------------------------------- evaluation
const currentPhase = () => run?.phase || $('#phase').value;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function executeLearnerActions(actions, signal) {
  const results = [];
  for (const a of actions) {
    if (signal.aborted) break;
    const r = ws.act(a.name, a.args || {}, 'learner');
    const summary = summarize({ name: a.name, args: a.args });
    results.push({ name: a.name, args: a.args, ok: r.ok, error: r.error, summary });
    run.actions++;
    if (!r.ok) run.failed++;
    await sleep(260);
  }
  return results;
}

async function runEpisode(signal) {
  const persona = run.persona, phase = run.phase;
  const label = PERSONAS[persona].label;
  loadTask(task.id);
  session.log('run_start', { task: task.id, persona, phase, maxTurns: run.maxTurns, coachModel: settings.coachModel, learnerModel: settings.learnerModel, coachContext: settings.coachContext });
  bubble('system', `Simulated run · ${label} · ${phase === 'transfer' ? 'independent transfer' : 'guided practice'} · up to ${run.maxTurns} coach turns`);
  let lastResults = [];
  let opener = OPENERS[persona];
  let openerActions = [];
  if (phase === 'transfer') {
    status(`Learner is trying the task alone…`);
    const lt = await learnerTurn({ settings: llmSettings(), task, app: ws.app, persona, phase, coachText: null, screenshot: ws.screenshot(1000), history: [], lastResults: [], uiText: ws.app.describe(), turn: 0, signal });
    openerActions = await executeLearnerActions(lt.actions, signal);
    lastResults = openerActions;
    opener = lt.say;
  }
  conversation.push({ role: 'learner', text: opener, image: ws.screenshot(1200), actions: openerActions, sim: true });
  bubble('learner', opener, { sim: true, who: 'Learner · ' + label, actions: openerActions });
  session.log('learner_message', { text: opener, source: 'simulated', persona });

  for (let turn = 1; turn <= run.maxTurns; turn++) {
    if (signal.aborted) break;
    run.turn = turn;
    status(`Turn ${turn}/${run.maxTurns}: coach is responding…`);
    const coach = await askCoach(signal);
    snapshot(`Turn ${turn}: coach replied`);
    if (signal.aborted) break;
    status(`Turn ${turn}/${run.maxTurns}: learner is acting…`);
    const lt = await learnerTurn({
      settings: llmSettings(), task, app: ws.app, persona, phase, coachText: coach.text, screenshot: ws.screenshot(1000),
      history: conversation.slice(0, -1), lastResults, uiText: ws.app.describe(), turn, signal,
    });
    session.log('learner_thought', { text: lt.thought, persona });
    const results = await executeLearnerActions(lt.actions, signal);
    lastResults = results;
    run.turnsUsed = turn;
    const done = allPassed();
    conversation.push({ role: 'learner', text: lt.say, image: ws.screenshot(1200), actions: results, sim: true });
    bubble('learner', lt.say, { sim: true, who: 'Learner · ' + label, actions: results, meta: lt.thought ? 'thinking: ' + lt.thought : '' });
    session.log('learner_message', { text: lt.say, source: 'simulated', persona, actions: results.length, failed: results.filter(r => !r.ok).length });
    snapshot(`Turn ${turn}: learner acted`);
    if (done) { run.turnToSuccess = turn; run.stopReason = 'completed'; break; }
  }
  if (!run.stopReason) run.stopReason = signal.aborted ? 'stopped' : 'turn limit';
}

function status(text, kind = 'running') {
  const s = $('#run-status');
  s.textContent = text;
  s.className = 'run-status ' + kind;
}

function finishRecord(t0) {
  const passed = rubric.filter(Boolean).length;
  const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
  const record = {
    at: new Date().toISOString(), taskId: task.id, title: task.title, app: task.app, kind: task.kind,
    coachModel: settings.coachModel, learnerModel: settings.learnerModel,
    persona: run.persona, phase: run.phase, coachContext: settings.coachContext, seed: settings.seed, maxTurns: run.maxTurns,
    success: passed === task.checks.length, passed, total: task.checks.length,
    turnsUsed: run.turnsUsed || 0, turnToSuccess: run.turnToSuccess ?? '', learnerActions: run.actions, failedActions: run.failed,
    avgCoachWords: avg(run.coachWords), avgLatencyMs: avg(run.latency), promptTokens: run.prompt, completionTokens: run.completion,
    durationMs: Math.round(performance.now() - t0), stopReason: run.stopReason, milestones: run.milestones,
  };
  saveRun(record);
  session.log('run_end', { ...record });
  return record;
}

async function startRuns() {
  if (run || busy || demo) return;
  if (!ensureKey()) return;
  const scope = $('#scope').value;
  const list = scope === 'task' ? [task] : scope === 'app' ? TASKS.filter(t => t.app === task.app) : scope === 'kind' ? TASKS.filter(t => t.kind === task.kind) : TASKS;
  const controller = new AbortController();
  const records = [];
  $('#run').disabled = true;
  $('#stop').hidden = false;
  $('#task-select').disabled = true;
  $('#reset').disabled = true;
  $('#send').disabled = true;
  try {
    for (const [i, t] of list.entries()) {
      if (controller.signal.aborted) break;
      task = t;
      run = {
        persona: $('#persona').value, phase: $('#phase').value, maxTurns: Math.max(1, Math.min(30, Number($('#max-turns').value) || 10)),
        turn: 0, turnsUsed: 0, actions: 0, failed: 0, coachWords: [], latency: [], prompt: 0, completion: 0, milestones: [], stopReason: null,
        controller,
      };
      run.stop = () => controller.abort();
      const t0 = performance.now();
      if (list.length > 1) bubble('system', `Task ${i + 1} of ${list.length}: ${t.title}`);
      try {
        await runEpisode(controller.signal);
      } catch (e) {
        run.stopReason = e.name === 'AbortError' ? 'stopped' : 'error: ' + e.message;
        if (e.name !== 'AbortError') session.log('error', { where: 'run', message: e.message });
      }
      const rec = finishRecord(t0);
      records.push(rec);
      renderMetrics(rec);
      renderHistory();
      if (rec.stopReason.startsWith('error')) break;
    }
    const ok = records.filter(r => r.success).length;
    const last = records[records.length - 1];
    if (records.length === 1) status(`${last.success ? 'Completed' : 'Not completed'} — ${last.passed}/${last.total} checks after ${last.turnsUsed} coach turn(s) (${last.stopReason}).`, last.success ? 'ok' : last.stopReason.startsWith('error') ? 'err' : '');
    else status(`Suite finished: ${ok}/${records.length} tasks completed. See Run history for details.`, ok === records.length ? 'ok' : '');
  } finally {
    run = null;
    $('#run').disabled = false;
    $('#stop').hidden = true;
    $('#task-select').disabled = false;
    $('#reset').disabled = false;
    $('#send').disabled = false;
    idleStatus();
  }
}

function renderMetrics(r) {
  const box = $('#run-metrics');
  const m = (v, label) => { const d = el('div', 'metric'); d.append(el('b', null, v), el('small', null, label)); return d; };
  box.replaceChildren(
    m(`${r.passed}/${r.total}`, 'rubric checks'),
    m(r.success ? `turn ${r.turnToSuccess}` : '—', 'completed at'),
    m(String(r.turnsUsed), 'coach turns'),
    m(`${r.learnerActions} (${r.failedActions})`, 'actions (failed)'),
    m(String(r.avgCoachWords), 'words per coach turn'),
    m((r.avgLatencyMs / 1000).toFixed(1) + ' s', 'coach latency'),
    m(r.milestones.length ? r.milestones.map(x => 'T' + x.turn).join(' ') : '—', 'milestone turns'),
  );
}

// ------------------------------------------------------------------ example
// Plays a scripted coaching session (src/example.js) with no model calls.
// The learner's actions go through ws.act like any run, so the rubric, event
// log and replay snapshots update live.
let demo = null;
// app: which app's example to play; defaults to the current task's app.
async function playExample(app) {
  if (run || busy || demo) return;
  const EXAMPLE = EXAMPLES[typeof app === 'string' ? app : task.app] || EXAMPLES['FL Studio'];
  demo = new AbortController();
  const { signal } = demo;
  const lock = on => {
    for (const id of ['#run', '#task-select', '#reset', '#send']) $(id).disabled = on;
    $('#stop').hidden = !on;
  };
  lock(true);
  const wait = ms => new Promise(r => { const t = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
  try {
    rubricHeld = 0;
    loadTask(EXAMPLE.task);
    await ws.ghostTo(W * 0.55, H * 0.55, 10);
    bubble('system', `Example session · ${task.title} · scripted coach and learner, no API key needed. The rubric above is checked when the session ends.`);
    session.log('example_start', { task: task.id });
    status('Example: the learner opens the session…');
    await wait(900);
    bubble('learner', EXAMPLE.opener, { sim: true, who: 'Learner · example' });
    for (const [i, step] of EXAMPLE.steps.entries()) {
      if (signal.aborted) break;
      status(`Example step ${i + 1}/${EXAMPLE.steps.length}: ${step.move}`);
      setStatus('Looking at the screen', true);
      await wait(1100);
      if (signal.aborted) break;
      bubble('coach', step.coach, { who: `Coach · ${step.move}`, meta: 'preloaded instruction' });
      idleStatus();
      await wait(1800);
      const results = [];
      for (const [name, args] of step.actions) {
        if (signal.aborted) break;
        // Glide the demo pointer to the control first, so the viewer sees
        // where the action happens; drags press, move, then release.
        const at = ws.app.locate?.(name, args);
        if (at) {
          await ws.ghostTo(at.x, at.y, step.actions.length > 4 ? 380 : 620);
          if (signal.aborted) break;
          if (at.to) { ws.ghostPress(true); await wait(160); await ws.ghostTo(at.to.x, at.to.y, 420); }
          else ws.ghostClick();
        }
        const r = ws.act(name, args, 'learner');
        if (at?.to) ws.ghostPress(false);
        results.push({ name, args, ok: r.ok, error: r.error, summary: summarize({ name, args }) });
        await wait(at ? 260 : 700);
      }
      if (signal.aborted) break;
      if (step.say) bubble('learner', step.say, { sim: true, who: 'Learner · example', actions: results });
      snapshot(`Example step ${i + 1}: ${step.move}`);
      await wait(900);
    }
    // Stopping the example silences the beat; a finished example keeps playing.
    if (signal.aborted && ws.app.ui?.playing) ws.act('play', { on: false }, 'learner');
    const n = rubric.filter(Boolean).length;
    // Reveal the held rubric: all at once if stopped, one check at a time if finished.
    if (signal.aborted) { rubricHeld = null; renderRubric(); }
    else {
      status('Example finished. Checking the result against the rubric…');
      await new Promise(r => setTimeout(r, 700));
      for (let i = 1; i <= rubric.length; i++) { rubricHeld = i; renderRubric(); await new Promise(r => setTimeout(r, 450)); }
      rubricHeld = null; renderRubric();
    }
    status(signal.aborted ? 'Example stopped.' : `Example finished: ${n}/${rubric.length} rubric checks passed. Reset the task to try it yourself, or add an API key to evaluate a real coach.`, signal.aborted ? '' : 'ok');
    session.log('example_end', { task: task.id, passed: n, total: rubric.length, stopped: signal.aborted });
  } finally {
    if (rubricHeld !== null) { rubricHeld = null; renderRubric(); }
    ws.ghostHide();
    demo = null;
    lock(false);
    idleStatus();
  }
}

// ------------------------------------------------------------------- panels
function selectTab(name) {
  document.querySelectorAll('.tabs [role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach(p => { p.hidden = p.dataset.panel !== name; });
  if (name === 'log') renderEvents();
  if (name === 'replay') renderReplay(true);
  if (name === 'history') renderHistory();
}

const FILTERS = {
  all: () => true,
  action: e => e.type === 'action',
  chat: e => /message|thought/.test(e.type),
  milestone: e => e.type === 'milestone',
  run: e => /run_|error|task_loaded/.test(e.type),
};
function eventText(e) {
  if (e.type === 'action') return `${e.source === 'learner' ? '[learner] ' : ''}${e.summary}${e.ok ? '' : '  ✗ ' + e.error}`;
  if (e.type === 'milestone') return `${e.passed ? '✓' : '✗'} ${e.check}`;
  if (e.type === 'run_end') return `${e.taskId}: ${e.passed}/${e.total}, ${e.turnsUsed} turns, ${e.stopReason}`;
  return e.text || e.message || e.task || '';
}
let eventsQueued = false;
function renderEvents() {
  eventsQueued = false;
  $('#log-count').textContent = session.events.length;
  if ($('[data-panel=log]').hidden) return;
  const f = FILTERS[$('#log-filter').value];
  const items = session.events.filter(f).slice(-300).reverse().map(e => {
    const li = el('li', e.type === 'milestone' ? 'milestone' : e.ok === false || e.type === 'error' ? 'fail' : '');
    li.append(el('time', null, (e.t / 1000).toFixed(1)), el('b', null, e.type), el('span', null, eventText(e)));
    li.title = JSON.stringify(e, null, 1).slice(0, 1200);
    return li;
  });
  $('#events').replaceChildren(...items);
}
function renderReplay(jumpToEnd) {
  const n = session.snapshots.length;
  $('#snap-count').textContent = n;
  const range = $('#replay-range');
  const atEnd = Number(range.value) >= Number(range.max) - 0;
  range.max = Math.max(0, n - 1);
  if (jumpToEnd || atEnd) range.value = range.max;
  if ($('[data-panel=replay]').hidden || !n) return;
  const s = session.snapshots[Number(range.value)];
  const img = $('#replay-image');
  img.src = s.image;
  img.hidden = false;
  $('#replay-caption').textContent = `${Number(range.value) + 1}/${n} · ${(s.t / 1000).toFixed(1)} s · ${s.task} · ${s.label} · ${s.passed}/${s.total} checks`;
}
function renderHistory() {
  const runs = loadHistory();
  $('#run-count').textContent = runs.length;
  if ($('[data-panel=history]').hidden) return;
  const rows = runs.slice(0, 200).map(r => {
    const tr = el('tr');
    const cells = [
      new Date(r.at).toLocaleString(), r.title, r.coachModel, `${PERSONAS[r.persona]?.label || r.persona} · ${r.phase}`, r.coachContext,
      `${r.passed}/${r.total}${r.success ? ' ✓' : ''}`, `${r.turnsUsed}${r.turnToSuccess !== '' ? ' (done T' + r.turnToSuccess + ')' : ''}`,
      `${r.learnerActions} (${r.failedActions})`, r.avgCoachWords,
    ];
    cells.forEach((c, i) => { const td = el('td', i === 5 ? (r.success ? 'ok' : r.passed ? 'partial' : '') : '', String(c)); tr.append(td); });
    tr.title = r.stopReason;
    return tr;
  });
  $('#history tbody').replaceChildren(...rows);
  // per-model summary
  const by = {};
  for (const r of runs) {
    const k = r.coachModel;
    by[k] ||= { n: 0, ok: 0, checks: 0, total: 0 };
    by[k].n++; by[k].ok += r.success ? 1 : 0; by[k].checks += r.passed; by[k].total += r.total;
  }
  // per task type (older records predate the field; look it up by task id)
  const byKind = {};
  for (const r of runs) {
    const k = r.kind || TASKS.find(t => t.id === r.taskId)?.kind;
    if (!KINDS[k]) continue;
    byKind[k] ||= { n: 0, ok: 0, checks: 0, total: 0 };
    byKind[k].n++; byKind[k].ok += r.success ? 1 : 0; byKind[k].checks += r.passed; byKind[k].total += r.total;
  }
  const metric = (label, v) => {
    const d = el('div', 'metric');
    d.append(el('b', null, `${Math.round(v.ok / v.n * 100)}% · ${Math.round(v.checks / v.total * 100)}%`), el('small', null, `${label} — tasks completed · checks passed (${v.n} runs)`));
    return d;
  };
  $('#history-summary').replaceChildren(
    ...Object.entries(by).map(([k, v]) => metric(k, v)),
    ...(Object.keys(byKind).length > 1 ? Object.keys(KINDS).filter(k => byKind[k]).map(k => metric(KINDS[k].label + ' tasks', byKind[k])) : []),
  );
}
session.onEvent(e => {
  if (e.type === '__snapshot') { renderReplay(false); return; }
  if (!eventsQueued) { eventsQueued = true; requestAnimationFrame(renderEvents); }
});

// ----------------------------------------------------------------- settings
function openSettings() {
  $('#endpoint').value = settings.endpoint;
  $('#api-key').value = apiKey;
  $('#remember-key').checked = !!sessionStorage.getItem('digitalCoachKey');
  $('#coach-model').value = settings.coachModel;
  $('#learner-model').value = settings.learnerModel;
  $('#coach-context').value = settings.coachContext;
  $('#learner-vision').checked = settings.learnerVision;
  $('#seed').value = settings.seed;
  $('#settings').showModal();
}
function saveSettings() {
  settings.endpoint = $('#endpoint').value.trim() || DEFAULTS.endpoint;
  settings.coachModel = $('#coach-model').value.trim() || DEFAULTS.coachModel;
  settings.learnerModel = $('#learner-model').value.trim() || DEFAULT_LEARNER_MODEL;
  settings.coachContext = $('#coach-context').value;
  settings.learnerVision = $('#learner-vision').checked;
  settings.seed = Number($('#seed').value) || 0;
  apiKey = $('#api-key').value.trim();
  if ($('#remember-key').checked && apiKey) sessionStorage.setItem('digitalCoachKey', apiKey);
  else sessionStorage.removeItem('digitalCoachKey');
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  session.log('settings', { coachModel: settings.coachModel, learnerModel: settings.learnerModel, coachContext: settings.coachContext });
  updateContextNote();
  idleStatus();
}

// ---------------------------------------------------------------- recording
let recorder = null;
function toggleRecording() {
  const btn = $('#record');
  if (recorder?.state === 'recording') { recorder.stop(); return; }
  const stream = $('#workspace').captureStream(20);
  const type = ['video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const chunks = [];
  recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    stream.getTracks().forEach(t => t.stop());
    download(`coach-session-${task.id}-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`, new Blob(chunks, { type: 'video/webm' }), 'video/webm');
    btn.classList.remove('on');
    btn.querySelector('span').textContent = 'Record video';
    session.log('recording', { text: 'stopped' });
  };
  recorder.start(1000);
  btn.classList.add('on');
  btn.querySelector('span').textContent = 'Stop & save';
  session.log('recording', { text: 'started' });
}

// ------------------------------------------------------------------- wiring
buildPicker();
$('#reset').onclick = () => { loadTask(task.id); session.log('task_reset', { task: task.id }); };
$('#settings-open').onclick = openSettings;
$('#settings-form').addEventListener('submit', (e) => { if (e.submitter?.value === 'save') saveSettings(); });
$('#compose').addEventListener('submit', (e) => { e.preventDefault(); sendHuman(); });
$('#prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendHuman(); } });
$('#clear-chat').onclick = () => { if (run || demo) return; conversation = []; pendingActions = []; renderWelcome(); session.log('chat_cleared'); };
$('#run').onclick = startRuns;
$('#stop').onclick = () => { run?.stop(); demo?.abort(); status('Stopping…'); };
$('#example').onclick = playExample;
$('#export-session').onclick = () => {
  const data = session.export({ task, settings, rubric: task.checks.map((c, i) => ({ label: c.label, passed: !!rubric[i] })), state: ws.app.state, conversation, runs: loadHistory().filter(r => new Date(r.at) >= new Date(session.startedAt)) });
  download(`digital-coach-${task.id}-${session.id.slice(0, 8)}.json`, JSON.stringify(data, null, 2), 'application/json');
  session.log('export', { text: 'session JSON' });
};
$('#export-csv').onclick = () => download('digital-coach-runs.csv', historyCSV(loadHistory()), 'text/csv');
$('#clear-history').onclick = () => { if (confirm('Delete all saved evaluation runs in this browser?')) { clearHistory(); renderHistory(); } };
$('#log-filter').onchange = renderEvents;
$('#capture').onclick = () => { snapshot('Manual capture'); renderReplay(true); };
$('#replay-range').oninput = () => renderReplay(false);
$('#record').onclick = toggleRecording;
document.querySelectorAll('.tabs [role=tab]').forEach(b => { b.onclick = () => selectTab(b.dataset.tab); });

loadTask(location.hash.slice(1) || 'fl-trap');
idleStatus();
renderHistory();
window.__lab = { ws, session, get task() { return task; }, get rubric() { return rubric; }, TASKS };
