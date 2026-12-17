import test from 'node:test';
import assert from 'node:assert/strict';
import { pilot, makeSchedule } from '../benchmark/pilot.mjs';
import { summarize } from '../benchmark/report.mjs';
import { TASKS } from '../src/tasks.js';
import { PERSONAS } from '../src/learner.js';
import { SOLUTIONS } from './solutions.js';

const coaches = ['coach/a', 'coach/b'];
const episodes = makeSchedule(coaches);
const plan = { version: pilot.version, protocol: pilot, mode: 'mock', coaches, episodes };

test('the pilot covers every task in the catalogue', () => {
  assert.deepEqual(Object.keys(pilot.tasks).sort(), TASKS.map(t => t.id).sort());
  for (const [id, hints] of Object.entries(pilot.tasks)) assert.ok(hints.length >= 3 && hints.every(h => typeof h === 'string' && h.length > 20), id);
});

test('the mock learner can replay every reference solution within the turn budget', () => {
  const perTurn = PERSONAS[pilot.persona].maxActions;
  for (const t of TASKS) assert.ok(SOLUTIONS[t.id].length <= perTurn * pilot.maxTurns, t.id);
});

test('all four conditions share all 120 task and seed combinations', () => {
  assert.equal(episodes.length, 480);
  assert.equal(new Set(episodes.map(e => e.id)).size, 480);
  assert.equal(new Set(episodes.map(e => e.app)).size, 2);
  for (const taskId of Object.keys(pilot.tasks)) {
    for (const seed of pilot.seeds) {
      const block = episodes.filter(e => e.taskId === taskId && e.seed === seed);
      assert.deepEqual(block.map(e => e.coachModel || e.condition).sort(), [...coaches, 'scripted', 'uncoached'].sort());
    }
  }
});

test('only blocks scored in every condition contribute paired gains', () => {
  const records = new Map();
  for (const e of episodes.slice(0, 8)) {
    const success = e.coachModel === coaches[0] || e.seed === episodes[4].seed;
    records.set(e.id, { status: 'scored', result: { success, passed: +success, total: 1, turnsUsed: 1 } });
  }
  records.set(episodes[6].id, { status: 'error' });
  const report = summarize(plan, records);
  assert.deepEqual([report.scored, report.errors, report.pending, report.matchedBlocks], [7, 1, 472, 1]);
  assert.equal(report.conditions[2].pairedGainPp, 100);
  assert.equal(report.conditions[3].pairedGainPp, 0);
  assert.equal(report.conditions[2].byApp.Photoshop.pairedGainPp, null);
});
