// 色：フィルター（3D LUT）、.cube 読み込み、トーンカーブ、自動補正、色合わせ、スコープ
import { clamp, lerp, hex2rgb } from './util.js';

const N = 17;
const Lm = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const S3 = (x) => x * x * (3 - 2 * x);
function hsv(r, g, b) { const x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n; let h = 0; if (d > 1e-6) h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, x ? d / x : 0, x]; }
function rgb(h, s, v) { h = (((h % 1) + 1) % 1) * 6; const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f)); return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6]; }
const hd = (a, b) => { let d = ((a - b + 1.5) % 1) - 0.5; return d; };

/** 設定 p から色変換の関数を作る */
function lookFn(p) {
  const { con = 0, sat = 1, temp = 0, tint = 0, fade = 0, gam = 1, sh = [0, 0, 0], hi = [0, 0, 0], to = 0, bw, tone, roll = 0, blk = 0, hues } = p;
  return (r, g, b) => {
    r = Math.pow(clamp(r * (1 + temp * 0.18), 0, 1.5), 1 / gam); g = Math.pow(clamp(g * (1 - tint * 0.1), 0, 1.5), 1 / gam); b = Math.pow(clamp(b * (1 - temp * 0.2), 0, 1.5), 1 / gam);
    if (con) { const k = Math.abs(con), f = (x) => (con > 0 ? lerp(x, S3(clamp(x, 0, 1)), k) : lerp(x, 0.45 + (x - 0.45) * 0.55, k)); r = f(r); g = f(g); b = f(b); }
    if (bw) { let y = clamp(r * bw[0] + g * bw[1] + b * bw[2], 0, 1); r = g = b = y; }
    let [h, s, v] = hsv(clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
    if (to) { const warm = Math.abs(hd(h, 0.07)) < 0.2, tg = warm ? 0.07 : 0.52, d = hd(tg, h); h += d * to * (warm ? 0.45 : 0.6) * Math.min(1, s * 4); s *= 1 + to * 0.15; }
    if (hues) for (const [c, w, dh, ds, dv] of hues) { const k = Math.max(0, 1 - Math.abs(hd(h, c)) / w) * Math.min(1, s * 3); h += dh * k; s *= 1 + ds * k; v *= 1 + (dv || 0) * k; }
    s = clamp(s * sat, 0, 1);
    [r, g, b] = rgb(h, s, v);
    const y = Lm(r, g, b), a = (1 - y) * (1 - y), c = y * y;
    r += sh[0] * a + hi[0] * c; g += sh[1] * a + hi[1] * c; b += sh[2] * a + hi[2] * c;
    if (tone) { const [x, z, w] = tone; r = lerp(r, y * x, 1); g = lerp(g, y * z, 1); b = lerp(b, y * w, 1); }
    if (roll) { const f = (x) => (x > 0.7 ? 0.7 + (x - 0.7) * (1 - roll * 0.45) : x); r = f(r); g = f(g); b = f(b); }
    if (blk) { r = (r - blk) / (1 - blk); g = (g - blk) / (1 - blk); b = (b - blk) / (1 - blk); }
    if (fade) { r = r * (1 - fade * 0.2) + fade * 0.095; g = g * (1 - fade * 0.2) + fade * 0.095; b = b * (1 - fade * 0.2) + fade * 0.105; }
    return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
  };
}
/** フィルター [名前, 分類, 設定] */
export const LOOKS = {
  clear: ['透明感', '自然', { gam: 1.14, sat: 0.95, temp: -0.12, sh: [0, 0.01, 0.035], hi: [0.01, 0.015, 0.02], fade: 0.15 }],
  vivid: ['くっきり', '自然', { con: 0.42, sat: 1.24 }],
  soft: ['やわらか', '自然', { con: -0.25, gam: 1.1, sat: 0.9, temp: 0.12, fade: 0.35 }],
  skin: ['美肌', '自然', { gam: 1.13, con: -0.08, hues: [[0.05, 0.09, 0.006, -0.16, 0.05]], hi: [0.02, 0.012, 0.008] }],
  food: ['おいしい', '自然', { con: 0.22, temp: 0.3, sat: 1.18, gam: 1.06, hues: [[0.04, 0.1, 0.01, 0.12, 0.04], [0.3, 0.12, -0.02, 0.1]] }],
  forest: ['深い緑', '自然', { con: 0.25, sat: 0.95, hues: [[0.28, 0.17, 0.05, -0.12, -0.16]], sh: [-0.01, 0.018, 0.01], temp: 0.08 }],
  teal: ['ティール＆オレンジ', 'シネマ', { to: 0.85, con: 0.35, sh: [-0.03, 0.02, 0.05], hi: [0.05, 0.015, -0.035], sat: 1.05 }],
  movie: ['映画館', 'シネマ', { to: 0.4, con: 0.45, sat: 0.84, sh: [-0.012, 0.012, 0.026], hi: [0.03, 0.02, -0.01], roll: 0.6, fade: 0.2 }],
  noir: ['ノワール', 'シネマ', { con: 0.75, sat: 0.32, sh: [-0.01, 0, 0.025], blk: 0.035 }],
  desert: ['砂漠', 'シネマ', { temp: 0.5, con: 0.35, sat: 0.86, hi: [0.05, 0.03, -0.06], sh: [0.02, 0.005, -0.01] }],
  nordic: ['北欧', 'シネマ', { temp: -0.22, sat: 0.66, gam: 1.08, con: 0.12, sh: [0, 0.012, 0.03], fade: 0.3 }],
  thriller: ['スリラー', 'シネマ', { con: 0.5, sat: 0.6, hues: [[0.33, 0.3, 0.02, 0.1]], sh: [-0.015, 0.03, 0.01], hi: [-0.02, 0.03, -0.01] }],
  neg: ['ネガフィルム', 'フィルム', { con: 0.15, sat: 0.92, temp: 0.12, sh: [-0.005, 0.02, 0.022], hi: [0.035, 0.012, -0.02], roll: 0.7, fade: 0.35, hues: [[0.3, 0.14, 0.03, -0.25, -0.05]] }],
  summer: ['夏フィルム', 'フィルム', { gam: 1.1, temp: 0.18, sat: 1.1, sh: [0.0, 0.026, 0.05], hi: [0.05, 0.035, -0.01], fade: 0.3, hues: [[0.55, 0.12, -0.03, 0.12]] }],
  faded: ['色あせ', 'フィルム', { con: -0.3, sat: 0.66, temp: 0.16, fade: 1, sh: [0.02, 0.012, 0.03] }],
  retro80: ['80年代', 'フィルム', { con: 0.3, sat: 1.12, sh: [0.045, -0.005, 0.06], hi: [0.035, 0.015, -0.05], fade: 0.45 }],
  instant: ['インスタント', 'フィルム', { con: 0.1, sat: 0.86, temp: 0.12, sh: [0.012, 0.02, 0.05], hi: [0.03, 0.035, -0.03], fade: 0.85, roll: 0.5 }],
  cross: ['クロス現像', 'フィルム', { con: 0.45, sat: 1.15, sh: [-0.04, 0.0, 0.085], hi: [0.02, 0.06, -0.09] }],
  mono: ['モノクロ', 'モノクロ', { bw: [0.3, 0.59, 0.11], con: 0.2 }],
  hardmono: ['硬調モノクロ', 'モノクロ', { bw: [0.5, 0.45, 0.05], con: 0.95, blk: 0.03 }],
  silver: ['銀塩', 'モノクロ', { bw: [0.38, 0.5, 0.12], con: 0.3, tone: [0.985, 0.985, 1.03], fade: 0.5, roll: 0.4 }],
  sepia: ['セピア', 'モノクロ', { bw: [0.34, 0.55, 0.11], con: 0.1, tone: [1.08, 0.93, 0.74], fade: 0.35 }],
  night: ['夜の青', 'ムード', { temp: -0.45, con: 0.3, gam: 0.86, sat: 0.9, sh: [-0.02, 0.0, 0.07] }],
  pink: ['夕暮れピンク', 'ムード', { gam: 1.05, tint: 0.35, sh: [0.03, -0.005, 0.06], hi: [0.06, 0.005, 0.03], sat: 1.05 }],
  matcha: ['抹茶', 'ムード', { con: -0.05, sat: 0.72, temp: 0.1, sh: [0, 0.026, 0], hi: [0.02, 0.035, -0.03], fade: 0.4 }],
  mist: ['朝もや', 'ムード', { con: -0.35, sat: 0.7, gam: 1.15, temp: -0.1, fade: 0.8, hi: [0.01, 0.015, 0.03] }],
  neon: ['ネオン夜景', 'ムード', { con: 0.45, sat: 1.35, sh: [0.02, -0.01, 0.09], hi: [0.05, -0.01, 0.05], hues: [[0.12, 0.1, -0.05, 0.1]] }],
  winter: ['冬の朝', 'ムード', { temp: -0.28, gam: 1.12, con: 0.1, sat: 0.82, sh: [0, 0.01, 0.05], hi: [0.005, 0.02, 0.045] }],
  gold: ['黄金の時間', 'ムード', { temp: 0.5, con: 0.18, gam: 1.05, sat: 1.12, hi: [0.07, 0.035, -0.05] }],
  milk: ['ミルクティー', 'ムード', { con: -0.15, sat: 0.72, temp: 0.3, gam: 1.1, fade: 0.55, hi: [0.03, 0.02, 0.0] }],
};
const cube = (fn, n = N) => { const d = new Uint8Array(n * n * n * 4); let i = 0; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const c = fn(r / (n - 1), g / (n - 1), b / (n - 1)); d[i++] = c[0] * 255 + 0.5; d[i++] = c[1] * 255 + 0.5; d[i++] = c[2] * 255 + 0.5; d[i++] = 255; } return { n, data: d }; };
const lutCache = new Map();
export function lookLut(id) { if (!lutCache.has(id) && LOOKS[id]) lutCache.set(id, cube(lookFn(LOOKS[id][2]))); return lutCache.get(id); }
/** 一覧の見本用：小さな画像に直接かける */
export function applyLookTo(img, id, amt = 1) {
  const f = lookFn(LOOKS[id][2]), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, c = f(r, g, b); d[i] = lerp(r, c[0], amt) * 255; d[i + 1] = lerp(g, c[1], amt) * 255; d[i + 2] = lerp(b, c[2], amt) * 255; }
  return img;
}
/** .cube ファイル */
export function parseCube(txt) {
  let n = 0, i = 0, one = 0, lo = [0, 0, 0], hi = [1, 1, 1]; const v = [];
  for (const ln of txt.split(/\r?\n/)) {
    const s = ln.trim(); if (!s || s[0] === '#') continue;
    let m;
    if ((m = /^LUT_3D_SIZE\s+(\d+)/i.exec(s))) n = +m[1]; else if ((m = /^LUT_1D_SIZE\s+(\d+)/i.exec(s))) one = +m[1]; else if (/^DOMAIN_MIN/i.test(s)) lo = s.split(/\s+/).slice(1).map(Number); else if (/^DOMAIN_MAX/i.test(s)) hi = s.split(/\s+/).slice(1).map(Number); else if (/^[-\d.]/.test(s)) { const q = s.split(/\s+/).map(Number); if (q.length >= 3) v.push(q); }
  }
  const nm = (x, k) => clamp((x - lo[k]) / (hi[k] - lo[k] || 1), 0, 1);
  if (n && v.length >= n * n * n) { const d = new Uint8Array(n * n * n * 4); for (const q of v.slice(0, n * n * n)) { d[i++] = clamp(q[0], 0, 1) * 255 + 0.5; d[i++] = clamp(q[1], 0, 1) * 255 + 0.5; d[i++] = clamp(q[2], 0, 1) * 255 + 0.5; d[i++] = 255; } return { n, data: d }; }
  if (one && v.length >= one) { const at = (x, k) => { const p = nm(x, k) * (one - 1), a = Math.floor(p); return lerp(v[a][k], v[Math.min(one - 1, a + 1)][k], p - a); }; return cube((r, g, b) => [clamp(at(r, 0), 0, 1), clamp(at(g, 1), 0, 1), clamp(at(b, 2), 0, 1)], 33); }
  throw new Error('LUTの形式が読み取れません');
}

