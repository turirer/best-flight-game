// The Skyhaven archipelago: five islands in a square of sea, each a smooth
// gaussian hill with a little value noise on top, and an airstrip terrace
// flattened into four of them. Everything is generated from one fixed seed,
// so the world is the same on every load and every screenshot.
//
// World axes: x east, y up, z south. Heading 0 faces north (-z), heading
// grows clockwise seen from above, like a compass.

export const WORLD_EXTENT = 2600; // metres from centre to each edge
const GRID_STEP = 65; // terrain cell size in metres
const SEA_FLOOR = -9;

export const ISLANDS = [
  { name: 'Haven Isle', x: 0, z: 150, radius: 720, peak: 55 },
  { name: 'Gull Rock', x: -1250, z: -950, radius: 460, peak: 95 },
  { name: 'Palm Cay', x: 1350, z: -650, radius: 530, peak: 46 },
  { name: 'Ember Peak', x: 650, z: -1800, radius: 620, peak: 165 },
  { name: 'North Reef', x: -550, z: -2150, radius: 390, peak: 36 },
];

// Airstrips. `heading` is the takeoff direction in radians (0 = north).
// `y` is the terrace elevation the terrain is flattened to around the strip.
export const RUNWAYS = [
  { id: 'haven', name: 'Haven Field', x: 0, z: 430, heading: 0, length: 440, width: 38, y: 11 },
  { id: 'gull', name: 'Gull Rock Strip', x: -1250, z: -820, heading: 0.6, length: 340, width: 32, y: 16 },
  { id: 'palm', name: 'Palm Cay Strip', x: 1350, z: -520, heading: -0.5, length: 360, width: 32, y: 9 },
  { id: 'reef', name: 'North Reef Strip', x: -550, z: -2080, heading: 0.2, length: 320, width: 30, y: 8 },
];

export function runwayById(id) {
  return RUNWAYS.find((r) => r.id === id);
}

