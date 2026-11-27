// The Kestrel's flight model: arcade-simple but with real discipline in it.
// Throttle sets a target speed, climbs bleed speed and dives gain it, banking
// is what turns you, slow flight stalls, and the ground is unforgiving about
// how fast you meet it. One fixed step at a time; events come back as flags
// and a detail object so the caller can score, announce and make noise.
import { heightAt, runwayAt, slopeAt } from './world.js';
import { planeBasis } from './plane.js';

export const EV_TAKEOFF = 1;
export const EV_TOUCHDOWN = 2;
export const EV_CRASH = 4;
export const EV_STALL = 8;

export const GEAR_HEIGHT = 1.15; // plane origin above the ground when parked
const MAX_SPEED = 64; // m/s at full throttle, level
const TAKEOFF_SPEED = 19;
const STALL_SPEED = 13.5;
const PITCH_LIMIT = 0.62;
const ROLL_LIMIT = 1.05;

/** A fresh aircraft parked at the start of `runway`, ready to roll. */
export function createFlight(runway, fuel) {
  const s = Math.sin(runway.heading);
  const c = Math.cos(runway.heading);
  // Start near the threshold, facing down the strip.
  const startAlong = -runway.length / 2 + 30;
  const x = runway.x + s * startAlong;
  const z = runway.z - c * startAlong;
  return {
    pos: [x, runway.y + GEAR_HEIGHT, z],
    heading: runway.heading,
    pitch: 0,
    roll: 0,
    speed: 0,
    vy: 0,
    throttle: 0,
    fuel,
    hull: 100,
    onGround: true,
    stalled: false,
    propAngle: 0,
    lastTouchdown: null,
  };
}

/** Wrap an angle to [-PI, PI]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Judge a touchdown from its sink rate, speed, surface and slope.
 * Returns { kind: 'butter'|'firm'|'hard'|'rough'|'crash', damage, reason }.
 */
function judgeTouchdown(vy, speed, runway, slope) {
  if (vy < -7.5) return { kind: 'crash', damage: 100, reason: 'You hit the ground far too hard.' };
  if (!runway && slope > 0.45) return { kind: 'crash', damage: 100, reason: 'You flew into the hillside.' };
  if (!runway) {
    if (vy < -4.5) return { kind: 'crash', damage: 100, reason: 'The rough ground tore the gear off.' };
    return { kind: 'rough', damage: 35, reason: '' };
  }
  if (vy > -2.2 && speed < 27) return { kind: 'butter', damage: 0, reason: '' };
  if (vy > -4.2) return { kind: 'firm', damage: 4, reason: '' };
  return { kind: 'hard', damage: 22, reason: '' };
}

/**
 * Advance the aircraft one step.
 * input: { pitchIn, rollIn, throttleIn, brake } each -1..1 (brake boolean).
 * env: { wind: {x, z, gust}, cargo: boolean, elapsed: seconds }.
 * Returns { events, touchdown, crashReason }.
 */
