// 音：BGMと効果音の自動生成、ミックス、ビート検出、声の区間検出、書き出し用レンダリング
import { S, clamp, uid, mulberry, emit } from './util.js';
import { asset, end, srcPos } from './project.js';
import { peaksOf, PEAK_RATE } from './media.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// ---- BGM 自動生成 ----
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN_ = [0, 2, 3, 5, 7, 8, 10], PENTA = [0, 2, 4, 7, 9], IN = [0, 1, 5, 7, 8];
/** コードは [ルートの半音, 構成音] */
const C = { M7: [0, 4, 7, 11], m7: [0, 3, 7, 10], D7: [0, 4, 7, 10], M: [0, 4, 7, 12], m: [0, 3, 7, 12], s4: [0, 5, 7, 12], a9: [0, 4, 7, 14] };
export const GENRES = {
  pop: { n: 'ポップ', d: '明るく前向き', bpm: 118, root: 60, sc: MAJ, pr: [[5, C.M7], [7, C.D7], [4, C.m7], [9, C.m7]], dr: 'pop', lead: 'pluck', pad: 1, bass: 'eighth' },
  lofi: { n: 'ローファイ', d: '作業・日常', bpm: 78, root: 58, sc: PENTA, pr: [[2, C.m7], [7, C.D7], [0, C.M7], [9, C.m7]], dr: 'lofi', lead: 'epiano', chord: 'epiano', bass: 'long', vinyl: 1, swing: 0.16 },
  house: { n: 'ハウス', d: 'テンポの速い編集', bpm: 126, root: 57, sc: MIN_, pr: [[0, C.m7], [8, C.M7], [3, C.M7], [10, C.D7]], dr: 'house', lead: 'saw', chord: 'stab', bass: 'off', pump: 1 },
  cinema: { n: 'シネマティック', d: '壮大・感動', bpm: 84, root: 50, sc: MIN_, pr: [[0, C.m], [8, C.M], [3, C.M], [10, C.M]], dr: 'epic', lead: 'strings', pad: 2, bass: 'long', dg: 0.6 },
  acoustic: { n: 'アコースティック', d: '旅・暮らし', bpm: 102, root: 62, sc: PENTA, pr: [[0, C.M], [9, C.m7], [5, C.a9], [7, C.s4]], dr: 'light', lead: 'guitar', chord: 'strum', bass: 'root' },
  hiphop: { n: 'ヒップホップ', d: 'ファッション・街', bpm: 90, root: 53, sc: MIN_, pr: [[0, C.m7], [0, C.m7], [5, C.m7], [7, C.m7]], dr: 'trap', lead: 'bell', chord: 'epiano', bass: 'sub', dg: 0.6 },
  chill: { n: 'チル', d: '夜・余韻', bpm: 72, root: 55, sc: PENTA, pr: [[0, C.M7], [5, C.M7], [9, C.m7], [5, C.a9]], dr: 'none', lead: 'bell', pad: 2, bass: 'long' },
  jazz: { n: 'カフェジャズ', d: '料理・Vlog', bpm: 112, root: 60, sc: MAJ, pr: [[2, C.m7], [7, C.D7], [0, C.M7], [9, C.D7]], dr: 'swing', lead: 'piano', chord: 'comp', bass: 'walk', swing: 0.32 },
  wa: { n: '和風', d: '琴と太鼓', bpm: 92, root: 62, sc: IN, pr: [[0, [0, 7, 12]], [5, [0, 7, 12]], [0, [0, 7, 12]], [7, [0, 5, 12]]], dr: 'taiko', lead: 'koto', bass: 'none', pad: 1 },
  game: { n: '8ビット', d: 'ゲーム・コミカル', bpm: 144, root: 60, sc: MAJ, pr: [[0, C.M], [7, C.M], [9, C.m], [5, C.M]], dr: 'chip', lead: 'square', chord: 'arp', bass: 'eighthsq' },
  bright: { n: 'さわやか', d: '商品紹介・企業', bpm: 110, root: 64, sc: MAJ, pr: [[0, C.a9], [7, C.s4], [9, C.m7], [5, C.a9]], dr: 'clap', lead: 'pluck', chord: 'mute', pad: 1, bass: 'root' },
};
const ksCache = new Map();
function karplus(ctx, midi, bright = 0.5, dec = 0.996) {
  const k = midi + '|' + bright;
  if (ksCache.has(k)) return ksCache.get(k);
  const sr = 44100, n = Math.floor(sr * 1.8), b = new AudioBuffer({ length: n, sampleRate: sr }), d = b.getChannelData(0), N = Math.max(2, Math.round(sr / hz(midi))), r = mulberry(midi * 7);
  let lp = 0;
  for (let i = 0; i < N; i++) { const x = r() * 2 - 1; lp += (x - lp) * (0.25 + bright * 0.7); d[i] = lp; }
  for (let i = N; i < n; i++) d[i] = (d[i - N] * (0.5 + bright * 0.12) + d[i - N + 1 < i ? i - N + 1 : i - N] * (0.5 - bright * 0.12)) * dec;
  for (let i = 0; i < n; i++) d[i] *= 0.9 * Math.min(1, (n - i) / 4000);
  ksCache.set(k, b);
  return b;
}
let noiseB;
const noise = () => { if (!noiseB) { noiseB = new AudioBuffer({ length: 88200, sampleRate: 44100 }); const d = noiseB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } return noiseB; };
export function impulse(ctx, sec = 2, decay = 3) {
  const n = Math.floor(ctx.sampleRate * sec), b = new AudioBuffer({ length: n, sampleRate: ctx.sampleRate, numberOfChannels: 2 }), r = mulberry(5);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { lp += ((r() * 2 - 1) - lp) * (0.75 - 0.55 * (i / n)); d[i] = lp * (1 - i / n) ** decay; } }
  return b;
}

