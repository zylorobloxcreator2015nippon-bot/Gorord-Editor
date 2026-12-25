// 書き出し：MP4 / WebM / GIF / 静止画 / 音声 / SRT。すべて端末の中で処理する
import { S, sleep, loadScript, mkCanvas, canvasBlob, clamp, tcf } from './util.js';
import { zip } from './zip.js';
import { asset, duration, end, isVisual, mains, seqP, shows, srcTime, transitionAt } from './project.js';
import { loadMB, blobOf, mkVideo, seekVideo, urlOf } from './media.js';
import { renderMix } from './audio.js';
import { fontsReady, plain } from './text.js';
import { ensureCut } from './cut.js';

class Cancelled extends Error { constructor() { super('cancelled'); this.cancelled = true; } }
const check = (sig) => { if (sig?.aborted) throw new Cancelled(); };

/** 書き出し用の正確なコマ取り。使えるなら WebCodecs、だめなら <video> を1コマずつ送る。ti: 全体のコマの補い方 */
export class ExportSource {
  constructor(P, limit, { ti } = {}) { this.P = P; this.limit = limit; this.ti = ti ?? P.ti; this.exact = true; this.map = new Map(); this.subs = new Map(); }
  /** times: 描く時刻の並び。null は使わないコマ */
  async open(times) {
    const M = window.VideoDecoder ? await loadMB().catch(() => null) : null, vis = times.map((t) => (t === null ? new Set() : this.visible(t))); this.vis = vis; this.times = times;
    for (const c of this.P.clips) {
      if (c.type !== 'video' || c.off) continue; const a = asset(c); if (!a) continue;
      if (a.kind === 'seq') { const Q = seqP(a); if (!Q) continue; const D = Math.max(0, duration(Q) - 1e-3), ts = times.map((t, i) => (vis[i].has(c.id) ? clamp(srcTime(c, t - c.start), 0, D) : null)); if (!ts.some((x) => x !== null)) continue; const q = new ExportSource(Q, this.limit, { ti: c.ti || this.ti }); this.subs.set(c.id, q); await q.open(ts); continue; }
      const ts = []; times.forEach((t, i) => { if (vis[i].has(c.id)) ts.push(srcTime(c, t - c.start)); }); if (!ts.length) continue;
      const r = { c, a, n: 0, ti: c.ti || this.ti }; this.map.set(c.id, r);
      if (M) try {
        r.input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(await blobOf(a)) }); const tr = await r.input.getPrimaryVideoTrack(); if (!tr || !(await tr.canDecode())) throw 0;
        const t0 = (r.t0 = await tr.getFirstTimestamp()), k = Math.min(1, this.limit / Math.max(a.w, a.h)), up = ts.every((x, i) => !i || x >= ts[i - 1] - 1e-4), inter = r.ti && r.ti !== 'none' && up && ts.length > 1, sink = new M.CanvasSink(tr, { width: Math.max(2, Math.round((a.w * k) / 2) * 2), height: Math.max(2, Math.round((a.h * k) / 2) * 2), fit: 'fill', poolSize: inter ? 5 : 3 });
        if (inter) { r.pair = sink.canvases(Math.max(t0, ts[0] + t0 - 0.2), ts[ts.length - 1] + t0 + 0.4)[Symbol.asyncIterator](); r.A = null; r.B = (await r.pair.next()).value || null; if (!r.B) throw 0; r.it = true; } else { r.it = sink.canvasesAtTimestamps(ts.map((x) => Math.max(t0, x + t0)))[Symbol.asyncIterator](); const f = await r.it.next(); if (f.done) throw 0; r.first = f.value; }
      } catch { r.it = null; r.pair = null; r.input?.dispose?.(); r.input = null; }
      if (!r.it) { r.v = mkVideo(urlOf(a)); await new Promise((ok) => { r.v.onloadeddata = ok; r.v.onerror = ok; setTimeout(ok, 9000); }); }
    }
  }
  visible(t) {
    const P = this.P, ids = new Set();
    for (const tr of P.tracks) { if (tr.kind === 'audio') continue; const x = transitionAt(t, P, tr.id); if (x?.a) ids.add(x.a.id); if (x?.b) ids.add(x.b.id); }
    for (const c of P.clips) if (c.type === 'video' && !c.off && t >= c.start - 1e-4 && t < end(c)) ids.add(c.id);
    const m = mains(P), l = m[m.length - 1]; if (l && t >= end(l) - 1e-6 && t < end(l) + 0.06) ids.add(l.id); return ids;
  }
  async prepare(i, t) {
    for (const id of this.vis[i]) {
      const q = this.subs.get(id); if (q) { await q.prepare(i, q.times[i]); continue; }
      const r = this.map.get(id); if (!r) continue;
      if (r.pair) { const want = Math.max(r.t0, srcTime(r.c, t - r.c.start) + r.t0); while (r.B && r.B.timestamp <= want + 1e-4) { r.A = r.B; r.B = (await r.pair.next()).value || null; r.flow = undefined; r.nf = (r.nf || 0) + 1; } if (!r.A) { r.A = r.B; r.nf = (r.nf || 0) + 1; } r.k = r.B && r.B !== r.A ? clamp((want - r.A.timestamp) / Math.max(1e-4, r.B.timestamp - r.A.timestamp), 0, 1) : 0; r.cv = (r.k > 0.5 && r.B ? r.B : r.A).canvas; } else if (r.it) { let f; if (r.first !== undefined) { f = r.first; r.first = undefined; } else f = (await r.it.next()).value; if (f) r.cv = f.canvas; } else { await seekVideo(r.v, srcTime(r.c, t - r.c.start)); r.cv = r.v; }
      r.n++; if (r.c.cut?.on && r.cv) await ensureCut(r.c, r.cv, r.n);
    }
    for (const c of this.P.clips) if (c.type === 'image' && c.cut?.on && shows(c, t)) { const a = asset(c); if (a?.cv) await ensureCut(c, a.cv, a.ver); }
  }
  sub(c) { return this.subs.get(c.id); }
  frame(c, u, e) {
    const a = asset(c); if (!a) return null;
    if (a.kind === 'image') return a.cv ? { key: 'i.' + a.id, src: a.cv, w: a.w, h: a.h, ver: a.ver, mip: true } : null;
    const r = this.map.get(c.id); if (!r?.cv) return null; const W = r.cv.videoWidth || r.cv.width, H = r.cv.videoHeight || r.cv.height;
    if (e && r.pair && r.B && r.B !== r.A && r.k > 0.02 && r.k < 0.98) { // 前後のコマの間を作る
      const p = 'p.' + c.id, A = { ...e.upload(p + (r.nf & 1), r.A.canvas, W, H, r.nf) }, B = { ...e.upload(p + (r.nf & 1 ? 0 : 1), r.B.canvas, W, H, r.nf + 1) }; if (r.cutAt !== r.nf) { r.cutAt = r.nf; r.jump = e.differ(A, B) > 0.17; }
      if (!r.jump) { if (r.ti === 'flow') { if (r.flowAt !== r.nf) { if (r.fl) e.ffree(r.fl.F, r.fl.G); r.fl = e.flow(A, B); r.flowAt = r.nf; } } this.e = e; return Object.assign(e.between(A, B, r.ti === 'flow' ? r.fl : null, r.k, W, H), { once: true }); }
    }
    return { key: 'x.' + c.id, src: r.cv, w: W, h: H, ver: r.n };
  }
  raw(c) { return this.map.get(c.id)?.cv || asset(c)?.cv; }
  close() { for (const q of this.subs.values()) q.close(); this.subs.clear(); for (const r of this.map.values()) { if (r.fl && this.e) this.e.ffree(r.fl.F, r.fl.G); r.pair?.return?.(); r.it?.return?.(); r.input?.dispose?.(); if (r.v) { r.v.removeAttribute('src'); r.v.load(); } } this.map.clear(); }
}

