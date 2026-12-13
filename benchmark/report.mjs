// A matched block is one task and seed. Only fully scored blocks enter the
// cross-coach comparison so provider failures cannot change the task mix.
export function summarize(plan, records) {
  const blocks = new Map();
  for (const episode of plan.episodes) {
    const key = episode.taskId + ':' + episode.seed;
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(episode);
  }
  const complete = [...blocks.values()].filter(block =>
    block.every(e => records.get(e.id)?.status === 'scored'));
  const uncoached = new Map(complete.map(block => {
    const baseline = block.find(e => e.condition === 'uncoached');
    return [baseline.taskId + ':' + baseline.seed, Number(records.get(baseline.id).result.success)];
  }));
  function metrics(episodes) {
    const scored = episodes.filter(e => records.get(e.id)?.status === 'scored');
    const errors = episodes.filter(e => records.get(e.id)?.status === 'error').length;
    const successes = scored.filter(e => records.get(e.id).result.success).length;
    let matched = 0, gain = 0;
    for (const e of scored) {
      const baseline = uncoached.get(e.taskId + ':' + e.seed);
      if (baseline === undefined) continue;
      gain += Number(records.get(e.id).result.success) - baseline;
      matched++;
    }
    const mean = f => scored.length ? scored.reduce((s, e) => s + f(records.get(e.id).result), 0) / scored.length : null;
    return {
      planned: episodes.length, scored: scored.length, errors, pending: episodes.length - scored.length - errors,
      successes, completionRate: scored.length ? successes / scored.length : null,
      meanRubricFraction: mean(r => r.passed / r.total), meanLearnerTurns: mean(r => r.turnsUsed),
      matched, pairedGainPp: matched ? 100 * gain / matched : null,
    };
  }
  const conditions = [{ condition: 'uncoached', coachModel: null }, { condition: 'scripted', coachModel: null },
    ...plan.coaches.map(coachModel => ({ condition: 'candidate', coachModel }))];
  return {
    version: plan.version, mode: plan.mode, learnerModel: plan.protocol.learnerModel,
    planned: plan.episodes.length, scored: [...records.values()].filter(r => r.status === 'scored').length,
    errors: [...records.values()].filter(r => r.status === 'error').length, pending: plan.episodes.length - records.size,
    matchedBlocks: complete.length, plannedBlocks: blocks.size,
    conditions: conditions.map(condition => {
      const episodes = plan.episodes.filter(e => e.condition === condition.condition && e.coachModel === condition.coachModel);
      const apps = [...new Set(episodes.map(e => e.app))];
      return { ...condition, ...metrics(episodes), byApp: Object.fromEntries(apps.map(app =>
        [app, metrics(episodes.filter(e => e.app === app))])) };
    }),
  };
}
