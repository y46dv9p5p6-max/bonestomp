// Offline render check for src/sfx.js (v5: bubble-pop level/punch/length checks for every
// kind and streak, title-foot, treasure-hoard sounds and mixes over the music; v6: level /
// length targets for the new skeleton, Super Stomp, perk-card and banner sounds, the Super
// Stomp must be the biggest hit, and an army-fight and a card-pick mix over the music).
// Usage: node tools/sfx-test.js [outDir]   (default outDir: <tmp>/bonestomp-sfx)
//        ONLY=playSuperStomp,playKegBoom node tools/sfx-test.js   (just those + their v6 checks)
// Serves the project folder, opens a tiny page in headless Chromium that imports
// src/sfx.js, pre-renders the buffer bank (_prerender), then renders every sound
// both from buffers ("pre", what the game plays once ready) and as live synthesis
// ("live", the fallback) into an OfflineAudioContext, plus stress mixes and music.
// Writes WAVs and reports peak / RMS per sound. Fails (exit 1) if anything throws,
// clips (peak >= 0.98), is silent or produces NaN; also prints the share of energy
// above 6 kHz / below 120 Hz per sound, runs stress mixes (incl. the v4 chaos mix), a
// density check (crowd-aware levels must tame an 8-kill stack) and every music mood.
// Finally a realtime check: a real
// AudioContext, initAudio(), wait for the background pre-render, play everything
// (panned with withPan), and make sure nothing throws and voices stay capped.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const root = path.resolve(__dirname, '..');
const outDir = process.argv[2] || path.join(os.tmpdir(), 'bonestomp-sfx');
fs.mkdirSync(outDir, { recursive: true });

const PAGE = `<!doctype html><meta charset="utf-8"><body><script type="module">
import * as sfx from '/src/sfx.js';
window.sfx = sfx; window.ready = true;
</script></body>`;

