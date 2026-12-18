# Digital Coach Lab

Digital Coach Lab is a browser testbed for AI coaches that guide people through desktop software. A learner works in a simulated application window. A vision model acting as the coach sees a screenshot of that window with every message and helps the learner finish a real task. Every task has a rubric that is checked live against the application's actual state.

The catalog has 40 tasks across two apps: 20 for **FL Studio** and 20 for **Photoshop**. The first FL Studio tasks follow the examples in Appendix C of [DigitalCoach](https://arxiv.org/abs/2606.31980). The others cover more kinds of work, from a trap beat and a lo-fi loop to a sky replacement, a product cutout and a print-ready flyer. Many of them start from an existing project instead of a blank one.

## Task types

Every task has a type. The type is shown next to the app badge, and you can run an evaluation across every task of one type.

| Type | What the learner does | FL Studio | Photoshop |
| --- | --- | --- | --- |
| **Build** | Create something new from a specification | 8 | 7 |
| **Modify** | Change existing work to meet a new requirement | 5 | 4 |
| **Fix** | Find and repair the mistakes in a broken file | 5 | 7 |
| **Clean up** | Tidy and organize a messy project | 1 | 1 |
| **Deliver** | Prepare finished work for release or an audience | 1 | 1 |

Fix tasks test diagnosis: the coach has to work out from the screenshot what is wrong. Examples include two notes outside the key, a pad that muddies the bass, a horizon that is 3° off, an inverted layer mask, or a watermark set to Multiply over a dark photo. Modify tasks test whether the coach keeps the existing work intact. For example, the coach should raise only the pad by an octave, or recolor a product with a masked adjustment layer instead of painting over the photo.

## Example sessions

There are two scripted sessions, one per app. Click **FL Studio example** or **Photoshop example** in the coach panel. **Watch an example** under *Evaluate a coach* plays the one for the current task's app. You don't need an API key. A demo pointer glides to each control before it is used.

**FL Studio: a trap beat.** The beat starts looping after the first step, so every layer is heard as it is added. Partway through, the learner makes a common mistake. Coming from house music, they put the snare on steps 5 and 13, and the beat sounds rushed. The coach diagnoses this from the screen and explains half-time feel. The learner then adds hats and an 808 locked to the kick, a C-minor bell melody, and a pad on the i–VI chords with reverb and delay on the bells. Finally the learner arranges a drop in the Playlist: the melody plays alone for two bars before the drums come in.

**Photoshop: a video thumbnail.** The learner adds a white sticker outline to the creator before cutting her out, so the Stroke draws a box around the whole photo. The coach explains that a layer style follows the layer's visible edge. After Select Subject and a mask, the outline wraps her silhouette. The learner then adds a bold title, boosts the city with a clipped Vibrance adjustment, and exports a 1280 × 720 JPG.

Each coach message is labelled with its coaching method from the paper (Plan, Direct instruction, Diagnosis, Explanation, Reflection and so on). Every step runs through the action API, so the rubric, event log and replay update just as they do in a real evaluation. The script is in `src/example.js`.

## What is simulated

Each app is a working, canvas-rendered model of the real tool, so what the coach sees in the screenshot is exactly what the learner sees.

| App | What works | Tasks |
| --- | --- | --- |
| **FL Studio** | Channel rack step sequencer with mute, pan and volume knobs and rename/delete; browser with 8 drums and 6 synths (incl. 808 and pluck); piano roll with ghost notes (pitch, length, velocity); pattern rename/clone/delete; playlist arrangement; mixer routing, effects and faders; tempo and swing; real WebAudio playback | Beat, Melody, Song Track, Mixer, Fix an Off-Beat Groove, Find the Wrong Notes, Transpose and Re-Tempo a Hook, Chord Progression, Stop the Mix Clipping, Add a Breakdown and a Fill, Trap Beat at 140, Lo-fi Chords with Swing, Turn a Chord into an Arpeggio, Write a Bass That Follows the Chords, Call and Response, Widen the Mix with Panning, Clear Up a Muddy Low End, Fix Stuck and Doubled Notes, Tidy a Messy Project, Get the Track Release-Ready |
| **Photoshop** | Layers panel (visibility, opacity, 15 blend modes, drag to reorder, groups, clipping masks); layer masks from selections, brushes and gradients, with feather and invert; 9 adjustment layers; solid and gradient fill layers; marquee, Select Subject and Select Sky; spot healing and Content-Aware Fill; type and shapes; drop shadow, stroke and outer glow; free transform with Smart Objects; crop, canvas size, image size and color mode; export. 16 real CC0 photos, each with traced regions (subject, sky, blemishes, distractions) | Straighten a Crooked Horizon, Retouch a Portrait Non-Destructively, Replace a Dull Sky, Color Splash, Product Cutout on a Clean Backdrop, Organize a Messy Layer Stack, Adapt a Banner into a Square Post, Rescue a Dark Blue Photo, Double Exposure Portrait, Neon Sign Title, Fix an Invisible Watermark, Before / After Split, Video Thumbnail That Pops, Add a Soft Vignette, Prepare a Flyer for Print, Cinematic Teal & Orange Grade, Repair a Broken Cutout, Recolor a Product to the Brand Color, Clear the Beach for a Sunset Shot, Gig Poster |

Rubrics only look at results. In FL Studio they check the notes, steps, clips, routing and levels. In Photoshop they check the layer stack and what each pixel actually receives: whether a mask follows the subject or sky, the net exposure, colour and saturation after every adjustment above a layer, whether heals cover each blemish, and the final document size and mode. They don't check which buttons were clicked, so any valid way of finishing a task passes.

## How the evaluation works

Every change to an app goes through one action API, for example `toggle_step {channel, steps}`, `add_mask {layer}` or `spot_heal {x, y, size}`. Mouse and keyboard input from a person goes through it, and so does the simulated learner, so both produce the same trace.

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

## Coach benchmark

The `pilot-v3` guided-practice comparison uses all 40 tasks, 20 from each simulator. It measures how much a coach improves task completion for a fixed simulated novice. Each task has a fixed hint script in `benchmark/pilot.mjs` that serves as the scripted-coach baseline.

Install Node 20 or newer, then install the locked dependencies and headless Chromium:

```sh
npm ci
npm run benchmark:install-browser
npm run benchmark -- --mock
```

The offline mock replays reference actions through the real browser, screenshots, prompts and graders, as many per turn as the learner persona allows. Its scores verify the runner: every condition should complete all 120 blocks. For live performance measurements, set `OPENROUTER_API_KEY` in your environment and pass each coach as a separate argument. For example:

```sh
npm run benchmark -- --coach google/gemini-2.5-flash --coach openai/gpt-4o --out benchmark-results/comparison
```

Add `--plan` to inspect the schedule without making model calls or writing results. For another OpenAI-compatible service, use `--endpoint` and `BENCHMARK_API_KEY`. That endpoint must support images and serve every requested model including the pinned learner ID. To use an existing Chromium installation, pass `--browser "path/to/executable"`.

Every task runs with seeds 17, 41 and 73. The learner is fixed at `openai/gpt-4o-mini-2024-07-18` with vision, a screen summary and at most four actions per turn for ten learner turns. Candidate coaches see the screenshot and learner actions. An independent learner and a fixed per-task hint script supply the two baselines. Two candidate coaches therefore produce 480 episodes across 120 matched task–seed blocks. Seeds are requested from the provider; exact model replies can vary between runs.

Each output directory contains:

- `manifest.json` with the schedule, model IDs, scripts, protocol fingerprint and browser version.
- `episodes/*.json` with per-turn messages and actions, final app state, rubric checks, token counts when reported, and any errors.
- `summary.json` with raw completion rate among scored episodes, mean fraction of rubric checks passed, learner turns, and results by app. The headline `pairedGainPp` is the completion-rate difference in percentage points versus the uncoached learner, computed on the task–seed blocks successfully scored in **every** condition. Inspect matched, errored and pending counts alongside it.

Repeat the same command with `--resume` to skip scored episodes and retry missing or errored ones. Resume verifies the saved configuration and implementation fingerprint. Ctrl+C leaves finished episodes on disk. If a hard kill leaves a `.running` file, verify its PID has exited before removing that lock and resuming.

## Tests

Start the server, then open these pages in a browser. You can also run them headless, for example with `chrome --headless=new --dump-dom <url>`.

- `/tests/` checks every task:
  - no rubric item passes on the starting file;
  - the reference solution in `tests/solutions.js`, run only through the action API, passes every item;
  - working in the app never changes the task's starting file;
  - common mistakes fail the right check, and alternative valid approaches pass (for example Levels and Color Balance instead of Exposure and a Photo Filter). It also checks error messages, masks that follow their layer through transforms, and the scripted example.
- `/tests/smoke.html` loads every task in the real page and fuzzes it with random clicks, drags, scrolls and keys, failing on any uncaught error.
- `/tests/e2e.html` runs the full **Run evaluation** loop with the model API mocked, on six tasks across both apps and several task types. The learner replays the reference solution. The test checks completion, telemetry, snapshots and run history, and restores your saved settings and history afterwards.

## Code map

```
index.html, css/app.css   page shell and styles
src/main.js               page controller: tasks, rubric, chat, evaluation runs, panels
src/workspace.js          canvas host: input routing, action dispatch, undo/redo, edit buffer, menus, screenshots; HeadlessHost for tests
src/ui/kit.js             immediate-mode canvas painter with hit regions and widgets
src/apps/                 daw.js (FL Studio), raster.js (Photoshop) + raster-art.js (photo list, regions, loader)
assets/photos/            CC0 photos for the Photoshop tasks, with CREDITS.md
src/tasks.js              task catalog: task types, setups (blank or prebuilt files) and state-based rubric checks
src/coach.js              coach prompt and turn
src/learner.js            simulated learner personas, prompt and action parsing
src/llm.js                OpenAI-compatible client
src/session.js            event log, snapshots, run history, export
src/example.js            scripted example sessions, one per app (no API key)
```

To add a task, add an entry to `src/tasks.js` with a `setup` and `checks`, and add a reference solution to `tests/solutions.js`. To add an action, add it to the app's `actions` map with `args`, `help` and `run`. The simulated learner sees `args` and `help`, and the UI calls `run` through `host.act`.

## Publish on GitHub Pages

The included workflow (`.github/workflows/pages.yml`) publishes the repository root on every push to `main`. Set **Settings → Pages → Source** to **GitHub Actions**. Each visitor enters their own API key.

## Scope and attribution

This is an independent task-level simulation. It is not a clone of FL Studio or Photoshop, and it does not include the DigitalCoach recordings or transcripts. The first FL Studio task names follow the paper's appendix, and the instructions are paraphrased. The Photoshop tasks use 16 photos released under CC0 or into the public domain, from Wikimedia Commons (most of them originally from Unsplash and Pixabay). They show people and places from many parts of the world. `assets/photos/CREDITS.md` lists each photo's title, author and source page. They were cropped and resized; `coast.jpg` was rotated 3° for the straightening task, and blemishes were painted onto `portrait.jpg` for the retouching task. The studio logo is drawn in code.
