// A scripted example session that shows how the lab works without an API key.
// The coach's messages are preloaded; the "learner" performs each step through
// the same action API the UI and the simulated learner use, so the window, the
// action chips, the event log and the live rubric all behave as in a real run.
//
// Task: SUMIFS Revenue Analysis (DigitalCoach Appendix C, Excel 01). Following
// the paper's session format, the learner makes a realistic mistake, and the
// coach diagnoses it from the screen and explains the concept.

export const EXAMPLE = {
  task: 'excel-sumifs',
  opener: 'Hi! I have the sales log open. I need totals per region and quarter in the table on the right, but I\'ve never used SUMIFS.',
  steps: [
    {
      move: 'Plan',
      coach: 'Let\'s fill the yellow-headed table in **H2:I5** with one formula we can copy everywhere. SUMIFS adds the **Revenue** column only for rows that match a region and a quarter. Start by clicking **H2**, the North / Q1 cell.',
      actions: [['select', { range: 'H2' }]],
      say: 'Okay, I clicked H2.',
    },
    {
      move: 'Direct instruction',
      coach: 'Type this into H2: **=SUMIFS(E2:E16,B2:B16,G2,D2:D16,H1)**. Read it as: sum E where B equals the region in G2 and D equals the quarter in H1.',
      actions: [['enter', { cell: 'H2', text: '=SUMIFS(E2:E16,B2:B16,G2,D2:D16,H1)' }]],
      say: 'It says 1460. Now I\'ll drag it right to fill Q2.',
    },
    {
      move: 'Exploration',
      coach: 'Go ahead, drag the fill handle (the small square at the bottom-right of H2) one cell to the right.',
      actions: [['fill_right', { range: 'H2:I2' }]],
      say: 'Hmm, I2 shows 0. That can\'t be right?',
    },
    {
      move: 'Diagnosis',
      coach: 'Good catch. Look at the formula in **I2**: when you filled right, every reference slid one column, so it now sums column **F**, which is empty, and matches against the wrong columns. The data ranges must stay put; only the labels should move.',
      actions: [['select', { range: 'I2' }]],
      say: 'Oh, I see F2:F16 in there. How do I stop it moving?',
    },
    {
      move: 'Explanation',
      coach: 'Use **$** to lock what shouldn\'t move. **$E$2:$E$16** is fully locked. **$G2** locks the column, so it always reads the region in G. **H$1** locks the row, so it always reads the quarter header. Re-type H2 as **=SUMIFS($E$2:$E$16,$B$2:$B$16,$G2,$D$2:$D$16,H$1)**.',
      actions: [['enter', { cell: 'H2', text: '=SUMIFS($E$2:$E$16,$B$2:$B$16,$G2,$D$2:$D$16,H$1)' }]],
      say: 'Done, H2 still shows 1460.',
    },
    {
      move: 'Direct instruction',
      coach: 'Now fill it right to I2, then select **H2:I5** and fill down (Ctrl+D) to cover all four regions.',
      actions: [['fill_right', { range: 'H2:I2' }], ['fill_down', { range: 'H2:I5' }]],
      say: 'The whole table filled in! Q2 for East is 8940.',
    },
    {
      move: 'Reflection',
      coach: 'Exactly right, and every total checks out. Quick check for you: why did **$G2** need a dollar before the G but not before the 2?',
      actions: [],
      say: 'Because filling right would move it off the region column, but filling down should move it to the next region.',
    },
    {
      move: 'Confirmation',
      coach: 'Perfect. That mixed-reference trick is what lets one formula fill a whole 2-D summary table.',
      actions: [],
      say: null,
    },
  ],
};