// [export name, list of argument lists (each rendered 1.6 s apart)]
const BUB_KINDS = ['heart', 'magnet', 'freeze', 'mega', 'bomb', 'clock', 'double'];
const SOUNDS = [
  ['playStomp', [[0.7], [1.2], [2]]],
  ['playWhoosh', [[0], [0.5], [1]]],
  ['playBoneCollapse', [[], []]],
  ['playCrunch', [[0], [0.6], [1]]],
  ['playCoinPop', [[0], [3], [7], [10], [14], [30]]],
  ['playCoinCollect', [[0], [3], [7]]],
  ['playHitstop', [[]]],
  ['playClink', [[]]],
  ['playOuch', [[], []]],
  ['playSpikes', [[]]],
  ['playSpikeHurt', [[]]],
  ['playHop', [[]]],
  ['playHopperCrack', [[]]],
  ['playShroomSquish', [[]]],
  ['playSplit', [[]]],
  ['playBruteRoar', [[]]],
  ['playArmorClang', [[1], [2], [3]]],
  ['playBruteFall', [[]]],
  ['playBossWarning', [[]]],
  ['playGraveRumble', [[]]],
  ['playMultiKill', [[2], [3], [4], [7]]],
  ['playComboTier', [[1], [2], [3], [4], [5]]],
  ['playBuy', [[]]],
  ['playDeny', [[]]],
  ['playHover', [[]]],
  ['playLineCross', [[]]],
  ['playLevelUp', [[]]],
  // existing exports used by main.js / enemies.js
  ['playRattle', [[]]], ['playReassemble', [[]]], ['playExhausted', [[]]], ['playUpgrade', [[]]],
  ['playClick', [[]]], ['playNightfall', [[]]], ['playDawn', [[]]], ['playTurtleGrunt', [[]]],
  ['playShell', [[]]], ['playFlip', [[]]], ['playPoof', [[]]], ['playAlarm', [[]]],
  ['playWave', [[]]], ['playCleared', [[]]],
  ['playBoneHit', [[], []]], ['playStoneHit', [[]]], ['playJellySquish', [[0], [0.8]]], ['playJellyPop', [[]]],
  ['playSpikes', [[]]], ['playBite', [[]]], ['playGem', [[]]], ['playCoin', [[]]], ['playStoneBreak', [[]]],
  // v3: new enemies, ground, events, UI
  ['playGhostWoo', [[]]], ['playGhostPhase', [[1], [0]]], ['playGhostPop', [[], []]],
  ['playBatFlap', [[], []]], ['playBatScreech', [[]]], ['playBatSplat', [[], []]],
  ['playDig', [[], []]], ['playMolePop', [[]]], ['playMoleBonk', [[], []]],
  ['playFuse', [[]]], ['playExplosion', [[0.5], [1], [2]]], ['playChain', [[]]],
  ['playCrack', [[1], [2], [3]]], ['playGroundBreak', [[]]], ['playChest', [[]]], ['playGeyser', [[]]],
  ['playSinkhole', [[]]], ['playFall', [[]]], ['playLava', [[]]], ['playBonePit', [[]]],
  ['playEventStart', [[]]], ['playCoinRain', [[]]], ['playThunder', [[]]], ['playZap', [[]]],
  ['playGoldShimmer', [[]]], ['playGnomeBonk', [[], []]], ['playTreeOpen', [[]]],
  // v4: core feedback
  ['playKill', [[0.5], [1], [1.4], [2]]],
  // v4: skeleton family
  ['playKnightClang', [[], []]], ['playBigStep', [[], [], []]], ['playBigFall', [[]]],
  ['playBonelingSqueak', [[], []]], ['playMageCast', [[]]], ['playTeleport', [[], []]],
  ['playBark', [[], []]], ['playYelp', [[]]], ['playKingRoar', [[]]], ['playSummon', [[]]],
  // v4: critters
  ['playPumpkinCrack', [[], []]], ['playPumpkinSplat', [[], []]], ['playRoll', [[]]],
  ['playSlimeSquelch', [[0.5], [1], [2]]], ['playSlimeSplit', [[]]], ['playHandEmerge', [[]]],
  ['playHandGrab', [[], []]], ['playMimicChomp', [[], []]], ['playMimicBurst', [[]]],
  // v4: power-ups
  ['playPowerSpawn', [[]]],
  ['playPowerUp', [['heart'], ['magnet'], ['freeze'], ['mega'], ['clock'], ['double'], ['bogus']]],
  ['playIceShatter', [[], []]], ['playFreeze', [[]]], ['playMagnet', [[]]], ['playRageStart', [[]]], ['playRageEnd', [[]]],
  // v4: events
  ['playMeteorWhistle', [[]]], ['playMeteorImpact', [[]]], ['playBloodMoon', [[]]], ['playWind', [[]]],
  ['playGiftDrop', [[]]], ['playGiftOpen', [[]]], ['playShrine', [[]]], ['playWaveModifier', [[]]], ['playJackpot', [[]]],
  // v5: soap-bubble power-ups (every kind, then streaks 0..5 + bad input), title foot, treasure hoard
  ['playBubblePop', BUB_KINDS.map((k) => [k])],
  ['playBubblePop', [0, 1, 2, 3, 4, 5].map((s) => ['heart', s]).concat([['double', 3], ['freeze', 5], ['bogus', 2], ['mega', 99], ['clock', -3]]), 'playBubblePop_streaks'],
  ['playBubbleSpawn', [[], [], []]], ['playBubbleWobble', [[], []]],
  ['playFootBoop', [[], [], [], []]], ['playFootTickle', [[], []]], ['playBattleStart', [[]]],
  ['playLootGrab', [[], []]], ['playLootRun', [[], []]], ['playLootSaved', [[], []]], ['playLootLost', [[]]],
  ['playNoStomp', [[], []]], ['playGoldenHit', [[1], [2], [3], ['x']]],
  // v6: archer, bomber, digger, bone rider, Super Stomp, perk cards, banners (incl. bad input)
  ['playBowDraw', [[], []]], ['playArrowShoot', [[], [], []]], ['playArrowHitFoot', [[], []]], ['playArrowMiss', [[], []]],
  ['playKegFuse', [[]]], ['playKegBoom', [[0.6], [1], [1.6], ['x'], [99]]],
  ['playShovelDig', [[], [], []]], ['playDiggerPop', [[], []]], ['playRiderKnockoff', [[], []]], ['playGallop', [[], [], []]],
  ['playSuperCharge', [[0], [0.25], [0.5], [0.75], [1], ['bad'], [-1], [7]]], ['playSuperReady', [[]]], ['playSuperStomp', [[], []]],
  ['playCardsAppear', [[]]], ['playCardHover', [[], [], []]], ['playCardPick', [[], []]], ['playPerkRare', [[]]],
  ['playBannerWhoosh', [[], [], []]],
];
// v6 level / length targets for one call: [rms100 min, max (dB), length min, max (s, to -50 dBFS), args].
// Loud moments sit near the battle start (-9 dB) / explosion; UI ticks and frequent cues stay far below.
const V6 = {
  playBowDraw: [-34, -22, 0.4, 0.8], playArrowShoot: [-30, -18, 0.2, 0.7], playArrowHitFoot: [-24, -13, 0.4, 0.9],
  playArrowMiss: [-32, -19, 0.15, 0.6], playKegFuse: [-34, -24, 1.0, 1.4],
  playKegBoom: [-12, -6.5, 1.0, 2.3, [1]], playKegBoom_small: [-15, -8, 0.9, 2.3, [0.6]], playKegBoom_big: [-10, -5.5, 1.1, 2.5, [1.6]],
  playShovelDig: [-38, -26, 0.15, 0.45], playDiggerPop: [-26, -15, 0.4, 1.0], playRiderKnockoff: [-27, -15, 0.45, 1.0],
  playGallop: [-38, -26, 0.1, 0.35], playSuperCharge: [-46, -32, 0.03, 0.2, [0.5]], playSuperReady: [-24, -14, 0.8, 1.4],
  playSuperStomp: [-10, -6, 1.7, 2.8], playCardsAppear: [-30, -18, 0.5, 1.0], playCardHover: [-50, -36, 0.02, 0.12],
  playCardPick: [-21, -12, 0.8, 1.4], playPerkRare: [-24, -13, 1.0, 1.8], playBannerWhoosh: [-40, -28, 0.2, 0.6],
};
const GAPS = { playExplosion: 2.4, playThunder: 3.2, playBigFall: 2.0, playKingRoar: 1.8, playMeteorWhistle: 1.8,
  playMeteorImpact: 2.4, playBloodMoon: 2.8, playWind: 2.0, playShrine: 2.2, playJackpot: 2.6, playMimicBurst: 1.8,
  playBubblePop: 1.8, playBattleStart: 2.4, playSuperStomp: 3.0, playKegBoom: 2.6, playPerkRare: 2.0, playSuperReady: 1.8,
  playKegFuse: 1.8, playCardPick: 1.6 };
