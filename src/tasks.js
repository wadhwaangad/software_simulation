// Task catalog. Each task seeds a simulated application (`setup`) and grades
// the learner's work with `checks` that inspect real application state — the
// note grid, clips and mixer of the DAW; the layer stack, masks, adjustments
// and document of the photo editor — never which buttons were pressed.
//
// The first FL Studio tasks follow Appendix C of DigitalCoach; instructions are
// paraphrased and checks are this project's own. The rest widen the catalog
// across task types (`kind`): many start from an existing project that has to
// be fixed, changed, cleaned up or prepared for delivery rather than built from
// scratch.

import { IMAGES, ellipsePoly } from './apps/raster-art.js';

// Task types. Every task has one; the UI shows it and runs can be scoped to it.
export const KINDS = {
  build: { label: 'Build', blurb: 'Create something new from a specification.' },
  modify: { label: 'Modify', blurb: 'Change existing work to meet a new requirement.' },
  fix: { label: 'Fix', blurb: 'Find and repair the mistakes in a broken file.' },
  cleanup: { label: 'Clean up', blurb: 'Tidy and organize a messy project.' },
  present: { label: 'Deliver', blurb: 'Prepare finished work for release or an audience.' },
};

const rows = (r0, r1) => Array.from({ length: r1 - r0 + 1 }, (_, i) => r0 + i);

// ------------------------------------------------------------ DAW helpers
const chans = app => app.state.channels;
const chanByInst = (app, inst) => chans(app).filter(c => c.inst === inst);
const stepsOf = (p, c) => (c ? p.steps[c.id] || [] : []);
const notesOf = (p, c) => (c ? p.notes[c.id] || [] : []);
const drumCount = (app, p, names) => Math.max(0, ...names.flatMap(n => chanByInst(app, n)).map(c => stepsOf(p, c).length));
const C_MINOR = new Set([0, 2, 3, 5, 7, 8, 10]);
const C_MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);
const stepSet = (app, p, name) => new Set(stepsOf(p, chans(app).find(c => c.name === name)));
const sameSet = (a, b) => a.size === b.length && b.every(x => a.has(x));
const patByName = (app, name) => app.state.patterns.find(p => p.name.toLowerCase() === name.toLowerCase());
const dbOf = (app, v) => app.q.faderToDb(v);
const N = (pitch, start, len, vel = 100) => ({ pitch, start, len, vel });
const unionSteps = (app, p, insts) => new Set(insts.flatMap(i => chanByInst(app, i)).flatMap(c => stepsOf(p, c)));
const insertOf = (app, c) => (c && c.insert ? app.state.inserts[c.insert] : null);

// ------------------------------------------------------ photo editor helpers
const PL = (app, name) => app.q.layer(name);
const stack = app => app.state.layers;
const above = (app, a, b) => !!a && !!b && app.q.idx(a) > app.q.idx(b);
const textLayers = app => stack(app).filter(l => l.type === 'text');
const textCenter = (app, l) => { const b = app.q.box(l); return [b.x + b.w / 2, b.y + b.h / 2]; };
// Grid of document points at least `margin` px from the polygon's edge,
// split into inside and outside. Graders compare a mask against a region on
// these points, so a mask passes if it follows the region with a soft edge.
function regionSamples(app, poly, margin = 14, step = 22) {
  const { w, h } = app.state.doc;
  const inside = [], outside = [];
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) {
    if (app.q.edgeDist(poly, x, y) <= margin) continue;
    (app.q.inPoly(poly, x, y) ? inside : outside).push([x, y]);
  }
  return { inside, outside };
}
function maskFollows(app, layer, poly, { margin = 14, need = 0.985 } = {}) {
  if (!layer?.mask || !poly) return false;
  const { inside, outside } = regionSamples(app, poly, margin);
  const okIn = inside.filter(([x, y]) => app.q.maskAt(layer.mask, x, y) >= 0.75).length;
  const okOut = outside.filter(([x, y]) => app.q.maskAt(layer.mask, x, y) <= 0.25).length;
  return inside.length > 0 && okIn / inside.length >= need && okOut / Math.max(1, outside.length) >= need;
}
const inBox = (app, l, margin) => { const b = app.q.polyBox(app.q.corners(app.q.box(l))); const { w, h } = app.state.doc; return b.x >= margin - 0.5 && b.y >= margin - 0.5 && b.x + b.w <= w - margin + 0.5 && b.y + b.h <= h - margin + 0.5; };
const adjs = (app, type) => stack(app).filter(l => l.type === 'adjust' && l.visible && (!type || l.adj === type));
const hueDist = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
const wrapHue = h => ((h % 360) + 540) % 360 - 180;
const DEFAULT_NAME = /^(layer \d+( copy( \d+)?)?|rectangle \d+|ellipse \d+|text \d+|color fill \d+|group \d+|layer)$/i;
const covers = (app, poly, box, pad = 2) => [[box.x - pad, box.y - pad], [box.x + box.w + pad, box.y - pad], [box.x + box.w + pad, box.y + box.h + pad], [box.x - pad, box.y + box.h + pad], [box.x + box.w / 2, box.y + box.h / 2]].every(([x, y]) => app.q.inPoly(poly, x, y));
const distractionBox = (app, l, name) => {
  const d = app.q.native(l).distractions.find(x => x.name === name).box;
  const [x0, y0] = app.q.imgToDoc(l, d.u, d.v), [x1, y1] = app.q.imgToDoc(l, d.u + d.w, d.v + d.h);
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
};

