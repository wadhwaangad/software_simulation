# Digital Coach Lab

Digital Coach Lab is a browser testbed for AI coaches that guide people through desktop software. A learner works in a simulated application window. A vision model acting as the coach sees a screenshot of that window with every message and helps the learner finish a real task. Every task has a rubric that is checked live against the application's actual state.

The catalog has 43 tasks across four apps. The first tasks for each app follow the Figma, Onshape, FL Studio and Excel examples in Appendix C of [DigitalCoach](https://arxiv.org/abs/2606.31980). The others cover more kinds of work, and many of them start from an existing file instead of a blank one.

## Task types

Every task has a type. The type is shown next to the app badge, and you can run an evaluation across every task of one type.

| Type | What the learner does | Excel | Figma | Onshape | FL Studio |
| --- | --- | --- | --- | --- | --- |
| **Build** | Create something new from a specification | 5 | 6 | 6 | 4 |
| **Modify** | Change existing work to meet a new requirement | 1 | 2 | 1 | 3 |
| **Fix** | Find and repair the mistakes in a broken file | 2 | 2 | 1 | 3 |
| **Analyze** | Work out answers from the data | 4 | | | |
| **Clean up** | Tidy and organize messy input | 1 | 1 | | |
| **Present** | Format and chart results for an audience | 1 | | | |

Fix tasks test diagnosis: the coach has to work out from the screenshot what is wrong, for example a rate reference that was filled down without `$`, holes that stop short of the bottom face, or two notes outside the key. Modify tasks test whether the coach keeps the existing work intact, for example by editing a sketch's dimensions instead of remodelling the part.

## Example session

Click **Watch an example session** in the coach panel, or **Watch an example** under *Evaluate a coach*. You don't need an API key. A scripted coach with preloaded instructions guides a learner through the paper's SUMIFS task in the real window. The learner makes a common mistake: it fills the formula right without `$` locks, so I2 shows 0. The coach diagnoses the mistake from the screen and explains mixed references. Each coach message is labelled with its coaching method from the paper (Plan, Direct instruction, Diagnosis, Explanation, Reflection and so on). Every step runs through the action API, so the rubric, event log and replay update just as they do in a real evaluation. The script is in `src/example.js`.

## What is simulated

Each app is a working, canvas-rendered model of the real tool, so what the coach sees in the screenshot is exactly what the learner sees.

| App | What works | Tasks |
| --- | --- | --- |
| **Excel** | Formula engine (≈70 functions incl. SUMIFS, VLOOKUP, INDEX/MATCH, XLOOKUP, TRIM/PROPER and other text functions, MEDIAN, RANK, SUMPRODUCT, PMT, IFS), cross-sheet references, `$` absolute refs, fill handle, copy/paste with reference shifting, point-mode formula entry, number formats, sort, PivotTables, charts | SUMIFS Revenue Analysis, VLOOKUP Price Lookup, Pivot Table & Charts, Fix the Commission Report, Repair Broken Lookups, Clean Up a Contact List, Answer Questions About Staff Data, Prepare a Report for Leadership, Loan Repayment Schedule, Add a Month to the Sales Tracker, 4 practice tasks |
| **Figma** | Layers, frames, shapes, text, pen-tool paths with curves, groups, align, auto layout, constraints and resizing, components and variants, image fills, prototype interactions with a Smart Animate preview | Community Poster, Potion Bottle, Loading Animation, Responsive Card, Flower Vase, Fix Inconsistent Buttons, Fix a Header That Breaks When Resized, Make a Dark-Mode Variant, Organize a Messy Layers Panel, Mobile Login Screen, Click-Through Onboarding Prototype |
| **Onshape** | Sketches on Top/Front/Right planes and offset planes (lines, rectangles, circles, slots, arc slots, dimensions), editing existing sketches, extrude (new/add/remove, blind/symmetric/through all), revolve, circular pattern, feature tree; exact ray-cast solid rendering | Saddle Bracket, Geneva Cam, Hub, Mounting Plate, Stepped Shaft, Control Knob, Apply a Design Change, Fix a Faulty Cover Plate |
| **FL Studio** | Channel rack step sequencer, browser, piano roll (pitch, length, velocity), playlist arrangement, mixer routing, effects and faders, tempo, real WebAudio playback | Beat, Melody, Song Track, Mixer, Fix an Off-Beat Groove, Find the Wrong Notes, Transpose and Re-Tempo a Hook, Chord Progression, Stop the Mix Clipping, Add a Breakdown and a Fill |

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
- **Scope:** run one task, every task for one app, every task of one type, or the whole suite.
- **Telemetry:** an event log, replay of snapshots taken at each turn and milestone, run history with a summary per model and per task type, CSV export, session JSON export, and WebM recording of the window.

API keys are never written to storage unless you choose "remember for this tab". They are never included in exports or run history.

## Run locally

The site is fully static, with no build step. Use any static server:

```powershell
npm start                       # Node 18+, serves http://127.0.0.1:4173
# or
python -m http.server 4173
```

Open **Settings** and enter an endpoint and key for any OpenAI-compatible chat API that accepts images. The default is OpenRouter with `google/gemini-2.5-flash`. You can use a separate, cheaper model for the simulated learner. Requests go directly from the browser to the endpoint.

## Eight-task coach benchmark

The `pilot-v1` guided-practice comparison uses two public tasks from each simulator. It measures how much a coach improves task completion for a fixed simulated novice.

| App | Tasks |
| --- | --- |
| Excel | Pivot Table & Charts, Repair Broken Lookups |
| Figma | Fix Inconsistent Buttons, Click-Through Onboarding Prototype |
| Onshape | Mounting Plate, Fix a Faulty Cover Plate |
| FL Studio | Beat, Find the Wrong Notes |

Install Node 20 or newer, then install the locked dependencies and headless Chromium:

```sh
npm ci
npm run benchmark:install-browser
npm run benchmark -- --mock
```

The offline mock replays reference actions through the real browser, screenshots, prompts and graders. Its scores verify the runner. For live performance measurements, set `OPENROUTER_API_KEY` in your environment and pass each coach as a separate argument. For example:

```sh
npm run benchmark -- --coach google/gemini-2.5-flash --coach openai/gpt-4o --out benchmark-results/comparison
```

Add `--plan` to inspect the schedule without making model calls or writing results. For another OpenAI-compatible service, use `--endpoint` and `BENCHMARK_API_KEY`. That endpoint must support images and serve every requested model including the pinned learner ID. To use an existing Chromium installation, pass `--browser "path/to/executable"`.

Every task runs with seeds 17, 41 and 73. The learner is fixed at `openai/gpt-4o-mini-2024-07-18` with vision, a screen summary and at most four actions per turn for ten learner turns. Candidate coaches see the screenshot and learner actions. An independent learner and a fixed per-task hint script supply the two baselines. Two candidate coaches therefore produce 96 episodes across 24 matched task–seed blocks. Seeds are requested from the provider; exact model replies can vary between runs.

Each output directory contains:

- `manifest.json` with the schedule, model IDs, scripts, protocol fingerprint and browser version.
- `episodes/*.json` with per-turn messages and actions, final app state, rubric checks, token counts when reported, and any errors.
- `summary.json` with raw completion rate among scored episodes, mean fraction of rubric checks passed, learner turns, and results by app. The headline `pairedGainPp` is the completion-rate difference in percentage points versus the uncoached learner, computed on the task–seed blocks successfully scored in **every** condition. Inspect matched, errored and pending counts alongside it.

Repeat the same command with `--resume` to skip scored episodes and retry missing or errored ones. Resume verifies the saved configuration and implementation fingerprint. Ctrl+C leaves finished episodes on disk. If a hard kill leaves a `.running` file, verify its PID has exited before removing that lock and resuming.

## Tests

Start the server, then open these pages in a browser. You can also run them headless, for example with `chrome --headless=new --dump-dom <url>`.

- `/tests/` checks the formula engine. It also checks every task:
  - no rubric item passes on the starting file;
  - the reference solution in `tests/solutions.js`, run only through the action API, passes every item;
  - working in the app never changes the task's starting file;
  - common mistakes fail the right check, and alternative valid approaches pass (for example XLOOKUP instead of VLOOKUP, or auto layout instead of manual spacing).
- `/tests/smoke.html` loads every task in the real page and fuzzes it with random clicks, drags, scrolls and keys, failing on any uncaught error.
- `/tests/e2e.html` runs the full **Run evaluation** loop with the model API mocked, on six tasks across all four apps and several task types. The learner replays the reference solution. The test checks completion, telemetry, snapshots and run history, and restores your saved settings and history afterwards.

## Code map

```
index.html, css/app.css   page shell and styles
src/main.js               page controller: tasks, rubric, chat, evaluation runs, panels
src/workspace.js          canvas host: input routing, action dispatch, undo/redo, edit buffer, menus, screenshots; HeadlessHost for tests
src/ui/kit.js             immediate-mode canvas painter with hit regions and widgets
src/apps/                 sheet.js (+ formula.js), design.js, cad.js, daw.js — one module per simulated app
src/tasks.js              task catalog: task types, setups (blank or prebuilt files) and state-based rubric checks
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
