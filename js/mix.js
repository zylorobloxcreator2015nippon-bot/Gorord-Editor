// 音のミックス：クリップごとの加工、トラック、マスター。再生も書き出しも同じ道を通る
import { S, clamp, emit, toast } from './util.js';
import { asset, duration, end, kfVal, nextOf, prevOf, rateAt, srcTime, track } from './project.js';
import { audioCtx, peaksOf } from './media.js';
import { impulse, reversed, stretched, voiceTimeline } from './audio.js';

export const VOICE = { none: 'なし', high: '高い声', low: '低い声', robot: 'ロボット', phone: '電話', radio: 'ラジオ', echo: 'やまびこ', hall: 'ホール', clear: '声くっきり', bass: '低音ブースト' };
const link = (input, ...n) => { let x = input; for (const y of n) { x.connect(y); x = y; } return x; };
const filt = (ctx, type, fr, q, g) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = fr; if (q) b.Q.value = q; if (g) b.gain.value = g; return b; };
const amp = (ctx, v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
/** ブラウザのコンプレッサーは、設定に応じて勝手に音を持ち上げる。その分を計算して打ち消す */
function lift(th, knee, ratio) { const L = (d) => 10 ** (d / 20), D = (x) => 20 * Math.log10(x), T = L(th), K = L(th + knee), cv = (x, k) => (x < T ? x : T + (1 - Math.exp(-k * (x - T))) / k); let lo = 0.1, hi = 10000, k = 5; for (let i = 0; i < 15; i++) { const s = K < T ? 1 : (D(cv(K * 1.001, k)) - D(cv(K, k))) / (D(K * 1.001) - D(K)); if (s < 1 / ratio) hi = k; else lo = k; k = Math.sqrt(lo * hi); } const y = 1 < K ? cv(1, k) : L(D(cv(K, k)) - (th + knee) / ratio); return y ** -0.6; }
/** おさえる：しきい値・比率・なめらかさ・立ち上がり・戻り。link にそのまま並べて使う */
export function squash(ctx, th, ratio, knee, at, rel) { const c = ctx.createDynamicsCompressor(); c.threshold.value = th; c.ratio.value = ratio; c.knee.value = knee; c.attack.value = at; c.release.value = rel; return [c, amp(ctx, 1 / lift(th, knee, ratio))]; }
function voiceChain(ctx, id, input) {
  const f = (...a) => filt(ctx, ...a), chain = (...n) => link(input, ...n);
  switch (id) {
    case 'phone': return chain(f('highpass', 420), f('lowpass', 3000), f('peaking', 1500, 1, 8));
    case 'radio': { const w = ctx.createWaveShaper(); w.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 4)); return chain(f('highpass', 300), w, f('lowpass', 4200), amp(ctx, 0.5)); }
    case 'clear': return chain(f('highpass', 95), f('peaking', 300, 1, -3), f('peaking', 3400, 0.9, 5), ...squash(ctx, -26, 4, 20, 0.003, 0.25), amp(ctx, 2));
    case 'bass': return chain(f('lowshelf', 130, 0, 9));
    case 'robot': { const g = amp(ctx, 0), o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 58; o.connect(g.gain); o.start(0); input.connect(g); return g; }
    case 'echo': { const o = amp(ctx, 1), d = ctx.createDelay(1), g = amp(ctx, 0.42); d.delayTime.value = 0.26; input.connect(o); input.connect(d); d.connect(g); g.connect(d); g.connect(o); return o; }
    case 'hall': return reverb(ctx, input, 'hall', 0.55);
    default: return input;
  }
}
/** 響きの種類 [名前, 長さ, 減り方, 明るさ] */
export const ROOMS = { small: ['小さな部屋', 0.45, 3.2, 6000], studio: ['スタジオ', 0.8, 3.6, 9000], hall: ['ホール', 2.2, 2.4, 7000], church: ['教会', 4.2, 2, 5200], plate: ['プレート', 1.6, 2.8, 12000], out: ['屋外', 0.9, 6, 3200] };
function reverb(ctx, input, id, a) { const [, len, dec, br] = ROOMS[id] || ROOMS.hall, o = amp(ctx, 1), v = ctx.createConvolver(), g = amp(ctx, a); v.buffer = impulse(ctx, len, dec); input.connect(o); link(input, v, filt(ctx, 'lowpass', br), g, o); return o; }
/** イコライザーの帯（Hz）と、よく使う形 */
export const BANDS = [80, 250, 1000, 4000, 10000], EQS = { flat: ['なし', [0, 0, 0, 0, 0]], voice: ['声をはっきり', [-3, -2, 1, 4, 2]], warm: ['声を温かく', [1, 3, 0, 1, -1]], podcast: ['ラジオの声', [2, 1, -1, 4, 3]], lessmud: ['こもりを取る', [0, -5, 0, 2, 3]], phone: ['細い声', [-14, -6, 3, 0, -14]], music: ['音楽を広げる', [4, 0, -2, 1, 4]], underv: ['声の後ろに置く', [0, 0, -5, -5, 0]], bass: ['低音を強く', [7, 3, 0, 0, 0]], air: ['空気感', [0, 0, 0, 2, 7]] };
/** 声や音を整える。順番は、掃除 → 形 → 響き */
export function afxChain(ctx, x, input) {
  if (!x) return input; let o = input; const f = (...a) => filt(ctx, ...a);
  if (x.rumble) o = link(o, f('highpass', 40 + x.rumble * 90, 0.7), f('highpass', 40 + x.rumble * 90, 0.7));
  if (x.hum) for (const b of x.hz === 60 ? [60, 120, 180, 240] : x.hz === 50 ? [50, 100, 150, 200] : [50, 60, 100, 120, 150, 180]) o = link(o, f('peaking', b, 14, -34 * x.hum));
  if (x.ess) { // 高い帯だけを、鳴った瞬間におさえる
    const lo1 = f('lowpass', 5200, 0.707), lo2 = f('lowpass', 5200, 0.707), hi1 = f('highpass', 5200, 0.707), hi2 = f('highpass', 5200, 0.707), d = ctx.createDelay(0.05), sum = amp(ctx, 1); d.delayTime.value = 0.006; link(o, lo1, lo2, d, sum); link(o, hi1, hi2, ...squash(ctx, -22 - x.ess * 26, 3 + x.ess * 13, 4, 0.001, 0.06), amp(ctx, 1 - x.ess * 0.25), sum); o = sum;
  }
  const eq = x.eq || (x.eqp && EQS[x.eqp]?.[1]); if (eq) { const k = x.eq ? 1 : x.eqa ?? 1; BANDS.forEach((b, i) => { if (eq[i]) o = link(o, f(i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking', b, i % 4 ? 0.9 : 0, eq[i] * k)); }); }
  if (x.clar) o = link(o, f('peaking', 320, 1, -3 * x.clar), f('peaking', 3200, 0.8, 7 * x.clar));
  if (x.comp) o = link(o, ...squash(ctx, -12 - x.comp * 26, 1.5 + x.comp * 6.5, 12, 0.004, 0.16), amp(ctx, 1 + x.comp * 2));
  if (x.dist) { const w = ctx.createWaveShaper(); w.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * (1 + x.dist * 14)) / Math.tanh(1 + x.dist * 14)); w.oversample = '2x'; o = link(o, w, amp(ctx, 1 - x.dist * 0.45)); }
  if (x.width !== undefined && x.width !== 0) { const sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2), w = 1 + x.width, a = (1 + w) / 2, b = (1 - w) / 2, up = amp(ctx, 1); up.channelCount = 2; up.channelCountMode = 'explicit'; o.connect(up); up.connect(sp); for (const [s, d, g] of [[0, 0, a], [1, 0, b], [0, 1, b], [1, 1, a]]) { const n = amp(ctx, g); sp.connect(n, s); n.connect(mg, 0, d); } o = mg; }
  if (x.echo) { const s = amp(ctx, 1), d = ctx.createDelay(2), g = amp(ctx, x.echo * 0.6); d.delayTime.value = x.echot ?? 0.3; o.connect(s); o.connect(d); d.connect(g); g.connect(d); g.connect(s); o = s; }
  if (x.revb) o = reverb(ctx, o, x.room || 'hall', x.revb * 0.9);
  return o;
}

// ---- ノイズと響きの除去（先に計算しておく） ----
let worker = null, jobs = new Map(), nid = 0; export const Clean = { busy: 0, p: 0 };
const cleanKey = (x) => `${(x.nr || 0).toFixed(2)}|${(x.dr || 0).toFixed(2)}`;
/** 掃除した音。まだなら計算を始めて、いったん元の音を返す */
export function bufOf(a, x) { if (!x || (!x.nr && !x.dr)) return a.buffer; const k = cleanKey(x), q = (a.clean ||= new Map()).get(k); if (q?.buffer) return q.buffer; if (!q) clean(a, x); return a.buffer; }
export function clean(a, x) {
  const k = cleanKey(x), m = (a.clean ||= new Map()), old = m.get(k); if (old) return old.done; const b = a.buffer; if (!b) return Promise.resolve(null);
  worker ||= (() => { const w = new Worker(new URL('./denoise-worker.js', import.meta.url)); w.onmessage = ({ data }) => { const j = jobs.get(data.id); if (!j) return; if (data.out) { jobs.delete(data.id); Clean.busy--; j.ok(data.out); } else Clean.p = data.p; emit('clean'); }; w.onerror = (e) => { console.error('denoise', e.message); for (const j of jobs.values()) j.ok(null); jobs.clear(); Clean.busy = 0; emit('clean'); }; return w; })();
  const q = {}; m.set(k, q); if (m.size > 4) for (const [kk, v] of m) if (kk !== k && v.buffer) { m.delete(kk); break; } Clean.busy++; Clean.p = 0; emit('clean');
  q.done = new Promise((ok) => { const id = ++nid, chans = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i).slice()); jobs.set(id, { ok }); worker.postMessage({ id, chans, nr: x.nr || 0, dr: x.dr || 0, sr: b.sampleRate }, chans.map((c) => c.buffer)); }).then((out) => { if (!out) { m.delete(k); toast('音を整えられませんでした'); return null; } const n = new AudioBuffer({ length: out[0].length, sampleRate: b.sampleRate, numberOfChannels: out.length }); out.forEach((c, i) => n.copyToChannel(c, i)); q.buffer = n; emit('audio'); return n; });
  return q.done;
}
/** 書き出しの前に、必要な掃除をすべて終わらせる */
export const cleanAll = (P) => Promise.all(P.clips.map((c) => { const a = asset(c), x = c.afx; return a?.buffer && (x?.nr || x?.dr) ? clean(a, x) : null; }));

