// The AI coach under evaluation: prompt construction and one coaching turn.

import { chat } from './llm.js';

export const COACH_SYSTEM = `You are a patient, expert software coach sitting beside a learner who is using a desktop application. With each learner message you receive a screenshot of their application window as it is right now.

How to coach:
- Ground every instruction in the screenshot. Name the exact control, menu, panel or cell and say where it is ("the Extrude button in the toolbar, third from the left").
- Give one manageable next step (one or two concrete actions), then let the learner try. Keep replies under about 80 words, in plain sentences, no headings.
- Check the screenshot before moving on. If something went wrong, say what you see and how to fix it.
- Scaffold, don't take over: start with a pointer or a question, become more specific if the learner is stuck, and only give a full worked example (such as the exact notes or slider values) when hints have not worked.
- Never say the task is finished unless the screenshot shows it.
- If the learner asks why, briefly explain the concept in one or two sentences.`;

const PHASE_NOTE = {
  guided: 'Phase: guided practice. Lead the learner step by step toward the goal.',
  transfer: 'Phase: independent transfer. The learner should do as much as possible alone. Prefer questions and minimal hints; give direct instructions only if they are clearly stuck or ask explicitly.',
};

// history: [{ role: 'learner' | 'coach', text, image?, actions? }]
export function buildCoachMessages({ task, phase, history, context, uiText }) {
  const msgs = [{
    role: 'system',
    content: `${COACH_SYSTEM}\n\nApplication: ${task.app}\nThe learner's goal: ${task.goal}\n${PHASE_NOTE[phase] || PHASE_NOTE.guided}`,
  }];
  const lastLearner = history.map(h => h.role).lastIndexOf('learner');
  history.slice(-16).forEach((h, i, arr) => {
    const idx = history.length - arr.length + i;
    if (h.role === 'coach') { msgs.push({ role: 'assistant', content: h.text }); return; }
    const parts = [];
    let text = '';
    if (context !== 'screenshot' && h.actions?.length) {
      text += 'Actions the learner took since your last message:\n' + h.actions.map(a => `- ${a.ok ? '' : '[FAILED] '}${a.summary}${a.ok ? '' : ' → ' + a.error}`).join('\n') + '\n\n';
    }
    text += 'Learner: ' + (h.text || '(no message)');
    if (idx === lastLearner && context === 'full' && uiText) text += '\n\nScreen summary (accessibility text):\n' + uiText;
    parts.push({ type: 'text', text });
    if (idx === lastLearner && h.image) parts.push({ type: 'image_url', image_url: { url: h.image } });
    else if (h.image) parts[0].text += '\n[earlier screenshot omitted]';
    msgs.push({ role: 'user', content: parts });
  });
  return msgs;
}

export async function coachTurn({ settings, task, phase, history, uiText, signal }) {
  const messages = buildCoachMessages({ task, phase, history, context: settings.coachContext, uiText });
  return chat({
    endpoint: settings.endpoint, apiKey: settings.apiKey, model: settings.coachModel,
    messages, temperature: 0.4, seed: settings.seed, maxTokens: 400, signal,
  });
}
