# Digital Coach Lab

Digital Coach Lab is a browser testbed for AI coaches that guide people through desktop software. A learner works in a simulated application window. A vision model acting as the coach sees a screenshot of that window with every message and helps the learner finish a real task. Every task has a rubric that is checked live against the application's actual state.

The task catalog follows the Figma, Onshape, FL Studio and Excel examples in Appendix C of [DigitalCoach](https://arxiv.org/abs/2606.31980), plus four spreadsheet practice tasks.

## Example session

Click **Watch an example session** in the coach panel, or **Watch an example** under *Evaluate a coach*. You don't need an API key. A scripted coach with preloaded instructions guides a learner through the paper's SUMIFS task in the real window. The learner makes a common mistake: it fills the formula right without `$` locks, so I2 shows 0. The coach diagnoses the mistake from the screen and explains mixed references. Each coach message is labelled with its coaching method from the paper (Plan, Direct instruction, Diagnosis, Explanation, Reflection and so on). Every step runs through the action API, so the rubric, event log and replay update just as they do in a real evaluation. The script is in `src/example.js`.

## What is simulated

Each app is a working, canvas-rendered model of the real tool, so what the coach sees in the screenshot is exactly what the learner sees.

| App | What works | Tasks |
| --- | --- | --- |
| **Excel** | Formula engine (≈40 functions incl. SUMIFS, VLOOKUP, INDEX/MATCH, XLOOKUP), cross-sheet references, `$` absolute refs, fill handle, copy/paste with reference shifting, point-mode formula entry, number formats, sort, PivotTables, charts | SUMIFS Revenue Analysis, VLOOKUP Price Lookup, Pivot Table & Charts (two pivot views answering two questions), 4 practice tasks |
| **Figma** | Layers, frames, shapes, text, pen-tool paths with curves, groups, align, auto layout, constraints and resizing, components and variants, image fills, prototype interactions with a Smart Animate preview | Community Poster, Potion Bottle, Loading Animation, Responsive Card, Flower Vase |
| **Onshape** | Sketches on Top/Front/Right planes (lines, rectangles, circles, slots, arc slots, dimensions), extrude (new/add/remove, blind/symmetric/through all), revolve, circular pattern, feature tree; exact ray-cast solid rendering | Saddle Bracket, Geneva Cam, Hub |
| **FL Studio** | Channel rack step sequencer, browser, piano roll (pitch, length, velocity), playlist arrangement, mixer routing, effects and faders, real WebAudio playback | Beat, Melody, Song Track, Mixer |

Rubrics only look at results: computed cell values and the formulas behind them, the layer tree and geometry, the notes, clips and routing, and the solid's volume sampled from the CAD model. They don't check which buttons were clicked, so any valid way of finishing a task passes.

## How the evaluation works

Every change to an app goes through one action API, for example `enter {cell, text}`, `extrude {depth}` or `toggle_step {channel, steps}`. Mouse and keyboard input from a person goes through it, and so does the simulated learner, so both produce the same trace.

- **Human mode:** work in the window and chat with the coach on the right. The screenshot is attached automatically.
- **Simulated learner:** an LLM role-plays a learner with a persona: *fast follower*, *curious novice* or *often gets stuck*.
  - It reads the coach's message and looks at the screen (screenshot plus a text summary).
  - It acts through the same actions a person would.
  - It never sees the rubric. If the coaching is vague or wrong, the learner fails, and its failed actions are logged.
- **Phases:**
  - *Guided practice*: the learner follows the coach.
  - *Independent transfer*: the learner tries first and asks for help.
- **What the coach observes** (set in Settings):
  - the screenshot only,
  - the screenshot plus the learner's action trace, or
  - both of those plus a UI text summary.
- **Metrics per run:**
  - rubric checks passed, and the turn when the task was completed
  - the turn when each milestone was reached
  - learner actions and how many failed
  - coach words per turn, latency, and tokens
- **Scope:** run one task, every task for one app, or the whole suite.
- **Telemetry:** an event log, replay of snapshots taken at each turn and milestone, run history with a per-model summary, CSV export, session JSON export, and WebM recording of the window.

API keys are never written to storage unless you choose "remember for this tab". They are never included in exports or run history.

## Run locally

The site is fully static, with no build step. Use any static server:

```powershell
npm start                       # Node 18+, serves http://127.0.0.1:4173
# or
python -m http.server 4173
```

Open **Settings** and enter an endpoint and key for any OpenAI-compatible chat API that accepts images. The default is OpenRouter with `google/gemini-2.5-flash`. You can use a separate, cheaper model for the simulated learner. Requests go directly from the browser to the endpoint.

## Tests

Start the server, then open these pages in a browser. You can also run them headless, for example with `chrome --headless=new --dump-dom <url>`.

- `/tests/` checks the formula engine. It also checks every task:
  - no rubric item passes on the starting file;
  - the reference solution in `tests/solutions.js`, run only through the action API, passes every item.
- `/tests/smoke.html` loads every task in the real page and fuzzes it with random clicks, drags, scrolls and keys, failing on any uncaught error.
- `/tests/e2e.html` runs the full **Run evaluation** loop with the model API mocked. The learner replays the reference solution. The test checks completion, telemetry, snapshots and run history, and restores your saved settings and history afterwards.

## Code map

```
index.html, css/app.css   page shell and styles
src/main.js               page controller: tasks, rubric, chat, evaluation runs, panels
src/workspace.js          canvas host: input routing, action dispatch, undo/redo, edit buffer, menus, screenshots; HeadlessHost for tests
src/ui/kit.js             immediate-mode canvas painter with hit regions and widgets
src/apps/                 sheet.js (+ formula.js), design.js, cad.js, daw.js — one module per simulated app
src/tasks.js              task catalog: setups and state-based rubric checks
src/coach.js              coach prompt and turn
src/learner.js            simulated learner personas, prompt and action parsing
src/llm.js                OpenAI-compatible client
src/session.js            event log, snapshots, run history, export
src/example.js            scripted example session (no API key)
```

To add a task, add an entry to `src/tasks.js` with a `setup` and `checks`, and add a reference solution to `tests/solutions.js`. To add an action, add it to the app's `actions` map with `args`, `help` and `run`. The simulated learner sees `args` and `help`, and the UI calls `run` through `host.act`.

## Publish on GitHub Pages

The included workflow (`.github/workflows/pages.yml`) publishes the repository root on every push to `main`. Set **Settings → Pages → Source** to **GitHub Actions**. Each visitor enters their own API key.

## Scope and attribution

This is an independent task-level simulation. It is not a clone of Figma, Onshape, FL Studio or Excel, and it does not include the DigitalCoach recordings or transcripts. Task names follow the paper's appendix, and the instructions are paraphrased. The Blender examples are not included.
