// sfx.js — procedural sound effects + background music for Bonestomp.
// Pure Web Audio API: no samples, no libraries. Every sound is synthesized
// on the fly and lightly randomized so repeats never sound identical.
//
// Usage: call initAudio() on the first user gesture, then play*() freely.
// Every play*() is a silent no-op if audio is not initialized or muted.
// startMusic() may be called any time: the music waits for initAudio().
//
// Quality: at initAudio() the key sounds (stomp, bone collapse, crunch, kill confirm,
// coins, hit-stop, stingers, explosion, enemy deaths and steps, ground break, ...) are
// pre-rendered in the background into 1-5 random variations each (OfflineAudioContext,
// modal resonators + saturation + a small room), then played back as buffers with
// slight random pitch / gain / pan. Until a buffer is ready, live synthesis plays.
// v5: the soap-bubble pop (playBubblePop, the hero sound: squish + plop + sub + droplets,
// then a kind-flavoured "ta-da-DING", climbing the pentatonic on streaks), bubble spawn /
// wobble, power-up "effect starts" cues, title-screen foot sounds and the treasure hoard.
// v6: Archer / Bomber / Digger / Bone Rider skeletons, the Super Stomp (charge tick, ready
// shimmer, the biggest impact in the game), perk cards and side-banner whooshes.
// withPan(p, fn) pans every sound started inside fn(). Each play*() call is one
// voice group with a priority (0 ambient, 1 normal, 2 core feedback); above
// MAX_GROUPS concurrent sounds the oldest group of the lowest priority is faded out.
//
// Clean mix: every group's level is scaled by how crowded that instant already is
// (groups started within ~60 ms) and by how many copies of the same sound just
// started, so a 6-kill stomp stays punchy instead of stacking into mush. The master
// chain trims sub rumble (high-pass), a touch of low-mid boxiness and harsh highs
// (gentle high shelf) before the glue compressor and limiter.
//
// Signal flow:
//   voices ─> group gain (─> pan) ─> sfxBus ─┐
//   music voices ─> dayBus/nightBus ─> musicBus ─> mood filters ─> musicDuck ─┤─> master ─> EQ ─> glue comp ─> limiter ─> out
//   (any voice) ─> send ─> one shared ConvolverNode (generated impulse) ┘
//
// (Testing aid: initAudio(someOfflineAudioContext) binds the module to that
// context instead of creating a realtime one, so sounds can be rendered;
// _setTestTime(t) makes the next play*() calls start at context time t and
// bypass rate limiting; _musicScheduleUntil(t) schedules music up to time t.)

let ctx = null;
let master = null;
let comp = null;
let limiter = null;
let sfxBus = null;
let revIn = null;
let noiseBuf = null;
let muted = false;
let activeVoices = 0;
let testTime = null;

// Per-call voice groups: every play*() call gets its own GainNode (optionally
// panned with withPan()), so whole sounds can be stolen when too many overlap.
let curOut = null;               // group node of the sound being built (null = sfxBus)
let curPan = 0;                  // pan set by withPan()
let callEnd = 0;                 // latest stop time scheduled by the sound being built
let rendering = false;           // true while a sound is built into an OfflineAudioContext
let usePre = true;               // play pre-rendered buffers when they are ready
let useDensity = true;           // crowd-aware group levels (testing aid can turn it off)
let useDynamics = true;          // master compressor + limiter (testing aid: off = linear measurement)
let impulseBuf = null;           // 1-sample impulse (+ silent loop) that excites modal resonators
const groups = [];               // live voice groups, oldest first
const MAX_GROUPS = 32;           // concurrent sounds before the oldest is faded out

const MASTER_GAIN = 0.6;
const MAX_VOICES = 420;          // hard safety cap on simultaneous sources
const RATE_WINDOW_MS = 50;
const RATE_MAX = 6;
const recent = new Map();        // sound name -> recent trigger timestamps

// ---------------------------------------------------------------- utilities

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const EPS = 0.0001;

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function isOffline(c) {
  return typeof OfflineAudioContext !== 'undefined' && c instanceof OfflineAudioContext;
}

// A short, soft, slightly dark stereo room: one shared convolver for everything.
function makeImpulse(c, seconds = 1.1) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const k = 0.55 + 0.4 * u;                        // darker as it decays
      lp = lp * k + (Math.random() * 2 - 1) * (1 - k);
      d[i] = lp * Math.pow(1 - u, 2.2) * (i < c.sampleRate * 0.012 ? i / (c.sampleRate * 0.012) : 1) * 2.2;
    }
  }
  return buf;
}

function buildGraph(c) {
  // Glue compressor, then a fast limiter so nothing ever clips.
  comp = c.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 10;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.16;
  if (!useDynamics) comp.ratio.value = 1;

  limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -4;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.09;
  if (!useDynamics) limiter.ratio.value = 1;

  master = c.createGain();
  master.gain.value = muted ? 0 : MASTER_GAIN;
  // Cleaning EQ: no sub-sonic rumble, a little less low-mid "box", softer top.
  const hp = c.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 30; hp.Q.value = 0.6;
  const mud = c.createBiquadFilter();
  mud.type = 'peaking'; mud.frequency.value = 320; mud.Q.value = 0.9; mud.gain.value = -1.5;
  const shelf = c.createBiquadFilter();
  shelf.type = 'highshelf'; shelf.frequency.value = 7500; shelf.gain.value = -2.5;
  master.connect(hp); hp.connect(mud); mud.connect(shelf); shelf.connect(comp);
  comp.connect(limiter);
  limiter.connect(c.destination);

  sfxBus = c.createGain();
  sfxBus.gain.value = 1;
  sfxBus.connect(master);

  // Shared reverb send.
  revIn = c.createGain();
  revIn.gain.value = 1;
  const conv = c.createConvolver();
  conv.normalize = true;
  conv.buffer = makeImpulse(c);
  const wet = c.createGain();
  wet.gain.value = 0.5;
  revIn.connect(conv);
  conv.connect(wet);
  wet.connect(master);

  // 1 second of white noise, created once and reused by every noise voice.
  const len = Math.floor(c.sampleRate * 1.0);
  noiseBuf = c.createBuffer(1, len, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

  impulseBuf = makeImpulseBuf(c);
  buildMusicGraph(c);
}

// One unit impulse followed by silence; looping the silent part keeps the
// source (and the resonators it feeds) alive until stop().
function makeImpulseBuf(c) {
  const b = c.createBuffer(1, 256, c.sampleRate);
  b.getChannelData(0)[0] = 1;
  return b;
}

// Returns the start time if the sound may play, otherwise null.
function begin(name) {
  if (!ctx || !master || muted || ctx.state === 'closed') return null;
  if (testTime !== null) return testTime;
  if (activeVoices > MAX_VOICES) return null;
  const t = now();
  let list = recent.get(name);
  if (!list) { list = []; recent.set(name, list); }
  while (list.length && t - list[0] > RATE_WINDOW_MS) list.shift();
  if (list.length >= RATE_MAX) return null;
  list.push(t);
  return ctx.currentTime + 0.005;
}

function noteEnd(t) { if (t > callEnd) callEnd = t; }

// How crowded is the instant t0? Scales a new sound down when many sounds (or many
// copies of the same sound) start together, so big moments stay clear, not mushy.
function densityGain(t0, name, pri) {
  let n = 0, same = 0;
  for (const gr of groups) {
    if (gr.end <= t0) continue;
    const dt = Math.abs(gr.t0 - t0);
    if (dt < 0.06) n++;
    if (dt < 0.045 && gr.name === name) same++;
  }
  if (!useDensity) return 1;
  const w = pri >= 2 ? 0.035 : pri === 1 ? 0.06 : 0.1;
  return Math.pow(0.78, Math.min(same, 5)) / Math.sqrt(1 + w * n);
}

// Open a voice group for one play*() call: GainNode (-> StereoPanner) -> sfxBus.
function openGroup(t0, level = 1, name = '', pri = 1) {
  const saved = { out: curOut, end: callEnd, t0, g: null, nodes: [], name, pri };
  const g = ctx.createGain();
  g.gain.value = level * densityGain(t0, name, pri);
  saved.g = g;
  saved.nodes.push(g);
  if (curPan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(curPan, -1, 1);
    g.connect(p);
    p.connect(sfxBus);
    saved.nodes.push(p);
  } else g.connect(sfxBus);
  curOut = g;
  callEnd = t0;
  return saved;
}

// Close the group: register it, steal the oldest sounds above MAX_GROUPS, schedule cleanup.
function closeGroup(s) {
  const end = callEnd;
  curOut = s.out;
  callEnd = Math.max(s.end, end);
  for (let i = groups.length - 1; i >= 0; i--) if (groups[i].end <= s.t0) groups.splice(i, 1);
  if (end > s.t0) groups.push({ g: s.g, end, t0: s.t0, name: s.name, pri: s.pri });
  while (groups.length > MAX_GROUPS) {
    // Steal the oldest sound of the lowest priority (footsteps go before kills).
    let vi = 0;
    for (let i = 1; i < groups.length; i++) if (groups[i].pri < groups[vi].pri) vi = i;
    const old = groups.splice(vi, 1)[0];
    try {
      old.g.gain.cancelScheduledValues(s.t0);
      old.g.gain.setValueAtTime(old.g.gain.value, s.t0);
      old.g.gain.setTargetAtTime(0, s.t0, 0.015);
    } catch (e) { /* ignore */ }
  }
  if (!isOffline(ctx) && typeof setTimeout !== 'undefined') {
    const ms = Math.max(200, (end - ctx.currentTime + 0.4) * 1000);
    setTimeout(() => { for (const n of s.nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } } }, ms);
  }
}

// Wraps a sound body so nothing ever throws into game code. level = mix gain of the
// whole sound, pri = voice-stealing priority (0 ambient, 1 normal, 2 core feedback).
function sound(name, body, level = 1, pri = 1) {
  return (...args) => {
    let grp = null;
    try {
      const t0 = begin(name);
      if (t0 === null) return;
      grp = openGroup(t0, level, name, pri);
      body(t0, ...args);
    } catch (e) {
      // Audio must never break the game.
      if (typeof console !== 'undefined' && console.debug) console.debug('[sfx]', name, e);
    } finally {
      if (grp) { try { closeGroup(grp); } catch (e) { curOut = null; } }
    }
  };
}

// Attach end-of-life cleanup to a source and the nodes in its chain.
function track(src, nodes) {
  const counted = !rendering;
  if (counted) activeVoices++;
  src.onended = () => {
    if (counted) activeVoices = Math.max(0, activeVoices - 1);
    try { src.disconnect(); } catch (e) { /* ignore */ }
    for (const n of nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
  };
}

// End of a voice chain: optional stereo placement, output bus, optional reverb send.
function tail(node, pan, out, rev) {
  const nodes = [];
  let end = node;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    node.connect(p);
    end = p;
    nodes.push(p);
  }
  end.connect(out || curOut || sfxBus);
  if (rev && revIn) {
    const s = ctx.createGain();
    s.gain.value = rev;
    end.connect(s);
    s.connect(revIn);
    nodes.push(s);
  }
  return nodes;
}

// Percussive envelope: 0 -> peak (attack) -> ~0 (exponential decay).
function envelope(param, t, attack, peak, decay) {
  param.value = 0;                                     // silent before t, too (no click at sub-sample starts)
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(Math.max(peak, EPS), t + attack);
  param.exponentialRampToValueAtTime(EPS, t + attack + decay);
}

// Multi-point linear gain curve [[dt, value], ...], silent at t (end on 0 for no click).
function gainEnv(param, t, pts) {
  param.value = 0;
  param.setValueAtTime(0, t);
  for (const [dt, v] of pts) param.linearRampToValueAtTime(Math.max(0, v), t + dt);
}

// Schedule exponential ramps through [[dt, value], ...] points.
function points(param, t, pts) {
  param.setValueAtTime(Math.max(pts[0][1], 1), t + pts[0][0]);
  for (let i = 1; i < pts.length; i++) param.exponentialRampToValueAtTime(Math.max(pts[i][1], 1), t + pts[i][0]);
}

/**
 * Oscillator voice.
 * opts: type, f0, f1 (exp glide target), glide (glide time), pts ([[dt,f],...] instead of f0/f1),
 *       t, attack, dur, gain, pan, out, rev, detune,
 *       filter {type,freq,Q, pts:[[dt,f],...]}, vibrato {rate, depth}
 */
function tone(o) {
  const t = o.t;
  const attack = o.attack ?? 0.003;
  const dur = o.dur ?? 0.1;
  const osc = ctx.createOscillator();
  osc.type = o.type || 'sine';
  if (o.pts) points(osc.frequency, t, o.pts);
  else {
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(o.f1, 1), t + (o.glide ?? dur));
    }
  }
  if (o.detune) osc.detune.value = o.detune;

  const g = ctx.createGain();
  // gpts [[dt, gain], ...] (linear, last point should be 0) replaces the percussive envelope.
  const life = o.gpts ? o.gpts[o.gpts.length - 1][0] : attack + dur;
  if (o.gpts) gainEnv(g.gain, t, o.gpts);
  else envelope(g.gain, t, attack, o.gain ?? 0.3, dur);

  const nodes = [g];
  let head = osc;
  if (o.filter) {
    const f = ctx.createBiquadFilter();
    f.type = o.filter.type || 'lowpass';
    if (o.filter.pts) points(f.frequency, t, o.filter.pts);
    else f.frequency.value = o.filter.freq;
    f.Q.value = o.filter.Q ?? 0.7;
    head.connect(f);
    head = f;
    nodes.push(f);
  }
  head.connect(g);

  let lfo = null;
  if (o.vibrato) {
    lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = o.vibrato.rate;
    lg.gain.value = o.vibrato.depth;
    lfo.connect(lg);
    lg.connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + life + 0.05);
    nodes.push(lg);
    lfo.onended = () => { try { lfo.disconnect(); } catch (e) { /* ignore */ } };
  }

  nodes.push(...tail(g, o.pan, o.out, o.rev));
  osc.start(t);
  osc.stop(t + life + 0.05);
  noteEnd(t + life + 0.05);
  track(osc, nodes);
  return osc;
}

/**
 * Filtered noise voice.
 * opts: t, attack, dur, gain, pan, out, rev, type (filter), freq, freqEnd, Q, rate
 */
function noise(o) {
  const t = o.t;
  const attack = o.attack ?? 0.002;
  const dur = o.dur ?? 0.05;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  if (o.rate) src.playbackRate.value = o.rate;

  const f = ctx.createBiquadFilter();
  f.type = o.type || 'bandpass';
  f.frequency.setValueAtTime(o.freq ?? 1000, t);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(o.freqEnd, 20), t + attack + dur);
  f.Q.value = o.Q ?? 1;

  const g = ctx.createGain();
  envelope(g.gain, t, attack, o.gain ?? 0.3, dur);

  src.connect(f);
  f.connect(g);
  const nodes = [f, g, ...tail(g, o.pan, o.out, o.rev)];
  src.start(t, Math.random() * 0.9);
  src.stop(t + attack + dur + 0.05);
  noteEnd(t + attack + dur + 0.05);
  track(src, nodes);
  return src;
}

// Formant table for the little cartoon voices (F1, F2, F3 in Hz).
const VOWELS = {
  a: [780, 1180, 2500], aa: [700, 1100, 2450], o: [520, 860, 2450], u: [360, 720, 2350],
  uh: [620, 1150, 2500], e: [480, 1900, 2600], i: [310, 2250, 3000], r: [460, 1250, 1650],
};

/**
 * Comic formant voice: a buzzy source through three parallel band-pass "mouth" filters.
 * opts: t, dur, pitch [[dt,f],...], vowels [[dt,'a'],...], gain, attack, pan, rev, type,
 *       vib {rate, depth}, shift (formant scale, >1 = smaller/cuter mouth)
 */
function voice(o) {
  const t = o.t, dur = o.dur;
  const attack = o.attack ?? 0.015;
  const shift = o.shift ?? 1.15;
  const osc = ctx.createOscillator();
  osc.type = o.type || 'sawtooth';
  points(osc.frequency, t, o.pitch);

  const env = ctx.createGain();
  env.gain.value = 0;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(o.gain ?? 0.3, t + attack);
  env.gain.setValueAtTime(o.gain ?? 0.3, t + dur * 0.55);
  env.gain.exponentialRampToValueAtTime(EPS, t + dur);

  const nodes = [env];
  const qs = [7, 10, 14], gs = [1, 0.55, 0.22];
  for (let k = 0; k < 3; k++) {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = qs[k];
    const v = o.vowels;
    f.frequency.setValueAtTime(VOWELS[v[0][1]][k] * shift, t + v[0][0]);
    for (let i = 1; i < v.length; i++) f.frequency.linearRampToValueAtTime(VOWELS[v[i][1]][k] * shift, t + v[i][0]);
    const fg = ctx.createGain();
    fg.gain.value = gs[k] * 3.2;                       // narrow bands: make up the level
    osc.connect(f); f.connect(fg); fg.connect(env);
    nodes.push(f, fg);
  }
  if (o.vib) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = o.vib.rate;
    lg.gain.value = o.vib.depth;
    lfo.connect(lg); lg.connect(osc.frequency);
    lfo.start(t); lfo.stop(t + dur + 0.05);
    nodes.push(lg);
    lfo.onended = () => { try { lfo.disconnect(); } catch (e) { /* ignore */ } };
  }
  nodes.push(...tail(env, o.pan, o.out, o.rev));
  osc.start(t);
  osc.stop(t + dur + 0.05);
  noteEnd(t + dur + 0.05);
  track(osc, nodes);
}

// Struck metal / bell: a stack of inharmonic sine partials with their own decays.
function bell(t, f, ratios, gains, decays, o = {}) {
  for (let i = 0; i < ratios.length; i++) {
    tone({
      type: 'sine', t, attack: o.attack ?? 0.001, dur: decays[i],
      f0: f * ratios[i] * (o.bend ? o.bend : 1), f1: f * ratios[i], glide: 0.03,
      detune: rand(-6, 6), gain: gains[i] * (o.gain ?? 1), pan: o.pan, rev: o.rev, out: o.out,
    });
  }
}

// A single hollow, woody bone "clack": a resonant noise tick plus a tiny
// two-mode knock (fundamental + ~2.76x partial, like a struck wooden bar).
function clack(t, freq, gain, pan = 0, knockFreq = null) {
  // Resonant click — the dry, sharp "tk".
  noise({
    t, attack: 0.0008, dur: rand(0.012, 0.026), gain: gain * rand(0.8, 1.1),
    type: 'bandpass', freq, freqEnd: freq * rand(0.8, 0.95), Q: rand(8, 18), pan,
  });
  // Hollow knock body — the "tok".
  const kf = knockFreq ?? freq * rand(0.3, 0.45);
  tone({
    type: Math.random() < 0.5 ? 'triangle' : 'sine',
    t, attack: 0.001, dur: rand(0.025, 0.045),
    f0: kf * 1.08, f1: kf * 0.92, glide: 0.03,
    gain: gain * rand(0.45, 0.65), pan,
  });
  tone({
    type: 'sine', t, attack: 0.0006, dur: rand(0.01, 0.018),
    f0: kf * 2.76, f1: kf * 2.6, glide: 0.015,
    gain: gain * 0.22, pan,
  });
}

// Tiny glassy sparkle pings scattered in time (coins, fanfares).
function sparkle(t, n, span, gain, lo = 4200, hi = 7200, rev = 0.15) {
  for (let i = 0; i < n; i++) {
    tone({
      type: 'sine', t: t + Math.random() * span, attack: 0.001, dur: rand(0.04, 0.1),
      f0: rand(lo, hi), gain: gain * rand(0.6, 1), pan: rand(-0.7, 0.7), rev,
    });
  }
}

// Plucky "chip" note used by stingers: triangle body + soft square edge + octave sine.
function chime(t, f, dur, gain, o = {}) {
  tone({ type: 'triangle', t, attack: 0.002, dur, f0: f, gain, pan: o.pan, rev: o.rev });
  tone({ type: 'square', t, attack: 0.002, dur: dur * 0.6, f0: f, gain: gain * 0.22, pan: o.pan,
    filter: { type: 'lowpass', freq: Math.min(5200, f * 3.5), Q: 0.5 } });
  tone({ type: 'sine', t, attack: 0.002, dur: dur * 0.5, f0: f * 2, gain: gain * 0.25, pan: o.pan, rev: o.rev });
}

// Soft cartoon kick drum.
function kick(t, gain, out, f0 = 130) {
  tone({ type: 'sine', t, attack: 0.001, dur: 0.16, f0, f1: 46, glide: 0.09, gain, out });
}

// ---------------------------------------------------------------- HQ primitives
//
// Richer building blocks used by the pre-rendered sounds (they also work live,
// as the fallback until a sound's buffers are ready).

const curveCache = new Map();
// Normalised tanh saturation curve: +-1 in -> +-1 out, more harmonics with more drive.
function satCurve(d) {
  const key = 's' + d.toFixed(2);
  let c = curveCache.get(key);
  if (!c) {
    const n = 2048, dd = Math.max(0.05, d), norm = Math.tanh(dd);
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(dd * x) / norm; }
    curveCache.set(key, c);
  }
  return c;
}
// Soft-clip curve for a bus: unity gain for small signals, input domain +-R.
const BUS_R = 3;
function busCurve(d) {
  const key = 'b' + d.toFixed(2);
  let c = curveCache.get(key);
  if (!c) {
    const n = 4096, dd = Math.max(0.05, d);
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * BUS_R; c[i] = Math.tanh(dd * x) / dd / BUS_R; }
    curveCache.set(key, c);
  }
  return c;
}

/**
 * Saturated pitch-drop thump: a sine sweeping down, enveloped, then driven
 * through tanh so the low end grows harmonics (reads as "BOOM" even on phone speakers).
 * opts: t, f0, f1, glide, dur, gain, drive, attack, pan, rev, out
 */
function thump(o) {
  const t = o.t, attack = o.attack ?? 0.0015, dur = o.dur ?? 0.2;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(o.f1, 10), t + (o.glide ?? dur * 0.5));
  const env = ctx.createGain();
  envelope(env.gain, t, attack, 1, dur);
  const sh = ctx.createWaveShaper();
  sh.curve = satCurve(o.drive ?? 2);
  const g = ctx.createGain();
  g.gain.value = o.gain ?? 0.5;
  osc.connect(env); env.connect(sh); sh.connect(g);
  const nodes = [env, sh, g, ...tail(g, o.pan, o.out, o.rev)];
  osc.start(t);
  osc.stop(t + attack + dur + 0.05);
  noteEnd(t + attack + dur + 0.05);
  track(osc, nodes);
}

/**
 * Modal resonator bank: a unit impulse rings a set of tuned band-pass
 * resonators (struck bar / shell / bell). modes: [[ratio, amp, t60], ...]
 * (t60 = seconds to decay by 60 dB). Peak level ~= gain * sum(amp).
 * opts: gain, pan, rev, out, bend (start pitch multiplier, glides to 1 in 25 ms)
 */
function modal(t, f, modes, o = {}) {
  const src = ctx.createBufferSource();
  src.buffer = impulseBuf;
  src.loop = true;
  src.loopStart = 1 / impulseBuf.sampleRate;
  src.loopEnd = impulseBuf.duration;
  const sum = ctx.createGain();
  sum.gain.value = o.gain ?? 0.3;
  const nodes = [sum];
  const sr = ctx.sampleRate;
  const ir = sr / impulseBuf.sampleRate;               // impulse buffer may differ from ctx rate
  let maxT = 0.02;
  for (const [r, a, t60] of modes) {
    const fr = f * r;
    if (fr > sr * 0.45 || fr < 20) continue;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    if (o.bend) {
      bp.frequency.setValueAtTime(fr * o.bend, t);
      bp.frequency.exponentialRampToValueAtTime(fr, t + 0.025);
    } else bp.frequency.value = fr;
    bp.Q.value = Math.max(0.6, (t60 * 2 * Math.PI * fr) / 13.8);
    const mg = ctx.createGain();
    mg.gain.value = (a * t60 * sr) / 13.8 / ir;
    src.connect(bp); bp.connect(mg); mg.connect(sum);
    nodes.push(bp, mg);
    if (t60 > maxT) maxT = t60;
  }
  nodes.push(...tail(sum, o.pan, o.out, o.rev));
  src.start(t);
  src.stop(t + maxT * 1.05 + 0.03);
  noteEnd(t + maxT * 1.05 + 0.03);
  track(src, nodes);
}

// Plastic toy bone: free-free bar modes + a hollow "tok" body, with a contact tick.
function boneClack(t, f, gain, pan = 0, knock = null) {
  const kf = knock ?? f * rand(0.3, 0.42);
  noise({ t, attack: 0.0003, dur: rand(0.003, 0.007), gain: gain * 0.5, type: 'bandpass', freq: Math.min(9000, f * 1.9), Q: 1.4, pan });
  modal(t, f, [
    [1, 1, rand(0.025, 0.045)], [2.756, 0.45, rand(0.015, 0.025)], [5.404, 0.2, 0.012], [8.933, 0.08, 0.008],
    [kf / f, 1.1, rand(0.035, 0.055)], [(kf * 1.59) / f, 0.3, 0.025],
  ], { gain: gain * 0.42, pan });
}

// Rock / pebble knock: low-Q, quickly damped inharmonic modes + grit.
function rock(t, f, gain, pan = 0) {
  noise({ t, attack: 0.0005, dur: rand(0.008, 0.02), gain: gain * 0.6, type: 'bandpass', freq: f * rand(2, 3), Q: 1.2, pan });
  modal(t, f, [[1, 1, rand(0.04, 0.07)], [1.71, 0.6, 0.04], [2.63, 0.35, 0.03], [3.9, 0.2, 0.02]], { gain: gain * 0.4, pan });
}

// Metal helmet / pot: bright, long, inharmonic.
function metal(t, f, gain, pan = 0, len = 1) {
  modal(t, f, [
    [1, 1, 0.5 * len], [1.59, 0.7, 0.4 * len], [2.14, 0.55, 0.32 * len], [2.83, 0.4, 0.25 * len],
    [3.61, 0.3, 0.2 * len], [4.95, 0.2, 0.14 * len],
  ], { gain, pan, bend: 1.02, rev: 0.12 });
}

// Wooden thunk: few low modes, short.
function wood(t, f, gain, pan = 0) {
  noise({ t, attack: 0.0004, dur: 0.008, gain: gain * 0.5, type: 'bandpass', freq: f * 4, Q: 1.5, pan });
  modal(t, f, [[1, 1, 0.09], [2.32, 0.45, 0.05], [4.25, 0.2, 0.03], [6.1, 0.08, 0.02]], { gain: gain * 0.5, pan });
}

// Short crunchy grain cloud (dirt, gravel, bone splinters).
function grains(t, n, span, gain, lo, hi, o = {}) {
  for (let i = 0; i < n; i++) {
    const u = Math.pow(Math.random(), o.curve ?? 1.3);
    noise({
      t: t + u * span, attack: 0.0005, dur: rand(o.dmin ?? 0.006, o.dmax ?? 0.022),
      gain: gain * rand(0.5, 1) * (1 - (o.fade ?? 0.6) * u), type: 'bandpass',
      freq: rand(lo, hi) * (1 - (o.drop ?? 0) * u), Q: rand(1.5, 5), pan: rand(-(o.width ?? 0.5), o.width ?? 0.5),
    });
  }
}

/**
 * Noise sweep with freely shaped filter and gain curves (whooshes, wind, swells, rips).
 * opts: t, dur, type, Q, fpts [[dt,f],...] (exp), gpts [[dt,g],...] (linear, end on 0),
 *       pan or panPts [[dt,p],...], rev, out, rate
 */
function sweep(o) {
  const t = o.t, dur = o.dur;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  if (o.rate) src.playbackRate.value = o.rate;
  const f = ctx.createBiquadFilter();
  f.type = o.type || 'bandpass'; f.Q.value = o.Q ?? 1;
  points(f.frequency, t, o.fpts);
  const g = ctx.createGain();
  gainEnv(g.gain, t, o.gpts);
  src.connect(f); f.connect(g);
  const nodes = [f, g];
  let head = g, pan = o.pan;
  if (o.panPts && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(clamp(o.panPts[0][1], -1, 1), t);
    for (const [dt, v] of o.panPts) p.pan.linearRampToValueAtTime(clamp(v, -1, 1), t + dt);
    g.connect(p); head = p; nodes.push(p); pan = 0;
  }
  nodes.push(...tail(head, pan, o.out, o.rev));
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
  noteEnd(t + dur + 0.02);
  track(src, nodes);
}

// Musical bell-pluck: warm triangle body, soft octave and a glassy struck ring.
function ding(t, f, dur, gain, o = {}) {
  const pan = o.pan ?? 0;
  tone({ type: 'triangle', t, attack: 0.002, dur, f0: f, gain, pan, rev: o.rev });
  tone({ type: 'sine', t, attack: 0.0015, dur: dur * 0.55, f0: f * 2, gain: gain * 0.28, pan, rev: o.rev });
  modal(t, f, [[1, 1, dur * 1.5], [2.76, 0.28, dur * 0.45], [5.4, 0.1, dur * 0.2]], { gain: gain * 0.3 * (o.ring ?? 1), pan, rev: o.rev });
}

// Brassy stab: two detuned saws through an opening-then-closing low-pass.
function brass(t, f, dur, gain, o = {}) {
  for (const d of [-8, 8]) {
    tone({
      type: 'sawtooth', t, attack: o.attack ?? 0.014, dur, f0: f, detune: d + rand(-2, 2), gain: gain * 0.5,
      pan: clamp((o.pan ?? 0) + d / 40, -1, 1), rev: o.rev, vibrato: o.vib,
      filter: { type: 'lowpass', Q: 1.1, pts: [[0, f * 1.4], [0.045, Math.min(f * (o.bright ?? 6), 4200)], [dur, f * 1.5]] },
    });
  }
}

// Wet bubble "blup": a sine sweeping up (bubbles, goo, pops).
function blup(t, f, gain, o = {}) {
  const d = o.dur ?? 0.05;
  tone({ type: 'sine', t, attack: 0.002, dur: d, f0: f, f1: f * (o.up ?? 2), glide: d * 0.8, gain, pan: o.pan, rev: o.rev });
}

// Glass / ice shard: bright, short inharmonic ring. Peak ~ gain * 2.3.
function glass(t, f, gain, pan = 0, len = 1) {
  modal(t, f, [[1, 1, 0.22 * len], [2.32, 0.6, 0.15 * len], [4.25, 0.45, 0.1 * len], [6.63, 0.25, 0.06 * len]], { gain, pan, rev: 0.15 });
}

// A single gold coin ping (cascades, jackpots). Peak ~ gain * 1.4.
function coinPing(t, f, gain, pan = 0) {
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.04, f0: f, gain: gain * 0.6, pan });
  modal(t, f, [[1, 1, 0.22], [2.76, 0.28, 0.08], [5.4, 0.1, 0.03]], { gain: gain * 0.6, pan, rev: 0.12 });
}

// Snare-ish roll (fanfares): n hits accelerating & growing.
function roll(t, n, span, gain) {
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    const at = t + span * (1 - (1 - u) ** 1.4);
    noise({ t: at, attack: 0.001, dur: 0.04, gain: gain * (0.4 + 0.6 * u), type: 'bandpass', freq: 2100, Q: 0.8 });
    tone({ type: 'triangle', t: at, attack: 0.001, dur: 0.025, f0: 230, f1: 180, gain: gain * 0.5 * (0.4 + 0.6 * u) });
  }
}

// Soft "crash" cymbal wash (kept dark-ish so it never gets harsh).
function crash(t, gain, dur = 0.9) {
  noise({ t, attack: 0.002, dur, gain, type: 'bandpass', freq: 6200, freqEnd: 4200, Q: 0.5, rev: 0.3 });
  noise({ t, attack: 0.001, dur: 0.05, gain: gain * 0.8, type: 'bandpass', freq: 3400, Q: 0.8 });
}

// ---------------------------------------------------------------- pre-rendering
//
// The most important sounds are rendered once, at initAudio(), into a few random
// variations each (OfflineAudioContext, through a warm soft-clip and a small room),
// then played back as buffers with slight random pitch / gain / pan. Until a
// sound's buffers are ready, its live synthesis is used instead.

const RECIPES = [];
const PRE = Object.create(null);  // key -> { bufs: AudioBuffer[], last }
let preState = 0;                 // 0 idle, 1 rendering, 2 done
let preBytes = 0;
let preMaxSyncMs = 0;            // longest main-thread block while building a render graph

// key, priority (lower renders first), segment seconds, variations, body(t, i),
// opts {drive, room, sr} (sr: render rate cap, e.g. 22050 for dark, bass-heavy sounds to save memory)
function recipe(key, pri, dur, n, fn, o = {}) {
  RECIPES.push({ key, pri, dur, n, fn, drive: o.drive ?? 0.5, room: o.room ?? 0.08, sr: o.sr || 0 });
}

// Small bright room: a few early reflections + a short diffuse tail.
function makeRoom(c, seconds = 0.38) {
  const len = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      lp = lp * 0.35 + (Math.random() * 2 - 1) * 0.65;
      d[i] = lp * Math.pow(1 - u, 3) * 0.5;
    }
    const taps = [0.0031, 0.0057, 0.0089, 0.0123, 0.0171, 0.0236];
    taps.forEach((s, k) => {
      const i = Math.floor((s + (ch ? 0.0013 : 0) + Math.random() * 0.0008) * c.sampleRate);
      if (i < len) d[i] += (k % 2 ? -1 : 1) * 0.9 * Math.pow(0.78, k);
    });
    // Unit energy, then scale: the room sits well under the dry sound.
    let e = 0;
    for (let i = 0; i < len; i++) e += d[i] * d[i];
    const k = 0.7 / Math.sqrt(e || 1);
    for (let i = 0; i < len; i++) d[i] *= k;
  }
  return buf;
}

function renderCtx(OAC, len, sr) {
  try { return new OAC({ numberOfChannels: 2, length: len, sampleRate: sr }); } catch (e) { return new OAC(2, len, sr); }
}

function startRender(oc) {
  return new Promise((resolve, reject) => {
    oc.oncomplete = (e) => resolve(e.renderedBuffer);
    try {
      const p = oc.startRendering();
      if (p && p.then) p.then(resolve, reject);
    } catch (e) { reject(e); }
  });
}

// Render one variation of a recipe into a stereo AudioBuffer (tail trimmed).
async function renderVariant(OAC, r, srMax, i) {
  const sr = r.sr ? Math.min(srMax, r.sr) : srMax;
  const seg = Math.ceil(r.dur * sr);
  const oc = renderCtx(OAC, seg, sr);
  // Graph: dry -> bus -> soft clip -> out, dry -> room send -> room -> bus.
  const dry = oc.createGain();
  const bus = oc.createGain();
  const pre = oc.createGain(); pre.gain.value = 1 / BUS_R;
  const sh = oc.createWaveShaper(); sh.curve = busCurve(r.drive); sh.oversample = '2x';
  const post = oc.createGain(); post.gain.value = BUS_R;
  dry.connect(bus); bus.connect(pre); pre.connect(sh); sh.connect(post); post.connect(oc.destination);
  const room = oc.createConvolver(); room.normalize = false; room.buffer = makeRoom(oc);
  const roomIn = oc.createGain();
  const send = oc.createGain(); send.gain.value = r.room;
  dry.connect(send); send.connect(roomIn); roomIn.connect(room); room.connect(bus);
  const nb = oc.createBuffer(1, sr, sr);
  const nd = nb.getChannelData(0);
  for (let k = 0; k < nd.length; k++) nd[k] = Math.random() * 2 - 1;

  const ts = now();
  const saved = [ctx, curOut, revIn, noiseBuf, impulseBuf, curPan, callEnd, rendering];
  ctx = oc; curOut = dry; revIn = roomIn; noiseBuf = nb; impulseBuf = makeImpulseBuf(oc); curPan = 0; rendering = true;
  try {
    r.fn(0.003, i);
  } finally {
    [ctx, curOut, revIn, noiseBuf, impulseBuf, curPan, callEnd, rendering] = saved;
  }
  preMaxSyncMs = Math.max(preMaxSyncMs, now() - ts);
  const out = await startRender(oc);
  const L = out.getChannelData(0), R = out.getChannelData(1);
  let last = 0;
  for (let j = seg - 1; j >= 0; j--) { if (Math.abs(L[j]) > 0.0006 || Math.abs(R[j]) > 0.0006) { last = j; break; } }
  const len = Math.min(seg, last + Math.floor(sr * 0.01));
  if (len < 16) return null;
  const b = oc.createBuffer(2, len, sr);
  const bl = b.getChannelData(0), br = b.getChannelData(1);
  bl.set(L.subarray(0, len)); br.set(R.subarray(0, len));
  const fade = Math.min(len, Math.floor(sr * 0.006));
  for (let j = 0; j < fade; j++) { const k = j / fade; bl[len - 1 - j] *= k; br[len - 1 - j] *= k; }
  preBytes += len * 8;
  return b;
}

// Yield to the game between renders (idle time if the browser tells us).
function idle() {
  return new Promise((res) => {
    if (typeof requestIdleCallback !== 'undefined') requestIdleCallback(() => res(), { timeout: 120 });
    else setTimeout(res, 4);
  });
}

