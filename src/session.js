// Session telemetry: timestamped event log, replayable screenshots, run
// history (localStorage, never API keys), and JSON / CSV export.

const HISTORY_KEY = 'digitalCoachRuns.v3';

export class Session {
  constructor() { this.reset(); }

  reset() {
    this.id = crypto.randomUUID();
    this.startedAt = new Date().toISOString();
    this.t0 = performance.now();
    this.events = [];
    this.snapshots = [];
    this.listeners = new Set();
  }

  elapsed() { return Math.round(performance.now() - this.t0); }

  log(type, data = {}) {
    const e = { t: this.elapsed(), at: new Date().toISOString(), type, ...data };
    this.events.push(e);
    if (this.events.length > 5000) this.events.splice(0, this.events.length - 5000);
    for (const fn of this.listeners) fn(e);
    return e;
  }

  snapshot(image, label, extra = {}) {
    const s = { t: this.elapsed(), at: new Date().toISOString(), label, image, ...extra };
    this.snapshots.push(s);
    if (this.snapshots.length > 400) this.snapshots.shift();
    for (const fn of this.listeners) fn({ type: '__snapshot' });
    return s;
  }

  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  export({ task, settings, rubric, state, conversation, runs }) {
    return {
      schema: 'digital-coach-lab/session-v3',
      session: { id: this.id, startedAt: this.startedAt, exportedAt: new Date().toISOString(), durationMs: this.elapsed() },
      settings: { endpoint: settings.endpoint, coachModel: settings.coachModel, learnerModel: settings.learnerModel, coachContext: settings.coachContext, learnerVision: settings.learnerVision, seed: settings.seed },
      task: { id: task.id, app: task.app, kind: task.kind, title: task.title, goal: task.goal },
      rubric,
      finalState: state,
      conversation: conversation.map(c => ({ role: c.role, text: c.text, actions: c.actions, hasScreenshot: !!c.image })),
      events: this.events,
      snapshots: this.snapshots,
      runs,
    };
  }
}

export function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; }
}
export function saveRun(record) {
  const runs = loadHistory();
  runs.unshift(record);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(runs.slice(0, 300))); } catch { /* storage full */ }
  return runs;
}
export function clearHistory() { localStorage.removeItem(HISTORY_KEY); }

export function historyCSV(runs) {
  const cols = ['at', 'taskId', 'app', 'kind', 'coachModel', 'learnerModel', 'persona', 'phase', 'coachContext', 'seed', 'maxTurns', 'success', 'passed', 'total', 'turnsUsed', 'turnToSuccess', 'learnerActions', 'failedActions', 'avgCoachWords', 'avgLatencyMs', 'promptTokens', 'completionTokens', 'durationMs', 'stopReason'];
  const esc = v => { const s = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.join(','), ...runs.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
