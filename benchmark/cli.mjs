import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pilot, makeSchedule } from './pilot.mjs';
import { summarize } from './report.mjs';

const help = `Usage: npm run benchmark -- --coach MODEL_A --coach MODEL_B [--out DIRECTORY]
       npm run benchmark -- --mock [--plan] [--resume]

--coach MODEL     Repeat for each vision-capable coach on the same endpoint.
--mock            Offline reference-action replay. Defaults to two mock coaches.
--plan            Print the fixed protocol and episode schedule without running.
--out DIRECTORY   Default: benchmark-results/pilot-v1 or pilot-v1-mock.
--resume          Retry missing and errored episodes in the same directory.
--endpoint URL    OpenAI-compatible base URL; defaults to OpenRouter.
--browser PATH    Use a local Chromium executable instead of the pinned browser.
Set BENCHMARK_API_KEY or OPENROUTER_API_KEY for live runs.`;

async function atomicJson(file, value) {
  const tmp = file + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n');
  await rename(tmp, file);
}

// Fingerprint the actual runtime, including uncommitted grader/prompt changes.
async function fingerprint(mock) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const hash = createHash('sha256');
  async function visit(name) {
    for (const item of (await readdir(path.join(root, name), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const rel = name + '/' + item.name;
      if (item.isDirectory()) await visit(rel);
      else if (/\.(?:m?js|html)$/.test(rel)) await add(rel);
    }
  }
  async function add(name) {
    hash.update(name + '\0' + (await readFile(path.join(root, name), 'utf8')).replace(/\r\n/g, '\n') + '\0');
  }
  await visit('src');
  await visit('benchmark');
  await add('package-lock.json');
  if (mock) await add('tests/solutions.js');
  return hash.digest('hex');
}

async function main() {
  const { values } = parseArgs({ options: {
    coach: { type: 'string', multiple: true }, out: { type: 'string' }, endpoint: { type: 'string' },
    browser: { type: 'string' }, mock: { type: 'boolean' }, plan: { type: 'boolean' },
    resume: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) return console.log(help);
  const mock = !!values.mock;
  const coaches = (values.coach || (mock ? ['mock/a', 'mock/b'] : [])).map(c => c.trim());
  if (!coaches.length || coaches.some(c => !c) || new Set(coaches).size !== coaches.length) throw Error('Specify distinct coach IDs with --coach, or use --mock.');
  const url = new URL(values.endpoint || 'https://openrouter.ai/api/v1');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error('Specify an HTTP(S) API base URL without credentials, query or fragment.');
  const endpoint = url.href.replace(/\/+$/, '');
  const plan = {
    version: pilot.version, mode: mock ? 'mock' : 'live', endpoint: mock ? null : endpoint, coaches,
    fingerprint: await fingerprint(mock), protocol: pilot, episodes: makeSchedule(coaches),
  };
  if (values.plan) return console.log(JSON.stringify(plan, null, 2));
  const apiKey = process.env.BENCHMARK_API_KEY || (url.hostname === 'openrouter.ai' ? process.env.OPENROUTER_API_KEY : '');
  if (!mock && !apiKey && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw Error('Set BENCHMARK_API_KEY for the selected endpoint.');
  const out = path.resolve(values.out || path.join('benchmark-results', pilot.version + (mock ? '-mock' : '')));
  const { launchPilotBrowser } = await import('./browser.mjs');
  const browser = await launchPilotBrowser({ endpoint, apiKey, executablePath: values.browser, mock });
  let lock, interrupted = false;
  const stop = () => { interrupted = true; void browser.close().catch(() => {}); };
  process.once('SIGINT', stop);
  try {
    plan.browserVersion = browser.browserVersion;
    plan.platform = process.platform + '-' + process.arch;
    if (!values.resume) {
      await mkdir(path.dirname(out), { recursive: true });
      try { await mkdir(out); } catch (e) {
        if (e.code === 'EEXIST') throw Error('Output directory exists. Use --resume or a new --out directory.');
        throw e;
      }
    }
    lock = await open(path.join(out, '.running'), 'wx');
    await lock.writeFile(String(process.pid));
    const manifest = path.join(out, 'manifest.json');
    if (values.resume) {
      const old = JSON.parse(await readFile(manifest, 'utf8'));
      if (JSON.stringify(old) !== JSON.stringify(plan)) throw Error('Manifest mismatch. Use the original code, models, browser and settings, or start a new directory.');
    } else {
      await atomicJson(manifest, plan);
    }
    const dir = path.join(out, 'episodes');
    await mkdir(dir, { recursive: true });
    const records = new Map();
    for (const e of plan.episodes) {
      try {
        const record = JSON.parse(await readFile(path.join(dir, e.id + '.json'), 'utf8'));
        if (Object.keys(e).some(key => record[key] !== e[key]) || record.mode !== plan.mode ||
            !['scored', 'error'].includes(record.status)) throw Error('Invalid record ' + e.id);
        records.set(e.id, record);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    console.log(plan.mode.toUpperCase(), plan.episodes.length, 'episodes in', out);
    for (const e of plan.episodes) {
      if (interrupted) break;
      if (records.get(e.id)?.status === 'scored') continue;
      const { tasks, seeds, version, ...settings } = pilot;
      let result;
      try { result = await browser.runEpisode({ ...settings, ...e, scriptedHints: tasks[e.taskId] }); }
      catch (error) { result = { stopReason: 'error', errorStage: 'browser', error: error.message }; }
      if (interrupted) break;
      const status = ['completed', 'turn_limit'].includes(result.stopReason) ? 'scored' : 'error';
      const record = { ...e, mode: plan.mode, status, result };
      await atomicJson(path.join(dir, e.id + '.json'), record);
      records.set(e.id, record);
      console.log(e.id, e.taskId, e.seed, e.coachModel || e.condition, status === 'error' ? result.error : result.passed + '/' + result.total);
    }
    const summary = summarize(plan, records);
    await atomicJson(path.join(out, 'summary.json'), summary);
    console.table(summary.conditions.map(({ condition, coachModel, planned, scored, errors, successes, matched, pairedGainPp }) =>
      ({ coach: coachModel || condition, planned, scored, errors, successes, matched, pairedGainPp })));
    if (interrupted || summary.errors || summary.pending) process.exitCode = interrupted ? 130 : 1;
  } finally {
    if (lock) { await lock.close(); await unlink(path.join(out, '.running')); }
    process.removeListener('SIGINT', stop);
    await browser.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
