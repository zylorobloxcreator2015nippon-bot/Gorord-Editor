// 色の追加機能：色ごとのカーブ、色を選んで直す（二次補正）、周辺の明るさ
import { S, clamp, clone, h, hex2rgb, ico, round, toast } from './util.js';
import { commit, edit, get, live } from './project.js';
import { curveLut } from './color.js';
import { setMode } from './stage.js';
import { btn, note, seg, slider, sync, toggle } from './ui.js';

/** 横軸と縦軸の組み合わせ */
export const HUE = { hs: ['色 → 彩度', 1, 'その色だけ、鮮やかさを変えます'], hh: ['色 → 色相', 1, 'その色を、となりの色へ寄せます'], hl: ['色 → 明るさ', 1, 'その色だけ、明るさを変えます'], ls: ['明るさ → 彩度', 0, '暗い所や明るい所の、鮮やかさを変えます'], ss: ['彩度 → 彩度', 0, 'うすい色や濃い色の、鮮やかさを変えます'] };
const KS = Object.keys(HUE), flat = (p) => !p || !p.length || p.every((q) => Math.abs(q[1] - 0.5) < 0.004);
export const hueActive = (c) => c && KS.some((k) => !flat(c[k]));
/** 点の列 → 256段。色の軸は輪になっているので、端どうしをつなぐ */
export function hueLut(p, ring) { if (flat(p)) return new Float32Array(256).fill(0.5); if (!ring) return curveLut(p.length > 1 ? p : [[0, p[0][1]], [1, p[0][1]]]); const e = [...p.map(([x, y]) => [x - 1, y]), ...p, ...p.map(([x, y]) => [x + 1, y])].map(([x, y]) => [(x + 1) / 3, y]), l = 768, q = [...e].sort((a, b) => a[0] - b[0]), n = q.length, d = [], m = [], out = new Float32Array(256); for (let i = 0; i < n - 1; i++) d.push((q[i + 1][1] - q[i][1]) / Math.max(1e-5, q[i + 1][0] - q[i][0])); m[0] = d[0]; m[n - 1] = d[n - 2]; for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2; for (let i = 0; i < n - 1; i++) { if (!d[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } } let k = 0; for (let i = 0; i < 256; i++) { const x = (256 + (i / 255) * 256) / l; while (k < n - 2 && x > q[k + 1][0]) k++; const w = q[k + 1][0] - q[k][0] || 1e-5, t = clamp((x - q[k][0]) / w, 0, 1), t2 = t * t, t3 = t2 * t; out[i] = clamp((2 * t3 - 3 * t2 + 1) * q[k][1] + (t3 - 2 * t2 + t) * w * m[k] + (-2 * t3 + 3 * t2) * q[k + 1][1] + (t3 - t2) * w * m[k + 1], 0, 1); } return out; }
export function hueTex(c) { const d = new Uint8Array(256 * 5 * 4); KS.forEach((k, r) => { const l = hueLut(c[k], HUE[k][1]); for (let i = 0; i < 256; i++) { const o = (r * 256 + i) * 4; d[o] = d[o + 1] = d[o + 2] = Math.round(128 + (l[i] - 0.5) * 254); d[o + 3] = 255; } }); return d; }

const toHsv = (r, g, b) => { r /= 255; g /= 255; b /= 255; const x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n; let q = 0; if (d > 1e-5) q = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [q / 6, x ? d / x : 0, x, 0.2126 * r + 0.7152 * g + 0.0722 * b]; };
/** 画面を押して色を選んでもらう */
const pick = (id, fn) => { toast('画面の、変えたい色の所を押してください'); setMode('pick', { bypass: id, done: (hex) => { if (hex) fn(toHsv(...hex2rgb(hex))); } }); };

/** 色ごとのカーブ */
export function hueUi(root, q, re) {
  const k = (root._hk ||= 'hs'), ring = HUE[k][1], cv = h('canvas', { class: 'curve wide', width: 720, height: 360 }), g = cv.getContext('2d'), W = 720, H = 360, pts = () => ((q().hc ||= {})[k] ||= []); let at = -1;
  const draw = () => {
    g.clearRect(0, 0, W, H); const v = g.createLinearGradient(0, 0, W, 0); if (ring) for (let i = 0; i <= 12; i++) v.addColorStop(i / 12, `hsl(${i * 30} 62% 48%)`); else if (k === 'ls') { v.addColorStop(0, '#050505'); v.addColorStop(1, '#e8e8e8'); } else { v.addColorStop(0, '#777'); v.addColorStop(1, '#e0452c'); } g.globalAlpha = 0.5; g.fillStyle = v; g.fillRect(0, 0, W, H); g.globalAlpha = 1; g.strokeStyle = '#ffffff66'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
    const l = hueLut(q().hc?.[k], ring); g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); l.forEach((y, i) => g.lineTo((i / 255) * W, H - y * H)); g.stroke(); for (const p of q().hc?.[k] || []) { g.beginPath(); g.arc(p[0] * W, H - p[1] * H, 12, 0, 7); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 4; g.stroke(); }
  }, pos = (e) => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; }, hit = (x, y) => (q().hc?.[k] || []).findIndex((p) => Math.hypot((p[0] - x) * 2, p[1] - y) < 0.12);
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); at = hit(x, y); if (at < 0) { const p = pts(); if (!p.length && !ring) p.push([0, 0.5], [1, 0.5]); p.push([x, y]); p.sort((a, b) => a[0] - b[0]); at = p.findIndex((z) => z[0] === x); } draw(); live(); };
  cv.onpointermove = (e) => { if (at < 0 || !e.buttons) return; const [x, y] = pos(e), p = pts(), lo = at ? p[at - 1][0] + 0.012 : 0, hi = at < p.length - 1 ? p[at + 1][0] - 0.012 : 1; p[at] = [clamp(x, lo, hi), Math.abs(y - 0.5) < 0.02 ? 0.5 : y]; draw(); live(); };
  cv.onpointerup = () => { if (at >= 0) commit('色ごとのカーブ'); at = -1; }; cv.ondblclick = (e) => { const [x, y] = pos(e), i = hit(x, y); if (i >= 0) { pts().splice(i, 1); draw(); live(); commit('色ごとのカーブ'); } };
  root.append(h('select', { class: 'fsel big', 'aria-label': 'カーブの種類', onchange: (e) => { root._hk = e.target.value; re(); } }, KS.map((x) => h('option', { value: x, selected: x === k }, HUE[x][0]))), cv, h('div', { class: 'sweep' }, btn('画面から色を選ぶ', () => pick(q().id, ([hu, s, , y]) => { const x = ring ? hu : k === 'ls' ? y : s; edit('色を選ぶ', () => { const p = pts(); if (!p.length && !ring) p.push([0, 0.5], [1, 0.5]); for (const [d, v] of [[-0.07, 0.5], [0, 0.62], [0.07, 0.5]]) { const X = ring ? (((x + d) % 1) + 1) % 1 : clamp(x + d, 0.01, 0.99); if (!p.some((z) => Math.abs(z[0] - X) < 0.02)) p.push([round(X, 3), v]); } p.sort((a, b) => a[0] - b[0]); }); re(); }), { i: 'pipette' }), btn('リセット', () => { edit('色ごとのカーブをリセット', () => { const c = q().hc; if (c) delete c[k]; }); draw(); })), note(`${HUE[k][2]}。線を押すと点が増え、点を2回押すと消えます。`)); sync(cv, draw);
}