// ONLY=playSuperStomp,playKegBoom node tools/sfx-test.js  -> just those sounds + the v6 checks (quick iteration).
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;

function wav(b64, sr) {
  const pcm = Buffer.from(b64, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const srv = http.createServer((q, s) => {
  const url = decodeURIComponent(q.url.split('?')[0]);
  if (url === '/__sfxtest.html') { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(PAGE); return; }
  const p = path.join(root, url);
  if (!p.startsWith(root)) { s.writeHead(403); s.end(); return; }
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); });
}).listen(0, async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const pg = await b.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[sfx]')) errs.push('console: ' + m.text()); });
  await pg.goto(`http://localhost:${srv.address().port}/__sfxtest.html`);
  await pg.waitForFunction(() => window.ready);

  // Render helper inside the page. job: {kind:'sound'|'mix'|'music', ...}
  await pg.evaluate(() => {
    const SR = 44100;
    function stats(buf) {
      const L = buf.getChannelData(0), R = buf.getChannelData(1);
      let peak = 0, sum = 0, maxWin = 0, win = 0, maxAt = 0, lastLoud = 0;
      const W = Math.floor(SR * 0.1);
      for (let i = 0; i < L.length; i++) {
        const e = (L[i] * L[i] + R[i] * R[i]) / 2;
        peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
        sum += e; win += e;
        if (i >= W) { const j = i - W; win -= (L[j] * L[j] + R[j] * R[j]) / 2; }
        if (win > maxWin) { maxWin = win; maxAt = Math.max(0, i - W) / SR; }
        if (Math.abs(L[i]) > 0.003 || Math.abs(R[i]) > 0.003) lastLoud = i / SR;   // -50 dBFS
      }
      let nan = false;
      for (let i = 0; i < L.length; i += 97) if (!Number.isFinite(L[i])) { nan = true; break; }
      // Spectral balance of the mono sum: share of energy above 6 kHz (harshness) and below 120 Hz (sub).
      const bq = (type, f0) => {
        const w = 2 * Math.PI * f0 / SR, c = Math.cos(w), al = Math.sin(w) / (2 * 0.707);
        const b = type === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [(1 - c) / 2, 1 - c, (1 - c) / 2];
        const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0, e = 0;
        for (let i = 0; i < L.length; i++) {
          const x = (L[i] + R[i]) / 2;
          const y = (b[0] * x + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0;
          x2 = x1; x1 = x; y2 = y1; y1 = y; e += y * y;
        }
        return e;
      };
      let tot = 0;
      for (let i = 0; i < L.length; i++) { const x = (L[i] + R[i]) / 2; tot += x * x; }
      const hi = tot > 0 ? bq('hp', 6000) / tot : 0, lo = tot > 0 ? bq('lp', 120) / tot : 0;
      return { peak, rms: Math.sqrt(sum / L.length), rms100: Math.sqrt(Math.max(0, maxWin) / W), maxAt, lastLoud, nan, hi, lo };
    }
    function encode(buf) {
      const L = buf.getChannelData(0), R = buf.getChannelData(1);
      const out = new Int16Array(L.length * 2);
      for (let i = 0; i < L.length; i++) {
        out[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767;
        out[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
      }
      const bytes = new Uint8Array(out.buffer);
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }
    window.render = async (job) => {
      const sfx = window.sfx;
      const dur = job.dur;
      const ctx = new OfflineAudioContext(2, Math.ceil(SR * dur), SR);
      sfx._usePre(job.pre !== false);
      const thrown = [];
      if (job.kind === 'music') {
        sfx.stopMusic();
        sfx.setMusicMood(job.mood || 'normal');
        sfx.setMusicNight(job.night);
        sfx.setMusicIntensity(job.intensity);
        sfx.initAudio(ctx);
        sfx.startMusic();
        sfx._musicScheduleUntil(dur - 0.5);
      } else {
        sfx.stopMusic();
        if (job.music) { sfx.setMusicMood('normal'); sfx.setMusicNight(job.music.night || 0); sfx.setMusicIntensity(job.music.intensity || 0); }
        sfx.initAudio(ctx);
        if (job.music) { sfx.startMusic(); sfx._musicScheduleUntil(dur - 0.3); }
        for (const [time, name, args] of job.calls) {
          sfx._setTestTime(time);
          if (name === 'PANL' || name === 'PANR') {
            sfx.withPan(name === 'PANL' ? -1 : 1, () => { sfx.playCrunch(0.7); sfx.playStomp(1.2); });
            continue;
          }
          if (typeof sfx[name] !== 'function') { thrown.push('missing export ' + name); continue; }
          try { sfx[name](...args); } catch (e) { thrown.push(name + ': ' + e.message); }
        }
        sfx._setTestTime(null);
      }
      const buf = await ctx.startRendering();
      if (job.music) sfx.stopMusic();
      return { ...stats(buf), thrown, b64: job.wav ? encode(buf) : null, sr: SR };
    };
  });

  const results = [];
  let bad = 0;
  const run = async (label, job) => {
    const r = await pg.evaluate((j) => window.render(j), job);
    if (r.b64) fs.writeFileSync(path.join(outDir, label + '.wav'), wav(r.b64, r.sr));
    const flags = [];
    if (r.thrown.length) flags.push('THROWS ' + r.thrown.join('; '));
    if (r.nan) flags.push('NaN');
    if (r.peak >= 0.98) flags.push('CLIPS');
    if (r.peak < 0.01) flags.push('SILENT');
    if (flags.length) bad++;
    if (r.hi > 0.3) flags.push('(bright)');                 // informational only
    const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf').padStart(6);
    const pc = (v) => (100 * v).toFixed(0).padStart(3) + '%';
    console.log(`${label.padEnd(30)} peak ${r.peak.toFixed(3)} (${db(r.peak)} dB)  rms100 ${db(r.rms100)} dB  rms ${db(r.rms)} dB  >6k ${pc(r.hi)} <120 ${pc(r.lo)}  ${flags.join(' ')}`);
    results.push({ label, ...r, b64: undefined });
  };

  // Pre-render the buffer bank once (as initAudio() does in the game).
  const pre = await pg.evaluate(async () => {
    const t0 = performance.now();
    await window.sfx._prerender(44100);
    return { ms: performance.now() - t0, ...window.sfx._preStats() };
  });
  console.log(`pre-render: ${pre.keys}/${pre.recipes} keys in ${pre.ms.toFixed(0)} ms, ${(pre.bytes / 1048576).toFixed(1)} MB`);
  if (pre.keys !== pre.recipes) { console.log('PRE-RENDER INCOMPLETE'); bad++; }

  for (const [name, variants, label = name] of SOUNDS) {
    if (ONLY && !ONLY.includes(name)) continue;
    const GAP = GAPS[name] || 1.6;
    const calls = variants.map((args, i) => [0.05 + i * GAP, name, args]);
    await run(label, { kind: 'sound', calls, dur: 0.05 + variants.length * GAP + 0.4, wav: true });
    await run(label + '~live', { kind: 'sound', calls, dur: 0.05 + variants.length * GAP + 0.4, wav: true, pre: false });
  }

  // v6: level, length and peak of every new sound (one call each, buffers and live), the Super
  // Stomp must be the biggest hit (louder than the keg boom and the battle start), and the
  // frequent cues (gallop, dig, charge tick, card hover, banner) must stay well under the action.
  const v6Rows = [], v6Lvl = {};
  for (const pre of [true, false]) {
    for (const [label, [lo, hi, lmin, lmax, args = []]] of Object.entries(V6)) {
      const name = label.split('_')[0];
      if (ONLY && !ONLY.includes(name)) continue;
      const r = await pg.evaluate((j) => window.render(j), { kind: 'sound', calls: [[0.05, name, args]], dur: 3.2, pre });
      const db = 20 * Math.log10(r.rms100 || 1e-9), len = r.lastLoud - 0.05;
      const ok = !r.thrown.length && !r.nan && r.peak < 0.98 && db >= lo && db <= hi && len >= lmin && len <= lmax;
      if (!ok) bad++;
      if (pre) v6Lvl[label] = db;
      v6Rows.push(`${(pre ? 'pre ' : 'live') + ' ' + label.padEnd(20)} rms100 ${db.toFixed(1).padStart(6)} dB [${lo}..${hi}]  peak ${r.peak.toFixed(2)}  len ${len.toFixed(2)} s [${lmin}..${lmax}]  >6k ${(100 * r.hi).toFixed(0)}% <120 ${(100 * r.lo).toFixed(0)}%${ok ? '' : '  <-- FAIL ' + r.thrown.join(';')}`);
    }
  }
  if (v6Rows.length) console.log('v6 levels:\n  ' + v6Rows.join('\n  '));
  if (v6Lvl.playSuperStomp !== undefined && v6Lvl.playKegBoom !== undefined) {
    const bs = await pg.evaluate((j) => window.render(j), { kind: 'sound', calls: [[0.05, 'playBattleStart', []]], dur: 2.4 });
    const bsDb = 20 * Math.log10(bs.rms100);
    const okBig = v6Lvl.playSuperStomp > v6Lvl.playKegBoom_big - 0.3 && v6Lvl.playSuperStomp >= bsDb - 0.5;
    console.log(`super stomp is the biggest hit: ${okBig ? 'OK' : 'FAILED'} (super ${v6Lvl.playSuperStomp.toFixed(1)} dB, keg boom 1/1.6 ${v6Lvl.playKegBoom.toFixed(1)}/${v6Lvl.playKegBoom_big.toFixed(1)} dB, battle start ${bsDb.toFixed(1)} dB)`);
    if (!okBig) bad++;
  }
  if (ONLY) {
    if (errs.length) { console.log(errs.join('\n')); bad += errs.length; }
    console.log(bad ? `\n${bad} problem(s)` : '\nall sounds OK');
    await b.close(); srv.close();
    process.exit(bad ? 1 : 0);
  }

  // Bubble pop (the hero sound): every kind and streak, buffers and live, one call per render.
  // Loudest 100 ms must sit around -12..-9 dB rms (allowed -13.5..-8), start within the first
  // 120 ms (the punch comes first), and the whole pop must be 0.8..1.6 s long (to -50 dBFS).
  const bubRows = [];
  for (const pre of [true, false]) {
    for (const k of BUB_KINDS) {
      for (const s of [0, 2, 3, 5]) {
        const r = await pg.evaluate((j) => window.render(j), { kind: 'sound', calls: [[0.05, 'playBubblePop', [k, s]]], dur: 2.2, pre });
        const db = 20 * Math.log10(r.rms100 || 1e-9), at = r.maxAt - 0.05, len = r.lastLoud - 0.05;
        const ok = !r.thrown.length && !r.nan && r.peak < 0.98 && db >= -13.5 && db <= -8 && at < 0.12 && len >= 0.8 && len <= 1.6;
        if (!ok) bad++;
        bubRows.push(`${(pre ? 'pre ' : 'live') + ' ' + k.padEnd(6)} s${s}: rms100 ${db.toFixed(1)} dB @${(at * 1000).toFixed(0).padStart(3)} ms  peak ${r.peak.toFixed(2)}  len ${len.toFixed(2)} s${ok ? '' : '  <-- FAIL'}`);
      }
    }
  }
  console.log('bubble pop levels:\n  ' + bubRows.join('\n  '));
  // playPowerUp('bomb') adds nothing (the explosion has its own sound).
  const bomb = await pg.evaluate((j) => window.render(j), { kind: 'sound', calls: [[0.05, 'playPowerUp', ['bomb']]], dur: 0.5, pre: false });
  console.log(`powerUp bomb silent: ${bomb.peak < 1e-4 ? 'OK' : 'FAILED'} (peak ${bomb.peak.toExponential(1)})`);
  if (bomb.peak >= 1e-4 || bomb.thrown.length) bad++;

  // v5 mixes over the music: a bubble combo in a fight, the title screen into the battle, loot chaos.
  const combo = [];
  BUB_KINDS.slice(0, 6).forEach((k, i) => {
    const t = 0.3 + i * 0.32;
    combo.push([t - 0.02, 'playStomp', [1.2]], [t, 'playBubblePop', [k, i]], [t + 0.15, 'playPowerUp', [k]], [t + 0.05, 'playKill', [1]], [t + 0.05, 'playBoneCollapse', []]);
  });
  combo.push([0.1, 'playBubbleSpawn', []], [0.2, 'playBubbleWobble', []], [0.25, 'playBubbleWobble', []], [1.0, 'playMultiKill', [4]], [1.2, 'playGoldenHit', [1]], [1.6, 'playGoldenHit', [2]]);
  await run('MIX_bubble_combo', { kind: 'sound', calls: combo, dur: 3.4, wav: true, music: { night: 0, intensity: 0.8 } });
  const title = [[0.3, 'playFootBoop', []], [0.6, 'playFootBoop', []], [0.8, 'playFootBoop', []], [1.1, 'playFootTickle', []], [1.9, 'playFootBoop', []], [2.3, 'playBattleStart', []], [2.4, 'playWave', []]];
  await run('MIX_title_battle', { kind: 'sound', calls: title, dur: 4.4, wav: true, music: { night: 0, intensity: 0.2 } });
  const loot = [];
  for (let i = 0; i < 6; i++) loot.push([0.1 + i * 0.12, 'playLootGrab', []], [0.2 + i * 0.12, 'playLootRun', []]);
  for (let i = 0; i < 5; i++) loot.push([0.9 + i * 0.2, 'playStomp', [1.2]], [0.9 + i * 0.2, 'playKill', [1]], [0.92 + i * 0.2, 'playLootSaved', []]);
  loot.push([1.2, 'playNoStomp', []], [2.2, 'playLootLost', []], [2.5, 'playBubblePop', ['double', 4]], [2.65, 'playPowerUp', ['double']]);
  await run('MIX_loot_chaos', { kind: 'sound', calls: loot, dur: 4.2, wav: true, music: { night: 1, intensity: 1 } });
  // v6 mixes over the music: a skeleton-army fight into a Super Stomp, and a perk-card pick.
  const army = [[0.05, 'playBannerWhoosh', []]];
  for (let i = 0; i < 4; i++) army.push([0.1 + i * 0.25, 'playBowDraw', []], [0.6 + i * 0.25, 'playArrowShoot', []], [0.75 + i * 0.25, i % 2 ? 'playArrowMiss' : 'playArrowHitFoot', []]);
  for (let i = 0; i < 8; i++) army.push([0.1 + i * 0.13, 'playGallop', []], [0.15 + i * 0.2, 'playShovelDig', []]);
  army.push([0.2, 'playKegFuse', []], [1.4, 'playKegBoom', [1.2]], [1.5, 'playKegBoom', [0.7]], [0.9, 'playDiggerPop', []], [1.1, 'playRiderKnockoff', []]);
  for (let i = 0; i < 6; i++) army.push([0.3 + i * 0.2, 'playStomp', [1.2]], [0.3 + i * 0.2, 'playKill', [1]], [0.3 + i * 0.2, 'playBoneCollapse', []], [0.32 + i * 0.2, 'playSuperCharge', [i / 5]]);
  army.push([1.6, 'playSuperReady', []], [1.7, 'playBannerWhoosh', []], [2.8, 'playWhoosh', [1]], [2.95, 'playSuperStomp', []], [2.97, 'playMultiKill', [7]]);
  for (let i = 0; i < 7; i++) army.push([2.96 + i * 0.01, 'playCrunch', [0.9]], [2.96 + i * 0.01, 'playBoneCollapse', []], [3.05 + i * 0.07, 'playCoinPop', [i + 4]]);
  await run('MIX_v6_army', { kind: 'sound', calls: army, dur: 5.6, wav: true, music: { night: 1, intensity: 1 } });
  const cards = [[0.1, 'playBannerWhoosh', []], [0.3, 'playCardsAppear', []]];
  for (let i = 0; i < 6; i++) cards.push([0.9 + i * 0.12, 'playCardHover', []]);
  cards.push([1.8, 'playCardPick', []], [1.8, 'playPerkRare', []], [3.6, 'playCardsAppear', []], [4.3, 'playCardHover', []], [4.6, 'playCardPick', []]);
  await run('MIX_v6_cards', { kind: 'sound', calls: cards, dur: 6.2, wav: true, music: { night: 0, intensity: 0.3 } });
  // withPan: hard left / hard right must land in one channel.
  await run('PAN_left_right', { kind: 'sound', calls: [[0.05, 'PANL', []], [0.8, 'PANR', []]], dur: 1.6, wav: true });
  // Layering stress tests.
  const mix = [
    [0.05, 'playWhoosh', [1]], [0.2, 'playStomp', [2]], [0.2, 'playCrunch', [1]], [0.2, 'playBoneCollapse', []],
    [0.21, 'playCrunch', [0.6]], [0.22, 'playMultiKill', [5]], [0.25, 'playCoinPop', [8]], [0.32, 'playCoinPop', [9]],
    [0.39, 'playCoinPop', [10]], [0.4, 'playComboTier', [5]], [0.45, 'playHitstop', []], [0.5, 'playBruteFall', []],
    [0.5, 'playArmorClang', [1]], [0.6, 'playBossWarning', []],
    [0.3, 'playExplosion', [2]], [0.35, 'playExplosion', [1]], [0.4, 'playChain', []], [0.45, 'playGroundBreak', []],
    [0.5, 'playThunder', []], [0.55, 'playZap', []], [0.6, 'playGhostPop', []], [0.62, 'playMoleBonk', []],
  ];
  for (let i = 0; i < 20; i++) mix.push([0.8 + i * 0.04, 'playCoinCollect', [i]]);
  await run('MIX_big_moment', { kind: 'sound', calls: mix, dur: 3, wav: true });
  const rapid = [];
  for (let i = 0; i < 12; i++) rapid.push([0.05 + i * 0.12, 'playStomp', [1.2]], [0.05 + i * 0.12, 'playBoneCollapse', []], [0.06 + i * 0.12, 'playCoinPop', [i]]);
  await run('MIX_rapid_stomps', { kind: 'sound', calls: rapid, dur: 2.2, wav: true });
  // v4 chaos: a 6-kill super stomp with every new enemy dying at once, power-ups, events.
  const chaos = [[0.05, 'playWhoosh', [1]], [0.2, 'playStomp', [2]], [0.2, 'playHitstop', []], [0.21, 'playMultiKill', [6]]];
  ['playBoneCollapse', 'playCrunch', 'playPumpkinSplat', 'playSlimeSquelch', 'playKnightClang', 'playMimicBurst'].forEach((n, i) => {
    chaos.push([0.2 + i * 0.004, n, n === 'playCrunch' ? [0.9] : n === 'playSlimeSquelch' ? [1.6] : []]);
    chaos.push([0.2 + i * 0.004, 'playKill', [0.6 + i * 0.25]]);
    chaos.push([0.26 + i * 0.06, 'playCoinPop', [i + 5]]);
  });
  chaos.push([0.3, 'playBigFall', []], [0.35, 'playComboTier', [5]], [0.4, 'playMeteorImpact', []], [0.45, 'playIceShatter', []],
    [0.5, 'playPowerUp', ['mega']], [0.55, 'playJackpot', []], [0.6, 'playKingRoar', []], [0.7, 'playBigStep', []], [0.75, 'playRoll', []]);
  for (let i = 0; i < 16; i++) chaos.push([1.0 + i * 0.05, 'playCoinCollect', [i]]);
  for (let i = 0; i < 8; i++) chaos.push([1.0 + i * 0.15, 'playStomp', [1.2]], [1.0 + i * 0.15, 'playKill', [1]], [1.0 + i * 0.15, 'playBoneCollapse', []]);
  await run('MIX_v4_chaos', { kind: 'sound', calls: chaos, dur: 3.6, wav: true });

  // Density check: 8 kills in one instant (crunch + kill confirm each) with the crowd-aware
  // levels on vs off: the stack must come out clearly quieter (less mush, less limiter pumping).
  const many = [];
  for (let i = 0; i < 8; i++) many.push([0.05, 'playCrunch', [0.9]], [0.05, 'playKill', [1]], [0.05, 'playBoneCollapse', []]);
  // Measured with the master compressor/limiter bypassed (linear), then with them on (no clip).
  await pg.evaluate(() => window.sfx._dynamics(false));
  const dOn = await pg.evaluate((j) => window.render(j), { kind: 'sound', dur: 1, calls: many });
  await pg.evaluate(() => window.sfx._density(false));
  const dOff = await pg.evaluate((j) => window.render(j), { kind: 'sound', dur: 1, calls: many });
  await pg.evaluate(() => { window.sfx._density(true); window.sfx._dynamics(true); });
  const dReal = await pg.evaluate((j) => window.render(j), { kind: 'sound', dur: 1, calls: many });
  const dens = dOn.rms100 / dOff.rms100;
  const okDens = dens < 0.7 && dReal.peak < 0.98 && !dReal.nan;
  console.log(`density check ${okDens ? 'OK' : 'FAILED'}: 8-kill stack (pre-dynamics) rms100 ${(20 * Math.log10(dens)).toFixed(1)} dB vs no density control, peak ${dOn.peak.toFixed(2)} vs ${dOff.peak.toFixed(2)}; through limiter peak ${dReal.peak.toFixed(3)}`);
  if (!okDens) bad++;

  // Music: 16 bars each (106 BPM -> ~36 s).
  const bars16 = 16 * 4 * 60 / 106 + 1;
  await run('MUSIC_day', { kind: 'music', night: 0, intensity: 0, dur: bars16, wav: true });
  await run('MUSIC_day_intense', { kind: 'music', night: 0, intensity: 1, dur: bars16 / 2, wav: true });
  await run('MUSIC_night', { kind: 'music', night: 1, intensity: 0, dur: bars16, wav: true });
  await run('MUSIC_night_intense', { kind: 'music', night: 1, intensity: 1, dur: bars16 / 2, wav: true });
  await run('MUSIC_mood_bloodmoon', { kind: 'music', night: 1, intensity: 0.5, mood: 'bloodmoon', dur: bars16 / 2, wav: true });
  await run('MUSIC_mood_frost', { kind: 'music', night: 0, intensity: 0.3, mood: 'frost', dur: bars16 / 2, wav: true });
  await run('MUSIC_mood_rage', { kind: 'music', night: 0, intensity: 0.2, mood: 'rage', dur: bars16 / 2, wav: true });
  await run('MUSIC_mood_rage_night', { kind: 'music', night: 1, intensity: 0.2, mood: 'rage', dur: bars16 / 4, wav: true });

  // Pan check: the left hit must be (almost) silent on the right and vice versa.
  const panStats = await pg.evaluate(async () => {
    const sfx = window.sfx, SR = 44100;
    const ctx = new OfflineAudioContext(2, SR * 1.6, SR);
    sfx.stopMusic(); sfx._usePre(true); sfx.initAudio(ctx);
    sfx._setTestTime(0.05); sfx.withPan(-1, () => sfx.playCrunch(0.7));
    sfx._setTestTime(0.85); sfx.withPan(1, () => sfx.playBoneCollapse());
    sfx._setTestTime(null);
    const b = await ctx.startRendering();
    const e = (ch, a, z) => { const d = b.getChannelData(ch); let s = 0; for (let i = a * SR; i < z * SR; i++) s += d[i] * d[i]; return s; };
    return { lFirst: e(0, 0, 0.8), rFirst: e(1, 0, 0.8), lSecond: e(0, 0.8, 1.6), rSecond: e(1, 0.8, 1.6) };
  });
  const okPan = panStats.lFirst > 20 * panStats.rFirst && panStats.rSecond > 20 * panStats.lSecond;
  console.log('withPan check', okPan ? 'OK' : 'FAILED', JSON.stringify(panStats));
  if (!okPan) bad++;

  // Realtime check: a real AudioContext, background pre-render, everything played (panned).
  const names = SOUNDS.map((s) => [s[0], s[1][0]]);
  const pg2 = await b.newPage();                  // fresh module state
  pg2.on('pageerror', (e) => errs.push('pageerror (realtime): ' + e.message));
  await pg2.goto(`http://localhost:${srv.address().port}/__sfxtest.html`);
  await pg2.waitForFunction(() => window.ready);
  const live = await pg2.evaluate(async (names) => {
    const sfx = window.sfx, errors = [];
    const origDebug = console.debug;
    console.debug = (...a) => { errors.push(a.map(String).join(' ')); };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const t0 = performance.now();
      sfx._usePre(true);
      sfx.initAudio();                              // realtime context (fresh module state: new ctx)
      // Immediately play some sounds while buffers are still rendering (live fallback path).
      sfx.playStomp(1.2); sfx.playBoneCollapse(); sfx.playCoinPop(3);
      let st = sfx._preStats(), firstReady = null;
      while (st.state !== 2 && performance.now() - t0 < 30000) {
        await new Promise((r) => setTimeout(r, 20));
        st = sfx._preStats();
        if (firstReady === null && st.keys > 0) firstReady = performance.now() - t0;
      }
      const ms = performance.now() - t0;
      let i = 0;
      for (const [n, args] of names) { sfx.withPan(((i++ % 9) - 4) / 4, () => sfx[n](...args)); }
      sfx.setMusicMood('rage'); sfx.startMusic(); sfx.setMusicMood('frost'); sfx.setMusicMood('nope'); sfx.stopMusic();
      const afterBurst = sfx._preStats();
      await new Promise((r) => setTimeout(r, 400));
      for (let k = 0; k < 60; k++) sfx.withPan(Math.sin(k), () => { sfx.playStomp(1.2); sfx.playCrunch(0.6); });
      const afterSpam = sfx._preStats();
      await new Promise((r) => setTimeout(r, 3500));
      return { ok: true, AC: !!AC, ms, firstReady, st, afterBurst, afterSpam, end: sfx._preStats(), errors };
    } catch (e) {
      return { ok: false, err: String(e && e.stack || e), errors };
    } finally { console.debug = origDebug; }
  }, names);
  console.log('realtime check', JSON.stringify(live));
  if (!live.ok || live.errors.length || live.st.state !== 2 || live.st.keys !== live.st.recipes || live.afterSpam.groups > 32) { console.log('REALTIME CHECK FAILED'); bad++; }

  if (errs.length) { console.log(errs.join('\n')); bad += errs.length; }
  console.log(bad ? `\n${bad} problem(s)` : '\nall sounds OK');
  console.log('WAVs in ' + outDir);
  await b.close(); srv.close();
  process.exit(bad ? 1 : 0);
});
