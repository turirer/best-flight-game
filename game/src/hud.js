// The instrument panel painted over the 3D view: airspeed and altitude
// tapes, a heading compass, an artificial horizon, throttle / fuel / hull
// bars, a minimap of the archipelago, the current objective with a guidance
// arrow, and big centre-screen warnings. Everything is drawn on the same
// canvas as the world, so a screenshot shows the instruments lit.
import { ISLANDS, RUNWAYS, WORLD_EXTENT, heightAt } from './world.js';
import { wrapAngle } from './flight.js';

const INK = '#eef4fb';
const DIM = '#9db9d6';
const GOLD = '#ffd97a';
const RED = '#ff5a4a';
const GREEN = '#6fe08a';
const PANEL = 'rgba(10, 20, 36, 0.55)';

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
}

function text(ctx, value, x, y, size, color, align = 'left', weight = '') {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

/** A vertical tape (speed or altitude) with a moving scale and a readout. */
function tape(ctx, x, y, w, h, value, step, fmt, label, dangerBelow = null) {
  panel(ctx, x, y, w, h);
  const midY = y + h / 2;
  const pxPerUnit = h / (step * 6);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (dangerBelow !== null) {
    const dy = midY + (value - dangerBelow) * pxPerUnit;
    ctx.fillStyle = 'rgba(255, 90, 74, 0.35)';
    ctx.fillRect(x, Math.max(y, dy), w, y + h - Math.max(y, dy));
  }
  const first = Math.floor((value - step * 3.2) / step) * step;
  for (let v = first; v < value + step * 3.4; v += step) {
    if (v < 0) continue;
    const ty = midY - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(238,244,251,0.5)';
    ctx.beginPath();
    ctx.moveTo(x + w - 12, ty);
    ctx.lineTo(x + w - 4, ty);
    ctx.stroke();
    text(ctx, fmt(v), x + w - 16, ty, 12, DIM, 'right');
  }
  ctx.restore();
  // Readout box at the centre line.
  ctx.fillStyle = 'rgba(201, 106, 44, 0.9)';
  ctx.beginPath();
  ctx.roundRect(x + 4, midY - 14, w - 8, 28, 5);
  ctx.fill();
  text(ctx, fmt(Math.round(value)), x + w / 2, midY + 1, 17, '#fff7ec', 'center', 'bold');
  text(ctx, label, x + w / 2, y + h - 12, 10, DIM, 'center');
}

/** Heading compass ribbon across the top centre. */
function compass(ctx, cx, y, headingDeg) {
  const w = 340;
  panel(ctx, cx - w / 2, y, w, 34);
  const pxPerDeg = w / 90;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - w / 2, y, w, 34);
  ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((Math.round(headingDeg / 15) * 15 + d) % 360 + 360) % 360;
    const off = wrapAngle(((deg - headingDeg) * Math.PI) / 180) * (180 / Math.PI);
    const x = cx + off * pxPerDeg;
    ctx.strokeStyle = 'rgba(238,244,251,0.6)';
    ctx.beginPath();
    ctx.moveTo(x, y + 22);
    ctx.lineTo(x, y + 30);
    ctx.stroke();
    text(ctx, names[deg] ?? String(deg / 10), x, y + 12, 12, names[deg] ? GOLD : DIM, 'center', names[deg] ? 'bold' : '');
  }
  ctx.restore();
  // Centre lubber line and numeric readout.
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(cx - 6, y);
  ctx.lineTo(cx + 6, y);
  ctx.lineTo(cx, y + 9);
  ctx.closePath();
  ctx.fill();
  text(ctx, `${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, cx, y + 46, 15, INK, 'center', 'bold');
}

/** Artificial horizon: a small ball that pitches and rolls with the plane. */
function horizon(ctx, cx, cy, r, pitch, roll) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(roll);
  const dy = pitch * r * 1.6;
  ctx.fillStyle = '#4a90d9';
  ctx.fillRect(-r * 2, -r * 2 + dy, r * 4, r * 2);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-r * 2, dy, r * 4, r * 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(-r * 2, dy - 1, r * 4, 2);
  ctx.restore();
  ctx.strokeStyle = 'rgba(238,244,251,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy);
  ctx.lineTo(cx - r * 0.18, cy);
  ctx.lineTo(cx - r * 0.18, cy + 5);
  ctx.moveTo(cx + r * 0.55, cy);
  ctx.lineTo(cx + r * 0.18, cy);
  ctx.lineTo(cx + r * 0.18, cy + 5);
  ctx.stroke();
  ctx.fillStyle = GOLD;
  ctx.fillRect(cx - 2, cy - 2, 4, 4);
}

/** One labelled horizontal bar (throttle, fuel, hull). */
function bar(ctx, x, y, w, label, frac, color, warn = false) {
  text(ctx, label, x, y, 11, DIM, 'left');
  ctx.fillStyle = 'rgba(238,244,251,0.16)';
  ctx.beginPath();
  ctx.roundRect(x + 52, y - 6, w, 12, 4);
  ctx.fill();
  ctx.fillStyle = warn ? RED : color;
  ctx.beginPath();
  ctx.roundRect(x + 52, y - 6, Math.max(0, Math.min(1, frac)) * w, 12, 4);
  ctx.fill();
}

/** The archipelago minimap: islands, strips, plane, rings, destination. */
function minimap(ctx, x, y, size, S) {
  panel(ctx, x, y, size, size);
  const scale = size / (WORLD_EXTENT * 2);
  const mx = (wx) => x + (wx + WORLD_EXTENT) * scale;
  const mz = (wz) => y + (wz + WORLD_EXTENT) * scale;
  ctx.fillStyle = '#3f7d4a';
  for (const isle of ISLANDS) {
    ctx.beginPath();
    ctx.ellipse(mx(isle.x), mz(isle.z), isle.radius * scale * 0.72, isle.radius * scale * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#e8edf2';
  ctx.lineWidth = 2;
  for (const r of RUNWAYS) {
    const s = Math.sin(r.heading);
    const c = Math.cos(r.heading);
    ctx.beginPath();
    ctx.moveTo(mx(r.x - s * r.length / 2), mz(r.z + c * r.length / 2));
    ctx.lineTo(mx(r.x + s * r.length / 2), mz(r.z - c * r.length / 2));
    ctx.stroke();
  }
  // Destination flag.
  const dest = S.destination;
  if (dest) {
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(mx(dest.x), mz(dest.z), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Rings: passed dim green, next pulsing gold, the rest pale.
  S.rings.forEach((ring, idx) => {
    ctx.fillStyle = ring.passed ? 'rgba(111,224,138,0.5)' : idx === S.nextRing ? GOLD : 'rgba(150,220,240,0.8)';
    ctx.beginPath();
    ctx.arc(mx(ring.x), mz(ring.z), idx === S.nextRing ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fill();
  });
  // The plane as a little triangle pointing along its heading.
  const px = mx(S.flight.pos[0]);
  const pz = mz(S.flight.pos[2]);
  const h = S.flight.heading;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(px + Math.sin(h) * 8, pz - Math.cos(h) * 8);
  ctx.lineTo(px - Math.sin(h) * 5 - Math.cos(h) * 4, pz + Math.cos(h) * 5 - Math.sin(h) * 4);
  ctx.lineTo(px - Math.sin(h) * 5 + Math.cos(h) * 4, pz + Math.cos(h) * 5 + Math.sin(h) * 4);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'N', x + size - 12, y + 12, 11, DIM, 'center', 'bold');
}

/** Guidance arrow at screen centre pointing toward the objective. */
function guidanceArrow(ctx, cx, cy, relBearing, dist) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(relBearing);
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(9, 8);
  ctx.lineTo(0, 3);
  ctx.lineTo(-9, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  text(ctx, dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`, cx, cy + 30, 13, GOLD, 'center', 'bold');
}