/**
 * ジャンル・長さ・乱数の種から1曲作る。2小節ごとの部品を並行して計算し、つなげてから音量を整える
 */
export async function makeBGM(genre = 'pop', dur = 30, seed = 1) {
  const G = GENRES[genre] || GENRES.pop, sr = 44100, r0 = mulberry(seed * 977 + genre.length * 31);
  const bpm = Math.round(G.bpm * (0.97 + r0() * 0.06)), beat = 60 / bpm, bar = beat * 4;
  const len = Math.min(dur, 180), bars = Math.max(1, Math.ceil(len / bar)), root = G.root + Math.floor(r0() * 5) - 2;
  const motif = () => { const m = []; let p = Math.floor(r0() * 4), t = 0; const dense = { house: 0.25, game: 0.25, wa: 0.5, chill: 1, cinema: 1 }[genre] || 0.5; while (t < 8) { const d = r0() < 0.25 ? dense * 3 : r0() < 0.4 ? dense * 2 : dense; if (r0() > 0.22) m.push([t, d, p]); p = clamp(p + Math.floor(r0() * 5) - 2, -2, 8); t += d; } return m; };
  const A = motif(), B = motif(), parts = new Map(), plan = [];
  const ending = len > 6 ? bars - 1 : -1;
  for (let b = 0; b < bars;) {
    if (b === ending) { plan.push([b, 'end']); b++; continue; }
    const n = b + 1 === ending ? 1 : 2, intro = b < 2 && bars > 6, low = Math.floor(b / 4) % 4 === 2;
    plan.push([b, [b % 4, n, intro ? 'i' : '', low ? 'l' : ''].join('')]); b += n;
  }
  const tail = G.pad === 2 ? 3 : 2;
  await Promise.all([...new Set(plan.map((x) => x[1]))].map(async (key) => { const [b] = plan.find((x) => x[1] === key); parts.set(key, await bgmPart({ G, genre, key, b, n: key === 'end' ? 1 : +key[1], beat, bar, root, A, B, tail, sr, seed })); }));
  const N = Math.ceil((len + 0.02) * sr), L = [new Float32Array(N), new Float32Array(N)];
  for (const [b, key] of plan) { const o = Math.round(b * bar * sr), q = parts.get(key); for (let c = 0; c < 2; c++) { const x = q.getChannelData(c), y = L[c], m = Math.min(x.length, N - o); for (let i = 0; i < m; i++) y[o + i] += x[i]; } }
  if (G.vinyl) { const r = mulberry(seed); for (const y of L) { let lp0 = 0, crack = 0; for (let i = 0; i < N; i++) { lp0 += ((r() * 2 - 1) - lp0) * 0.35; if (r() < 0.00012) crack = r() * 0.22; crack *= 0.93; y[i] += lp0 * 0.011 + crack * (r() - 0.5); } } }
  // 音量をそろえ、なめらかに頭打ちさせる
  let e = 0; for (const y of L) for (let i = 0; i < N; i += 3) e += y[i] * y[i];
  const k = 0.15 / Math.max(0.01, Math.sqrt((e * 3) / (N * 2))), fo = Math.min(1.6, len * 0.12) * sr, buffer = new AudioBuffer({ length: N, sampleRate: sr, numberOfChannels: 2 });
  L.forEach((y, c) => { for (let i = 0; i < N; i++) { const x = y[i] * k, a = Math.abs(x); y[i] = (a < 0.55 ? x : Math.sign(x) * (0.55 + 0.4 * Math.tanh((a - 0.55) / 0.4))) * Math.min(1, (N - i) / fo); } buffer.copyToChannel(y, c); });
  return { buffer, bpm, dur: len, beat };
}
/** b 小節目から n 小節ぶんを計算する */
async function bgmPart({ G, genre, key, b: b0, n, beat, bar, root, A, B, tail, sr, seed }) {
  const len = bar * n + tail, ctx = new OfflineAudioContext(2, Math.ceil(len * sr), sr), r = mulberry(seed * 31 + key.charCodeAt(0) * 7 + n), isEnd = key === 'end';
  const out = ctx.createGain(); out.connect(ctx.destination);
  const rev = ctx.createConvolver(); rev.buffer = impulse(ctx, G.pad === 2 ? 2.6 : 1.5);
  const wet = ctx.createGain(); wet.gain.value = G.pad === 2 ? 0.5 : 0.26; rev.connect(wet).connect(out);
  const mus = ctx.createGain(), mg = ctx.createGain(); mg.gain.value = G.mg || 1.7; mus.connect(mg); mg.connect(out); mg.connect(rev);
  const drum = ctx.createGain(); drum.gain.value = G.dg || 0.72; drum.connect(out);
  const env = (g, t, a, v, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const osc = (type, f, t, d, v, dest = mus, a = 0.005, cut = 0, det = 0) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; o.detune.value = det; env(g, t, a, v, d);
    if (cut) { const l = ctx.createBiquadFilter(); l.type = 'lowpass'; l.frequency.setValueAtTime(cut, t); l.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.35), t + d); o.connect(l).connect(g); } else o.connect(g);
    g.connect(dest); o.start(t); o.stop(t + a + d + 0.02);
  };
  const padN = (f, t, d, v, cut, det) => { const o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; l.type = 'lowpass'; l.frequency.value = cut; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + d * 0.22); g.gain.setValueAtTime(v, t + d * 0.8); g.gain.linearRampToValueAtTime(0, t + d * 1.12); o.connect(l).connect(g).connect(mus); o.start(t); o.stop(t + d * 1.14); };
  const nz = (t, d, v, type, f, q = 1, dest = drum, a = 0.001) => { const s = ctx.createBufferSource(); s.buffer = noise(); s.loop = true; const l = ctx.createBiquadFilter(), g = ctx.createGain(); l.type = type; l.frequency.value = f; l.Q.value = q; env(g, t, a, v, d); s.connect(l).connect(g).connect(dest); s.start(t, r() * 1.5); s.stop(t + a + d + 0.02); };
  const str = (m, t, v, br) => { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = karplus(ctx, m, br); g.gain.value = v; s.connect(g).connect(mus); s.start(t); };
  const kick = (t, v = 1, lo = 46, d = 0.32) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(lo, t + 0.09); env(g, t, 0.002, 0.95 * v, d); o.connect(g).connect(drum); o.start(t); o.stop(t + d + 0.05); if (G.pump) { mus.gain.setValueAtTime(0.4, t); mus.gain.linearRampToValueAtTime(1, t + beat * 0.8); } };
  const snare = (t, v = 1, f = 1900) => { nz(t, 0.16, 0.42 * v, 'bandpass', f, 0.7); osc('triangle', 190, t, 0.1, 0.32 * v, drum); };
  const hat = (t, v = 1, d = 0.045) => nz(t, d, 0.17 * v, 'highpass', 8200, 0.6);
  const clap = (t, v = 1) => { for (const k of [0, 0.012, 0.026]) nz(t + k, k ? 0.13 : 0.02, 0.32 * v, 'bandpass', 1500, 1.1); };
  const taiko = (t, v = 1) => { kick(t, v * 1.05, 58, 0.55); nz(t, 0.05, 0.2 * v, 'lowpass', 900); };
  const VO = {
    pluck: (m, t, d, v) => { osc('triangle', hz(m), t, 0.5, 0.3 * v); osc('sine', hz(m + 12), t, 0.24, 0.11 * v); },
    epiano: (m, t, d, v) => { osc('sine', hz(m), t, Math.max(0.6, d * 1.4), 0.24 * v, mus, 0.006); osc('sine', hz(m) * 3.997, t, 0.14, 0.035 * v); osc('triangle', hz(m), t, 0.4, 0.06 * v, mus, 0.004, 900); },
    piano: (m, t, d, v) => { for (const [k, a] of [[1, 0.22], [2, 0.09], [3, 0.04], [4.01, 0.02]]) osc('sine', hz(m) * k, t, 1.1 / Math.sqrt(k), a * v, mus, 0.003); },
    bell: (m, t, d, v) => { osc('sine', hz(m + 12), t, 1.6, 0.15 * v); osc('sine', hz(m + 12) * 2.756, t, 0.7, 0.045 * v); osc('sine', hz(m + 12) * 5.4, t, 0.25, 0.015 * v); },
    saw: (m, t, d, v) => { for (const x of [-9, 9]) osc('sawtooth', hz(m + 12), t, Math.max(0.18, d * 0.8), 0.08 * v, mus, 0.006, 3600, x); },
    strings: (m, t, d, v) => { for (const x of [-11, 11]) osc('sawtooth', hz(m + 12), t, d * 1.2, 0.08 * v, mus, Math.min(0.22, d * 0.4), 2600, x); },
    guitar: (m, t, d, v) => str(m, t, 0.42 * v, 0.6), koto: (m, t, d, v) => str(m + 12, t, 0.55 * v, 0.95),
    square: (m, t, d, v) => osc('square', hz(m + 12), t, Math.max(0.09, d * 0.7), 0.085 * v),
  };
  const deg = (sc, i) => sc[((i % sc.length) + sc.length) % sc.length] + 12 * Math.floor(i / sc.length);
  const sw = (x) => (G.swing && Math.abs((x % 1) - 0.5) < 0.01 ? G.swing * 0.5 : 0);
  const chordOf = (b) => { const [cr, ch] = G.pr[b % 4]; return { ch, cm: ch.map((x) => root + cr + x + (cr > 6 ? -12 : 0)) }; };
  if (isEnd) {
    const { cm } = chordOf(0);
    cm.forEach((m, i) => (VO[G.chord] || VO[G.lead] || VO.piano)(m, i * 0.02, 3, 1)); VO[G.lead](root + 12, 0.04, 2, 0.9);
    osc('sine', hz(cm[0] - 12), 0, 2, 0.3, mus, 0.01); if (G.dr !== 'none') { kick(0); nz(0, 1.4, 0.16, 'highpass', 5200); }
    return ctx.startRendering();
  }
  const intro = key.includes('i'), low = key.includes('l');
  for (let q = 0; q < n; q++) {
    const b = b0 + q, t0 = q * bar, fill = b % 4 === 3, { ch, cm } = chordOf(b), at = (x) => t0 + (x + sw(x)) * beat;
    if (G.pad) for (const [i, m] of cm.entries()) for (const x of G.pad === 2 ? [-7, 7] : [i % 2 ? 6 : -6]) padN(hz(m), t0, bar, G.pad === 2 ? 0.045 : 0.034, G.pad === 2 ? 1500 : 1100, x);
    switch (G.chord) {
      case 'epiano': for (const x of G.dr === 'trap' ? [0, 2.5] : [0, 1.5, 2.5]) cm.forEach((m) => VO.epiano(m, at(x) + r() * 0.012, 0.9, 0.62)); break;
      case 'stab': for (const x of [0.5, 1.5, 2.25, 3.5]) cm.forEach((m) => osc('sawtooth', hz(m), at(x), 0.18, 0.075, mus, 0.004, 2800)); break;
      case 'strum': for (const [x, up, v] of [[0, 0, 1], [1, 0, 0.7], [1.5, 1, 0.6], [2.5, 1, 0.75], [3, 0, 0.7], [3.5, 1, 0.55]]) [...cm, cm[0] + 12].forEach((m, i, z) => str(m - (i === 0 ? 12 : 0), at(x) + (up ? z.length - i : i) * 0.011, 0.2 * v, 0.5)); break;
      case 'comp': for (const x of q ? [0.5, 2] : [1, 2.5]) cm.slice(1).forEach((m) => VO.piano(m, at(x), 0.4, 0.55)); break;
      case 'arp': for (let i = 0; i < 16; i++) osc('square', hz(cm[i % 4] + (i % 8 > 3 ? 12 : 0)), at(i / 4), 0.07, 0.04); break;
      case 'mute': for (let i = 0; i < 8; i++) str(cm[i % 4 === 3 ? 2 : i % 2], at(i / 2), 0.26, 0.25); break;
    }
    const bn = cm[0] - 24 + (cm[0] - 24 < 34 ? 12 : 0);
    if (!intro || G.bass === 'long') switch (G.bass) {
      case 'eighth': for (let i = 0; i < 8; i++) osc('sawtooth', hz(bn), at(i / 2), 0.2, 0.17, mus, 0.004, 520); break;
      case 'eighthsq': for (let i = 0; i < 8; i++) osc('triangle', hz(bn + 12 * (i % 2)), at(i / 2), 0.13, 0.26); break;
      case 'off': for (let i = 0; i < 4; i++) osc('sawtooth', hz(bn), at(i + 0.5), 0.2, 0.26, mus, 0.004, 700); break;
      case 'long': osc('sine', hz(bn), t0, bar * 0.96, 0.24, mus, 0.03); osc('triangle', hz(bn), t0, bar * 0.6, 0.08, mus, 0.02); break;
      case 'root': for (const x of [0, 1.5, 2, 3]) osc('triangle', hz(bn), at(x), 0.34, 0.24, mus, 0.006, 800); break;
      case 'sub': for (const x of [0, 1.75, 2.5]) osc('sine', hz(bn), at(x), 0.5, 0.5, drum, 0.006); break;
      case 'walk': [0, 4, 7, 9].forEach((x, i) => osc('triangle', hz(bn + (ch[1] === 3 && x === 4 ? 3 : x)), at(i), 0.38, 0.28, mus, 0.008, 700)); break;
    }
    if (!intro) switch (G.dr) {
      case 'pop': for (let i = 0; i < 4; i++) { if (i % 2 === 0) kick(at(i)); else snare(at(i)); hat(at(i), 0.8); hat(at(i + 0.5), 1, i === 3 ? 0.14 : 0.05); } kick(at(2.5), 0.75); break;
      case 'lofi': kick(at(0), 0.85); kick(at(2.5), 0.7); snare(at(1), 0.62, 1300); snare(at(3), 0.66, 1300); for (let i = 0; i < 8; i++) hat(at(i / 2), 0.38 + 0.2 * r()); break;
      case 'house': for (let i = 0; i < 4; i++) { kick(at(i), 1); hat(at(i + 0.5), 1.4, 0.11); if (i % 2) clap(at(i), 0.9); } for (let i = 0; i < 16; i++) hat(at(i / 4), 0.35); break;
      case 'epic': taiko(at(0), 1); taiko(at(1.5), 0.6); taiko(at(2), 0.85); if (fill) for (let i = 0; i < 4; i++) taiko(at(3 + i / 4), 0.5 + i * 0.14); if (b % 4 === 0) nz(at(0), 1.6, 0.13, 'highpass', 4800); break;
      case 'light': kick(at(0), 0.6); kick(at(2), 0.5); clap(at(1), 0.35); clap(at(3), 0.4); for (let i = 0; i < 8; i++) nz(at(i / 2), 0.05, 0.07 * (i % 2 ? 1.2 : 0.7), 'highpass', 6000); break;
      case 'trap': kick(at(0)); kick(at(1.75), 0.8); kick(at(2.5), 0.9); clap(at(1), 1); clap(at(3), 1); for (let i = 0; i < 16; i++) if (i % 2 === 0 || r() < 0.45) hat(at(i / 4), 0.5 + 0.4 * r()); if (fill) for (let i = 0; i < 6; i++) hat(at(3.5 + i / 12), 0.8); break;
      case 'swing': for (const [x, v] of [[0, 1], [1, 1], [1.5, 0.6], [2, 1], [3, 1], [3.5, 0.6]]) nz(at(x), 0.22, 0.075 * v, 'highpass', 7000); snare(at(1), 0.16); snare(at(3), 0.2); kick(at(0), 0.3); break;
      case 'taiko': taiko(at(0), 0.9); taiko(at(1.5), 0.45); taiko(at(3), 0.65); if (fill) { taiko(at(3.5), 0.5); taiko(at(3.75), 0.6); } osc('square', 1250, at(2), 0.045, 0.1, drum); break;
      case 'chip': for (let i = 0; i < 4; i++) { if (i % 2 === 0) kick(at(i), 0.8, 60, 0.12); else nz(at(i), 0.09, 0.26, 'highpass', 2400); nz(at(i + 0.5), 0.03, 0.12, 'highpass', 7000); } break;
      case 'clap': for (let i = 0; i < 4; i++) { kick(at(i), i % 2 ? 0.45 : 0.75); if (i % 2) clap(at(i), 0.8); nz(at(i + 0.5), 0.04, 0.09, 'highpass', 7000); } break;
    }
    if (fill && !intro && ['pop', 'lofi', 'clap'].includes(G.dr)) for (let i = 0; i < 3; i++) snare(at(3.25 + i / 4), 0.5 + i * 0.15);
  }
  if (!(low && G.pad)) for (const [x, d, p] of low ? B : A) if (x < n * 4) VO[G.lead](root + 12 + deg(G.sc, p), (x + sw(x)) * beat, d * beat, intro ? 0.7 : 1);
  return ctx.startRendering();
}
export async function bgmAsset(genre, dur, seed = 1 + Math.floor(Math.random() * 9999), id) {
  const m = await makeBGM(genre, dur, seed);
  const a = { id: id || uid('m'), kind: 'audio', name: `${GENRES[genre]?.n || 'BGM'} ♩${m.bpm}`, dur: m.dur, buffer: m.buffer, peaks: peaksOf(m.buffer), bpm: m.bpm, beat0: 0, synth: { type: 'bgm', genre, dur, seed }, ver: 1 };
  S.assets.set(a.id, a);
  emit('assets');
  return a;
}

