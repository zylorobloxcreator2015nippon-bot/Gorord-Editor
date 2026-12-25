// 素材の読み込み：動画・画像・音声、サムネイル、波形、プレビュー用の動画プレイヤー
import { S, uid, mkCanvas, sleep, loadScript, emit, clamp, toast, isTouch } from './util.js';
import { Store } from './project.js';

let actx;
/** 音声コンテキスト。最初の操作のあとで動き出す */
export function audioCtx() { return (actx ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })); }
export const loadMB = async () => { await loadScript('vendor/mediabunny.min.js'); return window.Mediabunny; };

export const blobOf = async (a) => (a.blob ||= a.src ? await (await fetch(a.src)).blob() : null);
export const urlOf = (a) => (a.url ||= a.blob ? URL.createObjectURL(a.blob) : a.src);

const kindByName = (n) => (/\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(n) ? 'video' : /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(n) ? 'audio' : /\.(png|jpe?g|webp|gif|bmp|svg|avif|heic|heif)$/i.test(n) ? 'image' : null);

export async function importFiles(files, onAsset) {
  const out = [];
  for (const f of files) {
    const kind = f.type.split('/')[0];
    const k = ['video', 'audio', 'image'].includes(kind) ? kind : kindByName(f.name);
    if (!k) { toast(`${f.name} は読み込めない形式です`); continue; }
    try {
      const a = await addAsset({ kind: k, name: f.name.replace(/\.[^.]+$/, ''), blob: f });
      out.push(a); onAsset?.(a);
    } catch (e) { console.error(e); toast(`${f.name} を開けませんでした。別の形式（MP4・JPEG・MP3など）で試してください`); }
  }
  return out;
}

export async function addAsset(p) {
  const a = { id: p.id || uid('m'), name: '素材', dur: 0, ver: 1, ...p };
  if (a.src && !a.blob) await blobOf(a); // 途中からの読み出しに頼らないよう、先に全部受け取る
  if (a.kind === 'image') await loadImage(a);
  else if (a.kind === 'video') await probeVideo(a);
  S.assets.set(a.id, a);
  if (!a.src && (a.kind !== 'image' || a.blob)) Store.saveAsset(a);
  if (a.kind === 'video') { makeThumbs(a); decodeAudio(a); }
  if (a.kind === 'audio') { await decodeAudio(a); if (!a.buffer) { S.assets.delete(a.id); throw new Error('音声を読めません'); } a.dur = a.buffer.duration; }
  emit('assets');
  return a;
}
/** 描いた画像（切り抜き結果や静止フレーム）を素材にする */
export function canvasAsset(cv, name = '画像', extra = {}) {
  const a = { id: uid('m'), kind: 'image', name, w: cv.width, h: cv.height, cv, ver: 1, dur: 0, ...extra };
  S.assets.set(a.id, a);
  cv.toBlob?.((b) => { a.blob = b; Store.saveAsset(a); }, 'image/png');
  emit('assets');
  return a;
}

/** 動画に使う写真は、スマホのメモリに合わせて少し小さく持つ */
const maxImg = () => (isTouch && S.mode === 'video' ? 2560 : 4096);
async function loadImage(a) {
  let bmp;
  if (a.blob && a.blob.type !== 'image/svg+xml') { try { bmp = await createImageBitmap(a.blob, { imageOrientation: 'from-image' }); } catch { /* 下の <img> で読む */ } }
  if (!bmp) {
    bmp = new Image(); bmp.decoding = 'async'; bmp.src = urlOf(a);
    await bmp.decode();
  }
  let w = bmp.naturalWidth || bmp.width || 1024, h = bmp.naturalHeight || bmp.height || 1024;
  const k = Math.min(1, maxImg() / Math.max(w, h));
  w = Math.round(w * k); h = Math.round(h * k);
  const cv = mkCanvas(w, h);
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  Object.assign(a, { cv, w, h });
}

export function mkVideo(src) {
  const v = document.createElement('video');
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto'; v.disableRemotePlayback = true;
  v.src = src;
  return v;
}
const once = (el, ev, ms = 12000) => new Promise((ok, ng) => {
  const done = () => { clearTimeout(t); el.removeEventListener(ev, done); el.removeEventListener('error', bad); ok(); };
  const bad = () => { clearTimeout(t); ng(new Error('この端末では再生できない動画です')); };
  const t = setTimeout(() => ng(new Error('読み込みに時間がかかりすぎました')), ms);
  el.addEventListener(ev, done); el.addEventListener('error', bad);
});
async function probeVideo(a) {
  const v = mkVideo(urlOf(a));
  if (v.readyState < 1) await once(v, 'loadedmetadata', 20000);
  if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await once(v, 'durationchange').catch(() => {}); }
  Object.assign(a, { w: v.videoWidth, h: v.videoHeight, dur: v.duration });
  if (!a.w) throw new Error('映像がありません');
  v.removeAttribute('src'); v.load();
}