export const SIZES = { 480: '480p', 720: '720p', 1080: '1080p', 1440: '2K', 2160: '4K' };
export function outSize(P, short) { const k = short / Math.min(P.w, P.h); return [Math.round((P.w * k) / 2) * 2, Math.round((P.h * k) / 2) * 2]; }
export const bitrate = (w, h, fps, q) => Math.round(w * h * fps * ({ low: 0.055, mid: 0.1, high: 0.17 }[q] || 0.1) * (fps > 40 ? 0.75 : 1));
export const estimate = (P, o) => { const [w, h] = outSize(P, o.short); return ((o.br || bitrate(w, h, o.fps, o.q)) + 192000) / 8; };
/** この端末で作れる映像の形式 */
export const CODECS = { avc: ['H.264', 'mp4', 'どこでも再生できる'], hevc: ['H.265', 'mp4', '同じ画質で小さい'], av1: ['AV1', 'mp4', 'もっと小さい・時間がかかる'], vp9: ['VP9', 'webm', 'ウェブ向け・透明も可'] };
export async function codecsFor(w, h, fps) { if (!window.VideoEncoder) return ['avc']; const M = await loadMB(), out = []; for (const c in CODECS) if (await M.canEncodeVideo(c, { width: w, height: h, frameRate: fps, quality: new M.Quality({ bitrate: 6e6 }) }).catch(() => false)) out.push(c); return out; }
/** 画面のすみに、時刻や作品名を入れる */
function stamp(R, rt, o, t, i, W, H) {
  if (!o.over) return; const cv = (stamp.cv ||= mkCanvas(8, 8)), fs = Math.max(12, Math.round(Math.min(W, H) * 0.038)), txt = o.over === 'tc' ? tcf(t, o.fps) : o.over === 'frame' ? `${i + 1}` : o.over === 'name' ? (o.P || S.P).name : String(o.overText || ''); if (!txt) return; const g = cv.getContext('2d'), font = `700 ${fs}px "IBM Plex Sans JP",sans-serif`; g.font = font; const w = Math.ceil(g.measureText(txt).width + fs), hh = Math.ceil(fs * 1.6); if (stamp.k !== txt + W) { cv.width = w; cv.height = hh; g.font = font; if (o.over !== 'text') { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, w, hh); } else { g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = fs * 0.2; } g.fillStyle = o.over === 'text' ? 'rgba(255,255,255,.8)' : '#fff'; g.textBaseline = 'middle'; g.fillText(txt, fs / 2, hh / 2); stamp.k = txt + W; stamp.v = (stamp.v || 0) + 1; }
  const m = fs * 0.8, right = o.over === 'text', x = right ? W - m - cv.width : m, y = right ? H - m - hh : m, e = R.eng; e.layer(rt, e.upload('stamp', cv, cv.width, cv.height, stamp.v), { m: [(2 * cv.width) / W, 0, 0, 0, (2 * hh) / H, 0, -1 + (2 * x) / W, -1 + (2 * y) / H, 1], w: cv.width, h: hh }, {});
}