async function prerenderAll(sr) {
  const OAC = (typeof OfflineAudioContext !== 'undefined' && OfflineAudioContext) ||
    (typeof webkitOfflineAudioContext !== 'undefined' && webkitOfflineAudioContext);  // eslint-disable-line no-undef
  if (!OAC) return;
  const list = RECIPES.slice().sort((a, b) => a.pri - b.pri);
  for (const r of list) {
    if (PRE[r.key]) continue;
    const bufs = [];
    for (let i = 0; i < r.n; i++) {
      try {
        const b = await renderVariant(OAC, r, sr, i);
        if (b) bufs.push(b);
      } catch (e) {
        if (typeof console !== 'undefined' && console.debug) console.debug('[sfx] prerender', r.key, e);
      }
      await idle();
    }
    // Usable as soon as all variations exist (a partial set would repeat too much).
    if (bufs.length) PRE[r.key] = { bufs, last: -1 };
  }
}

/**
 * Play a pre-rendered variation. Returns false (caller falls back to live
 * synthesis) if it isn't ready. opts: gain, rate, jitter (semitones), pan, rev
 */
function playPre(key, t, o = {}) {
  if (!usePre || rendering) return false;
  const e = PRE[key];
  if (!e) return false;
  const n = e.bufs.length;
  let i = (Math.random() * n) | 0;
  if (n > 1 && i === e.last) i = (i + 1 + ((Math.random() * (n - 1)) | 0)) % n;
  e.last = i;
  const src = ctx.createBufferSource();
  src.buffer = e.bufs[i];
  const rate = (o.rate ?? 1) * 2 ** ((rand(-1, 1) * (o.jitter ?? 0.4)) / 12);
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = (o.gain ?? 1) * rand(0.92, 1.04);
  src.connect(g);
  const nodes = [g, ...tail(g, o.pan ?? rand(-0.06, 0.06), o.out, o.rev)];
  src.start(t);
  const end = t + src.buffer.duration / rate + 0.02;
  src.stop(end);
  noteEnd(end);
  track(src, nodes);
  return true;
}

function startPrerender() {
  if (preState !== 0 || !ctx || isOffline(ctx)) return;
  preState = 1;
  const sr = Math.min(ctx.sampleRate || 44100, 44100);
  const go = () => prerenderAll(sr).then(() => { preState = 2; }, () => { preState = 2; });
  if (typeof setTimeout !== 'undefined') setTimeout(go, 20); else go();
}

/** Sounds started inside fn() are panned to p (-1 = left .. 1 = right). Returns fn()'s result. */
export function withPan(p, fn) {
  const prev = curPan;
  curPan = clamp(num(p, 0), -1, 1);
  try { return fn(); } finally { curPan = prev; }
}

// Testing aids: render every recipe now (returns a Promise), toggle buffer playback, stats.
export function _prerender(sr = 44100) { return prerenderAll(sr).then(() => { preState = 2; }); }
export function _usePre(b) { usePre = !!b; }
export function _density(b) { useDensity = !!b; }
export function _dynamics(b) { useDynamics = !!b; }   // applies to graphs built after the call
export function _preStats() {
  return { keys: Object.keys(PRE).length, recipes: RECIPES.length, bytes: preBytes, maxSyncMs: Math.round(preMaxSyncMs * 10) / 10, state: preState, voices: activeVoices, groups: groups.length };
}

// ---------------------------------------------------------------- public API: setup

export function initAudio(customCtx) {
  try {
    if (customCtx && customCtx !== ctx) {
      resetMusicState();
      groups.length = 0;
      ctx = customCtx;
      buildGraph(ctx);
    } else if (!ctx) {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      ctx = new AC();
      buildGraph(ctx);
    }
    if (ctx.state === 'suspended' && !isOffline(ctx) && ctx.resume) {
      const p = ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    if (mus.wanted && !mus.on) startScheduler();
    startPrerender();
  } catch (e) {
    ctx = null;
    master = null;
  }
}

export function setMuted(bool) {
  muted = !!bool;
  try {
    if (ctx && master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, t, 0.02);
    }
  } catch (e) { /* ignore */ }
}

export function isMuted() {
  return muted;
}

// Testing aids (not used by the game).
export function _setTestTime(t) { testTime = t === null || t === undefined ? null : Number(t); }
export function _musicScheduleUntil(t) { if (ctx) scheduleMusic(t); }

// ---------------------------------------------------------------- core loop

// Foot hitting the meadow, built as a layered impact that is heavy but never muddy:
//  1. sub punch: a saturated sine drop (the felt "oomph"), short so it never drones;
//  2. body: a fast low-passed clay "dum" + a pitched knock, all gone in ~80 ms;
//  3. transient: a crisp clay smack, a short squish and a soft grass "tsh";
//  4. tail: a tiny patter of dirt crumbs and grass blades, wide in stereo.
// power 0..2 (0.7 = whiff, 1.2 = hit, 2 = super stomp).
function stompBody(t, p) {
  const L = 0.6 + 0.2 * p;
  // 1. Sub punch.
  thump({ t, f0: rand(150, 165) + 20 * p, f1: 42 - 3 * p, glide: 0.045 + 0.02 * p, dur: 0.17 + 0.09 * p, gain: 0.5 * L, drive: 1.4 + 0.35 * p });
  tone({ type: 'sine', t: t + 0.003, attack: 0.008, dur: 0.16 + 0.12 * p, f0: 74, f1: 40, glide: 0.14, gain: 0.2 * L });
  // 2. Body: clay "dum" (low-passed burst) + a pitched knock that drops fast.
  noise({ t, attack: 0.0015, dur: 0.055 + 0.02 * p, gain: 0.3 * L, type: 'lowpass', freq: 1200 + 250 * p, freqEnd: 170, Q: 0.8 });
  tone({ type: 'triangle', t, attack: 0.0015, dur: 0.06, f0: rand(230, 260), f1: 105, glide: 0.045, gain: 0.14 * L });
  // 3. Transient: clay smack, a short squish, a soft grass "tsh".
  noise({ t, attack: 0.0003, dur: 0.006, gain: 0.24 * L, type: 'bandpass', freq: rand(1800, 2400), Q: 1.1 });
  noise({ t, attack: 0.0002, dur: 0.0025, gain: 0.06 * L, type: 'highpass', freq: 4200, Q: 0.7 });
  noise({ t: t + 0.002, attack: 0.002, dur: 0.035, gain: 0.13 * L, type: 'bandpass', freq: rand(900, 1050), freqEnd: 430, Q: 2 });
  noise({ t: t + 0.003, attack: 0.003, dur: 0.05, gain: 0.06 * L, type: 'bandpass', freq: rand(3800, 5000), Q: 0.9, pan: rand(-0.3, 0.3) });
  // A tiny wet "blup" as the sole sinks into the clay.
  const bf = rand(250, 300);
  tone({ type: 'sine', t: t + rand(0.04, 0.055), attack: 0.004, dur: 0.045, f0: bf, f1: bf * 2, glide: 0.035, gain: 0.05 * L });
  // 4. Debris tail: dirt crumbs + grass blades settling around the foot.
  grains(t + 0.015, 5 + Math.round(3 * p), 0.12 + 0.08 * p, 0.07 * L, 700, 2600, { curve: 1.6, fade: 0.7, dmin: 0.004, dmax: 0.014, width: 0.7 });
  const n = 3 + ((Math.random() * 3) | 0);
  for (let i = 0; i < n; i++) {
    noise({
      t: t + 0.01 + i * rand(0.018, 0.03), attack: 0.003, dur: rand(0.025, 0.05),
      gain: rand(0.03, 0.05) * L * (1 - i * 0.15), type: 'bandpass', freq: rand(3500, 6000), Q: rand(0.8, 1.6), pan: rand(-0.65, 0.65),
    });
  }
  if (p > 1) {
    // Heavy stomps: a deeper second boom, a short ground shake and pebbles.
    const h = p - 1;
    thump({ t: t + 0.006, f0: 95, f1: 32, glide: 0.12, dur: 0.3, gain: 0.22 * h, drive: 1.8 });
    noise({ t: t + 0.01, attack: 0.01, dur: 0.22 + 0.1 * h, gain: 0.12 * h, type: 'lowpass', freq: 260, freqEnd: 70, Q: 0.9, rev: 0.2 });
    for (let i = 0; i < Math.round(2 + 3 * h); i++) rock(t + rand(0.06, 0.28), rand(600, 1300), rand(0.05, 0.09) * (0.5 + h), rand(-0.75, 0.75));
  }
}
const STOMP_KEYS = [['stompLight', 0.7], ['stomp', 1.2], ['stompHeavy', 2]];
export const playStomp = sound('stomp', (t, power = 1) => {
  const p = clamp(num(power, 1), 0, 2);
  const [key, pr] = p >= 1.6 ? STOMP_KEYS[2] : p >= 0.95 ? STOMP_KEYS[1] : STOMP_KEYS[0];
  const gain = (0.6 + 0.2 * p) / (0.6 + 0.2 * pr);
  if (p >= 1.6) duckMusic(0.25, 0.25);
  if (playPre(key, t, { gain, jitter: 0.6 })) return;
  stompBody(t, p);
}, 1, 2);
recipe('stomp', 0, 0.5, 4, (t) => stompBody(t, 1.2), { drive: 1.0, room: 0.06 });
recipe('stompLight', 1, 0.42, 3, (t) => stompBody(t, 0.7), { drive: 0.9, room: 0.05 });
recipe('stompHeavy', 2, 0.65, 3, (t) => stompBody(t, 2), { drive: 1.2, room: 0.08 });

// Foot swooshing down. k 0..1 = speed (faster = shorter, brighter).
export const playWhoosh = sound('whoosh', (t, k = 0.5) => {
  const s = clamp(num(k, 0.5), 0, 1);
  const dur = lerp(0.3, 0.15, s);
  const g = 0.13 + 0.1 * s;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.Q.value = 1.1;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(1500 + 1800 * s, t + dur * 0.8);
  f.frequency.exponentialRampToValueAtTime(700, t + dur + 0.05);
  const env = ctx.createGain();
  env.gain.value = 0;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(g * 0.4, t + dur * 0.45);
  env.gain.linearRampToValueAtTime(g, t + dur * 0.82);
  env.gain.exponentialRampToValueAtTime(EPS, t + dur + 0.06);
  src.connect(f); f.connect(env);
  const nodes = [f, env, ...tail(env, rand(-0.2, 0.2))];
  src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.1);
  noteEnd(t + dur + 0.1);
  track(src, nodes);
  // Airy top layer.
  noise({ t: t + dur * 0.5, attack: dur * 0.3, dur: 0.07, gain: g * 0.3, type: 'highpass', freq: 4500, Q: 0.6 });
});

// THE signature sound: a dry clattering cascade of plastic bones tumbling into a pile.
// Tight and bright (most energy 1-3 kHz) so it sits above the stomp instead of on it.
function collapseBody(t) {
  // Soft low thud as the structure gives way (kept short: the stomp owns the lows).
  thump({ t, f0: rand(130, 145), f1: 58, glide: 0.07, dur: 0.1, gain: 0.24, drive: 1.4 });
  // Opening crack: the first, loudest snap with a hollow plastic "pok".
  boneClack(t + 0.004, rand(2500, 3000), 0.82, rand(-0.15, 0.15), rand(800, 950));
  noise({ t: t + 0.004, attack: 0.0003, dur: 0.01, gain: 0.18, type: 'bandpass', freq: 4200, Q: 0.9 });
  // Tumbling cascade: bones accelerate as they fall, then settle into the pile.
  const N = 11 + ((Math.random() * 4) | 0);
  const span = rand(0.22, 0.28);
  const gaps = [];
  for (let i = 0; i < N; i++) gaps.push((1 - 0.72 * Math.sin((Math.PI * i) / (N - 1))) * rand(0.65, 1.35));
  const total = gaps.reduce((a, b) => a + b, 0);
  let at = t + 0.028;
  const drift = rand(0.88, 1.1);
  for (let i = 0; i < N; i++) {
    at += (gaps[i] / total) * span;
    const u = i / (N - 1);
    const freq = clamp(lerp(3000, 1100, u) * drift * rand(0.82, 1.18), 900, 3300);
    const gain = 0.55 * (1 - 0.5 * u) * rand(0.72, 1.08);
    const pan = rand(-0.65, 0.65);
    boneClack(at, freq, gain, pan, lerp(1000, 520, u) * rand(0.85, 1.15));
    if (Math.random() < 0.35) boneClack(at + rand(0.006, 0.014), freq * rand(1.1, 1.35), gain * 0.38, pan + rand(-0.2, 0.2));
  }
  // Little finger bones: tiny bright ticks sprinkled through the flurry.
  const ticks = 6 + ((Math.random() * 4) | 0);
  for (let i = 0; i < ticks; i++) {
    noise({
      t: t + 0.04 + Math.random() * span, attack: 0.0004, dur: rand(0.004, 0.008),
      gain: rand(0.07, 0.12), type: 'bandpass', freq: rand(3800, 6000), Q: rand(8, 14), pan: rand(-0.75, 0.75),
    });
  }
  // Comedic settle: the skull rocks to a stop, "tok-tok-tok", and the pile sags.
  const settle = at + rand(0.035, 0.05);
  const sf = rand(430, 520);
  boneClack(settle, rand(1150, 1400), 0.4, rand(-0.2, 0.2), sf);
  boneClack(settle + rand(0.034, 0.042), rand(1000, 1150), 0.21, rand(-0.2, 0.2), sf * 0.94);
  if (Math.random() < 0.7) boneClack(settle + rand(0.06, 0.07), rand(950, 1050), 0.1, rand(-0.2, 0.2), sf * 0.9);
  tone({ type: 'sine', t: settle, attack: 0.004, dur: 0.07, f0: 170, f1: 100, glide: 0.06, gain: 0.1 });
}
export const playBoneCollapse = sound('boneCollapse', (t) => {
  if (playPre('boneCollapse', t, { jitter: 1 })) return;
  collapseBody(t);
}, 1.3, 2);
recipe('boneCollapse', 0.5, 0.7, 5, collapseBody, { drive: 0.7, room: 0.09 });

// Skeleton smashed into pieces: snap + saturated thud + dense crunch + scattered pieces.
// intensity 0..1 (more = lower, denser, longer).
function crunchBody(t, I) {
  const pz = lerp(1.15, 0.8, I) * rand(0.93, 1.07);
  // Snap: a bright, splintery crack with a ringing edge.
  noise({ t, attack: 0.0003, dur: 0.009, gain: 0.38, type: 'bandpass', freq: 3500 * pz, Q: 1.8 });
  noise({ t, attack: 0.0002, dur: 0.004, gain: 0.12, type: 'highpass', freq: 6000, Q: 0.7 });
  modal(t, 2100 * pz, [[1, 1, 0.03], [1.73, 0.6, 0.02], [2.41, 0.45, 0.015], [3.37, 0.3, 0.01]], { gain: 0.15 });
  // Body thud with weight (short, so piles of crunches stay clean).
  thump({ t, f0: 230 * pz, f1: 75, glide: 0.05, dur: 0.08 + 0.05 * I, gain: 0.26 * (0.6 + 0.4 * I), drive: 1.8 });
  // Dense crunch: overlapping gritty grains.
  grains(t + 0.003, Math.round(lerp(10, 20, I)), lerp(0.06, 0.12, I), 0.25, 800 * pz, 3300 * pz, { curve: 1, width: 0.4 });
  // Scattered pieces clacking down around.
  const C = Math.round(lerp(3, 8, I));
  const spread = lerp(0.24, 0.4, I);
  for (let i = 0; i < C; i++) {
    const u = Math.pow(Math.random(), 1.3);
    boneClack(t + 0.04 + u * spread, rand(1800, 3200) * pz, rand(0.14, 0.24) * (1 - 0.6 * u), rand(-0.8, 0.8), rand(700, 1100) * pz);
  }
}
export const playCrunch = sound('crunch', (t, intensity = 0.5) => {
  const I = clamp(num(intensity, 0.5), 0, 1);
  if (playPre(I < 0.6 ? 'crunchLo' : 'crunchHi', t, { gain: I < 0.6 ? 0.85 + 0.3 * I : 0.85 + 0.15 * I, jitter: 0.8 })) return;
  crunchBody(t, I);
}, 1, 2);
recipe('crunchLo', 1.5, 0.5, 3, (t) => crunchBody(t, 0.3), { drive: 0.8 });
recipe('crunchHi', 1.6, 0.6, 3, (t) => crunchBody(t, 0.9), { drive: 0.9 });

// Kill confirm: a short, round "pop" + a tiny bell sparkle on EVERY kill, on top of the
// enemy's own death sound. size 0.5..2 (bigger = lower and rounder, plus a soft thud).
function killBody(t, s) {
  const pz = 1 / Math.sqrt(s);
  const pan = rand(-0.1, 0.1);
  // Pop: a round bubble sweeping up, with a soft edge.
  tone({ type: 'sine', t, attack: 0.001, dur: 0.05, f0: 360 * pz, f1: 1150 * pz, glide: 0.028, gain: 0.17, pan });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.03, f0: 720 * pz, f1: 1900 * pz, glide: 0.02, gain: 0.03, pan });
  noise({ t, attack: 0.0003, dur: 0.004, gain: 0.05, type: 'bandpass', freq: 2600, Q: 1.2, pan });
  // Sparkle "tink": a soft glassy bell on the pentatonic, just after the pop.
  const f = mtof(pick([84, 88, 91, 93]) - (s >= 1.2 ? 12 : 0));
  const tk = t + 0.028;
  tone({ type: 'sine', t: tk, attack: 0.001, dur: 0.14, f0: f, gain: 0.05, pan: -pan, rev: 0.12 });
  tone({ type: 'sine', t: tk, attack: 0.001, dur: 0.05, f0: f * 2, gain: 0.012, pan: -pan });
  modal(tk, f, [[1, 1, 0.16], [2.76, 0.25, 0.05]], { gain: 0.02, pan: -pan });
  if (s >= 1.2) thump({ t, f0: 170, f1: 62, glide: 0.05, dur: 0.12, gain: 0.2 * (s - 0.9), drive: 1.6 });
}
export const playKill = sound('kill', (t, size = 1) => {
  const s = clamp(num(size, 1), 0.5, 2);
  const big = s >= 1.2;
  const base = big ? 1.6 : 0.8;
  if (playPre(big ? 'killL' : 'killS', t, { rate: clamp(Math.sqrt(base / s), 0.8, 1.3), jitter: 0.5 })) return;
  killBody(t, s);
}, 1, 2);
recipe('killS', 0.2, 0.3, 4, (t) => killBody(t, 0.8), { drive: 0.5, room: 0.08 });
recipe('killL', 0.3, 0.35, 3, (t) => killBody(t, 1.6), { drive: 0.7, room: 0.08 });

// Coin pop: a bright "ding-DING" on a C-major-pentatonic ladder that climbs with the
// combo, so coins popping together always sound sweet. Past the top it keeps cycling
// the highest notes and adds a warm low octave + shimmer. step 0..
const COIN_NOTES = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];   // C5 .. C7
const COIN_BASES = [['coinLo', 76, 1], ['coinMid', 84, 0.85], ['coinHi', 93, 0.6]];
function coinBody(t, f, soft = 1, g = 1) {
  const pan = rand(-0.18, 0.18);
  // Pop!
  tone({ type: 'sine', t, attack: 0.001, dur: 0.025, f0: 520, f1: 1500, glide: 0.018, gain: 0.08 * g, pan });
  noise({ t, attack: 0.0003, dur: 0.003, gain: 0.03 * g, type: 'bandpass', freq: 4200, Q: 1, pan });
  // ding: a short pluck.
  tone({ type: 'triangle', t, attack: 0.0015, dur: 0.055, f0: f, gain: 0.14 * g, pan });
  tone({ type: 'square', t, attack: 0.0015, dur: 0.035, f0: f, gain: 0.025 * soft * g, pan, filter: { type: 'lowpass', freq: Math.min(4000, f * 3), Q: 0.5 } });
  modal(t, f, [[1, 1, 0.1], [2.76, 0.22, 0.05], [5.4, 0.08, 0.025]], { gain: 0.045 * g, pan });
  // DING: a fourth up, longer, round and shiny.
  const f2 = f * 2 ** (5 / 12), t2 = t + 0.055;
  tone({ type: 'triangle', t: t2, attack: 0.0015, dur: 0.26, f0: f2, gain: 0.15 * g, pan, rev: 0.1 });
  tone({ type: 'sine', t: t2, attack: 0.0015, dur: 0.16, f0: f2 * 2, gain: 0.03 * soft * g, pan });
  tone({ type: 'square', t: t2, attack: 0.0015, dur: 0.09, f0: f2, gain: 0.02 * soft * g, pan, filter: { type: 'lowpass', freq: Math.min(4500, f2 * 2.5), Q: 0.5 } });
  modal(t2, f2, [[1, 1, 0.5], [2, 0.25, 0.28], [2.76, 0.18, 0.18], [5.4, 0.05, 0.08]], { gain: 0.065 * soft * g, pan, rev: 0.1 });
}
export const playCoinPop = sound('coinPop', (t, step = 0) => {
  const s = Math.max(0, Math.floor(num(step, 0)));
  const top = COIN_NOTES.length;
  const idx = s < top ? s : top - 4 + ((s - top) % 4);
  const note = COIN_NOTES[idx];
  const lvl = 1 - 0.28 * (idx / (top - 1));           // high notes read louder: trim them
  const [key, base, soft] = note < 80 ? COIN_BASES[0] : note < 89 ? COIN_BASES[1] : COIN_BASES[2];
  if (!playPre(key, t, { rate: 2 ** ((note - base) / 12), jitter: 0, gain: lvl })) coinBody(t, mtof(note), soft, lvl);
  // Combo shimmer: more sparkles the longer the combo runs (kept soft and below 5.5 kHz).
  if (s >= 3) sparkle(t + 0.05, Math.min(5, Math.floor(s / 3)), 0.2, 0.013, 3000, 5200, 0.2);
  if (s >= top) ding(t + 0.055, mtof(note - 12 + 5), 0.22, 0.045, { rev: 0.15, ring: 0.5 });
}, 1.2, 2);
for (const [key, base, soft] of COIN_BASES) recipe(key, 0.8, 0.55, 3, (t) => coinBody(t, mtof(base), soft), { drive: 0.4, room: 0.1 });

// Coin flying into the HUD counter: a light "tink" + a tiny purse "chk", climbing a
// pentatonic run (i = index) so a stream of coins plays a little melody.
const COLLECT_NOTES = [84, 86, 88, 91, 93, 96, 98, 100];   // C6 .. E7
export const playCoinCollect = sound('coinCollect', (t, i = 0) => {
  const n = Math.abs(Math.floor(num(i, 0)));
  const f = mtof(COLLECT_NOTES[n % COLLECT_NOTES.length]);
  const pan = rand(-0.12, 0.12);
  const g = 1 - 0.25 * ((n % COLLECT_NOTES.length) / 7);
  tone({ type: 'sine', t, attack: 0.001, dur: 0.06, f0: f, gain: 0.045 * g, pan });
  tone({ type: 'sine', t, attack: 0.0008, dur: 0.018, f0: f * 2, gain: 0.008 * g, pan });
  tone({ type: 'sine', t, attack: 0.0008, dur: 0.022, f0: 640, f1: 420, glide: 0.02, gain: 0.02 });
  noise({ t, attack: 0.0003, dur: 0.004, gain: 0.018, type: 'bandpass', freq: 2600, Q: 1.5 });
}, 1, 1);

// Hit-stop accent for big hits: a tight "KSH-dum" impact.
function hitstopBody(t) {
  noise({ t, attack: 0.0003, dur: 0.008, gain: 0.22, type: 'highpass', freq: 4500, Q: 0.7 });
  noise({ t, attack: 0.0005, dur: 0.03, gain: 0.16, type: 'bandpass', freq: 1800, freqEnd: 900, Q: 1.2 });
  tone({ type: 'sine', t, attack: 0.0006, dur: 0.025, f0: 1900, f1: 650, glide: 0.02, gain: 0.1 });
  thump({ t, f0: 140, f1: 52, glide: 0.05, dur: 0.11, gain: 0.3, drive: 2.5 });
  modal(t + 0.002, rand(900, 1000), [[1, 1, 0.08], [2.4, 0.5, 0.05], [3.9, 0.25, 0.03]], { gain: 0.05 });
}
export const playHitstop = sound('hitstop', (t) => {
  if (playPre('hitstop', t, { jitter: 0.8 })) return;
  hitstopBody(t);
});
recipe('hitstop', 3, 0.25, 3, hitstopBody, { drive: 1.2, room: 0.06 });

// ---------------------------------------------------------------- hazards

// Stomp bounced off a protected enemy still rising out of its grave:
// dull plastic "bonk" + tiny ring.
function clinkBody(t) {
  const r = rand(0.94, 1.06);
  tone({ type: 'sine', t, attack: 0.001, dur: 0.08, f0: 690 * r, f1: 500 * r, glide: 0.05, gain: 0.34 });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.04, f0: 1380 * r, f1: 1100 * r, glide: 0.03, gain: 0.1 });
  noise({ t, attack: 0.0006, dur: 0.016, gain: 0.22, type: 'bandpass', freq: 1800 * r, Q: 5 });
  tone({ type: 'sine', t: t + 0.004, attack: 0.001, dur: 0.3, f0: 2950 * r, gain: 0.045, vibrato: { rate: 7, depth: 12 }, rev: 0.12 });
  tone({ type: 'sine', t: t + 0.004, attack: 0.001, dur: 0.2, f0: 4420 * r, gain: 0.025 });
}
export const playClink = sound('clink', (t) => {
  if (playPre('clink', t, { jitter: 0.5 })) return;
  clinkBody(t);
});
recipe('clink', 4, 0.45, 3, clinkBody, { drive: 0.6 });

// Stubbed toe on a tombstone: stone "tonk" + cartoon "boing" + a little "ow!".
export const playOuch = sound('ouch', (t) => {
  // Tonk.
  tone({ type: 'sine', t, attack: 0.0015, dur: 0.14, f0: rand(250, 270), f1: 170, glide: 0.1, gain: 0.48 });
  noise({ t, attack: 0.001, dur: 0.06, gain: 0.32, type: 'lowpass', freq: 900, freqEnd: 300, Q: 1.2 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.07, f0: 760, gain: 0.09 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.05, f0: 1190, gain: 0.05 });
  // Boing.
  tone({ type: 'sine', t: t + 0.02, attack: 0.004, dur: 0.34, f0: 160, f1: 390, glide: 0.22, gain: 0.14, vibrato: { rate: 17, depth: 34 } });
  // "Ow!"
  const p = rand(0.94, 1.08);
  voice({
    t: t + 0.07, dur: 0.42, gain: 0.26, attack: 0.012,
    pitch: [[0, 430 * p], [0.05, 610 * p], [0.42, 300 * p]],
    vowels: [[0, 'a'], [0.14, 'a'], [0.36, 'u']], vib: { rate: 9, depth: 14 }, rev: 0.1,
  });
});

// Spikes popping out: a metallic "shing".
export const playSpikes = sound('spikes', (t) => {
  const f = rand(1800, 2100);
  noise({ t, attack: 0.001, dur: 0.05, gain: 0.18, type: 'bandpass', freq: 3200, freqEnd: 6000, Q: 2 });
  bell(t + 0.004, f, [1, 1.47, 2.09, 2.56, 3.42], [0.1, 0.07, 0.06, 0.045, 0.035], [0.38, 0.3, 0.25, 0.2, 0.15], { bend: 0.9, pan: rand(-0.3, 0.3), rev: 0.15 });
  noise({ t: t + 0.01, attack: 0.01, dur: 0.16, gain: 0.04, type: 'highpass', freq: 7000, Q: 0.7 });
});

// Foot stepped on spikes: sharp pierce + comic "yeeouch" slide-whistle.
export const playSpikeHurt = sound('spikeHurt', (t) => {
  noise({ t, attack: 0.0004, dur: 0.02, gain: 0.3, type: 'bandpass', freq: 4500, Q: 3 });
  tone({ type: 'triangle', t, attack: 0.0006, dur: 0.05, f0: 2600, f1: 1500, glide: 0.04, gain: 0.12 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.08, f0: 210, f1: 100, glide: 0.07, gain: 0.28 });
  tone({ type: 'sine', t: t + 0.05, attack: 0.01, dur: 0.48, pts: [[0, 700], [0.12, 2200], [0.48, 640]], gain: 0.13, vibrato: { rate: 10, depth: 28 } });
  voice({
    t: t + 0.06, dur: 0.46, gain: 0.16,
    pitch: [[0, 520], [0.1, 790], [0.46, 410]],
    vowels: [[0, 'i'], [0.13, 'i'], [0.26, 'a'], [0.42, 'u']], vib: { rate: 11, depth: 18 },
  });
});

// ---------------------------------------------------------------- enemies

// Skull hopper: small springy boing.
export const playHop = sound('hop', (t) => {
  const r = rand(0.9, 1.12);
  tone({ type: 'sine', t, attack: 0.002, dur: 0.17, pts: [[0, 250 * r], [0.06, 640 * r], [0.17, 470 * r]], gain: 0.16, vibrato: { rate: 22, depth: 28 } });
  noise({ t, attack: 0.0006, dur: 0.01, gain: 0.08, type: 'bandpass', freq: 1200, Q: 2 });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.03, f0: 900 * r, gain: 0.04 });
});

// Skull hopper cracked: hollow plastic crack + teeth chatter.
export const playHopperCrack = sound('hopperCrack', (t) => {
  noise({ t, attack: 0.0004, dur: 0.012, gain: 0.45, type: 'bandpass', freq: 2600, Q: 2.5 });
  noise({ t, attack: 0.0003, dur: 0.008, gain: 0.16, type: 'highpass', freq: 5000, Q: 0.7 });
  noise({ t, attack: 0.001, dur: 0.08, gain: 0.32, type: 'bandpass', freq: 650, Q: 14 });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.06, f0: 840, f1: 520, glide: 0.05, gain: 0.17 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.07, f0: 180, f1: 90, glide: 0.06, gain: 0.2 });
  let at = t + 0.05;
  for (let i = 0; i < 6; i++) {
    clack(at, rand(2600, 3200), 0.26 * (1 - i / 8), rand(-0.3, 0.3), rand(1100, 1300));
    at += rand(0.028, 0.038);
  }
});

// Mushroom splat: wet rubbery squish.
function shroomSquishBody(t) {
  const base = rand(160, 200);
  tone({ type: 'sine', t, attack: 0.006, dur: 0.18, pts: [[0, base * 0.8], [0.035, base * 1.8], [0.18, base * 0.5]], gain: 0.4, vibrato: { rate: 22, depth: base * 0.1 } });
  tone({
    type: 'sawtooth', t, attack: 0.005, dur: 0.16, f0: base * 0.5, f1: base * 0.38, glide: 0.16, gain: 0.1,
    filter: { type: 'lowpass', Q: 9, pts: [[0, 300], [0.035, 1300], [0.16, 240]] },
  });
  noise({ t, attack: 0.003, dur: 0.1, gain: 0.2, type: 'bandpass', freq: rand(1900, 2400), freqEnd: 380, Q: 4 });
  noise({ t, attack: 0.002, dur: 0.08, gain: 0.22, type: 'lowpass', freq: 1500, freqEnd: 300, Q: 2 });
  for (let i = 0; i < 3; i++) {
    const f = rand(420, 900);
    tone({ type: 'sine', t: t + rand(0.05, 0.16), attack: 0.002, dur: rand(0.03, 0.05), f0: f, f1: f * rand(1.4, 1.9), glide: 0.04, gain: rand(0.05, 0.08), pan: rand(-0.5, 0.5) });
  }
}
export const playShroomSquish = sound('shroomSquish', (t) => {
  if (playPre('shroomSquish', t, { jitter: 1 })) return;
  shroomSquishBody(t);
});
recipe('shroomSquish', 4, 0.32, 3, shroomSquishBody, { drive: 1 });

// Mushroom splits in two: two little popping bloops.
export const playSplit = sound('split', (t) => {
  for (let i = 0; i < 2; i++) {
    const at = t + i * 0.085;
    const pan = i ? 0.4 : -0.4;
    tone({ type: 'sine', t: at, attack: 0.002, dur: 0.1, f0: 260 + i * 70, f1: 820 + i * 160, glide: 0.07, gain: 0.22, pan });
    tone({ type: 'triangle', t: at, attack: 0.002, dur: 0.05, f0: 520 + i * 140, f1: 1500 + i * 300, glide: 0.05, gain: 0.04, pan });
    noise({ t: at, attack: 0.0006, dur: 0.014, gain: 0.1, type: 'bandpass', freq: 1500, Q: 1, pan });
  }
});

// Boss appears: comic low growl over a big drum hit.
export const playBruteRoar = sound('bruteRoar', (t) => {
  duckMusic(0.5, 0.9);
  tone({ type: 'sine', t, attack: 0.001, dur: 0.45, f0: 115, f1: 38, glide: 0.2, gain: 0.75 });
  noise({ t, attack: 0.001, dur: 0.25, gain: 0.38, type: 'lowpass', freq: 420, freqEnd: 80, Q: 1 });
  noise({ t, attack: 0.002, dur: 0.3, gain: 0.22, type: 'bandpass', freq: 180, Q: 1, rev: 0.35 });
  voice({
    t: t + 0.05, dur: 0.85, gain: 0.42, type: 'sawtooth', shift: 0.9, attack: 0.04,
    pitch: [[0, 92], [0.15, 122], [0.6, 104], [0.85, 70]],
    vowels: [[0, 'uh'], [0.2, 'a'], [0.6, 'aa'], [0.85, 'r']], vib: { rate: 31, depth: 13 }, rev: 0.2,
  });
  voice({
    t: t + 0.06, dur: 0.8, gain: 0.14, type: 'square', shift: 0.95, attack: 0.05,
    pitch: [[0, 138], [0.15, 182], [0.6, 155], [0.8, 104]],
    vowels: [[0, 'uh'], [0.25, 'a'], [0.8, 'r']], vib: { rate: 27, depth: 16 },
  });
});

// Boss armour knocked off. level 1 = pot helmet (metal clang),
// 2 = wooden shield (thunk), 3+ = bare bones crack + rattle. 0 behaves like 1.
export const playArmorClang = sound('armorClang', (t, level = 1) => {
  const L = Math.max(1, Math.round(num(level, 1)));
  if (L === 1) {
    const f = rand(380, 440);
    noise({ t, attack: 0.0005, dur: 0.02, gain: 0.28, type: 'bandpass', freq: 3000, Q: 1 });
    tone({ type: 'sine', t, attack: 0.001, dur: 0.08, f0: 230, f1: 140, glide: 0.06, gain: 0.28 });
    bell(t, f, [1, 1.58, 2.13, 2.66, 3.57, 4.9], [0.16, 0.12, 0.09, 0.07, 0.05, 0.03], [0.7, 0.55, 0.45, 0.35, 0.25, 0.2], { rev: 0.22, pan: rand(-0.2, 0.2) });
    // The pot bouncing on the ground twice.
    bell(t + 0.2, f * 1.02, [1, 1.58, 2.66], [0.06, 0.045, 0.03], [0.25, 0.2, 0.15], { pan: 0.3 });
    bell(t + 0.32, f * 1.03, [1, 1.58], [0.03, 0.02], [0.18, 0.12], { pan: 0.45 });
  } else if (L === 2) {
    tone({ type: 'sine', t, attack: 0.0015, dur: 0.11, f0: 245, f1: 150, glide: 0.09, gain: 0.45 });
    tone({ type: 'triangle', t, attack: 0.001, dur: 0.05, f0: 520, f1: 380, glide: 0.04, gain: 0.18 });
    noise({ t, attack: 0.001, dur: 0.05, gain: 0.3, type: 'bandpass', freq: 700, Q: 3 });
    noise({ t, attack: 0.0005, dur: 0.012, gain: 0.15, type: 'bandpass', freq: 1800, Q: 2 });
    // Shield clattering flat.
    tone({ type: 'sine', t: t + 0.17, attack: 0.001, dur: 0.06, f0: 300, f1: 200, glide: 0.05, gain: 0.14, pan: -0.3 });
    noise({ t: t + 0.17, attack: 0.001, dur: 0.03, gain: 0.1, type: 'bandpass', freq: 800, Q: 3, pan: -0.3 });
    tone({ type: 'sine', t: t + 0.25, attack: 0.001, dur: 0.04, f0: 320, f1: 230, glide: 0.04, gain: 0.07, pan: -0.4 });
  } else {
    noise({ t, attack: 0.0004, dur: 0.012, gain: 0.4, type: 'bandpass', freq: 3000, Q: 2 });
    tone({ type: 'sine', t, attack: 0.002, dur: 0.1, f0: 190, f1: 80, glide: 0.08, gain: 0.35 });
    for (let i = 0; i < 7; i++) clack(t + 0.02 + i * rand(0.025, 0.045), rand(1400, 2800), 0.3 * (1 - i / 9), rand(-0.6, 0.6), rand(500, 900));
  }
});