// ---- トーンカーブ ----
/** 点の列 → 256段の表（単調3次補間） */
export function curveLut(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, out = new Float32Array(256);
  if (n < 2) { for (let i = 0; i < 256; i++) out[i] = i / 255; return out; }
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-5, p[i + 1][0] - p[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= p[0][0]) { out[i] = p[0][1]; continue; } if (x >= p[n - 1][0]) { out[i] = p[n - 1][1]; continue; }
    let k = 0; while (x > p[k + 1][0]) k++;
    const h = p[k + 1][0] - p[k][0], t = (x - p[k][0]) / h, t2 = t * t, t3 = t2 * t;
    out[i] = clamp((2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * h * m[k + 1], 0, 1);
  }
  return out;
}
export const ID_CURVE = [[0, 0], [1, 1]];
export function curveTexData(cv) {
  const m = curveLut(cv.m || ID_CURVE), ch = ['r', 'g', 'b'].map((k) => curveLut(cv[k] || ID_CURVE)), d = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) d[i * 4 + k] = m[Math.round(ch[k][i] * 255)] * 255 + 0.5; d[i * 4 + 3] = 255; }
  return d;
}
export const curveActive = (cv) => cv && ['m', 'r', 'g', 'b'].some((k) => cv[k] && (cv[k].length !== 2 || cv[k].some((p, i) => p[0] !== i || p[1] !== i)));