/** 動画にする。{short, fps, q, from, to} → {blob, ext, w, h, dur} */
export async function exportVideo(R, o, onProgress = () => {}, signal) {
  let P = o.P || S.P; if (o.nocap) P = { ...P, clips: P.clips.filter((c) => c.role !== 'caption') }; if (o.alpha) P = { ...P, bg: 'none' }; const [W, H] = outSize(P, o.short), fps = o.fps, from = o.from ?? 0, to = o.to ?? duration(P), n = Math.max(1, Math.round((to - from) * fps));
  if (!window.VideoEncoder) return recordRealtime(R, P, W, H, o, onProgress, signal);
  onProgress(0, '準備しています');
  const M = await loadMB();
  await fontsReady(P.clips);
  const br = o.br || bitrate(W, H, fps, o.q), q = new M.Quality({ bitrate: br });
  let codec = null;
  for (const c of [...new Set([o.alpha ? 'vp9' : o.codec, 'avc', 'hevc', 'vp9', 'vp8'])].filter(Boolean)) if (await M.canEncodeVideo(c, { width: W, height: H, frameRate: fps, quality: q }).catch(() => false)) { codec = c; break; }
  if (!codec) return recordRealtime(R, P, W, H, o, onProgress, signal);
  const mp4 = !['vp9', 'vp8'].includes(codec), mov = mp4 && o.mov;
  onProgress(0.01, '音を仕上げています');
  const mix = o.mute ? null : await renderMix(P, from, to, 48000, { loud: o.loud || undefined });
  let ac = null;
  if (mix) {
    if (mp4) { if (!(await M.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }).catch(() => false))) { await loadScript('vendor/mediabunny-aac-encoder.min.js'); window.MediabunnyAacEncoder.registerAacEncoder(); } ac = 'aac'; } else ac = 'opus';
  }
  check(signal);
  const out = new M.Output({ format: mov ? new M.MovOutputFormat({ fastStart: 'in-memory' }) : mp4 ? new M.Mp4OutputFormat({ fastStart: 'in-memory' }) : new M.WebMOutputFormat(), target: new M.BufferTarget() });
  const cv = R.cv, keep = [cv.width, cv.height];
  const src = new ExportSource(P, Math.max(W, H), { ti: o.ti });
  const times = Array.from({ length: n }, (_, i) => from + i / fps);
  try {
    cv.width = W; cv.height = H;
    const vs = new M.CanvasSource(cv, { codec, quality: q, keyFrameInterval: 2, ...(o.alpha && !mp4 ? { alpha: 'keep' } : {}) });
    out.addVideoTrack(vs, { frameRate: fps });
    let as;
    if (ac) { as = new M.AudioBufferSource({ codec: ac, quality: new M.Quality({ bitrate: 192000 }) }); out.addAudioTrack(as); }
    await out.start();
    await src.open(times);
    const audio = as ? as.add(mix).then(() => as.close()) : null;
    let last = performance.now();
    for (let i = 0; i < n; i++) {
      check(signal);
      const t = times[i];
      await src.prepare(i, t);
      const rt = R.frame(P, t, src, W, H, { beat: o.beat?.(t) || 0 }); stamp(R, rt, { ...o, P }, t - (o.over === 'tc' ? 0 : 0), i, W, H);
      R.present(rt);
      await vs.add(i / fps, 1 / fps);
      if (performance.now() - last > 60) { last = performance.now(); onProgress(0.02 + 0.95 * (i / n), `${i + 1} / ${n} コマ`); await sleep(0); }
    }
    vs.close();
    await audio;
    onProgress(0.98, 'ファイルにまとめています');
    await out.finalize();
    return { blob: new Blob([out.target.buffer], { type: mov ? 'video/quicktime' : mp4 ? 'video/mp4' : 'video/webm' }), ext: mov ? 'mov' : mp4 ? 'mp4' : 'webm', w: W, h: H, dur: to - from, codec };
  } catch (e) { try { await out.cancel(); } catch { /* 済み */ } throw e; } finally { src.close(); cv.width = keep[0]; cv.height = keep[1]; }
}

