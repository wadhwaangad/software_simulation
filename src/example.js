// Scripted example sessions that show how the lab works without an API key,
// one per app: EXAMPLES['FL Studio'] and EXAMPLES.Photoshop.
// The coach's messages are preloaded; the "learner" performs each step through
// the same action API the UI and the simulated learner use, so the window, the
// action chips, the event log and the live rubric all behave as in a real run.
// In the browser a demo pointer glides to each control before it is used (the
// app's locate() says where). The beat loops from the first step, so each
// layer is heard as it is added: drums, 808, a bell melody, a pad with
// reverb and delay, and finally a drop arranged in the Playlist.
//
// FL Studio · Trap Beat at 140. Following DigitalCoach's session format,
// the learner makes a realistic mistake (a house-style backbeat), and the
// coach diagnoses it from the screen and explains the concept: half-time feel.

const steps = (channel, list) => list.map(step => ['toggle_step', { channel, step }]);
// A two-bar bell melody in C minor: [pitch, start, length, velocity].
const MELODY = [
  ['C5', 1, 2, 100], ['G5', 3, 2, 80], ['D#5', 5, 2, 90], ['G5', 7, 2, 76], ['G#5', 9, 3, 104], ['G5', 12, 2, 84], ['D#5', 15, 2, 88],
  ['G#5', 17, 2, 100], ['D#5', 19, 2, 80], ['C5', 21, 2, 90], ['D#5', 23, 2, 76], ['G5', 25, 3, 104], ['D#5', 28, 2, 84], ['D5', 31, 2, 92],
];

