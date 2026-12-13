import { DEFAULT_LEARNER_MODEL } from '../src/learner.js';
import { TASKS } from '../src/tasks.js';

// Each script advances one hint per learner opportunity, regardless of the
// learner's progress. The last hint repeats if the learner needs more turns.
export const pilot = {
  version: 'pilot-v1',
  learnerModel: DEFAULT_LEARNER_MODEL,
  persona: 'novice',
  seeds: [17, 41, 73],
  maxTurns: 10,
  learnerVision: true,
  coachContext: 'actions',
  tasks: {
    'excel-pivot': [
      'On Sales, select the sales table and use Insert > PivotTable to summarize it.',
      'In the fields pane put Region in Rows and Revenue in Values. Read the four totals.',
      'With this PivotTable selected, insert a column or bar chart of the regional totals.',
      'Return to Sales. Enter the region with the largest total in I1.',
      'Create a second PivotTable from the sales table. Use Rep in Rows and Revenue in Values.',
      'Compare the rep totals. Return to Sales and enter the top rep in I2.',
      'Check the regional chart against the first PivotTable and the two answers against their tables.',
    ],
    'excel-fix-lookups': [
      'On Invoice, compare the first description lookup with the code, description and price columns in Catalog.',
      'In C2, look up the code in A2. Lock the Catalog range A2:C9, return its second column and request an exact match.',
      'In D2 use the same exact match and locked range, returning the third column for unit price.',
      'Fill the two repaired formulas down through row 9. Check that each line total equals quantity times its price.',
      'In E10 sum the eight line totals. Check the invoice for errors.',
    ],
    'figma-fix-buttons': [
      'In the Toolbar frame select Save, Share and Export together.',
      'Set the selected buttons to width 120 and height 40. Give them Save’s blue fill, #0D99FF.',
      'Align their top edges. Keep the buttons inside the Toolbar frame.',
      'Space them horizontally with equal edge-to-edge gaps. Compare the X positions and widths in the properties panel.',
    ],
    'figma-onboarding': [
      'Draw a phone-sized frame. Name it Step 1 and add a welcome heading inside it.',
      'To its right create Step 2 as a separate frame with its own heading.',
      'Create a third frame named Step 3 with its own heading.',
      'In the Prototype tab, select Step 1 and connect its On click interaction to Step 2 with Dissolve.',
      'Select Step 2 and connect On click to Step 3 using Smart animate.',
      'Connect Step 3 back to Step 1 on click. Preview the flow and try all three links.',
    ],
    'onshape-plate': [
      'On the Top plane start a sketch. Center a 100 by 60 mm rectangle at the origin.',
      'Finish the rectangle sketch and extrude a new solid 8 mm thick.',
      'Start a Top-plane sketch for the cuts. At the origin draw a circle with diameter 30 mm.',
      'Add four 6 mm diameter circles. Their centers are 40 mm left or right and 20 mm above or below the origin.',
      'Finish the sketch. Extrude it as Remove with a Through all end condition. Check the five holes.',
    ],
    'onshape-fix-plate': [
      'Edit the rectangular outline in Sketch 1. The 80 by 50 mm plate should extend equally on each side of the origin.',
      'Set the rectangle corner to X = -40 and Y = -25. Finish the sketch.',
      'Use Sketch 2 to replace the shallow cut in Extrude 2. Select Remove and set the end condition to Through all.',
      'Check the four hole positions and the centered plate before finishing.',
    ],
    'fl-beat': [
      'In Pattern 1 on the Channel rack, put a kick on steps 1, 5, 9 and 13.',
      'Add a clap or snare on steps 5 and 13. Add hi-hats on steps 3, 7, 11 and 15.',
      'Add a Bass synth from the Browser and open its Piano roll.',
      'Write a four-note bass line within the pattern. Try C2, C2, D#2 and F2 at four different starts.',
      'In the Playlist place this pattern at bars 1 through 4 so the drums and bass play together.',
    ],
    'fl-fix-bassline': [
      'Open the Bass synth Piano roll. Compare the six note pitches with the C minor scale.',
      'The E natural clashes with C minor. Move that note down one semitone to D# without moving it in time.',
      'Move the A natural down one semitone to G#. Compare the rhythm and the other pitches with the starting pattern.',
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
