// Screenshot scenes behind ?shot=menu|flight|rings|landing. Each scene
// sets up a real mission, puts the Kestrel in the air, and flies the actual
// simulation forward a fixed number of steps under the autopilot, so the
// frozen frame is a moment a player would really see — and, the world being
// seeded and the steps fixed, the same frame on every run. main.js freezes
// the simulation after staging and raises window.__shotReady.
import { autopilotInput } from './flight.js';
import { runwayById } from './world.js';

const STEP = 1 / 60;

/** Fly `steps` fixed steps toward a target point at a target speed. */
function flyToward(G, api, target, speed, steps) {
  for (let i = 0; i < steps; i += 1) {
    api.advance(autopilotInput(G.flight, target, speed, STEP));
    if (G.screen !== 'play') break;
  }
}

/** Put the aircraft airborne at a spot, already moving. */
function placeAirborne(G, pos, heading, speed, throttle) {
  const st = G.flight;
  st.pos = [...pos];
  st.heading = heading;
  st.pitch = 0;
  st.roll = 0;
  st.speed = speed;
  st.throttle = throttle;
  st.onGround = false;
  st.vy = 0;
}

/**
 * Stage the named scene in the game state G (see main.js for its shape).
 * api: { startMission(index), advance(input), setScreen(name) }.
 */
export function stageShot(name, G, api) {
  if (name === 'menu') {
    api.startMission(0);
    api.setScreen('title');
    G.camMode = 'orbit';
    G.orbitAngle = 2.4;
    return;
  }

  if (name === 'rings') {
    api.startMission(0);
    // Two rings already threaded; the third looms ahead over the east shore.
    G.rings[0].passed = true;
    G.rings[1].passed = true;
    G.nextRing = 2;
    G.score = 200;
    const ring = G.rings[2];
    const fx = Math.sin(ring.heading);
    const fz = -Math.cos(ring.heading);
    placeAirborne(G, [ring.x - fx * 280, ring.y + 4, ring.z - fz * 280], ring.heading, 36, 0.7);
    flyToward(G, api, [ring.x, ring.y, ring.z], 36, 150);
    return;
  }

  if (name === 'landing') {
    api.startMission(0);
    // Every ring threaded; on final for Haven Field, sinking gently.
    for (const r of G.rings) r.passed = true;
    G.nextRing = -1;
    G.score = 500;
    const strip = runwayById('haven');
    placeAirborne(G, [strip.x, strip.y + 42, strip.z + 430], strip.heading, 24, 0.28);
    G.flight.pitch = -0.07;
    flyToward(G, api, [strip.x, strip.y + 2, strip.z + 110], 23, 300);
    return;
  }

  // Default scene, 'flight': fresh off Haven Field, first ring ahead.
  api.startMission(0);
  placeAirborne(G, [0, 82, 170], 0, 38, 0.75);
  const ring = G.rings[0];
  flyToward(G, api, [ring.x, ring.y, ring.z], 38, 240);
}