export const EXAMPLE = {
  task: 'fl-trap',
  opener: 'Hi! I want to make a trap beat like the ones on my playlist, but I only know basic four-on-the-floor house beats. Where do I start?',
  steps: [
    {
      move: 'Plan',
      coach: 'Trap is fast and slow at the same time. The tempo sits around **140 BPM**, but the drums move at half that speed. We\'ll build the beat in four layers, **kick**, **snare**, **hi-hats** and an **808**, then put a melody and a drop on top. First set the tempo: drag the tempo display in the toolbar up to **140**, then press **play** and leave it looping so you hear every layer come in.',
      actions: [['set_tempo', { bpm: 140 }], ['play', { on: true }]],
      say: 'The tempo says 140 now and it\'s playing, but it\'s silent so far.',
    },
    {
      move: 'Direct instruction',
      coach: 'That\'s the tempo, not the feel, and the drums will slow it down. In the Channel rack, click **Kick** steps **1, 4, 11 and 14**. A kick that avoids the obvious beats gives trap its bounce.',
      actions: steps('Kick', [1, 4, 11, 14]),
      say: 'Done. The kick looks kind of uneven, which I guess is the point?',
    },
    {
      move: 'Exploration',
      coach: 'Exactly, it\'s syncopated. Now add a **Snare**. Put it where you think it belongs.',
      actions: steps('Snare', [5, 13]),
      say: 'I put the snare on 5 and 13, like in my house beats. But it sounds rushed, not like trap at all.',
    },
    {
      move: 'Diagnosis',
      coach: 'Good ear. The Snare row shows **two hits per bar, on steps 5 and 13**. That\'s a normal backbeat, and at 140 BPM it lands every 0.43 s, which is why it feels rushed. Trap uses a **half-time** snare: **one hit per bar, on step 9**. Click 5 and 13 to turn them off, then turn on **9**.',
      actions: steps('Snare', [5, 13, 9]),
      say: 'Whoa! Same tempo, but now it feels slow and heavy.',
    },
    {
      move: 'Explanation',
      coach: 'That\'s half-time feel: your ear counts the beat from the snare, so one snare per bar sounds like 70 BPM. The energy comes back from the hats, which run at full speed. Click every other **Hat** step (1, 3, 5 … 15), then put an **Open hat** on **16**, a gap where the closed hat is silent, to lift into the next bar.',
      actions: [...steps('Hat', [1, 3, 5, 7, 9, 11, 13, 15]), ...steps('Open hat', [16])],
      say: 'The hats make it move again. The open hat at the end sounds great.',
    },
    {
      move: 'Direct instruction',
      coach: 'Last layer: the **808**. Click **808** in the Browser, open the **Piano roll**, and draw **C2** notes on **steps 1, 4 and 11**, the same steps as your kicks, so they hit together. Make the one on step 4 six steps long so it rings out.',
      actions: [
        ['add_channel', { instrument: '808' }],
        ['open_view', { view: 'Piano roll' }],
        ['add_note', { channel: '808', pitch: 'C2', start: 1, length: 3 }],
        ['add_note', { channel: '808', pitch: 'C2', start: 4, length: 6 }],
        ['add_note', { channel: '808', pitch: 'D#2', start: 11, length: 3 }],
      ],
      say: 'I made the last one a D#2 so it moves a bit. The 808 really shakes with the kick.',
    },
    {
      move: 'Feedback',
      coach: 'Nice touch. D#2 is in C minor, so it fits. Each 808 starts exactly on a kick, so they punch as one sound. Now lock the beat into a song: open the **Playlist**, paint **Trap** on bars **1–4** and switch the transport to **SONG**. It keeps playing while you work.',
      actions: [
        ['open_view', { view: 'Playlist' }],
        ...[1, 2, 3, 4].map(bar => ['place_clip', { pattern: 'Trap', track: 1, bar }]),
        ['set_mode', { mode: 'song' }],
      ],
      say: 'It\'s still looping, now from the Playlist. It sounds like a real trap beat already!',
    },
    {
      move: 'Direct instruction',
      coach: 'Now the part people hum: a dark **bell melody**. Click **+** for a new pattern called **Melody**, add a **Pluck**, and draw a two-bar line in C minor that circles the chord: **C–G–E♭–G–A♭–G–E♭** in bar 1 and **A♭–E♭–C–E♭–G–E♭–D** in bar 2, mostly two steps apart. Then paint **Melody** on track 2 at bars **1** and **3**.',
      actions: [
        ['new_pattern', { name: 'Melody' }],
        ['add_channel', { instrument: 'Pluck' }],
        ['open_view', { view: 'Piano roll' }],
        ...MELODY.map(([pitch, start, length, velocity]) => ['add_note', { channel: 'Pluck', pitch, start, length, velocity }]),
        ['open_view', { view: 'Playlist' }],
        ['place_clip', { pattern: 'Melody', track: 2, bar: 1 }],
        ['place_clip', { pattern: 'Melody', track: 2, bar: 3 }],
      ],
      say: 'Wait, that\'s so eerie. It sounds like a movie soundtrack now.',
    },
    {
      move: 'Explanation',
      coach: 'That eeriness is the minor key. Underline it with a **Pad**: in the Melody pattern hold **Cm** (C4, E♭4, G4) through bar 1 and **A♭** (A♭3, C4, E♭4) through bar 2. Going from the i chord to the VI is the classic sad trap move. Then give the bells some space: route the **Pluck** to Mixer insert **5** and add **Fruity Reeverb 2** and **Fruity Delay 3**, so every note echoes into the dark.',
      actions: [
        ['open_view', { view: 'Piano roll' }],
        ['add_channel', { instrument: 'Pad' }],
        ...[['C4', 1], ['D#4', 1], ['G4', 1], ['G#3', 17], ['C4', 17], ['D#4', 17]].map(([pitch, start]) => ['add_note', { channel: 'Pad', pitch, start, length: 16, velocity: 80 }]),
        ['open_view', { view: 'Channel rack' }],
        ['route_channel', { channel: 'Pluck', insert: 5 }],
        ['open_view', { view: 'Mixer' }],
        ['add_effect', { insert: 5, effect: 'Fruity Reeverb 2' }],
        ['add_effect', { insert: 5, effect: 'Fruity Delay 3' }],
      ],
      say: 'The echo on the bells… okay, this is actually beautiful.',
    },
    {
      move: 'Direct instruction',
      coach: 'Last producer trick: the **drop**. Hold the drums back so they hit harder when they arrive. In the Playlist, drag the **Trap** clips from bars **1** and **2** to bars **5** and **6**, and paint **Melody** at bar **5**. Now the bells play alone for two bars and the beat slams in at bar 3. Press **play** to hear it from the top.',
      actions: [
        ['open_view', { view: 'Playlist' }],
        ['move_clip', { track: 1, bar: 1, to_bar: 5 }],
        ['move_clip', { track: 1, bar: 2, to_bar: 6 }],
        ['place_clip', { pattern: 'Melody', track: 2, bar: 5 }],
        ['play', { on: true }],
      ],
      say: 'THE DROP. The drums hitting after the bells gave me chills. 🔥',
    },
    {
      move: 'Reflection',
      coach: 'It does, and every check passes. Quick question: the tempo never changed, so **why did moving the snare from 5 + 13 to 9 make the beat feel slower?**',
      actions: [],
      say: 'Because I hear the beat from the snare. With one snare per bar it counts half as fast, while the hats still run at full speed.',
    },
    {
      move: 'Confirmation',
      coach: 'Perfect. Half-time snare, syncopated kick, fast hats and an 808 locked to the kick: that\'s the whole trap recipe, and the bells and the drop turn it into a track. Try a **hi-hat roll** next, or move one kick to see how the bounce changes.',
      actions: [],
      say: null,
    },
  ],
};