// Boss collapses: big cascade of many bones + a heavy ground thump.
function bruteFallBody(t) {
  duckMusic(0.55, 1.3);
  // Ground thump.
  tone({ type: 'sine', t: t + 0.05, attack: 0.002, dur: 0.6, f0: 100, f1: 30, glide: 0.35, gain: 0.85 });
  noise({ t: t + 0.05, attack: 0.002, dur: 0.45, gain: 0.4, type: 'lowpass', freq: 500, freqEnd: 60, Q: 1, rev: 0.3 });
  noise({ t: t + 0.1, attack: 0.06, dur: 0.6, gain: 0.06, type: 'bandpass', freq: 900, freqEnd: 400, Q: 0.8 });
  // Opening crack.
  clack(t, rand(2400, 3000), 0.7, 0, rand(700, 850));
  // Big cascade.
  const N = 34;
  const span = 0.95;
  let at = t + 0.03;
  const gaps = [];
  for (let i = 0; i < N; i++) gaps.push((1 - 0.7 * Math.sin(Math.PI * i / (N - 1))) * rand(0.5, 1.5));
  const total = gaps.reduce((a, b) => a + b, 0);
  for (let i = 0; i < N; i++) {
    at += (gaps[i] / total) * span;
    const u = i / (N - 1);
    const freq = clamp(lerp(2900, 800, u) * rand(0.75, 1.25), 700, 3400);
    const pan = rand(-0.8, 0.8);
    const g = 0.42 * (1 - 0.5 * u) * rand(0.7, 1.1);
    clack(at, freq, g, pan, lerp(820, 380, u) * rand(0.8, 1.2));
    if (Math.random() < 0.4) clack(at + rand(0.006, 0.016), freq * rand(1.1, 1.4), g * 0.4, pan);
  }
  // Big bones landing.
  tone({ type: 'sine', t: t + 0.28, attack: 0.002, dur: 0.12, f0: 150, f1: 60, glide: 0.1, gain: 0.3 });
  tone({ type: 'sine', t: t + 0.58, attack: 0.002, dur: 0.12, f0: 140, f1: 55, glide: 0.1, gain: 0.25 });
  // The skull rocks to a stop: tok... tok.. tok.tok
  let s = at + 0.06;
  [0.1, 0.07, 0.05, 0.035].forEach((gp, i) => { clack(s, 1100 - i * 60, 0.32 * (1 - i * 0.22), 0.1, 430 - i * 10); s += gp; });
}
export const playBruteFall = sound('bruteFall', (t) => {
  duckMusic(0.55, 1.3);
  if (playPre('bruteFall', t, { jitter: 0.5 })) return;
  bruteFallBody(t);
});
recipe('bruteFall', 12, 1.8, 2, bruteFallBody, { drive: 0.9, room: 0.12, sr: 22050 });

// Short alarm-like stinger for "BOSS WAVE".
export const playBossWarning = sound('bossWarning', (t) => {
  duckMusic(0.6, 1.0);
  for (let i = 0; i < 4; i++) {
    const f = i % 2 ? 622 : 880;
    tone({ type: 'square', t: t + i * 0.13, attack: 0.004, dur: 0.12, f0: f, f1: f * 0.98, gain: 0.07, filter: { type: 'lowpass', freq: 2200, Q: 1 } });
    tone({ type: 'sine', t: t + i * 0.13, attack: 0.004, dur: 0.12, f0: f, gain: 0.1 });
  }
  const st = t + 0.55;
  [146.83, 174.61, 207.65, 293.66].forEach((f) => {
    tone({ type: 'sawtooth', t: st, attack: 0.01, dur: 0.4, f0: f * 1.01, f1: f, glide: 0.05, gain: 0.065, filter: { type: 'lowpass', Q: 2, pts: [[0, 2200], [0.35, 600]] }, rev: 0.2 });
  });
  kick(st, 0.6, null, 110);
  noise({ t: st, attack: 0.001, dur: 0.14, gain: 0.2, type: 'bandpass', freq: 1800, Q: 0.8, rev: 0.3 });
});

// An enemy climbing out of its grave: short low rumble + dirt.
export const playGraveRumble = sound('graveRumble', (t) => {
  noise({ t, attack: 0.06, dur: 0.4, gain: 0.3, type: 'lowpass', freq: 170, freqEnd: 110, Q: 1.5, rate: 0.6 });
  tone({ type: 'sine', t, attack: 0.05, dur: 0.4, f0: 54, f1: 42, gain: 0.14, vibrato: { rate: 9, depth: 6 } });
  for (let i = 0; i < 7; i++) {
    noise({ t: t + rand(0.04, 0.42), attack: 0.001, dur: rand(0.01, 0.03), gain: rand(0.05, 0.1), type: 'bandpass', freq: rand(500, 1500), Q: 2, pan: rand(-0.4, 0.4) });
  }
});

// ---------------------------------------------------------------- rewards & feedback

// 2+ enemies with one stomp: escalating cheerful stinger in C (pre-rendered in C,
// transposed up the scale with the kill count). semi = live transposition.
const MK_SEMIS = [0, 0, 0, 2, 4, 5, 7, 9, 9];
function multiKillBody(t, n = 2, semi = 0) {
  const k = clamp(Math.floor(num(n, 2)), 2, 8);
  const m = (s) => mtof(72 + semi + s);
  if (k === 2) {
    // "ba-DING!"
    ding(t, m(7), 0.07, 0.12, { pan: -0.15 });
    ding(t + 0.065, m(12), 0.34, 0.14, { rev: 0.15, pan: 0.15 });
    ding(t + 0.065, m(16), 0.28, 0.05, { rev: 0.15 });
    kick(t + 0.065, 0.2);
    sparkle(t + 0.08, 2, 0.15, 0.015, 3000, 5200);
  } else if (k === 3) {
    // "ba-da-DING!"
    [0, 4, 7].forEach((s, i) => ding(t + i * 0.055, m(s + 12), 0.07, 0.11, { pan: lerp(-0.3, 0.1, i / 2) }));
    const st = t + 0.165;
    ding(st, m(24), 0.42, 0.13, { rev: 0.2, pan: 0.2 });
    ding(st, m(19), 0.36, 0.06, { rev: 0.2 });
    tone({ type: 'triangle', t: st, attack: 0.003, dur: 0.3, f0: m(-12), gain: 0.14 });
    kick(st, 0.28);
    sparkle(st, 3, 0.25, 0.016, 3000, 5200, 0.2);
  } else {
    // Run up, then a big chord stab: brass + bells + bass + kick + a soft crash.
    [0, 4, 7, 12].forEach((s, i) => ding(t + i * 0.045, m(s + 12), 0.06, 0.1, { pan: lerp(-0.4, 0.2, i / 3) }));
    const st = t + 0.19;
    [0, 4, 7, 12].forEach((s, i) => brass(st, m(s), 0.42, 0.045, { rev: 0.22, pan: (i - 1.5) * 0.15 }));
    ding(st, m(24), 0.5, 0.12, { rev: 0.25 });
    ding(st, m(19), 0.45, 0.055, { rev: 0.25 });
    tone({ type: 'triangle', t: st, attack: 0.003, dur: 0.45, f0: m(-12), gain: 0.15 });
    tone({ type: 'sine', t: st, attack: 0.003, dur: 0.4, f0: m(-24), gain: 0.12 });
    kick(st, 0.38);
    crash(st, 0.05, 0.6);
    sparkle(st, 4, 0.4, 0.016, 3000, 5200, 0.25);
  }
}
export const playMultiKill = sound('multiKill', (t, n = 2) => {
  const k = clamp(Math.floor(num(n, 2)), 2, 8);
  const key = k === 2 ? 'mk2' : k === 3 ? 'mk3' : 'mk4';
  const semis = MK_SEMIS[k];
  if (k >= 4) duckMusic(0.35, 0.6);
  if (playPre(key, t, { jitter: 0, rate: 2 ** (semis / 12) })) {
    if (k > 4) sparkle(t + 0.19, (k - 4) * 2, 0.4, 0.016, 3000, 5500, 0.25);
    return;
  }
  multiKillBody(t, k, semis);
}, 1, 2);
recipe('mk2', 7, 0.6, 2, (t) => multiKillBody(t, 2), { drive: 0.4, room: 0.1 });
recipe('mk3', 7.1, 0.75, 2, (t) => multiKillBody(t, 3), { drive: 0.4, room: 0.1 });
recipe('mk4', 7.2, 1.0, 2, (t) => multiKillBody(t, 4), { drive: 0.5, room: 0.1 });

// Combo milestone: musical stinger with a rising bell arpeggio. tier 1..5:
// more notes, then bass, brass, kick and finally a crash + sustained chord.
function comboTierBody(t, tier = 1) {
  const T = clamp(Math.floor(num(tier, 1)), 1, 5);
  const base = 72 + [0, 0, 2, 4, 5, 7][T];
  const steps = [0, 4, 7, 12, 16, 19, 24].slice(0, 2 + T);
  const gap = 0.055 - T * 0.004;
  const oct = T >= 4 ? 12 : 0;
  steps.forEach((s, i) => {
    const last = i === steps.length - 1;
    ding(t + i * gap, mtof(base + s - oct), last ? 0.42 : 0.07, last ? 0.14 : 0.1, { rev: last ? 0.2 : 0.04, pan: lerp(-0.3, 0.3, i / (steps.length - 1)) });
  });
  const end = t + (steps.length - 1) * gap;
  if (T >= 2) tone({ type: 'triangle', t: end, attack: 0.003, dur: 0.32, f0: mtof(base - 24), gain: 0.13 });
  if (T >= 3) [0, 4, 7].forEach((s, i) => brass(end, mtof(base + s - 12), 0.36, 0.035, { rev: 0.2, pan: (i - 1) * 0.2 }));
  if (T >= 4) kick(end, 0.34);
  if (T >= 5) {
    crash(end, 0.05, 0.7);
    [0, 4, 7, 12].forEach((s) => tone({ type: 'triangle', t: end, attack: 0.01, dur: 0.6, f0: mtof(base + s - 12), gain: 0.04, rev: 0.3 }));
  }
  sparkle(end, T + 1, 0.3, 0.015, 3000, 5200, 0.2);
}
export const playComboTier = sound('comboTier', (t, tier = 1) => {
  const T = clamp(Math.floor(num(tier, 1)), 1, 5);
  if (T >= 4) duckMusic(0.3, 0.5);
  if (playPre('tier' + T, t, { jitter: 0 })) return;
  comboTierBody(t, T);
}, 1, 2);
for (let T = 1; T <= 5; T++) recipe('tier' + T, 8 + T * 0.1, 0.75 + T * 0.08, 1, (t) => comboTierBody(t, T), { drive: 0.4, room: 0.1 });

// Buying a skill: cash-register "ka-cha-CHING".
export const playBuy = sound('buy', (t) => {
  tone({ type: 'sine', t, attack: 0.001, dur: 0.06, f0: 320, f1: 170, glide: 0.05, gain: 0.25 });
  noise({ t, attack: 0.001, dur: 0.03, gain: 0.18, type: 'bandpass', freq: 1200, Q: 2 });
  noise({ t: t + 0.05, attack: 0.002, dur: 0.06, gain: 0.14, type: 'highpass', freq: 3500, Q: 0.7 });
  bell(t + 0.08, 2093, [1, 2, 2.76, 4.07], [0.12, 0.05, 0.06, 0.025], [0.5, 0.35, 0.28, 0.18], { rev: 0.2, pan: -0.1 });
  bell(t + 0.15, 2793, [1, 2, 2.76], [0.12, 0.05, 0.05], [0.6, 0.4, 0.3], { rev: 0.25, pan: 0.1 });
  for (let i = 0; i < 5; i++) tone({ type: 'sine', t: t + rand(0.12, 0.42), attack: 0.001, dur: 0.05, f0: rand(3000, 6000), gain: 0.025, pan: rand(-0.6, 0.6) });
});

// Can't afford it: soft "nope" boop.
export const playDeny = sound('deny', (t) => {
  tone({ type: 'triangle', t, attack: 0.004, dur: 0.07, f0: 330, gain: 0.15, filter: { type: 'lowpass', freq: 1200, Q: 0.7 } });
  tone({ type: 'triangle', t: t + 0.09, attack: 0.004, dur: 0.13, f0: 247, f1: 233, gain: 0.15, filter: { type: 'lowpass', freq: 1000, Q: 0.7 } });
});

// Very subtle UI hover tick.
export const playHover = sound('hover', (t) => {
  tone({ type: 'sine', t, attack: 0.0008, dur: 0.012, f0: 2600, gain: 0.035 });
});

// An enemy reached the garden: muffled thud + comic "uh-oh".
export const playLineCross = sound('lineCross', (t) => {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.18, f0: 115, f1: 45, glide: 0.15, gain: 0.35, filter: { type: 'lowpass', freq: 300, Q: 0.7 } });
  noise({ t, attack: 0.002, dur: 0.09, gain: 0.18, type: 'lowpass', freq: 320, Q: 1 });
  voice({ t: t + 0.08, dur: 0.17, gain: 0.22, pitch: [[0, 392], [0.15, 404]], vowels: [[0, 'uh'], [0.15, 'uh']] });
  voice({ t: t + 0.29, dur: 0.38, gain: 0.22, pitch: [[0, 330], [0.38, 290]], vowels: [[0, 'o'], [0.3, 'u']], vib: { rate: 6, depth: 6 } });
});

// Gear equipped: short shiny fanfare.
export const playLevelUp = sound('levelUp', (t) => {
  [67, 71, 74, 79].forEach((m, i) => chime(t + i * 0.07, mtof(m), i === 3 ? 0.45 : 0.08, 0.15, { rev: 0.2 }));
  [79, 83, 86].forEach((m) => tone({ type: 'sine', t: t + 0.28, attack: 0.01, dur: 0.5, f0: mtof(m), gain: 0.05, rev: 0.3 }));
  sparkle(t + 0.25, 6, 0.4, 0.03);
});

// ---------------------------------------------------------------- classic sounds

// Lava-jelly squashed but not destroyed: wet rubbery "blorp".
function jellySquishBody(t, squashLevel = 0) {
  const s = clamp(Number(squashLevel) || 0, 0, 1);
  const base = rand(210, 250) * (1 - 0.35 * s);
  const r = rand(0.9, 1.1);

  // Main blorp: pitch bends up then sags down, with a fast wobble.
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(base * 0.7, t);
  osc.frequency.exponentialRampToValueAtTime(base * 1.6 * r, t + 0.045);
  osc.frequency.exponentialRampToValueAtTime(base * 0.55, t + 0.2);
  const lfo = ctx.createOscillator();
  const lfoG = ctx.createGain();
  lfo.frequency.value = rand(18, 26);
  lfoG.gain.value = base * 0.12;
  lfo.connect(lfoG);
  lfoG.connect(osc.frequency);
  const g = ctx.createGain();
  envelope(g.gain, t, 0.008, 0.5, 0.21);
  osc.connect(g);
  const nodes = [g, lfoG, ...tail(g, rand(-0.15, 0.15))];
  osc.start(t); lfo.start(t);
  osc.stop(t + 0.27); lfo.stop(t + 0.27);
  lfo.onended = () => { try { lfo.disconnect(); } catch (e) { /* ignore */ } };
  track(osc, nodes);

  // Rubbery harmonic body through a resonant sweeping lowpass ("wah").
  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.setValueAtTime(base * 0.5, t);
  saw.frequency.exponentialRampToValueAtTime(base * 0.38, t + 0.18);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 9;
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.exponentialRampToValueAtTime(1400 * (1 - 0.3 * s), t + 0.04);
  lp.frequency.exponentialRampToValueAtTime(250, t + 0.18);
  const sg = ctx.createGain();
  envelope(sg.gain, t, 0.006, 0.12, 0.17);
  saw.connect(lp); lp.connect(sg);
  const snodes = [lp, sg, ...tail(sg, 0)];
  saw.start(t); saw.stop(t + 0.24);
  track(saw, snodes);

  // Wet squelch: bandpassed noise sweeping down.
  noise({
    t, attack: 0.004, dur: 0.11, gain: 0.16,
    type: 'bandpass', freq: rand(1800, 2400) * (1 - 0.3 * s), freqEnd: 380, Q: 5,
  });
  // A little trailing bubble.
  const bt = t + rand(0.08, 0.13);
  const bf = rand(380, 520) * (1 - 0.25 * s);
  tone({ type: 'sine', t: bt, attack: 0.004, dur: 0.06, f0: bf * 0.8, f1: bf * 1.5, glide: 0.05, gain: 0.14 });
}
export const playJellySquish = sound('jellySquish', (t, squashLevel = 0) => {
  const s = clamp(Number(squashLevel) || 0, 0, 1);
  if (playPre(s < 0.4 ? 'jellySquish' : 'jellySquishB', t, { jitter: 0.8 })) return;
  jellySquishBody(t, s);
});

// Jelly finally squished flat: juicy splat + lava sizzle tail.
function jellyPopBody(t) {
  // Pop: fast upward blip.
  tone({ type: 'sine', t, attack: 0.002, dur: 0.05, f0: 260, f1: 950, glide: 0.04, gain: 0.35 });
  // Low thump of the mass collapsing.
  tone({ type: 'sine', t, attack: 0.003, dur: 0.16, f0: 190, f1: 55, glide: 0.14, gain: 0.5 });
  // Splat: broadband wet burst sweeping down.
  noise({ t, attack: 0.002, dur: 0.18, gain: 0.5, type: 'bandpass', freq: 2600, freqEnd: 280, Q: 1.8 });
  noise({ t: t + 0.01, attack: 0.003, dur: 0.12, gain: 0.25, type: 'lowpass', freq: 1200, freqEnd: 200, Q: 3 });
  // Splatter droplets.
  for (let i = 0; i < 5; i++) {
    const dt = t + rand(0.03, 0.18);
    const f = rand(500, 1100);
    tone({ type: 'sine', t: dt, attack: 0.002, dur: rand(0.03, 0.06), f0: f, f1: f * rand(1.4, 2), glide: 0.04, gain: rand(0.05, 0.1), pan: rand(-0.5, 0.5) });
  }
  // Sizzle: steady hiss fading out...
  noise({ t: t + 0.06, attack: 0.05, dur: 0.75, gain: 0.07, type: 'highpass', freq: 4500, Q: 0.7 });
  // ...with crackles thinning out over time.
  const n = 16 + ((Math.random() * 6) | 0);
  for (let i = 0; i < n; i++) {
    const u = Math.pow(Math.random(), 1.6);
    noise({
      t: t + 0.08 + u * 0.7, attack: 0.0005, dur: rand(0.003, 0.009),
      gain: rand(0.05, 0.14) * (1 - 0.6 * u),
      type: 'bandpass', freq: rand(3000, 7500), Q: rand(2, 6), pan: rand(-0.6, 0.6),
    });
  }
}
export const playJellyPop = sound('jellyPop', (t) => {
  if (playPre('jellyPop', t, { jitter: 0.6 })) return;
  jellyPopBody(t);
});

// Bone hit but not broken: single dry woody clack.
function boneHitBody(t) {
  const f = rand(1500, 2300);
  clack(t, f, 0.9, rand(-0.2, 0.2), rand(620, 820));
  // Faint second contact for a slightly rattly feel.
  clack(t + rand(0.018, 0.03), f * rand(1.1, 1.35), 0.25, rand(-0.3, 0.3));
  // Tiny body thud.
  tone({ type: 'sine', t, attack: 0.002, dur: 0.06, f0: 170, f1: 90, glide: 0.05, gain: 0.18 });
}
export const playBoneHit = sound('boneHit', (t) => {
  if (playPre('boneHit', t, { jitter: 1 })) return;
  boneHitBody(t);
});
recipe('boneHit', 3.5, 0.22, 3, boneHitBody, { drive: 0.6 });

// Dull rocky knock.
export const playStoneHit = sound('stoneHit', (t) => {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.1, f0: rand(170, 200), f1: 85, glide: 0.08, gain: 0.45 });
  noise({ t, attack: 0.001, dur: 0.07, gain: 0.45, type: 'lowpass', freq: 650, freqEnd: 250, Q: 1.2 });
  noise({ t, attack: 0.0008, dur: 0.025, gain: 0.15, type: 'bandpass', freq: rand(900, 1300), Q: 3 });
});

// Gravelly crumble.
export const playStoneBreak = sound('stoneBreak', (t) => {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.16, f0: 150, f1: 50, glide: 0.14, gain: 0.45 });
  noise({ t, attack: 0.002, dur: 0.12, gain: 0.35, type: 'lowpass', freq: 1000, freqEnd: 200, Q: 0.8 });
  const n = 14 + ((Math.random() * 6) | 0);
  for (let i = 0; i < n; i++) {
    const u = Math.pow(Math.random(), 1.4);
    noise({
      t: t + 0.01 + u * 0.36, attack: 0.001, dur: rand(0.015, 0.045),
      gain: rand(0.12, 0.3) * (1 - 0.65 * u),
      type: 'bandpass', freq: rand(300, 1600) * (1 - 0.3 * u), Q: rand(1.5, 4), pan: rand(-0.5, 0.5),
    });
  }
  // Settling dust.
  noise({ t: t + 0.05, attack: 0.04, dur: 0.3, gain: 0.05, type: 'bandpass', freq: 2500, freqEnd: 1200, Q: 0.7 });
});

// Bright sparkly pickup chime for rare gems.
export const playGem = sound('gem', (t) => {
  const root = pick([1318.5, 1396.9, 1568]);           // E6 / F6 / G6
  const steps = [1, 1.25, 1.5, 2];                     // major arpeggio
  steps.forEach((m, i) => {
    const st = t + i * 0.055;
    tone({ type: 'sine', t: st, attack: 0.003, dur: 0.35 - i * 0.04, f0: root * m, gain: 0.22 });
    tone({ type: 'triangle', t: st, attack: 0.002, dur: 0.12, f0: root * m * 2, gain: 0.06 });
  });
  // Shimmer.
  for (let i = 0; i < 6; i++) {
    tone({
      type: 'sine', t: t + 0.08 + Math.random() * 0.3, attack: 0.002, dur: rand(0.05, 0.12),
      f0: rand(4000, 7000), gain: rand(0.03, 0.06), pan: rand(-0.7, 0.7),
    });
  }
});

// Small pleasant pickup tick.
export const playCoin = sound('coin', (t) => {
  const f = rand(1240, 1340);
  tone({ type: 'triangle', t, attack: 0.002, dur: 0.05, f0: f, gain: 0.22 });
  tone({ type: 'triangle', t: t + 0.045, attack: 0.002, dur: 0.11, f0: f * 1.335, gain: 0.2 });
  noise({ t, attack: 0.0005, dur: 0.01, gain: 0.06, type: 'highpass', freq: 6000, Q: 0.7 });
});

// Run over: deflating, sad-but-cozy descending tones (~1s).
export const playExhausted = sound('exhausted', (t) => {
  const notes = [523.25, 440, 349.23, 261.63];         // C5 A4 F4 C4
  notes.forEach((f, i) => {
    const st = t + i * 0.19;
    const last = i === notes.length - 1;
    tone({
      type: 'triangle', t: st, attack: 0.02, dur: last ? 0.55 : 0.2,
      f0: f, f1: last ? f * 0.88 : f * 0.97, glide: last ? 0.5 : 0.2,
      gain: 0.22, filter: { type: 'lowpass', freq: 1800, Q: 0.5 },
      vibrato: last ? { rate: 5.5, depth: 4 } : null,
    });
    tone({ type: 'sine', t: st, attack: 0.02, dur: last ? 0.5 : 0.18, f0: f / 2, f1: last ? f / 2 * 0.88 : f / 2, glide: 0.5, gain: 0.1 });
  });
  // Deflating air.
  noise({ t, attack: 0.08, dur: 0.85, gain: 0.05, type: 'bandpass', freq: 1400, freqEnd: 250, Q: 2 });
});

// Purchase confirmation: cheerful short arpeggio.
export const playUpgrade = sound('upgrade', (t) => {
  const notes = [523.25, 659.25, 783.99, 1046.5];      // C5 E5 G5 C6
  notes.forEach((f, i) => {
    const st = t + i * 0.06;
    const last = i === notes.length - 1;
    tone({ type: 'square', t: st, attack: 0.003, dur: last ? 0.25 : 0.08, f0: f, gain: 0.08, filter: { type: 'lowpass', freq: 3000, Q: 0.7 } });
    tone({ type: 'triangle', t: st, attack: 0.003, dur: last ? 0.3 : 0.09, f0: f, gain: 0.18 });
  });
  tone({ type: 'sine', t: t + 0.22, attack: 0.002, dur: 0.18, f0: 2093, gain: 0.07 });
});

// UI button click.
export const playClick = sound('click', (t) => {
  tone({ type: 'sine', t, attack: 0.001, dur: 0.03, f0: 1250, f1: 800, glide: 0.03, gain: 0.3 });
  noise({ t, attack: 0.0005, dur: 0.008, gain: 0.08, type: 'highpass', freq: 4000, Q: 0.7 });
});

// ---------------------------------------------------------------- night & skeletons

// A bone pile twitching: two or three tiny nervous clicks.
export const playRattle = sound('rattle', (t) => {
  const n = 2 + ((Math.random() * 2) | 0);
  for (let i = 0; i < n; i++) clack(t + i * rand(0.035, 0.06), rand(1800, 2800), 0.28, rand(-0.4, 0.4), rand(700, 900));
});

// Bones snapping back together: the collapse run backwards and rising,
// a quick accelerating clatter that ends in a crisp "click-clack" as the skull pops on.
function reassembleBody(t) {
  const N = 8 + ((Math.random() * 3) | 0);
  const span = rand(0.32, 0.4);
  let at = t;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    at = t + span * (1 - (1 - u) ** 1.8);              // starts sparse, speeds up
    clack(at, clamp(lerp(1000, 3100, u) * rand(0.85, 1.15), 900, 3500), 0.25 + 0.3 * u, rand(-0.5, 0.5), lerp(480, 980, u));
  }
  clack(at + 0.06, 3200, 0.7, 0, 1050);
  clack(at + 0.1, 2400, 0.45, 0, 820);
  tone({ type: 'sine', t: at + 0.06, attack: 0.002, dur: 0.12, f0: 380, f1: 620, glide: 0.08, gain: 0.12 });
}
export const playReassemble = sound('reassemble', (t) => {
  if (playPre('reassemble', t, { jitter: 0.8 })) return;
  reassembleBody(t);
});
recipe('reassemble', 9, 0.62, 3, reassembleBody, { drive: 0.6 });

// A skeleton gnawing on the boot: a low double chomp.
export const playBite = sound('bite', (t) => {
  clack(t, rand(1100, 1400), 0.35, rand(-0.3, 0.3), rand(380, 460));
  clack(t + rand(0.07, 0.09), rand(1000, 1250), 0.3, rand(-0.3, 0.3), rand(340, 420));
});

// Night falls: a low, eerie, slightly detuned minor fall with a breath of wind.
export const playNightfall = sound('nightfall', (t) => {
  [[293.66, 0], [261.63, 0.35], [220, 0.7]].forEach(([f, d], i) => {
    tone({ type: 'triangle', t: t + d, attack: 0.08, dur: i === 2 ? 1.2 : 0.45, f0: f, f1: f * 0.98, gain: 0.16,
      filter: { type: 'lowpass', freq: 1400, Q: 0.6 }, vibrato: { rate: 4.5, depth: 5 } });
    tone({ type: 'sine', t: t + d, attack: 0.08, dur: i === 2 ? 1.2 : 0.45, f0: f * 1.5, detune: 12, gain: 0.05 });
  });
  noise({ t, attack: 0.5, dur: 1.4, gain: 0.05, type: 'bandpass', freq: 500, freqEnd: 900, Q: 3 });
});

// Sunrise: a warm rising major chime.
export const playDawn = sound('dawn', (t) => {
  [392, 493.88, 587.33, 783.99].forEach((f, i) => {
    tone({ type: 'triangle', t: t + i * 0.11, attack: 0.02, dur: i === 3 ? 0.6 : 0.25, f0: f, gain: 0.16, rev: 0.25 });
    tone({ type: 'sine', t: t + i * 0.11, attack: 0.02, dur: 0.3, f0: f * 2, gain: 0.04 });
  });
});

// ---------------------------------------------------------------- turtle, coins, waves

// Angry little growl: a buzzy, wobbling low tone.
export const playTurtleGrunt = sound('turtleGrunt', (t) => {
  const f = rand(150, 190);
  tone({ type: 'sawtooth', t, attack: 0.01, dur: 0.22, f0: f, f1: f * 0.8, glide: 0.2, gain: 0.12,
    filter: { type: 'lowpass', freq: 900, Q: 4 }, vibrato: { rate: 28, depth: 18 } });
  tone({ type: 'square', t: t + 0.01, attack: 0.01, dur: 0.16, f0: f * 1.5, f1: f * 1.2, glide: 0.15, gain: 0.04, filter: { type: 'lowpass', freq: 1200, Q: 2 } });
});

// Pulling into the shell: a hollow plastic "tunk" plus a little clack.
function shellBody(t) {
  modal(t, rand(330, 370), [[1, 1, 0.12], [1.48, 0.6, 0.09], [2.13, 0.4, 0.06], [3.07, 0.2, 0.04]], { gain: 0.12, bend: 1.15 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.14, f0: 420, f1: 220, glide: 0.1, gain: 0.35 });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.06, f0: 1160, f1: 700, glide: 0.05, gain: 0.12 });
  clack(t + 0.01, rand(1500, 1900), 0.35, 0, rand(500, 600));
}
export const playShell = sound('shell', (t) => {
  if (playPre('shell', t, { jitter: 0.7 })) return;
  shellBody(t);
});

// Flipped over: a springy "boing" that wobbles down.
export const playFlip = sound('flip', (t) => {
  tone({ type: 'sine', t, attack: 0.005, dur: 0.45, f0: 520, f1: 170, glide: 0.4, gain: 0.25, vibrato: { rate: 14, depth: 30 } });
  clack(t, 1300, 0.3, 0, 480);
});

// Soft puff of smoke when a turtle vanishes.
export const playPoof = sound('poof', (t) => {
  noise({ t, attack: 0.01, dur: 0.3, gain: 0.25, type: 'bandpass', freq: 900, freqEnd: 300, Q: 0.8 });
  tone({ type: 'sine', t, attack: 0.005, dur: 0.12, f0: 300, f1: 700, glide: 0.1, gain: 0.12 });
});

// An enemy got past the line: a short low double buzz.
export const playAlarm = sound('alarm', (t) => {
  [0, 0.16].forEach(d => tone({ type: 'square', t: t + d, attack: 0.005, dur: 0.12, f0: 196, f1: 185, gain: 0.1, filter: { type: 'lowpass', freq: 1400, Q: 1 } }));
});

// Wave starts: a little drum roll into a horn note.
export const playWave = sound('wave', (t) => {
  for (let i = 0; i < 6; i++) noise({ t: t + i * 0.05, attack: 0.002, dur: 0.05, gain: 0.12, type: 'bandpass', freq: 260, Q: 1.2 });
  tone({ type: 'sawtooth', t: t + 0.32, attack: 0.03, dur: 0.45, f0: 392, gain: 0.08, filter: { type: 'lowpass', freq: 1800, Q: 1 } });
  tone({ type: 'sawtooth', t: t + 0.32, attack: 0.03, dur: 0.45, f0: 587, gain: 0.05, filter: { type: 'lowpass', freq: 1800, Q: 1 } });
});

// Wave cleared: a short happy fanfare.
export const playCleared = sound('cleared', (t) => {
  [[523, 0], [659, 0.1], [784, 0.2], [1047, 0.32]].forEach(([f, d], i) => {
    tone({ type: 'triangle', t: t + d, attack: 0.005, dur: i === 3 ? 0.4 : 0.12, f0: f, gain: 0.2, rev: 0.2 });
    tone({ type: 'square', t: t + d, attack: 0.005, dur: i === 3 ? 0.3 : 0.1, f0: f, gain: 0.04, filter: { type: 'lowpass', freq: 3000, Q: 0.7 } });
  });
});

// ---------------------------------------------------------------- ghost

// Spooky-cute "wooOOoo": two slightly detuned formant voices + breathy air.
export const playGhostWoo = sound('ghostWoo', (t) => {
  const f = rand(300, 360), d = 1.25;
  const pitch = [[0, f], [0.35, f * 1.55], [0.85, f * 1.3], [d, f * 1.12]];
  const vowels = [[0, 'u'], [0.4, 'o'], [0.9, 'o'], [d, 'u']];
  voice({ t, dur: d, gain: 0.11, type: 'triangle', attack: 0.16, shift: 1.1, pitch, vowels, vib: { rate: 5.5, depth: f * 0.035 }, rev: 0.4 });
  voice({ t: t + 0.03, dur: d, gain: 0.05, type: 'sawtooth', attack: 0.2, shift: 1.15, pitch: pitch.map(([a, b]) => [a, b * 1.006]), vowels, vib: { rate: 6.1, depth: f * 0.03 }, rev: 0.4 });
  tone({ type: 'sine', t, attack: 0.2, dur: d * 0.9, pts: pitch.map(([a, b]) => [a, b * 2]), gain: 0.025, vibrato: { rate: 5.5, depth: 14 }, rev: 0.4 });
  noise({ t, attack: 0.3, dur: d * 0.8, gain: 0.03, type: 'bandpass', freq: 900, freqEnd: 1600, Q: 2.5, rev: 0.3 });
}, 0.38);

// Shimmer while the ghost fades out (inOut 1) or becomes solid again (inOut 0).
export const playGhostPhase = sound('ghostPhase', (t, inOut = 1) => {
  const out = num(inOut, 1) >= 0.5;
  const notes = [76, 79, 83, 86, 88, 91];
  notes.forEach((m, i) => {
    const k = out ? i : notes.length - 1 - i;
    const f = mtof(m);
    tone({
      type: 'sine', t: t + k * 0.045, attack: 0.01, dur: 0.32, f0: out ? f : f * 1.06, f1: out ? f * 1.06 : f, glide: 0.3,
      gain: 0.035, vibrato: { rate: 9, depth: f * 0.01 }, pan: lerp(-0.5, 0.5, i / 5), rev: 0.4,
    });
  });
  const n = ctx.createBufferSource();
  n.buffer = noiseBuf; n.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.Q.value = 3;
  f.frequency.setValueAtTime(out ? 1200 : 6000, t);
  f.frequency.exponentialRampToValueAtTime(out ? 6000 : 1200, t + 0.45);
  const g = ctx.createGain();
  g.gain.value = EPS;
  g.gain.setValueAtTime(EPS, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + (out ? 0.08 : 0.35));
  g.gain.exponentialRampToValueAtTime(EPS, t + 0.5);
  n.connect(f); f.connect(g);
  const nodes = [f, g, ...tail(g, 0, null, 0.3)];
  n.start(t, Math.random() * 0.5); n.stop(t + 0.55);
  noteEnd(t + 0.55);
  track(n, nodes);
}, 1.4);

// Ghost stomped: sheet flap + poof + a tiny wail.
function ghostPopBody(t) {
  for (let i = 0; i < 3; i++) {
    noise({ t: t + i * rand(0.025, 0.035), attack: 0.002, dur: 0.025, gain: 0.16 * (1 - i * 0.25), type: 'bandpass', freq: rand(900, 1500), Q: 1.4, pan: rand(-0.4, 0.4) });
  }
  thump({ t, f0: 200, f1: 70, glide: 0.06, dur: 0.1, gain: 0.22, drive: 1.5 });
  noise({ t: t + 0.01, attack: 0.012, dur: 0.32, gain: 0.26, type: 'bandpass', freq: 1100, freqEnd: 280, Q: 0.8, rev: 0.2 });
  tone({ type: 'sine', t: t + 0.01, attack: 0.004, dur: 0.12, f0: 300, f1: 800, glide: 0.1, gain: 0.1 });
  voice({
    t: t + 0.06, dur: 0.45, gain: 0.12, type: 'triangle', attack: 0.02, shift: 1.35,
    pitch: [[0, 680], [0.08, 1050], [0.45, 380]], vowels: [[0, 'o'], [0.1, 'i'], [0.4, 'u']], vib: { rate: 11, depth: 25 }, rev: 0.3,
  });
  sparkle(t + 0.05, 5, 0.3, 0.025, 3000, 6500, 0.3);
}
export const playGhostPop = sound('ghostPop', (t) => {
  if (playPre('ghostPop', t, { jitter: 1 })) return;
  ghostPopBody(t);
});
recipe('ghostPop', 10, 0.75, 3, ghostPopBody, { drive: 0.7, room: 0.12 });

// ---------------------------------------------------------------- bat

// Light leathery flap.
export const playBatFlap = sound('batFlap', (t) => {
  const r = rand(0.85, 1.15);
  noise({ t, attack: 0.004, dur: 0.035, gain: 0.12, type: 'lowpass', freq: 650 * r, freqEnd: 250, Q: 2 });
  noise({ t: t + 0.003, attack: 0.002, dur: 0.02, gain: 0.05, type: 'bandpass', freq: 2200 * r, Q: 1.5 });
  noise({ t: t + 0.06, attack: 0.004, dur: 0.03, gain: 0.07, type: 'lowpass', freq: 560 * r, freqEnd: 220, Q: 2 });
}, 2);

// Short cartoon squeak as the bat dives.
export const playBatScreech = sound('batScreech', (t) => {
  const f = rand(2200, 2600);
  tone({ type: 'sine', t, attack: 0.006, dur: 0.17, pts: [[0, f], [0.05, f * 1.45], [0.17, f * 0.8]], gain: 0.07, vibrato: { rate: 38, depth: f * 0.04 } });
  tone({ type: 'triangle', t, attack: 0.006, dur: 0.12, pts: [[0, f * 0.5], [0.05, f * 0.72], [0.12, f * 0.45]], gain: 0.04, vibrato: { rate: 38, depth: f * 0.02 } });
  tone({ type: 'sine', t: t + 0.02, attack: 0.01, dur: 0.2, f0: f * 2, f1: f * 1.2, gain: 0.012, rev: 0.25 });
});

