// Sound, all synthesized with WebAudio — no audio files to load. A little
// two-oscillator engine whose pitch and growl follow the throttle, a
// two-note chime for a ring threaded, a soft thud scaled by how hard you
// arrived, and a short fanfare for a delivery made. The context is created
// on the first user gesture, as browsers require.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let engineFilter = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 52;
    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 26;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOsc.start();
    engineOsc2.start();
    return true;
  }

  /** Engine note for the current throttle and speed; call every frame. */
  function setEngine(throttle, speed, running) {
    if (!ctx || !engineGain) return;
    const t = ctx.currentTime;
    const level = muted || !running ? 0 : 0.02 + throttle * 0.075;
    engineGain.gain.setTargetAtTime(level, t, 0.08);
    const hz = 48 + throttle * 74 + speed * 0.35;
    engineOsc.frequency.setTargetAtTime(hz, t, 0.1);
    engineOsc2.frequency.setTargetAtTime(hz / 2, t, 0.1);
    engineFilter.frequency.setTargetAtTime(300 + throttle * 700, t, 0.1);
  }

  function tone(freq, at, dur, type = 'sine', gain = 0.12) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  /** Two rising notes when a ring is threaded. */
  function chime() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    tone(880, t, 0.16);
    tone(1318, t + 0.1, 0.24);
  }

  /** A short fanfare arpeggio for a completed delivery. */
  function fanfare() {
    if (!ensure()) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.13, 0.3, 'triangle', 0.13));
  }

  /** Landing thud; `hard` 0 (greased) to 1 (crash) scales the noise burst. */
  function thud(hard) {
    if (!ensure() || muted) return;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * (0.12 + hard * 0.35));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240 + hard * 500;
    const g = ctx.createGain();
    g.gain.value = 0.25 + hard * 0.5;
    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(t);
    if (hard > 0.6) tone(90, t, 0.5, 'sine', 0.3);
  }

  function click() {
    if (!ensure()) return;
    tone(660, ctx.currentTime, 0.06, 'triangle', 0.06);
  }

  return {
    unlock: ensure,
    setEngine,
    chime,
    fanfare,
    thud,
    click,
    toggleMute() {
      muted = !muted;
      if (muted && engineGain) engineGain.gain.value = 0;
      return muted;
    },
    isMuted: () => muted,
  };
}
