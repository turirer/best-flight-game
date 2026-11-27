// Boot and the one loop for Skyhaven Courier. The world advances in fixed
// 1/60 s steps; screens (title, briefing, flying, paused, delivered,
// crashed, help) are DOM panels over the 3D view. This module owns the game
// state, the ring and landing rules, scoring and mission progression, and
// hands the state to the renderer and HUD each frame.
//
// ?shot=menu|flight|rings|landing stages a deterministic scene instead
// (see shots.js), paints it, and sets window.__shotReady for screenshots.
import { buildWorld, runwayAt, runwayById } from './world.js';
import { buildAircraft } from './plane.js';
import {
  EV_CRASH, EV_STALL, EV_TAKEOFF, EV_TOUCHDOWN,
  autopilotInput, createFlight, stepFlight,
} from './flight.js';
import { MISSIONS, freshRings } from './missions.js';
import { createRenderer } from './render.js';
import { drawHud } from './hud.js';
import {
  ACT_AUTOPILOT, ACT_CAMERA, ACT_CONFIRM, ACT_MUTE, ACT_PAUSE, ACT_RESTART,
  createInput,
} from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;
const SAVE_KEY = 'skyhaven-courier-v1';
const CAM_MODES = ['chase', 'cockpit', 'orbit'];

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = createRenderer(canvas);
const input = createInput();
const audio = createAudio();

const G = {
  screen: 'title',
  world: buildWorld(),
  aircraft: buildAircraft(),
  missionIndex: 0,
  mission: MISSIONS[0],
  rings: [],
  nextRing: 0,
  destination: runwayById(MISSIONS[0].to),
  flight: null,
  score: 0,
  missionTime: 0,
  elapsed: 0,
  message: null,
  camMode: 'orbit',
  autopilot: false,
  orbitAngle: 0.6,
  timeOfDay: 'day',
  objectiveText: '',
  frozen: false,
  hasFlown: false,
  prevRingD: null,
  wrongStripWarned: false,
};

// ---- saved progress -------------------------------------------------------

function loadProgress() {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage may be off; progress then lasts this visit */ }
  return { best: {}, done: [] };
}

const progress = loadProgress();

function saveProgress() {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(progress));
  } catch { /* see loadProgress */ }
}

function missionUnlocked(index) {
  return index === 0 || progress.done.includes(MISSIONS[index - 1].id);
}

// ---- screens --------------------------------------------------------------

const SCREEN_IDS = {
  title: 'screen-title',
  briefing: 'screen-briefing',
  paused: 'screen-pause',
  complete: 'screen-complete',
  crashed: 'screen-crashed',
  help: 'screen-help',
};

function showScreen(name) {
  G.screen = name;
  for (const [key, id] of Object.entries(SCREEN_IDS)) {
    document.getElementById(id).classList.toggle('hidden', key !== name);
  }
  const inFlight = name === 'play' || name === 'paused';
  document.getElementById('util-bar').classList.toggle('hidden', !inFlight);
  document.getElementById('stick-left').classList.toggle('hidden', !inFlight);
  document.getElementById('stick-right').classList.toggle('hidden', !inFlight);
}

function announce(text) {
  statusEl.textContent = text;
}

function say(text, color = '#eef4fb', secs = 3.2) {
  G.message = { text, color, until: G.elapsed + secs };
}

function buildMissionList() {
  const list = document.getElementById('mission-list');
  list.innerHTML = '';
  MISSIONS.forEach((mission, index) => {
    const btn = document.createElement('button');
    btn.className = 'mission-btn';
    const unlocked = missionUnlocked(index);
    btn.disabled = !unlocked;
    const best = progress.best[mission.id];
    const left = document.createElement('span');
    left.innerHTML = `${mission.name}<span class="sub">${unlocked ? mission.sub : 'Complete the previous run to unlock'}</span>`;
    const right = document.createElement('span');
    right.className = 'best';
    right.textContent = best ? `Best ${best}` : '';
    btn.append(left, right);
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      openBriefing(index);
    });
    list.append(btn);
  });
}