// ---- 自動補正・色合わせ ----
function stats(px) {
  const h = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]; let n = 0, s = 0;
  for (let i = 0; i < px.length; i += 4) { if (px[i + 3] < 8) continue; const r = px[i], g = px[i + 1], b = px[i + 2]; h[0][r]++; h[1][g]++; h[2][b]++; h[3][Math.round(Lm(r, g, b))]++; s += Math.max(r, g, b) - Math.min(r, g, b); n++; }
  const q = (k, f) => { let c = 0; for (let i = 0; i < 256; i++) { c += h[k][i]; if (c >= n * f) return i / 255; } return 1; };
  const mean = (k) => { let c = 0; for (let i = 0; i < 256; i++) c += h[k][i] * i; return c / Math.max(1, n) / 255; };
  return { q, mean, n, sat: s / Math.max(1, n) / 255, h };
}
/** 画像の明るさと色かぶりを見て、補正値を決める */
export function autoGrade(px) {
  const s = stats(px); if (!s.n) return {};
  const lo = s.q(3, 0.01), hi = s.q(3, 0.99), mid = s.q(3, 0.5), g = {};
  const ev = clamp(Math.log2(0.95 / Math.max(0.2, hi)) * 0.55, -0.4, 0.7), md = mid * 2 ** (ev / 2.2);
  g.exposure = ev / 2;
  if (md < 0.4) g.shadows = clamp((0.42 - md) * 1.35, 0, 0.6); if (md > 0.62) g.highlights = -clamp((md - 0.6) * 1.8, 0, 0.6);
  if (hi > 0.985 && s.q(3, 0.93) > 0.97) g.highlights = Math.min(g.highlights || 0, -0.35);
  if (lo > 0.03) g.blacks = -clamp(lo * 3.2, 0, 0.75);
  g.contrast = clamp(0.62 - (hi - lo), 0, 0.5) * 0.7 + 0.06;
  const r = s.mean(0), gr = s.mean(1), b = s.mean(2), m = (r + gr + b) / 3;
  if (s.sat < 0.42 && m > 0.05) { g.temp = clamp(-Math.log2(Math.max(0.05, r) / Math.max(0.05, b)) * 0.3, -0.28, 0.28); g.tint = clamp(Math.log2(Math.max(0.05, gr) / Math.max(0.05, (r + b) / 2)) * 0.5, -0.2, 0.2); }
  g.vib = clamp(0.36 - s.sat, 0.05, 0.36);
  for (const k in g) g[k] = +g[k].toFixed(3);
  return g;
}
const lab = (r, g, b) => { const f = (c) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92); r = f(r); g = f(g); b = f(b); const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883, k = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); const X = k(x), Y = k(y), Z = k(z); return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)]; };
const unlab = (L, a, b) => { const y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200, k = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787); const X = k(x) * 0.95047, Y = k(y), Z = k(z) * 1.08883, f = (c) => { c = clamp(c, 0, 1); return c > 0.0031308 ? 1.055 * c ** (1 / 2.4) - 0.055 : 12.92 * c; }; return [f(3.2406 * X - 1.5372 * Y - 0.4986 * Z), f(-0.9689 * X + 1.8758 * Y + 0.0415 * Z), f(0.0557 * X - 0.204 * Y + 1.057 * Z)]; };
/** src の色味を ref に寄せる LUT */
export function matchLut(src, ref) {
  const st = (px) => { const v = []; for (let i = 0; i < px.length; i += 16) if (px[i + 3] > 8) v.push(lab(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255)); const m = [0, 1, 2].map((k) => v.reduce((a, x) => a + x[k], 0) / v.length); return { m, d: [0, 1, 2].map((k) => Math.sqrt(v.reduce((a, x) => a + (x[k] - m[k]) ** 2, 0) / v.length) + 1.5) }; };
  const A = st(src), B = st(ref), k = A.d.map((d, i) => clamp(B.d[i] / d, i ? 0.4 : 0.6, i ? 2.2 : 1.6));
  return cube((r, g, b) => { const c = lab(r, g, b); return unlab(clamp((c[0] - A.m[0]) * k[0] + lerp(A.m[0], B.m[0], 0.8), 0, 100), (c[1] - A.m[1]) * k[1] + B.m[1], (c[2] - A.m[2]) * k[2] + B.m[2]); }, 25);
}
/** 画像から主な色を取り出す */
export function palette(px, n = 5) {
  const m = new Map();
  for (let i = 0; i < px.length; i += 8) { if (px[i + 3] < 128) continue; const k = ((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5), e = m.get(k) || [0, 0, 0, 0]; e[0] += px[i]; e[1] += px[i + 1]; e[2] += px[i + 2]; e[3]++; m.set(k, e); }
  const out = [];
  for (const e of [...m.values()].sort((a, b) => b[3] - a[3])) { const c = [e[0] / e[3], e[1] / e[3], e[2] / e[3]]; if (out.every((o) => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) > 46)) out.push(c); if (out.length >= n) break; }
  return out;
}

