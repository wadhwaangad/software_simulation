// Minimal OpenAI-compatible chat client (OpenRouter, OpenAI, local servers).
// Requests go straight from the browser to the configured endpoint.

export async function chat({ endpoint, apiKey, model, messages, temperature = 0.4, seed, maxTokens = 700, signal }) {
  if (!endpoint || !model) throw new Error('Set the API endpoint and model in Settings.');
  const url = endpoint.replace(/\/+$/, '') + '/chat/completions';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
  if (/openrouter\.ai/.test(endpoint)) { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'Digital Coach Lab'; }
  const body = { model, messages, temperature, max_tokens: maxTokens };
  if (Number.isFinite(seed)) body.seed = seed;
  const t0 = performance.now();
  let resp;
  try {
    resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error(`Could not reach ${new URL(url).host} (${e.message}). Check the endpoint and your network.`);
  }
  let data;
  try { data = await resp.json(); } catch { data = null; }
  if (!resp.ok) throw new Error(data?.error?.message || `Model request failed (HTTP ${resp.status}).`);
  const choice = data?.choices?.[0];
  let text = choice?.message?.content;
  if (Array.isArray(text)) text = text.map(p => p.text || '').join('');
  if (!text) throw new Error('The model returned an empty reply.');
  return {
    text: String(text).trim(),
    latencyMs: Math.round(performance.now() - t0),
    usage: { prompt: data.usage?.prompt_tokens || 0, completion: data.usage?.completion_tokens || 0 },
  };
}

// Pull the first JSON object out of a model reply (tolerates code fences and prose).
export function extractJSON(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  if (start < 0) throw new Error('No JSON object in reply.');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return JSON.parse(src.slice(start, i + 1));
  }
  throw new Error('Unterminated JSON object in reply.');
}

// Small deterministic PRNG for seeded persona behaviour.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
