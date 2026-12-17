// Photographs for the raster editor. Every photo is a stock or public-domain
// image (CC0 / public domain, from Wikimedia Commons; see `credit` on each
// entry and assets/photos/CREDITS.md), cropped to the editor's native size.
// Each declares named regions in normalized image coordinates (u = x / width,
// v = y / height): the subject for Select Subject, the sky for Select Sky,
// blemishes, distractions and so on. Graders use the regions, so a task can
// check that a mask really follows the subject without reading pixels.

const TAU = Math.PI * 2;

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export const ellipsePoly = (cx, cy, rx, ry, n = 28) => Array.from({ length: n }, (_, i) => [cx + rx * Math.cos(i / n * TAU), cy + ry * Math.sin(i / n * TAU)]);
export const rectPoly = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

// ------------------------------------------------------------ photo loading
// Photos load in the background as soon as this module is imported in a
// browser. Until one arrives the editor shows a placeholder and repaints when
// it is ready; tests and graders never need the pixels.
const loaded = new Map();
const listeners = new Set();
let started = false;
const pending = [];
function startLoading() {
  if (started || typeof Image === 'undefined') return;
  started = true;
  for (const [key, def] of Object.entries(IMAGES)) {
    if (!def.photo) continue;
    const img = new Image();
    img.decoding = 'async';
    pending.push(new Promise(done => {
      img.onload = () => { loaded.set(key, img); listeners.forEach(fn => fn(key)); done(); };
      img.onerror = () => done();
    }));
    img.src = new URL(`../../assets/photos/${key}.jpg`, import.meta.url).href;
  }
}
export function photoImage(key) { startLoading(); return loaded.get(key) || null; }
export function photosLoaded() { return loaded.size; }
export function onPhotoLoad(fn) { listeners.add(fn); startLoading(); return () => listeners.delete(fn); }
// Resolves once every photo has loaded or failed (used before screenshots).
export function photosReady() { startLoading(); return Promise.all(pending); }

// ------------------------------------------------------------------ images
// Each entry: { w, h, photo, regions: { name: polygon in u,v }, credit, blemishes?, distractions?, meta? }
// meta.tilt: degrees the photo was rotated by, so rotating the layer by -tilt levels it.
export const IMAGES = {};