/** 古いブラウザ向け：再生しながら録画する */
async function recordRealtime(R, P, W, H, o, onProgress, signal) {
  if (!window.MediaRecorder || !R.cv.captureStream) throw new Error('このブラウザは動画の書き出しに対応していません。最新のChromeかSafariで開いてください');
  const from = o.from ?? 0, to = o.to ?? duration(P), fps = Math.min(60, o.fps);
  await fontsReady(P.clips);
  const mix = await renderMix(P, from, to), cv = R.cv, keep = [cv.width, cv.height];
  cv.width = W; cv.height = H;
  const st = cv.captureStream(fps), ctx = new AudioContext(), dst = ctx.createMediaStreamDestination();
  let s;
  if (mix) { s = ctx.createBufferSource(); s.buffer = mix; s.connect(dst); dst.stream.getAudioTracks().forEach((k) => st.addTrack(k)); }
  const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: bitrate(W, H, fps, o.q) }), chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const src = o.live;
  const done = new Promise((r) => { rec.onstop = r; });
  await ctx.resume(); rec.start(500); s?.start();
  const t0 = ctx.currentTime;
  try {
    for (;;) {
      check(signal);
      const t = from + ctx.currentTime - t0; if (t >= to) break;
      src.prime(P, t, true);
      R.present(R.frame(P, t, src, W, H, { beat: o.beat?.(t) || 0 }));
      onProgress((t - from) / (to - from), '再生しながら録画しています。このまま画面を開いておいてください');
      await new Promise((r) => requestAnimationFrame(r));
    }
  } finally { rec.stop(); await done; ctx.close(); cv.width = keep[0]; cv.height = keep[1]; }
  const mp4 = type.includes('mp4');
  return { blob: new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm', w: W, h: H, dur: to - from };
}

