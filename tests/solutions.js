// Reference solutions, expressed only through each app's public action API
// (the same actions the UI and the simulated learner use). Every step is a
// plain [action, args] pair, so the benchmark's offline mock can replay it.

export const SOLUTIONS = {
  'fl-beat': [
    ['toggle_step', { channel: 'Kick', steps: [1, 5, 9, 13] }],
    ['toggle_step', { channel: 'Clap', steps: [5, 13] }],
    ['toggle_step', { channel: 'Hat', steps: [3, 7, 11, 15] }],
    ['add_channel', { instrument: 'Bass synth' }],
    ['add_note', { channel: 'Bass synth', pitch: 'C2', start: 1, length: 3 }],
    ['add_note', { channel: 'Bass synth', pitch: 'C2', start: 7, length: 2 }],
    ['add_note', { channel: 'Bass synth', pitch: 'D#2', start: 9, length: 3 }],
    ['add_note', { channel: 'Bass synth', pitch: 'F2', start: 13, length: 4 }],
    ...[1, 2, 3, 4].map(b => ['place_clip', { pattern: 'Pattern 1', track: 1, bar: b }]),
  ],
  'fl-melody': [
    ...[['C5', 1, 2, 100], ['D5', 3, 2, 80], ['E5', 5, 4, 110], ['G5', 9, 2, 90], ['E5', 11, 2, 80], ['D5', 13, 2, 100], ['C5', 15, 2, 70], ['A4', 17, 4, 110]]
      .map(([pitch, start, length, velocity]) => ['add_note', { channel: 'Lead synth', pitch, start, length, velocity }]),
    ['place_clip', { pattern: 'Pattern 1', track: 1, bar: 1 }],
  ],
  'fl-song': [
    ...Array.from({ length: 15 }, (_, i) => ['place_clip', { pattern: 'Beat', track: 1, bar: i + 2 }]),
    ...Array.from({ length: 12 }, (_, i) => ['place_clip', { pattern: 'Bass', track: 2, bar: i + 5 }]),
    ...Array.from({ length: 8 }, (_, i) => ['place_clip', { pattern: 'Melody', track: 3, bar: i + 9 }]),
  ],
  'fl-mixer': [
    ['route_channel', { channel: 'Kick', insert: 1 }],
    ['route_channel', { channel: 'Snare', insert: 2 }],
    ['route_channel', { channel: 'Hat', insert: 3 }],
    ['route_channel', { channel: 'Bass synth', insert: 4 }],
    ['route_channel', { channel: 'Lead synth', insert: 5 }],
    ['add_effect', { insert: 5, effect: 'Fruity Reeverb 2' }],
    ['add_effect', { insert: 2, effect: 'Fruity Delay 3' }],
    ['set_insert_volume', { insert: 3, db: -4 }],
    ['set_insert_volume', { insert: 4, db: -2 }],
  ],
  'fl-fix-groove': [
    ['toggle_step', { channel: 'Kick', steps: [3, 7, 11, 15, 1, 5, 9, 13] }],
    ['toggle_step', { channel: 'Snare', steps: [1, 9, 5, 13] }],
    ['set_tempo', { bpm: 124 }],
  ],
  'fl-fix-bassline': [
    ['edit_note', { channel: 'Bass synth', pitch: 'E2', start: 7, new_pitch: 'D#2' }],
    ['edit_note', { channel: 'Bass synth', pitch: 'A2', start: 15, new_pitch: 'G#2' }],
  ],
  'fl-transpose': [
    ...[['C5', 1], ['E5', 3], ['G5', 5], ['E5', 9], ['D5', 11], ['C5', 13]].map(([pitch, start]) => {
      const up = { C5: 'D5', E5: 'F#5', G5: 'A5', D5: 'E5' }[pitch];
      return ['edit_note', { channel: 'Lead synth', pitch, start, new_pitch: up }];
    }),
    ['edit_note', { channel: 'Lead synth', pitch: 'D5', start: 13, velocity: 124 }],
    ['set_tempo', { bpm: 100 }],
  ],
  'fl-chords': [
    ['add_channel', { instrument: 'Piano' }],
    ...[[1, ['C4', 'E4', 'G4']], [5, ['G3', 'B3', 'D4']], [9, ['A3', 'C4', 'E4']], [13, ['F3', 'A3', 'C4']]]
      .flatMap(([start, notes]) => notes.map(pitch => ['add_note', { channel: 'Piano', pitch, start, length: 4 }])),
    ['place_clip', { pattern: 'Chords', track: 1, bar: 1 }],
  ],
  'fl-fix-mix': [
    ['set_insert_volume', { insert: 'Master', db: 0 }],
    ['set_insert_volume', { insert: 1, db: -1 }],
    ['set_insert_volume', { insert: 2, db: -2 }],
    ['set_insert_volume', { insert: 4, db: -3 }],
    ['set_insert_volume', { insert: 5, db: -1.5 }],
    ['remove_effect', { insert: 7, effect: 'Fruity Reeverb 2' }],
    ['add_effect', { insert: 'Master', effect: 'Fruity Limiter' }],
  ],
  'fl-breakdown': [
    ...[[1, 5], [1, 6], [2, 5], [2, 6], [1, 8]].map(([track, bar]) => ['delete_clip', { track, bar }]),
    ['new_pattern', { name: 'Fill' }],
    ['toggle_step', { channel: 'Snare', steps: [1, 3, 5, 7, 9, 11, 13, 14, 15, 16], pattern: 'Fill' }],
    ['place_clip', { pattern: 'Fill', track: 4, bar: 8 }],
  ],
  'fl-trap': [
    ['set_tempo', { bpm: 140 }],
    ['toggle_step', { channel: 'Snare', step: 9 }],
    ['toggle_step', { channel: 'Kick', steps: [1, 4, 11, 14] }],
    ['toggle_step', { channel: 'Hat', steps: [1, 3, 5, 7, 9, 11, 13, 15] }],
    ['toggle_step', { channel: 'Open hat', step: 16 }],
    ['add_channel', { instrument: '808' }],
    ['add_note', { channel: '808', pitch: 'C2', start: 1, length: 3 }],
    ['add_note', { channel: '808', pitch: 'C2', start: 4, length: 6 }],
    ['add_note', { channel: '808', pitch: 'D#2', start: 11, length: 3 }],
  ],
  'fl-lofi': [
    ['set_tempo', { bpm: 80 }],
    ['set_swing', { percent: 50 }],
    ['add_channel', { instrument: 'Piano' }],
    ...[[1, ['D3', 'F3', 'A3', 'C4']], [17, ['G3', 'B3', 'D4', 'F4']], [33, ['C3', 'E3', 'G3', 'B3']], [49, ['A2', 'C3', 'E3', 'G3']]]
      .flatMap(([start, ns]) => ns.map(pitch => ['add_note', { channel: 'Piano', pitch, start, length: 14, velocity: 70 }])),
  ],
  'fl-arp': [
    ...['A3', 'C4', 'E4'].map(pitch => ['delete_note', { channel: 'Pluck', pitch, start: 1 }]),
    ...Array.from({ length: 16 }, (_, i) => ['add_note', { channel: 'Pluck', pitch: ['A3', 'C4', 'E4', 'A4'][i % 4], start: i + 1, length: 1, velocity: 90 }]),
    ['route_channel', { channel: 'Pluck', insert: 1 }],
    ['add_effect', { insert: 1, effect: 'Fruity Delay 3' }],
  ],
  'fl-bass-follow': [
    ...[['A1', 'E2'], ['F1', 'C2'], ['C2', 'G2'], ['G1', 'D2']].flatMap(([root, fifth], b) => [
      ['add_note', { channel: 'Bass synth', pitch: root, start: b * 16 + 1, length: 6 }],
      ['add_note', { channel: 'Bass synth', pitch: fifth, start: b * 16 + 9, length: 3 }],
      ['add_note', { channel: 'Bass synth', pitch: root, start: b * 16 + 13, length: 2 }],
    ]),
  ],
  'fl-call-response': [
    ...[['D5', 17, 2], ['E5', 19, 2], ['D5', 21, 2], ['B4', 23, 2], ['C5', 25, 8]].map(([pitch, start, length]) => ['add_note', { channel: 'Piano', pitch, start, length }]),
  ],
  'fl-stereo': [
    ['set_channel_pan', { channel: 'Hat', pan: -40 }],
    ['set_channel_pan', { channel: 'Perc', pan: 45 }],
    ['set_channel_pan', { channel: 'Pluck', pan: 25 }],
    ['route_channel', { channel: 'Pluck', insert: 1 }],
    ['add_effect', { insert: 1, effect: 'Fruity Reeverb 2' }],
  ],
  'fl-fix-mud': [
    ...[['C2', 1, 'C3'], ['D#2', 1, 'D#3'], ['G2', 1, 'G3'], ['C3', 17, 'C4'], ['G#2', 17, 'G#3'], ['F2', 17, 'F3']]
      .map(([pitch, start, new_pitch]) => ['edit_note', { channel: 'Pad', pitch, start, new_pitch }]),
    ['add_effect', { insert: 2, effect: 'Fruity Parametric EQ 2' }],
    ['set_insert_volume', { insert: 3, db: -8 }],
  ],
  'fl-fix-overlap': [
    ['delete_note', { channel: 'Lead synth', pitch: 'C5', start: 3 }],
    ['edit_note', { channel: 'Lead synth', pitch: 'E5', start: 5, length: 4 }],
    ['edit_note', { channel: 'Lead synth', pitch: 'G5', start: 9, velocity: 96 }],
  ],
  'fl-cleanup': [
    ['delete_channel', { channel: 'Perc' }],
    ['delete_channel', { channel: 'Clap' }],
    ['delete_pattern', { pattern: 'Pattern 3' }],
    ['rename_pattern', { pattern: 'Pattern 1', name: 'Drums' }],
    ['rename_pattern', { pattern: 'Pattern 2', name: 'Bass' }],
    ['rename_pattern', { pattern: 'Pattern 4', name: 'Lead' }],
    ['move_clip', { track: 1, bar: 3, to_track: 4 }],
    ['move_clip', { track: 2, bar: 3, to_track: 1 }],
    ['move_clip', { track: 3, bar: 3, to_track: 2 }],
  ],
  'fl-release': [
    ...[3, 4, 5, 6].map(bar => ['move_clip', { track: 1, bar, to_bar: bar - 2 }]),
    ['move_clip', { track: 2, bar: 3, to_bar: 1 }],
    ['set_mode', { mode: 'song' }],
    ['new_pattern', { name: 'Crash' }],
    ['toggle_step', { channel: 'Crash', step: 1, pattern: 'Crash' }],
    ['place_clip', { pattern: 'Crash', track: 3, bar: 1 }],
    ['add_effect', { insert: 'Master', effect: 'Fruity Limiter' }],
    ['set_insert_volume', { insert: 'Master', db: -1 }],
  ],

  // ------------------------------------------------------------ Photoshop
  'ps-straighten': [
    ['transform', { layer: 'Background', rotate: 3 }],
    ['crop', { x: 64, y: 40, width: 1472, height: 920 }],
  ],
  'ps-retouch': [
    ['new_layer', { name: 'Retouch' }],
    ['select_tool', { tool: 'heal' }],
    ...[[420, 212], [820, 750], [150, 788], [300, 1000], [470, 350]].map(([x, y]) => ['spot_heal', { x, y, size: 30 }]),
  ],
  'ps-sky': [
    ['select_layer', { layer: 'Background' }],
    ['select_sky', {}],
    ['add_mask', { layer: 'Sunset Sky' }],
    ['select_layer', { layer: 'Background' }],
    ['add_adjustment', { type: 'Photo Filter', filter: 'Warming (85)', density: 40, clip: true }],
  ],
  'ps-color-splash': [
    ['select', { shape: 'ellipse', x: 518, y: 148, width: 566, height: 488 }],
    ['invert_selection', {}],
    ['add_adjustment', { type: 'Black & White' }],
  ],
  'ps-cutout': [
    ['select_subject', {}],
    ['add_mask', { layer: 'Product' }],
    ['add_fill_layer', { kind: 'solid', color: '#f2efea', name: 'Backdrop' }],
    ['reorder_layer', { layer: 'Backdrop', below: 'Product' }],
    ['add_style', { layer: 'Product', style: 'drop shadow', distance: 18, size: 30, opacity: 45 }],
    ['transform', { layer: 'Product', x: 91.5 }],
  ],
  'ps-cleanup-layers': [
    ['delete_layer', { layer: 'Layer 7' }],
    ['delete_layer', { layer: 'Layer 2' }],
    ['delete_layer', { layer: 'Layer 4 copy' }],
    ['rename_layer', { layer: 'Layer 1', name: 'Lake Photo' }],
    ['rename_layer', { layer: 'Rectangle 1', name: 'Sun' }],
    ['rename_layer', { layer: 'Layer 4', name: 'Title' }],
    ['rename_layer', { layer: 'Layer 5', name: 'Subtitle' }],
    ['group_layers', { layers: ['Title', 'Subtitle'], name: 'Text' }],
  ],
  'ps-social-square': [
    ['canvas_size', { width: 1080, height: 1080, anchor: 'center' }],
    ['convert_to_smart', { layer: 'Photo' }],
    ['transform', { layer: 'Photo', scale: 80 }],
    ['transform', { layer: 'Photo', x: -420, y: 0 }],
    ['align', { layer: 'Title', horizontal: 'center' }],
    ['transform', { layer: 'Logo', x: 660, y: 900 }],
  ],
  'ps-fix-exposure': [
    ['add_adjustment', { type: 'Exposure', exposure: 1.3 }],
    ['add_adjustment', { type: 'Photo Filter', filter: 'Warming (85)', density: 50 }],
  ],
  'ps-double-exposure': [
    ['set_layer', { layer: 'Forest', visible: true, blend: 'screen' }],
    ['select_subject', { layer: 'Portrait' }],
    ['add_mask', { layer: 'Forest' }],
    ['select_layer', { layer: 'Portrait' }],
    ['add_adjustment', { type: 'Black & White', clip: true }],
  ],
  'ps-neon': [
    ['add_text', { text: 'OPEN LATE', x: 200, y: 300, size: 140, color: '#ff3ea5', font: 'Impact', weight: 400 }],
    ['add_style', { layer: 'OPEN LATE', style: 'outer glow', size: 32, color: '#ff3ea5', opacity: 85 }],
    ['align', { layer: 'OPEN LATE', horizontal: 'center', vertical: 'middle' }],
  ],
  'ps-fix-watermark': [
    ['set_layer', { layer: 'Logo', blend: 'normal', opacity: 55 }],
    ['transform', { layer: 'Logo', width: 320, height: 320 * 440 / 1200 }],
    ['transform', { layer: 'Logo', x: 1600 - 48 - 320, y: 900 - 48 - 320 * 440 / 1200 }],
  ],
  'ps-before-after': [
    ['duplicate_layer', { layer: 'Photo', name: 'After' }],
    ['add_adjustment', { type: 'Hue/Saturation', saturation: 35, clip: true }],
    ['select', { shape: 'rect', x: 800, y: 0, width: 800, height: 1000 }],
    ['add_mask', { layer: 'After' }],
    ['select_layer', { layer: 'Hue/Saturation 1' }],
    ['add_text', { text: 'BEFORE', x: 60, y: 50, size: 64, color: '#ffffff' }],
    ['add_text', { text: 'AFTER', x: 1320, y: 50, size: 64, color: '#ffffff' }],
  ],
  'ps-thumbnail': [
    ['select_subject', {}],
    ['add_mask', { layer: 'Creator' }],
    ['add_style', { layer: 'Creator', style: 'stroke', size: 8, color: '#ffffff' }],
    ['select_layer', { layer: 'Background' }],
    ['add_adjustment', { type: 'Vibrance', vibrance: 50, clip: true }],
    ['select_layer', { layer: 'Creator' }],
    ['add_text', { text: 'I TRIED IT', x: 60, y: 220, size: 110, color: '#ffd23f', font: 'Impact', weight: 400, name: 'Title' }],
    ['add_style', { layer: 'Title', style: 'stroke', size: 8, color: '#000000' }],
    ['export', { format: 'JPG', quality: 85, width: 1280, name: 'thumbnail' }],
  ],
  'ps-vignette': [
    ['select', { shape: 'ellipse', x: 160, y: 100, width: 1280, height: 800, feather: 80 }],
    ['invert_selection', {}],
    ['add_fill_layer', { kind: 'solid', color: '#000000', name: 'Vignette' }],
    ['set_layer', { layer: 'Vignette', opacity: 45 }],
  ],
  'ps-print-flyer': [
    ['image_size', { ppi: 300, resample: true }],
    ['set_mode', { mode: 'CMYK' }],
    ['canvas_size', { width: 1725, height: 2625, anchor: 'center' }],
    ['transform', { layer: 'Date', x: 160, y: 2380 }],
  ],
  'ps-color-grade': [
    ['add_adjustment', { type: 'Color Balance' }],
    ['set_adjustment', { layer: 'Color Balance 1', tone: 'shadows', cyan_red: -22, yellow_blue: 20 }],
    ['set_adjustment', { layer: 'Color Balance 1', tone: 'highlights', cyan_red: 18, yellow_blue: -16 }],
    ['add_adjustment', { type: 'Brightness/Contrast', contrast: 30 }],
    ['group_layers', { layers: ['Color Balance 1', 'Brightness/Contrast 1'], name: 'Grade' }],
  ],
  'ps-fix-mask': [
    ['invert_mask', { layer: 'Mug' }],
    ['reorder_layer', { layer: 'Shadow', below: 'Mug' }],
    ['set_layer', { layer: 'Backdrop', visible: true }],
  ],
  'ps-color-swap': [
    ['select_subject', {}],
    ['add_adjustment', { type: 'Hue/Saturation', hue: 170 }],
  ],
  'ps-remove-distractions': [
    ['new_layer', { name: 'Cleanup' }],
    ['select', { shape: 'rect', x: 1262, y: 685, width: 86, height: 215 }],
    ['content_aware_fill', {}],
    ['select', { shape: 'rect', x: 1185, y: 740, width: 110, height: 100 }],
    ['content_aware_fill', {}],
  ],
  'ps-poster': [
    ['add_fill_layer', { kind: 'gradient', from_color: '#1a1a40', to_color: '#ff3ea5', angle: 90, name: 'Gradient' }],
    ['set_layer', { layer: 'Band', blend: 'screen' }],
    ['select_layer', { layer: 'Band' }],
    ['add_text', { text: 'NEON TIDES', x: 100, y: 170, size: 140, color: '#ffffff', font: 'Impact', weight: 400, name: 'Headline' }],
    ['align', { layer: 'Headline', horizontal: 'center' }],
    ['add_style', { layer: 'Headline', style: 'drop shadow', distance: 10, size: 20, opacity: 70 }],
    ['add_text', { text: 'FRI 14 MARCH · THE VAULT', x: 100, y: 1150, size: 48, color: '#ffffff', name: 'Details' }],
    ['align', { layer: 'Details', horizontal: 'center' }],
  ],
};