export function stepFlight(st, input, dt, env) {
  const out = { events: 0, touchdown: null, crashReason: '' };
  const cargoFactor = env.cargo ? 0.88 : 1;

  // --- controls -----------------------------------------------------------
  if (st.fuel > 0) st.throttle = clamp(st.throttle + input.throttleIn * 0.55 * dt, 0, 1);
  else st.throttle = Math.max(0, st.throttle - dt);
  const controlAuthority = st.stalled ? 0.45 : 1;
  if (input.pitchIn !== 0) {
    st.pitch = clamp(st.pitch + input.pitchIn * 0.85 * controlAuthority * dt, -PITCH_LIMIT, PITCH_LIMIT);
  } else if (!st.onGround) {
    st.pitch -= st.pitch * 0.35 * dt; // gentle longitudinal stability
  }
  if (input.rollIn !== 0) {
    st.roll = clamp(st.roll + input.rollIn * 2.3 * controlAuthority * dt, -ROLL_LIMIT, ROLL_LIMIT);
  } else {
    st.roll -= st.roll * 1.6 * dt; // wings level themselves
  }
  if (st.onGround) {
    st.roll = 0;
    if (st.speed < TAKEOFF_SPEED) st.pitch = Math.min(st.pitch, 0.02);
  }

  // --- speed along the flight path ---------------------------------------
  const target = st.throttle * MAX_SPEED * cargoFactor;
  st.speed += (target - st.speed) * 0.55 * dt;
  st.speed -= Math.sin(st.pitch) * 5.8 * dt; // climbs bleed, dives gain
  if (st.onGround) {
    st.speed -= st.speed * 0.25 * dt; // rolling resistance
    if (input.brake) st.speed = Math.max(0, st.speed - 9 * dt);
  }
  st.speed = clamp(st.speed, 0, 78);
  st.fuel = Math.max(0, st.fuel - st.throttle * 0.5 * dt);
  st.propAngle = (st.propAngle + (2 + st.throttle * 46) * dt) % (Math.PI * 2);

  // --- heading from bank ---------------------------------------------------
  if (!st.onGround) {
    const rate = clamp((Math.tan(st.roll) * 9.8) / Math.max(st.speed, 11), -0.85, 0.85) * cargoFactor;
    st.heading = wrapAngle(st.heading + rate * dt);
  }

  // --- stall ---------------------------------------------------------------
  const stallSpeed = STALL_SPEED * (env.cargo ? 1.12 : 1);
  const wasStalled = st.stalled;
  st.stalled = !st.onGround && st.speed < stallSpeed;
  if (st.stalled) {
    if (!wasStalled) out.events |= EV_STALL;
    st.pitch = Math.max(-0.4, st.pitch - 0.5 * dt); // nose drops
  }

  // --- move ----------------------------------------------------------------
  const basis = planeBasis(st.heading, st.pitch, st.roll);
  const gust = env.wind.gust * Math.sin(env.elapsed * 0.9 + st.pos[0] * 0.002);
  const windX = env.wind.x + gust;
  const windZ = env.wind.z + gust * 0.6;
  let vx = basis.f[0] * st.speed + (st.onGround ? 0 : windX);
  let vz = basis.f[2] * st.speed + (st.onGround ? 0 : windZ);
  let vy = basis.f[1] * st.speed;
  if (st.stalled) vy -= (stallSpeed - st.speed) * 1.1;
  if (st.onGround) vy = 0;
  st.vy = vy;
  st.pos[0] += vx * dt;
  st.pos[1] += vy * dt;
  st.pos[2] += vz * dt;

  // --- ground --------------------------------------------------------------
  const groundY = heightAt(st.pos[0], st.pos[2]);
  const gearY = groundY + GEAR_HEIGHT;
  if (st.onGround) {
    st.pos[1] = gearY;
    if (st.speed >= TAKEOFF_SPEED && st.pitch > 0.06) {
      st.onGround = false;
      out.events |= EV_TAKEOFF;
    }
  } else if (st.pos[1] <= gearY) {
    st.pos[1] = gearY;
    if (groundY < 0.3) {
      out.events |= EV_CRASH;
      out.crashReason = 'You ditched in the sea.';
      st.hull = 0;
      return out;
    }
    const runway = runwayAt(st.pos[0], st.pos[2]);
    const verdict = judgeTouchdown(vy, st.speed, runway, slopeAt(st.pos[0], st.pos[2]));
    st.hull = Math.max(0, st.hull - verdict.damage);
    st.lastTouchdown = { ...verdict, runway: runway ? runway.id : null, speed: st.speed, vy };
    out.touchdown = st.lastTouchdown;
    out.events |= EV_TOUCHDOWN;
    if (verdict.kind === 'crash' || st.hull <= 0) {
      out.events |= EV_CRASH;
      out.crashReason = verdict.reason || 'The airframe gave up.';
      st.hull = 0;
      return out;
    }
    st.onGround = true;
    st.pitch = 0;
    st.roll = 0;
  }
  return out;
}

/**
 * A simple autopilot: steer toward a target point at a target speed.
 * Returns an input object in stepFlight's shape. Used by the G key in game
 * and by the screenshot staging.
 */
export function autopilotInput(st, target, targetSpeed, dt) {
  const dx = target[0] - st.pos[0];
  const dz = target[2] - st.pos[2];
  const wantedHeading = Math.atan2(dx, -dz);
  const headingErr = wrapAngle(wantedHeading - st.heading);
  const rollIn = clamp(headingErr * 1.6 - st.roll * 0.9, -1, 1);
  const dy = target[1] - st.pos[1];
  const dist = Math.hypot(dx, dz);
  const wantedPitch = clamp(Math.atan2(dy, Math.max(dist, 40)), -0.35, 0.35);
  const pitchIn = clamp((wantedPitch - st.pitch) * 2.4, -1, 1);
  const throttleIn = clamp((targetSpeed - st.speed) * 0.12, -1, 1);
  return { pitchIn, rollIn, throttleIn, brake: false };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
