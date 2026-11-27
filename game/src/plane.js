// The Kestrel, Skyhaven's little high-wing mail plane, built from flat-shaded
// polygons in local space: x right, y up, z toward the tail (so the nose is
// at negative z). The renderer transforms these faces into the world each
// frame; the propeller is handed over separately so it can spin.
//
// Fuselage cross-sections from nose to tail: [z, halfWidth, topY, bottomY].
const SECTIONS = [
  [-3.2, 0.34, 0.30, -0.30],
  [-1.6, 0.52, 0.50, -0.44],
  [-0.2, 0.56, 0.56, -0.46],
  [1.2, 0.48, 0.48, -0.38],
  [2.4, 0.28, 0.34, -0.20],
  [3.3, 0.10, 0.18, -0.04],
];

const CREAM = [242, 234, 216];
const ORANGE = [232, 115, 74];
const GLASS = [34, 56, 74];
const DARK = [38, 40, 46];
const RED = [198, 52, 44];

/** One quad face: four [x,y,z] points and an RGB colour. */
function quad(a, b, c, d, rgb) {
  return { pts: [a, b, c, d], rgb };
}

/** A box from corner ranges, as six quad faces. */
function box(x0, x1, y0, y1, z0, z1, rgb) {
  const p = (x, y, z) => [x, y, z];
  return [
    quad(p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1), rgb), // top
    quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y0, z0), p(x0, y0, z0), rgb), // bottom
    quad(p(x0, y0, z0), p(x0, y1, z0), p(x0, y1, z1), p(x0, y0, z1), rgb), // left
    quad(p(x1, y0, z1), p(x1, y1, z1), p(x1, y1, z0), p(x1, y0, z0), rgb), // right
    quad(p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0), p(x0, y0, z0), rgb), // front
    quad(p(x0, y0, z1), p(x0, y1, z1), p(x1, y1, z1), p(x1, y0, z1), rgb), // back
  ];
}

/** Fuselage skin: quad strips joining consecutive cross-sections. */
function fuselageFaces() {
  const faces = [];
  const corner = (sec, side, top) => {
    const [z, w, topY, botY] = sec;
    return [side * w, top ? topY : botY, z];
  };
  for (let i = 0; i < SECTIONS.length - 1; i += 1) {
    const a = SECTIONS[i];
    const b = SECTIONS[i + 1];
    // Top, bottom, left, right strips between section a and section b.
    faces.push(quad(corner(a, -1, true), corner(a, 1, true), corner(b, 1, true), corner(b, -1, true), CREAM));
    faces.push(quad(corner(a, 1, false), corner(a, -1, false), corner(b, -1, false), corner(b, 1, false), CREAM));
    faces.push(quad(corner(a, -1, false), corner(a, -1, true), corner(b, -1, true), corner(b, -1, false), CREAM));
    faces.push(quad(corner(a, 1, true), corner(a, 1, false), corner(b, 1, false), corner(b, 1, true), CREAM));
  }
  // Nose cap and tail cap.
  const nose = SECTIONS[0];
  faces.push(quad(corner(nose, 1, false), corner(nose, 1, true), corner(nose, -1, true), corner(nose, -1, false), ORANGE));
  const tail = SECTIONS[SECTIONS.length - 1];
  faces.push(quad(corner(tail, -1, false), corner(tail, -1, true), corner(tail, 1, true), corner(tail, 1, false), CREAM));
  return faces;
}

/**
 * The whole aircraft as static faces plus the propeller's hub and radius.
 * The renderer adds two spinning blades and a translucent disc at the hub.
 */
export function buildAircraft() {
  const faces = [...fuselageFaces()];

  // High wing with orange tips, and the struts that hold it.
  faces.push(...box(-4.3, 4.3, 0.56, 0.68, -1.0, 0.55, CREAM));
  faces.push(...box(-4.3, -3.7, 0.56, 0.69, -1.0, 0.55, ORANGE));
  faces.push(...box(3.7, 4.3, 0.56, 0.69, -1.0, 0.55, ORANGE));
  faces.push(quad([-0.5, -0.3, -0.4], [-1.9, 0.56, -0.4], [-1.9, 0.56, -0.1], [-0.5, -0.3, -0.1], DARK));
  faces.push(quad([0.5, -0.3, -0.1], [1.9, 0.56, -0.1], [1.9, 0.56, -0.4], [0.5, -0.3, -0.4], DARK));

  // Cabin glass.
  faces.push(...box(-0.44, 0.44, 0.52, 0.82, -1.15, 0.35, GLASS));

  // Tail: horizontal stabiliser and the fin with its orange flash.
  faces.push(...box(-1.5, 1.5, 0.16, 0.26, 2.55, 3.35, CREAM));
  faces.push(quad([0, 0.2, 2.45], [0, 1.15, 2.95], [0, 1.15, 3.35], [0, 0.2, 3.35], ORANGE));
  faces.push(quad([0, 0.2, 3.35], [0, 1.15, 3.35], [0, 1.15, 2.95], [0, 0.2, 2.45], ORANGE));

  // Belly cargo pod (the mail goes in here) and fixed gear with wheels.
  faces.push(...box(-0.42, 0.42, -0.78, -0.44, -0.7, 1.1, ORANGE));
  faces.push(...box(-0.72, -0.5, -1.05, -0.62, -0.55, -0.15, DARK));
  faces.push(...box(0.5, 0.72, -1.05, -0.62, -0.55, -0.15, DARK));
  faces.push(...box(-0.14, 0.14, -0.85, -0.5, 2.5, 2.85, DARK));

  // Navigation-light wingtips: red left, green right (drawn as small boxes;
  // the renderer brightens them at night).
  faces.push(...box(-4.38, -4.28, 0.58, 0.68, -0.3, 0.0, RED));
  faces.push(...box(4.28, 4.38, 0.58, 0.68, -0.3, 0.0, [46, 190, 90]));

  return { faces, prop: { center: [0, 0.02, -3.38], radius: 1.15 } };
}

/**
 * The aircraft's world-space basis from heading, pitch and roll:
 * forward (where the nose points), right and up, all unit vectors.
 * Heading 0 faces north (-z); positive pitch climbs; positive roll banks
 * right (right wing down).
 */
export function planeBasis(heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const f = [Math.sin(heading) * cp, Math.sin(pitch), -Math.cos(heading) * cp];
  // Right = forward x worldUp, normalised (never degenerate at our pitches).
  // cross(f, [0,1,0]) = [-f.z, 0, f.x].
  let r = [-f[2], 0, f[0]];
  const rl = Math.hypot(r[0], r[1], r[2]) || 1;
  r = [r[0] / rl, r[1] / rl, r[2] / rl];
  // Up = right x forward.
  const u = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  // Roll the right/up pair around the forward axis.
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const rr = [r[0] * cr - u[0] * sr, r[1] * cr - u[1] * sr, r[2] * cr - u[2] * sr];
  const uu = [r[0] * sr + u[0] * cr, r[1] * sr + u[1] * cr, r[2] * sr + u[2] * cr];
  return { f, r: rr, u: uu };
}

/** A local aircraft point in world space. Local +z is toward the tail. */
export function localToWorld(basis, pos, p) {
  return [
    pos[0] + basis.r[0] * p[0] + basis.u[0] * p[1] - basis.f[0] * p[2],
    pos[1] + basis.r[1] * p[0] + basis.u[1] * p[1] - basis.f[1] * p[2],
    pos[2] + basis.r[2] * p[0] + basis.u[2] * p[1] - basis.f[2] * p[2],
  ];
}