export async function seekVideo(v, t) {
  if (Math.abs(v.currentTime - t) < 0.002 && v.readyState >= 2) return;
  const p = once(v, 'seeked', 5000).catch(() => {});
  v.currentTime = t;
  await p;
  if (v.requestVideoFrameCallback) await Promise.race([new Promise((r) => v.requestVideoFrameCallback(r)), sleep(60)]);
}

/** フィルムストリップ用のコマ */
async function makeThumbs(a) {
  const n = clamp(Math.ceil(a.dur / 0.5), 2, 90), th = 108, tw = Math.max(32, Math.min(230, Math.round((th * a.w) / a.h))), cols = Math.min(n, Math.floor(4000 / tw));
  const cv = mkCanvas(cols * tw, Math.ceil(n / cols) * th), g = cv.getContext('2d');
  a.thumbs = { cv, n, tw, th, cols, step: a.dur / n, done: 0 };
  const put = (img, i) => { g.drawImage(img, (i % cols) * tw, Math.floor(i / cols) * th, tw, th); a.thumbs.done = i + 1; if (i < 3 || i % 6 === 5 || i === n - 1) emit('thumbs', a.id); };
  try {
    if (!window.VideoDecoder) throw 0;
    const M = await loadMB();
    const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(await blobOf(a)) });
    const tr = await input.getPrimaryVideoTrack();
    if (!tr || !(await tr.canDecode())) throw 0;
    const t0 = await tr.getFirstTimestamp();
    const sink = new M.CanvasSink(tr, { width: tw, height: th, fit: 'fill' });
    let i = 0;
    for await (const r of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, k) => t0 + (k + 0.35) * a.thumbs.step))) { if (r) put(r.canvas, i); i++; }
    input.dispose?.();
    if (!a.thumbs.done) throw 0;
  } catch {
    const v = mkVideo(urlOf(a));
    try {
      await once(v, 'loadeddata', 20000);
      for (let i = 0; i < n; i++) { await seekVideo(v, (i + 0.35) * a.thumbs.step); put(v, i); }
    } catch { /* サムネイルなしでも編集はできる */ }
    v.removeAttribute('src'); v.load();
  }
  emit('thumbs', a.id);
}

/** 音を取り出して波形にする */
export async function decodeAudio(a) {
  if (a.buffer || a.noAudio) return a.buffer;
  return (a.decoding ||= (async () => {
    try {
      const blob = await blobOf(a);
      let buf = null;
      if (blob.size < 400e6) {
        const long = a.dur > 240;
        const ctx = long ? new OfflineAudioContext(1, 1, 24000) : audioCtx();
        buf = await ctx.decodeAudioData(await blob.arrayBuffer()).catch(() => null);
      }
      if (!buf && window.AudioDecoder) buf = await decodeWithMB(blob).catch(() => null);
      if (!buf || !buf.length) { a.noAudio = true; return null; }
      a.buffer = buf;
      a.peaks = peaksOf(buf);
      let mx = 0; for (const p of a.peaks) if (p > mx) mx = p;
      if (mx < 0.0015 && a.kind === 'video') { a.noAudio = true; a.buffer = null; }
      return a.buffer;
    } catch (e) { console.warn('audio', e); a.noAudio = true; return null; } finally { emit('thumbs', a.id); emit('audio'); }
  })());
}
async function decodeWithMB(blob) {
  const M = await loadMB();
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) });
  const tr = await input.getPrimaryAudioTrack();
  if (!tr || !(await tr.canDecode())) return null;
  const sink = new M.AudioBufferSink(tr), list = [];
  let end = 0, sr = 48000, ch = 1;
  for await (const { buffer, timestamp } of sink.buffers()) { list.push([buffer, Math.max(0, timestamp)]); end = Math.max(end, timestamp + buffer.duration); sr = buffer.sampleRate; ch = Math.max(ch, Math.min(2, buffer.numberOfChannels)); }
  if (!list.length) return null;
  const out = new AudioBuffer({ length: Math.ceil(end * sr) + 1, sampleRate: sr, numberOfChannels: ch });
  for (const [b, t] of list) for (let c = 0; c < ch; c++) out.copyToChannel(b.getChannelData(Math.min(c, b.numberOfChannels - 1)), c, Math.round(t * sr));
  return out;
}
export const PEAK_RATE = 100;
export function peaksOf(buf) {
  const step = buf.sampleRate / PEAK_RATE, n = Math.ceil(buf.length / step), out = new Float32Array(n), d = buf.getChannelData(0), d2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  const sk = Math.max(1, Math.floor(step / 60));
  for (let i = 0; i < n; i++) {
    let m = 0;
    const e = Math.min(buf.length, Math.floor((i + 1) * step));
    for (let j = Math.floor(i * step); j < e; j += sk) { const v = Math.abs(d[j]); if (v > m) m = v; if (d2) { const w = Math.abs(d2[j]); if (w > m) m = w; } }
    out[i] = m;
  }
  return out;
}

