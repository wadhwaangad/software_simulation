import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const origin = 'http://pilot.localhost';
const root = new URL('../', import.meta.url);

export async function launchPilotBrowser({ endpoint, apiKey, executablePath, mock }) {
  const solutions = mock ? (await import('../tests/solutions.js')).SOLUTIONS : null;
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' });
    let steps, cursor;
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      try {
        if (url.pathname === '/api/chat/completions' && request.method() === 'POST') {
          const body = request.postDataJSON();
          if (mock) {
            const learner = body.messages[0].content.startsWith('You are role-playing a human learner');
            let content = 'Look at your screen and continue with the next step.';
            if (learner) {
              const actions = steps.slice(cursor, cursor + 3).map(([name, args]) => ({ name, args }));
              cursor += actions.length;
              content = JSON.stringify({ say: 'Tried the next steps.', actions });
            }
            return route.fulfill({ json: { choices: [{ message: { content } }] } });
          }
          const headers = { 'Content-Type': 'application/json' };
          if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
          const response = await fetch(endpoint + '/chat/completions', {
            method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(120000), redirect: 'error',
          });
          if (!response.ok) return route.fulfill({ status: response.status, json: { error: { message: 'Provider HTTP ' + response.status + ' for ' + body.model } } });
          return route.fulfill({ contentType: 'application/json', body: await response.text() });
        }
        if (url.pathname !== '/benchmark/index.html' && !/^\/src\/(?:[\w-]+\/)*[\w-]+\.js$/.test(url.pathname)) return route.abort();
        const file = new URL('.' + url.pathname, root);
        return route.fulfill({ body: await readFile(file), contentType: url.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' });
      } catch (error) {
        return route.fulfill({ status: 502, json: { error: { message: 'Benchmark transport: ' + error.name } } }).catch(() => {});
      }
    });
    await page.goto(origin + '/benchmark/index.html');
    await page.waitForFunction(() => typeof window.runBenchmarkEpisode === 'function');
    return {
      browserVersion: browser.version(),
      close: () => browser.close(),
      async runEpisode(options) {
        steps = solutions?.[options.taskId];
        cursor = 0;
        return page.evaluate(args => window.runBenchmarkEpisode(args), { ...options, endpoint: origin + '/api' });
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
