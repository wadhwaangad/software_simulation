import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.cwd();
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  if (req.url === '/api/chat' && req.method === 'POST') {
    try {
      const chunks = []; for await (const c of req) chunks.push(c);
      const { endpoint, apiKey, model, messages } = JSON.parse(Buffer.concat(chunks).toString());
      if (!endpoint || !model || !Array.isArray(messages)) throw new Error('Endpoint, model, and messages are required.');
      const url = endpoint.replace(/\/$/, '') + '/chat/completions';
      const upstream = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}), ...(endpoint.includes('openrouter.ai') ? { 'HTTP-Referer': 'http://127.0.0.1:4173', 'X-Title': 'Digital Coach Lab' } : {}) }, body: JSON.stringify({ model, messages, temperature: 0.4 }) });
      const body = await upstream.text(); res.writeHead(upstream.status, { 'Content-Type': 'application/json' }); res.end(body);
    } catch (e) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: { message: e.message } })); }
    return;
  }
  const pathname = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = normalize(join(root, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return; }
  try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }); res.end(data); }
  catch { res.writeHead(404); res.end('Not found'); }
});
const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log(`Digital Coach Lab: http://127.0.0.1:${port}`));
