import { DEFAULT_LEARNER_MODEL } from '../src/learner.js';
import { TASKS } from '../src/tasks.js';

// Every task in the catalogue has a script. Each advances one hint per learner opportunity, regardless of the
// learner's progress. The last hint repeats if the learner needs more turns.
export const pilot = {
  version: 'pilot-v3',
  learnerModel: DEFAULT_LEARNER_MODEL,
  persona: 'novice',
  seeds: [17, 41, 73],
  maxTurns: 10,
  learnerVision: true,
  coachContext: 'actions',
  tasks: {
    'fl-beat': [
      'In Pattern 1 on the Channel rack, put a kick on steps 1, 5, 9 and 13.',
      'Add a clap or snare on steps 5 and 13. Add hi-hats on steps 3, 7, 11 and 15.',
      'Add a Bass synth from the Browser and open its Piano roll.',
      'Write a four-note bass line within the pattern. Try C2, C2, D#2 and F2 at four different starts.',
      'In the Playlist place this pattern at bars 1 through 4 so the drums and bass play together.',
    ],
    'fl-melody': [
      'Open the Lead synth Piano roll in Pattern 1.',
      'Draw at least eight notes using four or more pitches, for example C5, D5, E5, G5 and A4. Make some notes 2 steps long and some 4 steps.',
      'Vary the dynamics: give the notes at least three different velocities, such as 70, 90 and 110.',
      'In the Playlist, place Pattern 1 on track 1 at bar 1.',
    ],
    'fl-song': [
      'In the Playlist, give each pattern its own track: Beat on track 1, Bass on track 2 and Melody on track 3.',
      'Let the Beat play alone at first, then keep painting Beat clips on track 1 through bar 16.',
      'Bring the Bass in at bar 5 on track 2 and paint it through bar 16.',
      'Bring the Melody in at bar 9 on track 3 and paint it through bar 16, so the song builds up.',
    ],
    'fl-mixer': [
      'Route four channels to their own Mixer inserts with the track number box: Kick 1, Snare 2, Hat 3 and Bass synth 4. Lead synth can go to 5.',
      'In the Mixer, put Fruity Reeverb 2 on an insert that has an instrument routed to it, such as the Lead on insert 5.',
      'Put Fruity Delay 3 on another routed insert, such as the Snare on insert 2.',
      'Balance the mix by pulling at least two faders down a few dB. Keep every fader at +3 dB or below.',
    ],
    'fl-fix-groove': [
      'Look at the Kick row in the Groove pattern. It should play only on steps 1, 5, 9 and 13; switch off any other kick steps.',
      'The snare should play only on beats 2 and 4, which are steps 5 and 13. Switch off its other steps and leave the hats alone.',
      'Set the tempo to a house tempo between 120 and 128 BPM, for example 124.',
    ],
    'fl-fix-bassline': [
      'Open the Bass synth Piano roll. Compare the six note pitches with the C minor scale.',
      'The E natural clashes with C minor. Move that note down one semitone to D# without moving it in time.',
      'Move the A natural down one semitone to G#. Compare the rhythm and the other pitches with the starting pattern.',
    ],
    'fl-transpose': [
      'Open the Lead synth Piano roll in the Hook pattern. A whole step is 2 semitones.',
      'Move every note up 2 semitones without moving it in time: C5 to D5, E5 to F#5, G5 to A5 and D5 to E5.',
      'Double-click the last note and set its velocity to 120 or more.',
      'Set the tempo to 100 BPM.',
    ],
    'fl-chords': [
      'Add a Piano from the Browser and open its Piano roll in the Chords pattern.',
      'On step 1 draw a C major chord (C4, E4, G4) 4 steps long. On step 5 draw G major (G3, B3, D4).',
      'On step 9 draw A minor (A3, C4, E4) and on step 13 draw F major (F3, A3, C4), each lasting 4 steps.',
      'In the Playlist, place the Chords pattern on track 1 at bar 1.',
    ],
    'fl-fix-mix': [
      'Open the Mixer. Pull the Master fader down to 0 dB.',
      'Pull every insert fader that sits above 0 dB down to 0 dB or a little below. Do not mute or silence any channel.',
      'Find the insert that has nothing routed to it but still has a plugin, and remove that plugin.',
      'Add Fruity Limiter to the Master insert.',
    ],
    'fl-breakdown': [
      'In the Playlist, delete the Drums and Bass clips in bars 5 and 6 so only the Lead plays there.',
      'Delete the Drums clip in bar 8 too.',
      'Create a new pattern named Fill and put a snare roll in it: at least 8 snare steps.',
      'Place the Fill pattern at bar 8 on an empty track of its own, such as track 4.',
    ],
    'fl-trap': [
      'Set the tempo to 140 BPM. In the Trap pattern, put kicks on steps 1, 4, 11 and 14.',
      'For a half-time feel, put the snare only on step 9.',
      'Put the closed Hat on every odd step (1, 3 … 15) and an Open hat on step 16.',
      'Add an 808 from the Browser and open its Piano roll.',
      'Draw three 808 notes that start on kick steps: C2 on step 1, C2 on step 4 and D#2 on step 11.',
    ],
    'fl-lofi': [
      'Set the tempo to around 80 BPM and the swing to about 50%.',
      'Add a Piano from the Browser and open its Piano roll.',
      'At step 1 draw Dm7 (D3, F3, A3, C4) and at step 17 draw G7 (G3, B3, D4, F4). Make each note 14 steps long at velocity 70.',
      'At step 33 draw Cmaj7 (C3, E3, G3, B3) and at step 49 draw Am7 (A2, C3, E3, G3), also 14 steps long at velocity 70.',
    ],
    'fl-arp': [
      'Open the Pluck Piano roll and delete the three notes of the held A minor chord.',
      'Draw one-step notes A3, C4, E4 and A4 on steps 1 to 4, so they climb.',
      'Repeat that four-note shape on steps 5–8, 9–12 and 13–16 so every step has one note.',
      'Route the Pluck to its own Mixer insert, for example insert 1, and put Fruity Delay 3 on that insert.',
    ],
    'fl-bass-follow': [
      'Open the Bass synth Piano roll. The ghost notes show the Pad chords: Am, F, C and G, one per bar.',
      'Put each chord root low on the first step of its bar: A1 on step 1, F1 on step 17, C2 on step 33 and G1 on step 49.',
      'Add at least one more note in each bar using that chord\'s root or fifth: E2 in bar 1, C2 in bar 2, G2 in bar 3 and D2 in bar 4.',
      'Make sure every bass note stays below C3.',
    ],
    'fl-call-response': [
      'Leave the Lead alone. Open the Piano\'s Piano roll and look at bar 2, steps 17 to 32.',
      'Start the answer on step 17 with white-key notes only, for example D5, E5, D5 and B4, two steps each.',
      'End the answer on C5 at step 25, lasting at least 4 steps.',
    ],
    'fl-stereo': [
      'In the Channel rack, turn the Hat PAN knob to about 40% left.',
      'Turn the Perc PAN knob to about 45% right, the opposite side from the Hat.',
      'Move the Pluck about 25% off-centre. Leave the Kick, Snare and Bass synth centred.',
      'Route the Pluck to its own Mixer insert and add Fruity Reeverb 2 there.',
    ],
    'fl-fix-mud': [
      'Open the Pad Piano roll. Its chords sit in the same octave as the bass.',
      'Move each of the six Pad notes up exactly 12 semitones without changing when they start or how long they last.',
      'In the Mixer, put Fruity Parametric EQ 2 on insert 2, the Bass synth insert.',
      'Pull the Pad insert (insert 3) fader down to about −8 dB.',
    ],
    'fl-fix-overlap': [
      'Open the Lead synth Piano roll. The melody should be C5, E5, G5, E5 and D5 on steps 1, 5, 9, 13 and 15.',
      'Delete the extra C5 that sits on top of the first one at step 3.',
      'Shorten the E5 on step 5 to 4 steps.',
      'Raise the quiet G5 on step 9 to a velocity of about 96.',
    ],
    'fl-cleanup': [
      'Delete the Perc and Clap channels, which are never used (right-click the channel name ▸ Delete).',
      'Delete the empty Pattern 3.',
      'Rename Pattern 1 to Drums, Pattern 2 to Bass and Pattern 4 to Lead.',
      'In bar 3 the clips are on the wrong tracks. Move them so each track holds one pattern, keeping each clip in bar 3.',
    ],
    'fl-release': [
      'The song starts at bar 3. Move every clip two bars earlier so the song begins at bar 1.',
      'Switch the transport to SONG mode.',
      'Make a new pattern named Crash with a Crash on step 1, and place it at bar 1 on an empty track.',
      'Add Fruity Limiter as the last effect on the Master and set the Master fader to about −1 dB.',
    ],
    'ps-straighten': [
      'Select the Background layer. In Properties, set the rotation angle to +3 degrees to level the horizon.',
      'Choose the Crop tool and crop away the transparent corners: about x 64, y 40, width 1472, height 920.',
      'Check that the crop keeps 16:10 proportions and is at least 1300 px wide.',
    ],
    'ps-retouch': [
      'In the Layers panel, add a new empty layer above Background and name it Retouch.',
      'Choose the Spot Healing Brush. Keep Sample All Layers on and set the size to about 30 px.',
      'With Retouch selected, click each of the five blemishes once: forehead, both cheeks, near the nose and the chin.',
      'Check that no heal touches the eyes and that the Background layer itself has no heals.',
    ],
    'ps-sky': [
      'Select the Background layer, then choose Select ▸ Sky.',
      'Select the Sunset Sky layer and add a layer mask from that selection.',
      'Select the Background again. Add a Photo Filter adjustment with Warming (85) at about 40% density.',
      'Clip the Photo Filter to the Background (right-click ▸ Create Clipping Mask) so the sky stays untinted.',
    ],
    'ps-color-splash': [
      'Choose the Elliptical Marquee and draw an ellipse around the red umbrella, with a little room to spare.',
      'Choose Select ▸ Inverse so everything except the umbrella is selected.',
      'Add a Black & White adjustment layer. The selection becomes its mask, so the umbrella keeps its colour.',
    ],
    'ps-cutout': [
      'With the Product layer selected, choose Select ▸ Subject, then add a layer mask.',
      'Add a Solid Color fill layer in a light colour such as #f2efea and drag it below the Product layer.',
      'Give the Product a Drop Shadow with the fx button.',
      'Move the Product so the sneaker is centred horizontally on the canvas. Moving it about 91 px right does this.',
    ],
    'ps-cleanup-layers': [
      'Delete the two empty layers, Layer 7 and Layer 2.',
      'Delete the hidden duplicate of the title, Layer 4 copy.',
      'Rename the rest descriptively: Layer 1 to Lake Photo, Rectangle 1 to Sun, Layer 4 to Title and Layer 5 to Subtitle.',
      'Select the two text layers, Title and Subtitle, and group them as Text.',
    ],
    'ps-social-square': [
      'Choose Image ▸ Canvas Size and set 1080 × 1080 px with the centre anchor.',
      'Right-click the Photo layer and choose Convert to Smart Object.',
      'Scale the Photo to 80% so it covers the square, then move it to x −420, y 0.',
      'Center the Title horizontally with the Align buttons. Move the Logo inside the square, at least 40 px from every edge.',
    ],
    'ps-fix-exposure': [
      'This photo is about 1.3 stops too dark. Add an Exposure adjustment layer.',
      'Set Exposure to about +1.3 in the Properties panel.',
      'Add a Photo Filter adjustment layer with a warming filter to cancel the blue cast.',
      'Set its density to about 50%. Leave the Background pixels unchanged.',
    ],
    'ps-double-exposure': [
      'Show the Forest layer with its eye icon and set its blend mode to Screen.',
      'Select the Portrait layer and choose Select ▸ Subject.',
      'Select the Forest layer and add a layer mask from that selection.',
      'Select the Portrait and add a Black & White adjustment clipped to it.',
    ],
    'ps-neon': [
      'Add a text layer that says OPEN LATE at 140 px in a bright hot pink such as #ff3ea5.',
      'Use the fx button to add an Outer Glow of about 32 px in the same pink.',
      'Center the text horizontally and vertically with the Align buttons.',
    ],
    'ps-fix-watermark': [
      'Select the Logo layer. Change its blend mode from Multiply to Normal and set its opacity to about 55%.',
      'Scale the Logo to 320 px wide, keeping its proportions so it is not distorted.',
      'Move the Logo to the bottom-right corner, about 48 px from the right and bottom edges.',
    ],
    'ps-before-after': [
      'Duplicate the Photo layer and name the copy After.',
      'Add a Hue/Saturation adjustment clipped to After and raise Saturation to about +35.',
      'Draw a rectangular selection over the right half (x 800, width 800) and add a layer mask to After.',
      'Add a BEFORE text label on the left half and an AFTER label on the right half.',
    ],
    'ps-thumbnail': [
      'Select the Creator layer and use Select ▸ Subject, then add a layer mask.',
      'Add a white Stroke of 8 px to the Creator with the fx button.',
      'Select the Background and add a Vibrance adjustment at +50 clipped to the Background.',
      'Select the Creator and add a title of at least 96 px on the left half. Give it a Stroke.',
      'Choose File ▸ Export As, JPG, 1280 px wide.',
    ],
    'ps-vignette': [
      'Draw an Elliptical Marquee over the middle of the picture with Feather set to 80 px.',
      'Choose Select ▸ Inverse so only the edges are selected.',
      'Add a black Solid Color fill layer named Vignette. The selection becomes its mask.',
      'Set the Vignette layer\'s opacity to about 45%.',
    ],
    'ps-print-flyer': [
      'Open Image ▸ Image Size, keep Resample on and set the resolution to 300 ppi.',
      'Convert the document to CMYK under Image ▸ Mode.',
      'Open Canvas Size and set 1725 × 2625 px, anchored in the centre, to add the bleed.',
      'Move the Date layer so it is at least 112 px from every edge, for example x 160, y 2380.',
    ],
    'ps-color-grade': [
      'Add a Color Balance adjustment layer.',
      'Set Shadows to Cyan/Red −22 and Yellow/Blue +20.',
      'Set Highlights to Cyan/Red +18 and Yellow/Blue −16.',
      'Add Brightness/Contrast with Contrast +30, then group both adjustment layers as Grade.',
    ],
    'ps-fix-mask': [
      'Select the Mug layer\'s mask and invert it (Ctrl+I) so the mug shows.',
      'Drag the Shadow layer below the Mug, so it sits between the Backdrop and the Mug.',
      'Turn the Backdrop\'s eye icon back on.',
    ],
    'ps-color-swap': [
      'With the photo selected, choose Select ▸ Subject to select the mug.',
      'Add a Hue/Saturation adjustment layer. The selection becomes its mask.',
      'Set Hue to about +170 so the red turns teal.',
    ],
    'ps-remove-distractions': [
      'Add a new empty layer named Cleanup above the Background and keep it selected.',
      'Draw a rectangle tightly around the man on the right with a little room to spare, then use Edit ▸ Content-Aware Fill.',
      'Draw a tight rectangle around the girl and her dog to his left and use Content-Aware Fill again.',
    ],
    'ps-poster': [
      'Add a Gradient Fill layer with two colours, such as dark blue #1a1a40 and pink #ff3ea5, and keep it under the Band.',
      'Set the Band layer\'s blend mode to Screen so the gradient tints it.',
      'Add a headline of about 140 px, centre it horizontally in the top third, and give it a Drop Shadow.',
      'Add a details line such as the date and venue at about 48 px, centred in the bottom third.',
    ],
  },
};

export function makeSchedule(coaches) {
  const conditions = [
    { condition: 'uncoached', coachModel: null },
    { condition: 'scripted', coachModel: null },
    ...coaches.map(coachModel => ({ condition: 'candidate', coachModel })),
  ];
  const episodes = [];
  for (const taskId of Object.keys(pilot.tasks)) {
    const task = TASKS.find(t => t.id === taskId);
    if (!task) throw new Error('Unknown pilot task ' + taskId);
    for (const seed of pilot.seeds) {
      // Rotate order across matched blocks to distribute time-of-run effects.
      const offset = (episodes.length / conditions.length) % conditions.length;
      for (let i = 0; i < conditions.length; i++) {
        const entry = conditions[(i + offset) % conditions.length];
        episodes.push({ id: String(episodes.length + 1).padStart(3, '0'), taskId, app: task.app, seed, ...entry });
      }
    }
  }
  return episodes;
}