export const TASKS = [
  // ============================================================ FL Studio
  {
    id: 'fl-beat', kind: 'build', app: 'FL Studio', title: 'Beat', book: 'First Beat',
    goal: 'Program a drum beat in the Channel rack (at least four kicks, a clap or snare backbeat, and four or more hi-hats), add a Bass synth from the Browser and write a bass line of at least four notes in its Piano roll, then arrange the pattern in the Playlist so the beat and bass play for at least four bars.',
    setup: { channels: ['Kick', 'Clap', 'Hat', 'Snare'], patterns: [{ name: 'Pattern 1' }], view: 'Channel rack' },
    checks: [
      { label: 'Drum beat: kicks, backbeat and hats', test: app => app.state.patterns.some(p => {
        const backbeat = chans(app).filter(c => c.inst === 'Clap' || c.inst === 'Snare');
        // Beats two and four are zero-based steps 4 and 12 in the channel rack.
        return [4, 12].every(step => backbeat.some(c => stepsOf(p, c).includes(step)))
          && drumCount(app, p, ['Kick']) >= 4 && drumCount(app, p, ['Hat', 'Open hat']) >= 4;
      }) },
      { label: 'Bass line of four or more notes', test: app => app.state.patterns.some(p => chanByInst(app, 'Bass synth').some(c => notesOf(p, c).length >= 4)) },
      { label: 'Beat and bass arranged for 4+ bars', test: app => {
        const bars = kind => {
          const s = new Set();
          for (const clip of app.state.clips) {
            const p = app.q.pattern(clip.pattern);
            const ok = kind === 'drums' ? drumCount(app, p, ['Kick']) >= 1 : chanByInst(app, 'Bass synth').some(c => notesOf(p, c).length);
            if (ok) for (let b = clip.bar; b < clip.bar + clip.len; b++) s.add(b);
          }
          return s;
        };
        const d = bars('drums'), b = bars('bass');
        return [...d].filter(x => b.has(x)).length >= 4;
      } },
    ],
  },
  {
    id: 'fl-melody', kind: 'build', app: 'FL Studio', title: 'Melody', book: 'Melody Sketch',
    goal: 'Write a melody for the Lead synth in the Piano roll: at least eight notes using four or more different pitches, with at least two different note lengths and three or more different velocities for dynamics. Then place the pattern in the Playlist.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth'],
      patterns: [{ name: 'Pattern 1', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] } }],
      view: 'Channel rack',
    },
    checks: [
      { label: 'Eight or more lead notes, four or more pitches', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => notesOf(p, c).length >= 8 && new Set(notesOf(p, c).map(n => n.pitch)).size >= 4)) },
      { label: 'Two or more note lengths', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => new Set(notesOf(p, c).map(n => n.len)).size >= 2)) },
      { label: 'Three or more velocities (dynamics)', test: app => app.state.patterns.some(p => chanByInst(app, 'Lead synth').some(c => new Set(notesOf(p, c).map(n => n.vel)).size >= 3)) },
      { label: 'Melody placed in the Playlist', test: app => app.state.clips.some(cl => chanByInst(app, 'Lead synth').some(c => notesOf(app.q.pattern(cl.pattern), c).length >= 1)) },
    ],
  },
  {
    id: 'fl-song', kind: 'build', app: 'FL Studio', title: 'Song Track', book: 'Song Arrangement',
    goal: 'Arrange the Beat, Bass and Melody patterns into a song in the Playlist: use all three patterns, give each pattern its own track, make the song at least 16 bars long, and start with fewer parts than the busiest section so the song builds up.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Bass', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 6, len: 2, vel: 90 }, { pitch: 39, start: 8, len: 3, vel: 100 }, { pitch: 41, start: 12, len: 4, vel: 95 }] } },
        { name: 'Melody', notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 75, start: 2, len: 2, vel: 90 }, { pitch: 79, start: 4, len: 4, vel: 110 }, { pitch: 77, start: 8, len: 2, vel: 85 }, { pitch: 75, start: 10, len: 2, vel: 80 }, { pitch: 72, start: 12, len: 4, vel: 100 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }],
      view: 'Playlist',
    },
    checks: [
      { label: 'All three patterns are used', test: app => new Set(app.state.clips.map(c => c.pattern)).size >= 3 },
      { label: 'Song is at least 16 bars long', test: app => Math.max(0, ...app.state.clips.map(c => c.bar + c.len)) >= 16 },
      { label: 'Each pattern has its own track', test: app => {
        const byTrack = new Map();
        for (const c of app.state.clips) { if (!byTrack.has(c.track)) byTrack.set(c.track, new Set()); byTrack.get(c.track).add(c.pattern); }
        const pats = [...byTrack.values()];
        return pats.length >= 3 && pats.every(s => s.size === 1) && new Set(pats.map(s => [...s][0])).size === pats.length;
      } },
      { label: 'Intro builds up to a fuller section', test: app => {
        const end = Math.max(0, ...app.state.clips.map(c => c.bar + c.len));
        const active = b => new Set(app.state.clips.filter(c => b >= c.bar && b < c.bar + c.len).map(c => c.pattern)).size;
        const counts = Array.from({ length: end }, (_, b) => active(b));
        return end > 0 && counts[0] >= 1 && counts[0] < Math.max(...counts);
      } },
    ],
  },
  {
    id: 'fl-mixer', kind: 'modify', app: 'FL Studio', title: 'Mixer', book: 'Mixdown',
    goal: 'Mix the song: route at least four channels to their own Mixer inserts, put Fruity Reeverb 2 and Fruity Delay 3 on inserts that have instruments routed to them, and balance the levels by moving at least two insert faders (keep every fader at +3 dB or below).',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Music', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 4, vel: 100 }, { pitch: 39, start: 8, len: 4, vel: 100 }], 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 76, start: 4, len: 2, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }, { pattern: 1, track: 0, bar: 1, len: 1 }, { pattern: 1, track: 0, bar: 2, len: 1 }, { pattern: 1, track: 0, bar: 3, len: 1 }, { pattern: 2, track: 1, bar: 0, len: 1 }, { pattern: 2, track: 1, bar: 2, len: 1 }],
      mode: 'song',
      view: 'Mixer',
    },
    checks: [
      { label: 'Four or more channels on their own inserts', test: app => {
        const routed = chans(app).filter(c => c.insert > 0);
        const counts = {};
        routed.forEach(c => { counts[c.insert] = (counts[c.insert] || 0) + 1; });
        return routed.filter(c => counts[c.insert] === 1).length >= 4;
      } },
      { label: 'Reverb on a routed insert', test: app => app.state.inserts.some((ins, i) => i > 0 && ins.fx.some(f => /Reeverb/.test(f.name)) && chans(app).some(c => c.insert === i)) },
      { label: 'Delay on a routed insert', test: app => app.state.inserts.some((ins, i) => i > 0 && ins.fx.some(f => /Delay/.test(f.name)) && chans(app).some(c => c.insert === i)) },
      { label: 'Levels balanced (2+ faders moved, none above +3 dB)', test: app => {
        const db = v => app.q.faderToDb(v);
        const moved = app.state.inserts.filter((ins, i) => i > 0 && chans(app).some(c => c.insert === i) && Math.abs(db(ins.vol)) >= 1).length;
        return moved >= 2 && app.state.inserts.every(ins => db(ins.vol) <= 3.05);
      } },
    ],
  },
  {
    id: 'fl-fix-groove', kind: 'fix', app: 'FL Studio', title: 'Fix an Off-Beat Groove', book: 'House Groove',
    goal: 'This house groove sounds wrong. Fix the Groove pattern so the kick plays on every beat (steps 1, 5, 9 and 13) and nowhere else, and the snare plays only on beats 2 and 4 (steps 5 and 13). Leave the hi-hats as they are, then set the tempo to a house tempo between 120 and 128 BPM.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat'],
      patterns: [{ name: 'Groove', steps: { Kick: [2, 6, 10, 14], Snare: [0, 8], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } }],
      tempo: 90,
      view: 'Channel rack',
    },
    checks: [
      { label: 'Kick on every beat and nowhere else', test: app => sameSet(stepSet(app, patByName(app, 'Groove'), 'Kick'), [0, 4, 8, 12]) },
      { label: 'Snare only on beats 2 and 4; hats untouched', test: app => { const p = patByName(app, 'Groove'); return sameSet(stepSet(app, p, 'Snare'), [4, 12]) && sameSet(stepSet(app, p, 'Hat'), [0, 2, 4, 6, 8, 10, 12, 14]); } },
      { label: 'Tempo is 120–128 BPM', test: app => app.state.tempo >= 120 && app.state.tempo <= 128 },
    ],
  },
  {
    id: 'fl-fix-bassline', kind: 'fix', app: 'FL Studio', title: 'Find the Wrong Notes', book: 'Minor Bassline',
    goal: 'Two notes in this C minor bass line clash with the key (C minor uses C, D, E♭, F, G, A♭ and B♭). Find them in the Bass synth\'s Piano roll and move each one up or down a semitone to a note that is in the key, without changing the rhythm or any of the other notes.',
    setup: {
      channels: ['Kick', 'Hat', 'Bass synth'],
      patterns: [{
        name: 'Bassline',
        steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] },
        notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 4, len: 2, vel: 90 }, { pitch: 40, start: 6, len: 2, vel: 95 }, { pitch: 41, start: 8, len: 3, vel: 100 }, { pitch: 43, start: 12, len: 2, vel: 95 }, { pitch: 45, start: 14, len: 2, vel: 90 }] },
      }],
      view: 'Piano roll',
    },
    checks: (() => {
      const ORIG = [[36, 0, 3], [36, 4, 2], [40, 6, 2], [41, 8, 3], [43, 12, 2], [45, 14, 2]];
      const bass = app => notesOf(patByName(app, 'Bassline'), chanByInst(app, 'Bass synth')[0]);
      const fixedAt = (app, start, orig) => { const n = bass(app).filter(x => x.start === start); return n.length === 1 && C_MINOR.has(n[0].pitch % 12) && Math.abs(n[0].pitch - orig) === 1; };
      return [
        { label: 'The clash at step 7 is fixed', test: app => fixedAt(app, 6, 40) },
        { label: 'The clash at step 15 is fixed', test: app => fixedAt(app, 14, 45) },
        { label: 'Whole line in key; rhythm and other notes unchanged', test: app => {
          const b = bass(app);
          return b.length === ORIG.length && b.every(n => C_MINOR.has(n.pitch % 12)) && ORIG.every(([p, s, l]) => b.some(n => n.start === s && n.len === l && (Math.abs(n.pitch - p) <= 1) && (C_MINOR.has(p % 12) ? n.pitch === p : true)));
        } },
      ];
    })(),
  },
  {
    id: 'fl-transpose', kind: 'modify', app: 'FL Studio', title: 'Transpose and Re-Tempo a Hook', book: 'Vocal Hook',
    goal: 'The singer needs the hook in a higher key. Transpose every Lead synth note in the Hook pattern up a whole step (2 semitones) without changing the rhythm, slow the track down to 100 BPM, and make the last note an accent with a velocity of 120 or more.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth'],
      patterns: [{
        name: 'Hook',
        steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] },
        notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 76, start: 2, len: 2, vel: 95 }, { pitch: 79, start: 4, len: 4, vel: 105 }, { pitch: 76, start: 8, len: 2, vel: 90 }, { pitch: 74, start: 10, len: 2, vel: 90 }, { pitch: 72, start: 12, len: 4, vel: 100 }] },
      }],
      view: 'Piano roll',
    },
    checks: (() => {
      const ORIG = [[72, 0, 2], [76, 2, 2], [79, 4, 4], [76, 8, 2], [74, 10, 2], [72, 12, 4]];
      const lead = app => notesOf(patByName(app, 'Hook'), chanByInst(app, 'Lead synth')[0]);
      return [
        { label: 'Every note up a whole step, same rhythm', test: app => { const l = lead(app); return l.length === ORIG.length && ORIG.every(([p, s, len]) => l.some(n => n.start === s && n.len === len && n.pitch === p + 2)); } },
        { label: 'Tempo is 100 BPM', test: app => app.state.tempo === 100 },
        { label: 'Last note accented (velocity ≥ 120)', test: app => { const l = lead(app); const last = l.reduce((a, b) => (b.start > a.start ? b : a), l[0]); return !!last && last.start === 12 && last.vel >= 120; } },
      ];
    })(),
  },
  {
    id: 'fl-chords', kind: 'build', app: 'FL Studio', title: 'Chord Progression', book: 'Pop Chords',
    goal: 'Write the pop progression C – G – Am – F on a Piano. Add Piano from the Browser, then in its Piano roll place a three-note chord at the start of each beat (steps 1, 5, 9 and 13), each lasting exactly one beat (4 steps). Use the C major, G major, A minor and F major triads in that order. Then put the pattern in the Playlist.',
    setup: {
      channels: ['Kick', 'Hat'],
      patterns: [{ name: 'Chords', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] } }],
      view: 'Channel rack',
    },
    checks: (() => {
      const pianoNotes = (app, p) => chanByInst(app, 'Piano').flatMap(c => notesOf(p, c));
      const chordAt = (notes, s) => notes.filter(n => n.start === s);
      const best = (app, test) => app.state.patterns.some(p => test(pianoNotes(app, p)));
      const TRIADS = [[0, 4, 7], [7, 11, 2], [9, 0, 4], [5, 9, 0]];
      return [
        { label: 'Three-note chords on all four beats', test: app => best(app, n => [0, 4, 8, 12].every(s => chordAt(n, s).length >= 3)) },
        { label: 'Chords are C, G, Am and F in order', test: app => best(app, n => [0, 4, 8, 12].every((s, i) => { const pcs = new Set(chordAt(n, s).map(x => x.pitch % 12)); return sameSet(pcs, TRIADS[i]); })) },
        { label: 'Each chord lasts one beat', test: app => best(app, n => [0, 4, 8, 12].every(s => chordAt(n, s).length >= 3 && chordAt(n, s).every(x => x.len === 4))) },
        { label: 'Chords placed in the Playlist', test: app => app.state.clips.some(cl => pianoNotes(app, app.q.pattern(cl.pattern)).length >= 9) },
      ];
    })(),
  },
  {
    id: 'fl-fix-mix', kind: 'fix', app: 'FL Studio', title: 'Stop the Mix Clipping', book: 'Clipping Mix',
    goal: 'This mix is clipping: several insert faders and the Master are pushed all the way up. Pull every fader down to 0 dB or below without silencing any channel, remove the stray plugin from the insert that has nothing routed to it, and put a Fruity Limiter on the Master to catch peaks.',
    setup: {
      channels: [{ name: 'Kick', insert: 1 }, { name: 'Snare', insert: 2 }, { name: 'Hat', insert: 3 }, { name: 'Bass synth', insert: 4 }, { name: 'Lead synth', insert: 5 }],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } },
        { name: 'Music', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 4, vel: 100 }, { pitch: 39, start: 8, len: 4, vel: 100 }], 'Lead synth': [{ pitch: 72, start: 0, len: 2, vel: 100 }, { pitch: 75, start: 4, len: 2, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 1 }, { pattern: 1, track: 0, bar: 1, len: 1 }, { pattern: 2, track: 1, bar: 0, len: 1 }, { pattern: 2, track: 1, bar: 1, len: 1 }],
      inserts: [
        { index: 0, vol: 1 }, { index: 1, name: 'Kick', vol: 1 }, { index: 2, name: 'Snare', vol: 0.95 }, { index: 3, name: 'Hat', vol: 0.8 },
        { index: 4, name: 'Bass synth', vol: 1 }, { index: 5, name: 'Lead synth', vol: 0.9 }, { index: 7, fx: [{ name: 'Fruity Reeverb 2', mix: 0.35 }] },
      ],
      mode: 'song',
      view: 'Mixer',
    },
    checks: [
      { label: 'Every fader at 0 dB or below, none silenced', test: app => app.state.inserts.every(ins => dbOf(app, ins.vol) <= 0.05) && app.state.inserts.filter((ins, i) => i === 0 || chans(app).some(c => c.insert === i)).every(ins => dbOf(app, ins.vol) > -30) },
      { label: 'No plugins on empty inserts', test: app => app.state.inserts.every((ins, i) => i === 0 || !ins.fx.length || chans(app).some(c => c.insert === i)) },
      { label: 'Fruity Limiter on the Master', test: app => app.state.inserts[0].fx.some(f => /Limiter/.test(f.name)) },
    ],
  },
  {
    id: 'fl-breakdown', kind: 'modify', app: 'FL Studio', title: 'Add a Breakdown and a Fill', book: 'Loop to Song',
    goal: 'Turn this 8-bar loop into something with movement. Make a breakdown in bars 5 and 6 by removing the Drums and Bass clips there so only the Lead plays. Then create a new pattern called Fill with a snare roll (at least 8 snare hits) and place it on its own track at bar 8, replacing the Drums clip in that bar.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Drums', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [2, 6, 10, 14] } },
        { name: 'Bass', notes: { 'Bass synth': [{ pitch: 36, start: 0, len: 3, vel: 100 }, { pitch: 36, start: 6, len: 2, vel: 90 }, { pitch: 43, start: 8, len: 3, vel: 100 }, { pitch: 41, start: 12, len: 4, vel: 95 }] } },
        { name: 'Lead', notes: { 'Lead synth': [{ pitch: 72, start: 0, len: 4, vel: 100 }, { pitch: 75, start: 4, len: 4, vel: 90 }, { pitch: 79, start: 8, len: 4, vel: 105 }, { pitch: 77, start: 12, len: 4, vel: 90 }] } },
      ],
      clips: [0, 1, 2].flatMap(track => rows(0, 7).map(bar => ({ pattern: track + 1, track, bar, len: 1 }))),
      mode: 'song',
      view: 'Playlist',
    },
    checks: (() => {
      const P = (app, name) => patByName(app, name)?.id;
      const at = (app, bar) => app.state.clips.filter(c => bar >= c.bar && bar < c.bar + c.len);
      const has = (app, bar, name) => at(app, bar).some(c => c.pattern === P(app, name));
      const fill = app => patByName(app, 'Fill');
      return [
        { label: 'Bars 5–6 are a Lead-only breakdown; the rest of the loop is intact', test: app => [4, 5].every(b => has(app, b, 'Lead') && !has(app, b, 'Drums') && !has(app, b, 'Bass')) && [0, 1, 2, 3, 6].every(b => has(app, b, 'Drums') && has(app, b, 'Bass') && has(app, b, 'Lead')) },
        { label: 'Fill pattern has a snare roll of 8+ hits', test: app => { const f = fill(app); return !!f && chanByInst(app, 'Snare').some(c => stepsOf(f, c).length >= 8); } },
        { label: 'Fill replaces Drums in bar 8 on its own track', test: app => {
          const f = fill(app);
          if (!f) return false;
          const clip = app.state.clips.find(c => c.pattern === f.id && c.bar <= 7 && c.bar + c.len > 7);
          return !!clip && !has(app, 7, 'Drums') && has(app, 7, 'Lead') && app.state.clips.filter(c => c.track === clip.track).every(c => c.pattern === f.id);
        } },
      ];
    })(),
  },
  {
    id: 'fl-trap', kind: 'build', app: 'FL Studio', title: 'Trap Beat at 140', book: 'Night Drive Trap',
    goal: 'Build a trap beat in the Trap pattern. Set the tempo between 135 and 145 BPM. Put the snare on step 9 only, for a half-time feel. Put a kick on step 1 and at least two more kicks, but none on step 9. Run hi-hats on 8 or more steps, and add an Open hat on a step where the closed hat is silent. Then add an 808 from the Browser and give it at least three notes, each starting on a step where the kick plays.',
    setup: { channels: ['Kick', 'Snare', 'Hat', 'Open hat'], patterns: [{ name: 'Trap' }], tempo: 120, view: 'Channel rack' },
    checks: (() => {
      const P = app => patByName(app, 'Trap');
      const kicks = app => unionSteps(app, P(app), ['Kick']);
      return [
        { label: 'Tempo is 135–145 BPM', test: app => app.state.tempo >= 135 && app.state.tempo <= 145 },
        { label: 'Half-time snare on step 9 only', test: app => sameSet(unionSteps(app, P(app), ['Snare', 'Clap']), [8]) },
        { label: 'Kick on step 1, 3+ kicks, none on step 9', test: app => { const k = kicks(app); return k.has(0) && k.size >= 3 && !k.has(8); } },
        { label: 'Rolling hats (8+) and an open hat in a gap', test: app => { const h = unionSteps(app, P(app), ['Hat']); const o = unionSteps(app, P(app), ['Open hat']); return h.size >= 8 && [...o].some(s => !h.has(s)); } },
        { label: '808 locked to the kick (3+ notes)', test: app => chanByInst(app, '808').some(c => { const n = notesOf(P(app), c); const k = kicks(app); return n.length >= 3 && n.every(x => x.start < 16 && k.has(x.start)); }) },
      ];
    })(),
  },
  {
    id: 'fl-lofi', kind: 'build', app: 'FL Studio', title: 'Lo-fi Chords with Swing', book: 'Rainy Lo-fi',
    goal: 'Turn this beat into a lo-fi loop. Slow it to 70–90 BPM and add 30–70% swing. Add a Piano (or Pad) and play the jazzy progression Dm7, G7, Cmaj7, Am7 in its Piano roll, one four-note chord at the start of each bar (steps 1, 17, 33 and 49). Hold every chord for at least 12 steps and play it softly, at velocity 50–90.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat'],
      patterns: [{ name: 'Lofi', steps: { Kick: [0, 7, 10], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14] } }],
      tempo: 120, view: 'Channel rack',
    },
    checks: (() => {
      const CHORDS = [[2, 5, 9, 0], [7, 11, 2, 5], [0, 4, 7, 11], [9, 0, 4, 7]];
      const keys = app => [...chanByInst(app, 'Piano'), ...chanByInst(app, 'Pad')];
      const chordAt = (app, p, s) => keys(app).flatMap(c => notesOf(p, c)).filter(n => n.start === s);
      const anyPat = (app, f) => app.state.patterns.some(p => f(p));
      return [
        { label: 'Laid-back tempo: 70–90 BPM', test: app => app.state.tempo >= 70 && app.state.tempo <= 90 },
        { label: 'Swing set to 30–70%', test: app => app.state.swing >= 30 && app.state.swing <= 70 },
        { label: 'Dm7 – G7 – Cmaj7 – Am7 on bars 1–4', test: app => anyPat(app, p => [0, 16, 32, 48].every((s, i) => sameSet(new Set(chordAt(app, p, s).map(n => n.pitch % 12)), CHORDS[i]) && chordAt(app, p, s).length === 4)) },
        { label: 'Chords held 12+ steps, velocity 50–90', test: app => anyPat(app, p => [0, 16, 32, 48].every(s => { const ch = chordAt(app, p, s); return ch.length >= 4 && ch.every(n => n.len >= 12 && n.vel >= 50 && n.vel <= 90); })) },
      ];
    })(),
  },
  {
    id: 'fl-arp', kind: 'modify', app: 'FL Studio', title: 'Turn a Chord into an Arpeggio', book: 'Arp Machine',
    goal: 'The Pluck holds one flat A minor chord for the whole bar. Replace it with a 16th-note arpeggio: 16 notes, one on every step from 1 to 16, each one step long. Use only the chord tones A, C and E, and make the first four notes climb in pitch. Then route the Pluck to its own Mixer insert and put Fruity Delay 3 on it.',
    setup: {
      channels: ['Kick', 'Hat', 'Pluck'],
      patterns: [{ name: 'Arp', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] }, notes: { Pluck: [N(57, 0, 16, 90), N(60, 0, 16, 90), N(64, 0, 16, 90)] } }],
      tempo: 128, view: 'Piano roll', selChannel: 'Pluck',
    },
    checks: (() => {
      const pluck = app => notesOf(patByName(app, 'Arp'), chanByInst(app, 'Pluck')[0]).slice().sort((a, b) => a.start - b.start);
      return [
        { label: 'Held chord replaced by 16 sixteenth notes', test: app => { const n = pluck(app); return n.length === 16 && sameSet(new Set(n.map(x => x.start)), rows(0, 15)) && n.every(x => x.len === 1); } },
        { label: 'Only A, C and E; the first four notes climb', test: app => { const n = pluck(app); return n.length >= 4 && n.every(x => [9, 0, 4].includes(x.pitch % 12)) && n[0].pitch < n[1].pitch && n[1].pitch < n[2].pitch && n[2].pitch < n[3].pitch; } },
        { label: 'Pluck runs through Fruity Delay 3 on its insert', test: app => !!insertOf(app, chanByInst(app, 'Pluck')[0])?.fx.some(f => /Delay/.test(f.name)) },
      ];
    })(),
  },
  {
    id: 'fl-bass-follow', kind: 'build', app: 'FL Studio', title: 'Write a Bass That Follows the Chords', book: 'Four Chord Loop',
    goal: 'The Pad plays Am, F, C and G, one chord per bar, over four bars. In the same pattern, write a Bass synth line that follows them. Put each chord\'s root on the first step of its bar (steps 1, 17, 33 and 49). Use at least two notes in every bar, and make every note the root or the fifth of that bar\'s chord. Keep the whole line below C3. The Pad\'s ghost notes show in the Bass synth Piano roll.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Pad', 'Bass synth'],
      patterns: [{
        name: 'Loop', steps: { Kick: [0, 8], Snare: [4, 12], Hat: [2, 6, 10, 14] },
        notes: { Pad: [N(57, 0, 16, 70), N(60, 0, 16, 70), N(64, 0, 16, 70), N(53, 16, 16, 70), N(57, 16, 16, 70), N(60, 16, 16, 70), N(60, 32, 16, 70), N(64, 32, 16, 70), N(67, 32, 16, 70), N(55, 48, 16, 70), N(59, 48, 16, 70), N(62, 48, 16, 70)] },
      }],
      view: 'Channel rack',
    },
    checks: (() => {
      const ROOT = [9, 5, 0, 7], FIFTH = [4, 0, 7, 2];
      const bass = app => notesOf(patByName(app, 'Loop'), chanByInst(app, 'Bass synth')[0]);
      return [
        { label: 'Chord roots on the first step of bars 1–4', test: app => [0, 1, 2, 3].every(b => bass(app).some(n => n.start === b * 16 && n.pitch % 12 === ROOT[b])) },
        { label: 'Two or more bass notes in every bar', test: app => [0, 1, 2, 3].every(b => bass(app).filter(n => Math.floor(n.start / 16) === b).length >= 2) },
        { label: 'Every note is the root or fifth of its chord', test: app => { const n = bass(app); return n.length >= 4 && n.every(x => { const b = Math.floor(x.start / 16); return b < 4 && [ROOT[b], FIFTH[b]].includes(x.pitch % 12); }); } },
        { label: 'Bass line stays below C3 (8+ notes)', test: app => { const n = bass(app); return n.length >= 8 && n.every(x => x.pitch < 48); } },
      ];
    })(),
  },
  {
    id: 'fl-call-response', kind: 'build', app: 'FL Studio', title: 'Call and Response', book: 'Duet',
    goal: 'The Lead synth plays a question in bar 1. Answer it on the Piano in bar 2 (steps 17–32), without changing the Lead. Use at least five notes, all in C major (white keys only). Start the answer on step 17 and end it on a C that lasts at least 4 steps.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth', 'Piano'],
      patterns: [{ name: 'Duet', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] }, notes: { 'Lead synth': [N(64, 0, 2), N(67, 2, 2), N(69, 4, 4), N(67, 8, 2), N(64, 10, 2), N(62, 12, 4)] } }],
      view: 'Channel rack',
    },
    checks: (() => {
      const CALL = [[64, 0, 2], [67, 2, 2], [69, 4, 4], [67, 8, 2], [64, 10, 2], [62, 12, 4]];
      const P = app => patByName(app, 'Duet');
      const piano = app => chanByInst(app, 'Piano').flatMap(c => notesOf(P(app), c));
      return [
        { label: 'Five or more Piano notes, all in bar 2', test: app => { const n = piano(app); return n.length >= 5 && n.every(x => x.start >= 16 && x.start < 32); } },
        { label: 'The answer stays in C major', test: app => { const n = piano(app); return n.length >= 5 && n.every(x => C_MAJOR.has(x.pitch % 12)); } },
        { label: 'Starts on step 17, resolves to a long C', test: app => { const n = piano(app); if (!n.length) return false; const last = n.reduce((a, b) => (b.start > a.start ? b : a)); return Math.min(...n.map(x => x.start)) === 16 && last.pitch % 12 === 0 && last.len >= 4; } },
        { label: 'The call in bar 1 is left as it was', test: app => { const l = chanByInst(app, 'Lead synth').flatMap(c => notesOf(P(app), c)); return piano(app).length > 0 && l.length === CALL.length && CALL.every(([p, s, len]) => l.some(n => n.pitch === p && n.start === s && n.len === len)); } },
      ];
    })(),
  },
  {
    id: 'fl-stereo', kind: 'modify', app: 'FL Studio', title: 'Widen the Mix with Panning', book: 'Stereo Groove',
    goal: 'Everything sits in the centre, so the groove sounds narrow. Pan the Hat 25–60% to one side and the Perc 25–60% to the other side, using the small PAN knobs in the Channel rack. Move the Pluck at least 15% off-centre. Keep the Kick, Snare and Bass synth centred. Then route the Pluck to its own Mixer insert with Fruity Reeverb 2.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Perc', 'Bass synth', 'Pluck'],
      patterns: [{
        name: 'Groove', steps: { Kick: [0, 6, 8], Snare: [4, 12], Hat: [0, 2, 4, 6, 8, 10, 12, 14], Perc: [3, 7, 11, 15] },
        notes: { 'Bass synth': [N(36, 0, 4), N(36, 8, 2), N(43, 10, 2), N(41, 12, 4)], Pluck: [N(72, 0, 2), N(76, 4, 2), N(79, 8, 2), N(76, 12, 2)] },
      }],
      view: 'Channel rack',
    },
    checks: (() => {
      const pan = (app, inst) => chanByInst(app, inst)[0]?.pan ?? 0;
      return [
        { label: 'Hat panned 25–60%', test: app => Math.abs(pan(app, 'Hat')) >= 25 && Math.abs(pan(app, 'Hat')) <= 60 },
        { label: 'Perc panned 25–60% to the other side', test: app => { const h = pan(app, 'Hat'), p = pan(app, 'Perc'); return Math.abs(p) >= 25 && Math.abs(p) <= 60 && Math.sign(p) === -Math.sign(h) && h !== 0; } },
        { label: 'Pluck off-centre; Kick, Snare and Bass centred', test: app => Math.abs(pan(app, 'Pluck')) >= 15 && ['Kick', 'Snare', 'Bass synth'].every(i => pan(app, i) === 0) },
        { label: 'Pluck has Fruity Reeverb 2 on its own insert', test: app => { const c = chanByInst(app, 'Pluck')[0]; return !!c?.insert && insertOf(app, c).fx.some(f => /Reeverb/.test(f.name)) && chans(app).filter(o => o.insert === c.insert).length === 1; } },
      ];
    })(),
  },
  {
    id: 'fl-fix-mud', kind: 'fix', app: 'FL Studio', title: 'Clear Up a Muddy Low End', book: 'Muddy Verse',
    goal: 'The Pad chords sit in the same low register as the bass, so the mix sounds muddy, and the Pad insert is pushed above 0 dB. Move every Pad note up exactly one octave without changing its timing, and leave the Kick and Bass synth parts as they are. Put Fruity Parametric EQ 2 on the Bass synth\'s Mixer insert, and pull the Pad insert fader down to between −30 and −3 dB.',
    setup: {
      channels: [{ name: 'Kick', insert: 1 }, { name: 'Bass synth', insert: 2 }, { name: 'Pad', insert: 3 }],
      patterns: [{
        name: 'Verse', steps: { Kick: [0, 4, 8, 12] },
        notes: { 'Bass synth': [N(36, 0, 6), N(36, 8, 4), N(39, 12, 4)], Pad: [N(36, 0, 16, 80), N(39, 0, 16, 80), N(43, 0, 16, 80), N(41, 16, 16, 80), N(44, 16, 16, 80), N(48, 16, 16, 80)] },
      }],
      clips: [{ pattern: 1, track: 0, bar: 0, len: 2 }],
      inserts: [{ index: 1, name: 'Kick' }, { index: 2, name: 'Bass synth' }, { index: 3, name: 'Pad', vol: 1 }],
      mode: 'song', view: 'Mixer',
    },
    checks: (() => {
      const PAD = [[36, 0, 16], [39, 0, 16], [43, 0, 16], [41, 16, 16], [44, 16, 16], [48, 16, 16]];
      const BASS = [[36, 0, 6], [36, 8, 4], [39, 12, 4]];
      const P = app => patByName(app, 'Verse');
      const same = (list, ref, shift = 0) => list.length === ref.length && ref.every(([p, s, l]) => list.some(n => n.pitch === p + shift && n.start === s && n.len === l));
      return [
        { label: 'Pad up one octave; Kick and Bass untouched', test: app => same(notesOf(P(app), chanByInst(app, 'Pad')[0]), PAD, 12) && same(notesOf(P(app), chanByInst(app, 'Bass synth')[0]), BASS) && sameSet(unionSteps(app, P(app), ['Kick']), [0, 4, 8, 12]) },
        { label: 'Parametric EQ on the Bass synth insert', test: app => !!insertOf(app, chanByInst(app, 'Bass synth')[0])?.fx.some(f => /Parametric EQ/.test(f.name)) },
        { label: 'Pad fader between −30 and −3 dB', test: app => { const ins = insertOf(app, chanByInst(app, 'Pad')[0]); const d = ins && dbOf(app, ins.vol); return !!ins && d <= -3 && d > -30; } },
      ];
    })(),
  },
  {
    id: 'fl-fix-overlap', kind: 'fix', app: 'FL Studio', title: 'Fix Stuck and Doubled Notes', book: 'Glitchy Lead',
    goal: 'This lead line glitches. A C5 is doubled on top of itself, an E5 keeps ringing for almost four bars, and the G5 is so quiet you can\'t hear it. In the Lead synth\'s Piano roll, make sure no two notes of the same pitch overlap and no note is longer than 8 steps. Give every note a velocity of 40 or more. Keep the intended five-note melody C5, E5, G5, E5, D5 at steps 1, 5, 9, 13 and 15.',
    setup: {
      channels: ['Kick', 'Hat', 'Lead synth'],
      patterns: [{ name: 'Lead', steps: { Kick: [0, 4, 8, 12], Hat: [2, 6, 10, 14] }, notes: { 'Lead synth': [N(72, 0, 4), N(72, 2, 4), N(76, 4, 60, 95), N(79, 8, 4, 3), N(76, 12, 2, 90), N(74, 14, 2, 90)] } }],
      view: 'Piano roll', selChannel: 'Lead synth',
    },
    checks: (() => {
      const MEL = [[72, 0], [76, 4], [79, 8], [76, 12], [74, 14]];
      const lead = app => notesOf(patByName(app, 'Lead'), chanByInst(app, 'Lead synth')[0]);
      return [
        { label: 'No doubled notes (same pitch overlapping)', test: app => { const n = lead(app); return n.every((a, i) => n.every((b, j) => i === j || a.pitch !== b.pitch || a.start + a.len <= b.start || b.start + b.len <= a.start)); } },
        { label: 'No note rings longer than 8 steps', test: app => lead(app).every(n => n.len <= 8) },
        { label: 'Every note audible (velocity 40+)', test: app => lead(app).every(n => n.vel >= 40) },
        { label: 'The five-note melody is intact', test: app => { const n = lead(app); return n.length === 5 && MEL.every(([p, s]) => n.some(x => x.pitch === p && x.start === s)); } },
      ];
    })(),
  },
  {
    id: 'fl-cleanup', kind: 'cleanup', app: 'FL Studio', title: 'Tidy a Messy Project', book: 'Untitled Beat 7',
    goal: 'Clean up this project before sharing it. Delete the two channels that are never used anywhere (right-click a channel name ▸ Delete) and the empty pattern. Rename the other patterns Drums, Bass and Lead to match what they contain. Then rearrange the Playlist so every track holds only one pattern, without changing which bars each part plays in.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Perc', 'Clap', 'Bass synth', 'Lead synth'],
      patterns: [
        { name: 'Pattern 1', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [2, 6, 10, 14] } },
        { name: 'Pattern 2', notes: { 'Bass synth': [N(36, 0, 4), N(36, 8, 4), N(43, 12, 4)] } },
        { name: 'Pattern 3' },
        { name: 'Pattern 4', notes: { 'Lead synth': [N(72, 0, 4), N(76, 4, 4), N(79, 8, 8)] } },
      ],
      clips: [
        { pattern: 1, track: 0, bar: 0, len: 1 }, { pattern: 1, track: 0, bar: 1, len: 1 }, { pattern: 4, track: 0, bar: 2, len: 1 }, { pattern: 1, track: 0, bar: 3, len: 1 },
        { pattern: 2, track: 1, bar: 0, len: 1 }, { pattern: 2, track: 1, bar: 1, len: 1 }, { pattern: 1, track: 1, bar: 2, len: 1 }, { pattern: 2, track: 1, bar: 3, len: 1 },
        { pattern: 2, track: 2, bar: 2, len: 1 }, { pattern: 4, track: 2, bar: 3, len: 1 },
      ],
      mode: 'song', view: 'Playlist',
    },
    checks: [
      { label: 'Unused Perc and Clap channels deleted', test: app => !chans(app).some(c => ['Perc', 'Clap'].includes(c.inst)) && ['Kick', 'Snare', 'Hat', 'Bass synth', 'Lead synth'].every(i => chanByInst(app, i).length === 1) },
      { label: 'Empty pattern deleted', test: app => app.state.patterns.length === 3 && app.state.patterns.every(p => Object.values(p.steps).some(s => s.length) || Object.values(p.notes).some(n => n.length)) },
      { label: 'Patterns named Drums, Bass and Lead', test: app => [[1, 'drums'], [2, 'bass'], [4, 'lead']].every(([id, name]) => app.state.patterns.find(p => p.id === id)?.name.trim().toLowerCase() === name) },
      { label: 'One pattern per track; parts play in the same bars', test: (app, setup) => {
        const tracks = new Map();
        for (const c of app.state.clips) { if (!tracks.has(c.track)) tracks.set(c.track, new Set()); tracks.get(c.track).add(c.pattern); }
        const key = list => list.map(c => c.pattern + '@' + c.bar).sort().join(',');
        return [...tracks.values()].every(s => s.size === 1) && key(app.state.clips) === key(setup.clips);
      } },
    ],
  },
  {
    id: 'fl-release', kind: 'present', app: 'FL Studio', title: 'Get the Track Release-Ready', book: 'Final Bounce',
    goal: 'Prepare this arrangement for export. The song starts with two empty bars, so move every clip so the song begins at bar 1 with no empty bars. Switch the transport to SONG mode. Open the song with a crash: make a new pattern with a Crash on step 1 and place it at bar 1. On the Master, add Fruity Limiter as the last effect and set the Master fader between −3 and 0 dB.',
    setup: {
      channels: ['Kick', 'Snare', 'Hat', 'Crash', 'Pad'],
      patterns: [
        { name: 'Beat', steps: { Kick: [0, 4, 8, 12], Snare: [4, 12], Hat: [2, 6, 10, 14] } },
        { name: 'Chords', notes: { Pad: [N(57, 0, 16, 70), N(60, 0, 16, 70), N(64, 0, 16, 70), N(53, 16, 16, 70), N(57, 16, 16, 70), N(60, 16, 16, 70), N(48, 32, 16, 70), N(52, 32, 16, 70), N(55, 32, 16, 70), N(55, 48, 16, 70), N(59, 48, 16, 70), N(62, 48, 16, 70)] } },
      ],
      clips: [{ pattern: 1, track: 0, bar: 2, len: 1 }, { pattern: 1, track: 0, bar: 3, len: 1 }, { pattern: 1, track: 0, bar: 4, len: 1 }, { pattern: 1, track: 0, bar: 5, len: 1 }, { pattern: 2, track: 1, bar: 2, len: 4 }],
      inserts: [{ index: 0, vol: 1 }],
      mode: 'pattern', view: 'Playlist',
    },
    checks: [
      { label: 'Song starts at bar 1 with no empty bars', test: app => { const c = app.state.clips; if (!c.length) return false; const end = Math.max(...c.map(x => x.bar + x.len)); return Math.min(...c.map(x => x.bar)) === 0 && rows(0, end - 1).every(b => c.some(x => b >= x.bar && b < x.bar + x.len)) && c.some(x => x.pattern === 1) && c.some(x => x.pattern === 2); } },
      { label: 'Transport in SONG mode', test: app => app.state.mode === 'song' },
      { label: 'A crash opens the song at bar 1', test: app => app.state.clips.some(cl => cl.bar === 0 && chanByInst(app, 'Crash').some(c => stepsOf(app.q.pattern(cl.pattern), c).includes(0))) },
      { label: 'Fruity Limiter is last on the Master', test: app => /Limiter/.test(app.state.inserts[0].fx.at(-1)?.name || '') },
      { label: 'Master fader between −3 and 0 dB', test: app => { const d = dbOf(app, app.state.inserts[0].vol); return d >= -3.05 && d <= 0.05; } },
    ],
  },

  // ============================================================ Photoshop
  {
    id: 'ps-straighten', kind: 'fix', app: 'Photoshop', title: 'Straighten a Crooked Horizon', book: 'Coastline',
    goal: 'The horizon in this seascape rises about 3° toward the right. Rotate the Background layer so the horizon is level; Properties ▸ angle takes exact degrees. Then crop away the transparent corners the rotation leaves. Keep the photo\'s 16:10 proportions and at least 1300 px of width.',
    setup: { doc: { name: 'Coastline', w: 1600, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'coast', x: 0, y: 0, w: 1600, h: 1000 }], active: 'Background', tool: 'move' },
    checks: (() => {
      const bg = app => PL(app, 'Background');
      const level = app => { const l = bg(app); return !!l && Math.abs(app.q.native(l).meta.tilt + (l.rot || 0)) <= 0.5; };
      const cropped = app => app.state.doc.w < 1600 || app.state.doc.h < 1000;
      return [
        { label: 'Horizon is level (within 0.5°)', test: level },
        { label: 'Cropped with no transparent corners', test: app => { const l = bg(app); if (!l || !cropped(app)) return false; const poly = app.q.corners(app.q.box(l)); const { w, h } = app.state.doc; return [[0, 0], [w, 0], [w, h], [0, h], [w / 2, 0], [w / 2, h], [0, h / 2], [w, h / 2]].every(([x, y]) => app.q.inPoly(poly, x, y)); } },
        { label: 'Keeps 16:10 and at least 1300 px wide', test: app => cropped(app) && Math.abs(app.state.doc.w / app.state.doc.h - 1.6) <= 0.02 && app.state.doc.w >= 1300 },
      ];
    })(),
  },
  {
    id: 'ps-retouch', kind: 'fix', app: 'Photoshop', title: 'Retouch a Portrait Non-Destructively', book: 'Portrait Retouch',
    goal: 'Remove the five blemishes on this face without changing the original photo. Add a new empty layer named Retouch above the Background. With that layer selected, use the Spot Healing Brush with Sample All Layers on, clicking each spot with a brush only slightly bigger than the spot. Keep away from the eyes.',
    setup: { doc: { name: 'Portrait Retouch', w: 1000, h: 1250, ppi: 300 }, layers: [{ type: 'image', name: 'Background', src: 'portrait', x: 0, y: 0, w: 1000, h: 1250 }], active: 'Background', tool: 'move' },
    checks: (() => {
      const bg = app => PL(app, 'Background');
      const spots = app => { const l = bg(app); return app.q.native(l).blemishes.map(b => { const [x, y] = app.q.imgToDoc(l, b.u, b.v); return { x, y, r: b.r * l.w }; }); };
      const retouch = app => stack(app).find(l => l.type === 'pixel' && l.name.trim().toLowerCase() === 'retouch' && above(app, l, bg(app)));
      const allHeals = app => stack(app).flatMap(l => (l.heals || []).map(h => ({ ...h, layer: l })));
      return [
        { label: 'A layer named Retouch above the photo', test: app => !!retouch(app) },
        { label: 'All five blemishes healed', test: app => spots(app).every(s => app.q.healsCovering(s.x, s.y, s.r, bg(app)).length > 0) },
        { label: 'Healing lives on Retouch; the photo is untouched', test: app => { const r = retouch(app); return !!r && r.visible && r.heals.length >= 5 && bg(app).heals.length === 0 && spots(app).every(s => app.q.healsCovering(s.x, s.y, s.r, bg(app)).some(c => c.layer === r)); } },
        { label: 'Precise: small brushes (≤ 60 px), eyes untouched', test: app => { const hs = allHeals(app); const eyes = ['eyeL', 'eyeR'].map(k => app.q.regionPoly(bg(app), k)); return hs.length >= 5 && hs.every(h => h.size <= 60 && eyes.every(e => !app.q.inPoly(e, h.x, h.y) && app.q.edgeDist(e, h.x, h.y) > h.size / 2)); } },
      ];
    })(),
  },
  {
    id: 'ps-sky', kind: 'build', app: 'Photoshop', title: 'Replace a Dull Sky', book: 'Valley Sky',
    goal: 'Swap the grey sky for the sunset. Use Select ▸ Sky on the Background, then add a mask to the Sunset Sky layer so it only shows above the mountains. To match the land to the warm sky, select the Background and add a Photo Filter adjustment with a warming filter at 20–60% density. Clip it to the Background so it doesn\'t tint the new sky.',
    setup: { doc: { name: 'Valley Sky', w: 1600, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'valley' }, { type: 'image', name: 'Sunset Sky', src: 'sunsetSky' }], active: 'Sunset Sky', tool: 'marquee' },
    checks: (() => {
      const bg = app => PL(app, 'Background'), sky = app => PL(app, 'Sunset Sky');
      return [
        { label: 'Sky masked to show only above the ridge', test: app => maskFollows(app, sky(app), app.q.regionPoly(bg(app), 'sky'), { margin: 18 }) },
        { label: 'Sunset Sky above the landscape, visible, 80%+ opacity', test: app => { const s = sky(app); return !!s && s.visible && s.opacity >= 80 && above(app, s, bg(app)) && !!s.mask; } },
        { label: 'Warming Photo Filter clipped to the landscape only', test: app => adjs(app, 'Photo Filter').some(l => l.clip && app.q.clipBase(l) === bg(app) && l.params.density >= 20 && l.params.density <= 60 && app.q.toneAt(bg(app), 800, 900).temp > 10) && Math.abs(app.q.toneAt(sky(app), 800, 100).temp) < 1 },
      ];
    })(),
  },
  {
    id: 'ps-color-splash', kind: 'build', app: 'Photoshop', title: 'Color Splash: Only the Red Umbrella', book: 'Red Umbrella',
    goal: 'Make the whole scene black and white except the red umbrella. Add a Black & White adjustment layer, then mask it so the umbrella keeps its colour. One way: draw an Elliptical Marquee around the umbrella before adding the adjustment and invert it. Another: add the adjustment first and hide the umbrella in its mask.',
    setup: { doc: { name: 'Red Umbrella', w: 1400, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'street' }], active: 'Background', tool: 'ellipse-marquee' },
    checks: (() => {
      const bg = app => PL(app, 'Background');
      const umbrella = app => app.q.regionPoly(bg(app), 'umbrella');
      return [
        { label: 'Black & White adjustment layer above the photo', test: app => adjs(app, 'Black & White').some(l => above(app, l, bg(app))) },
        { label: 'The umbrella keeps its colour', test: app => { if (!adjs(app, 'Black & White').length) return false; const { inside } = regionSamples(app, umbrella(app), 8, 14); return inside.length > 10 && inside.every(([x, y]) => app.q.toneAt(bg(app), x, y).sat >= -10); } },
        { label: 'Everything else is black and white', test: app => { const { outside } = regionSamples(app, umbrella(app), 40, 30); return outside.filter(([x, y]) => app.q.toneAt(bg(app), x, y).sat <= -90).length / outside.length >= 0.92; } },
      ];
    })(),
  },
  {
    id: 'ps-cutout', kind: 'build', app: 'Photoshop', title: 'Product Cutout on a Clean Backdrop', book: 'Sneaker Ad',
    goal: 'Turn this snapshot of a sneaker held up against the sky into a clean product ad. With the Product layer selected, use Select Subject (it keeps the hand holding the shoe), then add a layer mask. Put a light Solid Color fill layer (lightness 85% or more) under the Product as a clean backdrop. Give the sneaker a Drop Shadow and move it so it is centered horizontally on the canvas.',
    setup: { doc: { name: 'Sneaker Ad', w: 1400, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Product', src: 'sneaker' }], active: 'Product', tool: 'marquee' },
    checks: (() => {
      const prod = app => PL(app, 'Product');
      const subj = app => app.q.regionPoly(prod(app), 'subject');
      return [
        { label: 'Product masked to the sneaker', test: app => maskFollows(app, prod(app), subj(app), { margin: 12 }) },
        { label: 'Light solid backdrop under the product', test: app => stack(app).some(l => l.type === 'fill' && !l.gradient && l.visible && app.q.idx(l) < app.q.idx(prod(app)) && app.q.hsl(l.color).l >= 85) },
        { label: 'Sneaker has a Drop Shadow', test: app => !!prod(app)?.fx['drop shadow'] },
        { label: 'Sneaker centered horizontally', test: app => { const b = app.q.polyBox(subj(app)); return Math.abs(b.x + b.w / 2 - app.state.doc.w / 2) <= 12; } },
      ];
    })(),
  },
  {
    id: 'ps-cleanup-layers', kind: 'cleanup', app: 'Photoshop', title: 'Organize a Messy Layer Stack', book: 'Lake Poster',
    goal: 'Tidy this poster\'s layers before handing it off. Delete the two empty layers and the hidden duplicate of the title. Give every remaining layer a descriptive name, so nothing is left with a default name like "Layer 4" or "Rectangle 1". Then put the two text layers, and only those, in a group named Text.',
    setup: {
      doc: { name: 'Lake Poster', w: 1080, h: 1350, ppi: 72 },
      layers: [
        { type: 'image', name: 'Layer 1', src: 'lake', x: -540, y: 0, w: 2160, h: 1350 },
        { type: 'pixel', name: 'Layer 2' },
        { type: 'shape', name: 'Rectangle 1', shape: 'ellipse', x: 820, y: 70, w: 190, h: 190, color: '#ffd23f' },
        { type: 'text', name: 'Layer 4', text: 'LAKE DAYS', x: 80, y: 860, size: 150, color: '#ffffff', font: 'Impact', weight: 400 },
        { type: 'text', name: 'Layer 4 copy', text: 'LAKE DAYS', x: 80, y: 860, size: 150, color: '#ffffff', font: 'Impact', weight: 400, visible: false },
        { type: 'text', name: 'Layer 5', text: 'Summer film nights · Aug 12', x: 88, y: 1050, size: 44, color: '#ffffff', weight: 600 },
        { type: 'pixel', name: 'Layer 7' },
      ],
      active: 'Layer 7',
    },
    checks: [
      { label: 'No empty layers left', test: app => !stack(app).some(l => app.q.isEmptyPixel(l)) },
      { label: 'Hidden duplicate removed; visible artwork kept', test: app => stack(app).every(l => l.visible) && stack(app).filter(l => l.type === 'image').length === 1 && stack(app).filter(l => l.type === 'shape').length === 1 && textLayers(app).length === 2 && textLayers(app).some(t => t.text === 'LAKE DAYS') && textLayers(app).some(t => /Summer/.test(t.text)) },
      { label: 'Every layer has a descriptive name', test: app => stack(app).every(l => !DEFAULT_NAME.test(l.name.trim())) },
      { label: 'Both text layers grouped as "Text"', test: app => { const g = stack(app).filter(l => (l.group || '').trim().toLowerCase() === 'text'); return g.length === 2 && g.every(l => l.type === 'text' && l.visible); } },
    ],
  },
  {
    id: 'ps-social-square', kind: 'modify', app: 'Photoshop', title: 'Adapt a Banner into a Square Post', book: 'City Banner',
    goal: 'Turn this 1600 × 900 banner into a 1080 × 1080 square post. Change the canvas size with the anchor in the centre. Make the Photo a Smart Object so it stays sharp, then scale it to cover the whole square without stretching. Center the Title horizontally, and move or scale the Logo so it sits fully inside the square at least 40 px from every edge.',
    setup: {
      doc: { name: 'City Banner', w: 1600, h: 900, ppi: 72 },
      layers: [
        { type: 'image', name: 'Photo', src: 'city', x: 0, y: 0, w: 1600, h: 900 },
        { type: 'text', name: 'Title', text: 'NEON NIGHTS', x: 110, y: 330, size: 120, color: '#ffffff', font: 'Impact', weight: 400 },
        { type: 'image', name: 'Logo', src: 'logo', x: 1190, y: 750, w: 360, h: 132 },
      ],
      active: 'Photo',
    },
    checks: (() => {
      const square = app => app.state.doc.w === 1080 && app.state.doc.h === 1080;
      return [
        { label: 'Canvas is 1080 × 1080', test: square },
        { label: 'Photo covers the square, undistorted and sharp', test: app => { const l = PL(app, 'Photo'); if (!l || !square(app)) return false; const b = app.q.polyBox(app.q.corners(app.q.box(l))); const scale = l.w / app.q.native(l).w; const soft = (!l.smart && scale > l.minScale * 1.02) || scale > 1.05; return b.x <= 0.5 && b.y <= 0.5 && b.x + b.w >= 1079.5 && b.y + b.h >= 1079.5 && Math.abs(l.w / l.h - 16 / 9) < 0.01 && !soft; } },
        { label: 'Title centered horizontally, fully inside', test: app => { const t = PL(app, 'Title'); return square(app) && !!t && Math.abs(textCenter(app, t)[0] - 540) <= 4 && inBox(app, t, 0); } },
        { label: 'Logo inside with 40 px of margin', test: app => square(app) && !!PL(app, 'Logo') && PL(app, 'Logo').visible && inBox(app, PL(app, 'Logo'), 40) },
      ];
    })(),
  },
  {
    id: 'ps-fix-exposure', kind: 'fix', app: 'Photoshop', title: 'Rescue a Dark, Blue Photo', book: 'Winter Cabin',
    goal: 'This winter photo came out too dark and too blue. Fix it non-destructively with adjustment layers: brighten it with Exposure, Levels or Brightness/Contrast, and warm it with a Photo Filter or Color Balance until it looks natural. Don\'t change the Background\'s pixels directly with Image ▸ Adjustments.',
    setup: { doc: { name: 'Winter Cabin', w: 1400, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'cabin', tone: { exposure: -1.3, temp: -40 } }], active: 'Background' },
    checks: (() => {
      const t = app => app.q.toneAt(PL(app, 'Background'));
      return [
        { label: 'Exposure corrected (net −0.35 to +0.5 EV)', test: app => t(app).ev >= -0.35 && t(app).ev <= 0.5 },
        { label: 'Blue cast removed (neutral to slightly warm)', test: app => t(app).temp >= -12 && t(app).temp <= 18 },
        { label: 'Done with adjustment layers; photo pixels untouched', test: app => PL(app, 'Background').destructive.length === 0 && t(app).adjustments.length >= 1 },
      ];
    })(),
  },
  {
    id: 'ps-double-exposure', kind: 'build', app: 'Photoshop', title: 'Double Exposure Portrait', book: 'Double Exposure',
    goal: 'Make a double exposure. Show the hidden Forest layer and set its blend mode to Screen or Lighten. Select the Portrait, use Select Subject, and mask the Forest to that silhouette so the forest appears only inside the head. Make the portrait black and white, with a Black & White or a desaturating Hue/Saturation adjustment.',
    setup: { doc: { name: 'Double Exposure', w: 1200, h: 1500, ppi: 72 }, layers: [{ type: 'image', name: 'Portrait', src: 'profile' }, { type: 'image', name: 'Forest', src: 'forest', visible: false }], active: 'Forest' },
    checks: [
      { label: 'Forest visible above the portrait in Screen or Lighten', test: app => { const f = PL(app, 'Forest'); return !!f && f.visible && ['screen', 'lighten', 'color-dodge'].includes(f.blend) && above(app, f, PL(app, 'Portrait')); } },
      { label: 'Forest masked to the portrait silhouette', test: app => maskFollows(app, PL(app, 'Forest'), app.q.regionPoly(PL(app, 'Portrait'), 'subject'), { margin: 16 }) },
      { label: 'Portrait is black and white', test: app => app.q.toneAt(PL(app, 'Portrait'), 600, 600).sat <= -60 },
    ],
  },
  {
    id: 'ps-neon', kind: 'build', app: 'Photoshop', title: 'Neon Sign Title', book: 'Neon Sign',
    goal: 'Make a glowing neon sign on the brick wall. Add the text OPEN LATE at 120 px or larger in a bright, saturated colour such as hot pink or electric blue. Give it an Outer Glow of at least 20 px in a matching colour, and center it horizontally and vertically on the canvas.',
    setup: { doc: { name: 'Neon Sign', w: 1200, h: 800, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'brick' }], active: 'Background', tool: 'type' },
    checks: (() => {
      const sign = app => textLayers(app).find(t => /^open\s+late$/i.test(t.text.trim()) && t.visible);
      return [
        { label: 'OPEN LATE at 120 px or larger', test: app => (sign(app)?.size || 0) >= 120 },
        { label: 'Bright, saturated neon colour', test: app => { const c = sign(app) && app.q.hsl(sign(app).color); return !!c && c.s >= 70 && c.l >= 45 && c.l <= 80; } },
        { label: 'Matching Outer Glow, 20 px or more', test: app => { const t = sign(app), g = t?.fx['outer glow']; if (!g) return false; const a = app.q.hsl(t.color), b = app.q.hsl(g.color); return g.size >= 20 && g.opacity >= 50 && b.s >= 50 && hueDist(a.h, b.h) <= 35; } },
        { label: 'Centered on the canvas', test: app => { const t = sign(app); if (!t) return false; const [cx, cy] = textCenter(app, t); return Math.abs(cx - 600) <= 12 && Math.abs(cy - 400) <= 12; } },
      ];
    })(),
  },
  {
    id: 'ps-fix-watermark', kind: 'fix', app: 'Photoshop', title: 'Fix an Invisible Watermark', book: 'Watermark',
    goal: 'The studio logo is meant to be a subtle watermark. Right now it can\'t be seen, because it is a white logo set to Multiply over a dark photo, and it is far too big. Set it to Normal or Screen at 40–70% opacity. Scale it to 15–25% of the image width without distorting it, and place it in the bottom-right corner, 24–80 px from the right and bottom edges.',
    setup: { doc: { name: 'Watermark', w: 1600, h: 900, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'city', x: 0, y: 0, w: 1600, h: 900 }, { type: 'image', name: 'Logo', src: 'logo', x: 320, y: 270, w: 960, h: 352, blend: 'multiply' }], active: 'Logo' },
    checks: (() => {
      const logo = app => PL(app, 'Logo');
      return [
        { label: 'Visible blend mode (Normal, Screen or Lighten)', test: app => ['normal', 'screen', 'lighten', 'color-dodge'].includes(logo(app)?.blend) && logo(app).visible },
        { label: 'Opacity 40–70%', test: app => logo(app)?.opacity >= 40 && logo(app)?.opacity <= 70 },
        { label: '15–25% of the width, not distorted', test: app => { const l = logo(app); return !!l && l.w >= 240 && l.w <= 400 && Math.abs(l.w / l.h - 1200 / 440) < 0.03 && !l.rot; } },
        { label: 'Bottom-right corner, 24–80 px margins', test: app => { const l = logo(app); if (!l) return false; const r = 1600 - (l.x + l.w), b = 900 - (l.y + l.h); return r >= 24 && r <= 80 && b >= 24 && b <= 80; } },
      ];
    })(),
  },
  {
    id: 'ps-before-after', kind: 'build', app: 'Photoshop', title: 'Before / After Split', book: 'Before After',
    goal: 'Build a before/after comparison. Duplicate the Photo layer and name the copy After. Make After more vivid, with saturation +20 or more, using an adjustment clipped to After or Image ▸ Adjustments on the copy. The original must stay untouched. Mask After so it shows only on the right half. Then add the text labels BEFORE on the left half and AFTER on the right half.',
    setup: { doc: { name: 'Before After', w: 1600, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Photo', src: 'lake' }], active: 'Photo' },
    checks: (() => {
      const after = app => PL(app, 'After'), photo = app => PL(app, 'Photo');
      return [
        { label: 'After is a copy of the photo above it', test: app => { const a = after(app), p = photo(app); return a?.type === 'image' && a.src === p?.src && above(app, a, p) && a.visible; } },
        { label: 'After is vivid (+20); the original stays as shot', test: app => { const a = after(app), p = photo(app); return !!a && app.q.toneAt(a, 1200, 500).sat >= 20 && Math.abs(app.q.toneAt(p, 400, 500).sat) <= 5 && p.destructive.length === 0; } },
        { label: 'After masked to the right half', test: app => { const m = after(app)?.mask; if (!m) return false; const ys = [100, 300, 500, 700, 900]; return ys.every(y => [100, 400, 700].every(x => app.q.maskAt(m, x, y) <= 0.15) && [900, 1200, 1500].every(x => app.q.maskAt(m, x, y) >= 0.85)); } },
        { label: 'BEFORE label on the left, AFTER on the right', test: app => { const lab = re => textLayers(app).find(t => re.test(t.text.trim()) && t.visible && above(app, t, after(app))); const b = lab(/^before$/i), a = lab(/^after$/i); return !!b && !!a && textCenter(app, b)[0] < 800 && textCenter(app, a)[0] > 800; } },
      ];
    })(),
  },
  {
    id: 'ps-thumbnail', kind: 'present', app: 'Photoshop', title: 'Video Thumbnail That Pops', book: 'Video Thumbnail',
    goal: 'Finish this video thumbnail. Cut the Creator out of the studio backdrop: select the Creator layer, use Select Subject, and add a mask. Give the Creator a white Stroke of at least 6 px. Add a title of at least 96 px on the left half with a Stroke or Drop Shadow. Make the Background (only the background) more vivid with Vibrance or Hue/Saturation, +20 or more. Finally, export a 1280 × 720 JPG.',
    setup: { doc: { name: 'Video Thumbnail', w: 1280, h: 720, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'city', x: 0, y: 0, w: 1280, h: 720 }, { type: 'image', name: 'Creator', src: 'creator', x: 720, y: 60, w: 540, h: 600 }], active: 'Creator' },
    checks: (() => {
      const cr = app => PL(app, 'Creator'), bg = app => PL(app, 'Background');
      return [
        { label: 'Creator cut out with a mask', test: app => maskFollows(app, cr(app), app.q.regionPoly(cr(app), 'subject'), { margin: 12 }) },
        { label: 'White Stroke of 6 px or more on the Creator', test: app => { const s = cr(app)?.fx.stroke; return !!s && s.size >= 6 && app.q.hsl(s.color).l >= 90; } },
        { label: 'Title of 96 px+ on the left with a stroke or shadow', test: app => textLayers(app).some(t => t.visible && t.size >= 96 && textCenter(app, t)[0] < 640 && (t.fx.stroke || t.fx['drop shadow'])) },
        { label: 'Background more vivid (+20); Creator unchanged', test: app => app.q.toneAt(bg(app), 200, 360).sat >= 20 && app.q.toneAt(cr(app)).sat < 10 },
        { label: 'Exported as a 1280 × 720 JPG', test: app => app.state.exports.some(e => e.format === 'JPG' && e.w === 1280 && e.h === 720) },
      ];
    })(),
  },
  {
    id: 'ps-vignette', kind: 'modify', app: 'Photoshop', title: 'Add a Soft Vignette', book: 'Lake Vignette',
    goal: 'Add a soft vignette to darken the edges. Create a black Solid Color fill layer named Vignette above the photo. Give it a mask that hides the middle of the picture with a soft ellipse, feathered 60 px or more. A feathered elliptical selection, inverted before you add the layer, does this. Set the Vignette layer\'s opacity to between 25 and 70%.',
    setup: { doc: { name: 'Lake Vignette', w: 1600, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'lake' }], active: 'Background', tool: 'ellipse-marquee' },
    checks: (() => {
      const v = app => PL(app, 'Vignette');
      return [
        { label: 'Black fill layer named Vignette above the photo', test: app => { const l = v(app); return !!l && l.visible && above(app, l, PL(app, 'Background')) && ((l.type === 'fill' && !l.gradient && app.q.hsl(l.color).l <= 15) || (l.type === 'pixel' && l.fills.some(f => f.color && app.q.hsl(f.color).l <= 15))); } },
        { label: 'Mask hides the centre and shows the corners', test: app => { const m = v(app)?.mask; return !!m && app.q.maskAt(m, 800, 500) <= 0.1 && [[30, 30], [1570, 30], [30, 970], [1570, 970]].every(([x, y]) => app.q.maskAt(m, x, y) >= 0.8); } },
        { label: 'Soft edge: feathered 60 px or more', test: app => (v(app)?.mask?.feather || 0) >= 60 },
        { label: 'Opacity between 25% and 70%', test: app => v(app)?.opacity >= 25 && v(app)?.opacity <= 70 },
      ];
    })(),
  },
  {
    id: 'ps-print-flyer', kind: 'fix', app: 'Photoshop', title: 'Prepare a Flyer for Print', book: 'Market Flyer',
    goal: 'The print shop rejected this 5.5 × 8.5 in flyer. Use Image Size with resampling to set it to 300 ppi at the same print size, and convert it to CMYK. Add a 0.125 in bleed on every side with Canvas Size, anchored in the centre. Then move the Date so that every text layer is at least 112 px (0.375 in) from the canvas edges.',
    setup: {
      doc: { name: 'Market Flyer', w: 396, h: 612, ppi: 72 },
      layers: [
        { type: 'fill', name: 'Background', color: '#1f2933' },
        { type: 'shape', name: 'Band', shape: 'rect', x: 0, y: 380, w: 396, h: 120, color: '#ffd23f' },
        { type: 'text', name: 'Headline', text: 'FARMERS MARKET', x: 28, y: 70, size: 34, color: '#ffffff', font: 'Impact', weight: 400 },
        { type: 'text', name: 'Date', text: 'SAT · MAY 18 · 8 AM', x: 6, y: 588, size: 18, color: '#ffd23f' },
      ],
      active: 'Date',
    },
    checks: [
      { label: '300 ppi at 5.5 × 8.5 in (resampled)', test: app => { const d = app.state.doc; return d.ppi === 300 && [1650, 1725].some(w => Math.abs(d.w - w) <= 2) && [2550, 2625].some(h => Math.abs(d.h - h) <= 2); } },
      { label: 'Converted to CMYK', test: app => app.state.doc.mode === 'CMYK' },
      { label: '0.125 in bleed on every side (1725 × 2625 px)', test: app => Math.abs(app.state.doc.w - 1725) <= 2 && Math.abs(app.state.doc.h - 2625) <= 2 && app.state.doc.ppi === 300 },
      { label: 'All text 112 px or more from the edges', test: app => textLayers(app).length === 2 && textLayers(app).every(t => inBox(app, t, 112)) && app.state.doc.w > 1000 },
    ],
  },
  {
    id: 'ps-color-grade', kind: 'modify', app: 'Photoshop', title: 'Cinematic Teal & Orange Grade', book: 'Teal Orange',
    goal: 'Give this city skyline a cinematic teal-and-orange grade. Add a Color Balance adjustment. Push its Shadows toward cyan and blue (Cyan/Red −10 or lower, Yellow/Blue +10 or higher) and its Highlights toward red and yellow (Cyan/Red +10 or higher, Yellow/Blue −10 or lower). Add contrast with Brightness/Contrast at +20 or more, or with Levels using a black point of 10 or more. Put your grading layers in a group named Grade.',
    setup: { doc: { name: 'Teal Orange', w: 1600, h: 900, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'city', x: 0, y: 0, w: 1600, h: 900 }], active: 'Background' },
    checks: [
      { label: 'Shadows pushed to teal (cyan + blue)', test: app => adjs(app, 'Color Balance').some(l => l.params.shadows[0] <= -10 && l.params.shadows[2] >= 10) },
      { label: 'Highlights pushed to orange (red + yellow)', test: app => adjs(app, 'Color Balance').some(l => l.params.highlights[0] >= 10 && l.params.highlights[2] <= -10) },
      { label: 'Contrast added', test: app => adjs(app, 'Brightness/Contrast').some(l => l.params.contrast >= 20) || adjs(app, 'Levels').some(l => l.params.black >= 10) },
      { label: 'Grading layers grouped as "Grade"', test: app => { const a = adjs(app); return a.length >= 2 && a.every(l => (l.group || '').trim().toLowerCase() === 'grade'); } },
    ],
  },
  {
    id: 'ps-fix-mask', kind: 'fix', app: 'Photoshop', title: 'Repair a Broken Cutout', book: 'Broken Cutout',
    goal: 'This product cutout is broken in three ways. The Mug\'s mask is inverted, so it hides the mug and shows the old background. The Shadow layer sits on top of the mug. The Backdrop is switched off. Fix all three without deleting any layer or mask, so the mug sits on the backdrop with its shadow underneath.',
    setup: {
      doc: { name: 'Broken Cutout', w: 1200, h: 900, ppi: 72 },
      layers: [
        { type: 'fill', name: 'Backdrop', color: '#f2efea', visible: false },
        { type: 'image', name: 'Mug', src: 'mug', mask: { kind: 'poly', pts: IMAGES.mug.regions.subject.map(([u, v]) => [u * 1200, v * 900]), feather: 0, invert: true, strokes: [] } },
        { type: 'pixel', name: 'Shadow', opacity: 45, fills: [{ color: '#000000', pts: ellipsePoly(571, 652, 240, 24), feather: 18 }] },
      ],
      active: 'Mug',
    },
    checks: [
      { label: 'Mask shows the mug and hides the old background', test: app => maskFollows(app, PL(app, 'Mug'), app.q.regionPoly(PL(app, 'Mug'), 'subject'), { margin: 10 }) },
      { label: 'Shadow sits between the Backdrop and the Mug', test: app => { const s = PL(app, 'Shadow'); return !!s && s.visible && above(app, PL(app, 'Mug'), s) && above(app, s, PL(app, 'Backdrop')); } },
      { label: 'Backdrop visible again', test: app => !!PL(app, 'Backdrop')?.visible && stack(app).length === 3 },
    ],
  },
  {
    id: 'ps-color-swap', kind: 'modify', app: 'Photoshop', title: 'Recolor a Product to the Brand Color', book: 'Brand Mug',
    goal: 'Marketing wants the red mug in the brand\'s teal. Select the mug with Select Subject, then add a Hue/Saturation adjustment layer; the active selection becomes its mask. Shift the hue so the red turns teal: +160 to +180, or −160 to −180. The table and the wall must keep their colours.',
    setup: { doc: { name: 'Brand Mug', w: 1200, h: 900, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'mug' }], active: 'Background', tool: 'marquee' },
    checks: (() => {
      const bg = app => PL(app, 'Background');
      const mug = app => app.q.regionPoly(bg(app), 'subject');
      return [
        { label: 'The mug turns teal', test: app => { const { inside } = regionSamples(app, mug(app), 10, 18); return inside.length > 10 && inside.every(([x, y]) => Math.abs(wrapHue(app.q.toneAt(bg(app), x, y).hue)) >= 160); } },
        { label: 'Table and wall keep their colours', test: app => { if (!adjs(app, 'Hue/Saturation').length) return false; const { outside } = regionSamples(app, mug(app), 25, 30); return outside.every(([x, y]) => { const t = app.q.toneAt(bg(app), x, y); return Math.abs(wrapHue(t.hue)) <= 5 && Math.abs(t.sat) <= 10; }); } },
        { label: 'Non-destructive: a Hue/Saturation layer, photo untouched', test: app => adjs(app, 'Hue/Saturation').length >= 1 && bg(app).destructive.length === 0 },
      ];
    })(),
  },
  {
    id: 'ps-remove-distractions', kind: 'fix', app: 'Photoshop', title: 'Clear the Beach for a Sunset Shot', book: 'Beach Sunset',
    goal: 'The client wants this sunset beach empty. Remove the man standing on the right and the girl with her dog next to him, keeping the Background layer untouched. Add an empty layer named Cleanup. Select around each with a little room to spare, but not much (no more than 4× its area). Then use Content-Aware Fill on the Cleanup layer.',
    setup: { doc: { name: 'Beach Day', w: 1600, h: 1000, ppi: 72 }, layers: [{ type: 'image', name: 'Background', src: 'beach' }], active: 'Background', tool: 'marquee' },
    checks: (() => {
      const bg = app => PL(app, 'Background');
      const patches = app => stack(app).filter(l => l.visible && (l === bg(app) || (l.type === 'pixel' && above(app, l, bg(app))))).flatMap(l => l.patches.map(p => ({ ...p, layer: l })));
      const coverFor = (app, name) => { const b = distractionBox(app, bg(app), name); return patches(app).filter(p => covers(app, p.pts, b)); };
      return [
        { label: 'The man removed', test: app => coverFor(app, 'man').length > 0 },
        { label: 'The girl and her dog removed', test: app => coverFor(app, 'girl and dog').length > 0 },
        { label: 'Done on a Cleanup layer; Background untouched', test: app => { const c = stack(app).find(l => l.name.trim().toLowerCase() === 'cleanup' && l.type === 'pixel'); return !!c && c.patches.length >= 2 && bg(app).patches.length === 0 && above(app, c, bg(app)); } },
        { label: 'Tight selections (≤ 4× the object area)', test: app => ['man', 'girl and dog'].every(n => { const b = distractionBox(app, bg(app), n); const cs = coverFor(app, n); return cs.length > 0 && cs.every(p => app.q.polyArea(p.pts) <= 4 * b.w * b.h); }) },
      ];
    })(),
  },
  {
    id: 'ps-poster', kind: 'build', app: 'Photoshop', title: 'Gig Poster', book: 'Gig Poster',
    goal: 'Design a gig poster. Add a two-colour Gradient Fill layer under the Band photo, and set the Band layer to Multiply, Screen, Overlay or Soft Light so the gradient tints it. Add a headline of at least 110 px, centered horizontally in the top third. Add a line of details, such as the date or venue, at no more than half the headline size, in the bottom third. Give the headline a Drop Shadow or Stroke.',
    setup: { doc: { name: 'Gig Poster', w: 1080, h: 1350, ppi: 72 }, layers: [{ type: 'fill', name: 'Background', color: '#ffffff' }, { type: 'image', name: 'Band', src: 'band' }], active: 'Background' },
    checks: (() => {
      const band = app => PL(app, 'Band');
      const headline = app => textLayers(app).filter(t => t.visible && t.size >= 110).sort((a, b) => b.size - a.size)[0];
      return [
        { label: 'Two-colour gradient fill under the Band', test: app => stack(app).some(l => l.type === 'fill' && l.gradient && l.visible && l.gradient.colors[0] !== l.gradient.colors[1] && app.q.idx(l) < app.q.idx(band(app))) },
        { label: 'Band blended so the gradient shows', test: app => ['multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color', 'luminosity'].includes(band(app)?.blend) && band(app).visible },
        { label: 'Headline 110 px+, centered, in the top third', test: app => { const h = headline(app); if (!h) return false; const [cx, cy] = textCenter(app, h); return Math.abs(cx - 540) <= 6 && cy < 450 && inBox(app, h, 0); } },
        { label: 'Smaller details line in the bottom third', test: app => { const h = headline(app); return !!h && textLayers(app).some(t => t !== h && t.visible && t.size <= h.size / 2 && textCenter(app, t)[1] > 900 && inBox(app, t, 0)); } },
        { label: 'Headline has a Drop Shadow or Stroke', test: app => { const h = headline(app); return !!h && !!(h.fx['drop shadow'] || h.fx.stroke); } },
      ];
    })(),
  },
];

export function evaluate(task, app, { strict = false } = {}) {
  return task.checks.map(check => {
    try {
      return !!check.test(app, task.setup);
    } catch (error) {
      if (strict) throw new Error(`Grader failed for ${task.id} (${check.label}): ${error?.message || error}`, { cause: error });
      return false;
    }
  });
}

export const APP_ORDER = ['FL Studio', 'Photoshop'];
