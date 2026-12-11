// FL Studio-like DAW: browser, channel rack step sequencer, piano roll with
// velocity lane, playlist arrangement, mixer with routing/effects/faders, and
// a small WebAudio engine so the human learner can hear the result.

import { W, H, clamp } from '../ui/kit.js';

const MENU_H = 24, TRANSPORT_H = 44, TOP = MENU_H + TRANSPORT_H;
const BROWSER_W = 190;
const VIEWS = ['Channel rack', 'Piano roll', 'Playlist', 'Mixer'];
const INSTRUMENTS = {
  Kick: { kind: 'drum', color: '#e0a03c' }, Snare: { kind: 'drum', color: '#d96a5b' }, Clap: { kind: 'drum', color: '#c95fa0' },
  Hat: { kind: 'drum', color: '#5fb3c9' }, 'Open hat': { kind: 'drum', color: '#4f9fb5' }, Perc: { kind: 'drum', color: '#8f7ad1' },
  'Bass synth': { kind: 'synth', color: '#6fbf5f' }, 'Lead synth': { kind: 'synth', color: '#5f9de0' }, Piano: { kind: 'synth', color: '#c9c06a' }, Pad: { kind: 'synth', color: '#9a80d6' },
};
const EFFECTS = ['Fruity Reeverb 2', 'Fruity Delay 3', 'Fruity Parametric EQ 2', 'Fruity Compressor', 'Fruity Limiter'];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = p => NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1);
function parseNote(s) {
  if (typeof s === 'number') return s;
  const m = /^([A-Ga-g])(#|b)?(-?\d)$/.exec(String(s).trim());
  if (!m) throw new Error(`"${s}" is not a note like C4 or F#3.`);
  let n = NOTE_NAMES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return (Number(m[3]) + 1) * 12 + n;
}
const DB0 = 0.8; // fader position for 0 dB
const faderToDb = v => (v <= 0.001 ? -Infinity : 20 * Math.log10(v / DB0) * 1.6);
const fmtDb = v => { const d = faderToDb(v); return d === -Infinity ? '-inf' : (d >= 0 ? '+' : '') + d.toFixed(1) + ' dB'; };

export function create(task, host) {
  const setup = task.setup || {};
  const state = {
    view: setup.view || 'Channel rack',
    tempo: setup.tempo || 120,
    channels: (setup.channels || ['Kick', 'Clap', 'Hat', 'Snare']).map((c, i) => ({ id: i + 1, insert: 0, vol: 0.78, muted: false, ...(typeof c === 'string' ? { name: c, inst: c } : { ...c, inst: c.inst || c.name }) })),
    patterns: [],
    current: 1,
    selChannel: 1,
    clips: (setup.clips || []).map((c, i) => ({ id: i + 1, ...c })),
    inserts: Array.from({ length: 9 }, (_, i) => ({ name: i === 0 ? 'Master' : 'Insert ' + i, vol: DB0, fx: [] })),
    selInsert: 0,
    mode: setup.mode || 'pattern',
    nextId: 100,
    noteLen: 2,
    rollScroll: 60,
  };
  // Task setups key steps/notes by channel name; the model keys them by channel id.
  const idOf = name => state.channels.find(c => c.name === name)?.id;
  const byId = obj => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [idOf(k) ?? k, JSON.parse(JSON.stringify(v))]));
  state.patterns = (setup.patterns || [{ name: 'Pattern 1' }]).map((p, i) => ({ id: i + 1, name: p.name || 'Pattern ' + (i + 1), steps: byId(p.steps), notes: byId(p.notes) }));
  // Deep-copied so a session never mutates the task's starting file.
  for (const { index, ...ins } of setup.inserts || []) Object.assign(state.inserts[index], JSON.parse(JSON.stringify(ins)));
  const ui = { playing: false, startTime: 0, drag: null, hoverNote: null };
  let audio = null;

  // --------------------------------------------------------------- helpers
  const pat = (id = state.current) => state.patterns.find(p => p.id === id);
  const chan = ref => {
    if (ref === undefined || ref === null) throw new Error('Name a channel, e.g. "Kick".');
    const c = state.channels.find(c => c.id === Number(ref)) || state.channels.find(c => c.name.toLowerCase() === String(ref).toLowerCase());
    if (!c) throw new Error(`There is no channel "${ref}" in the Channel rack. Channels: ${state.channels.map(c => c.name).join(', ')}.`);
    return c;
  };
  const patByRef = ref => {
    if (ref === undefined || ref === null) return pat();
    const p = state.patterns.find(p => p.id === Number(ref)) || state.patterns.find(p => p.name.toLowerCase() === String(ref).toLowerCase());
    if (!p) throw new Error(`There is no pattern "${ref}". Patterns: ${state.patterns.map(p => p.name).join(', ')}.`);
    return p;
  };
  const isSynth = c => INSTRUMENTS[c.inst]?.kind === 'synth';
  const patternBars = p => {
    let end = 16;
    for (const list of Object.values(p.steps)) for (const s of list) end = Math.max(end, s + 1);
    for (const list of Object.values(p.notes)) for (const n of list) end = Math.max(end, n.start + n.len);
    return Math.max(1, Math.ceil(end / 16));
  };
  const insertByRef = ref => {
    if (ref === 'Master' || ref === 'master' || Number(ref) === 0) return 0;
    const i = Number(String(ref).replace(/insert\s*/i, ''));
    if (!Number.isInteger(i) || i < 1 || i > 8) throw new Error('Mixer inserts are numbered 1–8 (or "Master").');
    return i;
  };

  // --------------------------------------------------------------- actions
  const actions = {
    open_view: {
      args: '{ "view": "Channel rack" | "Piano roll" | "Playlist" | "Mixer" }',
      help: 'Toolbar buttons at the top right (F6 channel rack, F7 piano roll, F5 playlist, F9 mixer).',
      transient: true,
      run({ view }) {
        const v = VIEWS.find(x => x.toLowerCase() === String(view).toLowerCase());
        if (!v) throw new Error(`Unknown view "${view}".`);
        state.view = v;
      },
    },
    add_channel: {
      args: '{ "instrument": "Bass synth" }  (from the Browser: Kick, Snare, Clap, Hat, Open hat, Perc, Bass synth, Lead synth, Piano, Pad)',
      help: 'Click an instrument or sample in the Browser on the left to add it to the Channel rack.',
      run({ instrument }) {
        const inst = Object.keys(INSTRUMENTS).find(k => k.toLowerCase() === String(instrument).toLowerCase());
        if (!inst) throw new Error(`The Browser has no "${instrument}".`);
        let name = inst, k = 2;
        while (state.channels.some(c => c.name === name)) name = inst + ' ' + k++;
        const id = Math.max(0, ...state.channels.map(c => c.id)) + 1;
        state.channels.push({ id, name, inst, insert: 0, vol: 0.78, muted: false });
        state.selChannel = id;
        return name;
      },
    },
    select_pattern: {
      args: '{ "pattern": "Pattern 2" }',
      help: 'Pattern selector in the toolbar.',
      run({ pattern }) { state.current = patByRef(pattern).id; },
    },
    new_pattern: {
      args: '{ "name": "Chorus" }  (optional)',
      help: 'Click "+" next to the pattern selector to create an empty pattern.',
      run({ name }) {
        const id = Math.max(...state.patterns.map(p => p.id)) + 1;
        state.patterns.push({ id, name: name || 'Pattern ' + id, steps: {}, notes: {} });
        state.current = id;
      },
    },
    toggle_step: {
      args: '{ "channel": "Kick", "step": 1, "pattern": "Pattern 1" (optional) }  (steps 1–16)',
      help: 'Channel rack: click a step button to switch it on or off.',
      run({ channel, step, steps, pattern }) {
        const c = chan(channel), p = patByRef(pattern);
        const list = (p.steps[c.id] ||= []);
        const all = steps ?? [step];
        for (const s0 of all) {
          const s = Number(s0) - 1;
          if (!Number.isInteger(s) || s < 0 || s > 15) throw new Error('Steps are numbered 1 to 16.');
          const i = list.indexOf(s);
          if (i >= 0) list.splice(i, 1); else list.push(s);
        }
        list.sort((a, b) => a - b);
      },
    },
    add_note: {
      args: '{ "channel": "Bass synth", "pitch": "C3", "start": 1, "length": 2, "velocity": 100 }  (start in 16th steps from 1; length in steps; velocity 1–127)',
      help: 'Piano roll: click in the grid to place a note at that pitch and time; drag its right edge to lengthen it.',
      run({ channel, pitch, start, length, velocity = 100, pattern }) {
        const c = chan(channel ?? state.selChannel), p = patByRef(pattern);
        const n = { pitch: parseNote(pitch), start: Number(start) - 1, len: Number(length ?? state.noteLen), vel: clamp(Number(velocity) || 100, 1, 127) };
        if (!Number.isInteger(n.start) || n.start < 0 || n.start > 63) throw new Error('Note start must be a step from 1 to 64.');
        if (!(n.len >= 1 && n.len <= 64)) throw new Error('Note length must be 1–64 steps.');
        if (n.pitch < 24 || n.pitch > 96) throw new Error('Pitch must be between C1 and C7.');
        const list = (p.notes[c.id] ||= []);
        if (list.some(o => o.pitch === n.pitch && o.start === n.start)) throw new Error('There is already a note there.');
        list.push(n);
        list.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
        state.noteLen = n.len;
      },
    },
    edit_note: {
      args: '{ "channel": "Lead synth", "pitch": "E4", "start": 5, "length": 4, "velocity": 70, "new_pitch": "F4", "new_start": 6 }',
      help: 'Piano roll: drag a note to move it, drag its edge to resize, or drag its bar in the velocity lane.',
      run({ channel, pitch, start, length, velocity, new_pitch, new_start, pattern }) {
        const c = chan(channel ?? state.selChannel), p = patByRef(pattern);
        const list = p.notes[c.id] || [];
        const n = list.find(o => o.pitch === parseNote(pitch) && o.start === Number(start) - 1);
        if (!n) throw new Error(`No ${pitch} note at step ${start}.`);
        if (length !== undefined) n.len = clamp(Number(length), 1, 64);
        if (velocity !== undefined) n.vel = clamp(Number(velocity), 1, 127);
        if (new_pitch !== undefined) n.pitch = parseNote(new_pitch);
        if (new_start !== undefined) n.start = clamp(Number(new_start) - 1, 0, 63);
        state.noteLen = n.len;
      },
    },
    delete_note: {
      args: '{ "channel": "Lead synth", "pitch": "E4", "start": 5 }',
      help: 'Piano roll: right-click a note to delete it.',
      run({ channel, pitch, start, pattern }) {
        const c = chan(channel ?? state.selChannel), p = patByRef(pattern);
        const list = p.notes[c.id] || [];
        const i = list.findIndex(o => o.pitch === parseNote(pitch) && o.start === Number(start) - 1);
        if (i < 0) throw new Error(`No ${pitch} note at step ${start}.`);
        list.splice(i, 1);
      },
    },
    select_channel: {
      args: '{ "channel": "Lead synth" }',
      help: 'Click a channel name in the Channel rack (the piano roll shows the selected channel).',
      run({ channel }) { state.selChannel = chan(channel).id; },
    },
    place_clip: {
      args: '{ "pattern": "Pattern 1", "track": 1, "bar": 1 }  (tracks 1–8, bars 1–32)',
      help: 'Playlist: pick a pattern in the list on the left, then click a track lane at a bar to paint a clip.',
      run({ pattern, track, bar }) {
        const p = patByRef(pattern);
        const t = Number(track) - 1, b = Number(bar) - 1;
        if (!Number.isInteger(t) || t < 0 || t > 7) throw new Error('Tracks are numbered 1 to 8.');
        if (!Number.isInteger(b) || b < 0 || b > 31) throw new Error('Bars are numbered 1 to 32.');
        const len = patternBars(p);
        if (state.clips.some(c => c.track === t && b < c.bar + c.len && c.bar < b + len)) throw new Error(`Track ${t + 1} already has a clip at bar ${b + 1}.`);
        state.clips.push({ id: state.nextId++, pattern: p.id, track: t, bar: b, len });
        state.current = p.id;
      },
    },
    move_clip: {
      args: '{ "track": 1, "bar": 1, "to_track": 2, "to_bar": 5 }',
      help: 'Playlist: drag a clip to another bar or track.',
      run({ track, bar, to_track, to_bar }) {
        const c = state.clips.find(c => c.track === Number(track) - 1 && Number(bar) - 1 >= c.bar && Number(bar) - 1 < c.bar + c.len);
        if (!c) throw new Error(`No clip on track ${track} at bar ${bar}.`);
        const t = Number(to_track ?? track) - 1, b = Number(to_bar ?? bar) - 1;
        if (t < 0 || t > 7 || b < 0 || b > 31) throw new Error('Destination is outside the playlist.');
        if (state.clips.some(o => o !== c && o.track === t && b < o.bar + o.len && o.bar < b + c.len)) throw new Error('That spot is already taken.');
        c.track = t; c.bar = b;
      },
    },
    delete_clip: {
      args: '{ "track": 1, "bar": 3 }',
      help: 'Playlist: right-click a clip to delete it.',
      run({ track, bar }) {
        const i = state.clips.findIndex(c => c.track === Number(track) - 1 && Number(bar) - 1 >= c.bar && Number(bar) - 1 < c.bar + c.len);
        if (i < 0) throw new Error(`No clip on track ${track} at bar ${bar}.`);
        state.clips.splice(i, 1);
      },
    },
    route_channel: {
      args: '{ "channel": "Kick", "insert": 1 }  (0 or "Master" = unrouted)',
      help: 'Channel rack: click the small number box left of a channel name and pick a mixer insert.',
      run({ channel, insert }) {
        const c = chan(channel);
        c.insert = insertByRef(insert);
        if (c.insert && /^Insert \d$/.test(state.inserts[c.insert].name)) state.inserts[c.insert].name = c.name;
      },
    },
    select_insert: {
      args: '{ "insert": 2 }',
      help: 'Mixer: click an insert strip to show its effect slots on the right.',
      transient: true,
      run({ insert }) { state.selInsert = insertByRef(insert); },
    },
    add_effect: {
      args: '{ "insert": 2, "effect": "Fruity Reeverb 2" | "Fruity Delay 3" | "Fruity Parametric EQ 2" | "Fruity Compressor" | "Fruity Limiter" }',
      help: 'Mixer: select an insert, click an empty slot on the right, and pick a plugin.',
      run({ insert, effect }) {
        const i = insert === undefined ? state.selInsert : insertByRef(insert);
        const fx = EFFECTS.find(e => e.toLowerCase() === String(effect).toLowerCase()) || EFFECTS.find(e => e.toLowerCase().includes(String(effect).toLowerCase().replace('reverb', 'reeverb')));
        if (!fx) throw new Error(`Unknown effect "${effect}". Available: ${EFFECTS.join(', ')}.`);
        const slots = state.inserts[i].fx;
        if (slots.length >= 8) throw new Error('All effect slots are full.');
        slots.push({ name: fx, mix: 0.35 });
        state.selInsert = i;
      },
    },
    remove_effect: {
      args: '{ "insert": 2, "effect": "Fruity Delay 3" }',
      help: 'Mixer: right-click an effect slot to remove it.',
      run({ insert, effect }) {
        const slots = state.inserts[insertByRef(insert)].fx;
        const i = slots.findIndex(f => f.name.toLowerCase() === String(effect).toLowerCase());
        if (i < 0) throw new Error(`No "${effect}" on that insert.`);
        slots.splice(i, 1);
      },
    },
    set_insert_volume: {
      args: '{ "insert": 1, "db": -4.5 }',
      help: 'Mixer: drag an insert fader up or down.',
      run({ insert, db, level }) {
        const i = insertByRef(insert);
        let v;
        if (db !== undefined) { const d = Number(db); if (!Number.isFinite(d)) throw new Error('db must be a number.'); v = DB0 * 10 ** (d / 1.6 / 20); }
        else v = Number(level);
        state.inserts[i].vol = clamp(v, 0, 1);
      },
    },
    set_channel_volume: {
      args: '{ "channel": "Hat", "percent": 60 }',
      help: 'Channel rack: drag the small volume knob next to a channel.',
      run({ channel, percent }) { chan(channel).vol = clamp(Number(percent) / 100, 0, 1); },
    },
    set_tempo: {
      args: '{ "bpm": 128 }',
      help: 'Drag or type the tempo in the toolbar.',
      run({ bpm }) { const b = Number(bpm); if (!(b >= 40 && b <= 240)) throw new Error('Tempo must be 40–240 BPM.'); state.tempo = b; },
    },
    set_mode: {
      args: '{ "mode": "pattern" | "song" }',
      help: 'PAT / SONG switch next to the play button.',
      transient: true,
      run({ mode }) { if (!['pattern', 'song'].includes(mode)) throw new Error('mode is "pattern" or "song".'); state.mode = mode; },
    },
    play: {
      args: '{ "on": true | false }',
      help: 'Play / stop in the transport (Space).',
      transient: true,
      run({ on = true }) { if (on) startPlayback(); else stopPlayback(); },
    },
  };

  // ------------------------------------------------------------- audio
  function ensureAudio() {
    if (audio) return audio;
    if (typeof AudioContext === 'undefined') return null;
    const ac = new AudioContext();
    const master = ac.createGain();
    master.gain.value = 0.7;
    master.connect(ac.destination);
    const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const impulse = ac.createBuffer(2, ac.sampleRate * 1.8, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const b = impulse.getChannelData(ch); for (let i = 0; i < b.length; i++) b[i] = (Math.random() * 2 - 1) * (1 - i / b.length) ** 2.6; }
    audio = { ac, master, noise, impulse, inserts: [], timer: null, levels: new Array(9).fill(0) };
    return audio;
  }
  function buildMixer() {
    const a = audio;
    a.inserts.forEach(n => n.out.disconnect());
    a.inserts = state.inserts.map((ins, i) => {
      const input = a.ac.createGain();
      const out = a.ac.createGain();
      const analyser = a.ac.createAnalyser();
      analyser.fftSize = 256;
      let node = input;
      for (const fx of ins.fx) {
        if (/Reeverb/.test(fx.name)) {
          const conv = a.ac.createConvolver(); conv.buffer = a.impulse;
          const wet = a.ac.createGain(); wet.gain.value = 0.45; const dry = a.ac.createGain();
          const sum = a.ac.createGain();
          node.connect(conv); conv.connect(wet); wet.connect(sum); node.connect(dry); dry.connect(sum); node = sum;
        } else if (/Delay/.test(fx.name)) {
          const dl = a.ac.createDelay(2); dl.delayTime.value = 60 / state.tempo * 0.75;
          const fb = a.ac.createGain(); fb.gain.value = 0.38; const wet = a.ac.createGain(); wet.gain.value = 0.4;
          const sum = a.ac.createGain();
          node.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(sum); node.connect(sum); node = sum;
        } else if (/Compressor|Limiter/.test(fx.name)) {
          const comp = a.ac.createDynamicsCompressor(); node.connect(comp); node = comp;
        }
      }
      node.connect(out);
      out.gain.value = ins.vol / DB0;
      out.connect(analyser);
      return { input, out, analyser };
    });
    a.inserts.slice(1).forEach(n => n.out.connect(a.inserts[0].input));
    a.inserts[0].out.connect(a.master);
  }
  function trigger(c, when, pitch, len, vel) {
    const a = audio;
    if (!a || c.muted) return;
    const ac = a.ac;
    const dest = a.inserts[c.insert]?.input || a.inserts[0].input;
    const g = ac.createGain();
    const amp = c.vol * (vel / 127);
    g.connect(dest);
    const kind = c.inst;
    const noise = (dur, type, freq, q = 1) => {
      const s = ac.createBufferSource(); s.buffer = a.noise;
      const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      s.connect(f); f.connect(g); s.start(when); s.stop(when + dur);
    };
    if (kind === 'Kick') {
      const o = ac.createOscillator(); o.frequency.setValueAtTime(150, when); o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
      g.gain.setValueAtTime(amp * 1.2, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.4);
      o.connect(g); o.start(when); o.stop(when + 0.42);
    } else if (kind === 'Snare' || kind === 'Clap') {
      g.gain.setValueAtTime(amp * 0.7, when); g.gain.exponentialRampToValueAtTime(0.001, when + (kind === 'Clap' ? 0.22 : 0.18));
      noise(0.25, 'bandpass', kind === 'Clap' ? 1400 : 2200, 0.8);
      if (kind === 'Snare') { const o = ac.createOscillator(); o.frequency.value = 190; o.connect(g); o.start(when); o.stop(when + 0.08); }
    } else if (kind === 'Hat' || kind === 'Open hat' || kind === 'Perc') {
      const dur = kind === 'Open hat' ? 0.3 : 0.06;
      g.gain.setValueAtTime(amp * 0.35, when); g.gain.exponentialRampToValueAtTime(0.001, when + dur);
      noise(dur + 0.02, kind === 'Perc' ? 'bandpass' : 'highpass', kind === 'Perc' ? 900 : 7000, kind === 'Perc' ? 6 : 1);
    } else {
      const f = 440 * 2 ** ((pitch - 69) / 12);
      const o = ac.createOscillator();
      o.type = kind === 'Bass synth' ? 'sawtooth' : kind === 'Lead synth' ? 'square' : kind === 'Pad' ? 'sawtooth' : 'triangle';
      o.frequency.value = f;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'Bass synth' ? 700 : kind === 'Pad' ? 1800 : 3200;
      const attack = kind === 'Pad' ? 0.15 : 0.005;
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(amp * (kind === 'Bass synth' ? 0.5 : 0.28), when + attack);
      g.gain.setTargetAtTime(0, when + Math.max(len - 0.02, attack), kind === 'Piano' ? 0.3 : 0.05);
      o.connect(lp); lp.connect(g); o.start(when); o.stop(when + len + 0.6);
    }
  }
  function scheduleStep(stepIndex, when) {
    const stepDur = 60 / state.tempo / 4;
    const play = (p, s) => {
      for (const c of state.channels) {
        if (p.steps[c.id]?.includes(s % 16)) trigger(c, when, 60, stepDur, 110);
        for (const n of p.notes[c.id] || []) if (n.start === s) trigger(c, when, n.pitch, n.len * stepDur, n.vel);
      }
    };
    if (state.mode === 'pattern') {
      const p = pat();
      play(p, stepIndex % (16 * patternBars(p)));
    } else {
      const bar = Math.floor(stepIndex / 16), inBar = stepIndex % 16;
      for (const clip of state.clips) {
        if (bar >= clip.bar && bar < clip.bar + clip.len) play(patByRef(clip.pattern), (bar - clip.bar) * 16 + inBar);
      }
    }
  }
  function startPlayback() {
    const a = ensureAudio();
    if (!a) return;
    a.ac.resume();
    buildMixer();
    stopTimer();
    ui.playing = true;
    const stepDur = 60 / state.tempo / 4;
    ui.startTime = a.ac.currentTime + 0.06;
    let next = 0;
    const songLen = Math.max(1, ...state.clips.map(c => c.bar + c.len)) * 16;
    a.timer = setInterval(() => {
      const horizon = a.ac.currentTime + 0.12;
      while (ui.startTime + next * stepDur < horizon) {
        const idx = state.mode === 'song' ? next % songLen : next;
        scheduleStep(idx, ui.startTime + next * stepDur);
        next++;
      }
      const data = new Uint8Array(128);
      a.inserts.forEach((n, i) => { n.analyser.getByteTimeDomainData(data); let m = 0; for (const v of data) m = Math.max(m, Math.abs(v - 128)); a.levels[i] = Math.max(m / 128, a.levels[i] * 0.85); });
      host.invalidate();
    }, 25);
  }
  function stopTimer() { if (audio?.timer) { clearInterval(audio.timer); audio.timer = null; } }
  function stopPlayback() { ui.playing = false; stopTimer(); if (audio) audio.levels.fill(0); }
  function playhead() {
    if (!ui.playing || !audio) return -1;
    const stepDur = 60 / state.tempo / 4;
    return Math.max(0, (audio.ac.currentTime - ui.startTime) / stepDur);
  }
  function preview(c, pitch) {
    const a = ensureAudio();
    if (!a) return;
    a.ac.resume();
    if (!a.inserts.length) buildMixer();
    trigger(c, a.ac.currentTime + 0.01, pitch, 0.25, 100);
  }

  // ------------------------------------------------------------- render
  function render(p) {
    p.rect(0, 0, W, H, '#2b3135');
    drawMenu(p);
    drawTransport(p);
    drawBrowser(p);
    const x0 = BROWSER_W, y0 = TOP;
    if (state.view === 'Channel rack') drawRack(p, x0, y0);
    else if (state.view === 'Piano roll') drawRoll(p, x0, y0);
    else if (state.view === 'Playlist') drawPlaylist(p, x0, y0);
    else drawMixer(p, x0, y0);
  }

  function drawMenu(p) {
    p.rect(0, 0, W, MENU_H, '#1f2427');
    ['FILE', 'EDIT', 'ADD', 'PATTERNS', 'VIEW', 'OPTIONS', 'TOOLS', 'HELP'].forEach((m, i) => p.text(m, 14 + i * 64, MENU_H / 2, { size: 10, color: '#b9c3c8', weight: 600 }));
    p.text((task.book || task.title) + '.flp', W - 14, MENU_H / 2, { size: 10, color: '#8d989e', align: 'right' });
  }

  function drawTransport(p) {
    const y = MENU_H;
    p.rect(0, y, W, TRANSPORT_H, '#353d42');
    p.line(0, y + TRANSPORT_H - 0.5, W, y + TRANSPORT_H - 0.5, '#1c2023');
    const mode = state.mode;
    p.button(12, y + 9, 40, 26, 'PAT', () => host.act('set_mode', { mode: 'pattern' }), { theme: TB, active: mode === 'pattern', size: 10, weight: 700 });
    p.button(54, y + 9, 46, 26, 'SONG', () => host.act('set_mode', { mode: 'song' }), { theme: TB, active: mode === 'song', size: 10, weight: 700 });
    p.button(110, y + 7, 34, 30, ui.playing ? '❚❚' : '▶', () => host.act('play', { on: !ui.playing }), { theme: { ...TB, text: ui.playing ? '#f5c451' : '#9be37a' }, size: 14 });
    p.button(148, y + 7, 34, 30, '■', () => host.act('play', { on: false }), { theme: TB, size: 13 });
    p.button(186, y + 7, 34, 30, '●', null, { theme: { ...TB, text: '#e05a4f' }, size: 13, disabled: true });
    p.rrect(232, y + 7, 92, 30, 3, '#1d2225');
    p.text(state.tempo.toFixed(3), 278, y + 22, { size: 15, color: '#f0b85a', align: 'center', weight: 600, family: 'Consolas, monospace' });
    p.field('tempo', 232, y + 7, 92, 30, '', t => host.act('set_tempo', { bpm: Number(t) }), { theme: { fieldBg: 'transparent', fieldBorder: 'transparent', text: '#f0b85a', focus: '#f0b85a' }, numeric: true });
    p.text('BPM', 330, y + 22, { size: 9, color: '#8d989e' });
    const ph = playhead();
    const stepDisp = ph < 0 ? '1:01' : `${Math.floor(ph / 16) + 1}:${String(Math.floor(ph % 16 / 4) + 1).padStart(2, '0')}`;
    p.rrect(360, y + 7, 70, 30, 3, '#1d2225');
    p.text(stepDisp, 395, y + 22, { size: 15, color: '#9be37a', align: 'center', family: 'Consolas, monospace' });
    // pattern selector
    const cur = pat();
    p.button(446, y + 7, 150, 30, cur.name + '  ⌄', (pt) => host.openMenu(pt.x, y + 40, state.patterns.map(q => ({ label: q.name, value: q.id, checked: q.id === cur.id })), v => host.act('select_pattern', { pattern: v })), { theme: TB, size: 12 });
    p.button(598, y + 7, 30, 30, '+', () => host.act('new_pattern', {}), { theme: TB, size: 15 });
    // view buttons
    VIEWS.forEach((v, i) => {
      const x = W - 4 * 112 - 10 + i * 112;
      p.button(x, y + 7, 106, 30, ['☷', '♫', '▤', '⫼'][i] + '  ' + v, () => host.act('open_view', { view: v }), { theme: TB, active: state.view === v, size: 11 });
    });
  }

  function drawBrowser(p) {
    const y0 = TOP;
    p.rect(0, y0, BROWSER_W, H - y0, '#2f363a');
    p.line(BROWSER_W - 0.5, y0, BROWSER_W - 0.5, H, '#1c2023');
    p.text('BROWSER', 14, y0 + 16, { size: 10, color: '#9fb0b8', weight: 700 });
    p.text('All', BROWSER_W - 14, y0 + 16, { size: 10, color: '#6f7f86', align: 'right' });
    let y = y0 + 34;
    const section = (title, list) => {
      p.text('▾ 📁 ' + title, 10, y, { size: 11, color: '#d9e2e6' });
      y += 20;
      for (const name of list) {
        const hov = p.hover(0, y - 10, BROWSER_W, 20);
        if (hov) p.rect(0, y - 10, BROWSER_W, 20, '#3d474c');
        p.circle(30, y, 4, INSTRUMENTS[name].color);
        p.text(name, 42, y, { size: 11, color: '#c6d0d4' });
        p.hit(0, y - 10, BROWSER_W, 20, { cursor: 'copy', down: () => { host.act('add_channel', { instrument: name }); host.toast(`Added "${name}" to the Channel rack`); } });
        y += 20;
      }
      y += 8;
    };
    section('Packs ▸ Drums', ['Kick', 'Snare', 'Clap', 'Hat', 'Open hat', 'Perc']);
    section('Plugins ▸ Generators', ['Bass synth', 'Lead synth', 'Piano', 'Pad']);
    p.text('Click an item to add it to the rack', 12, H - 16, { size: 10, color: '#6f7f86' });
  }

  function windowFrame(p, x, y, w, h, title) {
    p.rect(x, y, w, h, '#262c30');
    p.rect(x, y, w, 26, '#3b4449');
    p.text(title, x + 12, y + 13, { size: 11, color: '#e3e9ec', weight: 600 });
    p.text('—  ✕', x + w - 12, y + 13, { size: 11, color: '#8d989e', align: 'right' });
  }

  function drawRack(p, x0, y0) {
    const cur = pat();
    const w = W - x0, h = H - y0;
    windowFrame(p, x0, y0, w, h, 'Channel rack  —  ' + cur.name);
    const stepX = x0 + 300, stepW = 34;
    let y = y0 + 40;
    for (const c of state.channels) {
      const sel = c.id === state.selChannel;
      p.rect(x0 + 6, y - 2, w - 12, 36, sel ? '#323b40' : '#2a3135');
      // mute LED
      p.circle(x0 + 20, y + 16, 5, c.muted ? '#3a4448' : '#8be06a');
      p.hit(x0 + 12, y + 6, 18, 20, { cursor: 'pointer', down: () => { c.muted = !c.muted; host.invalidate(); } });
      // volume knob
      drawKnob(p, x0 + 46, y + 16, c.vol);
      p.hit(x0 + 34, y + 4, 24, 24, {
        cursor: 'ns-resize',
        down: (pt) => { ui.drag = { kind: 'knob', y0: pt.y, v0: c.vol, c }; },
        move: (pt) => { if (ui.drag?.kind === 'knob') { c.vol = clamp(ui.drag.v0 - (pt.y - ui.drag.y0) / 120, 0, 1); host.invalidate(); } },
        up: () => { const v = c.vol; c.vol = ui.drag.v0; ui.drag = null; host.act('set_channel_volume', { channel: c.name, percent: Math.round(v * 100) }); },
      });
      // insert routing box
      p.rrect(x0 + 66, y + 6, 30, 20, 2, '#1d2225', '#4a555b');
      p.text(c.insert ? String(c.insert) : '--', x0 + 81, y + 16, { size: 11, color: c.insert ? '#f0b85a' : '#7c898f', align: 'center', family: 'Consolas, monospace' });
      p.hit(x0 + 66, y + 6, 30, 20, { cursor: 'pointer', down: (pt) => host.openMenu(pt.x, pt.y, [{ label: '-- (Master)', value: 0, checked: !c.insert }, ...Array.from({ length: 8 }, (_, i) => ({ label: 'Insert ' + (i + 1), value: i + 1, checked: c.insert === i + 1 }))], v => host.act('route_channel', { channel: c.name, insert: v }), 150) });
      // name button
      const color = INSTRUMENTS[c.inst]?.color || '#888';
      p.rrect(x0 + 104, y + 3, 150, 26, 3, sel ? '#56666e' : '#465359');
      p.rect(x0 + 104, y + 3, 4, 26, color);
      p.text(c.name, x0 + 116, y + 16, { size: 12, color: '#eef3f5', max: 132 });
      p.hit(x0 + 104, y + 3, 150, 26, { cursor: 'pointer', down: () => { host.act('select_channel', { channel: c.name }); preview(c, 60); }, dbl: () => { host.act('select_channel', { channel: c.name }); host.act('open_view', { view: 'Piano roll' }); } });
      // piano roll button
      p.button(x0 + 260, y + 4, 28, 24, '♫', () => { host.act('select_channel', { channel: c.name }); host.act('open_view', { view: 'Piano roll' }); }, { theme: TB, size: 12 });
      if (isSynth(c) || (cur.notes[c.id]?.length)) {
        // mini piano-roll preview
        const notes = cur.notes[c.id] || [];
        const bars = patternBars(cur);
        const gw = 16 * stepW;
        p.rrect(stepX, y + 2, gw, 28, 3, '#1f3a2a', '#2f5a3f');
        if (!notes.length) p.text('Empty — open the piano roll (♫) to add notes', stepX + 10, y + 16, { size: 11, color: '#7fa58a' });
        if (notes.length) {
          const lo = Math.min(...notes.map(n => n.pitch)), hi = Math.max(...notes.map(n => n.pitch));
          for (const n of notes) {
            const nx = stepX + (n.start / (16 * bars)) * gw, nw = Math.max(2, n.len / (16 * bars) * gw - 1);
            const ny = y + 24 - (hi === lo ? 10 : (n.pitch - lo) / (hi - lo) * 18);
            p.rect(nx, ny - 2, nw, 4, '#8be06a');
          }
        }
        p.hit(stepX, y + 2, gw, 28, { cursor: 'pointer', down: () => { host.act('select_channel', { channel: c.name }); host.act('open_view', { view: 'Piano roll' }); } });
      } else {
        const list = cur.steps[c.id] || [];
        for (let s = 0; s < 16; s++) {
          const on = list.includes(s);
          const sx = stepX + s * stepW;
          const group = Math.floor(s / 4) % 2;
          const playing = Math.floor(playhead()) % 16 === s && ui.playing && state.mode === 'pattern';
          p.rrect(sx + 2, y + 3, stepW - 4, 26, 3, on ? (playing ? '#ffe08a' : '#e0a03c') : group ? '#4a5257' : '#3d4549', playing ? '#fff' : null);
          if (on) p.rect(sx + 6, y + 7, stepW - 12, 3, '#ffd27a');
          p.hit(sx + 2, y + 3, stepW - 4, 26, { cursor: 'pointer', down: () => { host.act('toggle_step', { channel: c.name, step: s + 1 }); if (list.includes(s) || (pat().steps[c.id] || []).includes(s)) preview(c, 60); } });
        }
      }
      y += 40;
    }
    p.button(x0 + 104, y + 4, 150, 26, '+  Add channel', (pt) => host.openMenu(pt.x, pt.y, Object.keys(INSTRUMENTS).map(k => ({ label: k })), v => host.act('add_channel', { instrument: v })), { theme: TB, size: 11 });
    p.text('Step numbers', stepX, y + 18, { size: 10, color: '#6f7f86' });
    for (let s = 0; s < 16; s += 4) p.text(String(s + 1), stepX + s * stepW + stepW / 2, y + 34, { size: 10, color: '#8d989e', align: 'center' });
  }

  function drawKnob(p, cx, cy, v) {
    p.circle(cx, cy, 9, '#1d2225', '#56636a');
    const a = Math.PI * 0.75 + v * Math.PI * 1.5;
    p.line(cx, cy, cx + Math.cos(a) * 8, cy + Math.sin(a) * 8, '#e3e9ec', 2);
  }

  function drawRoll(p, x0, y0) {
    const c = state.channels.find(c => c.id === state.selChannel) || state.channels[0];
    const cur = pat();
    const w = W - x0, h = H - y0;
    windowFrame(p, x0, y0, w, h, `Piano roll  —  ${c.name}  (${cur.name})`);
    const keysW = 54, gx = x0 + keysW, gy = y0 + 26, velH = 80, gh = h - 26 - velH - 4, gw = w - keysW;
    const rowH = 13, visible = Math.floor(gh / rowH);
    const top = state.rollScroll + Math.floor(visible / 2);
    const stepW = gw / 64;
    const pitchAt = y => top - Math.floor((y - gy) / rowH);
    const notes = cur.notes[c.id] || [];
    p.pushClip(x0, gy, w, gh);
    for (let i = 0; i <= visible; i++) {
      const pitch = top - i, y = gy + i * rowH;
      const black = [1, 3, 6, 8, 10].includes(pitch % 12);
      p.rect(gx, y, gw, rowH, black ? '#2a3236' : '#313a3f');
      p.line(gx, y + rowH - 0.5, gx + gw, y + rowH - 0.5, pitch % 12 === 0 ? '#4d5a61' : '#2a3236');
      p.rect(x0, y, keysW, rowH, black ? '#1d2225' : '#e8ecee');
      if (pitch % 12 === 0 || !black) p.text(pitch % 12 === 0 ? noteName(pitch) : '', x0 + keysW - 6, y + rowH / 2, { size: 9, color: '#56636a', align: 'right' });
      p.line(x0, y + rowH - 0.5, x0 + keysW, y + rowH - 0.5, '#9aa6ac');
      const pp = pitch;
      p.hit(x0, y, keysW, rowH, { cursor: 'pointer', down: () => preview(c, pp) });
    }
    for (let s = 0; s <= 64; s++) {
      const x = gx + s * stepW;
      p.line(x + 0.5, gy, x + 0.5, gy + gh, s % 16 === 0 ? '#6b7a82' : s % 4 === 0 ? '#45525a' : '#353f44');
      if (s % 16 === 0 && s < 64) p.text('Bar ' + (s / 16 + 1), x + 4, gy + 9, { size: 9, color: '#9fb0b8' });
    }
    const ph = playhead();
    // grid interaction (below notes)
    p.hit(gx, gy, gw, gh, {
      cursor: 'crosshair',
      down: (pt) => {
        const pitch = pitchAt(pt.y), start = Math.floor((pt.x - gx) / stepW);
        host.act('add_note', { channel: c.name, pitch: noteName(pitch), start: start + 1, length: state.noteLen });
        preview(c, pitch);
      },
      wheel: (pt, e) => { state.rollScroll = clamp(state.rollScroll - Math.sign(e.deltaY) * 3, 30, 90); },
    });
    for (const n of notes) {
      const nx = gx + n.start * stepW, ny = gy + (top - n.pitch) * rowH, nw = n.len * stepW;
      const drag = ui.drag?.kind === 'note' && ui.drag.n === n ? ui.drag : null;
      const dx = drag ? drag.dStart * stepW : 0, dy = drag ? -drag.dPitch * rowH : 0, dw = drag ? drag.dLen * stepW : 0;
      const shade = 0.45 + 0.55 * n.vel / 127;
      p.rrect(nx + dx + 1, ny + dy + 1, Math.max(4, nw + dw - 2), rowH - 2, 2, `rgba(139,224,106,${shade})`, '#cfffbf');
      if (nw > 26) p.text(noteName(n.pitch), nx + dx + 4, ny + dy + rowH / 2, { size: 8, color: '#163018' });
      p.hit(nx, ny, Math.max(6, nw - 6), rowH, {
        cursor: 'move',
        down: (pt) => { ui.drag = { kind: 'note', n, mode: 'move', x0: pt.x, y0: pt.y, dStart: 0, dPitch: 0, dLen: 0 }; preview(c, n.pitch); },
        move: (pt) => { const d = ui.drag; if (d) { d.dStart = Math.round((pt.x - d.x0) / stepW); d.dPitch = -Math.round((pt.y - d.y0) / rowH); } },
        up: () => { const d = ui.drag; ui.drag = null; if (d && (d.dStart || d.dPitch)) host.act('edit_note', { channel: c.name, pitch: noteName(n.pitch), start: n.start + 1, new_start: n.start + d.dStart + 1, new_pitch: noteName(n.pitch + d.dPitch) }); },
        right: () => host.act('delete_note', { channel: c.name, pitch: noteName(n.pitch), start: n.start + 1 }),
      });
      p.hit(nx + Math.max(6, nw - 6), ny, 8, rowH, {
        cursor: 'ew-resize',
        down: (pt) => { ui.drag = { kind: 'note', n, mode: 'len', x0: pt.x, dStart: 0, dPitch: 0, dLen: 0 }; },
        move: (pt) => { const d = ui.drag; if (d) d.dLen = Math.max(1 - n.len, Math.round((pt.x - d.x0) / stepW)); },
        up: () => { const d = ui.drag; ui.drag = null; if (d?.dLen) host.act('edit_note', { channel: c.name, pitch: noteName(n.pitch), start: n.start + 1, length: n.len + d.dLen }); },
        right: () => host.act('delete_note', { channel: c.name, pitch: noteName(n.pitch), start: n.start + 1 }),
      });
    }
    if (ph >= 0 && state.mode === 'pattern') { const x = gx + (ph % (16 * patternBars(cur))) * stepW; p.line(x, gy, x, gy + gh, '#f5c451', 1.5); }
    p.popClip();
    // velocity lane
    const vy = gy + gh + 4;
    p.rect(x0, vy, w, velH, '#1f2427');
    p.text('Velocity', x0 + 8, vy + 12, { size: 10, color: '#9fb0b8' });
    for (const n of notes) {
      const x = gx + n.start * stepW;
      const bh = (velH - 18) * n.vel / 127;
      p.line(x + 3, vy + velH - 4, x + 3, vy + velH - 4 - bh, '#8be06a', 2);
      p.circle(x + 3, vy + velH - 4 - bh, 3.5, '#8be06a');
      p.hit(x - 3, vy + 14, 12, velH - 16, {
        cursor: 'ns-resize',
        down: (pt) => { ui.drag = { kind: 'vel', n, v: n.vel }; ui.drag.v = clamp(Math.round((vy + velH - 4 - pt.y) / (velH - 18) * 127), 1, 127); n.__v = ui.drag.v; },
        move: (pt) => { if (ui.drag?.kind === 'vel') ui.drag.v = clamp(Math.round((vy + velH - 4 - pt.y) / (velH - 18) * 127), 1, 127); },
        up: () => { const d = ui.drag; ui.drag = null; delete n.__v; if (d && d.v !== n.vel) host.act('edit_note', { channel: c.name, pitch: noteName(n.pitch), start: n.start + 1, velocity: d.v }); },
      });
      if (ui.drag?.kind === 'vel' && ui.drag.n === n) p.text(String(ui.drag.v), x + 8, vy + 20, { size: 10, color: '#f5c451' });
    }
    p.text(`Note length: ${state.noteLen} steps  ·  click grid to add · drag to move · drag right edge to resize · right-click to delete`, x0 + w - 10, vy + 12, { size: 10, color: '#7c898f', align: 'right' });
    p.button(x0 + w - 220, vy + velH - 26, 60, 20, '1/16', () => { state.noteLen = 1; }, { theme: TB, size: 10, active: state.noteLen === 1 });
    p.button(x0 + w - 156, vy + velH - 26, 60, 20, '1/8', () => { state.noteLen = 2; }, { theme: TB, size: 10, active: state.noteLen === 2 });
    p.button(x0 + w - 92, vy + velH - 26, 60, 20, '1/4', () => { state.noteLen = 4; }, { theme: TB, size: 10, active: state.noteLen === 4 });
  }

  function drawPlaylist(p, x0, y0) {
    const w = W - x0, h = H - y0;
    windowFrame(p, x0, y0, w, h, 'Playlist  —  Arrangement');
    const listW = 130, lanesX = x0 + listW, headW = 90, gx = lanesX + headW, gy = y0 + 46, trackH = 52, bars = 32;
    const barW = (W - gx - 4) / bars;
    // pattern picker
    p.rect(x0, y0 + 26, listW, h - 26, '#2a3135');
    p.text('PATTERNS', x0 + 10, y0 + 40, { size: 10, color: '#9fb0b8', weight: 700 });
    state.patterns.forEach((q, i) => {
      const y = y0 + 52 + i * 28;
      const active = q.id === state.current;
      p.rrect(x0 + 8, y, listW - 16, 24, 3, active ? '#5f8f4f' : '#3b4449');
      p.text(q.name, x0 + 16, y + 12, { size: 11, color: '#eef3f5', max: listW - 30 });
      p.hit(x0 + 8, y, listW - 16, 24, { cursor: 'pointer', down: () => host.act('select_pattern', { pattern: q.id }) });
    });
    // ruler
    p.rect(gx, y0 + 26, W - gx, 20, '#353d42');
    for (let b = 0; b < bars; b++) {
      p.text(String(b + 1), gx + b * barW + 4, y0 + 36, { size: 9, color: '#c6d0d4' });
    }
    for (let t = 0; t < 8; t++) {
      const y = gy + t * trackH;
      p.rect(lanesX, y, headW, trackH - 1, '#3b4449');
      p.text('Track ' + (t + 1), lanesX + 10, y + trackH / 2, { size: 11, color: '#d9e2e6' });
      for (let b = 0; b < bars; b++) {
        const x = gx + b * barW;
        p.rect(x, y, barW, trackH - 1, Math.floor(b / 4) % 2 ? '#323a3e' : '#2d3438');
        p.line(x + 0.5, y, x + 0.5, y + trackH, b % 4 === 0 ? '#4d5a61' : '#384246');
      }
      p.line(lanesX, y + trackH - 0.5, W, y + trackH - 0.5, '#20262a');
      const tt = t;
      p.hit(gx, y, W - gx, trackH, {
        cursor: 'copy',
        down: (pt) => { const b = Math.floor((pt.x - gx) / barW); host.act('place_clip', { pattern: state.current, track: tt + 1, bar: b + 1 }); },
      });
    }
    for (const clip of state.clips) {
      const q = patByRef(clip.pattern);
      const drag = ui.drag?.kind === 'clip' && ui.drag.clip === clip ? ui.drag : null;
      const x = gx + (clip.bar + (drag?.db || 0)) * barW, y = gy + (clip.track + (drag?.dt || 0)) * trackH;
      const col = ['#5f8f4f', '#7b5f9f', '#4f7f9f', '#9f7f4f', '#9f4f6f'][(q.id - 1) % 5];
      p.rrect(x + 1, y + 2, clip.len * barW - 2, trackH - 5, 3, col, '#ffffff40');
      p.text(q.name, x + 6, y + 12, { size: 10, color: '#fff', max: clip.len * barW - 10, weight: 600 });
      // tiny content preview
      const hits = Object.values(q.steps).flat().length + Object.values(q.notes).flat().length;
      for (let k = 0; k < Math.min(24, hits); k++) p.rect(x + 6 + (k * 7) % (clip.len * barW - 12), y + 24 + (k * 5) % 18, 3, 3, '#ffffffaa');
      p.hit(x + 1, y + 2, clip.len * barW - 2, trackH - 5, {
        cursor: 'grab',
        down: (pt) => { ui.drag = { kind: 'clip', clip, x0: pt.x, y0: pt.y, db: 0, dt: 0 }; },
        move: (pt) => { const d = ui.drag; if (d) { d.db = Math.round((pt.x - d.x0) / barW); d.dt = Math.round((pt.y - d.y0) / trackH); } },
        up: () => { const d = ui.drag; ui.drag = null; if (d && (d.db || d.dt)) host.act('move_clip', { track: clip.track + 1, bar: clip.bar + 1, to_track: clip.track + d.dt + 1, to_bar: clip.bar + d.db + 1 }); },
        right: () => host.act('delete_clip', { track: clip.track + 1, bar: clip.bar + 1 }),
      });
    }
    const ph = playhead();
    if (ph >= 0 && state.mode === 'song') { const x = gx + ph / 16 * barW; p.line(x, y0 + 26, x, gy + 8 * trackH, '#f5c451', 1.5); }
    p.text('Click a lane to paint the selected pattern · drag clips to move · right-click to delete · press SONG then ▶ to hear the arrangement', x0 + w - 10, H - 12, { size: 10, color: '#7c898f', align: 'right' });
  }

  function drawMixer(p, x0, y0) {
    const w = W - x0, h = H - y0;
    windowFrame(p, x0, y0, w, h, 'Mixer  —  ' + state.inserts[state.selInsert].name);
    const stripW = 72, sx0 = x0 + 10, sy = y0 + 36, sh = h - 50;
    state.inserts.forEach((ins, i) => {
      const x = sx0 + i * (stripW + 4);
      const sel = state.selInsert === i;
      p.rrect(x, sy, stripW, sh, 3, sel ? '#3f4a50' : '#30383c', sel ? '#8be06a' : null);
      p.text(i === 0 ? 'M' : String(i), x + stripW / 2, sy + 12, { size: 10, color: '#9fb0b8', align: 'center' });
      p.text(ins.name, x + stripW / 2, sy + 28, { size: 10, color: '#e3e9ec', align: 'center', max: stripW - 6 });
      const routed = state.channels.filter(c => c.insert === i && i > 0).map(c => c.name);
      if (routed.length) p.text('← ' + routed.join(', '), x + stripW / 2, sy + 42, { size: 8, color: '#f0b85a', align: 'center', max: stripW - 4 });
      // fx indicators
      ins.fx.slice(0, 3).forEach((f, k) => p.rect(x + 8 + k * 20, sy + 52, 16, 5, /Reeverb/.test(f.name) ? '#5fb3c9' : /Delay/.test(f.name) ? '#c95fa0' : '#c9c06a'));
      // meter + fader
      const fy = sy + 70, fh = sh - 120;
      const lvl = audio?.levels?.[i] || 0;
      p.rect(x + 12, fy, 8, fh, '#1d2225');
      p.rect(x + 12, fy + fh * (1 - Math.min(1, lvl * 1.4)), 8, fh * Math.min(1, lvl * 1.4), lvl > 0.7 ? '#e05a4f' : '#8be06a');
      p.rect(x + 44, fy, 4, fh, '#1d2225');
      const zero = fy + fh * (1 - DB0);
      p.line(x + 36, zero, x + 56, zero, '#6f7f86');
      const vol = ui.drag?.kind === 'fader' && ui.drag.i === i ? ui.drag.v : ins.vol;
      const ky = fy + fh * (1 - vol);
      p.rrect(x + 34, ky - 8, 24, 16, 2, '#c6d0d4', '#ffffff');
      p.line(x + 36, ky, x + 56, ky, '#1d2225');
      p.text(fmtDb(vol), x + stripW / 2, sy + sh - 34, { size: 9, color: '#c6d0d4', align: 'center' });
      p.hit(x + 28, fy - 8, 36, fh + 16, {
        cursor: 'ns-resize',
        down: (pt) => { ui.drag = { kind: 'fader', i, v: clamp(1 - (pt.y - fy) / fh, 0, 1) }; host.act('select_insert', { insert: i }); },
        move: (pt) => { if (ui.drag?.kind === 'fader') ui.drag.v = clamp(1 - (pt.y - fy) / fh, 0, 1); },
        up: () => { const d = ui.drag; ui.drag = null; if (d) host.act('set_insert_volume', { insert: i, level: Math.round(d.v * 1000) / 1000 }); },
      });
      p.hit(x, sy, stripW, 64, { cursor: 'pointer', down: () => host.act('select_insert', { insert: i }) });
    });
    // effect slots panel
    const px = sx0 + 9 * (stripW + 4) + 8, pw = W - px - 10;
    const ins = state.inserts[state.selInsert];
    p.rrect(px, sy, pw, sh, 3, '#30383c');
    p.text(ins.name + ' — effect slots', px + 10, sy + 16, { size: 11, color: '#e3e9ec', weight: 600, max: pw - 20 });
    for (let k = 0; k < 8; k++) {
      const y = sy + 32 + k * 30;
      const f = ins.fx[k];
      p.rrect(px + 8, y, pw - 16, 26, 2, f ? '#4a565c' : '#262c30', '#4a555b');
      p.text(f ? f.name : `Slot ${k + 1}  (click to add)`, px + 16, y + 13, { size: 11, color: f ? '#eef3f5' : '#6f7f86', max: pw - 32 });
      if (f) p.hit(px + 8, y, pw - 16, 26, { cursor: 'pointer', right: () => host.act('remove_effect', { insert: state.selInsert, effect: f.name }), down: (pt) => host.openMenu(pt.x, pt.y, [{ label: 'Remove ' + f.name, value: 'rm' }], () => host.act('remove_effect', { insert: state.selInsert, effect: f.name })) });
      else if (k === ins.fx.length) p.hit(px + 8, y, pw - 16, 26, { cursor: 'pointer', down: (pt) => host.openMenu(pt.x - 60, pt.y, EFFECTS.map(e => ({ label: e })), v => host.act('add_effect', { insert: state.selInsert, effect: v }), 200) });
    }
    p.text('Route channels from the Channel rack (number box next to each channel).', px + 8, sy + sh - 30, { size: 10, color: '#7c898f', max: pw - 16 });
    p.text('Drag faders to balance levels; 0 dB is the marked line.', px + 8, sy + sh - 14, { size: 10, color: '#7c898f', max: pw - 16 });
  }

  // ------------------------------------------------------------- keyboard
  function onKey(e) {
    if (e.key === ' ') { host.act('play', { on: !ui.playing }); return true; }
    const map = { F5: 'Playlist', F6: 'Channel rack', F7: 'Piano roll', F9: 'Mixer' };
    if (map[e.key]) { host.act('open_view', { view: map[e.key] }); return true; }
    return false;
  }

  // ------------------------------------------------------------- describe
  function describe() {
    const lines = [`FL Studio project "${task.book || task.title}". Open window: ${state.view}. Mode: ${state.mode.toUpperCase()}. Tempo ${state.tempo} BPM. Current pattern: ${pat().name}. Patterns: ${state.patterns.map(p => p.name).join(', ')}.`];
    lines.push('Channel rack (current pattern):');
    for (const c of state.channels) {
      const steps = (pat().steps[c.id] || []).map(s => s + 1);
      const notes = pat().notes[c.id] || [];
      lines.push(`  ${c.name}${c.id === state.selChannel ? ' [selected]' : ''}: routed to ${c.insert ? 'Insert ' + c.insert : 'Master'}; ` + (isSynth(c) || notes.length ? `${notes.length} piano-roll notes${notes.length ? ' [' + notes.map(n => `${noteName(n.pitch)}@${n.start + 1} len${n.len} vel${n.vel}`).join(', ') + ']' : ''}` : `steps on: ${steps.length ? steps.join(',') : 'none'}`));
    }
    if (state.clips.length) lines.push('Playlist clips: ' + state.clips.map(c => `${patByRef(c.pattern).name} on track ${c.track + 1} bars ${c.bar + 1}-${c.bar + c.len}`).join('; '));
    else lines.push('Playlist: empty.');
    const mix = state.inserts.map((ins, i) => ({ ins, i })).filter(({ ins, i }) => ins.fx.length || Math.abs(ins.vol - DB0) > 0.005 || state.channels.some(c => c.insert === i && i));
    if (mix.length) lines.push('Mixer: ' + mix.map(({ ins, i }) => `${i ? 'Insert ' + i : 'Master'} "${ins.name}" ${fmtDb(ins.vol)}${ins.fx.length ? ' fx=[' + ins.fx.map(f => f.name).join(', ') + ']' : ''}`).join('; '));
    return lines.join('\n');
  }

  return {
    kind: 'daw',
    state,
    ui,
    actions,
    render,
    onKey,
    describe,
    animating: () => ui.playing,
    dispose() { stopPlayback(); audio?.ac.close?.(); audio = null; },
    afterChange() { if (ui.playing && audio) buildMixer(); },
    afterRestore() { ui.drag = null; },
    q: { pattern: patByRef, patternBars, channel: (r) => { try { return chan(r); } catch { return null; } }, isSynth, DB0, faderToDb },
  };
}

const TB = { bg: '#454e53', hover: '#525c62', active: '#6b8f5a', activeText: '#fff', text: '#e3e9ec', disabled: '#6f7f86', border: '#2a3135' };
