(() => {
  const lab = window.__DigitalCoachLab();
  const controls = document.querySelector('#lab-controls');
  const runButton = document.querySelector('#run-eval');
  const apiKey = document.querySelector('#api-key');
  if (!controls || !runButton) return;
  lab.simUtterance = function () {
    if (lab.session.lastGuidanceMatch === false) {
      const step = lab.actionStep();
      return step ? 'Could you point me to the ' + step.label.toLowerCase() + ' control?' : 'What is one thing I could improve?';
    }
    if (lab.session.persona === 'stuck' && (lab.session.turn + (lab.session.seed % 2)) % 3 === 1) return 'I am not sure yet. Could you break that into a smaller step?';
    if (lab.session.persona === 'curious') return 'I tried that. Why does that help, and what should I check next?';
    return 'I tried that. What should I do next?';
  };

  const maxTurns = document.createElement('label');
  maxTurns.innerHTML = 'Max turns<input id="eval-turns" type="number" value="5" min="1" max="15">';
  runButton.before(maxTurns);
  const stopButton = document.createElement('button');
  stopButton.id = 'stop-eval';
  stopButton.className = 'quiet';
  stopButton.textContent = 'Stop run';
  stopButton.hidden = true;
  runButton.after(stopButton);
  stopButton.onclick = () => {
    lab.session.stopRequested = true;
    stopButton.textContent = 'Stopping…';
  };

  lab.runEvaluation = async function () {
    const s = lab.session;
    if (s.running) return;
    if (!apiKey.value.trim()) {
      document.querySelector('#settings').showModal();
      apiKey.focus();
      return;
    }
    s.mode = 'simulated';
    s.persona = document.querySelector('#persona').value;
    s.phase = document.querySelector('#phase').value;
    s.seed = Number(document.querySelector('#seed').value) || 0;
    s.turn = 0;
    s.stopRequested = false;
    s.running = true;
    document.querySelector('#learner-mode').value = 'simulated';
    const limit = Math.max(1, Math.min(15, Number(maxTurns.querySelector('input').value) || 5));
    runButton.disabled = true;
    runButton.textContent = 'Running…';
    stopButton.hidden = false;
    stopButton.textContent = 'Stop run';
    lab.logEvent('evaluation_start', { label: lab.task.title + ' · ' + s.persona + ' · ' + limit + ' turns' });
    try {
      let prompt = 'I am ready to work on this task. What would be a good first step?';
      for (let i = 0; i < limit && !s.stopRequested; i++) {
        const ok = await lab.send(prompt);
        if (!ok || lab.results.every(Boolean)) break;
        prompt = lab.simUtterance();
      }
      lab.logEvent(s.stopRequested ? 'evaluation_stopped' : 'evaluation_complete', {
        score: lab.results.filter(Boolean).length + '/' + lab.results.length
      });
    } finally {
      s.running = false;
      runButton.disabled = false;
      runButton.textContent = 'Run evaluation';
      stopButton.hidden = true;
      lab.renderLog();
    }
  };

  document.querySelectorAll('#benchmark-history,#replay-range').forEach(node => node.closest('details')?.remove());
  runButton.onclick = async () => {
    if (!apiKey.value.trim()) {
      document.querySelector('#settings').showModal();
      apiKey.focus();
      return;
    }
    const started = performance.now();
    const startIndex = lab.session.events.length;
    await lab.runEvaluation();
    const events = lab.session.events.slice(startIndex);
    if (!events.some(e => e.type === 'coach_turn')) return;
    const checks = lab.results;
    const alignments = events.filter(e => e.type === 'instruction_alignment');
    const record = {
      at: new Date().toISOString(),
      task: lab.task.title,
      taskId: lab.task.id,
      model: document.querySelector('#model').value,
      persona: lab.session.persona,
      phase: lab.session.phase,
      seed: lab.session.seed,
      score: checks.filter(Boolean).length + '/' + checks.length,
      percent: Math.round(checks.filter(Boolean).length / checks.length * 100),
      guidanceMatch: alignments.length ? Math.round(alignments.filter(e => e.data.aligned).length / alignments.length * 100) : 0,
      turns: lab.session.turn,
      durationMs: Math.round(performance.now() - started)
    };
    let previous = [];
    try { previous = JSON.parse(localStorage.getItem('digitalCoachRuns') || '[]'); } catch {}
    previous.unshift(record);
    try { localStorage.setItem('digitalCoachRuns', JSON.stringify(previous.slice(0, 50))); } catch {}
    lab.logEvent('run_saved', { label: record.task + ' · ' + record.score + ' · guidance ' + record.guidanceMatch + '%' });
    renderHistory();
  };

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function renderHistory() {
    const box = document.querySelector('#benchmark-history');
    if (!box) return;
    let runs = [];
    try { runs = JSON.parse(localStorage.getItem('digitalCoachRuns') || '[]'); } catch {}
    box.innerHTML = runs.slice(0, 10).map(r =>
      '<div class="run-row"><time>' + escapeHTML(new Date(r.at).toLocaleString()) +
      '</time><b>' + escapeHTML(r.task) + '</b><span>' + escapeHTML(r.model) +
      '</span><span>' + escapeHTML(r.persona) + ' · ' + escapeHTML(r.phase) +
      '</span><strong>' + escapeHTML(r.score) + ' · ' + (Number(r.guidanceMatch) || 0) +
      '% aligned</strong><i><u style="width:' + Math.max(0, Math.min(100, Number(r.percent) || 0)) +
      '%"></u></i></div>').join('') || '<p class="empty-log">Completed evaluation runs will be compared here.</p>';
  }
  const history = document.createElement('details');
  history.className = 'event-panel';
  history.innerHTML = '<summary>Recent evaluation runs <span>Saved in this browser, without API keys</span></summary><div id="benchmark-history"></div>';
  controls.append(history);

  const replay = document.createElement('details');
  replay.className = 'event-panel';
  replay.innerHTML = '<summary>Replay screen snapshots <span>Scrub periodically captured workspace frames</span></summary><div class="replay-tools"><button id="capture-frame">Capture snapshot</button><input id="replay-range" type="range" min="0" max="0" value="0"><span id="replay-caption">No snapshots captured yet</span></div><img id="replay-image" alt="Selected workspace snapshot" hidden>';
  controls.append(replay);
  function renderReplay() {
    const frames = lab.session.snapshots;
    const slider = document.querySelector('#replay-range');
    const img = document.querySelector('#replay-image');
    const caption = document.querySelector('#replay-caption');
    slider.max = Math.max(0, frames.length - 1);
    if (!frames.length) { img.hidden = true; caption.textContent = 'No snapshots captured yet'; return; }
    const frame = frames[Number(slider.value) || 0];
    img.src = frame.image;
    img.hidden = false;
    caption.textContent = new Date(frame.at).toLocaleString() + ' · ' + frame.task +
      ' · ' + frame.score.filter(Boolean).length + '/' + frame.score.length + ' milestones';
  }
  document.querySelector('#capture-frame').onclick = () => { lab.session.active = true; lab.logEvent('snapshot_requested', { label: 'Manual screenshot snapshot' }); lab.captureSnapshot(); renderReplay(); };
  document.querySelector('#replay-range').oninput = renderReplay;
  document.querySelector('#export-session').onclick = () => lab.exportSession();
  const periodic = window.setInterval(() => {
    if (lab.session.active && document.querySelector('#replay-range')) renderReplay();
  }, 10000);
  window.addEventListener('beforeunload', () => clearInterval(periodic), { once: true });
  renderHistory();
})();