// ---- 組み立て ----
/** タイムラインの t0 以降を ctx の時刻 when から鳴らす。返り値は止める関数 */
export function schedule(ctx, dest, P, t0, when, until = Infinity, opt = {}) {
  const nodes = [], total = duration(P), solo_ = P.tracks.some((k) => k.solo && k.kind === 'audio'), bus = {}, master = amp(ctx, P.mix?.vol ?? 1); link(afxChain(ctx, P.mix?.afx, master), dest); nodes.push(master);
  const busOf = (tk) => { if (!tk) return master; if (bus[tk.id]) return bus[tk.id].in; const i = amp(ctx, 1), g = amp(ctx, tk.vol ?? 1), p = ctx.createStereoPanner(); p.pan.value = tk.pan || 0; link(afxChain(ctx, tk.afx, i), g, p, master); const q = (bus[tk.id] = { in: i, g, p }); if (opt.meters) { q.an = ctx.createAnalyser(); q.an.fftSize = 512; p.connect(q.an); } nodes.push(i, g, p); return i; };
  let voice = null;
  for (const c of P.clips) {
    if ((c.type !== 'audio' && c.type !== 'video') || c.off || (c.vol === 0 && !c.kf?.vol?.length)) continue;
    const tk = track(c.track, P); if (tk?.muted || (solo_ && !tk?.solo)) continue;
    const a = asset(c); if (!a?.buffer) continue; const sp0 = c.speed || 1;
    // クロスフェード：前後のクリップと重なる分だけ、早く始めて遅く終える
    const pv = prevOf(c, P), pre = pv?.trans && pv.type === 'audio' && c.type === 'audio' && !c.curve ? Math.min(pv.trans.dur / 2, (c.rev ? a.buffer.duration - c.in - c.len : c.in) / sp0) : 0, nx0 = c.trans && c.type === 'audio' ? nextOf(c, P) : null, post = nx0 && !c.curve ? Math.min(c.trans.dur / 2, (c.rev ? c.in : a.buffer.duration - c.in - c.len) / sp0) : 0;
    const S0 = c.start - Math.max(0, pre), e = Math.min(end(c) + Math.max(0, post), Math.max(total, end(c))); if (e <= t0 + 0.005 || S0 >= until) continue;
    const s = ctx.createBufferSource(), from = Math.max(t0, S0), at = when + from - t0, u = from - c.start, d = e - from, buf = bufOf(a, c.afx), pitch = (c.voice === 'high' ? 1.32 : c.voice === 'low' ? 0.78 : 1) * (c.semi ? 2 ** (c.semi / 12) : 1), sa = buf === a.buffer ? a : { ...a, id: a.id + cleanKey(c.afx), buffer: buf };
    if (c.curve) {
      s.buffer = buf; const n = Math.max(2, Math.ceil(d * 20)), cv = Float32Array.from({ length: n }, (_, i) => rateAt(c, u + (d * i) / (n - 1))); s.playbackRate.value = cv[0]; try { s.playbackRate.setValueCurveAtTime(cv, at, d); } catch { /* 重なりは無視 */ } s.start(at, srcTime(c, u)); s.stop(at + d);
    } else {
      const keep = (c.pitch !== false && Math.abs(sp0 - 1) > 0.02 && sp0 <= 4) || pitch !== 1, eff = keep ? { ...c, speed: sp0 / pitch } : c, st = keep && Math.abs(eff.speed - 1) > 0.01 ? stretched(sa, eff) : null, off = Math.max(0, u);
      if (st) { s.buffer = c.rev ? reversed(st) : st; s.playbackRate.value = pitch; s.start(at + Math.max(0, -u), Math.max(0, c.rev ? st.duration - c.len / eff.speed : 0) + off * pitch); } else if (c.rev) { s.buffer = reversed(buf); s.playbackRate.value = sp0; s.start(at, Math.max(0, buf.duration - (c.in + c.len) + u * sp0)); } else { s.buffer = buf; s.playbackRate.value = sp0; s.start(at, Math.max(0, c.in + u * sp0)); }
      s.stop(at + d);
    }
    // 音量：線（キーフレーム）、フェード、クロスフェードを1本にまとめる
    const g = ctx.createGain(), G = g.gain, fi = c.fi || 0, fo = c.fo || 0, base = c.vol ?? 1, D = end(c) - c.start, X1 = Math.max(0, pre), X2 = Math.max(0, post), sm = pv?.trans && X1 ? pv.trans.dur / 2 : 0, em = nx0 && X2 ? c.trans.dur / 2 : 0;
    const lv = (x) => { let v = kfVal(c, 'vol', clamp(x, 0, D), base); if (fi && x < fi) v *= clamp(x / fi, 0, 1); if (fo && x > D - fo) v *= clamp((D - x) / fo, 0, 1); if (sm && x < sm) v *= Math.sin(clamp((x + X1) / (X1 + sm), 0, 1) * Math.PI * 0.5); if (em && x > D - em) v *= Math.cos(clamp((x - D + em) / (em + X2), 0, 1) * Math.PI * 0.5); return Math.max(0, v); };
    if (c.kf?.vol?.length || fi || fo || sm || em) { const n = Math.max(2, Math.min(4000, Math.ceil(d * 60) + 1)), cv = Float32Array.from({ length: n }, (_, i) => lv(u + (d * i) / (n - 1))); G.value = cv[0]; try { G.setValueCurveAtTime(cv, at, Math.max(0.01, d - 0.001)); } catch { G.value = base; } } else G.value = base;
    // 前後をごく短くなじませてプチッという音を防ぐ
    const dk = ctx.createGain(), K = dk.gain; K.setValueAtTime(u < 0.004 && !fi && !sm ? 0 : 1, at); K.linearRampToValueAtTime(1, at + 0.006); if (!fo && !em) { K.setValueAtTime(1, at + Math.max(0.007, d - 0.008)); K.linearRampToValueAtTime(0, at + d); }
    link(afxChain(ctx, c.afx, voiceChain(ctx, c.voice, s)), g, dk); let tail = dk;
    if (c.pan || c.kf?.pan?.length) { const p = ctx.createStereoPanner(); if (c.kf?.pan?.length) { const n = Math.max(2, Math.ceil(d * 30)); try { p.pan.setValueCurveAtTime(Float32Array.from({ length: n }, (_, i) => clamp(kfVal(c, 'pan', u + (d * i) / (n - 1), c.pan || 0), -1, 1)), at, Math.max(0.01, d - 0.001)); } catch { p.pan.value = c.pan || 0; } } else p.pan.value = c.pan; tail.connect(p); tail = p; }
    if (c.duck) {
      voice ||= voiceTimeline(P); const q = ctx.createGain(), Q = q.gain, low = 1 - (c.duck === true ? 0.72 : c.duck), ft = c.duckf ?? 0.3, inV = voice.some(([x, y]) => from >= x && from < y); Q.setValueAtTime(inV ? low : 1, at); let last = -1;
      for (const [x, y] of voice) { if (y < from || x > e) continue; const p = at + x - from, z = at + y - from; if (p > at) { const k = Math.max(at + 0.001, last, p - ft * 0.6); Q.setValueAtTime(1, k); Q.linearRampToValueAtTime(low, Math.max(k + 0.02, p)); } const nx = voice.find(([m]) => m > y); if (!nx || nx[0] - y > 0.6) { Q.setValueAtTime(low, Math.max(at + 0.002, z)); last = Math.max(at + 0.002, z) + ft + 0.08; Q.linearRampToValueAtTime(1, last); } }
      tail.connect(q); tail = q;
    }
    tail.connect(busOf(tk)); nodes.push(s, dk);
  }
  const stop = () => { for (const n of nodes) { try { n.stop?.(); } catch { /* 未開始 */ } try { n.disconnect(); } catch { /* 済み */ } } }; stop.bus = bus; stop.master = master; return stop;
}
/** 書き出し用に全体をまとめて計算する。loud: 目標の大きさ（LUFS） */
export async function renderMix(P, from = 0, to = duration(P), sr = 48000, { loud } = {}) {
  if (!P.clips.some((c) => (c.type === 'audio' || c.type === 'video') && (c.vol !== 0 || c.kf?.vol?.length) && asset(c)?.buffer)) return null; await cleanAll(P);
  const n = Math.max(1, Math.ceil((to - from) * sr)), run = (fn) => { const ctx = new OfflineAudioContext(2, n, sr), [lim, back] = squash(ctx, -3, 16, 3, 0.002, 0.12); link(lim, back, ctx.destination); fn(ctx, lim); return ctx.startRendering(); };
  const out = await run((ctx, lim) => schedule(ctx, lim, P, from, 0, to)); if (!loud) return out; const l = lufs(out); if (!Number.isFinite(l) || Math.abs(l - loud) < 0.4) return out; const o2 = await run((ctx, lim) => { const s = ctx.createBufferSource(); s.buffer = out; link(s, amp(ctx, 10 ** (clamp(loud - l, -24, 24) / 20)), lim); s.start(); }), l2 = lufs(o2); let pk = 0; for (let c = 0; c < 2; c++) for (const v of o2.getChannelData(c)) { const m = v < 0 ? -v : v; if (m > pk) pk = m; } const k = Math.min(10 ** (clamp(loud - l2, -6, 6) / 20), 0.98 / Math.max(pk, 1e-6)); if (Number.isFinite(k) && Math.abs(k - 1) > 0.01) for (let c = 0; c < 2; c++) { const d = o2.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; } return o2;
}
/** 聞こえ方に合わせた大きさ（LUFS）。静かな所は数えない */
export function lufs(buf, a = 0, len = buf.duration) {
  const sr = buf.sampleRate, i0 = Math.floor(a * sr), n = Math.min(buf.length - i0, Math.floor(len * sr)), ch = Math.min(2, buf.numberOfChannels), hop = Math.floor(sr * 0.1), bl = Math.floor(n / hop); if (bl < 4) return -Infinity; const pw = new Float64Array(bl);
  const bi = (f0, Q, G, hp) => { const w = (2 * Math.PI * f0) / sr, al = Math.sin(w) / (2 * Q), c = Math.cos(w); if (hp) { const a0 = 1 + al; return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0]; } const A = 10 ** (G / 40), q = 2 * Math.sqrt(A) * al, a0 = A + 1 - (A - 1) * c + q; return [(A * (A + 1 + (A - 1) * c + q)) / a0, (-2 * A * (A - 1 + (A + 1) * c)) / a0, (A * (A + 1 + (A - 1) * c - q)) / a0, (2 * (A - 1 - (A + 1) * c)) / a0, (A + 1 - (A - 1) * c - q) / a0]; }, F1 = bi(1681, 0.7072, 4), F2 = bi(38.1, 0.5, 0, true);
  for (let k = 0; k < ch; k++) { const d = buf.getChannelData(k); let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, v1 = 0, v2 = 0; for (let b = 0; b < bl; b++) { let s = 0; for (let i = b * hop, e = i + hop; i < e; i++) { const x = d[i0 + i], y = F1[0] * x + F1[1] * x1 + F1[2] * x2 - F1[3] * y1 - F1[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; const v = F2[0] * y + F2[1] * u1 + F2[2] * u2 - F2[3] * v1 - F2[4] * v2; u2 = u1; u1 = y; v2 = v1; v1 = v; s += v * v; } pw[b] += s / hop / (ch === 1 ? 0.5 : 1); } }
  const m = []; for (let b = 0; b + 4 <= bl; b++) m.push((pw[b] + pw[b + 1] + pw[b + 2] + pw[b + 3]) / 4); const L = (x) => -0.691 + 10 * Math.log10(x + 1e-12), g1 = m.filter((x) => L(x) > -70); if (!g1.length) return -Infinity; const r = L(g1.reduce((x, y) => x + y, 0) / g1.length) - 10, g2 = g1.filter((x) => L(x) > r); return L(g2.reduce((x, y) => x + y, 0) / g2.length);
}