// Bat stomped: rubbery squeak + thud.
function batSplatBody(t) {
  const f = rand(1500, 1900);
  tone({ type: 'sine', t: t + 0.005, attack: 0.003, dur: 0.13, pts: [[0, f], [0.03, f * 1.5], [0.13, f * 0.55]], gain: 0.12, vibrato: { rate: 30, depth: f * 0.05 } });
  tone({ type: 'triangle', t: t + 0.005, attack: 0.003, dur: 0.1, pts: [[0, f / 2], [0.03, f * 0.75], [0.1, f * 0.3]], gain: 0.06 });
  thump({ t, f0: 210, f1: 65, glide: 0.06, dur: 0.12, gain: 0.32, drive: 2 });
  noise({ t, attack: 0.002, dur: 0.09, gain: 0.25, type: 'bandpass', freq: 1800, freqEnd: 400, Q: 1.8 });
  noise({ t, attack: 0.001, dur: 0.06, gain: 0.18, type: 'lowpass', freq: 900, freqEnd: 200, Q: 1.5 });
  for (let i = 0; i < 3; i++) noise({ t: t + 0.06 + i * 0.03, attack: 0.002, dur: 0.02, gain: 0.05, type: 'lowpass', freq: 700, Q: 2, pan: rand(-0.5, 0.5) });
}
export const playBatSplat = sound('batSplat', (t) => {
  if (playPre('batSplat', t, { jitter: 1 })) return;
  batSplatBody(t);
});
recipe('batSplat', 10.1, 0.42, 3, batSplatBody, { drive: 1 });

// ---------------------------------------------------------------- mole

// Crunchy dirt digging grain (short; call repeatedly while digging).
export const playDig = sound('dig', (t) => {
  noise({ t, attack: 0.006, dur: 0.12, gain: 0.08, type: 'bandpass', freq: rand(500, 800), freqEnd: 350, Q: 1.2 });
  grains(t, 6 + ((Math.random() * 3) | 0), 0.16, 0.12, 400, 1800, { dmin: 0.008, dmax: 0.025, width: 0.3 });
  if (Math.random() < 0.6) rock(t + rand(0.03, 0.14), rand(700, 1300), 0.06, rand(-0.4, 0.4));
}, 2);

// Mole pops out of the ground.
export const playMolePop = sound('molePop', (t) => {
  thump({ t, f0: 120, f1: 60, glide: 0.06, dur: 0.1, gain: 0.18, drive: 1.5 });
  tone({ type: 'sine', t: t + 0.01, attack: 0.002, dur: 0.07, f0: 230, f1: 950, glide: 0.06, gain: 0.2 });
  tone({ type: 'triangle', t: t + 0.01, attack: 0.002, dur: 0.04, f0: 460, f1: 1700, glide: 0.04, gain: 0.04 });
  noise({ t, attack: 0.002, dur: 0.09, gain: 0.18, type: 'bandpass', freq: 900, freqEnd: 400, Q: 1 });
  grains(t + 0.02, 7, 0.25, 0.09, 600, 2200, { width: 0.6 });
});

// Mole stomped: hard-hat bonk + squeak.
function moleBonkBody(t) {
  metal(t, rand(560, 640), 0.14, 0, 0.7);
  thump({ t, f0: 240, f1: 90, glide: 0.05, dur: 0.1, gain: 0.3, drive: 2 });
  noise({ t, attack: 0.0004, dur: 0.012, gain: 0.25, type: 'bandpass', freq: 3000, Q: 1.2 });
  // Cartoon "boing" of the helmet wobbling.
  tone({ type: 'sine', t: t + 0.02, attack: 0.005, dur: 0.3, f0: 300, f1: 520, glide: 0.25, gain: 0.07, vibrato: { rate: 16, depth: 35 } });
  voice({
    t: t + 0.08, dur: 0.22, gain: 0.14, attack: 0.008, shift: 1.45,
    pitch: [[0, 820], [0.05, 1200], [0.22, 640]], vowels: [[0, 'i'], [0.1, 'i'], [0.2, 'u']], vib: { rate: 14, depth: 30 },
  });
}
export const playMoleBonk = sound('moleBonk', (t) => {
  if (playPre('moleBonk', t, { jitter: 0.8 })) return;
  moleBonkBody(t);
});
recipe('moleBonk', 10.2, 0.6, 3, moleBonkBody, { drive: 0.8 });

// ---------------------------------------------------------------- beetle

// Sizzling fuse (~1.2 s): crackling spark over a flickering hiss.
export const playFuse = sound('fuse', (t) => {
  const d = 1.2;
  noise({ t, attack: 0.002, dur: 0.05, gain: 0.12, type: 'highpass', freq: 2500, Q: 0.7 });
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass'; f.frequency.value = 3200; f.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, t);
  for (let k = 0; k < 24; k++) g.gain.linearRampToValueAtTime(rand(0.025, 0.07), t + 0.02 + (k / 24) * (d - 0.06));
  g.gain.linearRampToValueAtTime(0, t + d);
  src.connect(f); f.connect(g);
  const nodes = [f, g, ...tail(g, 0)];
  src.start(t, Math.random() * 0.5); src.stop(t + d + 0.02);
  noteEnd(t + d + 0.02);
  track(src, nodes);
  grains(t + 0.03, 22, d - 0.1, 0.09, 2500, 7000, { curve: 1, fade: 0, dmin: 0.002, dmax: 0.006, width: 0.3 });
});

// BIG cartoon boom: punchy saturated thump, crack, crackle, debris patter, rolling tail.
function explosionBody(t) {
  thump({ t, f0: 130, f1: 30, glide: 0.25, dur: 0.75, gain: 0.55, drive: 3 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.9, f0: 70, f1: 28, glide: 0.5, gain: 0.3 });
  noise({ t, attack: 0.0003, dur: 0.012, gain: 0.45, type: 'highpass', freq: 2500, Q: 0.6 });
  noise({ t, attack: 0.0008, dur: 0.05, gain: 0.4, type: 'bandpass', freq: 1500, freqEnd: 600, Q: 0.8 });
  noise({ t, attack: 0.003, dur: 0.9, gain: 0.55, type: 'lowpass', freq: 2400, freqEnd: 110, Q: 0.9, rev: 0.3 });
  noise({ t: t + 0.01, attack: 0.01, dur: 0.35, gain: 0.22, type: 'bandpass', freq: 700, freqEnd: 250, Q: 1 });
  // Crackle: thinning sharp sparks.
  grains(t + 0.02, 26, 1.1, 0.16, 2000, 7000, { curve: 2, fade: 0.8, dmin: 0.002, dmax: 0.008, width: 0.8 });
  // Debris patter: pebbles and bits raining back down.
  for (let i = 0; i < 12; i++) {
    const u = Math.random();
    rock(t + 0.3 + u * 1.0, rand(600, 1600), rand(0.05, 0.12) * (1 - 0.6 * u), rand(-0.8, 0.8));
  }
  // Rolling tail.
  noise({ t: t + 0.1, attack: 0.15, dur: 1.3, gain: 0.14, type: 'lowpass', freq: 260, freqEnd: 60, Q: 1.2, rev: 0.5 });
}
export const playExplosion = sound('explosion', (t, size = 1) => {
  const S = clamp(num(size, 1), 0.3, 2.5);
  duckMusic(clamp(0.3 + 0.2 * S, 0.3, 0.75), 0.4 + 0.4 * S);
  if (playPre('explosion', t, { gain: clamp(0.45 + 0.4 * S, 0.5, 1.25), rate: clamp(S ** -0.3, 0.75, 1.4), jitter: 0.8 })) {
    if (S >= 1.4) thump({ t, f0: 90, f1: 26, glide: 0.3, dur: 0.7, gain: 0.25 * (S - 1), drive: 2.5 });
    return;
  }
  explosionBody(t);
});
recipe('explosion', 2.5, 2.0, 3, explosionBody, { drive: 1.4, room: 0.12, sr: 22050 });

// Explosions chaining: quick rising "ba-DING!" accent.
export const playChain = sound('chain', (t) => {
  noise({ t, attack: 0.0004, dur: 0.01, gain: 0.16, type: 'highpass', freq: 4000, Q: 0.7 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.1, f0: 500, f1: 1600, glide: 0.08, gain: 0.12 });
  chime(t + 0.05, mtof(84), 0.06, 0.12);
  chime(t + 0.1, mtof(91), 0.25, 0.14, { rev: 0.2 });
  sparkle(t + 0.1, 3, 0.15, 0.025);
});

// ---------------------------------------------------------------- ground

// Ground cracking under repeated stomps. level 1..3: bigger, creakier.
export const playCrack = sound('crack', (t, level = 1) => {
  const L = clamp(Math.round(num(level, 1)), 1, 3);
  const n = 2 + L * 2;
  for (let i = 0; i < n; i++) {
    const at = t + i * rand(0.018, 0.04) * (1 + L * 0.2);
    noise({ t: at, attack: 0.0003, dur: rand(0.004, 0.01), gain: rand(0.18, 0.3) * (1 - i / (n + 2)), type: 'bandpass', freq: rand(1500, 4200), Q: rand(2, 5), pan: rand(-0.4, 0.4) });
    if (i % 2 === 0) rock(at, rand(250, 500) / (1 + 0.2 * L), 0.12, rand(-0.3, 0.3));
  }
  thump({ t, f0: 110, f1: 50, glide: 0.08, dur: 0.12 + 0.05 * L, gain: 0.12 + 0.06 * L, drive: 2 });
  if (L >= 2) {
    // Creak / groan of the stressed earth.
    tone({
      type: 'sawtooth', t: t + 0.03, attack: 0.03, dur: 0.25 + 0.15 * L, pts: [[0, 70], [0.15, 92], [0.3 + 0.1 * L, 60]],
      gain: 0.08 * (L - 1), filter: { type: 'bandpass', Q: 6, pts: [[0, 420], [0.2, 700], [0.4, 350]] }, vibrato: { rate: 23, depth: 5 },
    });
    grains(t + 0.05, 6 * L, 0.2 + 0.1 * L, 0.08, 300, 1400, { width: 0.5 });
  }
  if (L >= 3) noise({ t, attack: 0.04, dur: 0.6, gain: 0.12, type: 'lowpass', freq: 200, freqEnd: 70, Q: 1.2, rev: 0.25 });
}, 0.6);

// Ground bursts open: rumble + crunch + rocks + dust.
function groundBreakBody(t) {
  thump({ t, f0: 95, f1: 28, glide: 0.3, dur: 0.6, gain: 0.5, drive: 2.6 });
  noise({ t, attack: 0.01, dur: 0.9, gain: 0.32, type: 'lowpass', freq: 400, freqEnd: 70, Q: 1.3, rev: 0.3 });
  noise({ t, attack: 0.0005, dur: 0.02, gain: 0.35, type: 'bandpass', freq: 2500, Q: 1 });
  grains(t + 0.005, 24, 0.3, 0.26, 400, 2600, { curve: 1.6, width: 0.6, dmax: 0.03 });
  for (let i = 0; i < 10; i++) rock(t + 0.05 + Math.pow(Math.random(), 1.3) * 0.9, rand(220, 800), rand(0.1, 0.22), rand(-0.8, 0.8));
  noise({ t: t + 0.08, attack: 0.08, dur: 0.6, gain: 0.07, type: 'bandpass', freq: 2200, freqEnd: 900, Q: 0.7 });
}
export const playGroundBreak = sound('groundBreak', (t) => {
  duckMusic(0.4, 0.6);
  if (playPre('groundBreak', t, { jitter: 0.6 })) return;
  groundBreakBody(t);
});
recipe('groundBreak', 6.5, 1.4, 2, groundBreakBody, { drive: 1.2, room: 0.12, sr: 22050 });

// Treasure chest pops up and opens: creak, latch, sparkle fanfare.
export const playChest = sound('chest', (t) => {
  duckMusic(0.4, 1.0);
  wood(t, 260, 0.35);
  thump({ t, f0: 150, f1: 70, glide: 0.06, dur: 0.12, gain: 0.25, drive: 1.6 });
  // Creak of the lid.
  tone({
    type: 'sawtooth', t: t + 0.12, attack: 0.02, dur: 0.35, pts: [[0, 130], [0.1, 170], [0.25, 150], [0.35, 190]],
    gain: 0.09, filter: { type: 'bandpass', Q: 8, pts: [[0, 800], [0.15, 1500], [0.35, 1100]] }, vibrato: { rate: 26, depth: 9 },
  });
  // Latch clack.
  wood(t + 0.5, 900, 0.2, 0.1);
  // Fanfare.
  const st = t + 0.56;
  [72, 76, 79, 84].forEach((m, i) => chime(st + i * 0.07, mtof(m + 12), i === 3 ? 0.5 : 0.09, 0.12, { rev: 0.25, pan: lerp(-0.4, 0.4, i / 3) }));
  [84, 88, 91].forEach((m) => tone({ type: 'triangle', t: st + 0.21, attack: 0.03, dur: 0.7, f0: mtof(m), gain: 0.04, rev: 0.4, vibrato: { rate: 5, depth: 3 } }));
  noise({ t: st, attack: 0.05, dur: 0.6, gain: 0.04, type: 'highpass', freq: 7000, Q: 0.6, rev: 0.3 });
  sparkle(st + 0.1, 10, 0.7, 0.03, 4000, 8000, 0.3);
}, 1.5);

// Water blast: rising whoosh + gush + splash + droplets.
export const playGeyser = sound('geyser', (t) => {
  thump({ t, f0: 100, f1: 45, glide: 0.1, dur: 0.2, gain: 0.3, drive: 2 });
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.Q.value = 0.9;
  f.frequency.setValueAtTime(400, t);
  f.frequency.exponentialRampToValueAtTime(3200, t + 0.35);
  f.frequency.exponentialRampToValueAtTime(1200, t + 1.2);
  const g = ctx.createGain();
  g.gain.value = EPS;
  g.gain.setValueAtTime(EPS, t);
  g.gain.exponentialRampToValueAtTime(0.3, t + 0.12);
  g.gain.setValueAtTime(0.3, t + 0.45);
  g.gain.exponentialRampToValueAtTime(EPS, t + 1.25);
  src.connect(f); f.connect(g);
  const nodes = [f, g, ...tail(g, 0, null, 0.25)];
  src.start(t, Math.random() * 0.3); src.stop(t + 1.3);
  noteEnd(t + 1.3);
  track(src, nodes);
  noise({ t: t + 0.02, attack: 0.05, dur: 0.9, gain: 0.12, type: 'highpass', freq: 5000, Q: 0.6 });
  // Splash + droplets falling back.
  noise({ t: t + 0.55, attack: 0.005, dur: 0.3, gain: 0.18, type: 'bandpass', freq: 2500, freqEnd: 800, Q: 1 });
  for (let i = 0; i < 14; i++) {
    const at = t + 0.5 + Math.random() * 0.8, fr = rand(500, 1300);
    tone({ type: 'sine', t: at, attack: 0.002, dur: rand(0.03, 0.06), f0: fr, f1: fr * rand(1.6, 2.4), glide: 0.04, gain: rand(0.04, 0.08), pan: rand(-0.7, 0.7) });
  }
});

// Ground collapses into a sinkhole + a big "shloop".
export const playSinkhole = sound('sinkhole', (t) => {
  duckMusic(0.35, 0.8);
  thump({ t, f0: 85, f1: 30, glide: 0.35, dur: 0.5, gain: 0.4, drive: 2.2 });
  noise({ t, attack: 0.02, dur: 0.8, gain: 0.26, type: 'lowpass', freq: 350, freqEnd: 60, Q: 1.2, rev: 0.3 });
  grains(t, 22, 0.6, 0.2, 300, 2000, { curve: 1.2, drop: 0.6, width: 0.6 });
  for (let i = 0; i < 5; i++) rock(t + rand(0.05, 0.5), rand(180, 400), rand(0.1, 0.16), rand(-0.6, 0.6));
  // Slurp.
  tone({
    type: 'sawtooth', t: t + 0.45, attack: 0.01, dur: 0.45, pts: [[0, 180], [0.1, 240], [0.45, 70]], gain: 0.16,
    filter: { type: 'lowpass', Q: 10, pts: [[0, 1800], [0.15, 900], [0.45, 200]] },
  });
  tone({ type: 'sine', t: t + 0.45, attack: 0.01, dur: 0.4, pts: [[0, 600], [0.4, 110]], gain: 0.16 });
  tone({ type: 'sine', t: t + 0.85, attack: 0.003, dur: 0.06, f0: 300, f1: 650, glide: 0.05, gain: 0.08 });
});

// An enemy falling into a hole: descending slide whistle + distant bump.
export const playFall = sound('fall', (t) => {
  const d = 0.75;
  tone({ type: 'sine', t, attack: 0.02, dur: d, pts: [[0, 1700], [0.1, 1800], [d, 280]], gain: 0.1, vibrato: { rate: 6, depth: 18 } });
  tone({ type: 'triangle', t, attack: 0.02, dur: d, pts: [[0, 3400], [0.1, 3600], [d, 560]], gain: 0.015 });
  noise({ t, attack: 0.03, dur: d, gain: 0.025, type: 'bandpass', freq: 1700, freqEnd: 300, Q: 4 });
  thump({ t: t + d + 0.08, f0: 120, f1: 50, glide: 0.07, dur: 0.12, gain: 0.12, drive: 1.5 });
  noise({ t: t + d + 0.08, attack: 0.003, dur: 0.06, gain: 0.05, type: 'lowpass', freq: 600, Q: 1, rev: 0.4 });
});

// Lava fountain: deep bloop + roar + sizzle.
export const playLava = sound('lava', (t) => {
  duckMusic(0.35, 0.9);
  thump({ t, f0: 75, f1: 40, glide: 0.2, dur: 0.4, gain: 0.35, drive: 2.5 });
  tone({ type: 'sine', t, attack: 0.008, dur: 0.3, pts: [[0, 110], [0.07, 240], [0.3, 80]], gain: 0.26, vibrato: { rate: 18, depth: 14 } });
  tone({ type: 'sawtooth', t: t + 0.05, attack: 0.15, dur: 0.9, f0: 55, f1: 48, gain: 0.08, filter: { type: 'lowpass', freq: 380, Q: 3 }, vibrato: { rate: 9, depth: 4 } });
  noise({ t: t + 0.03, attack: 0.15, dur: 0.95, gain: 0.25, type: 'lowpass', freq: 500, freqEnd: 180, Q: 2, rev: 0.3 });
  noise({ t: t + 0.1, attack: 0.08, dur: 1.0, gain: 0.07, type: 'highpass', freq: 4200, Q: 0.7 });
  grains(t + 0.12, 26, 1.0, 0.1, 2800, 7500, { curve: 1.4, dmin: 0.002, dmax: 0.007, width: 0.7 });
  for (let i = 0; i < 4; i++) {
    const at = t + rand(0.3, 1.0), fr = rand(120, 220);
    tone({ type: 'sine', t: at, attack: 0.005, dur: 0.08, f0: fr, f1: fr * 2.2, glide: 0.06, gain: 0.09, pan: rand(-0.5, 0.5) });
  }
});

// Spooky rattle burst as skeletons crawl out of a bone pit.
export const playBonePit = sound('bonePit', (t) => {
  noise({ t, attack: 0.05, dur: 0.6, gain: 0.18, type: 'lowpass', freq: 220, freqEnd: 90, Q: 1.4 });
  for (let i = 0; i < 16; i++) {
    const u = i / 15;
    clack(t + 0.04 + u * 0.55 + rand(0, 0.02), rand(1500, 3200), 0.3 * (1 - 0.4 * u) * rand(0.7, 1), rand(-0.8, 0.8), rand(600, 1000));
  }
  [57, 60, 63].forEach((m, i) => tone({
    type: 'triangle', t: t + 0.05 + i * 0.05, attack: 0.15, dur: 0.8, f0: mtof(m), f1: mtof(m) * 0.97, glide: 0.8,
    gain: 0.05, filter: { type: 'lowpass', freq: 1500, Q: 0.6 }, vibrato: { rate: 5, depth: 4 }, rev: 0.4,
  }));
  voice({
    t: t + 0.15, dur: 0.9, gain: 0.06, type: 'triangle', attack: 0.2, shift: 1,
    pitch: [[0, 260], [0.4, 330], [0.9, 240]], vowels: [[0, 'u'], [0.5, 'o'], [0.9, 'u']], vib: { rate: 5, depth: 8 }, rev: 0.4,
  });
});

// ---------------------------------------------------------------- events

// Attention-grabbing event fanfare: snare roll -> brass stab + cymbal.
export const playEventStart = sound('eventStart', (t) => {
  duckMusic(0.55, 1.2);
  for (let i = 0; i < 8; i++) {
    const at = t + i * 0.04;
    noise({ t: at, attack: 0.001, dur: 0.045, gain: 0.06 + i * 0.012, type: 'bandpass', freq: 2200, Q: 0.8 });
    tone({ type: 'triangle', t: at, attack: 0.001, dur: 0.03, f0: 220, f1: 170, gain: 0.05 + i * 0.006 });
  }
  const st = t + 0.34;
  kick(st, 0.5, null, 120);
  [60, 64, 67, 72].forEach((m, i) => {
    tone({ type: 'sawtooth', t: st, attack: 0.012, dur: 0.55, f0: mtof(m), detune: rand(-6, 6), gain: 0.06, filter: { type: 'lowpass', Q: 1.5, pts: [[0, 600], [0.05, 3600], [0.5, 900]] }, pan: lerp(-0.3, 0.3, i / 3), rev: 0.25 });
    tone({ type: 'square', t: st, attack: 0.012, dur: 0.4, f0: mtof(m + 12), gain: 0.02, filter: { type: 'lowpass', freq: 3000, Q: 0.7 } });
  });
  chime(st + 0.15, mtof(84), 0.4, 0.1, { rev: 0.3 });
  noise({ t: st, attack: 0.002, dur: 0.8, gain: 0.09, type: 'highpass', freq: 6000, Q: 0.6, rev: 0.3 });
  noise({ t: st, attack: 0.001, dur: 0.12, gain: 0.12, type: 'bandpass', freq: 3500, Q: 0.8 });
  sparkle(st + 0.1, 6, 0.5, 0.03);
});

// Shimmery coin cascade.
export const playCoinRain = sound('coinRain', (t) => {
  const scale = [84, 86, 88, 91, 93, 96, 98, 100];
  for (let i = 0; i < 26; i++) {
    const u = i / 25;
    const at = t + u * 1.3 + rand(0, 0.04);
    const f = mtof(pick(scale));
    const pan = Math.sin(u * 9) * 0.7;
    tone({ type: 'triangle', t: at, attack: 0.001, dur: rand(0.06, 0.14), f0: f, gain: 0.06 * (1 - 0.4 * u), pan, rev: 0.2 });
    tone({ type: 'sine', t: at, attack: 0.001, dur: 0.05, f0: f * 2.76, gain: 0.012, pan });
  }
  noise({ t, attack: 0.3, dur: 1.2, gain: 0.03, type: 'highpass', freq: 7500, Q: 0.6, rev: 0.3 });
  [79, 84, 88].forEach((m) => tone({ type: 'sine', t, attack: 0.3, dur: 1.2, f0: mtof(m), gain: 0.02, vibrato: { rate: 5, depth: 3 }, rev: 0.4 }));
}, 1.3);

// Lightning crack + rolling thunder.
export const playThunder = sound('thunder', (t) => {
  duckMusic(0.6, 1.6);
  noise({ t, attack: 0.0003, dur: 0.03, gain: 0.5, type: 'highpass', freq: 1800, Q: 0.6 });
  for (let i = 0; i < 5; i++) noise({ t: t + rand(0.005, 0.12), attack: 0.0005, dur: rand(0.01, 0.03), gain: rand(0.2, 0.35), type: 'bandpass', freq: rand(1500, 5000), Q: 0.8, pan: rand(-0.5, 0.5) });
  thump({ t, f0: 90, f1: 30, glide: 0.3, dur: 0.7, gain: 0.45, drive: 2.5 });
  noise({ t: t + 0.02, attack: 0.02, dur: 0.6, gain: 0.35, type: 'lowpass', freq: 1200, freqEnd: 120, Q: 0.8, rev: 0.4 });
  for (let i = 0; i < 4; i++) {
    noise({ t: t + 0.3 + i * rand(0.35, 0.55), attack: rand(0.08, 0.2), dur: rand(0.4, 0.8), gain: rand(0.12, 0.2) * (1 - i * 0.18), type: 'lowpass', freq: rand(220, 380), freqEnd: 70, Q: 1.3, rev: 0.5, pan: rand(-0.5, 0.5) });
  }
});

// Lightning zaps an enemy: buzzing electric crackle.
export const playZap = sound('zap', (t) => {
  tone({ type: 'sawtooth', t, attack: 0.002, dur: 0.28, pts: [[0, 140], [0.05, 95], [0.28, 70]], gain: 0.1, filter: { type: 'bandpass', Q: 2, pts: [[0, 3000], [0.28, 900]] }, vibrato: { rate: 55, depth: 30 } });
  tone({ type: 'square', t, attack: 0.002, dur: 0.22, f0: 1900, f1: 600, glide: 0.2, gain: 0.04, filter: { type: 'lowpass', freq: 5000, Q: 0.7 }, vibrato: { rate: 70, depth: 300 } });
  noise({ t, attack: 0.0004, dur: 0.015, gain: 0.3, type: 'highpass', freq: 3000, Q: 0.6 });
  grains(t, 14, 0.3, 0.16, 2500, 8000, { curve: 1, dmin: 0.002, dmax: 0.008, width: 0.4 });
}, 2.2);

// v8h: conga line! "da-da-da-da-da-DA" on brass over a bouncy bass, with a woodblock on the off-beats.
export const playConga = sound('conga', (t) => {
  const B = 0.14, notes = [[0, 67], [1, 67], [2, 67], [3, 65], [4, 67], [5.5, 72]];
  for (const [i, n] of notes) brass(t + i * B, mtof(n), i === 5.5 ? 0.5 : 0.11, i === 5.5 ? 0.07 : 0.05, { pan: 0.1 });
  for (const [i, n] of [[0, 43], [2, 50], [4, 43], [5.5, 48]]) tone({ type: 'triangle', t: t + i * B, attack: 0.005, dur: 0.16, f0: mtof(n), gain: 0.12 });
  for (let i = 0; i < 6; i++) noise({ t: t + (i + 0.5) * B, attack: 0.0005, dur: 0.03, gain: 0.12, type: 'bandpass', freq: 1800, Q: 6, pan: -0.2 });
}, 1.6);

// Golden skeleton appears: magical rising sparkle.
export const playGoldShimmer = sound('goldShimmer', (t) => {
  const notes = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];
  notes.forEach((m, i) => {
    const at = t + i * 0.055;
    tone({ type: 'sine', t: at, attack: 0.002, dur: 0.4, f0: mtof(m), gain: 0.05, pan: lerp(-0.5, 0.5, i / 10), rev: 0.35 });
    tone({ type: 'sine', t: at, attack: 0.001, dur: 0.12, f0: mtof(m) * 2.76, gain: 0.012, pan: lerp(-0.5, 0.5, i / 10) });
  });
  [72, 76, 79, 84].forEach((m) => tone({ type: 'triangle', t, attack: 0.25, dur: 1.0, f0: mtof(m), gain: 0.03, vibrato: { rate: 5, depth: 3 }, rev: 0.4 }));
  noise({ t, attack: 0.3, dur: 0.9, gain: 0.04, type: 'highpass', freq: 7000, Q: 0.6, rev: 0.3 });
  sparkle(t + 0.2, 12, 0.9, 0.03, 4500, 9000, 0.35);
});

// Garden gnome bonks an enemy: wooden thunk + "hup!".
function gnomeBonkBody(t) {
  wood(t, rand(300, 340), 0.55);
  thump({ t, f0: 220, f1: 80, glide: 0.05, dur: 0.1, gain: 0.25, drive: 2 });
  clack(t + 0.004, 2400, 0.25, 0, 900);
  voice({
    t: t + 0.06, dur: 0.14, gain: 0.16, attack: 0.006, shift: 1.45,
    pitch: [[0, 560], [0.04, 720], [0.14, 640]], vowels: [[0, 'uh'], [0.06, 'u'], [0.14, 'u']],
  });
}
export const playGnomeBonk = sound('gnomeBonk', (t) => {
  if (playPre('gnomeBonk', t, { jitter: 0.7 })) return;
  gnomeBonkBody(t);
});
recipe('gnomeBonk', 11, 0.35, 3, gnomeBonkBody, { drive: 0.8 });

// ---------------------------------------------------------------- UI

// Skill tree slides in: airy swoosh + paper flap + gentle chime.
export const playTreeOpen = sound('treeOpen', (t) => {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(350, t);
  f.frequency.exponentialRampToValueAtTime(2800, t + 0.22);
  const g = ctx.createGain();
  g.gain.value = EPS;
  g.gain.setValueAtTime(EPS, t);
  g.gain.exponentialRampToValueAtTime(0.09, t + 0.16);
  g.gain.exponentialRampToValueAtTime(EPS, t + 0.3);
  src.connect(f); f.connect(g);
  const nodes = [f, g, ...tail(g, -0.2)];
  src.start(t, Math.random() * 0.5); src.stop(t + 0.32);
  noteEnd(t + 0.32);
  track(src, nodes);
  wood(t + 0.2, 520, 0.12, 0.1);
  chime(t + 0.22, mtof(79), 0.08, 0.08);
  chime(t + 0.29, mtof(86), 0.3, 0.08, { rev: 0.25 });
  sparkle(t + 0.28, 3, 0.2, 0.018);
});

// ================================================================ v4: skeleton family

// Bone Knight loses its helmet / shield: a metallic "BONK", a cartoon pitch drop,
// and the helmet bouncing away twice.
function knightClangBody(t) {
  const f = rand(520, 640);
  const side = Math.random() < 0.5 ? -1 : 1;
  noise({ t, attack: 0.0004, dur: 0.01, gain: 0.26, type: 'bandpass', freq: 3000, Q: 1.2 });
  thump({ t, f0: 270, f1: 115, glide: 0.035, dur: 0.08, gain: 0.22, drive: 1.8 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.1, f0: 1000, f1: 620, glide: 0.06, gain: 0.11 });
  metal(t, f, 0.1, rand(-0.1, 0.1), 0.6);
  // Bounces.
  metal(t + rand(0.17, 0.2), f * 1.04, 0.045, 0.35 * side, 0.3);
  rock(t + 0.18, 900, 0.05, 0.35 * side);
  metal(t + rand(0.28, 0.31), f * 1.05, 0.022, 0.5 * side, 0.22);
}
export const playKnightClang = sound('knightClang', (t) => {
  if (playPre('knightClang', t, { jitter: 0.8 })) return;
  knightClangBody(t);
}, 1.25, 1);
recipe('knightClang', 3.2, 0.75, 3, knightClangBody, { drive: 0.7, room: 0.08 });

// Big Bones footstep: a heavy, short thud with a plastic knock (called every step: soft).
function bigStepBody(t) {
  thump({ t, f0: rand(95, 112), f1: 38, glide: 0.07, dur: 0.17, gain: 0.3, drive: 1.6 });
  noise({ t, attack: 0.002, dur: 0.06, gain: 0.11, type: 'lowpass', freq: 650, freqEnd: 150, Q: 0.8 });
  boneClack(t + 0.002, rand(1300, 1700), 0.16, rand(-0.1, 0.1), rand(380, 460));
  grains(t + 0.01, 4, 0.1, 0.045, 500, 1600, { width: 0.4 });
}
export const playBigStep = sound('bigStep', (t) => {
  if (playPre('bigStep', t, { jitter: 1.2 })) return;
  bigStepBody(t);
}, 0.55, 0);
recipe('bigStep', 3.4, 0.32, 4, bigStepBody, { drive: 0.9, room: 0.05, sr: 22050 });

// Big Bones / boss collapses: a huge bone-pile crash with a deep ground hit,
// a long cascade of big and small bones and a rocking skull at the end.
function bigFallBody(t) {
  thump({ t: t + 0.03, f0: 110, f1: 30, glide: 0.25, dur: 0.55, gain: 0.5, drive: 2 });
  noise({ t: t + 0.03, attack: 0.003, dur: 0.35, gain: 0.26, type: 'lowpass', freq: 900, freqEnd: 80, Q: 0.9, rev: 0.25 });
  noise({ t: t + 0.08, attack: 0.08, dur: 0.6, gain: 0.04, type: 'bandpass', freq: 1500, freqEnd: 600, Q: 0.7 });
  boneClack(t, rand(2200, 2600), 0.8, 0, rand(600, 700));
  noise({ t, attack: 0.0003, dur: 0.01, gain: 0.2, type: 'bandpass', freq: 4000, Q: 0.9 });
  const N = 26;
  const span = 0.85;
  const gaps = [];
  for (let i = 0; i < N; i++) gaps.push((1 - 0.7 * Math.sin((Math.PI * i) / (N - 1))) * rand(0.5, 1.5));
  const total = gaps.reduce((a, b) => a + b, 0);
  let at = t + 0.03;
  for (let i = 0; i < N; i++) {
    at += (gaps[i] / total) * span;
    const u = i / (N - 1);
    const big = Math.random() < 0.3;
    const freq = clamp(lerp(2600, 900, u) * rand(0.75, 1.25) * (big ? 0.6 : 1), 600, 3200);
    const g = 0.42 * (1 - 0.5 * u) * rand(0.7, 1.1) * (big ? 1.2 : 1);
    const pan = rand(-0.8, 0.8);
    boneClack(at, freq, g, pan, lerp(800, 360, u) * rand(0.8, 1.2) * (big ? 0.7 : 1));
    if (Math.random() < 0.35) boneClack(at + rand(0.006, 0.016), freq * rand(1.1, 1.4), g * 0.35, pan);
  }
  // Big bones landing.
  thump({ t: t + 0.27, f0: 160, f1: 62, glide: 0.08, dur: 0.12, gain: 0.22, drive: 1.5 });
  thump({ t: t + 0.55, f0: 150, f1: 58, glide: 0.08, dur: 0.12, gain: 0.18, drive: 1.5 });
  // The big skull rocks to a stop: tok... tok.. tok.tok
  let s = at + 0.06;
  [0.11, 0.08, 0.055, 0.04].forEach((gp, i) => { boneClack(s, 1050 - i * 60, 0.36 * (1 - i * 0.22), 0.1, 400 - i * 12); s += gp; });
}
export const playBigFall = sound('bigFall', (t) => {
  duckMusic(0.5, 1.2);
  if (playPre('bigFall', t, { jitter: 0.6 })) return;
  bigFallBody(t);
}, 1, 2);
recipe('bigFall', 6.8, 1.7, 2, bigFallBody, { drive: 0.9, room: 0.11, sr: 22050 });

// Boneling: a tiny squeaky "eep!" with a high, fast little rattle.
function bonelingSqueakBody(t) {
  const f = rand(900, 1150);
  voice({
    t, dur: 0.13, gain: 0.2, type: 'triangle', attack: 0.006, shift: 1.6,
    pitch: [[0, f], [0.035, f * 1.4], [0.13, f * 1.1]], vowels: [[0, 'i'], [0.08, 'i'], [0.13, 'e']], vib: { rate: 26, depth: f * 0.03 },
  });
  tone({ type: 'sine', t, attack: 0.004, dur: 0.1, pts: [[0, f], [0.035, f * 1.4], [0.1, f * 1.1]], gain: 0.08 });
  tone({ type: 'sine', t, attack: 0.004, dur: 0.08, pts: [[0, f * 2], [0.035, f * 2.7], [0.08, f * 2.2]], gain: 0.025 });
  for (let i = 0; i < 4; i++) boneClack(t + 0.03 + i * rand(0.02, 0.028), rand(2800, 3400), 0.22 * (1 - i / 6), rand(-0.3, 0.3), rand(1200, 1500));
}
export const playBonelingSqueak = sound('bonelingSqueak', (t) => {
  if (playPre('bonelingSqueak', t, { jitter: 1.5 })) return;
  bonelingSqueakBody(t);
}, 1, 1);
recipe('bonelingSqueak', 3.6, 0.28, 4, bonelingSqueakBody, { drive: 0.6, room: 0.06 });

// Skull Mage charging a spell: a rising, swirling magic shimmer that ends in a ping.
function mageCastBody(t) {
  sweep({ t, dur: 0.7, type: 'bandpass', Q: 3, fpts: [[0, 600], [0.6, 3800], [0.7, 4500]], gpts: [[0.4, 0.035], [0.62, 0.06], [0.7, 0]], rev: 0.3 });
  [0, 4, 7, 11, 14].forEach((s, i) => tone({
    type: 'sine', t: t + i * 0.1, attack: 0.05, dur: 0.42, f0: mtof(69 + s), f1: mtof(69 + s) * 1.015, gain: 0.03,
    vibrato: { rate: 7, depth: 6 }, pan: lerp(-0.4, 0.4, i / 4), rev: 0.35,
  }));
  tone({ type: 'triangle', t, attack: 0.35, dur: 0.4, f0: 800, f1: 2200, glide: 0.7, gain: 0.025, vibrato: { rate: 14, depth: 40 }, rev: 0.3 });
  ding(t + 0.62, mtof(88), 0.3, 0.05, { rev: 0.3 });
  sparkle(t + 0.2, 6, 0.5, 0.015, 3000, 5500, 0.3);
}
export const playMageCast = sound('mageCast', (t) => {
  if (playPre('mageCast', t, { jitter: 1 })) return;
  mageCastBody(t);
}, 1.6, 1);
recipe('mageCast', 9.5, 1.1, 2, mageCastBody, { drive: 0.4, room: 0.1 });