function openBriefing(index) {
  startMission(index);
  const m = G.mission;
  document.getElementById('brief-name').textContent = m.name;
  document.getElementById('brief-text').textContent = m.briefing;
  const objectives = [
    `Thread ${m.rings.length} rings in order`,
    `Land at ${runwayById(m.to).name}`,
    `Fuel aboard: ${m.fuel}% · par time ${Math.floor(m.par / 60)}:${String(m.par % 60).padStart(2, '0')}`,
  ];
  if (m.cargo) objectives.push('Cargo aboard: heavier handling, earlier stall');
  if (m.wind.gust > 0) objectives.push('Gusty wind expected');
  if (m.timeOfDay !== 'day') objectives.push(m.timeOfDay === 'night' ? 'Night flight: strips and rings are lit' : 'Evening light');
  document.getElementById('brief-objectives').innerHTML = objectives.map((o) => `<li>${o}</li>`).join('');
  G.camMode = 'orbit';
  showScreen('briefing');
  announce(`Briefing: ${m.name}.`);
}

// ---- mission setup --------------------------------------------------------

function startMission(index) {
  G.missionIndex = index;
  G.mission = MISSIONS[index];
  G.rings = freshRings(G.mission);
  G.nextRing = 0;
  G.destination = runwayById(G.mission.to);
  G.flight = createFlight(runwayById(G.mission.from), G.mission.fuel);
  G.score = 0;
  G.missionTime = 0;
  G.message = null;
  G.autopilot = false;
  G.hasFlown = false;
  G.prevRingD = null;
  G.wrongStripWarned = false;
  G.timeOfDay = G.mission.timeOfDay;
  document.getElementById('btn-auto').classList.remove('on');
}

function beginFlight() {
  G.camMode = 'chase';
  showScreen('play');
  announce(`Flying ${G.mission.name}. Full throttle to take off.`);
}

// ---- one fixed step of gameplay -------------------------------------------

function ringSignedDistance(ring, pos) {
  const nx = Math.sin(ring.heading);
  const nz = -Math.cos(ring.heading);
  return (pos[0] - ring.x) * nx + (pos[2] - ring.z) * nz;
}

function checkRing() {
  if (G.nextRing < 0 || G.nextRing >= G.rings.length) return;
  const ring = G.rings[G.nextRing];
  const pos = G.flight.pos;
  const d = ringSignedDistance(ring, pos);
  if (G.prevRingD !== null && (G.prevRingD < 0) !== (d < 0)) {
    const nx = Math.sin(ring.heading);
    const nz = -Math.cos(ring.heading);
    const rx = pos[0] - ring.x - nx * d;
    const ry = pos[1] - ring.y;
    const rz = pos[2] - ring.z - nz * d;
    const radial = Math.hypot(rx, ry, rz);
    if (radial <= ring.r) {
      ring.passed = true;
      G.score += 100;
      audio.chime();
      const done = G.rings.filter((r) => r.passed).length;
      say(done === G.rings.length ? 'All rings threaded — bring her home!' : `Ring ${done} of ${G.rings.length}`, '#ffd97a');
      G.nextRing += 1;
      if (G.nextRing >= G.rings.length) G.nextRing = -1;
      G.prevRingD = null;
      return;
    }
    say('Missed the ring — circle back!', '#ff9a8a', 2.4);
  }
  G.prevRingD = d;
}

const LANDING_BONUS = { butter: 300, firm: 150, hard: 50, rough: 25 };

function completeMission() {
  const st = G.flight;
  const landingBonus = LANDING_BONUS[st.lastTouchdown?.kind] ?? 0;
  const hullBonus = Math.round(st.hull) * 2;
  const fuelBonus = Math.round(st.fuel);
  const timeBonus = Math.max(0, Math.round(G.mission.par - G.missionTime)) * 5;
  const total = G.score + landingBonus + hullBonus + fuelBonus + timeBonus;
  const id = G.mission.id;
  if (!progress.done.includes(id)) progress.done.push(id);
  if (!progress.best[id] || total > progress.best[id]) progress.best[id] = total;
  saveProgress();
  buildMissionList();

  const mins = Math.floor(G.missionTime / 60);
  const secs = Math.floor(G.missionTime % 60);
  document.getElementById('complete-line').textContent =
    `${G.destination.name} reached in ${mins}:${String(secs).padStart(2, '0')} — hull ${Math.round(st.hull)}%, fuel ${Math.round(st.fuel)}% left.`;
  const rows = [
    ['Rings threaded', G.score],
    ['Landing', landingBonus],
    ['Hull intact', hullBonus],
    ['Fuel to spare', fuelBonus],
    ['Under par time', timeBonus],
  ];
  document.getElementById('score-table').innerHTML =
    rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('') +
    `<tr class="total"><td>Total</td><td>${total}</td></tr>`;
  document.getElementById('btn-next').disabled = G.missionIndex >= MISSIONS.length - 1;
  audio.fanfare();
  showScreen('complete');
  announce(`Delivered. Score ${total}.`);
}