// ---- プレビュー用の <video> ----
export class VideoPool {
  constructor(max = 5) { this.map = new Map(); this.max = max; this.big = new Map(); }
  item(key, a) {
    let it = this.map.get(key);
    if (it && it.a === a) { it.used = performance.now(); return it; }
    if (it) this.kill(key);
    const v = mkVideo(a.proxy && a.useProxy ? urlOf(a.proxy) : urlOf(a));
    it = { v, a, ver: 1, want: 0, used: performance.now(), ok: false };
    const bump = () => { it.ver++; it.ok = true; emit('frame'); };
    v.addEventListener('loadeddata', bump);
    v.addEventListener('seeked', () => { bump(); if (it.next !== undefined) { const n = it.next; it.next = undefined; if (Math.abs(v.currentTime - n) > 0.01) v.currentTime = n; } });
    if (v.requestVideoFrameCallback) { const f = () => { it.ver++; it.ok = true; if (v.paused) emit('frame'); it.cb = v.requestVideoFrameCallback(f); }; it.cb = v.requestVideoFrameCallback(f); } else it.live = true;
    this.map.set(key, it);
    if (this.map.size > this.max) { const old = [...this.map].sort((x, y) => x[1].used - y[1].used)[0]; if (old && old[0] !== key) this.kill(old[0]); }
    return it;
  }
  kill(key) { const it = this.map.get(key); if (!it) return; it.v.pause(); it.v.removeAttribute('src'); it.v.load(); this.map.delete(key); this.big.delete(key); }
  clear() { for (const k of [...this.map.keys()]) this.kill(k); }
  /** 素材時刻 want に合わせる。再生中はズレだけ直す */
  sync(it, want, rate, playing) {
    const v = it.v;
    it.used = performance.now();
    if (v.readyState < 1) return;
    if (playing && rate > 0.06) {
      const drift = v.currentTime - want;
      if (v.paused) { if (Math.abs(drift) > 0.04) v.currentTime = want; v.playbackRate = clamp(rate, 0.0625, 16); v.play().catch(() => {}); } else if (Math.abs(drift) > 0.28 && !v.seeking) v.currentTime = want + 0.04;
      else { const r = clamp(rate * (1 - clamp(drift * 1.2, -0.2, 0.2)), 0.0625, 16); if (Math.abs(v.playbackRate - r) > 0.01) v.playbackRate = r; }
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - want) > 0.012) { if (v.seeking) it.next = want; else v.currentTime = want; }
    }
  }
  pauseAll(except) { for (const [k, it] of this.map) if (!except?.has(k) && !it.v.paused) it.v.pause(); }
  /** 大きすぎる動画は縮めてから渡す */
  source(key, it, limit) {
    const v = it.v, m = Math.max(v.videoWidth, v.videoHeight);
    if (!limit || m <= limit) return { src: v, w: v.videoWidth, h: v.videoHeight, ver: it.live ? -1 : it.ver };
    let b = this.big.get(key);
    const k = limit / m, w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (!b) { b = { cv: mkCanvas(w, h), ver: 0 }; this.big.set(key, b); }
    if (b.ver !== it.ver || it.live) { b.cv.getContext('2d').drawImage(v, 0, 0, w, h); b.ver = it.ver; }
    return { src: b.cv, w, h, ver: it.live ? -1 : it.ver };
  }
}
