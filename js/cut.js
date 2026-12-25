// 切り抜き：端末の中だけで動く2つのモデル（人物＝動画向けの軽いもの、被写体＝写真向け）
import { loadScript, mkCanvas, emit, clamp } from './util.js';
import { asset } from './project.js';

const models = {}, status = { person: '', subject: '' };
export const cutStatus = (n) => status[n];
function f16(b64) {
  const s = atob(b64), n = s.length / 2, u = new Uint8Array(s.length), out = new Float32Array(n);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  const h = new Uint16Array(u.buffer);
  for (let i = 0; i < n; i++) { const v = h[i], e = (v >> 10) & 31, m = v & 1023, g = v & 0x8000 ? -1 : 1; out[i] = e === 0 ? g * m * 5.960464477539063e-8 : g * 2 ** (e - 15) * (1 + m / 1024); }
  return out;
}
export function loadModel(name) {
  return (models[name] ||= (async () => {
    status[name] = 'loading'; emit('cut');
    await loadScript('vendor/tf-core.min.js'); await loadScript('vendor/tf-backend-webgl.min.js');
    const tf = window.tf;
    if (tf.getBackend() !== 'webgl') { await tf.setBackend('webgl'); await tf.ready(); tf.env().set('WEBGL_DELETE_TEXTURE_THRESHOLD', 9e7); }
    const r = await fetch(`models/${name}.json`); if (!r.ok) throw new Error('モデルを読み込めませんでした');
    const m = await r.json(), w = f16(m.w);
    m.w = null;
    m.v = m.t.map(([sh, o]) => tf.tensor(w.slice(o, o + sh.reduce((a, b) => a * b, 1)), sh));
    status[name] = 'ready'; emit('cut');
    return m;
  })().catch((e) => { delete models[name]; status[name] = 'error'; emit('cut'); throw e; }));
}
/** 各中間結果を最後に使う場所を調べておき、使い終わったらすぐGPUメモリを返す */
function plan(m) {
  if (m.free) return m.free;
  const last = {}; m.ops.forEach((o, i) => { last[o[1]] ??= i; const a = o[0] === 'cat' ? o[2] : o[0] === 'add' || o[0] === 'mul' ? [o[2], o[3]].filter((q) => !Array.isArray(q)) : [o[2]]; for (const n of a) last[n] = i; });
  return (m.free = m.ops.map((_, i) => Object.keys(last).filter((n) => last[n] === i && n !== String(m.out))));
}
/** ここまでの計算がGPUで終わるのを待つ。画面の操作が固まらないよう、重いモデルは小分けにする */
const settle = (gl) => new Promise((ok) => { const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); const chk = () => { const r = f ? gl.clientWaitSync(f, 0, 0) : gl.ALREADY_SIGNALED; if (r === gl.TIMEOUT_EXPIRED) { setTimeout(chk, 6); return; } if (f) gl.deleteSync(f); setTimeout(ok, 0); }; setTimeout(chk, 0); });
async function forward(tf, m, x, slices) {
  const T = { [m.in]: x }, free = plan(m), w = (k) => m.v[k], get = (q) => (Array.isArray(q) ? w(q[1]) : T[q]), act = (y, a) => (a === 'relu' ? tf.relu(y) : a === 'relu6' ? tf.relu6(y) : y);
  const run = ([k, , a, ...r]) => {
    switch (k) {
      case 'c': { const [, H, W, C] = T[a].shape, K = w(r[0]).shape[0]; tf.env().set('WEBGL_CONV_IM2COL', H * W * C * K * K < 1.6e7); /* 大きな層だけ、作業用メモリの少ない計算に切り替える */ return tf.fused.conv2d({ x: T[a], filter: w(r[0]), bias: w(r[1]), strides: r[2], dilations: r[3], pad: 'same', activation: r[4] || 'linear' }); }
      case 'd': return tf.fused.depthwiseConv2d({ x: T[a], filter: w(r[0]), bias: w(r[1]), strides: r[2], dilations: r[3], pad: 'same', activation: r[4] || 'linear' });
      case 'relu': return tf.relu(T[a]);
      case 'hs': return tf.mul(T[a], tf.mul(tf.relu6(tf.add(T[a], 3)), 1 / 6));
      case 'sig': return tf.sigmoid(T[a]);
      case 'avg': return r[0][0] >= T[a].shape[1] ? tf.mean(T[a], [1, 2], true) : tf.avgPool(T[a], r[0], r[0], 'valid');
      case 'max': return tf.maxPool(T[a], r[0], r[1], 'same');
      case 'add': return act(tf.add(get(a), get(r[0])), r[1]);
      case 'mul': return act(tf.mul(get(a), get(r[0])), r[1]);
      case 'cat': return tf.concat(a.map((q) => T[q]), 3);
      case 'rs': return tf.image.resizeBilinear(T[a], [r[0], r[1]], r[2], r[3]);
      case 'ct': return tf.add(tf.conv2dTranspose(T[a], w(r[0]), [1, ...r[2]], r[3], 'same'), w(r[1]));
      default: throw new Error('未対応の計算 ' + k);
    }
  };
  try {
    for (let i = 0; i < m.ops.length; i++) {
      T[m.ops[i][1]] = tf.tidy(() => run(m.ops[i]));
      for (const n of free[i]) { T[n]?.dispose(); delete T[n]; }
      if (slices && i % slices === slices - 1) await settle(tf.backend().gpgpu.gl);
    }
    return T[m.out];
  } catch (e) { for (const t of Object.values(T)) if (!t.isDisposed) t.dispose(); throw e; }
}
let work;
/** 画像から 0〜255 のマスクを作る */
export async function segment(img, name) {
  const m = await loadModel(name), tf = window.tf, [h, w] = m.size;
  work ||= mkCanvas(w, h);
  if (work.width !== w) { work.width = w; work.height = h; }
  const g = work.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
  const x0 = tf.tidy(() => {
    let x = tf.div(tf.cast(tf.browser.fromPixels(work), 'float32'), 255);
    if (m.norm) x = tf.div(tf.sub(tf.div(x, tf.maximum(tf.max(x), 0.01)), tf.tensor1d(m.mean)), tf.tensor1d(m.std));
    return tf.expandDims(x, 0);
  });
  const y = await forward(tf, m, x0, m.norm ? 6 : 0), d = await y.data(); y.dispose();
  const out = new Uint8Array(w * h);
  let lo = 0, hi = 1;
  if (m.norm) { lo = 1; hi = 0; for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo < 0.05) { lo = 0; hi = 1; } }
  for (let i = 0; i < d.length; i++) out[i] = clamp((d[i] - lo) / (hi - lo), 0, 1) * 255;
  return { data: out, w, h };
}