function advance(controls) {
  if (G.screen !== 'play') return;
  const env = { wind: G.mission.wind, cargo: G.mission.cargo, elapsed: G.elapsed };
  const res = stepFlight(G.flight, controls, STEP, env);
  G.missionTime += STEP;
  G.elapsed += STEP;

  if (res.events & EV_TAKEOFF) {
    G.hasFlown = true;
    G.wrongStripWarned = false;
    say('Airborne!', '#6fe08a', 2);
  }
  if (res.events & EV_STALL) say('Stall! Nose down, add power', '#ff5a4a', 2.4);
  if (res.events & EV_TOUCHDOWN && res.touchdown) {
    const t = res.touchdown;
    audio.thud(t.kind === 'butter' ? 0.1 : t.kind === 'firm' ? 0.3 : t.kind === 'hard' ? 0.6 : 0.45);
    if (t.kind === 'butter') say('Butter-smooth landing!', '#6fe08a');
    else if (t.kind === 'firm') say('Firm arrival.', '#eef4fb');
    else if (t.kind === 'hard') say('Hard landing — hull damaged', '#ff9a8a');
    else if (t.kind === 'rough') say('Rough field landing!', '#ffd97a');
  }
  if (res.events & EV_CRASH) {
    audio.thud(1);
    document.getElementById('crash-reason').textContent = res.crashReason || 'The Kestrel came to grief.';
    showScreen('crashed');
    announce(`Crashed. ${res.crashReason}`);
    return;
  }

  checkRing();

  // Stopped on the ground: delivered, or parked at the wrong strip.
  const st = G.flight;
  if (st.onGround && st.speed < 0.6 && G.hasFlown) {
    const strip = runwayAt(st.pos[0], st.pos[2]);
    if (G.nextRing === -1 && strip && strip.id === G.destination.id) {
      completeMission();
    } else if (strip && strip.id !== G.destination.id && !G.wrongStripWarned) {
      G.wrongStripWarned = true;
      say(`Down at ${strip.name} — ${G.nextRing >= 0 ? 'rings still to fly' : `destination is ${G.destination.name}`}. Take off again.`, '#ffd97a', 4);
    }
  }
}

/** Where the autopilot aims: next ring, else a two-phase approach. */
function autopilotTarget() {
  if (G.nextRing >= 0) {
    const r = G.rings[G.nextRing];
    return { point: [r.x, r.y, r.z], speed: 38 };
  }
  const d = G.destination;
  const fx = Math.sin(d.heading);
  const fz = -Math.cos(d.heading);
  const dist = Math.hypot(G.flight.pos[0] - d.x, G.flight.pos[2] - d.z);
  if (dist > 620) return { point: [d.x - fx * 520, d.y + 48, d.z - fz * 520], speed: 34 };
  return { point: [d.x + fx * 30, d.y + 1.5, d.z + fz * 30], speed: 23 };
}

function currentControls() {
  const manual = input.controls();
  if (G.autopilot && !input.anyHeld()) {
    const { point, speed } = autopilotTarget();
    return autopilotInput(G.flight, point, speed, STEP);
  }
  return manual;
}

function objectiveLine() {
  if (!G.hasFlown && G.flight.onGround) return `Take off from ${runwayById(G.mission.from).name}`;
  if (G.nextRing >= 0) return `Ring ${G.nextRing + 1} of ${G.rings.length}`;
  return `Land at ${G.destination.name}`;
}

// ---- actions and buttons ----------------------------------------------------

function cycleCamera() {
  const next = CAM_MODES[(CAM_MODES.indexOf(G.camMode) + 1) % CAM_MODES.length];
  G.camMode = next;
  say(`Camera: ${next}`, '#9db9d6', 1.6);
}

function toggleAutopilot() {
  G.autopilot = !G.autopilot;
  document.getElementById('btn-auto').classList.toggle('on', G.autopilot);
  say(G.autopilot ? 'Autopilot engaged' : 'Autopilot off — you have the controls', '#9db9d6', 2);
}

function toggleMute() {
  const muted = audio.toggleMute();
  document.getElementById('btn-mute').textContent = muted ? '🔇' : '🔊';
  document.getElementById('btn-mute-title').textContent = muted ? 'Sound: off' : 'Sound: on';
}