/** 今の1コマを画像にする */
export async function renderStill(R, t, W, H, { type = 'image/png', q = 0.95, bg = null } = {}) {
  const P = S.P;
  await fontsReady(P.clips);
  const src = new ExportSource(P, Math.max(W, H));
  try {
    await src.open([t]); await src.prepare(0, t);
    const rt = R.frame(P, t, src, W, H, {}), px = R.eng.read(rt); R.eng.free(rt);
    const cv = mkCanvas(W, H), g = cv.getContext('2d'), im = g.createImageData(W, H), d = im.data;
    for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; if (a === 255 || a === 0) { d[i] = px[i]; d[i + 1] = px[i + 1]; d[i + 2] = px[i + 2]; } else { const k = 255 / a; d[i] = Math.min(255, px[i] * k); d[i + 1] = Math.min(255, px[i + 1] * k); d[i + 2] = Math.min(255, px[i + 2] * k); } d[i + 3] = a; }
    g.putImageData(im, 0, 0);
    if (type !== 'image/png' && type !== 'image/webp' || bg) { const c2 = mkCanvas(W, H), g2 = c2.getContext('2d'); g2.fillStyle = bg || '#ffffff'; g2.fillRect(0, 0, W, H); g2.drawImage(cv, 0, 0); return { canvas: c2, blob: await canvasBlob(c2, type, q) }; }
    return { canvas: cv, blob: await canvasBlob(cv, type, q) };
  } finally { src.close(); }
}

/** 色数を減らしたときの縞をめだたなくする */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v - 7.5) * 0.62);
function dither(px, w) { for (let i = 0, n = px.length / 4; i < n; i++) { const o = BAYER[((Math.floor(i / w) & 3) << 2) | (i % w & 3)], j = i * 4; for (let k = 0; k < 3; k++) { const v = px[j + k] + o; px[j + k] = v < 0 ? 0 : v > 255 ? 255 : v; } } }

