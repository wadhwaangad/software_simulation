import * as daw from './daw.js';
import * as raster from './raster.js';

const BY_APP = { 'FL Studio': daw, Photoshop: raster };

export function createApp(task, host) {
  const mod = BY_APP[task.app];
  if (!mod) throw new Error(`No simulator for ${task.app}`);
  return mod.create(task, host);
}