// ---- 効果音 ----
const synth = (sec, fn, sr = 44100) => { const n = Math.floor(sec * sr), b = new AudioBuffer({ length: n, sampleRate: sr }), d = b.getChannelData(0), st = {}; for (let i = 0; i < n; i++) d[i] = clamp(fn(i / sr, i, st) * Math.min(1, (n - i) / 300), -1, 1); return b; };
const R = () => Math.random() * 2 - 1, TAU = Math.PI * 2;
const lp = (st, k, x, a) => (st[k] = (st[k] || 0) + (x - (st[k] || 0)) * a);
const tone = (f, t) => Math.sin(TAU * f * t);
export const SFX = {
  whoosh: ['シュッ', 0.55, (t, i, s) => { const e = Math.sin(Math.min(1, t / 0.5) * Math.PI) ** 2; return lp(s, 'a', R(), 0.05 + 0.5 * e) * e * 1.3; }],
  pop: ['ポン', 0.16, (t) => Math.sin(TAU * (420 * t + 900 * t * t * 4)) * Math.exp(-t * 28)],
  don: ['ドン', 1.1, (t, i, s) => (Math.sin(TAU * (46 * t + 9 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 4.2) + lp(s, 'a', R(), 0.08) * Math.exp(-t * 16) * 1.6) * 0.95],
  dodon: ['ドドン', 1.3, (t, i, s) => { const h = (u) => (u < 0 ? 0 : Math.sin(TAU * (58 * u + 8 * (1 - Math.exp(-u * 24)))) * Math.exp(-u * 5.5) + lp(s, 'a', R(), 0.1) * Math.exp(-u * 22)); return (h(t) * 0.75 + h(t - 0.17)) * 0.85; }],
  ding: ['ピコン', 0.7, (t) => (tone(1318, t) * Math.exp(-t * 7) + (t > 0.09 ? tone(1760, t) * Math.exp(-(t - 0.09) * 6) : 0)) * 0.42],
  correct: ['ピンポン', 1.1, (t) => (tone(1047, t) * Math.exp(-t * 5) * (t < 0.24 ? 1 : 0.35) + (t > 0.24 ? tone(831, t) * Math.exp(-(t - 0.24) * 4) : 0)) * 0.5],
  wrong: ['ブブー', 0.75, (t) => ((t < 0.2 || t > 0.28) ? (Math.sign(tone(116, t)) * 0.24 + Math.sign(tone(123, t)) * 0.2) : 0)],
  chin: ['チーン', 2.4, (t) => (tone(1865, t) * 0.5 + tone(1868, t) * 0.4 + tone(4980, t) * 0.18 * Math.exp(-t * 4) + tone(7430, t) * 0.08 * Math.exp(-t * 8)) * Math.exp(-t * 1.9) * 0.55],
  kira: ['キラキラ', 1.3, (t) => { let v = 0; for (let k = 0; k < 9; k++) { const u = t - k * 0.075; if (u > 0) v += tone([2093, 2637, 3136, 4186, 3520, 2794, 5274, 4699, 6272][k], u) * Math.exp(-u * 11); } return v * 0.17; }],
  shakin: ['シャキーン', 1.2, (t, i, s) => (tone(3140, t) * 0.25 + tone(4710, t) * 0.2 + tone(7022, t) * 0.14) * Math.exp(-Math.max(0, t - 0.1) * 4) * Math.min(1, t * 14) + (R() - lp(s, 'a', R(), 0.3)) * Math.exp(-t * 13) * 0.3],
  boyon: ['ボヨヨン', 0.9, (t) => Math.sin(TAU * (190 * t + 5.5 * Math.sin(TAU * 7.5 * t) * Math.exp(-t * 2.5))) * Math.exp(-t * 4) * 0.7],
  shutter: ['カシャ', 0.3, (t, i, s) => { const h = (u, k) => (u < 0 ? 0 : (R() * 0.8 + tone(2400, u) * 0.3) * Math.exp(-u * k)); return (h(t, 160) + h(t - 0.085, 95) * 0.9) * 0.7; }],
  type: ['カタカタ', 1.0, (t, i, s) => { const k = Math.floor(t / 0.095), u = t - k * 0.095 - 0.012 * ((k * 7) % 3); return u > 0 ? (R() * 0.6 + tone(1800 + (k % 4) * 260, u) * 0.4) * Math.exp(-u * 190) * 0.75 : 0; }],
  click: ['カチッ', 0.08, (t) => (R() * 0.5 + tone(2600, t) * 0.5) * Math.exp(-t * 130)],
  riser: ['盛り上げ', 2.4, (t, i, s) => { const e = (t / 2.4) ** 2; return (lp(s, 'a', R(), 0.03 + 0.55 * e) * 0.8 + Math.sin(TAU * (160 * t + 170 * t * t)) * 0.16) * e; }],
  impact: ['インパクト', 2.2, (t, i, s) => (Math.sin(TAU * (34 * t + 12 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 2.2) + lp(s, 'a', R(), 0.2) * Math.exp(-t * 5) * 0.7) * 0.95],
  drum: ['ドラムロール', 2.0, (t, i, s) => { const u = (t * 24) % 1; return t < 1.72 ? (lp(s, 'a', R(), 0.55) * Math.exp(-u * 5) * (0.28 + 0.4 * (t / 1.7))) : (R() * 0.35 * Math.exp(-(t - 1.72) * 6) + tone(60, t) * Math.exp(-(t - 1.72) * 9) * 0.7); }],
  clap: ['拍手', 2.2, (t, i, s) => { s.e = (s.e || 0) * 0.9965; if (Math.random() < 0.0016) s.e = Math.min(1.4, s.e + 0.35 + Math.random() * 0.4); return (R() - lp(s, 'a', R(), 0.18)) * s.e * 0.36 * Math.min(1, t * 4) * Math.min(1, (2.2 - t) * 1.6); }],
  heart: ['ドクン', 1.0, (t) => { const h = (u) => (u < 0 ? 0 : Math.sin(TAU * (52 * u + 3 * (1 - Math.exp(-u * 30)))) * Math.exp(-u * 13)); return h(t) + h(t - 0.27) * 0.7; }],
  fall: ['ヒューン', 1.0, (t) => Math.sin(TAU * (1500 * t - 620 * t * t)) * 0.4 * Math.min(1, t * 20) * (1 - t)],
  laser: ['ビーム', 0.42, (t) => Math.sin(TAU * (2200 * t - 2300 * t * t)) * Math.exp(-t * 6) * 0.5],
  water: ['ポチャン', 0.6, (t) => Math.sin(TAU * (480 * t + 700 * t * t * (t < 0.12 ? 1 : 0.4))) * Math.exp(-t * 12) * 0.8],
  coin: ['コイン', 0.6, (t) => Math.sign(tone(t < 0.07 ? 988 : 1319, t)) * 0.18 * (t < 0.07 ? 1 : Math.exp(-(t - 0.07) * 6))],
  tada: ['ジャジャーン', 1.7, (t) => { let v = 0; const on = t < 0.16 ? [523, 659, 784] : [698, 880, 1047, 1397]; const u = t < 0.16 ? t : t - 0.16; for (const f of on) for (let k = 1; k < 5; k++) v += tone(f * k, t) / k; return v * 0.085 * Math.exp(-u * (t < 0.16 ? 9 : 2.1)) * Math.min(1, u * 80); }],
};
export function sfxAsset(id) {
  const key = 'sfx_' + id;
  let a = S.assets.get(key);
  if (!a) {
    const [n, sec, fn] = SFX[id] || SFX.pop, b = synth(sec, fn);
    a = { id: key, kind: 'audio', name: n, dur: sec, buffer: b, peaks: peaksOf(b), synth: { type: 'sfx', sfx: id }, ver: 1 };
    S.assets.set(key, a);
  }
  return a;
}
/** 保存したプロジェクトから、生成した音を作り直す */
export async function rebuildSynth(m) {
  if (m.synth.type === 'sfx') return sfxAsset(m.synth.sfx);
  return bgmAsset(m.synth.genre, m.synth.dur, m.synth.seed, m.id);
}

// ---- 解析 ----
/** 拍の時刻（秒）の配列 */
export function detectBeats(a) {
  if (a.beats) return a.beats;
  if (a.bpm) { const b = 60 / a.bpm; return (a.beats = Array.from({ length: Math.floor(a.dur / b) + 1 }, (_, i) => (a.beat0 || 0) + i * b)); }
  if (!a.buffer) return [];
  const sr = a.buffer.sampleRate, d = a.buffer.getChannelData(0), hop = Math.round(sr / 90), n = Math.floor(d.length / hop), o = new Float32Array(n);
  let l = 0, pe = 0, pl = 0;
  for (let i = 0; i < n; i++) { let e = 0, b = 0; for (let j = i * hop; j < (i + 1) * hop; j += 2) { l += (d[j] - l) * 0.045; b += l * l; e += d[j] * d[j]; } e = Math.log(1e-5 + e / hop); b = Math.log(1e-5 + b / hop); o[i] = Math.max(0, e - pe) + 1.6 * Math.max(0, b - pl); pe = e; pl = b; }
  const fr = sr / hop; let best = 0, per = fr * 0.5;
  for (let bpm = 70; bpm <= 178; bpm += 0.5) { const p = (60 / bpm) * fr; let s = 0; for (let i = 0; i + p * 2 < n; i += 1) { const q = i + p, k = q | 0; s += o[i] * (o[k] + 0.5 * (o[k + 1] || 0)) + 0.4 * o[i] * o[(i + p * 2) | 0]; } s *= Math.exp(-(((Math.log2(bpm / 118)) / 0.9) ** 2)); if (s > best) { best = s; per = p; } }
  let ph = 0, bs = 0;
  for (let x = 0; x < per; x += 0.5) { let s = 0; for (let i = x; i < n; i += per) s += o[Math.round(i)] || 0; if (s > bs) { bs = s; ph = x; } }
  const out = [];
  for (let i = ph; i < n; i += per) { let k = Math.round(i), m = k; for (let j = k - 2; j <= k + 2; j++) if ((o[j] || 0) > (o[m] || 0)) m = j; out.push((i * 0.6 + m * 0.4) / fr); }
  a.bpm2 = Math.round((60 * fr) / per);
  return (a.beats = out);
}
/** タイムライン上の拍 */
export function timelineBeats(P = S.P) {
  const all = P.clips.filter((c) => c.type === 'audio' && !c.off && !c.curve && asset(c)?.buffer), bgm = all.filter((c) => c.role === 'bgm'), one = all.filter((c) => !c.link && c.role !== 'sfx' && c.st !== 'voice' && asset(c).kind === 'audio' && c.dur > 3).sort((a, b) => b.dur - a.dur).slice(0, 1);
  return (bgm.length ? bgm : one).flatMap((c) => detectBeats(asset(c)).filter((t) => t >= c.in - 0.01 && t < c.in + c.len - 0.02).map((t) => c.start + (t - c.in) / (c.speed || 1))).sort((a, b) => a - b);
}
/** 声などの音がある区間 [{s,e}]（素材の時刻） */
export function voiceSegments(a, { gap = 0.35, min = 0.18, pad = 0.09, sens = 0.5 } = {}) {
  const p = a.peaks; if (!p) return [];
  const n = p.length, s = new Float32Array(n);
  let v = 0; for (let i = 0; i < n; i++) { v = Math.max(p[i], v * 0.9); s[i] = v; }
  const so = Float32Array.from(s).sort(), floor = so[Math.floor(n * 0.12)] || 0, top = so[Math.floor(n * 0.95)] || 0;
  const th = Math.max(0.006, floor + (top - floor) * (0.06 + 0.2 * (1 - sens)));
  const out = []; let cur = null;
  for (let i = 0; i < n; i++) { const t = i / PEAK_RATE; if (s[i] > th) { if (cur && t - cur.e < gap) cur.e = t; else { if (cur) out.push(cur); cur = { s: t, e: t }; } } }
  if (cur) out.push(cur);
  return out.filter((x) => x.e - x.s > min).map((x) => ({ s: Math.max(0, x.s - pad), e: Math.min(a.dur, x.e + pad) }));
}
export function voiceTimeline(P) {
  const out = [];
  for (const c of P.clips) {
    if (!(c.type === 'video' || (c.type === 'audio' && !['bgm', 'sfx', 'amb'].includes(c.role))) || c.off || c.vol === 0 || c.curve) continue;
    const a = asset(c); if (!a?.peaks) continue;
    for (const v of voiceSegments(a)) { const s = c.start + (v.s - c.in) / c.speed, e = c.start + (v.e - c.in) / c.speed; if (e > c.start && s < end(c)) out.push([Math.max(s, c.start), Math.min(e, end(c))]); }
  }
  return out.sort((x, y) => x[0] - y[0]);
}

// ---- 速度を変えても声の高さを保つ（WSOLA） ----
const stretchCache = new Map();
export function stretched(a, c) {
  const key = [a.id, c.in.toFixed(2), c.len.toFixed(2), c.speed].join('|');
  if (stretchCache.has(key)) return stretchCache.get(key);
  const b = a.buffer, sr = b.sampleRate, ch = b.numberOfChannels, i0 = Math.floor(c.in * sr), n = Math.min(b.length - i0, Math.floor(c.len * sr));
  if (n < sr * 0.1) return null;
  const F = Math.floor(sr * 0.044), H = F >> 1, seek = Math.floor(sr * 0.011), outN = Math.floor(n / c.speed), src = [], dst = [];
  const out = new AudioBuffer({ length: outN + F, sampleRate: sr, numberOfChannels: ch });
  for (let k = 0; k < ch; k++) { src.push(b.getChannelData(k)); dst.push(out.getChannelData(k)); }
  const win = new Float32Array(F); for (let i = 0; i < F; i++) win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / F);
  let prev = i0; const s0 = src[0], lim = i0 + n - F - seek - 2;
  for (let o = 0; o < outN; o += H) {
    let at = Math.min(lim, Math.floor(i0 + o * c.speed));
    if (o > 0) { const tgt = prev + H; let best = -1e9, bi = at; for (let d = -seek; d <= seek; d += 4) { const p = at + d; if (p < 0 || p > lim) continue; let s = 0; for (let j = 0; j < H; j += 8) s += s0[p + j] * s0[tgt + j]; if (s > best) { best = s; bi = p; } } at = bi; }
    at = Math.max(0, at);
    for (let k = 0; k < ch; k++) { const x = src[k], y = dst[k]; for (let j = 0; j < F; j++) y[o + j] += (x[at + j] || 0) * win[j]; }
    prev = at;
  }
  if (stretchCache.size > 14) stretchCache.delete(stretchCache.keys().next().value);
  stretchCache.set(key, out);
  return out;
}
const revCache = new WeakMap();
export function reversed(b) { let r = revCache.get(b); if (!r) { r = new AudioBuffer({ length: b.length, sampleRate: b.sampleRate, numberOfChannels: b.numberOfChannels }); for (let c = 0; c < b.numberOfChannels; c++) r.copyToChannel(Float32Array.from(b.getChannelData(c)).reverse(), c); revCache.set(b, r); } return r; }

export { VOICE, schedule, renderMix, Clock, preview, stopPreview } from './mix.js';
export { srcPos };