export async function exportGif(R, { long = 420, fps = 12, from = 0, to }, onProgress, signal) {
  const P = S.P, { GIFEncoder, quantize, applyPalette } = await import('../vendor/gifenc.esm.js');
  to = Math.min(to ?? duration(P), from + 15);
  const k = long / Math.max(P.w, P.h), W = Math.round(P.w * k), H = Math.round(P.h * k), n = Math.max(1, Math.round((to - from) * fps)), times = Array.from({ length: n }, (_, i) => from + i / fps);
  await fontsReady(P.clips);
  const src = new ExportSource(P, long * 1.5), gif = GIFEncoder();
  await src.open(times);
  try {
    for (let i = 0; i < n; i++) {
      check(signal); await src.prepare(i, times[i]);
      const rt = R.frame(P, times[i], src, W, H, {}), px = R.eng.read(rt); R.eng.free(rt); R.eng.sweep();
      dither(px, W); const pal = quantize(px, 256); gif.writeFrame(applyPalette(px, pal), W, H, { palette: pal, delay: Math.round(100 / fps) * 10 });
      onProgress(i / n, `${i + 1} / ${n} コマ`); await sleep(0);
    }
  } finally { src.close(); }
  gif.finish();
  return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), ext: 'gif', w: W, h: H, dur: to - from };
}
/** 1コマずつの画像を、まとめて1つのファイルにする */
export async function exportFrames(R, o, onProgress, signal) {
  const P = S.P, [W, H] = outSize(P, o.short), from = o.from ?? 0, to = o.to ?? duration(P), n = Math.max(1, Math.round((to - from) * o.fps)); if (n > 1800) throw new Error(`${n}枚になります。範囲を短くするか、コマ数を減らしてください（1800枚まで）`);
  await fontsReady(P.clips); const times = Array.from({ length: n }, (_, i) => from + i / o.fps), src = new ExportSource(P, Math.max(W, H), { ti: o.ti }), files = [], cv = mkCanvas(W, H), g = cv.getContext('2d'), jpg = o.type === 'image/jpeg'; await src.open(times);
  try { for (let i = 0; i < n; i++) { check(signal); await src.prepare(i, times[i]); const rt = R.frame(P, times[i], src, W, H, { beat: o.beat?.(times[i]) || 0 }), px = R.eng.read(rt); R.eng.free(rt); R.eng.sweep(); const im = g.createImageData(W, H), d = im.data; for (let k = 0; k < px.length; k += 4) { const a = px[k + 3], q = a && a < 255 ? 255 / a : 1; d[k] = Math.min(255, px[k] * q); d[k + 1] = Math.min(255, px[k + 1] * q); d[k + 2] = Math.min(255, px[k + 2] * q); d[k + 3] = a; } g.putImageData(im, 0, 0); files.push({ name: `frame_${String(i + 1).padStart(5, '0')}.${jpg ? 'jpg' : 'png'}`, data: await canvasBlob(cv, jpg ? 'image/jpeg' : 'image/png', 0.94) }); onProgress(i / n, `${i + 1} / ${n} 枚`); await sleep(0); } } finally { src.close(); }
  return { blob: await zip(files), ext: 'zip', w: W, h: H, dur: to - from, n };
}
const wav = (b, bits = 16) => { const n = b.length, c = Math.min(2, b.numberOfChannels), B = bits / 8, v = new DataView(new ArrayBuffer(44 + n * c * B)), s = (o, t) => [...t].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0))); s(0, 'RIFF'); v.setUint32(4, 36 + n * c * B, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true); v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * c * B, true); v.setUint16(32, c * B, true); v.setUint16(34, bits, true); s(36, 'data'); v.setUint32(40, n * c * B, true); const d = Array.from({ length: c }, (_, i) => b.getChannelData(i)); let o = 44; for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { const x = clamp(d[k][i], -1, 1); if (bits === 24) { const y = Math.round(x * 8388607); v.setUint8(o, y & 255); v.setUint8(o + 1, (y >> 8) & 255); v.setUint8(o + 2, (y >> 16) & 255); } else v.setInt16(o, Math.round(x * 32767), true); o += B; } return new Blob([v.buffer], { type: 'audio/wav' }); };
export async function exportAudio(onProgress, { kind = 'm4a', from, to, loud } = {}) {
  const P = S.P, mix = await renderMix(P, from ?? 0, to ?? duration(P), 48000, { loud: loud || undefined }); if (!mix) throw new Error('音がありません');
  if (kind === 'wav') return { blob: wav(mix, 24), ext: 'wav', dur: mix.duration }; onProgress(0.4, '音声を圧縮しています');
  if (kind === 'mp3') { const M = await loadMB(); if (!(await M.canEncodeAudio('mp3').catch(() => false))) { await loadScript('vendor/mediabunny-mp3-encoder.min.js'); window.MediabunnyMp3Encoder.registerMp3Encoder(); } const out = new M.Output({ format: new M.Mp3OutputFormat(), target: new M.BufferTarget() }), as = new M.AudioBufferSource({ codec: 'mp3', quality: new M.Quality({ bitrate: 256000 }) }); out.addAudioTrack(as); await out.start(); await as.add(mix); as.close(); await out.finalize(); return { blob: new Blob([out.target.buffer], { type: 'audio/mpeg' }), ext: 'mp3', dur: mix.duration }; }
  const M = await loadMB();
  if (!(await M.canEncodeAudio('aac').catch(() => false))) { await loadScript('vendor/mediabunny-aac-encoder.min.js'); window.MediabunnyAacEncoder.registerAacEncoder(); }
  const out = new M.Output({ format: new M.Mp4OutputFormat(), target: new M.BufferTarget() }), as = new M.AudioBufferSource({ codec: 'aac', quality: new M.Quality({ bitrate: 192000 }) });
  out.addAudioTrack(as); await out.start(); await as.add(mix); as.close(); await out.finalize();
  return { blob: new Blob([out.target.buffer], { type: 'audio/mp4' }), ext: 'm4a', dur: mix.duration };
}

