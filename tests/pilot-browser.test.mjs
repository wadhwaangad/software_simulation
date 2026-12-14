import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { launchPilotBrowser } from '../benchmark/browser.mjs';
import { pilot } from '../benchmark/pilot.mjs';
import { SOLUTIONS } from './solutions.js';

test('candidate, autonomous learner, and provider errors use the live transport', async () => {
  const taskId = 'fl-fix-bassline';
  const calls = [];
  let unavailable = false;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    calls.push({ body, authorization: req.headers.authorization, url: req.url });
    if (unavailable) { res.writeHead(503).end(); return; }
    const content = body.model === pilot.learnerModel
      ? JSON.stringify({ actions: SOLUTIONS[taskId].map(([name, args]) => ({ name, args })), say: 'Done.' })
      : 'Move the two out-of-key notes down a semitone.';
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 12, completion_tokens: 4 } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await launchPilotBrowser({ endpoint: 'http://127.0.0.1:' + server.address().port + '/v1',
      apiKey: 'fixture-key', executablePath: process.env.PILOT_TEST_BROWSER });
    const options = { ...pilot, taskId, seed: 17, condition: 'candidate', coachModel: 'test/coach' };
    const result = await browser.runEpisode(options);
    assert.equal(result.stopReason, 'completed');
    assert.deepEqual(calls.map(c => c.body.model), ['test/coach', pilot.learnerModel]);
    assert.ok(calls.every(c => c.authorization === 'Bearer fixture-key' && c.url === '/v1/chat/completions'));
    assert.ok(calls.every(c => c.body.messages.at(-1).content.some(p => p.image_url?.url.startsWith('data:image/jpeg'))));
    assert.ok(!JSON.stringify(result).includes('fixture-key'));
    calls.length = 0;
    const baseline = await browser.runEpisode({ ...options, condition: 'uncoached' });
    assert.equal(baseline.coachTurns, 0);
    assert.equal(baseline.success, true);
    assert.deepEqual(calls.map(c => c.body.model), [pilot.learnerModel]);
    assert.match(calls[0].body.messages[0].content, /working independently with no coach/);
    unavailable = true;
    const error = await browser.runEpisode(options);
    assert.equal(error.stopReason, 'error');
    assert.equal(error.errorStage, 'coach');
    assert.equal(error.passed, null);
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
});
