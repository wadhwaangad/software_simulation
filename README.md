# Digital Coach Lab

A local browser sandbox for evaluating coaching agents. The learner operates small simulated apps; on each turn the selected model receives the active workspace screenshot, the task, and the conversation history. Human users can play the learner, record a WebM session, and compare coach models by changing the model setting.

The task catalog covers the 18 task types listed in Appendix C of [DigitalCoach](https://arxiv.org/abs/2606.31980):

- **Figma:** Potion Bottle, Loading Animation, Responsive Card, Flower Vase.
- **Blender:** Donut Modeling, Shading, Dropping Animation, Sprinkles.
- **Onshape:** Saddle Bracket, Geneva Cam, Hub.
- **FL Studio:** Beat, Melody, Song Track, Mixer.
- **Excel:** SUMIFS Revenue Analysis, VLOOKUP Price Lookup, Pivot Table & Charts.

It also includes six practice tasks: four spreadsheet scenarios, a community poster, and a 3D desk scene. Each task has a live rubric and resets its workspace and coach conversation when selected.

The lab supports human-operated sessions and simulated learner runs with fast-follower, curious-novice, and often-stuck personas. Simulated actions depend on whether the coach names a relevant next action, so the learner can pause and ask for a clearer direction. Guided-practice and independent-transfer phases are available, with a configurable turn budget and stop control. Runs capture timestamped learner/coach turns, pointer and keyboard events, guidance alignment, scores, and periodic canvas snapshots; snapshots can be scrubbed in the replay panel. Exported session JSON includes the trace and screenshots. A local run history compares completion and instruction alignment across models/personas and stores no API keys.

## Run locally

Requires Node.js 18 or newer.

```powershell
npm start
```

Open <http://127.0.0.1:4173>. Open **Settings** and enter an OpenRouter API key. The defaults use `https://openrouter.ai/api/v1` and `google/gemini-2.5-flash`; you can change the model to any OpenRouter vision model that accepts images. The key is kept in page memory and sent directly from your browser to OpenRouter for each request; it is not written to disk or included in this repository.

## Publish on GitHub Pages

1. Create a GitHub repository and add it as this local repository's `origin` remote.
2. Push the `main` branch.
3. In the repository, open **Settings → Pages** and set the build and deployment source to **GitHub Actions**.
4. The included workflow deploys the static site on each push to `main`. Its URL appears under **Actions** or **Settings → Pages**.
5. Visit the site, open **Settings**, and enter your own OpenRouter key. Each visitor must supply their own key; never put a key in the repository or workflow.

The Pages build is fully static, and all app assets use relative paths so project-site URLs work. Model requests go from each visitor's browser to OpenRouter; OpenRouter documents the chat completions image-input format used here ([API overview](https://openrouter.ai/developers), [vision guide](https://openrouter.ai/collections/vision-models/)).

## What is simulated

This is a task-level twin, not an exact clone of Figma, Blender, Onshape, FL Studio, or Excel. The catalog provides app-specific visual workspaces and task controls with simple milestone scoring; it does not reproduce the original software's full editing behavior, task starter files, or the dataset's 72 human sessions. It does not import the DigitalCoach recordings or transcripts. The task names and summaries are based on the paper's appendix; the task descriptions here are paraphrased.

## Git

The repository is initialized on branch `main`. `.gitignore` excludes credentials, generated recordings, and dependency folders. No remote is configured; add your own remote and push when ready.