// ---- 字幕ファイル ----
const ts = (s) => { const ms = Math.round(s * 1000), p = (v, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export const captionsOf = (P = S.P) => P.clips.filter((c) => c.type === 'text' && c.role === 'caption').sort((a, b) => a.start - b.start);
export function toSrt(P = S.P) { const cs = captionsOf(P), list = cs.length ? cs : P.clips.filter((c) => c.type === 'text').sort((a, b) => a.start - b.start); return list.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(end(c))}\n${plain(c.text.str)}\n`).join('\n'); }
export function parseSrt(txt) {
  const out = [], tm = (s) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(s); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000 : 0; };
  for (const b of txt.replace(/\r/g, '').split(/\n\s*\n/)) { const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->')); if (i < 0) continue; const [a, z] = l[i].split('-->'), s = l.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim(); if (s) out.push({ s: tm(a), e: tm(z), text: s }); }
  return out;
}

// ---- 保存 ----
let dl;
export const downloads = () => (dl ||= window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null));
/** 端末の共有メニュー（写真アプリ・SNSなど）へ渡せるか。サイト版だけの機能 */
const fileOf = (name, b) => new File([b], name, { type: b.type });
export const canSend = (name, b) => { try { return !window.claude?.use && window.top === window && !!navigator.canShare?.({ files: [fileOf(name, b)] }); } catch { return false; } };
export async function sendFile(name, b) { try { await navigator.share({ files: [fileOf(name, b)] }); return 'sent'; } catch (e) { return e?.name === 'AbortError' ? 'declined' : 'この端末では、共有メニューに渡せませんでした。「保存する」を使ってください'; } }
/** 保存先を開く。戻り値: 'saved' | 'declined' | 理由 */
export async function saveFile(name, data) {
  const d = await Promise.race([downloads(), sleep(12000).then(() => null)]);
  if (d) {
    try { await d.save({ filename: name, data }); return 'saved'; } catch (e) {
      if (e?.code === 'declined') return 'declined';
      if (e?.code === 'host_unavailable') return 'このアプリでは保存できません。ブラウザかパソコンで同じページを開くと保存できます';
      if (e?.code === 'too_large') return 'ファイルが大きすぎて保存できませんでした。解像度か画質を下げて書き出してください';
      if (e?.code === 'rejected_extension' || e?.code === 'extension_not_enabled') return 'この形式は、この画面からは保存できません';
      if (e?.code === 'rate_limited') return '保存の確認が続いています。少し待ってからもう一度押してください';
      return '保存できませんでした。もう一度お試しください';
    }
  }
  if (window.top === window) { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return 'saved'; }
  return 'この画面では保存機能が使えません。claude.ai で開くと保存できます';
}
export const safeName = (s) => (s || 'maki').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 60) || 'maki';
export { isVisual, clamp };
