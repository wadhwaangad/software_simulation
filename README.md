# Digital Coach Lab

Digital Coach Lab is a browser based environment for studying software coaching. Learners work in simulated application windows while an OpenAI compatible vision model receives the active workspace image, task goal, score, and conversation. The task catalog is based on the Figma, Onshape, FL Studio, and Excel examples in Appendix C of [DigitalCoach](https://arxiv.org/abs/2606.31980), with additional spreadsheet and design practice.

## Simulated applications

- **Figma:** Potion Bottle, Loading Animation, Responsive Card, Flower Vase, and Community Event Poster.
- **Onshape:** Saddle Bracket, Geneva Cam, and Hub.
- **FL Studio:** Beat, Melody, Song Track, and Mixer.
- **Excel:** SUMIFS Revenue Analysis, VLOOKUP Price Lookup, Pivot Table & Charts, plus four practice tasks.

The app windows are rendered as full canvas interfaces with recognizable menus, toolbars, panels, work surfaces, and visible document state. Learners click the visible controls; each interaction updates the simulated workspace, task rubric, screenshot, and event trace. Blender is not included.

## Coach and evaluation harness

Choose **Human learner** to operate the workspace directly, or run a simulated learner with fast follower, curious novice, or often stuck behavior. Guided practice and independent transfer phases are available. Evaluation runs have a configurable turn budget and stop control.

The trace records coach and learner turns, workspace actions, instruction alignment, scores, and periodic screenshots. Users can replay captured frames, compare recent runs, record a WebM of the rendered workspace, and export a session JSON with task state and image snapshots. Run history and settings stay in the visitor's browser; API keys are not saved.

## Run locally

Requires Node.js 18 or newer.

```powershell
npm start
```

Open <http://127.0.0.1:4173>, open **Settings**, and enter an OpenRouter key. The defaults use `https://openrouter.ai/api/v1` and `google/gemini-2.5-flash`. Change the model to any compatible vision model if needed. Requests are sent directly from the visitor's browser to the configured endpoint.

## Publish on GitHub Pages

1. Push the `main` branch to the repository.
2. In **Settings → Pages**, set the source to **GitHub Actions**.
3. The included workflow publishes the static site on each push. Open **Actions** or **Settings → Pages** to find the URL.
4. Each visitor provides their own API key in the site settings.

The site uses relative local asset paths and does not need a Jekyll `/docs` source.

## Scope and attribution

This is an independent task-level simulation, not a clone of Figma, Onshape, FL Studio, or Excel. It does not run those applications, reproduce their full behavior, or include the DigitalCoach recordings and transcripts. Task names follow the paper's appendix; task instructions are paraphrased. The four Blender examples have been intentionally removed from this project's catalog.