// Blink / poof: a quick "bwip" down, a puff of smoke and a "bloop" back in.
function teleportBody(t) {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.09, f0: 1900, f1: 260, glide: 0.08, gain: 0.11 });
  tone({ type: 'triangle', t, attack: 0.002, dur: 0.06, f0: 950, f1: 180, glide: 0.06, gain: 0.04 });
  noise({ t: t + 0.02, attack: 0.008, dur: 0.22, gain: 0.14, type: 'bandpass', freq: 1500, freqEnd: 450, Q: 0.9, rev: 0.25 });
  tone({ type: 'sine', t: t + 0.12, attack: 0.002, dur: 0.07, f0: 320, f1: 1400, glide: 0.06, gain: 0.09, rev: 0.2 });
  sparkle(t + 0.1, 4, 0.2, 0.016, 3000, 5500, 0.3);
}
export const playTeleport = sound('teleport', (t) => {
  if (playPre('teleport', t, { jitter: 1 })) return;
  teleportBody(t);
}, 1.4, 1);
recipe('teleport', 9.6, 0.55, 3, teleportBody, { drive: 0.5, room: 0.1 });

// Bone Hound bark: a short cartoon "ruff!" with a clacky jaw.
function barkBody(t) {
  const p = rand(0.9, 1.12);
  noise({ t, attack: 0.002, dur: 0.035, gain: 0.07, type: 'bandpass', freq: 1100, Q: 1 });
  voice({
    t, dur: 0.15, gain: 0.13, type: 'sawtooth', attack: 0.006, shift: 1.25,
    pitch: [[0, 380 * p], [0.03, 560 * p], [0.15, 300 * p]], vowels: [[0, 'a'], [0.06, 'a'], [0.15, 'u']], vib: { rate: 30, depth: 12 },
  });
  boneClack(t + 0.11, rand(1600, 2000), 0.14, rand(-0.2, 0.2), rand(600, 700));
}
export const playBark = sound('bark', (t) => {
  if (playPre('bark', t, { jitter: 1.2 })) return;
  barkBody(t);
}, 1, 1);
recipe('bark', 3.8, 0.3, 4, barkBody, { drive: 0.7, room: 0.07 });

// Bone Hound hurt / scared: a high "yip!" falling away.
function yelpBody(t) {
  const p = rand(0.92, 1.1);
  voice({
    t, dur: 0.24, gain: 0.075, type: 'sawtooth', attack: 0.005, shift: 1.45,
    pitch: [[0, 850 * p], [0.04, 1250 * p], [0.24, 620 * p]], vowels: [[0, 'e'], [0.07, 'a'], [0.22, 'o']], vib: { rate: 16, depth: 30 },
  });
  boneClack(t + 0.01, rand(2400, 2900), 0.12, 0, rand(800, 950));
}
export const playYelp = sound('yelp', (t) => {
  if (playPre('yelp', t, { jitter: 1 })) return;
  yelpBody(t);
}, 1, 1);
recipe('yelp', 4.1, 0.35, 3, yelpBody, { drive: 0.6, room: 0.07 });

// Skeleton King: a regal, booming "HO HO HOOO!" over a royal brass chord (funny, not scary).
export const playKingRoar = sound('kingRoar', (t) => {
  duckMusic(0.55, 1.6);
  thump({ t, f0: 120, f1: 55, glide: 0.05, dur: 0.55, gain: 0.38, drive: 1.6 });
  noise({ t, attack: 0.002, dur: 0.3, gain: 0.08, type: 'lowpass', freq: 400, freqEnd: 90, Q: 0.8, rev: 0.3 });
  // Royal chord: C major, low brass.
  [48, 55, 60, 64].forEach((m, i) => brass(t + 0.05, mtof(m), 1.1, 0.05, { attack: 0.04, rev: 0.3, pan: (i - 1.5) * 0.2, bright: 5 }));
  // The laugh: three "ho"s and a long "hooo".
  const P = rand(0.95, 1.05);
  [[0.14, 150], [0.34, 142], [0.54, 134]].forEach(([d, f]) => {
    voice({ t: t + d, dur: 0.17, gain: 0.3, type: 'sawtooth', shift: 0.88, attack: 0.01, pitch: [[0, f * 1.08 * P], [0.04, f * 1.15 * P], [0.17, f * 0.95 * P]], vowels: [[0, 'o'], [0.17, 'o']], vib: { rate: 6, depth: 3 }, rev: 0.3 });
    voice({ t: t + d, dur: 0.16, gain: 0.07, type: 'square', shift: 0.85, attack: 0.01, pitch: [[0, f * 0.54 * P], [0.16, f * 0.48 * P]], vowels: [[0, 'o'], [0.16, 'u']] });
  });
  voice({ t: t + 0.76, dur: 0.6, gain: 0.3, type: 'sawtooth', shift: 0.88, attack: 0.02, pitch: [[0, 170 * P], [0.1, 185 * P], [0.6, 120 * P]], vowels: [[0, 'o'], [0.3, 'o'], [0.6, 'u']], vib: { rate: 6, depth: 5 }, rev: 0.35 });
  kick(t + 0.76, 0.3, null, 110);
  crash(t + 0.76, 0.04, 0.8);
}, 1, 2);

// Magic summoning swell: a rising shimmering chord that lands with a boom and a "shing".
export const playSummon = sound('summon', (t) => {
  duckMusic(0.4, 1.4);
  [50, 57, 62, 64, 69].forEach((m) => tone({
    type: 'sawtooth', t, attack: 0.9, dur: 0.5, f0: mtof(m), detune: rand(-8, 8), gain: 0.022,
    filter: { type: 'lowpass', Q: 2, pts: [[0, 300], [0.9, 2600], [1.4, 800]] }, rev: 0.35,
  }));
  sweep({ t, dur: 1.0, type: 'bandpass', Q: 2, fpts: [[0, 300], [0.95, 3500]], gpts: [[0.85, 0.07], [1.0, 0]], rev: 0.35 });
  tone({ type: 'sine', t, attack: 0.8, dur: 0.25, f0: 300, f1: 1200, glide: 1.0, gain: 0.035, vibrato: { rate: 9, depth: 25 } });
  const st = t + 0.95;
  thump({ t: st, f0: 140, f1: 45, glide: 0.08, dur: 0.35, gain: 0.3, drive: 1.6 });
  noise({ t: st, attack: 0.002, dur: 0.35, gain: 0.05, type: 'bandpass', freq: 5000, Q: 0.6, rev: 0.3 });
  ding(st, mtof(81), 0.5, 0.07, { rev: 0.35 });
  ding(st, mtof(88), 0.5, 0.05, { rev: 0.35 });
  grains(st, 10, 0.3, 0.06, 500, 2000, { width: 0.6 });
  sparkle(st, 8, 0.4, 0.016, 3000, 5500, 0.35);
}, 1, 1);

// ================================================================ v4: new critters

// Jack Roller pumpkin cracked: a hollow gourd "thock" with a splintery crack.
function pumpkinCrackBody(t) {
  modal(t, rand(170, 210), [[1, 1, 0.12], [1.62, 0.5, 0.08], [2.4, 0.3, 0.05], [3.3, 0.15, 0.03]], { gain: 0.2 });
  thump({ t, f0: 220, f1: 90, glide: 0.04, dur: 0.09, gain: 0.24, drive: 1.6 });
  noise({ t, attack: 0.0003, dur: 0.01, gain: 0.28, type: 'bandpass', freq: 2600, Q: 1.5 });
  grains(t + 0.005, 8, 0.07, 0.14, 1200, 3600, { dmin: 0.003, dmax: 0.01, width: 0.4 });
  tone({ type: 'sawtooth', t: t + 0.01, attack: 0.005, dur: 0.08, f0: 140, f1: 90, glide: 0.08, gain: 0.05, filter: { type: 'bandpass', Q: 5, pts: [[0, 1200], [0.08, 600]] } });
}
export const playPumpkinCrack = sound('pumpkinCrack', (t) => {
  if (playPre('pumpkinCrack', t, { jitter: 1 })) return;
  pumpkinCrackBody(t);
}, 1, 1);
recipe('pumpkinCrack', 4.2, 0.4, 3, pumpkinCrackBody, { drive: 0.8, room: 0.07 });

// Pumpkin squashed: a juicy, wet splat with a rubbery blorp and flying seeds.
function pumpkinSplatBody(t) {
  thump({ t, f0: 200, f1: 58, glide: 0.06, dur: 0.15, gain: 0.34, drive: 1.8 });
  noise({ t, attack: 0.002, dur: 0.16, gain: 0.3, type: 'bandpass', freq: 2300, freqEnd: 300, Q: 1.6 });
  noise({ t, attack: 0.001, dur: 0.1, gain: 0.18, type: 'lowpass', freq: 1400, freqEnd: 200, Q: 2.5 });
  tone({ type: 'sine', t: t + 0.005, attack: 0.004, dur: 0.16, pts: [[0, 160], [0.035, 330], [0.16, 110]], gain: 0.24, vibrato: { rate: 24, depth: 18 } });
  noise({ t, attack: 0.0003, dur: 0.008, gain: 0.22, type: 'bandpass', freq: 3000, Q: 1.4 });
  modal(t, rand(180, 220), [[1, 1, 0.08], [1.62, 0.4, 0.05]], { gain: 0.12 });
  for (let i = 0; i < 7; i++) blup(t + rand(0.05, 0.3), rand(500, 1100), rand(0.035, 0.07), { up: rand(1.4, 2), dur: rand(0.03, 0.05), pan: rand(-0.6, 0.6) });
  grains(t + 0.08, 6, 0.25, 0.05, 600, 1800, { width: 0.6, dmin: 0.01, dmax: 0.03 });
}
export const playPumpkinSplat = sound('pumpkinSplat', (t) => {
  if (playPre('pumpkinSplat', t, { jitter: 1 })) return;
  pumpkinSplatBody(t);
}, 1, 2);
recipe('pumpkinSplat', 4.3, 0.55, 3, pumpkinSplatBody, { drive: 1, room: 0.08 });

// Pumpkin rolling: a short bumpy rumble with hollow knocks and grass rustle.
function rollBody(t) {
  const d = 0.6;
  const gp = [[0.03, 0.08]];
  for (let k = 1; k < 12; k++) gp.push([0.03 + (k * (d - 0.06)) / 12, rand(0.05, 0.13)]);
  gp.push([d, 0]);
  sweep({ t, dur: d, type: 'lowpass', Q: 1.2, fpts: [[0, 380], [d, 260]], gpts: gp.map(([a, b]) => [a, b * 2.6]) });
  sweep({ t, dur: d, type: 'bandpass', Q: 1.5, fpts: [[0, 700], [d, 500]], gpts: gp.map(([a, b]) => [a, b * 0.5]) });
  for (let k = 0; k < 5; k++) modal(t + 0.04 + k * rand(0.09, 0.12), rand(160, 200), [[1, 1, 0.06], [1.62, 0.4, 0.04], [2.4, 0.2, 0.03]], { gain: rand(0.14, 0.22), pan: lerp(-0.3, 0.3, k / 4) });
  grains(t, 8, d, 0.06, 2500, 5500, { width: 0.3, fade: 0.2 });
}
export const playRoll = sound('roll', (t) => {
  if (playPre('roll', t, { jitter: 1.2 })) return;
  rollBody(t);
}, 0.9, 0);
recipe('roll', 4.4, 0.68, 3, rollBody, { drive: 0.8, room: 0.05, sr: 22050 });

// Gloop slime squashed: a wet, wobbly "blorp". size 0.5..2 (bigger = lower, heavier).
function slimeSquelchBody(t, s) {
  const base = rand(190, 230) / Math.sqrt(s);
  tone({ type: 'sine', t, attack: 0.006, dur: 0.2, pts: [[0, base * 0.7], [0.04, base * 1.7], [0.2, base * 0.5]], gain: 0.32, vibrato: { rate: rand(18, 24), depth: base * 0.12 } });
  tone({ type: 'sawtooth', t, attack: 0.005, dur: 0.17, f0: base * 0.5, f1: base * 0.38, glide: 0.17, gain: 0.08, filter: { type: 'lowpass', Q: 8, pts: [[0, 300], [0.04, 1300], [0.17, 240]] } });
  noise({ t, attack: 0.003, dur: 0.11, gain: 0.15, type: 'bandpass', freq: rand(1800, 2300), freqEnd: 350, Q: 4 });
  noise({ t, attack: 0.002, dur: 0.08, gain: 0.13, type: 'lowpass', freq: 1200, freqEnd: 200, Q: 2 });
  for (let i = 0; i < 3; i++) blup(t + rand(0.06, 0.18), rand(380, 700) / Math.sqrt(s), rand(0.04, 0.07), { up: rand(1.5, 2), dur: rand(0.035, 0.055), pan: rand(-0.5, 0.5) });
  if (s >= 1.2) thump({ t, f0: 150, f1: 55, glide: 0.06, dur: 0.14, gain: 0.25 * (s - 0.8), drive: 1.5 });
}
export const playSlimeSquelch = sound('slimeSquelch', (t, size = 1) => {
  const s = clamp(num(size, 1), 0.5, 2);
  const big = s >= 1.2, base = big ? 1.6 : 0.8;
  if (playPre(big ? 'slimeL' : 'slimeS', t, { rate: clamp(Math.sqrt(base / s), 0.8, 1.3), jitter: 1 })) return;
  slimeSquelchBody(t, s);
}, 1, 2);
recipe('slimeS', 4.5, 0.4, 3, (t) => slimeSquelchBody(t, 0.8), { drive: 1, room: 0.07 });
recipe('slimeL', 4.6, 0.42, 3, (t) => slimeSquelchBody(t, 1.6), { drive: 1, room: 0.07 });

// Slime splits in two: a rubbery stretch, a wet "schlup" and two blorps flying apart.
function slimeSplitBody(t) {
  tone({ type: 'sawtooth', t, attack: 0.01, dur: 0.14, f0: 120, f1: 220, glide: 0.14, gain: 0.07, filter: { type: 'lowpass', Q: 8, pts: [[0, 400], [0.14, 1600]] } });
  tone({ type: 'sine', t, attack: 0.01, dur: 0.13, f0: 140, f1: 260, glide: 0.13, gain: 0.12 });
  noise({ t: t + 0.13, attack: 0.002, dur: 0.07, gain: 0.16, type: 'bandpass', freq: 1800, freqEnd: 500, Q: 2 });
  for (let i = 0; i < 2; i++) {
    const at = t + 0.13 + i * 0.05, b = 220 + i * 60;
    tone({ type: 'sine', t: at, attack: 0.003, dur: 0.14, pts: [[0, b], [0.035, b * 2.3], [0.14, b * 1.3]], gain: 0.17, pan: i ? 0.5 : -0.5, vibrato: { rate: 22, depth: 20 } });
  }
}
export const playSlimeSplit = sound('slimeSplit', (t) => {
  if (playPre('slimeSplit', t, { jitter: 1 })) return;
  slimeSplitBody(t);
}, 1, 1);
recipe('slimeSplit', 4.7, 0.45, 2, slimeSplitBody, { drive: 0.8, room: 0.07 });

// Grabby Hand pushes out of the ground: dirt burst, crumbs and wiggling finger bones.
function handEmergeBody(t) {
  thump({ t, f0: 120, f1: 50, glide: 0.06, dur: 0.14, gain: 0.2, drive: 1.5 });
  noise({ t, attack: 0.003, dur: 0.12, gain: 0.16, type: 'bandpass', freq: 900, freqEnd: 350, Q: 0.9 });
  grains(t + 0.01, 12, 0.3, 0.09, 500, 2200, { width: 0.6 });
  for (let i = 0; i < 5; i++) boneClack(t + 0.1 + i * rand(0.03, 0.045), rand(2400, 3100), 0.11, rand(-0.3, 0.3), rand(900, 1200));
  tone({ type: 'triangle', t: t + 0.05, attack: 0.03, dur: 0.25, f0: 300, f1: 520, glide: 0.25, gain: 0.04, vibrato: { rate: 12, depth: 10 } });
}
export const playHandEmerge = sound('handEmerge', (t) => {
  if (playPre('handEmerge', t, { jitter: 1 })) return;
  handEmergeBody(t);
}, 1, 1);
recipe('handEmerge', 5.2, 0.55, 2, handEmergeBody, { drive: 0.7, room: 0.07 });

// Grabby Hand snatches something: a quick swish, fingers clacking shut, and a "yoink!"
function handGrabBody(t) {
  sweep({ t, dur: 0.1, type: 'bandpass', Q: 1.4, fpts: [[0, 800], [0.08, 3000], [0.1, 2000]], gpts: [[0.06, 0.1], [0.1, 0]] });
  boneClack(t + 0.06, rand(2000, 2400), 0.38, 0, rand(700, 800));
  boneClack(t + 0.075, rand(2600, 3000), 0.18, 0.2, rand(900, 1000));
  thump({ t: t + 0.06, f0: 200, f1: 90, glide: 0.04, dur: 0.06, gain: 0.14, drive: 1.5 });
  tone({ type: 'sine', t: t + 0.09, attack: 0.008, dur: 0.22, pts: [[0, 380], [0.14, 1450], [0.22, 1320]], gain: 0.11, vibrato: { rate: 9, depth: 18 } });
  tone({ type: 'triangle', t: t + 0.09, attack: 0.008, dur: 0.18, pts: [[0, 760], [0.14, 2900], [0.18, 2640]], gain: 0.018 });
}
export const playHandGrab = sound('handGrab', (t) => {
  if (playPre('handGrab', t, { jitter: 0.8 })) return;
  handGrabBody(t);
}, 1, 1);
recipe('handGrab', 5.3, 0.45, 3, handGrabBody, { drive: 0.6, room: 0.07 });

// Mimic chest chomps: a wooden lid slam, teeth clack, hinge ting and a growly "nom".
function mimicChompBody(t) {
  wood(t, rand(220, 260), 0.42);
  thump({ t, f0: 170, f1: 70, glide: 0.04, dur: 0.1, gain: 0.24, drive: 1.6 });
  boneClack(t + 0.003, rand(2200, 2600), 0.24, 0, rand(800, 900));
  metal(t + 0.004, rand(1300, 1500), 0.02, 0, 0.25);
  voice({
    t: t + 0.03, dur: 0.16, gain: 0.11, type: 'sawtooth', shift: 1.0, attack: 0.01,
    pitch: [[0, 180], [0.05, 220], [0.16, 150]], vowels: [[0, 'uh'], [0.08, 'o'], [0.16, 'u']], vib: { rate: 28, depth: 10 },
  });
}
export const playMimicChomp = sound('mimicChomp', (t) => {
  if (playPre('mimicChomp', t, { jitter: 1 })) return;
  mimicChompBody(t);
}, 1, 1);
recipe('mimicChomp', 5.4, 0.42, 3, mimicChompBody, { drive: 0.8, room: 0.07 });

// Mimic bursts: a wooden "krak-BOOM" and a fountain of coins raining back down.
function mimicBurstBody(t) {
  thump({ t, f0: 140, f1: 40, glide: 0.12, dur: 0.38, gain: 0.42, drive: 2 });
  noise({ t, attack: 0.0005, dur: 0.02, gain: 0.26, type: 'bandpass', freq: 2200, Q: 1 });
  wood(t, 300, 0.3);
  grains(t, 14, 0.25, 0.12, 800, 3000, { width: 0.6 });
  noise({ t, attack: 0.003, dur: 0.28, gain: 0.14, type: 'lowpass', freq: 1800, freqEnd: 200, Q: 0.8, rev: 0.2 });
  ding(t + 0.05, mtof(84), 0.4, 0.08, { rev: 0.25 });
  ding(t + 0.05, mtof(91), 0.4, 0.06, { rev: 0.25 });
  const sc = [84, 86, 88, 91, 93, 96];
  for (let i = 0; i < 22; i++) {
    const u = i / 21;
    coinPing(t + 0.08 + Math.pow(u, 1.3) * 1.0 + rand(0, 0.03), mtof(pick(sc)), 0.05 * (1 - 0.5 * u), rand(-0.8, 0.8));
  }
  for (let i = 0; i < 8; i++) rock(t + rand(0.5, 1.2), rand(1800, 2600), 0.03, rand(-0.7, 0.7));
  sparkle(t + 0.1, 8, 0.8, 0.015, 3000, 5500, 0.3);
}
export const playMimicBurst = sound('mimicBurst', (t) => {
  duckMusic(0.45, 1.0);
  if (playPre('mimicBurst', t, { jitter: 0.5 })) return;
  mimicBurstBody(t);
}, 1, 2);
recipe('mimicBurst', 7.5, 1.5, 2, mimicBurstBody, { drive: 0.8, room: 0.1 });

// ================================================================ v4: power-ups

// A power-up appeared somewhere: a quick harp-like glissando into a bright bell.
export const playPowerSpawn = sound('powerSpawn', (t) => {
  [79, 84, 86, 88, 91, 96].forEach((m, i) => tone({ type: 'sine', t: t + i * 0.035, attack: 0.002, dur: 0.3, f0: mtof(m), gain: 0.04, pan: lerp(-0.5, 0.5, i / 5), rev: 0.25 }));
  ding(t + 0.21, mtof(96), 0.5, 0.055, { rev: 0.35 });
  ding(t + 0.21, mtof(84), 0.4, 0.04, { rev: 0.35 });
  sweep({ t, dur: 0.6, type: 'bandpass', Q: 0.8, fpts: [[0, 3500], [0.6, 5500]], gpts: [[0.2, 0.025], [0.6, 0]], rev: 0.3 });
  sparkle(t + 0.1, 6, 0.4, 0.015, 3500, 5800, 0.35);
}, 1, 1);

// ================================================================ v5: soap-bubble power-ups
//
// Power-ups are soap bubbles lying on the field, each with an item inside. Stomping one
// is the hero moment of the game, so its pop is built like a jackpot in two layers:
//  head (the punch, ~150 ms, same for every kind):
//    1. a tiny rubbery squish: the membrane stretching under the sole (creaky rising
//       squeak, cut off right at the burst, ~30 ms);
//    2. the PLOP: a tight click, a pitched pop sweeping down fast, a wet resonant
//       cavity "lp", an air puff and a juicy rebound "blup";
//    3. a soft saturated sub thump for weight;
//    4. a patter of water droplets flying off (rising blips, wide stereo);
//  flourish (kind-flavoured, starts on the burst): a sparkle shower tuned to the chord
//  and a quick rising "ta-da-DING" that resolves on a ringing major chord.
// Both layers are pre-rendered (head: 4 variations; flourish: 3 per kind, plus a set a
// fifth higher for long streaks), so a pop costs two buffer sources.
// The streak (0..5, several pops in a row) climbs the major pentatonic: the flourish is
// transposed (never more than 5 semitones of buffer pitch shift), the head lifts a little.

const POWER_KINDS = ['heart', 'magnet', 'freeze', 'mega', 'bomb', 'clock', 'double', 'zap'];
const BUB_STEPS = [0, 2, 4, 7, 9, 12];   // semitones per streak step (major pentatonic)
const BUB_BURST = 0.03;                  // the membrane bursts this long after the call
const BUB_FX_AT = 0.04;                  // flourish layer start (just after the burst)

function bubbleHeadBody(t, p = 1) {
  const B = t + BUB_BURST;
  const pan = rand(-0.06, 0.06);
  // 1. Squish: creaky rubbery stretch rising in pitch, snapping off at the burst.
  tone({
    type: 'triangle', t, pts: [[0, 150 * p], [BUB_BURST, 340 * p]], gpts: [[0.02, 0.045], [BUB_BURST - 0.001, 0.07], [BUB_BURST + 0.0025, 0]],
    vibrato: { rate: 70, depth: 16 * p }, filter: { type: 'lowpass', freq: 1500, Q: 2 }, pan,
  });
  sweep({ t, dur: BUB_BURST + 0.003, type: 'bandpass', Q: 7, fpts: [[0, 650 * p], [BUB_BURST, 1500 * p]], gpts: [[0.02, 0.022], [BUB_BURST, 0.04], [BUB_BURST + 0.003, 0]], pan });
  // 2. PLOP: click, a pitched pop sweeping down fast, the wet cavity "lp", an air puff.
  noise({ t: B, attack: 0.0002, dur: 0.005, gain: 0.42, type: 'bandpass', freq: 3200 * p, Q: 0.8, pan });
  noise({ t: B, attack: 0.0002, dur: 0.0018, gain: 0.08, type: 'highpass', freq: 5000, Q: 0.7, pan });
  tone({ type: 'sine', t: B, attack: 0.0008, dur: 0.09, f0: 1700 * p, f1: 420 * p, glide: 0.04, gain: 0.36, pan });
  tone({ type: 'triangle', t: B, attack: 0.0008, dur: 0.05, f0: 1000 * p, f1: 260 * p, glide: 0.035, gain: 0.13, pan, filter: { type: 'lowpass', freq: 2600, Q: 0.7 } });
  noise({ t: B, attack: 0.001, dur: 0.06, gain: 0.24, type: 'bandpass', freq: 3200 * p, freqEnd: 800 * p, Q: 4, pan });
  noise({ t: B, attack: 0.001, dur: 0.035, gain: 0.1, type: 'lowpass', freq: 3000, freqEnd: 500, Q: 0.8 });
  // The wet mass of the bubble: a round "bloop" body under the pop.
  tone({ type: 'sine', t: B + 0.003, attack: 0.003, dur: 0.12, f0: 560 * p, f1: 250 * p, glide: 0.07, gain: 0.2, pan });
  tone({ type: 'triangle', t: B + 0.003, attack: 0.003, dur: 0.08, f0: 560 * p, f1: 250 * p, glide: 0.07, gain: 0.06, pan, filter: { type: 'lowpass', freq: 1200, Q: 1 } });
  // The juicy rebound: a wet "blup" ringing up, with a little resonant body.
  const bf = rand(380, 440) * p;
  tone({ type: 'sine', t: B + 0.024, attack: 0.002, dur: 0.08, f0: bf, f1: bf * 2.4, glide: 0.05, gain: 0.26, pan: -pan });
  tone({ type: 'triangle', t: B + 0.024, attack: 0.002, dur: 0.05, f0: bf * 2, f1: bf * 4.4, glide: 0.05, gain: 0.03, pan: -pan });
  modal(B + 0.024, bf * 2, [[1, 1, 0.1], [1.5, 0.3, 0.05], [2.4, 0.15, 0.03]], { gain: 0.07, pan: -pan });
  // 3. Sub thump: weight under the pop.
  thump({ t: B, f0: 170, f1: 55, glide: 0.06, dur: 0.26, gain: 0.3, drive: 1.8 });
  tone({ type: 'sine', t: B + 0.004, attack: 0.006, dur: 0.14, f0: 95, f1: 50, glide: 0.1, gain: 0.1 });
  // 4. Droplets flying off and pattering down, smaller and higher as they go.
  const n = 7 + ((Math.random() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const u = (i + Math.random() * 0.8) / n;
    const f = rand(900, 2200) * (1 + 0.35 * u);
    tone({
      type: 'sine', t: B + 0.045 + u ** 1.3 * 0.36, attack: 0.0015, dur: rand(0.02, 0.04), f0: f, f1: f * rand(1.5, 2.2), glide: 0.025,
      gain: rand(0.06, 0.1) * (1 - 0.6 * u), pan: rand(-0.75, 0.75), rev: 0.1,
    });
  }
  noise({ t: B + 0.008, attack: 0.004, dur: 0.12, gain: 0.025, type: 'highpass', freq: 5000, Q: 0.7, pan: -0.2 });
}

// Sparkle shower tuned to the C-major pentatonic (kept below ~5.3 kHz).
function bubShower(t, n, span, gain, semi = 0, rev = 0.25) {
  const sc = [91, 93, 96, 98, 100, 103];
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    let m = pick(sc) + semi;
    while (m > 104) m -= 12;
    const f = mtof(m);
    const at = t + span * u ** 1.4 + rand(0, 0.02);
    const g = gain * rand(0.6, 1) * (1 - 0.55 * u);
    const pan = rand(-0.75, 0.75);
    tone({ type: 'sine', t: at, attack: 0.001, dur: rand(0.08, 0.16), f0: f, gain: g, pan, rev });
    tone({ type: 'sine', t: at, attack: 0.001, dur: 0.03, f0: f * 2.76, gain: g * 0.12, pan });
  }
}

// Kind flourishes. t = flourish start, m(x) = note x transposed by the streak, w = timing
// factor (variation). Each: "ta-da" pickups, then the DING chord at about t + 0.12..0.17.
const BUB_FLOURISH = {
  // Warm and sweet: soft bell arpeggio, a cosy pad with vibrato and a gentle heartbeat.
  heart(t, m, w) {
    const g = 0.042 * w;
    [72, 76, 79].forEach((x, i) => ding(t + i * g, m(x), 0.12, 0.13, { pan: lerp(-0.25, 0.1, i / 2), ring: 0.7 }));
    const D = t + 3 * g;
    ding(D, m(84), 1.4, 0.16, { rev: 0.25, ring: 0.9 });
    ding(D, m(88), 1.1, 0.07, { rev: 0.25, pan: 0.2, ring: 0.6 });
    ding(D + 0.07, m(91), 1.1, 0.05, { rev: 0.3, pan: -0.25, ring: 0.6 });
    [60, 64, 67].forEach((x, i) => tone({ type: 'triangle', t: D, attack: 0.05, dur: 0.8, f0: m(x), gain: 0.05, vibrato: { rate: 5.2, depth: 2.5 }, rev: 0.3, pan: (i - 1) * 0.3, filter: { type: 'lowpass', freq: 1800, Q: 0.5 } }));
    tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.6, f0: m(48), gain: 0.13 });
    thump({ t: D, f0: 115, f1: 58, glide: 0.04, dur: 0.1, gain: 0.12, drive: 1.3 });
    thump({ t: D + 0.16, f0: 105, f1: 54, glide: 0.04, dur: 0.12, gain: 0.1, drive: 1.3 });
    bubShower(t, 12, 0.8, 0.045, m.semi);
  },
  // Icy chimes: glassy celesta arpeggio into a crystal DING with a frosty shimmer.
  freeze(t, m, w) {
    const g = 0.042 * w;
    [79, 84, 88].forEach((x, i) => {
      celesta(t + i * g, m(x), 0.09, null, lerp(0.35, -0.1, i / 2));
      glass(t + i * g, m(x - 12), 0.025, lerp(0.35, -0.1, i / 2), 0.6);
    });
    const D = t + 3 * g;
    ding(D, m(84), 1.4, 0.15, { rev: 0.3 });
    glass(D, m(84), 0.05, 0, 1.8);
    glass(D + 0.05, m(91), 0.03, -0.3, 1.3);
    glass(D + 0.1, m(96), 0.02, 0.3, 1);
    [88, 95, 100].forEach((x, i) => tone({ type: 'sine', t: D, attack: 0.06, dur: 0.9, f0: m(x) * 0.995, f1: m(x), glide: 0.15, gain: 0.025, vibrato: { rate: 6.5, depth: 7 }, rev: 0.4, pan: (i - 1) * 0.4 }));
    tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.55, f0: m(48), gain: 0.12 });
    sweep({ t, dur: 0.9, type: 'highpass', Q: 0.7, fpts: [[0, 3200], [0.9, 4800]], gpts: [[0.15, 0.03], [0.9, 0]], rev: 0.35 });
    bubShower(t, 13, 0.85, 0.042, m.semi, 0.35);
  },
  // Rumbly fun: two bouncy toms and low brass "bom-bom", then a fat chord with a rumble.
  bomb(t, m, w) {
    const g = 0.05 * w;
    [[0, 43], [g, 48]].forEach(([d, x]) => {
      tom(t + d, m(x - 12) * 2, 0.26, null);
      brass(t + d, m(x), 0.08, 0.09, { bright: 4 });
    });
    ding(t + 2 * g, m(79), 0.1, 0.12);
    const D = t + 3 * g;
    [48, 55, 60, 64].forEach((x, i) => brass(D, m(x), 0.5, 0.036, { rev: 0.25, pan: (i - 1.5) * 0.18, bright: 5 }));
    tone({ type: 'sine', t: D, attack: 0.003, dur: 0.5, f0: m(36), gain: 0.11 });
    kick(D, 0.16);
    noise({ t: D + 0.02, attack: 0.03, dur: 0.6, gain: 0.07, type: 'lowpass', freq: 260, freqEnd: 70, Q: 1, rev: 0.2 });
    ding(D, m(84), 1.4, 0.15, { rev: 0.25 });
    ding(D + 0.06, m(91), 1.1, 0.06, { rev: 0.25, pan: 0.25 });
    tone({ type: 'sine', t: D + 0.05, attack: 0.004, dur: 0.25, pts: [[0, 220], [0.06, 520], [0.25, 430]], gain: 0.05, vibrato: { rate: 18, depth: 30 } });
    bubShower(t + 0.08, 10, 0.7, 0.04, m.semi);
  },
  // Tick-tock flourish: woodblock ticks accelerating into a clock-bell DING.
  clock(t, m, w) {
    [0, 0.038, 0.07, 0.098].forEach((d, i) => woodblock(t + d * w, i % 2 ? 1300 : 1750, 0.14, null));
    const D = t + 0.125 * w;
    bell(D, m(84), [1, 2, 2.4, 3, 4.2], [0.1, 0.05, 0.035, 0.025, 0.014], [1.3, 0.9, 0.7, 0.5, 0.35], { rev: 0.3 });
    ding(D, m(79), 1.1, 0.11, { rev: 0.25, pan: -0.2 });
    ding(D + 0.07, m(88), 1.1, 0.08, { rev: 0.25, pan: 0.2 });
    ding(D + 0.14, m(91), 1.1, 0.06, { rev: 0.3 });
    tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.6, f0: m(48), gain: 0.12 });
    bubShower(t + 0.08, 10, 0.75, 0.04, m.semi);
  },
  // Coin cascade: a quick rising run of coins into a double "ka-CHING".
  double(t, m, w) {
    [84, 86, 88, 91, 93].forEach((x, i) => coinPing(t + i * 0.024 * w, m(x), 0.1, lerp(-0.5, 0.5, i / 4)));
    const D = t + 0.125 * w;
    noise({ t: D - 0.012, attack: 0.001, dur: 0.02, gain: 0.08, type: 'bandpass', freq: 2600, Q: 1.5 });
    ding(D, m(96), 1.4, 0.14, { rev: 0.25, pan: 0.15 });
    ding(D, m(84), 1.1, 0.09, { rev: 0.25, pan: -0.15 });
    ding(D + 0.1, m(91), 1.1, 0.07, { rev: 0.25 });
    tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.6, f0: m(48), gain: 0.12 });
    const sc = [84, 86, 88, 91, 93, 96];
    for (let i = 0; i < 16; i++) {
      const u = i / 15;
      coinPing(D + 0.05 + u * 0.8 + rand(0, 0.03), m(pick(sc)), 0.055 * (1 - 0.55 * u), Math.sin(u * 9 + w) * 0.7);
    }
  },
  // Whirr-ding: an electric whirr spinning up, a metal clink, then the DING.
  magnet(t, m, w) {
    const W = 0.11 * w;
    tone({ type: 'triangle', t, attack: 0.015, dur: W, f0: 220, f1: 880, glide: W, gain: 0.1, vibrato: { rate: 34, depth: 30 }, filter: { type: 'lowpass', freq: 2600, Q: 1 } });
    tone({ type: 'sine', t, attack: 0.015, dur: W, f0: 660, f1: 2200, glide: W, gain: 0.035, vibrato: { rate: 34, depth: 70 } });
    metal(t + W, 1500, 0.03, -0.25, 0.4);
    const D = t + W + 0.01;
    ding(D, m(84), 1.4, 0.15, { rev: 0.25 });
    ding(D, m(88), 1.1, 0.07, { rev: 0.25, pan: 0.25 });
    ding(D + 0.08, m(91), 1.1, 0.06, { rev: 0.3, pan: -0.25 });
    tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.6, f0: m(48), gain: 0.12 });
    bubShower(t + 0.06, 11, 0.75, 0.04, m.semi);
  },
  // Power-chord whoomp: a filter-opening saw rise into a fat brass power chord.
  mega(t, m, w) {
    const W = 0.11 * w;
    tone({ type: 'sawtooth', t, attack: 0.01, dur: W, pts: [[0, m(36)], [W, m(48)]], gain: 0.09, filter: { type: 'lowpass', Q: 4, pts: [[0, 250], [W, 2600]] } });
    const D = t + W;
    [36, 43, 48, 55, 60].forEach((x, i) => brass(D, m(x), 0.6, 0.04, { rev: 0.25, pan: (i - 2) * 0.15, bright: 6 }));
    thump({ t: D, f0: 140, f1: 46, glide: 0.08, dur: 0.25, gain: 0.14, drive: 1.6 });
    crash(D, 0.035, 0.6);
    ding(D, m(84), 1.4, 0.13, { rev: 0.3 });
    ding(D + 0.06, m(91), 1.1, 0.06, { rev: 0.3, pan: 0.2 });
    bubShower(t + 0.08, 11, 0.75, 0.04, m.semi);
  },
  // v8h: crackly and electric: a buzzing rise, a bright zap chord and a rumble
  zap(t, m, w) {
    tone({ type: 'square', t, attack: 0.005, dur: 0.16, pts: [[0, m(48)], [0.16, m(72)]], gain: 0.05 * w, vibrato: { rate: 55, depth: 30 }, filter: { type: 'lowpass', freq: 3000, Q: 2 } });
    [60, 67, 72, 79].forEach((x, i) => ding(t + 0.12 + i * 0.035, m(x), 0.9, 0.07 * w, { rev: 0.3, pan: (i - 1.5) * 0.2 }));
    thump({ t: t + 0.12, f0: 90, f1: 38, glide: 0.2, dur: 0.5, gain: 0.1 * w, drive: 1.4 });
    bubShower(t + 0.1, 9, 0.6, 0.035, m.semi);
  },
};