/** Deterministic RNG (mulberry32) so the archipelago never changes shape. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash of an integer lattice point to [0,1), for value noise. */
function lattice(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

/** Two-octave value noise in roughly [-1, 1]. */
function noise2(x, z) {
  const sample = (fx, fz) => {
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = smooth(fx - ix);
    const tz = smooth(fz - iz);
    const a = lattice(ix, iz);
    const b = lattice(ix + 1, iz);
    const c = lattice(ix, iz + 1);
    const d = lattice(ix + 1, iz + 1);
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
  return (sample(x / 260, z / 260) * 0.7 + sample(x / 90, z / 90) * 0.3) * 2 - 1;
}

/** Local (along, across) coordinates of a point relative to a runway. */
export function runwayLocal(runway, x, z) {
  const dx = x - runway.x;
  const dz = z - runway.z;
  const s = Math.sin(runway.heading);
  const c = Math.cos(runway.heading);
  return { along: dx * s - dz * c, across: dx * c + dz * s };
}

/** True when (x, z) sits on the runway's paved rectangle. */
export function onRunway(runway, x, z) {
  const { along, across } = runwayLocal(runway, x, z);
  return Math.abs(along) <= runway.length / 2 && Math.abs(across) <= runway.width / 2;
}

/** Which runway (if any) a point is on. */
export function runwayAt(x, z) {
  for (const r of RUNWAYS) if (onRunway(r, x, z)) return r;
  return null;
}

/**
 * Terrain height in metres at (x, z): the sum of the island hills over a sea
 * floor, roughened by noise on land, with a flat terrace carved for each
 * airstrip. The renderer samples it onto a grid once; physics asks it
 * directly every step.
 */
export function heightAt(x, z) {
  let h = SEA_FLOOR;
  for (const isle of ISLANDS) {
    const dx = x - isle.x;
    const dz = z - isle.z;
    const d2 = (dx * dx + dz * dz) / (isle.radius * isle.radius);
    if (d2 < 4) h += isle.peak * Math.exp(-d2 * 2.4);
  }
  if (h > 0) h += noise2(x, z) * Math.min(1, h / 18) * 5.5;
  // Carve each airstrip terrace: full flatten inside the strip, easing out
  // over a margin so the plateau meets the hillside without a cliff edge.
  for (const r of RUNWAYS) {
    const { along, across } = runwayLocal(r, x, z);
    const da = Math.abs(along) - r.length / 2;
    const dc = Math.abs(across) - r.width / 2;
    const outside = Math.max(da, dc);
    if (outside < 110) {
      const t = outside <= 0 ? 0 : smooth(outside / 110);
      h = r.y + (h - r.y) * t;
    }
  }
  return h;
}

/** Ground slope (rise over run) at a point, from two offset samples. */
export function slopeAt(x, z) {
  const e = 6;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

const TINTS = {
  deepSand: [196, 172, 118],
  sand: [227, 205, 150],
  grassLow: [99, 176, 106],
  grassHigh: [76, 153, 87],
  rock: [141, 129, 114],
  snow: [238, 242, 245],
};

/** Base RGB for a terrain cell from its average height and slope. */
function cellColor(h, slope, jitter) {
  let rgb;
  if (h < 0.4) rgb = h < -3 ? TINTS.deepSand : TINTS.sand;
  else if (slope > 0.5) rgb = TINTS.rock;
  else if (h < 22) rgb = TINTS.grassLow;
  else if (h < 58) rgb = TINTS.grassHigh;
  else if (h < 112) rgb = TINTS.rock;
  else rgb = TINTS.snow;
  const f = 0.94 + jitter * 0.12;
  return [Math.min(255, rgb[0] * f), Math.min(255, rgb[1] * f), Math.min(255, rgb[2] * f)];
}

/**
 * Build the static scenery once: terrain cells (with corner heights and a
 * base colour each), trees, airfield buildings and clouds. The renderer
 * projects these every frame; nothing here changes while flying.
 */
export function buildWorld() {
  const rng = makeRng(20261127);
  const n = Math.round((WORLD_EXTENT * 2) / GRID_STEP);
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j += 1) {
    for (let i = 0; i <= n; i += 1) {
      heights[j * (n + 1) + i] = heightAt(-WORLD_EXTENT + i * GRID_STEP, -WORLD_EXTENT + j * GRID_STEP);
    }
  }
  const cells = [];
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const x0 = -WORLD_EXTENT + i * GRID_STEP;
      const z0 = -WORLD_EXTENT + j * GRID_STEP;
      const h00 = heights[j * (n + 1) + i];
      const h10 = heights[j * (n + 1) + i + 1];
      const h01 = heights[(j + 1) * (n + 1) + i];
      const h11 = heights[(j + 1) * (n + 1) + i + 1];
      const avg = (h00 + h10 + h01 + h11) / 4;
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00), Math.abs(h11 - h10), Math.abs(h11 - h01)) / GRID_STEP;
      cells.push({
        x0, z0, h00, h10, h01, h11,
        cx: x0 + GRID_STEP / 2,
        cz: z0 + GRID_STEP / 2,
        rgb: cellColor(avg, slope, rng()),
      });
    }
  }

  // Trees: scattered where the land is gentle and green, never on a strip.
  const trees = [];
  for (let tries = 0; tries < 4000 && trees.length < 300; tries += 1) {
    const x = (rng() * 2 - 1) * WORLD_EXTENT;
    const z = (rng() * 2 - 1) * WORLD_EXTENT;
    const h = heightAt(x, z);
    if (h < 2 || h > 62) continue;
    if (slopeAt(x, z) > 0.42) continue;
    if (runwayAt(x, z)) continue;
    trees.push({ x, z, h, s: 0.8 + rng() * 0.7, tone: rng() });
  }

  // A hangar, a tower and a fuel shed beside each strip.
  const buildings = [];
  for (const r of RUNWAYS) {
    const s = Math.sin(r.heading);
    const c = Math.cos(r.heading);
    const place = (along, across, w, d, hgt, rgb) => {
      const x = r.x + s * along + c * across;
      const z = r.z - c * along + s * across;
      buildings.push({ x, z, y: heightAt(x, z), w, d, h: hgt, heading: r.heading, rgb });
    };
    place(-r.length / 2 + 40, r.width / 2 + 26, 22, 14, 7, [176, 84, 52]); // hangar
    place(-r.length / 2 + 90, r.width / 2 + 24, 7, 7, 13, [222, 226, 232]); // tower
    place(r.length / 2 - 50, -r.width / 2 - 22, 10, 8, 4, [96, 116, 140]); // fuel shed
  }

  // Clouds: soft puffs drifting slowly east, drawn as billboards.
  const clouds = [];
  for (let i = 0; i < 26; i += 1) {
    clouds.push({
      x: (rng() * 2 - 1) * WORLD_EXTENT,
      y: 240 + rng() * 170,
      z: (rng() * 2 - 1) * WORLD_EXTENT,
      r: 90 + rng() * 150,
      drift: 1.5 + rng() * 2,
    });
  }

  return { cells, trees, buildings, clouds, gridStep: GRID_STEP };
}
