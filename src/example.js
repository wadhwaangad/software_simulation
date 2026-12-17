// A scripted example session that shows how the lab works without an API key.
// The coach's messages are preloaded; the "learner" performs each step through
// the same action API the UI and the simulated learner use, so the window, the
// action chips, the event log and the live rubric all behave as in a real run.
// In the browser a demo pointer glides to each control before it is used (the
// app's locate() says where), and the finished song plays at the end.
//
// Task: Trap Beat at 140 (FL Studio). Following DigitalCoach's session format,
// the learner makes a realistic mistake (a house-style backbeat), and the
// coach diagnoses it from the screen and explains the concept: half-time feel.

const steps = (channel, list) => list.map(step => ['toggle_step', { channel, step }]);

export const EXAMPLE = {
  task: 'fl-trap',
  opener: 'Hi! I want to make a trap beat like the ones on my playlist, but I only know basic four-on-the-floor house beats. Where do I start?',
  steps: [
    {
      move: 'Plan',
      coach: 'Trap is fast and slow at the same time. The tempo sits around **140 BPM**, but the drums move at half that speed. We\'ll build it in four layers: **kick**, **snare**, **hi-hats**, then an **808** bass. First set the tempo: drag the tempo display in the toolbar up to **140**.',
      actions: [['set_tempo', { bpm: 140 }]],
      say: 'The tempo says 140 now. That feels really fast already.',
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
      coach: 'Nice touch. D#2 is in C minor, so it fits. Each 808 starts exactly on a kick, so they punch as one sound. Now let\'s hear it as a song: open the **Playlist**, paint **Trap** on bars **1–4**, switch the transport to **SONG** and press **play**.',
      actions: [
        ['open_view', { view: 'Playlist' }],
        ...[1, 2, 3, 4].map(bar => ['place_clip', { pattern: 'Trap', track: 1, bar }]),
        ['set_mode', { mode: 'song' }],
        ['play', { on: true }],
      ],
      say: 'It\'s playing! It actually sounds like a real trap beat. 🔥',
    },
    {
      move: 'Reflection',
      coach: 'It does, and every check passes. Quick question: the tempo never changed, so **why did moving the snare from 5 + 13 to 9 make the beat feel slower?**',
      actions: [],
      say: 'Because I hear the beat from the snare. With one snare per bar it counts half as fast, while the hats still run at full speed.',
    },
    {
      move: 'Confirmation',
      coach: 'Perfect. Half-time snare, syncopated kick, fast hats and an 808 locked to the kick: that\'s the whole trap recipe. Try a **hi-hat roll** next, or move one kick to see how the bounce changes.',
      actions: [],
      say: null,
    },
  ],
};