// Run fn() with every voice it starts routed through one extra gain stage.
function subMix(g, fn) {
  const prev = curOut;
  const n = ctx.createGain();
  n.gain.value = g;
  n.connect(prev || sfxBus);
  curOut = n;
  try { fn(); } finally { curOut = prev; }
}

const BUB_FX_GAIN = 1.28;
const BUB_HEAD_GAIN = 1.5;
function bubbleFxBody(t, kind, semi = 0, w = 1) {
  const m = (x) => mtof(x + semi);
  m.semi = semi;
  subMix(BUB_FX_GAIN, () => {
    // Shared reward swish rising out of the pop.
    sweep({ t, dur: 0.3, type: 'bandpass', Q: 1.1, fpts: [[0, 1800], [0.25, 4600]], gpts: [[0.06, 0.05], [0.3, 0]], rev: 0.2 });
    (BUB_FLOURISH[kind] || BUB_FLOURISH.heart)(t, m, w);
  });
}

const BUB_HEAD_P = [1, 0.93, 1.07, 1.02];
const BUB_W = [1, 0.92, 1.08];
/** The bubble pop. kind: one of POWER_KINDS; streak 0..5 (pops in a row) climbs the pentatonic. */
export const playBubblePop = sound('bubblePop', (t, kind = 'heart', streak = 0) => {
  const k = POWER_KINDS.includes(kind) ? kind : 'heart';
  const s = clamp(Math.floor(num(streak, 0)), 0, 5);
  const semi = BUB_STEPS[s];
  const hr = 2 ** ((s * 0.7) / 12);
  const lift = 1 + 0.06 * s;                         // a streak also hits a touch harder
  duckMusic(0.4, 0.8);
  if (!playPre('bubHead', t, { jitter: 0.7, rate: hr, gain: BUB_HEAD_GAIN * lift })) subMix(BUB_HEAD_GAIN * lift, () => bubbleHeadBody(t, hr * rand(0.96, 1.04)));
  const hi = s >= 3, base = hi ? 7 : 0;
  const ft = t + BUB_FX_AT;
  if (!playPre('bub_' + k + (hi ? 'Hi' : ''), ft, { jitter: 0, rate: 2 ** ((semi - base) / 12), gain: 1 + 0.02 * s })) subMix(1 + 0.02 * s, () => bubbleFxBody(ft, k, semi, rand(0.95, 1.05)));
  // Long streaks: a few extra sparkles on top.
  if (s >= 2) bubShower(ft + 0.2, s * 2, 0.45, 0.016, semi, 0.3);
}, 1.4, 2);
recipe('bubHead', 0.4, 0.5, 4, (t, i) => bubbleHeadBody(t, BUB_HEAD_P[i % 4]), { drive: 2.0, room: 0.07 });
for (const k of POWER_KINDS) {
  recipe('bub_' + k, 0.5, 1.5, 3, (t, i) => bubbleFxBody(t, k, 0, BUB_W[i % 3]), { drive: 0.6, room: 0.1, sr: 32000 });
  recipe('bub_' + k + 'Hi', 9.5, 1.5, 2, (t, i) => bubbleFxBody(t, k, 7, BUB_W[i % 3]), { drive: 0.6, room: 0.1, sr: 24000 });
}

// A bubble appears (an enemy drops it): a cute round "bloop-bip" with a wobbling skin.
function bubbleSpawnBody(t, p = 1) {
  noise({ t, attack: 0.0005, dur: 0.006, gain: 0.035, type: 'bandpass', freq: 1800, Q: 2 });
  tone({ type: 'sine', t, attack: 0.004, dur: 0.1, pts: [[0, 230 * p], [0.06, 640 * p], [0.1, 700 * p]], gain: 0.2 });
  tone({ type: 'triangle', t, attack: 0.004, dur: 0.06, pts: [[0, 460 * p], [0.06, 1280 * p]], gain: 0.025 });
  tone({ type: 'sine', t: t + 0.075, attack: 0.003, dur: 0.075, f0: 430 * p, f1: 1100 * p, glide: 0.055, gain: 0.12, pan: 0.15 });
  tone({ type: 'sine', t: t + 0.04, attack: 0.02, dur: 0.26, pts: [[0, 330 * p], [0.05, 390 * p], [0.1, 345 * p], [0.15, 375 * p], [0.26, 360 * p]], gain: 0.04 });
  tone({ type: 'sine', t: t + 0.12, attack: 0.002, dur: 0.3, f0: mtof(91), gain: 0.025, rev: 0.3, pan: -0.2 });
  sparkle(t + 0.1, 3, 0.2, 0.012, 3000, 5000, 0.25);
}
export const playBubbleSpawn = sound('bubbleSpawn', (t) => {
  if (playPre('bubbleSpawn', t, { jitter: 1.2 })) return;
  bubbleSpawnBody(t, rand(0.93, 1.07));
}, 1, 1);
recipe('bubbleSpawn', 1.5, 0.5, 3, (t, i) => bubbleSpawnBody(t, [1, 0.92, 1.08][i % 3]), { drive: 0.4, room: 0.1 });

// The foot hovers right above a bubble: a very soft, damped rubbery "boing" (self-throttled).
let lastWobble = -1;
export const playBubbleWobble = sound('bubbleWobble', (t) => {
  if (t >= lastWobble && t - lastWobble < 0.16) return;
  lastWobble = t;
  const f = 205 * rand(0.92, 1.08);
  const pts = [[0, f * 0.85], [0.03, f * 1.25], [0.07, f * 0.92], [0.11, f * 1.12], [0.15, f * 0.97], [0.2, f * 1.05], [0.28, f]];
  tone({ type: 'sine', t, attack: 0.012, dur: 0.27, pts, gain: 0.08 });
  tone({ type: 'sine', t, attack: 0.008, dur: 0.12, pts: pts.map(([d, v]) => [d, v * 2]), gain: 0.015 });
}, 1, 0);

// v8g: a soft rubbery plop each time a falling bubble lands, and the tiny pops of the little soap bubbles
export const playBubbleBounce = sound('bubbleBounce', (t, k = 1) => {
  const f = 170 * rand(0.92, 1.1);
  tone({ type: 'sine', t, attack: 0.004, dur: 0.16, f0: f * 1.9, f1: f * 0.8, glide: 0.09, gain: 0.07 * (0.4 + 0.6 * k) });
  tone({ type: 'triangle', t: t + 0.01, attack: 0.004, dur: 0.1, f0: f * 3.2, f1: f * 2.2, glide: 0.06, gain: 0.018 * k });
}, 1, 0);
export const playBubbleMini = sound('bubbleMini', (t) => {
  const f = rand(1300, 2100);
  tone({ type: 'sine', t, attack: 0.001, dur: 0.05, f0: f, f1: f * 0.55, glide: 0.04, gain: 0.025, pan: rand(-0.4, 0.4) });
}, 0.6, 0);

// ---- power-up effect starts (played ~0.15 s after playBubblePop; the pop is the reward,
// this only says what the power does). bomb: nothing, the explosion has its own sound.
const POWER_FX = {
  // Warm heal shimmer: a soft swelling chord with vibrato and rising twinkles.
  heart(t) {
    [72, 76, 79, 84].forEach((x, i) => tone({ type: 'triangle', t: t + i * 0.03, attack: 0.12, dur: 0.42, f0: mtof(x), gain: 0.032, vibrato: { rate: 5.5, depth: 3 }, rev: 0.35, pan: (i - 1.5) * 0.2, filter: { type: 'lowpass', freq: 2200, Q: 0.5 } }));
    sweep({ t, dur: 0.55, type: 'bandpass', Q: 1.2, fpts: [[0, 1500], [0.55, 4200]], gpts: [[0.25, 0.025], [0.55, 0]], rev: 0.3 });
    [84, 88, 91, 96].forEach((x, i) => tone({ type: 'sine', t: t + 0.08 + i * 0.07, attack: 0.002, dur: 0.2, f0: mtof(x), gain: 0.022, rev: 0.3, pan: lerp(-0.3, 0.3, i / 3) }));
  },
  // Rising magnetic whirr.
  magnet(t) {
    tone({ type: 'triangle', t, gpts: [[0.08, 0.055], [0.38, 0.045], [0.48, 0]], f0: 160, f1: 520, glide: 0.48, vibrato: { rate: 34, depth: 25 }, filter: { type: 'lowpass', freq: 1800, Q: 1 } });
    tone({ type: 'sine', t, gpts: [[0.08, 0.016], [0.38, 0.014], [0.48, 0]], f0: 640, f1: 2080, glide: 0.48, vibrato: { rate: 34, depth: 60 } });
    sweep({ t, dur: 0.48, type: 'bandpass', Q: 3, fpts: [[0, 600], [0.48, 1600]], gpts: [[0.15, 0.025], [0.48, 0]] });
  },
  // Ice crackling over the field.
  freeze(t) {
    grains(t, 18, 0.42, 0.045, 2500, 5200, { curve: 1, fade: 0.4, dmin: 0.002, dmax: 0.006, width: 0.7 });
    glass(t + 0.05, rand(2200, 2700), 0.02, -0.3, 0.6);
    glass(t + 0.17, rand(2900, 3400), 0.016, 0.3, 0.6);
    sweep({ t, dur: 0.5, type: 'highpass', Q: 0.7, fpts: [[0, 2500], [0.5, 4200]], gpts: [[0.08, 0.025], [0.5, 0]], rev: 0.3 });
    thump({ t, f0: 120, f1: 60, glide: 0.05, dur: 0.1, gain: 0.08, drive: 1.3 });
  },
  // Power-up swell: a saw rising and opening up over a growing sub.
  mega(t) {
    tone({ type: 'sawtooth', t, gpts: [[0.3, 0.06], [0.42, 0.05], [0.5, 0]], pts: [[0, 110], [0.45, 330]], filter: { type: 'lowpass', Q: 3, pts: [[0, 300], [0.45, 2600]] } });
    tone({ type: 'sawtooth', t, gpts: [[0.3, 0.035], [0.42, 0.03], [0.5, 0]], pts: [[0, 165], [0.45, 495]], detune: 8, filter: { type: 'lowpass', Q: 2, pts: [[0, 300], [0.45, 2200]] } });
    tone({ type: 'sine', t, gpts: [[0.3, 0.12], [0.45, 0.1], [0.55, 0]], pts: [[0, 55], [0.45, 110]] });
    sweep({ t, dur: 0.5, type: 'bandpass', Q: 1.2, fpts: [[0, 500], [0.45, 3000]], gpts: [[0.35, 0.04], [0.5, 0]] });
  },
  bomb() { /* the explosion has its own sound */ },
  // Time slows: ticks spreading out and dropping, with a slowing "wooow".
  clock(t) {
    let d = 0;
    [0.065, 0.085, 0.11, 0.14, 0.18].forEach((gap, i) => { woodblock(t + d, (i % 2 ? 1200 : 1600) * (1 - i * 0.07), 0.07 * (1 - i * 0.12), null); d += gap; });
    tone({ type: 'triangle', t, attack: 0.03, dur: 0.55, f0: 700, f1: 240, glide: 0.55, gain: 0.04, vibrato: { rate: 6, depth: 10 }, rev: 0.25 });
  },
  // Cha-ching: a register "ka" and two bright coin rings.
  double(t) {
    noise({ t, attack: 0.001, dur: 0.03, gain: 0.08, type: 'bandpass', freq: 1300, Q: 2 });
    tone({ type: 'sine', t, attack: 0.001, dur: 0.05, f0: 320, f1: 170, glide: 0.04, gain: 0.12 });
    coinPing(t + 0.06, mtof(96), 0.07, -0.2);
    coinPing(t + 0.06, mtof(100), 0.05, 0.2);
    noise({ t: t + 0.06, attack: 0.002, dur: 0.06, gain: 0.04, type: 'highpass', freq: 3500, Q: 0.7 });
  },
};
export const playPowerUp = sound('powerUp', (t, kind = 'heart') => {
  const k = POWER_KINDS.includes(kind) ? kind : 'heart';
  POWER_FX[k](t);
}, 1, 1);

// ================================================================ v5: title-screen foot

// Poking the foot: a soft finger "bmp" into rubber + a squeaky-toy reed squeak.
function footBoopBody(t, p = 1) {
  tone({ type: 'sine', t, attack: 0.004, dur: 0.09, f0: 260 * p, f1: 150 * p, glide: 0.07, gain: 0.22 });
  noise({ t, attack: 0.003, dur: 0.04, gain: 0.05, type: 'lowpass', freq: 900, freqEnd: 300, Q: 1 });
  const s = t + 0.018, f = 980 * p;
  const pts = [[0, f * 0.72], [0.035, f * 1.15], [0.1, f], [0.16, f * 0.86]];
  tone({ type: 'sine', t: s, pts, gpts: [[0.015, 0.1], [0.11, 0.08], [0.16, 0]], vibrato: { rate: 36, depth: f * 0.018 } });
  tone({ type: 'triangle', t: s, pts: pts.map(([d, v]) => [d, v * 2]), gpts: [[0.015, 0.018], [0.1, 0.012], [0.15, 0]] });
  sweep({ t: s, dur: 0.16, type: 'bandpass', Q: 5, fpts: pts.map(([d, v]) => [d, v * 2]), gpts: [[0.015, 0.035], [0.1, 0.025], [0.16, 0]] });
}
const BOOP_P = [1, 0.9, 1.12, 1.05];
export const playFootBoop = sound('footBoop', (t) => {
  if (playPre('footBoop', t, { jitter: 1.3 })) return;
  footBoopBody(t, pick(BOOP_P));
}, 1.2, 1);
recipe('footBoop', -1, 0.4, 4, (t, i) => footBoopBody(t, BOOP_P[i % 4]), { drive: 0.4, room: 0.08 });

// Tickling the foot: a giggly run of squeaky-toy chirps over a rubbery wiggle (~0.5 s).
function footTickleBody(t, p = 1) {
  const pat = [1.22, 1.1, 1.16, 1.0, 1.06, 0.92];
  let f = 0;
  pat.forEach((k, i) => {
    const at = t + i * 0.062;
    f = 1050 * p * k;
    const pts = [[0, f * 0.8], [0.022, f * 1.1], [0.048, f * 0.95]];
    tone({ type: 'sine', t: at, pts, gpts: [[0.008, 0.08], [0.036, 0.06], [0.05, 0]] });
    tone({ type: 'triangle', t: at, pts: pts.map(([d, v]) => [d, v * 2]), gpts: [[0.008, 0.012], [0.04, 0]] });
    sweep({ t: at, dur: 0.05, type: 'bandpass', Q: 5, fpts: pts.map(([d, v]) => [d, v * 2]), gpts: [[0.01, 0.02], [0.05, 0]], pan: (i % 2 ? 0.25 : -0.25) });
  });
  // Happy "wheee" squeak to finish.
  const w = t + pat.length * 0.062 + 0.02;
  tone({ type: 'sine', t: w, pts: [[0, f * 0.9], [0.1, f * 1.55]], gpts: [[0.01, 0.08], [0.08, 0.07], [0.12, 0]], vibrato: { rate: 30, depth: f * 0.02 } });
  sweep({ t: w, dur: 0.12, type: 'bandpass', Q: 5, fpts: [[0, f * 1.8], [0.1, f * 3]], gpts: [[0.01, 0.02], [0.12, 0]] });
  // Rubbery wiggle underneath.
  tone({ type: 'sine', t, gpts: [[0.04, 0.08], [0.38, 0.06], [0.52, 0]], pts: [[0, 180 * p], [0.52, 230 * p]], vibrato: { rate: 14, depth: 35 } });
  sparkle(t + 0.15, 3, 0.35, 0.01, 3000, 5000, 0.25);
}
export const playFootTickle = sound('footTickle', (t) => {
  if (playPre('footTickle', t, { jitter: 1 })) return;
  footTickleBody(t, rand(0.94, 1.06));
}, 1.1, 1);
recipe('footTickle', -0.9, 0.75, 3, (t, i) => footTickleBody(t, [1, 0.93, 1.07][i % 3]), { drive: 0.4, room: 0.1 });

// The foot slams down to start the battle: a huge stomp boom + a heroic "GO!" stab.
function battleStartBody(t) {
  // The slam: the heavy stomp, a giant saturated sub boom, a crack and a dust roar.
  stompBody(t, 2);
  thump({ t, f0: 120, f1: 30, glide: 0.22, dur: 0.85, gain: 0.42, drive: 2.6 });
  tone({ type: 'sine', t, attack: 0.003, dur: 0.9, f0: 62, f1: 33, glide: 0.5, gain: 0.16 });
  noise({ t, attack: 0.0003, dur: 0.012, gain: 0.26, type: 'bandpass', freq: 2400, Q: 0.7 });
  noise({ t, attack: 0.004, dur: 0.7, gain: 0.2, type: 'lowpass', freq: 1500, freqEnd: 90, Q: 0.8, rev: 0.3 });
  for (let i = 0; i < 8; i++) rock(t + rand(0.08, 0.6), rand(500, 1300), rand(0.04, 0.08), rand(-0.8, 0.8));
  // "GO!": a brass rip up into a big C-major stab with a choir "HAH!", bells and a crash.
  const st = t + 0.06;
  tone({ type: 'sawtooth', t: st, attack: 0.01, dur: 0.07, pts: [[0, mtof(43)], [0.07, mtof(55)]], gain: 0.05, filter: { type: 'lowpass', Q: 2, pts: [[0, 600], [0.07, 2500]] } });
  const sc = st + 0.07;
  [48, 55, 60, 64, 67, 72].forEach((x, i) => brass(sc, mtof(x), 0.55, 0.042, { rev: 0.3, pan: (i - 2.5) * 0.12, bright: 6, attack: 0.008 }));
  [60, 64, 67, 72].forEach((x, i) => voice({
    t: sc + i * 0.008, dur: 0.6, gain: 0.04, type: 'sawtooth', attack: 0.02, shift: 1.05,
    pitch: [[0, mtof(x) * 0.97], [0.05, mtof(x)], [0.6, mtof(x)]], vowels: [[0, 'a'], [0.6, 'aa']],
    vib: { rate: 5.5, depth: mtof(x) * 0.007 }, rev: 0.4, pan: (i - 1.5) * 0.25,
  }));
  tone({ type: 'triangle', t: sc, attack: 0.004, dur: 0.6, f0: mtof(36), gain: 0.16 });
  kick(sc, 0.3);
  crash(sc, 0.06, 1.0);
  ding(sc, mtof(84), 0.7, 0.09, { rev: 0.3 });
  ding(sc + 0.05, mtof(91), 0.6, 0.05, { rev: 0.3, pan: 0.25 });
  sparkle(sc, 8, 0.8, 0.015, 3000, 5500, 0.35);
}
export const playBattleStart = sound('battleStart', (t) => {
  duckMusic(0.85, 1.4);
  if (playPre('battleStart', t, { jitter: 0.3 })) return;
  battleStartBody(t);
}, 1, 2);
recipe('battleStart', -0.8, 1.7, 2, battleStartBody, { drive: 1.1, room: 0.1, sr: 32000 });

// ================================================================ v5: the treasure hoard

// Coin jingle: n small coins chinking together over span seconds.
function jingle(t, n, span, gain, lo = 2400, hi = 4200, w = 0.5) {
  for (let i = 0; i < n; i++) {
    const at = t + span * (i / Math.max(1, n - 1)) + rand(-0.008, 0.008);
    const f = rand(lo, hi);
    modal(Math.max(t, at), f, [[1, 1, rand(0.05, 0.1)], [2.4, 0.4, 0.04], [3.9, 0.15, 0.025]], { gain: gain * rand(0.6, 1), pan: rand(-w, w) });
  }
}

// A thief snatches loot: a sneaky swipe "yoink" (quick up-bend), coins jingling, a mischievous slide.
function lootGrabBody(t, p = 1) {
  sweep({ t, dur: 0.09, type: 'bandpass', Q: 1.4, fpts: [[0, 900], [0.08, 3200]], gpts: [[0.05, 0.08], [0.09, 0]] });
  tone({ type: 'square', t: t + 0.02, pts: [[0, 330 * p], [0.05, 260 * p], [0.12, 780 * p]], gpts: [[0.01, 0.045], [0.09, 0.04], [0.13, 0]], filter: { type: 'lowpass', freq: 2200, Q: 1 } });
  tone({ type: 'sine', t: t + 0.02, pts: [[0, 330 * p], [0.05, 260 * p], [0.12, 780 * p]], gpts: [[0.01, 0.08], [0.09, 0.07], [0.13, 0]] });
  jingle(t + 0.03, 6, 0.16, 0.05);
  coinPing(t + 0.05, mtof(88) * p, 0.04, 0.2);
  // Mischievous slide away: a sly descending slide-whistle with a wink up at the end.
  tone({ type: 'sine', t: t + 0.16, pts: [[0, 1250 * p], [0.16, 700 * p], [0.22, 900 * p]], gpts: [[0.02, 0.05], [0.18, 0.04], [0.24, 0]], vibrato: { rate: 9, depth: 18 } });
}
export const playLootGrab = sound('lootGrab', (t) => {
  if (playPre('lootGrab', t, { jitter: 1 })) return;
  lootGrabBody(t, rand(0.95, 1.05));
}, 1, 1);
recipe('lootGrab', 3, 0.55, 3, (t, i) => lootGrabBody(t, [1, 0.94, 1.06][i % 3]), { drive: 0.4, room: 0.08 });

// A thief running off: three quick soft tiptoes with a little coin jingle on each step.
export const playLootRun = sound('lootRun', (t) => {
  const p = rand(0.9, 1.1);
  for (let i = 0; i < 3; i++) {
    const at = t + i * 0.085;
    noise({ t: at, attack: 0.001, dur: 0.012, gain: 0.04, type: 'bandpass', freq: 1500 * p, Q: 2.5 });
    tone({ type: 'sine', t: at, attack: 0.001, dur: 0.02, f0: 520 * p * (i % 2 ? 1.12 : 1), f1: 400 * p, glide: 0.02, gain: 0.035 });
    jingle(at + 0.005, 2, 0.02, 0.018, 2800, 4200, 0.3);
  }
}, 1.6, 0);

// You stomped a thief and the loot flies home: coin cascade "cha-CHING" + rising sparkle.
function lootSavedBody(t, w = 1) {
  noise({ t, attack: 0.001, dur: 0.028, gain: 0.09, type: 'bandpass', freq: 1300, Q: 2 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.05, f0: 360, f1: 180, glide: 0.04, gain: 0.14 });
  [79, 84, 88, 91].forEach((x, i) => coinPing(t + 0.03 + i * 0.03 * w, mtof(x), 0.07, lerp(-0.5, 0.5, i / 3)));
  const D = t + 0.15 * w;
  ding(D, mtof(96), 0.5, 0.11, { rev: 0.25, pan: 0.15 });
  ding(D, mtof(88), 0.45, 0.06, { rev: 0.25, pan: -0.15 });
  tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.35, f0: mtof(48), gain: 0.1 });
  thump({ t: D, f0: 130, f1: 60, glide: 0.04, dur: 0.1, gain: 0.12, drive: 1.3 });
  const sc = [84, 86, 88, 91, 93, 96];
  for (let i = 0; i < 10; i++) {
    const u = i / 9;
    coinPing(D + 0.03 + u * 0.45 + rand(0, 0.02), mtof(pick(sc)), 0.04 * (1 - 0.5 * u), Math.sin(u * 8 + w) * 0.7);
  }
  sweep({ t: t + 0.05, dur: 0.55, type: 'bandpass', Q: 1.1, fpts: [[0, 1800], [0.5, 5000]], gpts: [[0.3, 0.03], [0.55, 0]], rev: 0.3 });
  bubShower(D + 0.05, 7, 0.45, 0.024, 0);
}
export const playLootSaved = sound('lootSaved', (t) => {
  duckMusic(0.3, 0.6);
  if (playPre('lootSaved', t, { jitter: 0 })) return;
  lootSavedBody(t, rand(0.95, 1.05));
}, 1.8, 2);
recipe('lootSaved', 1, 1.0, 3, (t, i) => lootSavedBody(t, BUB_W[i % 3]), { drive: 0.5, room: 0.1, sr: 32000 });

// A thief escaped with loot: a sad muted-trumpet "wah-wah-wahhh" + coins falling away.
function lootLostBody(t) {
  [[0, 67, 0.16], [0.2, 66, 0.16], [0.4, 65, 0.5]].forEach(([d, x, len], i) => {
    const f = mtof(x - 12);
    tone({
      type: 'sawtooth', t: t + d, gpts: [[0.03, 0.05], [len * 0.8, 0.04], [len, 0]], pts: [[0, f * 1.02], [len, f * (i === 2 ? 0.9 : 0.98)]],
      vibrato: i === 2 ? { rate: 5.5, depth: 4 } : null,
      filter: { type: 'lowpass', Q: 5, pts: [[0, 500], [len * 0.35, 1300], [len, 450]] },
    });
    tone({ type: 'sine', t: t + d, attack: 0.02, dur: len, f0: f * 0.5, gain: 0.05 });
  });
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    coinPing(t + 0.1 + u * 0.7, mtof(88 - i * 3), 0.035 * (1 - 0.6 * u), lerp(-0.2, 0.7, u));
  }
}
export const playLootLost = sound('lootLost', (t) => {
  if (playPre('lootLost', t, { jitter: 0 })) return;
  lootLostBody(t);
}, 1.3, 1);
recipe('lootLost', 4, 1.15, 2, lootLostBody, { drive: 0.4, room: 0.1, sr: 32000 });

// The foot refuses to stomp on your own treasure: a soft rubbery "nuh-uh" bonk.
export const playNoStomp = sound('noStomp', (t) => {
  tone({ type: 'sine', t, attack: 0.003, dur: 0.07, f0: 300, f1: 200, glide: 0.06, gain: 0.12 });
  noise({ t, attack: 0.001, dur: 0.02, gain: 0.03, type: 'lowpass', freq: 800, Q: 1 });
  tone({ type: 'triangle', t: t + 0.01, gpts: [[0.01, 0.06], [0.07, 0.05], [0.09, 0]], pts: [[0, 330], [0.09, 300]], filter: { type: 'lowpass', freq: 1500, Q: 1 } });
  tone({ type: 'triangle', t: t + 0.12, gpts: [[0.01, 0.06], [0.1, 0.05], [0.13, 0]], pts: [[0, 280], [0.13, 225]], filter: { type: 'lowpass', freq: 1400, Q: 1 } });
}, 1, 1);

// Golden skeleton takes a hit (n = 1, 2; it breaks on the 3rd): a bright metal DING and
// a burst of coins, a step higher each hit.
export const playGoldenHit = sound('goldenHit', (t, n = 1) => {
  const k = clamp(Math.floor(num(n, 1)), 1, 3) - 1;
  const semi = [0, 4, 7][k];
  const f = mtof(84 + semi);
  noise({ t, attack: 0.0003, dur: 0.006, gain: 0.16, type: 'bandpass', freq: 3500, Q: 0.9 });
  thump({ t, f0: 180, f1: 80, glide: 0.04, dur: 0.08, gain: 0.14, drive: 1.4 });
  metal(t, f, 0.045, 0, 0.9);
  ding(t, f, 0.5, 0.1, { rev: 0.25 });
  ding(t + 0.04, f * 1.5, 0.4, 0.04, { rev: 0.25, pan: 0.2 });
  jingle(t + 0.01, 5 + 2 * k, 0.18, 0.05, 2600, 4400, 0.7);
  for (let i = 0; i < 4 + k; i++) coinPing(t + 0.03 + i * 0.045, mtof(pick([84, 88, 91, 96]) + semi), 0.035, rand(-0.6, 0.6));
}, 1.3, 2);

// Ice shatters: a crack, a bright splash of glass shards and tinkles.
function iceShatterBody(t) {
  noise({ t, attack: 0.0003, dur: 0.012, gain: 0.22, type: 'bandpass', freq: 3500, Q: 0.8 });
  noise({ t, attack: 0.001, dur: 0.12, gain: 0.1, type: 'bandpass', freq: 4500, freqEnd: 2500, Q: 0.8 });
  thump({ t, f0: 300, f1: 120, glide: 0.03, dur: 0.06, gain: 0.12, drive: 1.5 });
  for (let i = 0; i < 14; i++) {
    const u = Math.pow(Math.random(), 1.5);
    glass(t + u * 0.35, rand(1800, 4000), rand(0.02, 0.045) * (1 - 0.5 * u), rand(-0.7, 0.7), rand(0.4, 1));
  }
}
export const playIceShatter = sound('iceShatter', (t) => {
  if (playPre('iceShatter', t, { jitter: 1 })) return;
  iceShatterBody(t);
}, 1.5, 1);
recipe('iceShatter', 5.6, 0.7, 3, iceShatterBody, { drive: 0.6, room: 0.08 });

// Freeze: ice crackling over everything with a cold, glassy shimmer.
export const playFreeze = sound('freeze', (t) => {
  duckMusic(0.3, 0.8);
  thump({ t, f0: 130, f1: 60, glide: 0.06, dur: 0.15, gain: 0.15, drive: 1.4 });
  sweep({ t, dur: 0.65, type: 'bandpass', Q: 0.9, fpts: [[0, 1800], [0.5, 4200]], gpts: [[0.05, 0.045], [0.4, 0.03], [0.65, 0]] });
  grains(t, 24, 0.5, 0.05, 2200, 5200, { curve: 1, fade: 0.3, dmin: 0.002, dmax: 0.006 });
  [88, 95, 100].forEach((m) => tone({ type: 'sine', t: t + 0.05, attack: 0.15, dur: 0.6, f0: mtof(m) * 0.98, f1: mtof(m), glide: 0.2, gain: 0.022, vibrato: { rate: 6, depth: 8 }, rev: 0.4 }));
  glass(t + 0.25, 2600, 0.035, 0.3);
  glass(t + 0.38, 3300, 0.025, -0.3);
}, 1, 1);

// Magnet: a pulsing, rising electric whirr (~1 s).
export const playMagnet = sound('magnet', (t) => {
  tone({ type: 'triangle', t, gpts: [[0.1, 0.06], [0.8, 0.06], [1.0, 0]], f0: 180, f1: 320, glide: 1.0, vibrato: { rate: 32, depth: 25 }, filter: { type: 'lowpass', freq: 1800, Q: 1 } });
  tone({ type: 'sine', t, gpts: [[0.1, 0.022], [0.8, 0.022], [1.0, 0]], f0: 720, f1: 1280, glide: 1.0, vibrato: { rate: 32, depth: 60 } });
  sweep({ t, dur: 1.0, type: 'bandpass', Q: 3, fpts: [[0, 600], [1.0, 1400]], gpts: [[0.15, 0.03], [0.8, 0.03], [1.0, 0]] });
}, 1, 0);

// Rage mode on: a riser into a punchy impact with a power chord and a growl.
export const playRageStart = sound('rageStart', (t) => {
  duckMusic(0.5, 0.8);
  sweep({ t, dur: 0.45, type: 'bandpass', Q: 1.5, fpts: [[0, 300], [0.42, 3500]], gpts: [[0.4, 0.1], [0.45, 0]] });
  tone({ type: 'sawtooth', t, attack: 0.35, dur: 0.1, f0: 80, f1: 160, glide: 0.45, gain: 0.07, filter: { type: 'lowpass', Q: 3, pts: [[0, 300], [0.45, 2000]] } });
  const st = t + 0.42;
  thump({ t: st, f0: 130, f1: 40, glide: 0.1, dur: 0.42, gain: 0.42, drive: 2.4 });
  noise({ t: st, attack: 0.001, dur: 0.3, gain: 0.1, type: 'bandpass', freq: 1500, freqEnd: 400, Q: 0.7, rev: 0.3 });
  [40, 47, 52].forEach((m, i) => brass(st, mtof(m), 0.55, 0.08, { rev: 0.25, pan: (i - 1) * 0.25, bright: 5 }));
  voice({ t: st + 0.02, dur: 0.5, gain: 0.16, type: 'sawtooth', shift: 0.9, attack: 0.02, pitch: [[0, 110], [0.1, 140], [0.5, 90]], vowels: [[0, 'uh'], [0.15, 'a'], [0.5, 'r']], vib: { rate: 30, depth: 12 }, rev: 0.2 });
  crash(st, 0.05, 0.6);
}, 1, 2);

// Rage mode off: a deflating "wooomp" and a puff of air.
export const playRageEnd = sound('rageEnd', (t) => {
  tone({ type: 'sawtooth', t, attack: 0.02, dur: 0.6, f0: 330, f1: 90, glide: 0.6, gain: 0.06, filter: { type: 'lowpass', Q: 2, pts: [[0, 2000], [0.6, 300]] }, vibrato: { rate: 7, depth: 6 } });
  tone({ type: 'sine', t, attack: 0.02, dur: 0.5, f0: 220, f1: 110, glide: 0.5, gain: 0.09 });
  sweep({ t, dur: 0.6, type: 'bandpass', Q: 1.5, fpts: [[0, 1500], [0.6, 300]], gpts: [[0.05, 0.05], [0.6, 0]] });
}, 1, 1);

// ================================================================ v4: events

// Meteor falling: a descending whistle swelling over a growing fiery roar (~1.35 s).
export const playMeteorWhistle = sound('meteorWhistle', (t) => {
  const d = 1.35;
  tone({ type: 'sine', t, pts: [[0, 2300], [d, 520]], gpts: [[0.1, 0.02], [d - 0.2, 0.065], [d - 0.04, 0.055], [d, 0]], vibrato: { rate: 6, depth: 12 } });
  tone({ type: 'triangle', t, pts: [[0, 3450], [d, 780]], gpts: [[0.1, 0.004], [d - 0.2, 0.01], [d, 0]] });
  sweep({ t, dur: d, type: 'lowpass', Q: 1, fpts: [[0, 400], [d, 1300]], gpts: [[0.1, 0.02], [d - 0.1, 0.15], [d, 0]], rev: 0.2 });
  grains(t + 0.3, 18, d - 0.35, 0.035, 2000, 4800, { curve: 0.7, fade: -0.8, dmin: 0.002, dmax: 0.006, width: 0.4 });
}, 1, 1);

// Meteor impact: a deep crater boom with a crack, rock debris and a sizzle.
function meteorImpactBody(t) {
  thump({ t, f0: 110, f1: 26, glide: 0.3, dur: 0.85, gain: 0.55, drive: 3 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.9, f0: 58, f1: 26, glide: 0.5, gain: 0.25 });
  noise({ t, attack: 0.0003, dur: 0.014, gain: 0.36, type: 'bandpass', freq: 2600, Q: 0.6 });
  noise({ t, attack: 0.003, dur: 0.9, gain: 0.45, type: 'lowpass', freq: 2000, freqEnd: 90, Q: 0.9, rev: 0.3 });
  grains(t + 0.02, 22, 1.0, 0.12, 2000, 6000, { curve: 2, fade: 0.8, dmin: 0.002, dmax: 0.008, width: 0.8 });
  for (let i = 0; i < 14; i++) {
    const u = Math.random();
    rock(t + 0.2 + u * 1.0, rand(300, 1300), rand(0.06, 0.13) * (1 - 0.6 * u), rand(-0.85, 0.85));
  }
  noise({ t: t + 0.15, attack: 0.1, dur: 0.8, gain: 0.035, type: 'highpass', freq: 4500, Q: 0.7 });
  noise({ t: t + 0.1, attack: 0.15, dur: 1.2, gain: 0.12, type: 'lowpass', freq: 240, freqEnd: 60, Q: 1.2, rev: 0.45 });
}
export const playMeteorImpact = sound('meteorImpact', (t) => {
  duckMusic(0.65, 1.2);
  if (playPre('meteorImpact', t, { jitter: 0.8 })) return;
  meteorImpactBody(t);
}, 1, 2);
recipe('meteorImpact', 6.6, 1.8, 2, meteorImpactBody, { drive: 1.3, room: 0.11, sr: 22050 });