// Photoshop · Video Thumbnail That Pops. The learner adds the white sticker
// outline before cutting the creator out, so the Stroke draws a box around
// the whole photo. The coach diagnoses it from the screen and explains why:
// a layer style follows the layer's visible edge, and a mask changes that edge.
export const PS_EXAMPLE = {
  task: 'ps-thumbnail',
  opener: 'Hi! I\'m making a thumbnail for my travel video, but it looks flat next to the ones in my feed. How do people make them pop?',
  steps: [
    {
      move: 'Plan',
      coach: 'A thumbnail has to read at the size of a postage stamp, so we\'ll go big and bold in four moves: **cut her out**, give her a **sticker outline**, add a **huge title**, then **boost the city**. Start in the Layers panel: click the **Creator** layer so it\'s the one we edit.',
      actions: [['select_layer', { layer: 'Creator' }]],
      say: 'Creator is highlighted. It\'s the photo with the yellow background, sitting on top of the city.',
    },
    {
      move: 'Exploration',
      coach: 'Good. That white sticker outline is a layer style. Click the **fx** button at the bottom of the Layers panel and try a white **Stroke**, about **8 px**.',
      actions: [['add_style', { layer: 'Creator', style: 'stroke', size: 8, color: '#ffffff' }]],
      say: 'Hmm. I got a white box around the whole photo, not around her. The yellow background is still there too.',
    },
    {
      move: 'Diagnosis',
      coach: 'Good eye. Look at the canvas: the outline traces the **photo\'s rectangle**, because a Stroke follows the layer\'s *visible edge*, and right now the whole yellow backdrop is visible. Change the edge, not the stroke. With Creator still selected, choose **Select ▸ Subject**, then click **Add layer mask** (◐). The stroke you already added should follow along.',
      actions: [['select_subject', {}], ['add_mask', { layer: 'Creator' }]],
      say: 'Whoa, the outline jumped to her shape, flowers and all. It looks like a sticker now!',
    },
    {
      move: 'Direct instruction',
      coach: 'Now the title. Choose the **Type** tool, click in the empty sky on the left and type **I TRIED IT** in **Impact** at about **110 px**, in a bright yellow like **#ffd23f**. Then use **fx ▸ Stroke** again to give it an **8 px black** outline, so it reads on any background.',
      actions: [
        ['add_text', { text: 'I TRIED IT', x: 60, y: 220, size: 110, color: '#ffd23f', font: 'Impact', weight: 400, name: 'Title' }],
        ['add_style', { layer: 'Title', style: 'stroke', size: 8, color: '#000000' }],
      ],
      say: 'It\'s HUGE, but you can read it instantly. The yellow matches the flowers.',
    },
    {
      move: 'Explanation',
      coach: 'The city looks a bit flat next to her. Click the **Background** layer and add a **Vibrance** adjustment at **+50**, **clipped** to the Background (Alt-click between the layers). Clipping matters: Vibrance on its own changes everything below it, and her skin tones would shift too.',
      actions: [
        ['select_layer', { layer: 'Background' }],
        ['add_adjustment', { type: 'Vibrance', vibrance: 50, clip: true }],
      ],
      say: 'The city lights look neon now, and she still looks natural. That\'s the clipping, right?',
    },
    {
      move: 'Feedback',
      coach: 'Exactly right. Every check is green except one: delivering it. Choose **File ▸ Export As**, pick **JPG** and set the width to **1280 px**, the size video sites expect.',
      actions: [['export', { format: 'JPG', quality: 85, width: 1280, name: 'thumbnail' }]],
      say: 'Exported thumbnail.jpg at 1280 × 720. It honestly looks like a real YouTuber\'s thumbnail. 🔥',
    },
    {
      move: 'Reflection',
      coach: 'It does. Quick question: you never touched the Stroke settings again, so **why did the outline jump from the rectangle to her silhouette** when you added the mask?',
      actions: [],
      say: 'Because the stroke follows whatever part of the layer is visible. The mask hid the background, so the visible edge became her outline.',
    },
    {
      move: 'Confirmation',
      coach: 'Perfect. That\'s why pros cut out first and style second, and you can change the mask later without redoing the outline. Next, try a **Drop Shadow** on her for depth, or swap the title colour and watch the outline keep up.',
      actions: [],
      say: null,
    },
  ],
};

export const EXAMPLES = { 'FL Studio': EXAMPLE, Photoshop: PS_EXAMPLE };