/** 色を選んで、そこだけ直す */
export const newSec = (hu = 0.06, s = 0.5, y = 0.5) => ({ on: true, h: round(hu, 3), w: 0.05, s0: round(clamp(s - 0.3, 0, 1), 2), s1: round(clamp(s + 0.35, 0, 1), 2), l0: round(clamp(y - 0.35, 0, 1), 2), l1: round(clamp(y + 0.35, 0, 1), 2), soft: 0.15, temp: 0, tint: 0, exp: 0, con: 0, sat: 0, hue: 0 });
export function secUi(root, q, re) {
  const z = () => q().hsls, set = (o) => { Object.assign((q().hsls ||= newSec()), o); }, sl = (k, label, a, b, d, fmt, tr) => slider({ label, min: a, max: b, def: d, step: 0.005, fmt, tr, get: () => z()?.[k] ?? d, set: (v) => set({ [k]: v }) }), pc = (v) => Math.round(v * 100);
  root.append(h('div', { class: 'sweep' }, btn(z() ? '色を選び直す' : '画面から色を選ぶ', () => pick(q().id, ([hu, s, , y]) => { edit('直す色を選ぶ', () => { const o = z(); q().hsls = { ...newSec(hu, s, y), ...(o ? { temp: o.temp, tint: o.tint, exp: o.exp, con: o.con, sat: o.sat, hue: o.hue, show: o.show } : {}) }; }); re(); }), { i: 'pipette', cls: 'pri' }), z() ? btn('外す', () => { edit('二次補正を外す', () => { delete q().hsls; }); re(); }) : null), note('肌だけ、空だけ、服だけのように、選んだ色の所だけを直せます。'));
  if (!z()) { root.append(h('div', { class: 'chips' }, ...[['肌', 0.055, 0.4, 0.6], ['空', 0.57, 0.45, 0.6], ['葉・草', 0.27, 0.5, 0.4], ['赤い物', 0.99, 0.75, 0.35]].map(([n, a, b, c]) => h('button', { class: 'chip', onclick: () => { edit(`${n}の色を選ぶ`, () => { q().hsls = newSec(a, b, c); }); re(); } }, n)))); return; }
  root.append(toggle('選んだ所だけを色付きで見る', () => z()?.show, (v) => set({ show: v })), toggle('選んだ所以外を直す', () => z()?.inv, (v) => set({ inv: v })), h('h3', {}, '直す内容'), sl('exp', '明るさ', -1, 1, 0), sl('con', 'コントラスト', -1, 1, 0), sl('sat', '彩度', -1, 1, 0), sl('temp', '色温度', -1, 1, 0, null, 'linear-gradient(90deg,#3c7bd8,#d9d9d6,#f0a030)'), sl('tint', '色かぶり', -1, 1, 0, null, 'linear-gradient(90deg,#3faa55,#d9d9d6,#c74fb0)'), sl('hue', '色相', -1, 1, 0, null, 'linear-gradient(90deg,#3cc,#36f,#c3f,#f33,#fc3,#3c3,#3cc)'),
    h('h3', {}, '選ぶ範囲'), sl('h', '色', 0, 1, 0.06, (v) => Math.round(v * 360) + '°', 'linear-gradient(90deg,#f33,#fc3,#3c3,#3cc,#36f,#c3f,#f33)'), sl('w', '色の幅', 0.005, 0.5, 0.05, pc), sl('s0', '彩度の下限', 0, 1, 0, pc), sl('s1', '彩度の上限', 0, 1, 1, pc), sl('l0', '明るさの下限', 0, 1, 0, pc), sl('l1', '明るさの上限', 0, 1, 1, pc), sl('soft', '境目のなめらかさ', 0.01, 0.6, 0.15, pc));
}
/** 周辺の明るさ */
export function vigUi(root, amount, q) {
  const v = () => q().vig || {}, s = (k, n, a, b, d) => slider({ label: n, min: a, max: b, def: d, step: 0.01, get: () => v()[k] ?? d, set: (x) => { (q().vig ||= {})[k] = x; } });
  root.append(h('h3', {}, '周辺の明るさ'), amount, s('m', 'まんなかの広さ', 0, 1, 0.5), s('r', '丸み', -1, 1, 0), s('f', 'なめらかさ', 0, 1, 0.5));
}
export { S, clone, get, ico, seg };