// Blood Moon rises: an ominous-but-fun "dun... dun... DUUUN" in D minor with a gong
// and a howling wind under a low drone.
export const playBloodMoon = sound('bloodMoon', (t) => {
  duckMusic(0.65, 2.2);
  tone({ type: 'sawtooth', t, attack: 0.3, dur: 1.9, f0: mtof(38), gain: 0.05, filter: { type: 'lowpass', freq: 320, Q: 1.5 }, vibrato: { rate: 4, depth: 1.5 } });
  [[0, 50, 0.22], [0.3, 53, 0.22], [0.62, 49, 1.4]].forEach(([d, m, len], i) => {
    const st = t + d;
    brass(st, mtof(m), len, 0.07, { rev: 0.3, bright: 4, vib: i === 2 ? { rate: 5, depth: 3 } : null });
    brass(st, mtof(m + 12), len * 0.8, 0.03, { rev: 0.3, bright: 3 });
    tone({ type: 'sine', t: st, attack: 0.004, dur: len, f0: mtof(m - 12), gain: 0.16 });
    thump({ t: st, f0: 110, f1: 50, glide: 0.06, dur: 0.35, gain: 0.3, drive: 1.6 });
  });
  [50, 53, 57].forEach((m) => tone({ type: 'triangle', t: t + 0.62, attack: 0.08, dur: 1.4, f0: mtof(m + 12), gain: 0.03, vibrato: { rate: 5.5, depth: 4 }, rev: 0.4 }));
  metal(t + 0.62, 98, 0.07, 0, 3);
  sweep({ t: t + 0.2, dur: 2.0, type: 'bandpass', Q: 4, fpts: [[0, 400], [0.9, 900], [2.0, 500]], gpts: [[0.6, 0.03], [1.4, 0.025], [2.0, 0]], rev: 0.4, panPts: [[0, -0.5], [2.0, 0.5]] });
}, 1, 2);

// A gust of wind sweeping across the field (~1.6 s).
export const playWind = sound('wind', (t) => {
  const d = rand(1.4, 1.8), dir = Math.random() < 0.5 ? -1 : 1;
  sweep({ t, dur: d, type: 'bandpass', Q: 1.6, fpts: [[0, 350], [d * 0.4, rand(1000, 1300)], [d, 450]], gpts: [[d * 0.35, 0.1], [d * 0.6, 0.075], [d, 0]], panPts: [[0, -0.6 * dir], [d, 0.6 * dir]], rev: 0.2 });
  sweep({ t: t + 0.1, dur: d - 0.1, type: 'bandpass', Q: 8, fpts: [[0, 1300], [d * 0.45, 2300], [d - 0.1, 1500]], gpts: [[d * 0.4, 0.02], [d - 0.1, 0]], panPts: [[0, -0.4 * dir], [d - 0.1, 0.4 * dir]] });
  sweep({ t, dur: d, type: 'lowpass', Q: 0.8, fpts: [[0, 220], [d, 160]], gpts: [[d * 0.4, 0.05], [d, 0]] });
  grains(t + 0.2, 10, d - 0.4, 0.025, 2500, 5500, { width: 0.7, fade: 0.3 });
}, 2.5, 0);

// A gift box falls from the sky: short whistle, cardboard thud and jingle bells.
export const playGiftDrop = sound('giftDrop', (t) => {
  tone({ type: 'sine', t, pts: [[0, 1600], [0.35, 700]], gpts: [[0.05, 0.035], [0.33, 0.045], [0.36, 0]], vibrato: { rate: 7, depth: 10 } });
  const st = t + 0.37;
  thump({ t: st, f0: 170, f1: 70, glide: 0.05, dur: 0.12, gain: 0.26, drive: 1.5 });
  noise({ t: st, attack: 0.002, dur: 0.08, gain: 0.14, type: 'lowpass', freq: 900, freqEnd: 250, Q: 1 });
  wood(st, 210, 0.16);
  for (let i = 0; i < 6; i++) {
    const at = st + 0.01 + i * rand(0.04, 0.07), f = rand(2400, 3200);
    bell(at, f, [1, 1.5, 2.3], [0.03, 0.02, 0.012], [0.15, 0.1, 0.07], { pan: rand(-0.4, 0.4) });
  }
}, 1, 1);

// Gift opened: a paper rip, a pop and a "ta-DA!" with sparkles.
export const playGiftOpen = sound('giftOpen', (t) => {
  const gp = [];
  for (let k = 0; k < 10; k++) gp.push([0.01 + k * 0.022, k % 2 ? rand(0.02, 0.04) : rand(0.07, 0.11)]);
  gp.push([0.24, 0]);
  sweep({ t, dur: 0.24, type: 'bandpass', Q: 1, fpts: [[0, 2200], [0.24, 3800]], gpts: gp });
  const st = t + 0.24;
  blup(st, 300, 0.13, { up: 3.5, dur: 0.06 });
  noise({ t: st, attack: 0.0004, dur: 0.01, gain: 0.08, type: 'bandpass', freq: 2500, Q: 1 });
  ding(st + 0.04, mtof(84), 0.09, 0.1);
  [91, 96, 100].forEach((m, i) => ding(st + 0.16, mtof(m - 12), 0.55, 0.07, { rev: 0.3, pan: (i - 1) * 0.3 }));
  tone({ type: 'triangle', t: st + 0.16, attack: 0.003, dur: 0.45, f0: mtof(60), gain: 0.12 });
  crash(st + 0.16, 0.035, 0.5);
  sparkle(st + 0.16, 8, 0.5, 0.016, 3000, 5500, 0.35);
}, 1, 1);

// Shrine: a soft, holy-ish "aaah" choir chord with gentle bells.
export const playShrine = sound('shrine', (t) => {
  duckMusic(0.45, 1.6);
  [60, 64, 67, 72].forEach((m, i) => voice({
    t: t + i * 0.03, dur: 1.7, gain: 0.045, type: 'sawtooth', attack: 0.35, shift: 1.05,
    pitch: [[0, mtof(m)], [1.7, mtof(m)]], vowels: [[0, 'a'], [1.7, 'aa']], vib: { rate: 5, depth: mtof(m) * 0.006 }, rev: 0.45,
  }));
  bell(t + 0.05, mtof(84), [1, 2, 2.4, 3, 4.2], [0.07, 0.035, 0.025, 0.02, 0.012], [1.4, 0.9, 0.7, 0.5, 0.35], { rev: 0.4, pan: -0.2 });
  bell(t + 0.4, mtof(91), [1, 2, 2.4, 3], [0.06, 0.03, 0.02, 0.015], [1.3, 0.8, 0.6, 0.4], { rev: 0.4, pan: 0.2 });
  sweep({ t, dur: 1.6, type: 'bandpass', Q: 0.7, fpts: [[0, 4000], [1.6, 5500]], gpts: [[0.5, 0.02], [1.6, 0]], rev: 0.4 });
  sparkle(t + 0.3, 8, 1.0, 0.012, 3000, 5500, 0.4);
}, 1, 1);

// Wave modifier announced: a short "twist!" sting (a twirling whistle into a
// surprising chord stab).
export const playWaveModifier = sound('waveModifier', (t) => {
  duckMusic(0.45, 0.7);
  tone({ type: 'sine', t, attack: 0.01, dur: 0.28, pts: [[0, 420], [0.26, 1250]], gain: 0.07, vibrato: { rate: 14, depth: 45 } });
  tone({ type: 'square', t, attack: 0.01, dur: 0.24, pts: [[0, 420], [0.24, 1180]], gain: 0.02, vibrato: { rate: 14, depth: 45 }, filter: { type: 'lowpass', freq: 2400, Q: 1 } });
  const st = t + 0.28;
  [63, 67, 70, 75].forEach((m, i) => brass(st, mtof(m), 0.35, 0.045, { rev: 0.25, pan: (i - 1.5) * 0.2 }));
  ding(st, mtof(87), 0.4, 0.08, { rev: 0.3 });
  tone({ type: 'triangle', t: st, attack: 0.003, dur: 0.3, f0: mtof(39), gain: 0.14 });
  kick(st, 0.3);
  crash(st, 0.035, 0.45);
}, 1, 2);

// JACKPOT: drum roll, "ta-ta-ta-TAAA!" brass fanfare, bells and a shower of coins.
export const playJackpot = sound('jackpot', (t) => {
  duckMusic(0.7, 2.2);
  roll(t, 10, 0.32, 0.09);
  [[0.36, 72, 0.1], [0.48, 72, 0.1], [0.6, 72, 0.1], [0.72, 79, 0.9]].forEach(([d, m, len], i) => {
    const st = t + d;
    const chord = i === 3 ? [0, 4, 7, 12] : [0, 4];
    chord.forEach((s, j) => brass(st, mtof(m + s - 12), len, 0.05, { rev: 0.25, pan: (j - 1.5) * 0.15 }));
    ding(st, mtof(m + 12), i === 3 ? 0.6 : 0.08, 0.08, { rev: 0.25 });
  });
  const st = t + 0.72;
  tone({ type: 'triangle', t: st, attack: 0.003, dur: 0.8, f0: mtof(43), gain: 0.16 });
  tone({ type: 'sine', t: st, attack: 0.003, dur: 0.7, f0: mtof(31), gain: 0.12 });
  kick(st, 0.45);
  crash(st, 0.06, 1.2);
  [84, 88, 91, 96, 100].forEach((m, i) => ding(st + 0.05 + i * 0.06, mtof(m), 0.3, 0.05, { rev: 0.3, pan: lerp(-0.5, 0.5, i / 4) }));
  const sc = [84, 86, 88, 91, 93, 96];
  for (let i = 0; i < 26; i++) {
    const u = i / 25;
    coinPing(st + 0.1 + u * 1.3 + rand(0, 0.04), mtof(pick(sc)), 0.045 * (1 - 0.5 * u), Math.sin(u * 11) * 0.7);
  }
  sparkle(st, 12, 1.2, 0.015, 3000, 5500, 0.35);
}, 1, 2);

// ================================================================ v6: new skeletons
//
// Archer, Bomber, Digger and Bone Rider skeletons, the Super Stomp meter, perk cards and
// side banners. Same recipe pattern as v5: a body function (live fallback), a few
// pre-rendered variations, and a group level / priority that fits the existing mix.

// Flickering filtered hiss: n random gain steps from g0 to g1 while the band moves f0 -> f1.
function flicker(t, d, f0, f1, g0, g1, n = 24, o = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = o.type || 'bandpass'; f.Q.value = o.Q ?? 0.7;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + d);
  const g = ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, t);
  for (let k = 0; k < n; k++) {
    const u = k / n;
    g.gain.linearRampToValueAtTime(lerp(g0, g1, u) * rand(0.35, 1), t + 0.02 + u * (d - 0.06));
  }
  g.gain.linearRampToValueAtTime(0, t + d);
  src.connect(f); f.connect(g);
  const nodes = [f, g, ...tail(g, o.pan || 0, o.out, o.rev)];
  src.start(t, Math.random() * 0.5); src.stop(t + d + 0.02);
  noteEnd(t + d + 0.02);
  track(src, nodes);
}

// Squeaky rubber-toy reed: a sine + octave edge + a narrow noise "reed" following pts.
function squeak(t, pts, gain, o = {}) {
  const end = pts[pts.length - 1][0];
  const a = Math.min(0.012, end * 0.2);
  tone({ type: 'sine', t, pts, gpts: [[a, gain], [end * 0.62, gain * 0.78], [end, 0]], vibrato: o.vib, pan: o.pan, rev: o.rev });
  tone({ type: 'triangle', t, pts: pts.map(([d, v]) => [d, v * 2]), gpts: [[a, gain * 0.17], [end * 0.55, gain * 0.1], [end * 0.95, 0]], pan: o.pan });
  sweep({ t, dur: end, type: 'bandpass', Q: 5, fpts: pts.map(([d, v]) => [d, v * 2]), gpts: [[a, gain * 0.38], [end * 0.62, gain * 0.27], [end, 0]], pan: o.pan });
}

// The arrow shaft stuck and quivering: a cartoon "dwoinng".
function quiver(t, f, gain, dur = 0.4) {
  tone({ type: 'triangle', t, pts: [[0, f], [dur, f * 0.9]], gpts: [[0.005, gain], [dur * 0.45, gain * 0.55], [dur, 0]], vibrato: { rate: 21, depth: f * 0.12 }, filter: { type: 'lowpass', freq: 1800, Q: 1 } });
  tone({ type: 'sine', t, pts: [[0, f * 2], [dur * 0.6, f * 1.8]], gpts: [[0.005, gain * 0.25], [dur * 0.6, 0]], vibrato: { rate: 21, depth: f * 0.24 } });
}

// ---- Archer skeleton

// Drawing the bow (~0.5 s): a creaky stick-slip stretch (a slow pulse train ringing two
// woody resonances, speeding up as the string tightens), a rising tension whine, leather rub.
function bowDrawBody(t, p = 1) {
  const d = 0.5;
  tone({ type: 'sawtooth', t, pts: [[0, 15 * p], [d * 0.85, 46 * p], [d, 40 * p]], gpts: [[0.05, 0.9], [d * 0.8, 1.35], [d, 0]],
    filter: { type: 'bandpass', Q: 9, pts: [[0, 900 * p], [d, 1250 * p]] } });
  tone({ type: 'sawtooth', t: t + 0.012, pts: [[0, 19 * p], [d * 0.85, 55 * p], [d - 0.012, 50 * p]], gpts: [[0.05, 0.5], [d * 0.8, 0.8], [d - 0.012, 0]],
    filter: { type: 'bandpass', Q: 12, pts: [[0, 2000 * p], [d, 2500 * p]] }, pan: 0.15 });
  // String tension: a thin, rising whine.
  tone({ type: 'triangle', t, pts: [[0, 240 * p], [d, 420 * p]], gpts: [[0.15, 0.012], [d * 0.9, 0.03], [d, 0]], vibrato: { rate: 7, depth: 4 }, filter: { type: 'lowpass', freq: 2000, Q: 1 } });
  // Leather and wood rubbing.
  sweep({ t, dur: d, type: 'bandpass', Q: 2, fpts: [[0, 700], [d, 1100]], gpts: [[0.1, 0.02], [d * 0.85, 0.03], [d, 0]] });
  // Fully drawn: a tiny "tk" of the arrow nock settling.
  noise({ t: t + d - 0.03, attack: 0.0005, dur: 0.008, gain: 0.05, type: 'bandpass', freq: 2600, Q: 3 });
}
export const playBowDraw = sound('bowDraw', (t) => {
  if (playPre('bowDraw', t, { jitter: 0.8 })) return;
  bowDrawBody(t, rand(0.94, 1.06));
}, 1, 1);
recipe('bowDraw', 4.6, 0.6, 3, (t, i) => bowDrawBody(t, [1, 0.93, 1.07][i % 3]), { drive: 0.5, room: 0.07 });

// Arrow loosed: a string snap, a wobbling "twang" (plucked string modes) and the "fwip" of
// the arrow zipping away.
function arrowShootBody(t, p = 1) {
  noise({ t, attack: 0.0003, dur: 0.006, gain: 0.22, type: 'bandpass', freq: 2600, Q: 1.2 });
  wood(t, 260 * p, 0.12);
  const f = 175 * p;
  modal(t, f, [[1, 1, 0.32], [2, 0.6, 0.22], [3, 0.35, 0.14], [4, 0.2, 0.09], [5, 0.12, 0.06], [6.02, 0.06, 0.04]], { gain: 0.05, bend: 1.06 });
  tone({ type: 'triangle', t, pts: [[0, f * 1.12], [0.03, f], [0.3, f * 0.97]], gpts: [[0.003, 0.1], [0.12, 0.045], [0.32, 0]], vibrato: { rate: 19, depth: f * 0.05 } });
  tone({ type: 'sawtooth', t, pts: [[0, f * 1.12], [0.03, f], [0.22, f * 0.97]], gpts: [[0.003, 0.05], [0.08, 0.015], [0.22, 0]],
    filter: { type: 'lowpass', Q: 2, pts: [[0, 3200], [0.2, 400]] }, vibrato: { rate: 19, depth: f * 0.05 } });
  sweep({ t: t + 0.01, dur: 0.2, type: 'bandpass', Q: 2.2, fpts: [[0, 900], [0.06, 3600], [0.2, 1500]], gpts: [[0.04, 0.12], [0.2, 0]], panPts: [[0, 0], [0.2, rand(-0.5, 0.5)]] });
  sweep({ t: t + 0.015, dur: 0.12, type: 'highpass', Q: 0.7, fpts: [[0, 3500], [0.12, 5000]], gpts: [[0.03, 0.025], [0.12, 0]] });
}
export const playArrowShoot = sound('arrowShoot', (t) => {
  if (playPre('arrowShoot', t, { jitter: 1 })) return;
  arrowShootBody(t, rand(0.93, 1.07));
}, 1.2, 1);
recipe('arrowShoot', 3.4, 0.5, 3, (t, i) => arrowShootBody(t, [1, 0.92, 1.08][i % 3]), { drive: 0.6, room: 0.08 });

// An arrow hits the foot: a cartoon THWACK (smack + rubbery thump + woody shaft "tok"),
// the shaft quivering "dwoinng" and a squeaky-toy yelp "OW!" (rubber, no voice).
function arrowHitFootBody(t, p = 1) {
  noise({ t, attack: 0.0003, dur: 0.008, gain: 0.32, type: 'bandpass', freq: 2800, Q: 1 });
  noise({ t, attack: 0.001, dur: 0.05, gain: 0.2, type: 'lowpass', freq: 1400, freqEnd: 300, Q: 1 });
  thump({ t, f0: 230, f1: 80, glide: 0.05, dur: 0.14, gain: 0.3, drive: 1.8 });
  wood(t + 0.002, 420 * p, 0.18);
  quiver(t + 0.01, 330 * p, 0.08, 0.42);
  // "OW!": jumps up, holds, sags. Then a small "-ow" as the toy re-inflates.
  const f = 1150 * p;
  squeak(t + 0.055, [[0, f * 0.75], [0.03, f * 1.38], [0.13, f * 1.24], [0.26, f * 0.8]], 0.13, { vib: { rate: 34, depth: f * 0.025 } });
  squeak(t + 0.34, [[0, f * 0.85], [0.03, f * 1.05], [0.12, f * 0.72]], 0.06, { vib: { rate: 30, depth: f * 0.02 }, pan: 0.15 });
  // Little cartoon stars.
  sparkle(t + 0.12, 3, 0.25, 0.012, 3200, 4800, 0.25);
}
export const playArrowHitFoot = sound('arrowHitFoot', (t) => {
  duckMusic(0.25, 0.3);
  if (playPre('arrowHitFoot', t, { jitter: 0.8 })) return;
  arrowHitFootBody(t, rand(0.95, 1.05));
}, 1.1, 2);
recipe('arrowHitFoot', 3.5, 0.7, 3, (t, i) => arrowHitFootBody(t, [1, 0.94, 1.06][i % 3]), { drive: 0.7, room: 0.08 });

// An arrow misses: a "thunk" into the dirt, a puff of soil and a short quiver.
function arrowMissBody(t, p = 1) {
  noise({ t, attack: 0.0005, dur: 0.01, gain: 0.14, type: 'bandpass', freq: 1800, Q: 1.2 });
  wood(t, 330 * p, 0.16);
  thump({ t, f0: 170, f1: 70, glide: 0.04, dur: 0.08, gain: 0.15, drive: 1.5 });
  noise({ t, attack: 0.002, dur: 0.07, gain: 0.11, type: 'lowpass', freq: 1100, freqEnd: 300, Q: 1 });
  grains(t + 0.01, 5, 0.12, 0.055, 500, 1800, { width: 0.4 });
  quiver(t + 0.008, 360 * p, 0.045, 0.28);
}
export const playArrowMiss = sound('arrowMiss', (t) => {
  if (playPre('arrowMiss', t, { jitter: 1 })) return;
  arrowMissBody(t, rand(0.93, 1.07));
}, 1, 1);
recipe('arrowMiss', 3.6, 0.45, 3, (t, i) => arrowMissBody(t, [1, 0.92, 1.08][i % 3]), { drive: 0.6, room: 0.07 });

// ---- Bomber skeleton

// The keg's fuse is lit (~1.2 s, one-shot): a match-like "fsst", a flickering sizzle getting
// hotter, sparks crackling denser and a low tense hum of the powder warming up.
function kegFuseBody(t) {
  const d = 1.2;
  sweep({ t, dur: 0.14, type: 'bandpass', Q: 0.9, fpts: [[0, 1800], [0.05, 3800], [0.14, 2800]], gpts: [[0.012, 0.09], [0.14, 0]] });
  noise({ t, attack: 0.0004, dur: 0.008, gain: 0.08, type: 'bandpass', freq: 3000, Q: 1 });
  flicker(t + 0.05, d - 0.05, 2600, 3800, 0.035, 0.07, 26, { Q: 0.8 });
  grains(t + 0.06, 26, d - 0.14, 0.075, 1800, 5000, { curve: 0.75, fade: -0.4, dmin: 0.002, dmax: 0.006, width: 0.35 });
  tone({ type: 'triangle', t, pts: [[0, 90], [d, 170]], gpts: [[0.3, 0.018], [d - 0.05, 0.045], [d, 0]], vibrato: { rate: 9, depth: 5 }, filter: { type: 'lowpass', freq: 600, Q: 1 } });
}
export const playKegFuse = sound('kegFuse', (t) => {
  if (playPre('kegFuse', t, { jitter: 0.6 })) return;
  kegFuseBody(t);
}, 1, 1);
recipe('kegFuse', 5.2, 1.3, 2, kegFuseBody, { drive: 0.4, room: 0.06 });

// The powder keg blows: a sharp "KA-" crack and wood snap, a huge saturated "BOOM", fire
// crackle, wood splinters, staves and a hoop clattering down, and the bomber's bones raining.
function kegBoomBody(t) {
  noise({ t, attack: 0.0003, dur: 0.012, gain: 0.45, type: 'highpass', freq: 2200, Q: 0.6 });
  noise({ t, attack: 0.0005, dur: 0.03, gain: 0.32, type: 'bandpass', freq: 1800, freqEnd: 900, Q: 1 });
  wood(t, 380, 0.28, -0.1);
  wood(t + 0.004, 520, 0.2, 0.2);
  thump({ t, f0: 140, f1: 28, glide: 0.28, dur: 0.85, gain: 0.58, drive: 3.2 });
  tone({ type: 'sine', t, attack: 0.003, dur: 1.0, f0: 72, f1: 27, glide: 0.55, gain: 0.28 });
  noise({ t, attack: 0.003, dur: 1.0, gain: 0.5, type: 'lowpass', freq: 2600, freqEnd: 100, Q: 0.9, rev: 0.3 });
  noise({ t: t + 0.01, attack: 0.01, dur: 0.4, gain: 0.22, type: 'bandpass', freq: 800, freqEnd: 260, Q: 1 });
  grains(t + 0.02, 24, 1.0, 0.13, 1800, 6000, { curve: 2, fade: 0.8, dmin: 0.002, dmax: 0.008, width: 0.85 });
  // Splinters: snappy wooden cracks flying right after the blast.
  for (let i = 0; i < 10; i++) {
    const u = Math.random() ** 1.6, at = t + 0.01 + u * 0.25, pan = rand(-0.8, 0.8);
    noise({ t: at, attack: 0.0003, dur: rand(0.004, 0.01), gain: rand(0.1, 0.18) * (1 - 0.5 * u), type: 'bandpass', freq: rand(2200, 4200), Q: rand(3, 7), pan });
    wood(at, rand(700, 1400), rand(0.06, 0.11) * (1 - 0.5 * u), pan);
  }
  // Staves clonking down and a barrel hoop ringing as it rolls away.
  for (let i = 0; i < 7; i++) {
    const u = Math.random();
    wood(t + 0.35 + u * 0.9, rand(240, 480), rand(0.08, 0.15) * (1 - 0.5 * u), rand(-0.85, 0.85));
  }
  const hs = Math.random() < 0.5 ? -1 : 1;
  metal(t + rand(0.5, 0.6), rand(700, 800), 0.03, 0.4 * hs, 0.5);
  metal(t + rand(0.75, 0.85), rand(720, 820), 0.018, 0.6 * hs, 0.4);
  // Bones rattling down everywhere.
  for (let i = 0; i < 12; i++) {
    const u = i / 11;
    boneClack(t + 0.3 + u ** 1.3 * 0.9 + rand(0, 0.04), rand(1300, 2800) * (1 - 0.3 * u), 0.2 * (1 - 0.6 * u) * rand(0.7, 1), rand(-0.85, 0.85), rand(500, 900));
  }
  noise({ t: t + 0.1, attack: 0.15, dur: 1.3, gain: 0.13, type: 'lowpass', freq: 260, freqEnd: 60, Q: 1.2, rev: 0.5 });
}
/** Powder keg explosion. size 0.6..1.6 (louder, deeper and longer with size). */
export const playKegBoom = sound('kegBoom', (t, size = 1) => {
  const S = clamp(num(size, 1), 0.6, 1.6);
  const g = 0.5 + 0.28 * S;
  duckMusic(clamp(0.35 + 0.25 * S, 0.4, 0.8), 0.5 + 0.5 * S);
  if (playPre('kegBoom', t, { gain: g, rate: clamp(S ** -0.25, 0.88, 1.14), jitter: 0.6 })) {
    if (S >= 1.3) thump({ t, f0: 90, f1: 26, glide: 0.3, dur: 0.7, gain: 0.4 * (S - 1), drive: 2.5 });
    return;
  }
  subMix(g, () => kegBoomBody(t));
}, 1, 2);
recipe('kegBoom', 3.0, 2.0, 3, kegBoomBody, { drive: 1.4, room: 0.12, sr: 32000 });

// ---- Digger skeleton

// One shovel stroke: the blade bites the dirt (gritty metal scrape + a tiny ring), soil flicked off.
function shovelDigBody(t, p = 1) {
  const gp = [];
  for (let k = 0; k < 9; k++) gp.push([0.012 + k * 0.016, rand(0.025, 0.07) * (1 - k * 0.06)]);
  gp.push([0.16, 0]);
  sweep({ t, dur: 0.16, type: 'bandpass', Q: 6, fpts: [[0, 2600 * p], [0.16, 1900 * p]], gpts: gp });
  sweep({ t, dur: 0.18, type: 'bandpass', Q: 1.2, fpts: [[0, 900], [0.18, 500]], gpts: [[0.015, 0.09], [0.12, 0.06], [0.18, 0]] });
  metal(t, 1700 * p, 0.01, 0, 0.25);
  grains(t + 0.01, 8, 0.16, 0.08, 400, 1600, { dmin: 0.006, dmax: 0.02, width: 0.3 });
  noise({ t: t + 0.17, attack: 0.004, dur: 0.06, gain: 0.05, type: 'bandpass', freq: 1200, freqEnd: 600, Q: 1 });
  grains(t + 0.18, 5, 0.1, 0.05, 600, 2200, { width: 0.6 });
}
export const playShovelDig = sound('shovelDig', (t) => {
  if (playPre('shovelDig', t, { jitter: 1.2 })) return;
  shovelDigBody(t, rand(0.92, 1.08));
}, 2, 0);
recipe('shovelDig', 5.3, 0.4, 3, (t, i) => shovelDigBody(t, [1, 0.9, 1.1][i % 3]), { drive: 0.5, room: 0.06 });

// The digger bursts out of the ground: a dirt explosion, a cork-like pop and a cheeky
// two-note "ta-DA!" (plucks doubled by a kazoo).
function diggerPopBody(t) {
  thump({ t, f0: 150, f1: 50, glide: 0.07, dur: 0.18, gain: 0.3, drive: 2 });
  noise({ t, attack: 0.002, dur: 0.16, gain: 0.24, type: 'lowpass', freq: 1800, freqEnd: 250, Q: 0.9 });
  noise({ t, attack: 0.0004, dur: 0.012, gain: 0.2, type: 'bandpass', freq: 2200, Q: 1 });
  grains(t + 0.005, 16, 0.25, 0.15, 400, 2400, { curve: 1.5, width: 0.7, dmax: 0.025 });
  for (let i = 0; i < 5; i++) rock(t + 0.1 + Math.random() * 0.4, rand(500, 1200), rand(0.05, 0.09), rand(-0.7, 0.7));
  tone({ type: 'sine', t: t + 0.01, attack: 0.002, dur: 0.08, f0: 260, f1: 1100, glide: 0.07, gain: 0.17 });
  const a = t + 0.15, b = t + 0.25, fa = mtof(79), fb = mtof(84);
  ding(a, fa, 0.08, 0.09, { ring: 0.6 });
  ding(b, fb, 0.45, 0.11, { rev: 0.2 });
  voice({ t: a, dur: 0.08, gain: 0.045, type: 'sawtooth', shift: 1.4, attack: 0.006, pitch: [[0, fa], [0.08, fa]], vowels: [[0, 'a'], [0.08, 'a']] });
  voice({ t: b, dur: 0.38, gain: 0.055, type: 'sawtooth', shift: 1.4, attack: 0.008, pitch: [[0, fb * 0.97], [0.04, fb], [0.38, fb]], vowels: [[0, 'a'], [0.3, 'aa']], vib: { rate: 7, depth: 12 }, rev: 0.15 });
  sparkle(b, 3, 0.2, 0.012, 3000, 5000, 0.25);
}
export const playDiggerPop = sound('diggerPop', (t) => {
  if (playPre('diggerPop', t, { jitter: 0 })) return;
  diggerPopBody(t);
}, 1, 1);
recipe('diggerPop', 5.4, 0.8, 3, diggerPopBody, { drive: 0.8, room: 0.09 });

// ---- Bone Rider

// The rider is knocked off its hound: a helmet CLANK, the rider's bones tumbling along the
// ground (bouncing and slowing) and the hound's startled "yip-yip!".
function riderKnockoffBody(t) {
  const side = Math.random() < 0.5 ? -1 : 1;
  noise({ t, attack: 0.0004, dur: 0.01, gain: 0.26, type: 'bandpass', freq: 3200, Q: 1.2 });
  thump({ t, f0: 260, f1: 110, glide: 0.035, dur: 0.08, gain: 0.2, drive: 1.8 });
  metal(t, rand(600, 700), 0.085, 0, 0.55);
  let at = t + 0.11, gap = 0.085, g = 0.42;
  for (let i = 0; i < 8; i++) {
    const pan = side * lerp(0.1, 0.65, i / 7);
    boneClack(at, rand(1500, 2600), g, pan, rand(550, 850));
    if (Math.random() < 0.5) boneClack(at + rand(0.008, 0.016), rand(2200, 3000), g * 0.4, pan);
    at += gap * rand(0.85, 1.15); gap *= 0.8; g *= 0.8;
  }
  metal(t + 0.3, rand(900, 1000), 0.02, side * 0.5, 0.25);
  const p = rand(0.95, 1.08);
  [[0.05, 0.12, 1], [0.2, 0.2, 1.08]].forEach(([d, len, k]) => voice({
    t: t + d, dur: len, gain: 0.07, type: 'sawtooth', attack: 0.005, shift: 1.45,
    pitch: [[0, 880 * p * k], [0.035, 1280 * p * k], [len, 680 * p * k]], vowels: [[0, 'e'], [len * 0.35, 'a'], [len, 'o']],
    vib: { rate: 16, depth: 30 }, pan: -side * 0.2,
  }));
}
export const playRiderKnockoff = sound('riderKnockoff', (t) => {
  if (playPre('riderKnockoff', t, { jitter: 0.6 })) return;
  riderKnockoffBody(t);
}, 2, 2);
recipe('riderKnockoff', 5.5, 0.9, 3, riderKnockoffBody, { drive: 0.7, room: 0.08 });

// Hound galloping: a quick bony "ta-ka-TAK" (three hoof clacks) over soft dirt thuds.
function gallopBody(t, p = 1) {
  [[0, 0.6], [0.05, 0.78], [0.1, 1]].forEach(([d, g], i) => {
    const pan = (i - 1) * 0.12;
    boneClack(t + d, rand(1500, 2000) * p, 0.15 * g, pan, rand(550, 680) * p);
    noise({ t: t + d, attack: 0.001, dur: 0.03, gain: 0.05 * g, type: 'lowpass', freq: 700, freqEnd: 250, Q: 1, pan });
    tone({ type: 'sine', t: t + d, attack: 0.001, dur: 0.04, f0: 150, f1: 85, glide: 0.03, gain: 0.06 * g });
  });
}
export const playGallop = sound('gallop', (t) => {
  if (playPre('gallop', t, { jitter: 1.2 })) return;
  gallopBody(t, rand(0.92, 1.08));
}, 1.7, 0);
recipe('gallop', 4.7, 0.3, 4, (t, i) => gallopBody(t, [1, 0.9, 1.1, 0.96][i % 4]), { drive: 0.5, room: 0.05 });

// ================================================================ v6: Super Stomp

// Meter filling. k 0..1: a tiny tick climbing the pentatonic (two octaves) as the meter fills.
const SUPER_SCALE = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];
export const playSuperCharge = sound('superCharge', (t, k = 0) => {
  const K = clamp(num(k, 0), 0, 1);
  const f = mtof(SUPER_SCALE[Math.round(K * (SUPER_SCALE.length - 1))]);
  noise({ t, attack: 0.0004, dur: 0.005, gain: 0.025, type: 'bandpass', freq: 2500 + 1500 * K, Q: 2 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.06, f0: f * 0.98, f1: f, glide: 0.012, gain: 0.05 });
  tone({ type: 'sine', t, attack: 0.002, dur: 0.035, f0: f * 0.5, f1: f, glide: 0.03, gain: 0.02 });
  tone({ type: 'triangle', t, attack: 0.001, dur: 0.025, f0: f * 2, gain: 0.006 });
}, 1, 0);

// Meter full: a riser into a glowing "power ready" DING, a celesta run, a choir swelling in
// and a shimmer that hangs in the air (~1 s).
function superReadyBody(t) {
  sweep({ t, dur: 0.32, type: 'bandpass', Q: 1.5, fpts: [[0, 600], [0.3, 4000]], gpts: [[0.28, 0.06], [0.32, 0]] });
  tone({ type: 'sawtooth', t, pts: [[0, mtof(48)], [0.3, mtof(60)]], gpts: [[0.25, 0.045], [0.3, 0.035], [0.32, 0]], filter: { type: 'lowpass', Q: 4, pts: [[0, 300], [0.3, 2400]] } });
  [72, 76, 79, 84, 88].forEach((x, i) => celesta(t + i * 0.055, mtof(x), 0.055, null, lerp(-0.4, 0.4, i / 4)));
  const D = t + 0.3;
  ding(D, mtof(96), 0.9, 0.11, { rev: 0.3 });
  ding(D, mtof(84), 0.8, 0.08, { rev: 0.3, pan: -0.2 });
  glass(D + 0.02, mtof(91), 0.025, 0.3, 1.5);
  [60, 64, 67, 72].forEach((x, i) => voice({
    t: D - 0.05 + i * 0.02, dur: 0.85, gain: 0.035, type: 'sawtooth', attack: 0.2, shift: 1.05,
    pitch: [[0, mtof(x)], [0.85, mtof(x)]], vowels: [[0, 'o'], [0.4, 'a'], [0.85, 'aa']],
    vib: { rate: 5.5, depth: mtof(x) * 0.006 }, rev: 0.45, pan: (i - 1.5) * 0.3,
  }));
  [84, 88, 91].forEach((x, i) => tone({ type: 'sine', t: D, attack: 0.1, dur: 0.7, f0: mtof(x), gain: 0.018, vibrato: { rate: 6.5, depth: 6 }, rev: 0.4, pan: (i - 1) * 0.4 }));
  sweep({ t: D, dur: 0.8, type: 'highpass', Q: 0.7, fpts: [[0, 3500], [0.8, 5000]], gpts: [[0.1, 0.025], [0.8, 0]], rev: 0.4 });
  tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.6, f0: mtof(36), gain: 0.12 });
  thump({ t: D, f0: 120, f1: 55, glide: 0.05, dur: 0.15, gain: 0.12, drive: 1.4 });
  bubShower(D, 12, 0.7, 0.03, 0, 0.35);
}
export const playSuperReady = sound('superReady', (t) => {
  duckMusic(0.35, 0.9);
  if (playPre('superReady', t, { jitter: 0 })) return;
  superReadyBody(t);
}, 1.2, 2);
recipe('superReady', 6.8, 1.3, 2, superReadyBody, { drive: 0.5, room: 0.1, sr: 32000 });

