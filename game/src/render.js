// The view out of the window: a small software 3D renderer on a 2D canvas.
// Everything is flat-shaded polygons sorted back to front — sky, sea,
// island terrain, runways with their markings, buildings, trees, clouds,
// the gold rings and the Kestrel herself — lit by one sun (or moon) per
// time of day and softened by distance fog. No libraries, no images.
import { RUNWAYS, heightAt } from './world.js';
import { localToWorld, planeBasis } from './plane.js';

const NEAR = 0.6;
const VIEW_DIST = 2400;

export const PALETTES = {
  day: {
    skyTop: '#5fb2f0', skyBot: '#dff3ff', fog: [207, 232, 247],
    sunDir: [-0.45, 0.75, -0.35], sunColor: '#fff3c4', ambient: 0.82,
    water: [47, 127, 196], night: false, lights: false,
  },
  dusk: {
    skyTop: '#3d4a8a', skyBot: '#f7a56b', fog: [232, 163, 124],
    sunDir: [-0.85, 0.18, -0.25], sunColor: '#ffb066', ambient: 0.52,
    water: [58, 95, 138], night: false, lights: true,
  },
  night: {
    skyTop: '#060a18', skyBot: '#16263f', fog: [16, 28, 46],
    sunDir: [0.35, 0.7, 0.4], sunColor: '#dfe9ff', ambient: 0.26,
    water: [18, 40, 63], night: true, lights: true,
  },
};

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function css(rgb, f = 1, alpha = 1) {
  const r = Math.min(255, Math.round(rgb[0] * f));
  const g = Math.min(255, Math.round(rgb[1] * f));
  const b = Math.min(255, Math.round(rgb[2] * f));
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}
function mixFog(rgb, fog, dist) {
  const t = Math.min(0.85, Math.max(0, dist / VIEW_DIST));
  return [rgb[0] + (fog[0] - rgb[0]) * t, rgb[1] + (fog[1] - rgb[1]) * t, rgb[2] + (fog[2] - rgb[2]) * t];
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let focal = 1;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.round(window.innerWidth * ratio);
    H = Math.round(window.innerHeight * ratio);
    canvas.width = W;
    canvas.height = H;
    focal = (H / 2) / Math.tan((66 * Math.PI) / 360);
  }
  resize();
  window.addEventListener('resize', resize);

  // Stars for the night palette: fixed directions on the upper dome.
  const stars = [];
  {
    let seed = 777;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 240; i += 1) {
      const az = rnd() * Math.PI * 2;
      const el = 0.12 + rnd() * 1.2;
      stars.push([Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az), 0.4 + rnd() * 0.6]);
    }
  }

  /** Camera for the current mode: position plus orthonormal basis. */
  function cameraFor(S) {
    const st = S.flight;
    const basis = planeBasis(st.heading, st.pitch, st.roll);
    if (S.camMode === 'orbit') {
      const a = S.orbitAngle;
      const pos = [Math.sin(a) * 720, 210, 150 + Math.cos(a) * 720];
      const f = norm(sub([0, 30, 150], pos));
      const r = norm(cross(f, [0, 1, 0]));
      return { pos, r, u: cross(r, f), f };
    }
    if (S.camMode === 'cockpit') {
      const pos = [
        st.pos[0] + basis.u[0] * 0.8 - basis.f[0] * 0.3,
        st.pos[1] + basis.u[1] * 0.8 - basis.f[1] * 0.3,
        st.pos[2] + basis.u[2] * 0.8 - basis.f[2] * 0.3,
      ];
      return { pos, r: basis.r, u: basis.u, f: basis.f };
    }
    // Chase: behind and above, looking past the plane; the camera takes
    // less than half the bank so the horizon stays readable.
    const pos = [
      st.pos[0] - basis.f[0] * 11.5 + basis.u[0] * 3.4,
      st.pos[1] - basis.f[1] * 11.5 + basis.u[1] * 3.4,
      st.pos[2] - basis.f[2] * 11.5 + basis.u[2] * 3.4,
    ];
    const target = [
      st.pos[0] + basis.f[0] * 16,
      st.pos[1] + basis.f[1] * 16,
      st.pos[2] + basis.f[2] * 16,
    ];
    const f = norm(sub(target, pos));
    let r = norm(cross(f, [0, 1, 0]));
    let u = cross(r, f);
    const cr = Math.cos(st.roll * 0.45);
    const sr = Math.sin(st.roll * 0.45);
    const rr = [r[0] * cr - u[0] * sr, r[1] * cr - u[1] * sr, r[2] * cr - u[2] * sr];
    const uu = [r[0] * sr + u[0] * cr, r[1] * sr + u[1] * cr, r[2] * sr + u[2] * cr];
    r = rr; u = uu;
    return { pos, r, u, f };
  }

  /** World point to camera space [right, up, forward]. */
  function toCam(cam, p) {
    const d = sub(p, cam.pos);
    return [dot(d, cam.r), dot(d, cam.u), dot(d, cam.f)];
  }

  /** Clip a camera-space polygon against the near plane, then project it. */
  function projectPoly(camPts) {
    const clipped = [];
    for (let i = 0; i < camPts.length; i += 1) {
      const a = camPts[i];
      const b = camPts[(i + 1) % camPts.length];
      const ain = a[2] >= NEAR;
      const bin = b[2] >= NEAR;
      if (ain) clipped.push(a);
      if (ain !== bin) {
        const t = (NEAR - a[2]) / (b[2] - a[2]);
        clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
      }
    }
    if (clipped.length < 3) return null;
    return clipped.map((p) => [W / 2 + (p[0] / p[2]) * focal, H / 2 - (p[1] / p[2]) * focal]);
  }

  /** Fill one world-space polygon. Returns false when it is off-screen. */
  function poly(cam, pts, fillStyle) {
    const camPts = pts.map((p) => toCam(cam, p));
    const screen = projectPoly(camPts);
    if (!screen) return false;
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    ctx.moveTo(screen[0][0], screen[0][1]);
    for (let i = 1; i < screen.length; i += 1) ctx.lineTo(screen[i][0], screen[i][1]);
    ctx.closePath();
    ctx.fill();
    return true;
  }

  function drawSky(cam, pal) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, pal.skyTop);
    grad.addColorStop(1, pal.skyBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (pal.night) {
      ctx.fillStyle = '#cfe0ff';
      for (const s of stars) {
        const cz = dot(s, cam.f);
        if (cz < 0.05) continue;
        const x = W / 2 + (dot(s, cam.r) / cz) * focal;
        const y = H / 2 - (dot(s, cam.u) / cz) * focal;
        if (x < 0 || x > W || y < 0 || y > H) continue;
        ctx.globalAlpha = s[3] * 0.9;
        ctx.fillRect(x, y, 2, 2);
      }
      ctx.globalAlpha = 1;
    }

    // Sun (or moon): a disc with a soft halo, placed by direction alone.
    const sd = norm(pal.sunDir);
    const cz = dot(sd, cam.f);
    if (cz > 0.02) {
      const x = W / 2 + (dot(sd, cam.r) / cz) * focal;
      const y = H / 2 - (dot(sd, cam.u) / cz) * focal;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, H * 0.22);
      glow.addColorStop(0, pal.sunColor);
      glow.addColorStop(0.12, pal.sunColor);
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = pal.night ? 0.5 : 0.85;
      ctx.fillStyle = glow;
      ctx.fillRect(x - H * 0.22, y - H * 0.22, H * 0.44, H * 0.44);
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.sunColor;
      ctx.beginPath();
      ctx.arc(x, y, pal.night ? H * 0.02 : H * 0.03, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSea(cam, pal) {
    const E = 6000;
    poly(cam, [[-E, 0, -E], [E, 0, -E], [E, 0, E], [-E, 0, E]], css(pal.water, pal.ambient + 0.15));
  }

  function drawTerrain(cam, pal, world) {
    const visible = [];
    for (const cell of world.cells) {
      const d = sub([cell.cx, (cell.h00 + cell.h11) / 2, cell.cz], cam.pos);
      const cz = dot(d, cam.f);
      if (cz < -80) continue;
      const dist = Math.hypot(d[0], d[1], d[2]);
      if (dist > VIEW_DIST) continue;
      visible.push({ cell, dist });
    }
    visible.sort((a, b) => b.dist - a.dist);
    const step = world.gridStep;
    const sun = norm(pal.sunDir);
    for (const { cell, dist } of visible) {
      const s = step;
      const n = norm([-(cell.h10 - cell.h00) * s, s * s, -(cell.h01 - cell.h00) * s]);
      const light = pal.ambient + (1 - pal.ambient) * Math.max(0, dot(n, sun));
      const rgb = mixFog(cell.rgb, pal.fog, dist);
      poly(cam, [
        [cell.x0, cell.h00, cell.z0],
        [cell.x0 + s, cell.h10, cell.z0],
        [cell.x0 + s, cell.h11, cell.z0 + s],
        [cell.x0, cell.h01, cell.z0 + s],
      ], css(rgb, light));
    }
  }

  /** A point on a runway from its (along, across) local coordinates. */
  function runwayPoint(r, along, across, lift = 0.18) {
    const s = Math.sin(r.heading);
    const c = Math.cos(r.heading);
    return [r.x + s * along + c * across, r.y + lift, r.z - c * along + s * across];
  }

  function drawRunways(cam, pal) {
    for (const r of RUNWAYS) {
      const L = r.length / 2;
      const Wd = r.width / 2;
      poly(cam, [runwayPoint(r, -L, -Wd), runwayPoint(r, L, -Wd), runwayPoint(r, L, Wd), runwayPoint(r, -L, Wd)], css([52, 56, 62], pal.ambient + 0.2));
      // Threshold bars at both ends and a dashed centreline.
      const white = css([235, 238, 240], pal.ambient + 0.25);
      for (const end of [-1, 1]) {
        for (let i = -2; i <= 2; i += 1) {
          const a0 = end * (L - 14);
          const a1 = end * (L - 4);
          poly(cam, [
            runwayPoint(r, a0, i * 6 - 1.6, 0.24), runwayPoint(r, a1, i * 6 - 1.6, 0.24),
            runwayPoint(r, a1, i * 6 + 1.6, 0.24), runwayPoint(r, a0, i * 6 + 1.6, 0.24),
          ], white);
        }
      }
      for (let a = -L + 26; a < L - 26; a += 30) {
        poly(cam, [
          runwayPoint(r, a, -0.9, 0.24), runwayPoint(r, a + 13, -0.9, 0.24),
          runwayPoint(r, a + 13, 0.9, 0.24), runwayPoint(r, a, 0.9, 0.24),
        ], white);
      }
      // Edge lights after dark.
      if (pal.lights) {
        ctx.fillStyle = '#ffd97a';
        for (let a = -L; a <= L; a += 36) {
          for (const side of [-1, 1]) {
            const p = toCam(cam, runwayPoint(r, a, side * (Wd + 1.5), 0.7));
            if (p[2] < NEAR) continue;
            const x = W / 2 + (p[0] / p[2]) * focal;
            const y = H / 2 - (p[1] / p[2]) * focal;
            const rad = Math.max(1.4, Math.min(4, 90 / p[2]));
            ctx.beginPath();
            ctx.arc(x, y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  function drawBuildings(cam, pal, world) {
    const sun = norm(pal.sunDir);
    const items = [];
    for (const b of world.buildings) {
      const d = sub([b.x, b.y, b.z], cam.pos);
      const dist = Math.hypot(d[0], d[1], d[2]);
      if (dist > 1600) continue;
      items.push({ b, dist });
    }
    items.sort((a, b2) => b2.dist - a.dist);
    for (const { b, dist } of items) {
      const s = Math.sin(b.heading);
      const c = Math.cos(b.heading);
      const right = [c, 0, s];
      const back = [-s, 0, c];
      const corner = (lx, ly, lz) => [
        b.x + right[0] * lx + back[0] * lz,
        b.y + ly,
        b.z + right[2] * lx + back[2] * lz,
      ];
      const w = b.w / 2;
      const d2 = b.d / 2;
      const faces = [
        { pts: [corner(-w, b.h, -d2), corner(w, b.h, -d2), corner(w, b.h, d2), corner(-w, b.h, d2)], n: [0, 1, 0] },
        { pts: [corner(-w, 0, -d2), corner(-w, b.h, -d2), corner(-w, b.h, d2), corner(-w, 0, d2)], n: [-right[0], 0, -right[2]] },
        { pts: [corner(w, 0, d2), corner(w, b.h, d2), corner(w, b.h, -d2), corner(w, 0, -d2)], n: right },
        { pts: [corner(w, 0, -d2), corner(w, b.h, -d2), corner(-w, b.h, -d2), corner(-w, 0, -d2)], n: [-back[0], 0, -back[2]] },
        { pts: [corner(-w, 0, d2), corner(-w, b.h, d2), corner(w, b.h, d2), corner(w, 0, d2)], n: back },
      ];
      const rgb = mixFog(b.rgb, pal.fog, dist);
      for (const f of faces) {
        const light = pal.ambient + (1 - pal.ambient) * Math.max(0, dot(f.n, sun));
        poly(cam, f.pts, css(rgb, light));
      }
      // A simple pitched roof line: a darker cap slightly wider than the walls.
      const roof = [corner(-w - 0.6, b.h, -d2 - 0.6), corner(w + 0.6, b.h, -d2 - 0.6), corner(w + 0.6, b.h, d2 + 0.6), corner(-w - 0.6, b.h, d2 + 0.6)];
      poly(cam, roof, css(mixFog([70, 60, 58], pal.fog, dist), pal.ambient + 0.2));
    }
  }

  function drawTrees(cam, pal, world) {
    const items = [];
    for (const t of world.trees) {
      const d = sub([t.x, t.h, t.z], cam.pos);
      const dist = Math.hypot(d[0], d[1], d[2]);
      if (dist > 1100) continue;
      items.push({ t, dist });
    }
    items.sort((a, b) => b.dist - a.dist);
    for (const { t, dist } of items) {
      const green = mixFog([44 + t.tone * 30, 110 + t.tone * 40, 52], pal.fog, dist);
      const trunk = mixFog([96, 70, 48], pal.fog, dist);
      const base = t.h + 1.2 * t.s;
      const apex = [t.x, t.h + 8.5 * t.s, t.z];
      const rad = 2.6 * t.s;
      poly(cam, [[t.x - 0.3, t.h, t.z], [t.x + 0.3, t.h, t.z], [t.x + 0.3, base, t.z], [t.x - 0.3, base, t.z]], css(trunk, pal.ambient + 0.15));
      const corners = [[t.x - rad, base, t.z], [t.x, base, t.z - rad], [t.x + rad, base, t.z], [t.x, base, t.z + rad]];
      for (let i = 0; i < 4; i += 1) {
        poly(cam, [corners[i], corners[(i + 1) % 4], apex], css(green, pal.ambient + 0.1 + i * 0.05));
      }
    }
  }

  function drawClouds(cam, pal, world, elapsed) {
    const items = [];
    for (const cl of world.clouds) {
      const x = ((cl.x + elapsed * cl.drift + 2600) % 5200) - 2600;
      const p = toCam(cam, [x, cl.y, cl.z]);
      if (p[2] < 40) continue;
      items.push({ cl, p });
    }
    items.sort((a, b) => b.p[2] - a.p[2]);
    for (const { cl, p } of items) {
      const x = W / 2 + (p[0] / p[2]) * focal;
      const y = H / 2 - (p[1] / p[2]) * focal;
      const rx = (cl.r / p[2]) * focal;
      const ry = rx * 0.36;
      if (x + rx < 0 || x - rx > W || y + ry < 0 || y - ry > H) continue;
      ctx.fillStyle = pal.night ? 'rgba(120,140,180,0.16)' : 'rgba(255,255,255,0.55)';
      for (const [ox, oy, s] of [[0, 0, 1], [-0.55, 0.15, 0.7], [0.55, 0.12, 0.75]]) {
        ctx.beginPath();
        ctx.ellipse(x + ox * rx, y + oy * ry, rx * s, ry * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRings(cam, pal, S) {
    const pulse = 0.75 + 0.25 * Math.sin(S.elapsed * 4);
    S.rings.forEach((ring, idx) => {
      const centre = [ring.x, ring.y, ring.z];
      const d = sub(centre, cam.pos);
      const dist = Math.hypot(d[0], d[1], d[2]);
      if (dist > 2600) return;
      const isNext = idx === S.nextRing;
      const right = [Math.cos(ring.heading), 0, Math.sin(ring.heading)];
      const up = [0, 1, 0];
      let rgb;
      let alpha = 1;
      if (ring.passed) { rgb = [70, 200, 110]; alpha = 0.35; }
      else if (isNext) rgb = [255, 200, 60];
      else rgb = [150, 220, 240];
      const bright = isNext ? pulse : 1;
      const segs = 14;
      const inner = ring.r - 1.4;
      const outer = ring.r + 1.4;
      for (let i = 0; i < segs; i += 1) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const pt = (a, rad) => [
          centre[0] + (right[0] * Math.cos(a) + up[0] * Math.sin(a)) * rad,
          centre[1] + (right[1] * Math.cos(a) + up[1] * Math.sin(a)) * rad,
          centre[2] + (right[2] * Math.cos(a) + up[2] * Math.sin(a)) * rad,
        ];
        poly(cam, [pt(a0, inner), pt(a0, outer), pt(a1, outer), pt(a1, inner)], css(rgb, bright, alpha));
      }
      // A light beam over the next ring so it can be found from afar.
      if (isNext) {
        const groundY = heightAt(ring.x, ring.z);
        const beam = [
          [ring.x - 2, groundY, ring.z], [ring.x + 2, groundY, ring.z],
          [ring.x + 2, ring.y + 60, ring.z], [ring.x - 2, ring.y + 60, ring.z],
        ];
        poly(cam, beam, 'rgba(255,200,60,0.13)');
        const beam2 = [
          [ring.x, groundY, ring.z - 2], [ring.x, groundY, ring.z + 2],
          [ring.x, ring.y + 60, ring.z + 2], [ring.x, ring.y + 60, ring.z - 2],
        ];
        poly(cam, beam2, 'rgba(255,200,60,0.13)');
      }
    });
  }

  function drawPlane(cam, pal, S) {
    const st = S.flight;
    const basis = planeBasis(st.heading, st.pitch, st.roll);
    const sun = norm(pal.sunDir);
    const cockpit = S.camMode === 'cockpit';

    if (!cockpit) {
      const faces = S.aircraft.faces.map((face) => {
        const pts = face.pts.map((p) => localToWorld(basis, st.pos, p));
        const cen = [0, 1, 2].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / pts.length);
        const d = sub(cen, cam.pos);
        return { pts, rgb: face.rgb, dist: Math.hypot(d[0], d[1], d[2]) };
      });
      faces.sort((a, b) => b.dist - a.dist);
      for (const f of faces) {
        const n = norm(cross(sub(f.pts[1], f.pts[0]), sub(f.pts[2], f.pts[0])));
        const light = pal.ambient + (1 - pal.ambient) * Math.abs(dot(n, sun));
        poly(cam, f.pts, css(f.rgb, light));
      }
    }

    // Propeller: a translucent disc plus two blades at the hub.
    const hub = localToWorld(basis, st.pos, S.aircraft.prop.center);
    const R = S.aircraft.prop.radius;
    const disc = [];
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      disc.push([
        hub[0] + (basis.r[0] * Math.cos(a) + basis.u[0] * Math.sin(a)) * R,
        hub[1] + (basis.r[1] * Math.cos(a) + basis.u[1] * Math.sin(a)) * R,
        hub[2] + (basis.r[2] * Math.cos(a) + basis.u[2] * Math.sin(a)) * R,
      ]);
    }
    poly(cam, disc, 'rgba(25,25,30,0.16)');
    const bladeDir = [
      basis.r[0] * Math.cos(st.propAngle) + basis.u[0] * Math.sin(st.propAngle),
      basis.r[1] * Math.cos(st.propAngle) + basis.u[1] * Math.sin(st.propAngle),
      basis.r[2] * Math.cos(st.propAngle) + basis.u[2] * Math.sin(st.propAngle),
    ];
    const bladeSide = [
      basis.r[0] * -Math.sin(st.propAngle) + basis.u[0] * Math.cos(st.propAngle),
      basis.r[1] * -Math.sin(st.propAngle) + basis.u[1] * Math.cos(st.propAngle),
      basis.r[2] * -Math.sin(st.propAngle) + basis.u[2] * Math.cos(st.propAngle),
    ];
    for (const sgn of [1, -1]) {
      const tip = [hub[0] + bladeDir[0] * R * sgn, hub[1] + bladeDir[1] * R * sgn, hub[2] + bladeDir[2] * R * sgn];
      const wdt = 0.09;
      poly(cam, [
        [hub[0] + bladeSide[0] * wdt, hub[1] + bladeSide[1] * wdt, hub[2] + bladeSide[2] * wdt],
        [tip[0] + bladeSide[0] * wdt, tip[1] + bladeSide[1] * wdt, tip[2] + bladeSide[2] * wdt],
        [tip[0] - bladeSide[0] * wdt, tip[1] - bladeSide[1] * wdt, tip[2] - bladeSide[2] * wdt],
        [hub[0] - bladeSide[0] * wdt, hub[1] - bladeSide[1] * wdt, hub[2] - bladeSide[2] * wdt],
      ], css([30, 30, 34], pal.ambient + 0.2));
    }

    // Wingtip navigation lights glow after dark.
    if (pal.lights && !cockpit) {
      const tips = [
        { p: localToWorld(basis, st.pos, [-4.33, 0.63, -0.15]), c: '#ff5040' },
        { p: localToWorld(basis, st.pos, [4.33, 0.63, -0.15]), c: '#40ff80' },
      ];
      for (const tip of tips) {
        const p = toCam(cam, tip.p);
        if (p[2] < NEAR) continue;
        const x = W / 2 + (p[0] / p[2]) * focal;
        const y = H / 2 - (p[1] / p[2]) * focal;
        ctx.fillStyle = tip.c;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.6, Math.min(5, 120 / p[2])), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Paint one frame of the 3D world (the HUD is drawn over it separately). */
  function draw(S) {
    const pal = PALETTES[S.timeOfDay] || PALETTES.day;
    const cam = cameraFor(S);
    drawSky(cam, pal);
    drawSea(cam, pal);
    drawTerrain(cam, pal, S.world);
    drawRunways(cam, pal);
    drawBuildings(cam, pal, S.world);
    drawTrees(cam, pal, S.world);
    drawRings(cam, pal, S);
    drawClouds(cam, pal, S.world, S.elapsed);
    drawPlane(cam, pal, S);
  }

  return { draw, size: () => ({ W, H }) };
}