// ---- スコープ ----
export function drawScope(cv, kind, px, w, h, ink = '#ddd') {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, im = g.createImageData(W, H), d = im.data;
  const add = (x, y, r, gg, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = ((y | 0) * W + (x | 0)) * 4; d[i] += r; d[i + 1] += gg; d[i + 2] += b; d[i + 3] = 255; };
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  if (kind === 'hist') {
    const s = stats(px), mx = [0, 1, 2].map((k) => { let m = 1; for (let i = 2; i < 254; i++) m = Math.max(m, s.h[k][i]); return m; }), M = Math.max(...mx);
    for (let x = 0; x < W; x++) { const i = Math.floor((x / W) * 256); for (let k = 0; k < 3; k++) { const y0 = H - Math.sqrt(s.h[k][i] / M) * H * 0.96; for (let y = Math.max(0, y0 | 0); y < H; y++) { const p = (y * W + x) * 4 + k; d[p] = 210; } } }
  } else if (kind === 'vector') {
    const c = Math.min(W, H) * 0.48;
    for (let i = 0; i < px.length; i += 4) { const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255, u = -0.169 * r - 0.331 * gg + 0.5 * b, v = 0.5 * r - 0.419 * gg - 0.081 * b; add(W / 2 + u * 2 * c, H / 2 - v * 2 * c, 14 + r * 26, 14 + gg * 26, 14 + b * 26); }
  } else if (kind === 'parade') {
    for (let k = 0; k < 3; k++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = px[(y * w + x) * 4 + k] / 255; add(((k + (x / w) * 0.96) / 3) * W, H - 2 - v * (H - 4), k === 0 ? 44 : 8, k === 1 ? 44 : 8, k === 2 ? 52 : 8); }
  } else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; add((x / w) * W, H - 2 - (Lm(px[i], px[i + 1], px[i + 2]) / 255) * (H - 4), 22, 34, 26); }
  g.putImageData(im, 0, 0);
  g.strokeStyle = ink; g.globalAlpha = 0.22; g.lineWidth = 1; g.beginPath();
  if (kind === 'vector') { g.arc(W / 2, H / 2, Math.min(W, H) * 0.36, 0, 7); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 - H * 0.2, H / 2 - H * 0.36); } else for (const k of [0.25, 0.5, 0.75]) { g.moveTo(kind === 'hist' ? W * k : 0, kind === 'hist' ? 0 : H * k); g.lineTo(kind === 'hist' ? W * k : W, kind === 'hist' ? H : H * k); }
  g.stroke(); g.globalAlpha = 1;
}
export { hex2rgb };