// ---- プレビュー再生の時計 ----
export const Clock = {
  stop: null, t0: 0, w0: 0, real: false, out: null, meter: null, rate: 1,
  async start(t, rate = 1) {
    const ctx = audioCtx(); if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 250))]);
    this.halt();
    if (!this.out) { const [lim, back] = squash(ctx, -3, 16, 3, 0.002, 0.12); this.out = lim; lim.connect(back); const sp = ctx.createChannelSplitter(2); this.meter = [0, 1].map((i) => { const m = ctx.createAnalyser(); m.fftSize = 1024; sp.connect(m, i); return m; }); back.connect(ctx.destination); back.connect(sp); }
    this.t0 = t; this.real = ctx.state === 'running'; this.rate = rate;
    if (rate !== 1) { this.w0 = performance.now() / 1000; this.real = false; return; } // 早送りは音なし
    if (this.real) { this.w0 = ctx.currentTime + 0.05; this.stop = schedule(ctx, this.out, S.P, t, this.w0, Infinity, { meters: true }); } else this.w0 = performance.now() / 1000;
  },
  now() { return this.real ? Math.max(this.t0, this.t0 + audioCtx().currentTime - this.w0 - (audioCtx().outputLatency || 0) * 0.8) : this.t0 + (performance.now() / 1000 - this.w0) * (this.rate || 1); },
  halt() { this.stop?.(); this.stop = null; },
  /** 左右の今の大きさ（0〜1） */
  level() { if (!this.meter || !S.playing) return [0, 0]; const d = (this.buf ||= new Float32Array(1024)); return this.meter.map((a) => { a.getFloatTimeDomainData(d); let m = 0; for (const x of d) { const v = x < 0 ? -x : x; if (v > m) m = v; } return m; }); },
  /** 段ごとの大きさ */
  trackLevel(id) { const an = this.stop?.bus?.[id]?.an; if (!an || !S.playing) return 0; const d = (this.b2 ||= new Float32Array(512)); an.getFloatTimeDomainData(d); let m = 0; for (const x of d) { const v = x < 0 ? -x : x; if (v > m) m = v; } return m; },
  /** 再生したまま、段の音量と左右を変える */
  tune(P = S.P) { const b = this.stop?.bus; if (!b) return; for (const t of P.tracks) if (b[t.id]) { b[t.id].g.gain.value = t.vol ?? 1; b[t.id].p.pan.value = t.pan || 0; } if (this.stop.master) this.stop.master.gain.value = P.mix?.vol ?? 1; },
};
/** 音を1つだけ試し聴き */
let one;
export async function preview(buffer, max = 8) { const ctx = audioCtx(); await ctx.resume().catch(() => {}); one?.stop?.(); const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buffer; g.gain.value = 0.9; s.connect(g).connect(ctx.destination); s.start(); s.stop(ctx.currentTime + max); one = s; return s; }
export const stopPreview = () => { try { one?.stop(); } catch { /* 済み */ } one = null; };
export { peaksOf };