// SUPER STOMP: the biggest hit in the game (~2 s). The heavy stomp plus a giant sub drop
// that keeps falling, the earth cracking open, a huge brass "BWAAAM" power chord, debris
// raining back down, glassy shards ringing out over a bright wash, and a rolling tail.
function superStompBody(t) {
  stompBody(t, 2);
  thump({ t, f0: 170, f1: 24, glide: 0.55, dur: 1.3, gain: 0.52, drive: 3.2 });
  tone({ type: 'sine', t, attack: 0.004, dur: 1.6, f0: 64, f1: 22, glide: 1.2, gain: 0.24 });
  noise({ t, attack: 0.0003, dur: 0.014, gain: 0.38, type: 'bandpass', freq: 2400, Q: 0.6 });
  noise({ t, attack: 0.004, dur: 1.1, gain: 0.45, type: 'lowpass', freq: 2200, freqEnd: 80, Q: 0.9, rev: 0.35 });
  // Earth crack: a splitting crackle racing outwards and a groaning creak.
  let at = t + 0.008;
  for (let i = 0; i < 14; i++) {
    const pan = rand(-0.8, 0.8);
    noise({ t: at, attack: 0.0003, dur: rand(0.004, 0.012), gain: rand(0.18, 0.28) * (1 - i / 18), type: 'bandpass', freq: rand(1500, 4200), Q: rand(2, 5), pan });
    if (i % 2 === 0) rock(at, rand(200, 450), 0.13, pan);
    at += rand(0.012, 0.03);
  }
  tone({ type: 'sawtooth', t: t + 0.05, attack: 0.04, dur: 0.6, pts: [[0, 62], [0.2, 85], [0.6, 48]], gain: 0.11,
    filter: { type: 'bandpass', Q: 6, pts: [[0, 380], [0.25, 650], [0.6, 300]] }, vibrato: { rate: 21, depth: 5 } });
  // Brass "BWAAAM": a low C power chord bending up into tune, opening fast, closing slowly.
  const B = t + 0.015;
  [[36, 0.055], [43, 0.042], [48, 0.042], [55, 0.028], [60, 0.022]].forEach(([x, g], i) => {
    const f = mtof(x);
    for (const d of [-10, 0, 10]) {
      tone({
        type: 'sawtooth', t: B, pts: [[0, f * 0.94], [0.07, f], [1.9, f * 0.985]], detune: d + rand(-3, 3),
        gpts: [[0.03, g], [0.4, g * 0.75], [1.3, g * 0.4], [1.95, 0]],
        filter: { type: 'lowpass', Q: 1.3, pts: [[0, 180], [0.08, Math.min(f * 9, 2600)], [1.9, f * 1.6]] },
        pan: clamp((i - 2) * 0.18 + d / 40, -1, 1), rev: 0.3,
      });
    }
  });
  // Debris rain: rocks and pebbles falling back for ~1.7 s, thinning out.
  for (let i = 0; i < 24; i++) {
    const u = Math.random();
    rock(t + 0.25 + u ** 1.2 * 1.6, rand(350, 1500), rand(0.05, 0.12) * (1 - 0.6 * u), rand(-0.9, 0.9));
  }
  grains(t + 0.2, 34, 1.7, 0.065, 800, 3200, { curve: 1.5, fade: 0.75, width: 0.9 });
  // Glassy shimmer: crystal shards ringing out over a bright wash.
  for (let i = 0; i < 8; i++) glass(t + 0.08 + i * 0.07 + rand(0, 0.03), mtof(pick([84, 88, 91, 96])), 0.028 * (1 - i / 12), rand(-0.7, 0.7), 1.4);
  sweep({ t: t + 0.05, dur: 1.8, type: 'highpass', Q: 0.7, fpts: [[0, 3000], [1.8, 5000]], gpts: [[0.15, 0.035], [1.8, 0]], rev: 0.45 });
  bubShower(t + 0.15, 18, 1.5, 0.035, 0, 0.4);
  crash(t + 0.01, 0.065, 1.9);
  noise({ t: t + 0.15, attack: 0.2, dur: 1.9, gain: 0.17, type: 'lowpass', freq: 240, freqEnd: 50, Q: 1.2, rev: 0.5 });
}
export const playSuperStomp = sound('superStomp', (t) => {
  duckMusic(0.9, 1.8);
  if (playPre('superStomp', t, { jitter: 0.2, gain: 0.88 })) return;   // the buffer is ~1 dB denser (bus saturation)
  superStompBody(t);
}, 1.35, 2);
recipe('superStomp', 2.6, 2.8, 2, superStompBody, { drive: 1.4, room: 0.12, sr: 32000 });

// ================================================================ v6: perk cards

// Three cards fan out (left, centre, right): papery "fwip"s, a soft snap and a celesta note
// each, over a magical shimmering rise.
function cardsAppearBody(t) {
  [-0.55, 0, 0.55].forEach((pan, i) => {
    const at = t + i * 0.09;
    sweep({ t: at, dur: 0.16, type: 'bandpass', Q: 1.6, fpts: [[0, 700], [0.1, 3200], [0.16, 2200]], gpts: [[0.08, 0.075], [0.16, 0]], panPts: [[0, pan * 0.3], [0.16, pan]] });
    noise({ t: at + 0.13, attack: 0.0005, dur: 0.012, gain: 0.065, type: 'bandpass', freq: 2400, Q: 1.5, pan });
    tone({ type: 'sine', t: at + 0.13, attack: 0.002, dur: 0.04, f0: 600, f1: 380, glide: 0.03, gain: 0.06, pan });
    celesta(at + 0.12, mtof([79, 84, 88][i]), 0.05, null, pan);
  });
  sweep({ t, dur: 0.6, type: 'bandpass', Q: 1, fpts: [[0, 1200], [0.5, 4200]], gpts: [[0.3, 0.028], [0.6, 0]], rev: 0.35 });
  [72, 76, 79].forEach((x, i) => tone({ type: 'triangle', t: t + 0.1, attack: 0.15, dur: 0.5, f0: mtof(x), gain: 0.024, vibrato: { rate: 5.5, depth: 3 }, rev: 0.35, pan: (i - 1) * 0.35, filter: { type: 'lowpass', freq: 2200, Q: 0.5 } }));
  bubShower(t + 0.15, 9, 0.55, 0.024, 0, 0.35);
}
export const playCardsAppear = sound('cardsAppear', (t) => {
  if (playPre('cardsAppear', t, { jitter: 0 })) return;
  cardsAppearBody(t);
}, 1.2, 1);
recipe('cardsAppear', 8.6, 0.95, 2, cardsAppearBody, { drive: 0.4, room: 0.1, sr: 32000 });

// Hovering a card: a soft papery tick.
export const playCardHover = sound('cardHover', (t) => {
  const f = rand(1450, 1700);
  noise({ t, attack: 0.0004, dur: 0.007, gain: 0.025, type: 'bandpass', freq: 2600, Q: 1.5 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.035, f0: f, f1: f * 0.92, glide: 0.03, gain: 0.045 });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.018, f0: f * 2.76, gain: 0.005 });
}, 1, 0);

// Picking a card: a snap, a bright DING with a warm bass, a fast rising arpeggio and a
// sparkling bell chord where it lands.
function cardPickBody(t, w = 1) {
  noise({ t, attack: 0.0005, dur: 0.015, gain: 0.1, type: 'bandpass', freq: 2200, Q: 1.4 });
  thump({ t, f0: 160, f1: 70, glide: 0.04, dur: 0.1, gain: 0.14, drive: 1.4 });
  ding(t + 0.01, mtof(84), 1.1, 0.14, { rev: 0.25 });
  ding(t + 0.01, mtof(91), 0.8, 0.055, { rev: 0.25, pan: 0.2 });
  tone({ type: 'triangle', t, attack: 0.004, dur: 0.6, f0: mtof(48), gain: 0.12 });
  const arp = [72, 76, 79, 84, 88, 91, 96];
  arp.forEach((x, i) => chime(t + 0.08 + i * 0.045 * w, mtof(x), i === arp.length - 1 ? 0.45 : 0.07, 0.065, { pan: lerp(-0.5, 0.5, i / 6), rev: 0.2 }));
  sweep({ t: t + 0.05, dur: 0.35, type: 'bandpass', Q: 1.2, fpts: [[0, 1500], [0.33, 4600]], gpts: [[0.3, 0.03], [0.35, 0]], rev: 0.25 });
  const E = t + 0.08 + (arp.length - 1) * 0.045 * w;
  ding(E, mtof(96), 0.9, 0.06, { rev: 0.3 });
  ding(E + 0.02, mtof(88), 0.8, 0.045, { rev: 0.3, pan: -0.25 });
  tone({ type: 'triangle', t: E, attack: 0.004, dur: 0.5, f0: mtof(60), gain: 0.07 });
  bubShower(E, 12, 0.7, 0.032, 0, 0.35);
}
export const playCardPick = sound('cardPick', (t) => {
  duckMusic(0.35, 0.8);
  if (playPre('cardPick', t, { jitter: 0 })) return;
  cardPickBody(t, rand(0.95, 1.05));
}, 1.3, 2);
recipe('cardPick', 8.7, 1.3, 2, (t, i) => cardPickBody(t, BUB_W[i % 3]), { drive: 0.5, room: 0.1, sr: 32000 });

// A rare card: an extra flourish on top of playCardPick (play both together). A harp
// glissando over two octaves lands just after the pick's DING on a golden bell, a choir
// "aaah" and a shower of sparkles.
function perkRareBody(t) {
  const S = t + 0.1;
  const sc = [72, 74, 76, 77, 79, 81, 83, 84, 86, 88, 89, 91, 93, 95, 96];
  sc.forEach((x, i) => {
    const at = S + i * 0.022, u = i / (sc.length - 1), f = mtof(x);
    tone({ type: 'triangle', t: at, attack: 0.002, dur: 0.35, f0: f, gain: 0.035 * (0.6 + 0.4 * u), pan: Math.sin(u * 5) * 0.5, rev: 0.25 });
    tone({ type: 'sine', t: at, attack: 0.001, dur: 0.12, f0: f * 2, gain: 0.008, pan: Math.sin(u * 5) * 0.5 });
  });
  const D = S + sc.length * 0.022 + 0.02;
  bell(D, mtof(96), [1, 2, 2.4, 3, 4.2], [0.055, 0.028, 0.018, 0.013, 0.007], [1.4, 1, 0.8, 0.5, 0.35], { rev: 0.35 });
  ding(D, mtof(84), 1.1, 0.07, { rev: 0.3, pan: -0.2 });
  glass(D + 0.04, mtof(103), 0.015, 0.3, 1.2);
  [67, 72, 76, 79].forEach((x, i) => voice({
    t: D - 0.04 + i * 0.015, dur: 1.0, gain: 0.032, type: 'sawtooth', attack: 0.12, shift: 1.08,
    pitch: [[0, mtof(x) * 0.985], [0.08, mtof(x)], [1.0, mtof(x)]], vowels: [[0, 'o'], [0.3, 'a'], [1.0, 'aa']],
    vib: { rate: 5.5, depth: mtof(x) * 0.007 }, rev: 0.45, pan: (i - 1.5) * 0.3,
  }));
  tone({ type: 'triangle', t: D, attack: 0.004, dur: 0.8, f0: mtof(36), gain: 0.1 });
  thump({ t: D, f0: 110, f1: 50, glide: 0.06, dur: 0.25, gain: 0.12, drive: 1.5 });
  crash(D, 0.03, 0.9);
  sweep({ t: S, dur: 1.2, type: 'highpass', Q: 0.7, fpts: [[0, 3200], [1.2, 5000]], gpts: [[0.4, 0.03], [1.2, 0]], rev: 0.4 });
  bubShower(D, 16, 0.9, 0.032, 0, 0.4);
}
export const playPerkRare = sound('perkRare', (t) => {
  duckMusic(0.5, 1.2);
  if (playPre('perkRare', t, { jitter: 0 })) return;
  perkRareBody(t);
}, 1.2, 2);
recipe('perkRare', 8.8, 1.7, 2, perkRareBody, { drive: 0.5, room: 0.1, sr: 32000 });

// ================================================================ v6: banners

// A banner slides in from the side: a soft quick whoosh and a tiny "ti-ding" (quiet, frequent).
export const playBannerWhoosh = sound('bannerWhoosh', (t) => {
  const d = rand(0.2, 0.24);
  sweep({ t, dur: d, type: 'bandpass', Q: 1.3, fpts: [[0, 500], [d * 0.6, 2400], [d, 1400]], gpts: [[d * 0.55, 0.055], [d, 0]] });
  sweep({ t: t + d * 0.3, dur: d * 0.6, type: 'highpass', Q: 0.7, fpts: [[0, 4000], [d * 0.6, 5000]], gpts: [[d * 0.3, 0.01], [d * 0.6, 0]] });
  const at = t + d * 0.72, f = mtof(pick([88, 91, 93, 96]));
  tone({ type: 'sine', t: at, attack: 0.001, dur: 0.05, f0: f * 0.75, gain: 0.018 });
  tone({ type: 'sine', t: at + 0.045, attack: 0.001, dur: 0.24, f0: f, gain: 0.03, rev: 0.25 });
  tone({ type: 'sine', t: at + 0.045, attack: 0.001, dur: 0.04, f0: f * 2.76, gain: 0.004 });
}, 1.3, 0);

// ---------------------------------------------------------------- background music
//
// A procedural toybox band: marimba melody, pizzicato "oom-pah" chords, plucky
// bass, soft kick and shaker; hi-hats, claps and a glockenspiel arpeggio join in
// as setMusicIntensity() rises. A calmer night variant (A minor, celesta, music
// box, ticking woodblock, a soft pad and an occasional friendly ghost "oooh")
// runs on the same clock and is crossfaded in with setMusicNight().
// Notes are scheduled ahead on the AudioContext clock (lookahead scheduler);
// a 32-bar form of 4-bar sections with fills and variations repeats with
// alternating bass/doubling variants, so a full cycle is 64 bars (~2.5 min).

const BPM = 106;
const STEP = 60 / BPM / 4;       // one 16th note in seconds
const SWING = 0.12;              // odd 16ths are delayed by this fraction of a 16th
const LOOKAHEAD = 0.1;           // seconds scheduled ahead
const TICK_MS = 25;
const MUSIC_LEVEL = 0.45;

const mus = {
  wanted: false, on: false, timer: null, next: 0, step: 0,
  night: 0, intensity: 0, dayUntil: 0, nightUntil: 0,
  bus: null, duck: null, day: null, nightBus: null,
  mood: 'normal', rate: 1, lp: null, hp: null, moodBus: null,
};

// Mood presets: tempo multiplier, music low-pass / high-pass (Hz).
const MOODS = {
  normal: { rate: 1, lp: 20000, hp: 20 },
  bloodmoon: { rate: 0.93, lp: 2400, hp: 20 },
  frost: { rate: 1, lp: 16000, hp: 170 },
  rage: { rate: 1.12, lp: 20000, hp: 20 },
};
const stepDur = () => STEP / mus.rate;
const musI = () => (mus.mood === 'rage' ? 1 : mus.intensity);

function buildMusicGraph(c) {
  mus.bus = c.createGain();
  mus.bus.gain.value = 0;
  mus.duck = c.createGain();
  mus.duck.gain.value = 1;
  mus.day = c.createGain();
  mus.nightBus = c.createGain();
  mus.day.gain.value = Math.cos(mus.night * Math.PI / 2);
  mus.nightBus.gain.value = Math.sin(mus.night * Math.PI / 2);
  mus.moodBus = c.createGain();
  mus.moodBus.gain.value = 1;
  mus.day.connect(mus.bus);
  mus.nightBus.connect(mus.bus);
  mus.moodBus.connect(mus.bus);
  const M = MOODS[mus.mood] || MOODS.normal;
  mus.hp = c.createBiquadFilter();
  mus.hp.type = 'highpass'; mus.hp.frequency.value = M.hp; mus.hp.Q.value = 0.6;
  mus.lp = c.createBiquadFilter();
  mus.lp.type = 'lowpass'; mus.lp.frequency.value = M.lp; mus.lp.Q.value = 0.6;
  mus.bus.connect(mus.hp); mus.hp.connect(mus.lp); mus.lp.connect(mus.duck);
  mus.duck.connect(master);
  const send = c.createGain();
  send.gain.value = 0.25;
  mus.duck.connect(send);
  send.connect(revIn);
}

function resetMusicState() {
  if (mus.timer) clearInterval(mus.timer);
  mus.timer = null;
  mus.on = false;
}

function startScheduler() {
  if (!ctx || !mus.bus || mus.on) return;
  mus.on = true;
  mus.step = 0;
  mus.next = ctx.currentTime + 0.12;
  const g = mus.bus.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(MUSIC_LEVEL, t + 1.5);
  if (!isOffline(ctx)) mus.timer = setInterval(musicTick, TICK_MS);
}

function musicTick() {
  try {
    if (!ctx || !mus.on) return;
    const ct = ctx.currentTime;
    if (mus.next < ct) {                               // tab was asleep: skip, stay on the grid
      const skip = Math.ceil((ct - mus.next) / stepDur());
      mus.step += skip;
      mus.next += skip * stepDur();
    }
    scheduleMusic(ct + LOOKAHEAD);
  } catch (e) {
    if (typeof console !== 'undefined' && console.debug) console.debug('[sfx] music', e);
  }
}

function scheduleMusic(until) {
  let guard = 0;
  while (mus.next < until && guard++ < 4096) {
    if (!muted) scheduleStep(mus.step, mus.next);
    mus.step++;
    mus.next += stepDur();
  }
}

// ---- song data

const CH = {
  C: [0, 4, 7], Dm: [2, 5, 9], Em: [4, 7, 11], F: [5, 9, 0], G: [7, 11, 2], G7: [7, 11, 2, 5],
  Am: [9, 0, 4], E: [4, 8, 11], E7: [4, 8, 11, 2],
};
const DAY_PROGS = [['C', 'Am', 'F', 'G'], ['F', 'G', 'Em', 'Am'], ['Dm', 'G', 'C', 'Am'], ['F', 'G7', 'C', 'C']];
const NIGHT_PROGS = [['Am', 'F', 'Dm', 'E'], ['Dm', 'E', 'Am', 'Am'], ['Dm', 'E', 'Am', 'F'], ['Dm', 'E7', 'Am', 'Am']];
const FORM = [
  { p: 0, mel: -1, brk: true },  // intro: arpeggio + oom-pah
  { p: 0, mel: 0 },
  { p: 1, mel: 1 },
  { p: 0, mel: 0, v: 1 },        // answer phrase
  { p: 2, mel: 2, brk: true },   // lighter break
  { p: 1, mel: 1, v: 1 },
  { p: 0, mel: 0 },
  { p: 3, mel: 3 },              // cadence
];
const DAY_SCALE = [67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];          // G4..C6, C major
const NIGHT_SCALE = [64, 65, 68, 69, 71, 72, 74, 76, 77, 80, 81];        // E4..A5, A harmonic minor
const DAY_RHY = [[0, 4, 8, 12], [0, 3, 6, 8, 12], [0, 2, 4, 8, 10, 12], [0, 4, 6, 8, 12, 14], [0, 6, 8, 12], [0, 3, 6, 10, 12], [0, 2, 4, 6, 8, 12]];
const DAY_END = [[0, 4, 8], [0, 3, 6, 8], [0, 2, 4, 8]];
const NIGHT_RHY = [[0, 6, 8], [0, 4, 8, 12], [0, 8, 12], [0, 6, 12], [0, 4, 8], [0, 3, 6, 8, 12]];
const NIGHT_END = [[0, 8], [0, 4, 8]];

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function nearestTone(scale, idx, pcs, r) {
  const dir = r() < 0.5 ? 1 : -1;
  for (let d = 0; d < scale.length; d++) {
    for (const sg of [dir, -dir]) {
      const j = idx + sg * d;
      if (j >= 0 && j < scale.length && pcs.includes(scale[j] % 12)) return j;
    }
  }
  return idx;
}

// A 4-bar melody: chord tones on strong beats, small steps in between.
function genMel(seedA, seedB, prog, scale, rhy, end) {
  const bars = [];
  let idx = 5;
  for (let b = 0; b < 4; b++) {
    const r = rng((b < 2 ? seedA : seedB) * 31 + b * 7 + 1);
    const tm = b === 3 ? end[Math.floor(r() * end.length)] : rhy[Math.floor(r() * rhy.length)];
    const pcs = CH[prog[b]];
    const notes = [];
    tm.forEach((s, k) => {
      const len = (tm[k + 1] ?? 16) - s;
      if (s % 8 === 0) idx = nearestTone(scale, idx, pcs, r);
      else {
        let d = [-2, -1, -1, 1, 1, 2][Math.floor(r() * 6)];
        if (idx > 8) d = -Math.abs(d);
        if (idx < 2) d = Math.abs(d);
        idx = clamp(idx + d, 0, scale.length - 1);
      }
      notes.push([s, scale[idx], len]);
    });
    if (b === 3) {
      idx = nearestTone(scale, idx, [pcs[0]], r);
      notes[notes.length - 1][1] = scale[idx];
    }
    bars.push(notes);
  }
  return bars;
}

const DAY_MEL = FORM.map((s) => (s.mel < 0 ? null : genMel(s.mel * 7 + 3, s.mel * 7 + 3 + (s.v || 0) * 13, DAY_PROGS[s.p], DAY_SCALE, DAY_RHY, DAY_END)));
const NIGHT_MEL = FORM.map((s) => (s.mel < 0 ? null : genMel(s.mel * 11 + 101, s.mel * 11 + 101 + (s.v || 0) * 17, NIGHT_PROGS[s.p], NIGHT_SCALE, NIGHT_RHY, NIGHT_END)));

// Chord pitch classes voiced upward from MIDI note `lo`.
const voicing = (pcs, lo) => pcs.slice(0, 3).map((pc) => lo + ((pc - (lo % 12) + 12) % 12)).sort((a, b) => a - b);
const bassNote = (pc) => 36 + pc + (pc < 4 ? 12 : 0);

// ---- instruments

function marimba(t, f, v, out, pan) {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.42, f0: f, gain: v, out, pan });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.07, f0: f * 3.93, gain: v * 0.26, out, pan });
}
function pizz(t, f, v, out, pan, dur = 0.2) {
  tone({ type: 'sawtooth', t, attack: 0.003, dur, f0: f, gain: v, out, pan, filter: { type: 'lowpass', Q: 1.2, pts: [[0, Math.min(f * 7, 5000)], [dur, f * 1.3]] } });
}
function mbass(t, f, v, out, dur = 0.28) {
  tone({ type: 'triangle', t, attack: 0.003, dur, f0: f, gain: v, out, filter: { type: 'lowpass', Q: 2, pts: [[0, 1000], [dur * 0.8, 220]] } });
  tone({ type: 'sine', t, attack: 0.003, dur: dur * 1.1, f0: f, gain: v * 0.45, out });
}
function shaker(t, v, out) { noise({ t, attack: 0.007, dur: 0.035, gain: v, type: 'highpass', freq: 6500, Q: 0.8, out, pan: 0.25 }); }
function hat(t, v, out) { noise({ t, attack: 0.0008, dur: 0.022, gain: v, type: 'highpass', freq: 8500, Q: 0.8, out, pan: -0.2 }); }
function clap(t, v, out) {
  noise({ t, attack: 0.001, dur: 0.012, gain: v * 0.7, type: 'bandpass', freq: 1400, Q: 1.2, out });
  noise({ t: t + 0.012, attack: 0.001, dur: 0.08, gain: v, type: 'bandpass', freq: 1500, Q: 1.1, out, rev: 0.25 });
}
function tom(t, f, v, out) {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.15, f0: f * 1.4, f1: f, glide: 0.05, gain: v, out });
  noise({ t, attack: 0.001, dur: 0.03, gain: v * 0.25, type: 'bandpass', freq: f * 3, Q: 2, out });
}
function glock(t, f, v, out, pan) {
  tone({ type: 'sine', t, attack: 0.001, dur: 0.3, f0: f, gain: v, out, pan });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.08, f0: f * 2.76, gain: v * 0.25, out, pan });
}
function celesta(t, f, v, out, pan) {
  tone({ type: 'sine', t, attack: 0.002, dur: 0.9, f0: f, gain: v, out, pan });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.35, f0: f * 2, gain: v * 0.3, out, pan });
  tone({ type: 'sine', t, attack: 0.001, dur: 0.1, f0: f * 3.01, gain: v * 0.1, out, pan });
}
function woodblock(t, f, v, out) {
  tone({ type: 'sine', t, attack: 0.0008, dur: 0.04, f0: f * 1.1, f1: f, glide: 0.01, gain: v, out });
  noise({ t, attack: 0.0005, dur: 0.012, gain: v * 0.5, type: 'bandpass', freq: f, Q: 8, out });
}
function pad(t, notes, v, out, dur) {
  for (const m of notes) {
    tone({ type: 'triangle', t, attack: dur * 0.35, dur: dur * 0.75, f0: mtof(m), detune: rand(-7, 7), gain: v, out, filter: { type: 'lowpass', freq: 900, Q: 0.5 } });
  }
}

// ---- the band

function scheduleStep(step, t0) {
  const bar = Math.floor(step / 16), s = step % 16;
  const secIdx = Math.floor((bar % 32) / 4), bib = bar % 4;
  const cycle = Math.floor(bar / 32);
  const t = t0 + (s % 2 ? stepDur() * SWING : 0);
  const ct = ctx.currentTime;
  const sec = FORM[secIdx];
  if (Math.cos(mus.night * Math.PI / 2) > 0.02 || ct < mus.dayUntil) dayStep(bar, s, t, sec, secIdx, bib, cycle);
  if (Math.sin(mus.night * Math.PI / 2) > 0.02 || ct < mus.nightUntil) nightStep(bar, s, t, sec, secIdx, bib, cycle);
  if (mus.mood !== 'normal') moodStep(bar, s, t, sec, bib);
}

// Extra layers for setMusicMood(): a low pulsing drone + bell for the Blood Moon,
// icy twinkles for Frost, four-on-the-floor drive for Rage.
function moodStep(bar, s, t, sec, bib) {
  const out = mus.moodBus, m = mus.mood;
  const pcs = CH[(mus.night >= 0.5 ? NIGHT_PROGS : DAY_PROGS)[sec.p][bib]];
  const root = bassNote(pcs[0]);
  if (m === 'bloodmoon') {
    if (s === 0) {
      tone({ type: 'sawtooth', t, attack: 0.25, dur: 16 * stepDur() * 0.7, f0: mtof(root - 12), gain: 0.05, out, filter: { type: 'lowpass', freq: 360, Q: 2 }, vibrato: { rate: 5, depth: 1 } });
      if (bar % 2 === 0) modal(t, mtof(root + 12), [[1, 1, 1.6], [2.4, 0.4, 0.8], [3.9, 0.2, 0.4]], { gain: 0.022, out });
    }
    if (s === 0 || s === 3) tone({ type: 'sine', t, attack: 0.003, dur: 0.14, f0: 80, f1: 46, glide: 0.08, gain: s ? 0.09 : 0.13, out });
  } else if (m === 'frost') {
    const r = rng(bar * 16 + s + 7)();
    if (s % 2 === 0 && r < 0.3) {
      const v = voicing(pcs, 84);
      tone({ type: 'sine', t, attack: 0.002, dur: 0.5, f0: mtof(v[Math.floor(r * 10) % 3]), gain: 0.028, out, pan: r * 2 - 0.3 });
    }
    if (s === 0 && bar % 2 === 0) sweep({ t, dur: 1.2, type: 'bandpass', Q: 0.8, fpts: [[0, 4500], [1.2, 6000]], gpts: [[0.5, 0.008], [1.2, 0]], out });
  } else if (m === 'rage') {
    if (s === 4 || s === 12) kick(t, 0.26, out);
    if (s % 4 === 2) hat(t, 0.07, out);
    if (s % 2 === 0) tone({ type: 'sawtooth', t, attack: 0.003, dur: 0.09, f0: mtof(root - 12), gain: 0.045, out, filter: { type: 'lowpass', freq: 700, Q: 1.5 } });
  }
}

function dayStep(bar, s, t, sec, secIdx, bib, cycle) {
  const out = mus.day, I = musI();
  const pcs = CH[DAY_PROGS[sec.p][bib]];
  const fill = bib === 3 && secIdx % 2 === 1;
  const brk = !!sec.brk;
  const odd = cycle % 2 === 1;

  // Drums.
  if (fill && s >= 12) {
    tom(t, [196, 165, 147, 123][s - 12], 0.26, out);
    if (s === 12) shaker(t, 0.07, out);
  } else {
    if (s === 0 || (!brk && s === 8) || (!brk && sec.v && s === 10) || (!brk && I > 0.6 && s === 14 && bib % 2)) kick(t, s === 0 ? 0.34 : 0.27, out);
    if (s % 2 === 0) shaker(t, (s % 4 === 2 ? 0.11 : 0.06) * (brk ? 0.7 : 1), out);
    else if (I > 0.3) shaker(t, 0.04 * I, out);
    if (I > 0.4 && !brk && s % 4 === 2) hat(t, 0.06 + 0.08 * I, out);
    if (I > 0.75 && !brk && s % 2 === 1) hat(t, 0.045, out);
    if (I > 0.55 && !brk && (s === 4 || s === 12)) clap(t, 0.12 + 0.1 * I, out);
  }

  // Plucky bass: the "oom".
  const root = bassNote(pcs[0]), fifth = root + 7;
  if (brk) {
    if (s === 0) mbass(t, mtof(root), 0.2, out, 0.5);
    if (s === 8) mbass(t, mtof(fifth), 0.16, out, 0.4);
  } else {
    const pat = odd ? [[0, root], [6, root], [8, fifth], [12, root + 12], [14, fifth]] : [[0, root], [8, fifth], [11, root], [14, root + 12]];
    for (const [ps, m] of pat) if (ps === s) mbass(t, mtof(m), ps === 0 ? 0.21 : 0.16, out);
    if (I > 0.5 && s === 3) mbass(t, mtof(root), 0.1, out, 0.12);
  }

  // Pizzicato chords: the "pah".
  if (s === 4 || s === 12 || (sec.v && s === 10 && !brk)) {
    voicing(pcs, 55).forEach((m, i) => pizz(t, mtof(m), 0.05, out, (i - 1) * 0.35));
  }

  // Marimba melody (doubled softly an octave up on alternate cycles).
  const mel = DAY_MEL[secIdx];
  if (mel) {
    for (const [ns, m] of mel[bib]) {
      if (ns === s) {
        marimba(t, mtof(m), 0.24, out, 0.1);
        if (odd) glock(t, mtof(m + 12), 0.04, out, -0.2);
      }
    }
  }

  // Glockenspiel arpeggio in the breaks and when things heat up.
  if ((brk || I > 0.7) && s % 2 === 0) {
    const arp = voicing(pcs, 72);
    const seq = [arp[0], arp[1], arp[2], arp[0] + 12, arp[2], arp[1], arp[0] + 12, arp[1] + 12];
    glock(t, mtof(seq[(s / 2) % 8]), brk ? 0.065 : 0.045, out, ((s / 2) % 2 ? 0.3 : -0.3));
  }
}

function nightStep(bar, s, t, sec, secIdx, bib, cycle) {
  const out = mus.nightBus, I = musI();
  const pcs = CH[NIGHT_PROGS[sec.p][bib]];
  const root = bassNote(pcs[0]);
  const brk = !!sec.brk;

  if (s === 0) {
    kick(t, 0.24, out, 105);
    mbass(t, mtof(root), 0.18, out, 0.7);
    pad(t, voicing(pcs, 57), 0.022, out, 16 * stepDur());
  }
  if (s === 8) {
    mbass(t, mtof(root + 7), 0.13, out, 0.5);
    if (I > 0.5) kick(t, 0.2, out, 105);
  }
  if (s === 4 || s === 12) woodblock(t, s === 4 ? 1650 : 1250, 0.06, out);   // tick... tock...
  if (I > 0.3 && s % 4 === 2) shaker(t, 0.03 + 0.04 * I, out);
  if (I > 0.6 && s % 2 === 1) hat(t, 0.035, out);
  if (I > 0.45 && (s === 6 || s === 14)) {
    const v = voicing(pcs, 64);
    pizz(t, mtof(v[(bar + s) % 3]), 0.045, out, 0.3, 0.15);
  }

  // Celesta melody.
  const mel = NIGHT_MEL[secIdx];
  if (mel) {
    for (const [ns, m] of mel[bib]) if (ns === s) celesta(t, mtof(m + 12), 0.085, out, -0.1);
  }
  // Music-box arpeggio in the quiet sections (and softly when intense).
  if ((brk || I > 0.75) && s % 2 === 0) {
    const arp = voicing(pcs, 69);
    const seq = [arp[0], arp[2], arp[1], arp[1] + 12, arp[0] + 12, arp[2], arp[1], arp[2]];
    celesta(t, mtof(seq[(s / 2) % 8] + 12), brk ? 0.03 : 0.02, out, (s / 2) % 2 ? 0.35 : -0.35);
  }
  // A friendly little ghost "oooOOooh" now and then.
  if (bar % 8 === 6 && s === 0) {
    const f = mtof(69 + (cycle % 2 ? 3 : 0));
    voice({
      t, dur: 1.5, gain: 0.05, type: 'triangle', attack: 0.4, shift: 1,
      pitch: [[0, f], [0.6, f * 1.5], [1.5, f * 1.33]],
      vowels: [[0, 'u'], [0.7, 'o'], [1.5, 'u']], vib: { rate: 5, depth: 7 }, out,
    });
  }
}

// ---- public music API

// Start the background music (waits for initAudio() if audio isn't running yet).
export function startMusic() {
  mus.wanted = true;
  try { if (ctx) startScheduler(); } catch (e) { /* ignore */ }
}

// Stop the music with a short fade.
export function stopMusic() {
  mus.wanted = false;
  try {
    resetMusicState();
    if (ctx && mus.bus) {
      const g = mus.bus.gain, t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(0, t, 0.08);
    }
  } catch (e) { /* ignore */ }
}

// Crossfade between day (0) and night (1) arrangements.
export function setMusicNight(a) {
  try {
    const prevDay = Math.cos(mus.night * Math.PI / 2), prevNight = Math.sin(mus.night * Math.PI / 2);
    mus.night = clamp(num(a, 0), 0, 1);
    const d = Math.cos(mus.night * Math.PI / 2), n = Math.sin(mus.night * Math.PI / 2);
    if (!ctx || !mus.day) return;
    const t = ctx.currentTime;
    if (d <= 0.02 && prevDay > 0.02) mus.dayUntil = t + 3;
    if (n <= 0.02 && prevNight > 0.02) mus.nightUntil = t + 3;
    mus.day.gain.setTargetAtTime(d, t, 0.5);
    mus.nightBus.gain.setTargetAtTime(n, t, 0.5);
  } catch (e) { /* ignore */ }
}

// 0..1: more layers (hi-hats, claps, arpeggios, busier bass) as the wave heats up.
export function setMusicIntensity(k) {
  mus.intensity = clamp(num(k, 0), 0, 1);
}

// Music mood: 'normal' | 'bloodmoon' | 'frost' | 'rage' (subtle tempo, tone and layer
// changes on top of the day/night arrangement). Unknown names mean 'normal'.
export function setMusicMood(name) {
  try {
    const key = Object.prototype.hasOwnProperty.call(MOODS, name) ? name : 'normal';
    mus.mood = key;
    const M = MOODS[key];
    mus.rate = M.rate;
    if (!ctx || !mus.lp) return;
    const t = ctx.currentTime;
    mus.lp.frequency.setTargetAtTime(M.lp, t, 0.4);
    mus.hp.frequency.setTargetAtTime(M.hp, t, 0.4);
  } catch (e) { /* ignore */ }
}

// Briefly lower the music under a big moment. amount 0..0.9, seconds = hold time.
export function duckMusic(amount = 0.5, seconds = 0.6) {
  try {
    if (!ctx || !mus.duck || rendering) return;
    const a = clamp(num(amount, 0.5), 0, 0.9), hold = clamp(num(seconds, 0.6), 0, 10);
    const t = testTime ?? ctx.currentTime;
    const g = mus.duck.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); }
    g.setTargetAtTime(1 - a, t, 0.03);
    g.setTargetAtTime(1, t + hold, 0.3);
  } catch (e) { /* ignore */ }
}

// ---------- v7: the castle, the manual Super Stomp and the ten new skeletons ----------
// Composed from the existing recipes so they share the same mix, voice cap and levels.
const later = (ms, f) => setTimeout(() => { try { f(); } catch (e) { /* ignore */ } }, ms);
export function playAttackWindup() { playRattle(); later(110, () => playBonelingSqueak()); }
export function playCastleHit(level = 1) {
  const k = Math.max(1, Math.min(3, level | 0));
  playStoneBreak(); playExplosion(0.45 + 0.25 * k); later(50, () => playArmorClang());
  if (k >= 2) later(140, () => playStoneBreak());
  if (k >= 3) later(220, () => playGroundBreak());
}
export function playCastleCollapse() {
  playGroundBreak(); playBigFall(); duckMusic(0.8, 2.2);
  later(220, () => playStoneBreak()); later(480, () => playExplosion(1.2)); later(760, () => playStoneBreak()); later(1100, () => playExhausted());
}
export function playCastleWarning() { playBossWarning(); }
export function playSuperActivate() { playZap(); playWhoosh(1); }
export function playBalloonPop() { playJellyPop(); }
export function playBalloonFloat() { playBubbleWobble(); }
export function playShieldBlock(hp = 1) { playArmorClang(); if (hp <= 0) later(60, () => playStoneBreak()); }
export function playPriestRevive() { playSummon(); later(150, () => playMageCast()); }
export function playBarrelRoll() { playRoll(); }
export function playBarrelBreak() { playPumpkinCrack(); later(70, () => playPoof()); }
export function playPogoBoing() { playJellySquish(); }
export function playNinjaDodge() { playPoof(); playWhoosh(0.8); }
export function playNinjaVanish() { playPoof(); }
export function playDrumBeat() { playBigStep(); }
export function playTotemTopple() { playRattle(); later(90, () => playBoneCollapse()); }
export function playCannonFire() { playExplosion(0.6); }
export function playCannonWhistle() { playMeteorWhistle(); }
export function playCannonImpact() { playMeteorImpact(); }
export function playFrostBurst() { playIceShatter(); }
export function playFreezeNearby() { playFreeze(); }

// v8f: stomped a glowing Magma Bones: a hiss of steam with a little thump
export function playSizzle() {
  if (!ctx) return;
  const t = ctx.currentTime + 0.005;
  noise({ t, attack: 0.004, dur: 0.45, gain: 0.22, type: 'highpass', freq: 3800, freqEnd: 2200, Q: 0.7 });
  noise({ t: t + 0.02, attack: 0.02, dur: 0.3, gain: 0.1, type: 'bandpass', freq: 6500, Q: 2 });
  thump({ t, f0: 140, f1: 60, glide: 0.05, dur: 0.08, gain: 0.12, drive: 1.2 });
}
export function playRockCrack() { playCrunch(0.7); }

// v8f: pausing the game freezes every sound (music too) until it carries on
export function setMusicPaused(on) { if (!ctx) return; try { on ? ctx.suspend() : ctx.resume(); } catch { /* ignore */ } }
