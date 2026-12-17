import { coachTurn } from './coach.js';
import { learnerTurn, OPENERS, PERSONAS } from './learner.js';
import { TASKS, evaluate } from './tasks.js';
import { Workspace } from './workspace.js';
import { photosReady } from './apps/raster-art.js';

let workspace;
let running = false;

function validate(options) {
  const task = TASKS.find(t => t.id === options.taskId);
  if (!task) throw new Error('Unknown benchmark task: ' + options.taskId);
  if (!['uncoached', 'scripted', 'candidate'].includes(options.condition)) throw new Error('Invalid benchmark condition.');
  if (!Object.hasOwn(PERSONAS, options.persona)) throw new Error('Unknown learner persona.');
  if (!['screenshot', 'actions', 'full'].includes(options.coachContext)) throw new Error('Invalid coach context.');
  if (typeof options.learnerVision !== 'boolean') throw new Error('learnerVision must be a boolean.');
  if (!Number.isSafeInteger(options.seed)) throw new Error('seed must be an integer.');
  if (!Number.isSafeInteger(options.maxTurns) || options.maxTurns < 1) throw new Error('maxTurns must be a positive integer.');
  if (!options.endpoint || !options.learnerModel) throw new Error('Specify an endpoint and a fixed learner model.');
  if (options.condition === 'candidate' && !options.coachModel) throw new Error('Specify a candidate coach model.');
  if (options.condition === 'scripted' && (!Array.isArray(options.scriptedHints) || !options.scriptedHints.length || !options.scriptedHints.every(s => typeof s === 'string' && s.trim()))) {
    throw new Error('A scripted coach needs a nonempty list of text hints.');
  }
  return task;
}

function grade(task, app, result) {
  const values = evaluate(task, app, { strict: true });
  result.checks = task.checks.map((check, i) => ({ label: check.label, passed: values[i] }));
  result.passed = values.filter(Boolean).length;
  result.success = values.length > 0 && values.every(Boolean);
}

function countTokens(total, reply) {
  total.prompt += reply.usage.prompt;
  total.completion += reply.usage.completion;
}

// One isolated page can run sequential episodes. The caller owns persistence,
// model credentials and any retries. Model prompts contain only the public
// task goal, learner dialogue, actions and the configured screen observation.
export async function runBenchmarkEpisode(options) {
  const task = validate(options);
  if (running) throw new Error('A benchmark episode is already running on this page.');
  workspace ??= new Workspace(document.getElementById('workspace'));
  const { condition, seed, persona, maxTurns, signal } = options;
  const publicTask = { app: task.app, goal: task.goal };
  const result = {
    taskId: task.id, app: task.app, kind: task.kind, condition, seed, persona, maxTurns,
    learnerModel: options.learnerModel, learnerVision: options.learnerVision, coachContext: options.coachContext,
    coachModel: condition === 'candidate' ? options.coachModel : null,
    success: false, passed: null, total: task.checks.length, turnsUsed: 0, coachTurns: 0,
    learnerActions: 0, failedActions: 0, stopReason: 'turn_limit', checks: [], trace: [],
    usage: { coach: { prompt: 0, completion: 0 }, learner: { prompt: 0, completion: 0 } },
  };
  const start = performance.now();
  let stage = 'setup';
  running = true;
  try {
    signal?.throwIfAborted();
    // Screenshots must show the real photos, not loading placeholders.
    if (task.app === 'Photoshop') await photosReady();
    workspace.load(task);
    stage = 'grader';
    grade(task, workspace.app, result);
    result.initialPassed = result.passed;
    const history = [];
    let lastResults = [];
    if (condition !== 'uncoached') history.push({ role: 'learner', text: OPENERS[persona], actions: [] });

    for (let turn = 1; turn <= maxTurns && !result.success; turn++) {
      signal?.throwIfAborted();
      stage = 'observation';
      const uiText = workspace.app.describe();
      const entry = { turn, actions: [] };
      result.trace.push(entry);
      let coachText = null;
      if (condition === 'candidate') {
        stage = 'coach';
        history.at(-1).image = workspace.screenshot(1200);
        const coach = await coachTurn({ settings: options, task: publicTask, phase: 'guided', history, uiText, signal });
        coachText = coach.text;
        entry.coach = { text: coachText, latencyMs: coach.latencyMs, usage: coach.usage };
        countTokens(result.usage.coach, coach);
      } else if (condition === 'scripted') {
        const hints = options.scriptedHints;
        coachText = hints[Math.min(turn - 1, hints.length - 1)];
        entry.coach = { text: coachText };
      }
      if (coachText !== null) result.coachTurns++;
      stage = 'learner';
      const learner = await learnerTurn({
        settings: options, task: publicTask, app: workspace.app, persona, phase: condition === 'uncoached' ? 'uncoached' : 'guided',
        coachText, screenshot: options.learnerVision ? workspace.screenshot(1000) : null,
        history, lastResults, uiText, turn, signal,
      });
      countTokens(result.usage.learner, learner);
      result.turnsUsed++;
      entry.learner = { usage: learner.usage, latencyMs: learner.latencyMs };
      if (learner.formatError) throw new Error(learner.formatError);
      entry.learner.text = learner.say;
      stage = 'actions';
      for (const { name, args = {} } of learner.actions) {
        signal?.throwIfAborted();
        const action = workspace.act(name, args, 'learner');
        const summary = name + (args && Object.keys(args).length ? ' ' + JSON.stringify(args).replace(/"(\w+)":/g, '$1:').slice(0, 140) : '');
        entry.actions.push({ name, args, ok: action.ok, error: action.error, summary });
        result.learnerActions++;
        if (!action.ok) result.failedActions++;
      }
      if (coachText !== null) history.push({ role: 'coach', text: coachText });
      lastResults = entry.actions;
      history.push({ role: 'learner', text: learner.say, actions: lastResults });
      stage = 'grader';
      grade(task, workspace.app, result);
      entry.passed = result.passed;
      entry.total = result.total;
    }
    if (result.success) result.stopReason = 'completed';
  } catch (error) {
    result.stopReason = signal?.aborted || error.name === 'AbortError' ? 'aborted' : 'error';
    result.error = error.message || String(error);
    result.errorStage = stage;
    result.success = false;
    // Only a fully graded episode contributes to benchmark scores.
    result.passed = null;
    result.checks = [];
  } finally {
    running = false;
    result.durationMs = Math.round(performance.now() - start);
  }
  if (workspace.task === task && workspace.app && stage !== 'setup') result.finalState = structuredClone(workspace.app.state);
  return result;
}