function fmtClock(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Paint the whole HUD for one frame. S carries the flight state, rings,
 * mission bookkeeping and the message queue from main.js.
 */
export function drawHud(ctx, W, H, S) {
  const st = S.flight;
  const speedKmh = st.speed * 3.6;
  const altM = st.pos[1];
  const agl = Math.max(0, st.pos[1] - heightAt(st.pos[0], st.pos[2]));
  const headingDeg = ((st.heading * 180) / Math.PI % 360 + 360) % 360;

  // Tapes: speed left, altitude right.
  const tapeY = H * 0.3;
  const tapeH = H * 0.4;
  tape(ctx, 16, tapeY, 92, tapeH, speedKmh, 20, (v) => String(Math.round(v)), 'km/h', 50);
  tape(ctx, W - 108, tapeY, 92, tapeH, altM, 50, (v) => String(Math.round(v)), 'ALT m');

  // Vertical speed + height above ground under the altitude tape.
  panel(ctx, W - 108, tapeY + tapeH + 8, 92, 52);
  text(ctx, `VS ${st.vy >= 0 ? '+' : ''}${st.vy.toFixed(1)}`, W - 62, tapeY + tapeH + 22, 13, st.vy < -5 ? RED : INK, 'center');
  text(ctx, `AGL ${Math.round(agl)} m`, W - 62, tapeY + tapeH + 42, 12, agl < 25 && !st.onGround ? GOLD : DIM, 'center');

  compass(ctx, W / 2, 14, headingDeg);
  horizon(ctx, W / 2, H * 0.66, 46, st.pitch, st.roll);

  // Objective + score + clock, top left.
  panel(ctx, 16, 14, 300, 76);
  text(ctx, S.objectiveText, 28, 34, 14, GOLD, 'left', 'bold');
  text(ctx, `Score ${S.score}`, 28, 56, 14, INK, 'left');
  text(ctx, fmtClock(S.missionTime), 28, 76, 13, DIM, 'left');
  if (S.autopilot) text(ctx, 'AUTOPILOT', 200, 76, 12, GREEN, 'left', 'bold');

  // Throttle / fuel / hull, bottom centre (the sticks own the corners).
  const bx = W / 2 - 125;
  const by = H - 96;
  panel(ctx, bx, by - 18, 250, 84);
  bar(ctx, bx + 12, by, 150, 'THR', st.throttle, '#7ec8f7');
  bar(ctx, bx + 12, by + 24, 150, 'FUEL', st.fuel / 100, '#ffd97a', st.fuel < 18);
  bar(ctx, bx + 12, by + 48, 150, 'HULL', st.hull / 100, '#6fe08a', st.hull < 35);

  minimap(ctx, W - 166, 56, 150, S);

  // Guidance to the next ring, or to the destination strip once rings are done.
  const target = S.nextRing >= 0 ? S.rings[S.nextRing] : S.destination;
  if (target && !st.onGround) {
    const dx = target.x - st.pos[0];
    const dz = target.z - st.pos[2];
    const dist = Math.hypot(dx, dz);
    const bearing = Math.atan2(dx, -dz);
    guidanceArrow(ctx, W / 2, H * 0.34, wrapAngle(bearing - st.heading), dist);
  }

  // Warnings, centre screen.
  const flash = Math.floor(S.elapsed * 2.4) % 2 === 0;
  if (st.stalled && flash) text(ctx, 'STALL', W / 2, H * 0.44, 30, RED, 'center', 'bold');
  else if (st.fuel <= 0 && flash) text(ctx, 'ENGINE OUT — GLIDE!', W / 2, H * 0.44, 24, RED, 'center', 'bold');
  else if (st.fuel < 15 && flash) text(ctx, 'LOW FUEL', W / 2, H * 0.44, 22, GOLD, 'center', 'bold');

  // Transient centre message (ring passed, touchdown verdict, ...).
  if (S.message && S.elapsed < S.message.until) {
    text(ctx, S.message.text, W / 2, H * 0.52, 22, S.message.color || INK, 'center', 'bold');
  }

  // Takeoff / landing prompts.
  if (st.onGround && st.speed < 1 && S.screen === 'play') {
    text(ctx, 'Full throttle (W), then ease up past 70 km/h', W / 2, H * 0.8, 16, INK, 'center');
  }
}