/** 輪郭を元の写真の濃淡に沿わせる（ガイデッドフィルタ） */
export function refine(img, seg, W, H, r = 7, eps = 0.0012) {
  const cv = mkCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, n = W * H, I = new Float32Array(n), P = new Float32Array(n);
  for (let y = 0, i = 0; y < H; y++) { const fy = ((y + 0.5) / H) * seg.h - 0.5, y0 = clamp(Math.floor(fy), 0, seg.h - 1), y1 = Math.min(seg.h - 1, y0 + 1), ty = clamp(fy - y0, 0, 1); for (let x = 0; x < W; x++, i++) { I[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255; const fx = ((x + 0.5) / W) * seg.w - 0.5, x0 = clamp(Math.floor(fx), 0, seg.w - 1), x1 = Math.min(seg.w - 1, x0 + 1), tx = clamp(fx - x0, 0, 1), a = seg.data, q = y0 * seg.w, s = y1 * seg.w; P[i] = ((a[q + x0] * (1 - tx) + a[q + x1] * tx) * (1 - ty) + (a[s + x0] * (1 - tx) + a[s + x1] * tx) * ty) / 255; } }
  const box = (s) => { const t = new Float32Array(n), o = new Float32Array(n), k = 1 / (2 * r + 1); for (let y = 0; y < H; y++) { let v = 0; const b = y * W; for (let x = -r; x <= r; x++) v += s[b + clamp(x, 0, W - 1)]; for (let x = 0; x < W; x++) { t[b + x] = v * k; v += s[b + Math.min(W - 1, x + r + 1)] - s[b + Math.max(0, x - r)]; } } for (let x = 0; x < W; x++) { let v = 0; for (let y = -r; y <= r; y++) v += t[clamp(y, 0, H - 1) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = v * k; v += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } } return o; };
  const mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mI = box(I), mP = box(P), cIP = box(mul(I, P)), cII = box(mul(I, I)), A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) { A[i] = (cIP[i] - mI[i] * mP[i]) / (cII[i] - mI[i] * mI[i] + eps); B[i] = mP[i] - A[i] * mI[i]; }
  const mA = box(A), mB = box(B), out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) { const v = clamp((mA[i] * I[i] + mB[i] - 0.12) / 0.76, 0, 1); out[i] = v * v * (3 - 2 * v) * 255; }
  return { data: out, w: W, h: H };
}
export function maskCanvas(m) {
  const cv = mkCanvas(m.w, m.h), g = cv.getContext('2d'), im = g.createImageData(m.w, m.h);
  for (let i = 0; i < m.data.length; i++) { const v = m.data[i]; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
  return cv;
}
export async function subjectMask(img, name = 'subject') {
  const s = await segment(img, name), w = img.videoWidth || img.width, h = img.videoHeight || img.height, k = Math.min(1, 1024 / Math.max(w, h));
  return refine(img, s, Math.round(w * k), Math.round(h * k));
}

// ---- 描画から使うマスク ----
const cache = new Map();
let busy = false, first = false;
/** 最初のマスクを待っている間だけ true */
export const cutWaiting = () => first;
const key = (c) => (c.type === 'video' ? 'cut.' + c.id : 'cut.' + c.asset + '.' + (c.cut?.model || 'subject'));
async function compute(k, img, c, ver) {
  const e = cache.get(k) || { ver: 0 };
  cache.set(k, e);
  let m;
  if (c.type === 'video') { m = await segment(img, 'person'); if (e.data && e.data.length === m.data.length && !e.reset) for (let i = 0; i < m.data.length; i++) m.data[i] = m.data[i] * 0.72 + e.data[i] * 0.28; } else m = await subjectMask(img, c.cut?.model || 'subject');
  Object.assign(e, m, { src: ver, ver: e.ver + 1, reset: false });
  return e;
}
/** プレビュー：手元にある最新のマスクを返し、必要なら裏で計算する */
export function cutMask(c, s, eng, src) {
  const k = key(c), e = cache.get(k), raw = src.raw?.(c);
  const ver = c.type === 'video' ? s.ver : asset(c)?.ver;
  if (!src.exact && raw && !busy && (!e || e.src !== ver)) {
    busy = true; if (!e?.data) { first = true; queueMicrotask(() => emit('cut')); }
    const end_ = () => { if (first) { first = false; emit('cut'); } };
    compute(k, raw, c, ver).then(() => { busy = false; end_(); emit('frame'); }).catch((err) => { console.warn('cut', err); end_(); setTimeout(() => { busy = false; }, 3000); });
  }
  if (!e?.data) return null;
  return eng.uploadMask(k, e.data, e.w, e.h, e.ver);
}
/** 書き出し：このコマのマスクを必ず用意する */
export async function ensureCut(c, img, ver) { const k = key(c), e = cache.get(k); if (e?.data && e.src === ver) return; await compute(k, img, c, ver); }
export const resetCut = (c) => { const e = cache.get(key(c)); if (e) e.reset = true; };