function handleActions() {
  const actions = input.takeActions();
  if (!actions) return;
  audio.unlock();
  if (actions & ACT_MUTE) toggleMute();
  if (actions & ACT_CAMERA && (G.screen === 'play' || G.screen === 'paused')) cycleCamera();
  if (actions & ACT_AUTOPILOT && G.screen === 'play') toggleAutopilot();
  if (actions & ACT_PAUSE) {
    if (G.screen === 'play') { showScreen('paused'); announce('Paused.'); }
    else if (G.screen === 'paused') { showScreen('play'); announce('Flying.'); }
  }
  if (actions & ACT_RESTART && ['play', 'paused', 'crashed', 'complete'].includes(G.screen)) {
    startMission(G.missionIndex);
    beginFlight();
  }
  if (actions & ACT_CONFIRM) {
    if (G.screen === 'title') {
      const first = MISSIONS.findIndex((m) => !progress.done.includes(m.id));
      openBriefing(first >= 0 ? first : 0);
    } else if (G.screen === 'briefing') beginFlight();
    else if (G.screen === 'crashed') { startMission(G.missionIndex); beginFlight(); }
    else if (G.screen === 'complete' && G.missionIndex < MISSIONS.length - 1) openBriefing(G.missionIndex + 1);
    else if (G.screen === 'paused') showScreen('play');
  }
}

function wireButtons() {
  const on = (id, fn) => document.getElementById(id).addEventListener('click', () => { audio.unlock(); audio.click(); fn(); });
  on('btn-help', () => showScreen('help'));
  on('btn-help-back', () => showScreen('title'));
  on('btn-mute-title', toggleMute);
  on('btn-mute', toggleMute);
  on('btn-start', beginFlight);
  on('btn-brief-back', () => showScreen('title'));
  on('btn-pause', () => input.press(ACT_PAUSE));
  on('btn-resume', () => showScreen('play'));
  on('btn-restart-pause', () => { startMission(G.missionIndex); beginFlight(); });
  on('btn-quit-pause', () => { startMission(G.missionIndex); G.camMode = 'orbit'; showScreen('title'); });
  on('btn-camera', cycleCamera);
  on('btn-auto', toggleAutopilot);
  on('btn-next', () => openBriefing(Math.min(G.missionIndex + 1, MISSIONS.length - 1)));
  on('btn-replay', () => { startMission(G.missionIndex); beginFlight(); });
  on('btn-menu-complete', () => { G.camMode = 'orbit'; showScreen('title'); });
  on('btn-retry', () => { startMission(G.missionIndex); beginFlight(); });
  on('btn-menu-crash', () => { startMission(G.missionIndex); G.camMode = 'orbit'; showScreen('title'); });
}

// ---- the loop ----------------------------------------------------------------

function frame(now, last, accumulator) {
  requestAnimationFrame((t) => frame(t, now, accumulator));
  const dtFrame = Math.min((now - last) / 1000, MAX_FRAME);
  handleActions();

  if (!G.frozen) {
    if (G.screen === 'play') {
      accumulator += dtFrame;
      while (accumulator >= STEP && G.screen === 'play') {
        advance(currentControls());
        accumulator -= STEP;
      }
    } else if (G.screen !== 'paused') {
      G.elapsed += dtFrame;
      G.orbitAngle += dtFrame * 0.06;
      accumulator = 0;
    } else {
      accumulator = 0;
    }
  }

  G.objectiveText = objectiveLine();
  renderer.draw(G);
  if (G.screen === 'play' || G.screen === 'paused') {
    const { W, H } = renderer.size();
    drawHud(canvas.getContext('2d'), W, H, G);
  }

  const st = G.flight;
  audio.setEngine(st.throttle, st.speed, G.screen === 'play');

  if (G.frozen) {
    G.frozenFrames = (G.frozenFrames || 0) + 1;
    if (G.frozenFrames >= 2) window.__shotReady = true;
  }
}

// A small read-only window for the screenshot driver's play checks.
window.__skyhaven = {
  state: () => ({
    screen: G.screen,
    pos: [...G.flight.pos],
    speed: G.flight.speed,
    score: G.score,
    nextRing: G.nextRing,
    onGround: G.flight.onGround,
    hull: G.flight.hull,
  }),
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.screen === 'play') showScreen('paused');
});

buildMissionList();
wireButtons();

if (shotName) {
  showScreen('play');
  stageShot(shotName, G, { startMission, advance, setScreen: showScreen });
  G.frozen = true;
} else {
  startMission(0);
  showScreen('title');
  announce('Skyhaven Courier. Pick a mission to fly.');
}
requestAnimationFrame((t) => frame(t, t, 0));
