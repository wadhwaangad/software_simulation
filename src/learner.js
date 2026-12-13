// LLM-driven simulated learner. It sees its screen and the coach's message,
// has a persona, and can only change the workspace through the same action
// API the human UI uses.

import { chat, extractJSON, rng } from './llm.js';

export const DEFAULT_LEARNER_MODEL = 'openai/gpt-4o-mini-2024-07-18';

export const PERSONAS = {
  fast: {
    label: 'Fast follower',
    maxActions: 8,
    independentProfile: 'You are comfortable with computers, follow familiar workflows accurately, and fill in small obvious sub-steps.',
    profile: 'You are comfortable with computers and follow instructions accurately. You act on everything the coach asked for in this turn and fill in small obvious sub-steps (like selecting a layer before changing it). You keep replies short.',
  },
  novice: {
    label: 'Curious novice',
    maxActions: 4,
    independentProfile: 'You have never used this application. Explore one small step at a time and be candid about unfamiliar terms or controls.',
    profile: 'You have never used this application. You follow instructions literally, one small step at a time, and you only do what the coach explicitly described. You often ask why something works or what a term means. If the coach names a control you cannot find on screen, you say so.',
  },
  stuck: {
    label: 'Often gets stuck',
    maxActions: 2,
    independentProfile: 'You are anxious and easily overwhelmed. Try small, specific steps. You sometimes misread a value or click the wrong but similar-looking control.',
    profile: 'You are anxious and easily overwhelmed. If an instruction contains more than one step you do only the first one. If an instruction is vague (no specific control, value or place named), you do nothing and ask for a smaller, more specific step. You sometimes misread a value or click the wrong but similar-looking control.',
  },
};

export const OPENERS = {
  fast: 'Hi! I have the file open. What should I do first?',
  novice: 'Hi, I\'m new to this app and not sure where anything is. Where do I start?',
  stuck: 'Um, hi. I\'m looking at the screen and I don\'t really know what to do.',
};

function actionGuide(app) {
  return Object.entries(app.actions)
    .map(([name, a]) => `- ${name} ${a.args}\n    ${a.help}`)
    .join('\n');
}

export function buildLearnerMessages({ task, app, persona, phase, coachText, screenshot, history, lastResults, uiText }) {
  const P = PERSONAS[persona] || PERSONAS.fast;
  const independent = phase === 'uncoached';
  const guidance = independent
    ? 'You are working independently with no coach. Use your goal and the current screen to decide and try your next steps.'
    : phase === 'transfer'
      ? 'This is an independent-practice round: try the next step yourself if you can see what to do, and ask the coach when you are unsure.'
      : 'Rely on the coach: carry out what the coach told you in their latest message, and ask when you are unsure.';
  const actionRule = independent
    ? 'Choose your own actions within your persona’s abilities and continue from the results of your previous attempts.'
    : "Only do things that the coach's latest message asked for (or that are obvious sub-steps of it). Do not invent steps the coach has not mentioned" + (phase === 'transfer' ? ', unless the next step is clear from the goal and the screen.' : '.');
  const system = `You are role-playing a human learner using ${task.app} in a coaching study. ${independent ? P.independentProfile : P.profile}

Your goal (as the instructor described it): ${task.goal}

You do NOT know how to do this on your own beyond what your persona would know. ${guidance}

You operate the application only through these UI actions (each one corresponds to something you could do with the mouse or keyboard):
${actionGuide(app)}

Rules:
- Do at most ${P.maxActions} actions this turn, in order.
- ${actionRule}
- Use exact names, cell references, coordinates and values you can see on the screen.
- If an action you tried failed, review the error and react like a learner would.
- "say" is ${independent ? 'a short progress update' : 'what you type to the coach next'} in your persona's voice (what you did, what you see, or your question).

Reply with JSON only:
{"thought": "<one sentence about what you understood>", "actions": [{"name": "<action>", "args": {...}}], "say": "<message to the coach>"}`;

  const msgs = [{ role: 'system', content: system }];
  for (const h of history.slice(-6)) msgs.push({ role: h.role === 'coach' ? 'user' : 'assistant', content: h.role === 'coach' ? 'Coach: ' + h.text : JSON.stringify({ say: h.text, actions: (h.actions || []).map(a => ({ name: a.name, args: a.args })) }) });
  let text = '';
  if (lastResults?.length) text += 'Results of your last actions:\n' + lastResults.map(r => `- ${r.name}: ${r.ok ? 'ok' : 'FAILED → ' + r.error}`).join('\n') + '\n\n';
  text += 'Your screen now (also described in text):\n' + uiText + '\n\n';
  if (independent) text += 'Choose your next step and try it yourself.';
  else text += coachText ? 'Coach\'s latest message: ' + coachText : 'The coach has not said anything yet. Try a first step if you can see one; otherwise ask the coach.';
  msgs.push({ role: 'user', content: [{ type: 'text', text }, ...(screenshot ? [{ type: 'image_url', image_url: { url: screenshot } }] : [])] });
  return msgs;
}

export async function learnerTurn({ settings, task, app, persona, phase, coachText, screenshot, history, lastResults, uiText, turn, signal }) {
  const messages = buildLearnerMessages({ task, app, persona, phase, coachText, screenshot: settings.learnerVision ? screenshot : null, history, lastResults, uiText });
  const reply = await chat({
    endpoint: settings.endpoint, apiKey: settings.apiKey, model: settings.learnerModel || DEFAULT_LEARNER_MODEL,
    messages, temperature: 0.7, seed: Number.isFinite(settings.seed) ? settings.seed + turn : undefined, maxTokens: 900, signal,
  });
  let parsed;
  let formatError;
  try {
    parsed = extractJSON(reply.text);
    if (!Array.isArray(parsed.actions) || !parsed.actions.every(a => a && typeof a.name === 'string' && (a.args == null || (typeof a.args === 'object' && !Array.isArray(a.args))))) {
      formatError = 'The learner reply contained an invalid actions array.';
    }
  } catch {
    formatError = 'The learner reply contained invalid JSON.';
    parsed = { say: reply.text.slice(0, 400), actions: [] };
  }
  const P = PERSONAS[persona] || PERSONAS.fast;
  let actions = Array.isArray(parsed.actions) ? parsed.actions.filter(a => a && typeof a.name === 'string').slice(0, P.maxActions) : [];
  // Seeded persona noise: the "stuck" learner sometimes freezes after the first step.
  if (persona === 'stuck' && actions.length > 1 && rng((settings.seed || 0) * 31 + turn)() < 0.5) actions = actions.slice(0, 1);
  return { ...reply, thought: String(parsed.thought || ''), say: String(parsed.say || '').trim() || 'Okay. What next?', actions, formatError };
}
