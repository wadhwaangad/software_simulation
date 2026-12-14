import test from 'node:test';
import assert from 'node:assert/strict';
import { pilot, makeSchedule } from '../benchmark/pilot.mjs';
import { summarize } from '../benchmark/report.mjs';

const coaches = ['coach/a', 'coach/b'];
const episodes = makeSchedule(coaches);
const plan = { version: pilot.version, protocol: pilot, mode: 'mock', coaches, episodes };

test('all four conditions share all 24 task and seed combinations', () => {
  assert.equal(episodes.length, 96);
  assert.equal(new Set(episodes.map(e => e.id)).size, 96);
  assert.equal(new Set(episodes.map(e => e.app)).size, 4);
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
  assert.deepEqual([report.scored, report.errors, report.pending, report.matchedBlocks], [7, 1, 88, 1]);
  assert.equal(report.conditions[2].pairedGainPp, 100);
  assert.equal(report.conditions[3].pairedGainPp, 0);
  assert.equal(report.conditions[2].byApp.Onshape.pairedGainPp, null);
});