// Seascape whose horizon rises 3° to the right (rotated when prepared).
IMAGES.coast = {
  w: 1600, h: 1000, photo: true,
  meta: {"tilt": -3},
  regions: {  },
  credit: {"title": "Ocean view towards the pale yellow horizon (Unsplash).jpg", "creator": "Colin Maynard invent", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Ocean_view_towards_the_pale_yellow_horizon_(Unsplash).jpg"},
};

// Close-up portrait; five blemishes were painted onto the photo at the spots listed.
IMAGES.portrait = {
  w: 1000, h: 1250, photo: true,
  blemishes: [{"u": 0.42, "v": 0.17, "r": 0.012}, {"u": 0.82, "v": 0.6, "r": 0.013}, {"u": 0.15, "v": 0.63, "r": 0.012}, {"u": 0.3, "v": 0.8, "r": 0.011}, {"u": 0.47, "v": 0.28, "r": 0.009}],
  regions: { eyeL: ellipsePoly(0.18, 0.38, 0.125, 0.045), eyeR: ellipsePoly(0.665, 0.364, 0.135, 0.045) },
  credit: {"title": "Face portrait (Unsplash).jpg", "creator": "William Stitt willpower", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Face_portrait_(Unsplash).jpg"},
};

// Valley under a dull overcast sky; the sky region follows the traced skyline.
IMAGES.valley = {
  w: 1600, h: 1000, photo: true,
  regions: { sky: [[0,0],[1,0],[1.0,0.244],[0.9844,0.2462],[0.9688,0.2433],[0.9531,0.235],[0.9375,0.2245],[0.9219,0.2179],[0.9062,0.221],[0.8906,0.2304],[0.875,0.23],[0.8594,0.2374],[0.8438,0.2396],[0.8281,0.24],[0.8125,0.2371],[0.7969,0.2645],[0.7812,0.2687],[0.7656,0.2729],[0.75,0.2766],[0.7344,0.2802],[0.7188,0.2884],[0.7031,0.2981],[0.6875,0.2983],[0.6719,0.298],[0.6562,0.298],[0.6406,0.2936],[0.625,0.2815],[0.6094,0.2776],[0.5938,0.28],[0.5781,0.2783],[0.5625,0.2781],[0.5469,0.2815],[0.5312,0.2778],[0.5156,0.2636],[0.5,0.2461],[0.4844,0.2492],[0.4688,0.2487],[0.4531,0.2511],[0.4375,0.2559],[0.4219,0.2561],[0.4062,0.2506],[0.3906,0.2373],[0.375,0.2149],[0.3594,0.1965],[0.3438,0.1913],[0.3281,0.1918],[0.3125,0.1862],[0.2969,0.1771],[0.2812,0.1756],[0.2656,0.173],[0.25,0.174],[0.2344,0.173],[0.2188,0.172],[0.2031,0.1696],[0.1875,0.1682],[0.1719,0.1668],[0.1562,0.1621],[0.1406,0.1498],[0.125,0.1564],[0.1094,0.156],[0.0938,0.1022],[0.0781,0.0745],[0.0625,0.0713],[0.0469,0.0722],[0.0312,0.061],[0.0156,0.0552],[0.0,0.0637]] },
  credit: {"title": "Shallow mountain valley (Unsplash).jpg", "creator": "Torsten Muller neptunian", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Shallow_mountain_valley_(Unsplash).jpg"},
};

// Sunset sky for sky replacement.
IMAGES.sunsetSky = {
  w: 1600, h: 1000, photo: true,
  regions: {  },
  credit: {"title": "Cherepovets sunset (Unsplash).jpg", "creator": "Ant Rozetsky rozetsky", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Cherepovets_sunset_(Unsplash).jpg"},
};

// Woman with a red paper umbrella on a teak bridge; the umbrella was traced by colour.
IMAGES.street = {
  w: 1400, h: 1000, photo: true,
  regions: { umbrella: [[0.4236,0.239],[0.4229,0.257],[0.4121,0.277],[0.4057,0.277],[0.4029,0.303],[0.395,0.305],[0.3879,0.328],[0.3921,0.329],[0.39,0.357],[0.3829,0.358],[0.3814,0.388],[0.3879,0.389],[0.3886,0.418],[0.3829,0.419],[0.3814,0.425],[0.3907,0.426],[0.39,0.457],[0.3979,0.458],[0.4129,0.497],[0.4129,0.512],[0.4214,0.512],[0.4364,0.533],[0.4364,0.547],[0.4479,0.547],[0.4557,0.554],[0.4571,0.569],[0.4657,0.571],[0.4679,0.581],[0.4807,0.588],[0.4957,0.584],[0.4979,0.598],[0.5029,0.603],[0.5386,0.615],[0.5636,0.614],[0.5971,0.622],[0.6007,0.613],[0.6257,0.611],[0.6264,0.606],[0.665,0.591],[0.665,0.58],[0.6721,0.573],[0.6971,0.57],[0.6986,0.561],[0.7064,0.556],[0.7121,0.543],[0.725,0.536],[0.7293,0.52],[0.7343,0.518],[0.7343,0.507],[0.7407,0.506],[0.7421,0.496],[0.7479,0.494],[0.7514,0.48],[0.7514,0.456],[0.7629,0.451],[0.7629,0.446],[0.7571,0.443],[0.7629,0.403],[0.7579,0.32],[0.7536,0.319],[0.75,0.288],[0.7436,0.288],[0.7386,0.278],[0.7386,0.26],[0.7314,0.256],[0.7286,0.246],[0.7193,0.243],[0.7186,0.231],[0.7093,0.231],[0.6836,0.204],[0.6829,0.194],[0.67,0.194],[0.6479,0.179],[0.6086,0.166],[0.56,0.163],[0.53,0.167],[0.5293,0.162],[0.525,0.162],[0.5243,0.172],[0.4886,0.186],[0.4571,0.211],[0.4343,0.238]] },
  credit: {"title": "Pathein Umbrella.jpg", "creator": "Sasint on Pixabay", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Pathein_Umbrella.jpg"},
};

// Sneaker held up against the sky; the subject (shoe and hand) was traced with a segmentation model.
IMAGES.sneaker = {
  w: 1400, h: 1000, photo: true,
  regions: { subject: [[0.7314,0.509],[0.7114,0.494],[0.6857,0.484],[0.5836,0.466],[0.5586,0.452],[0.5564,0.432],[0.5436,0.407],[0.5371,0.403],[0.5143,0.407],[0.5029,0.401],[0.5021,0.37],[0.4979,0.361],[0.4614,0.35],[0.45,0.332],[0.4343,0.332],[0.42,0.263],[0.4164,0.26],[0.3914,0.281],[0.3543,0.327],[0.3357,0.34],[0.3164,0.346],[0.2829,0.342],[0.2686,0.332],[0.2379,0.287],[0.2243,0.284],[0.2186,0.288],[0.21,0.314],[0.2221,0.364],[0.2221,0.381],[0.2093,0.42],[0.2093,0.432],[0.1821,0.452],[0.1521,0.492],[0.1364,0.528],[0.13,0.568],[0.1357,0.592],[0.1457,0.609],[0.1907,0.638],[0.2286,0.649],[0.2407,0.648],[0.2543,0.663],[0.2764,0.708],[0.2943,0.775],[0.2964,0.826],[0.3157,0.934],[0.3221,0.999],[0.4307,0.999],[0.425,0.974],[0.4286,0.939],[0.4679,0.868],[0.4857,0.846],[0.4907,0.831],[0.515,0.789],[0.5207,0.755],[0.5586,0.725],[0.6071,0.641],[0.6836,0.605],[0.7243,0.573],[0.7329,0.561],[0.7393,0.542]] },
  credit: {"title": "Daniel Chen 2017 (Unsplash).jpg", "creator": "Daniel Chen d_che", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Daniel_Chen_2017_(Unsplash).jpg"},
};

// Cabin in a snowy valley.
IMAGES.cabin = {
  w: 1400, h: 1000, photo: true,
  regions: {  },
  credit: {"title": "Crested Butte, Colorado - Teddy Kelley 2017-01-11 (Unsplash).jpg", "creator": "Teddy Kelley teddykelley", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Crested_Butte,_Colorado_-_Teddy_Kelley_2017-01-11_(Unsplash).jpg"},
};

// Misty pine forest.
IMAGES.forest = {
  w: 1200, h: 1500, photo: true,
  regions: {  },
  credit: {"title": "Mixed coniferous forest under a pale sky (Unsplash).jpg", "creator": "Ian Keefe iankeefe", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Mixed_coniferous_forest_under_a_pale_sky_(Unsplash).jpg"},
};

// Side profile; the subject was traced with a segmentation model.
IMAGES.profile = {
  w: 1200, h: 1500, photo: true,
  regions: { subject: [[0.7333,0.0],[0.0,0.0],[0.0,0.9993],[0.18,0.9993],[0.19,0.984],[0.24,0.9633],[0.2792,0.9367],[0.3342,0.8733],[0.3567,0.864],[0.4033,0.8587],[0.4242,0.844],[0.4367,0.8073],[0.4642,0.7773],[0.4708,0.76],[0.4708,0.7373],[0.4583,0.702],[0.4633,0.6813],[0.4825,0.6693],[0.5442,0.6547],[0.5617,0.642],[0.5725,0.6247],[0.5725,0.598],[0.5492,0.544],[0.5383,0.4993],[0.535,0.4567],[0.5425,0.4327],[0.5825,0.388],[0.5975,0.3533],[0.6567,0.2867],[0.6692,0.266],[0.7075,0.2367],[0.7058,0.152],[0.7358,0.076],[0.7417,0.07],[0.8075,0.07],[0.8167,0.064],[0.8167,0.056],[0.8075,0.0473],[0.7467,0.0187]] },
  credit: {"title": "Ceremonial Outfits (Unsplash).jpg", "creator": "Doug Swinson dougswinson", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Ceremonial_Outfits_(Unsplash).jpg"},
};

// Red brick wall.
IMAGES.brick = {
  w: 1200, h: 800, photo: true,
  regions: {  },
  credit: {"title": "Brick Wall Tarks.jpg", "creator": "railyaal", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Brick_Wall_Tarks.jpg"},
};

// City skyline at blue hour.
IMAGES.city = {
  w: 2400, h: 1350, photo: true,
  regions: {  },
  credit: {"title": "Taipei city.jpg", "creator": "tingyaoh", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Taipei_city.jpg"},
};

// Lake landscape.
IMAGES.lake = {
  w: 1600, h: 1000, photo: true,
  regions: {  },
  credit: {"title": "Lake Bled-2895408.jpg", "creator": "roberthumar", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Lake_Bled-2895408.jpg"},
};

// Excited person for a thumbnail; the subject was traced with a segmentation model.
IMAGES.creator = {
  w: 900, h: 1000, photo: true,
  regions: { subject: [[0.2622,0.178],[0.23,0.216],[0.2167,0.242],[0.2378,0.283],[0.2567,0.34],[0.2767,0.368],[0.28,0.396],[0.2611,0.427],[0.26,0.439],[0.2844,0.46],[0.3156,0.458],[0.3322,0.482],[0.33,0.533],[0.3478,0.559],[0.3522,0.599],[0.37,0.65],[0.3611,0.758],[0.3444,0.774],[0.2267,0.838],[0.1422,0.864],[0.0811,0.891],[0.0422,0.933],[0.0289,0.959],[0.0178,0.999],[0.9989,0.999],[0.9989,0.903],[0.9889,0.899],[0.9689,0.872],[0.9444,0.85],[0.8956,0.822],[0.7867,0.774],[0.7067,0.748],[0.6433,0.735],[0.6333,0.726],[0.6389,0.671],[0.6489,0.645],[0.6611,0.629],[0.6922,0.624],[0.7333,0.569],[0.7489,0.575],[0.7656,0.603],[0.78,0.603],[0.8056,0.576],[0.8267,0.541],[0.8533,0.543],[0.88,0.532],[0.89,0.502],[0.88,0.463],[0.8633,0.449],[0.8533,0.419],[0.8367,0.408],[0.8311,0.398],[0.8089,0.394],[0.7811,0.365],[0.7756,0.335],[0.7811,0.319],[0.7789,0.284],[0.7933,0.268],[0.7956,0.258],[0.7844,0.237],[0.7789,0.207],[0.7678,0.189],[0.7367,0.16],[0.6822,0.14],[0.6522,0.156],[0.5989,0.167],[0.5633,0.136],[0.5322,0.118],[0.4978,0.114],[0.4756,0.119],[0.4567,0.114],[0.43,0.128],[0.4211,0.128],[0.4133,0.122],[0.4089,0.108],[0.4022,0.105],[0.3856,0.112],[0.3667,0.154],[0.3122,0.155]] },
  credit: {"title": "Mother Nature, Summer (Unsplash).jpg", "creator": "Autumn Goodman auttgood", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Mother_Nature,_Summer_(Unsplash).jpg"},
};

// Red mug on a plain backdrop; the mug was traced with a segmentation model.
IMAGES.mug = {
  w: 1200, h: 900, photo: true,
  regions: { subject: [[0.3433,0.0967],[0.335,0.1133],[0.3333,0.15],[0.31,0.1622],[0.2925,0.1767],[0.2775,0.1978],[0.2658,0.2256],[0.2542,0.2822],[0.2517,0.31],[0.2517,0.3722],[0.2617,0.4433],[0.2792,0.4944],[0.2925,0.5167],[0.305,0.5311],[0.3175,0.54],[0.3333,0.5456],[0.3375,0.5511],[0.3392,0.6567],[0.3458,0.6789],[0.36,0.6944],[0.3992,0.7144],[0.4458,0.7267],[0.4958,0.7322],[0.5533,0.7311],[0.605,0.7233],[0.6575,0.7056],[0.6817,0.6889],[0.6908,0.6733],[0.6958,0.6444],[0.7,0.1256],[0.695,0.1044],[0.6758,0.0878],[0.6508,0.0778],[0.61,0.0689],[0.5575,0.0633],[0.4883,0.0633],[0.4283,0.0689],[0.3767,0.08]] },
  credit: {"title": "My Red magic mug.JPG", "creator": "Michibeckmichal", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:My_Red_magic_mug.JPG"},
};

// Beach scene; the distractions are boxes around objects in the photo.
IMAGES.beach = {
  w: 1600, h: 1000, photo: true,
  distractions: [{"name": "man", "box": {"u": 0.7937, "v": 0.695, "w": 0.0437, "h": 0.195}}, {"name": "girl and dog", "box": {"u": 0.7456, "v": 0.748, "w": 0.0587, "h": 0.084}}],
  regions: {  },
  credit: {"title": "Sunset over beach (Unsplash).jpg", "creator": "Charlie Hang envisual", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Sunset_over_beach_(Unsplash).jpg"},
};

// Musicians for a gig poster.
IMAGES.band = {
  w: 1080, h: 1350, photo: true,
  regions: {  },
  credit: {"title": "Band playing for the day Jesus of Mercy 03.jpg", "creator": "Wilfredo Rodríguez (Wilfredor)", "license": "CC0", "source": "https://commons.wikimedia.org/wiki/File:Band_playing_for_the_day_Jesus_of_Mercy_03.jpg"},
};

// Studio logo (drawn, not a photo): white mark and wordmark on transparency.
IMAGES.logo = {
  w: 1200, h: 440, transparent: true,
  draw(c, w, h) {
    c.fillStyle = '#ffffff';
    c.beginPath(); c.moveTo(w * 0.04, h * 0.85); c.lineTo(w * 0.14, h * 0.15); c.lineTo(w * 0.24, h * 0.85); c.closePath(); c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath(); c.moveTo(w * 0.1, h * 0.85); c.lineTo(w * 0.14, h * 0.55); c.lineTo(w * 0.18, h * 0.85); c.closePath(); c.fillStyle = '#000'; c.fill();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#ffffff';
    c.font = `800 ${h * 0.34}px "Segoe UI", Arial, sans-serif`;
    c.textBaseline = 'middle';
    c.fillText('NORTHPEAK', w * 0.28, h * 0.44);
    c.font = `500 ${h * 0.15}px "Segoe UI", Arial, sans-serif`;
    c.fillText('S T U D I O', w * 0.285, h * 0.74);
  },
  regions: {},
};
