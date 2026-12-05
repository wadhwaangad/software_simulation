import * as sheet from './sheet.js';
import * as design from './design.js';
import * as daw from './daw.js';
import * as cad from './cad.js';

const BY_APP = { Excel: sheet, Figma: design, 'FL Studio': daw, Onshape: cad };

export function createApp(task, host) {
  const mod = BY_APP[task.app];
  if (!mod) throw new Error(`No simulator for ${task.app}`);
  return mod.create(task, host);
}
