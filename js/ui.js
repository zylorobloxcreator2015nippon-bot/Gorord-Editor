// 画面部品：つまみ、カード、切り替え、色選び
import { S, h, ico, clamp, on, throttleFrame, isColor } from './util.js';
import { commit, live, setKf, localT, kfVal, getProp, setProp, selected } from './project.js';

const syncs = new Set();
/** 値が外から変わったときに表示を合わせる */
export function sync(el, fn) { syncs.add({ el, fn, seen: false }); fn(); return el; }
const run = throttleFrame(() => { for (const s of syncs) { if (s.el.isConnected) { s.seen = true; s.fn(); } else if (s.seen) syncs.delete(s); } });
for (const e of ['change', 'live', 'time', 'select']) on(e, run);
export const runSync = run;

export const pct = (v) => (v > 0 ? '+' : '') + Math.round(v * 100);
export const pct0 = (v) => Math.round(v * 100) + '%';
export const sec = (v) => (+v).toFixed(1) + '秒';
export const deg = (v) => Math.round(v) + '°';

let sid = 0;
/**
 * つまみ。get/set で値を読み書きし、離したときに履歴へ残す
 */
export function slider({ label, get, set, min = -1, max = 1, step = 0.01, def = 0, fmt = pct, kf, tr, log }) {
  fmt ||= pct; const id = 'sl' + ++sid, f = log ? (v) => Math.log(v) : (v) => v, g = log ? (v) => Math.exp(v) : (v) => v;
  let busy = false;
  const inp = h('input', { type: 'range', id, min: f(min), max: f(max), step: log ? 0.001 : step, 'aria-label': label });
  const out = h('output', { for: id, title: '押すと初期値に戻ります', onclick: () => { set(def); live(); paint(); commit(label); } });
  if (tr) inp.style.setProperty('--track', tr);
  const paint = () => { const v = +inp.value, a = f(min), b = f(max), p = ((v - a) / (b - a)) * 100, z = min < 0 && max > 0 ? ((0 - min) / (max - min)) * 100 : 0; if (!tr) { inp.style.setProperty('--a', Math.min(z, p) + '%'); inp.style.setProperty('--b', Math.max(z, p) + '%'); } out.textContent = fmt(g(v)); };
  inp.addEventListener('input', () => { busy = true; let v = g(+inp.value); if (min < 0 && max > 0 && Math.abs(v) < (max - min) * 0.012) v = 0; set(v); live(); paint(); });
  inp.addEventListener('change', () => { busy = false; commit(label); });
  const row = h('div', { class: 'sl' + (kf ? ' k' : '') }, h('label', { for: id, ondblclick: () => out.click() }, label), inp, out, kf ? kfButton(kf) : null);
  return sync(row, () => { if (busy) return; const v = get(); if (v === undefined || v === null || Number.isNaN(v)) return; const n = String(f(clamp(v, min, max))); if (inp.value !== n) inp.value = n; paint(); });
}
/** キーフレームのひし形ボタン */
export function kfButton(keys) {
  const b = h('button', { class: 'ib s', 'aria-label': 'キーフレーム', html: '', onclick: () => {
    const c = selected(); if (!c) return; const u = localT(c), hit = keys.some((k) => c.kf?.[k]?.some((q) => Math.abs(q.t - u) < 0.012));
    for (const k of keys) { if (hit) { c.kf[k] = (c.kf[k] || []).filter((q) => Math.abs(q.t - u) >= 0.012); if (!c.kf[k].length) delete c.kf[k]; } else setKf(c, k, u, getProp(c, k)); }
    commit(hit ? 'キーフレームを消す' : 'キーフレームを打つ');
  } }, ico('diamond', 15));
  return sync(b, () => { const c = selected(); if (!c || S.P.kind === 'image') { b.style.visibility = 'hidden'; return; } b.style.visibility = ''; const u = localT(c), any = keys.some((k) => c.kf?.[k]?.length), hit = any && keys.some((k) => c.kf[k]?.some((q) => Math.abs(q.t - u) < 0.012)); b.setAttribute('aria-pressed', any); b.firstChild.firstChild.style.fill = hit ? 'currentColor' : 'none'; });
}
export const prop = (c, key, o) => slider({ get: () => getProp(c, key), set: (v) => setProp(c, key, v), ...o });

export function seg(items, get, set, label = '切り替え') {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [v, t] of items) el.append(h('button', { data: { v }, onclick: () => { set(v); mark(); } }, t));
  const mark = () => { const v = String(get()); for (const b of el.children) b.setAttribute('aria-pressed', b.dataset.v === v); };
  return sync(el, mark);
}
export function chips(items, get, set, wrap = false) {
  const el = h('div', { class: 'chips' + (wrap ? ' wrap' : '') });
  for (const [v, t, i] of items) el.append(h('button', { class: 'chip', data: { v: String(v) }, onclick: () => { set(v); mark(); } }, i ? ico(i, 16) : null, t));
  const mark = () => { if (!get) return; const v = String(get()); for (const b of el.children) b.setAttribute('aria-pressed', b.dataset.v === v); };
  mark();
  return get ? sync(el, mark) : el;
}
/** 見本つきの一覧。items: [値, 名前, 見本を描く関数 | 要素] */
export function cards(items, { get, pick, cls = '', px = 96, py = 96 } = {}) {
  const el = h('div', { class: 'cards ' + cls }), jobs = [];
  for (const [v, name, art] of items) {
    let a;
    if (typeof art === 'function') { a = h('canvas', { width: px, height: py }); jobs.push([a, art]); } else a = art || h('span', { class: 'th' });
    el.append(h('button', { class: 'card', data: { v: String(v) }, onclick: (e) => { pick(v, e.currentTarget); mark(); } }, a, h('span', {}, name)));
  }
  const mark = () => { if (!get) return; const v = String(get()); for (const b of el.children) b.setAttribute('aria-pressed', b.dataset.v === v); };
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); q.push(e.target); } pump(); }, { rootMargin: '120px' });
  const q = [], map = new Map(jobs);
  let on_ = false;
  const pump = () => { if (on_ || !q.length) return; on_ = true; requestAnimationFrame(() => { const t = performance.now(); while (q.length && performance.now() - t < 10) { const c = q.shift(); try { map.get(c)(c); } catch (e) { console.warn(e); } } on_ = false; pump(); }); };
  for (const [c] of jobs) io.observe(c);
  mark();
  return get ? sync(el, mark) : el;
}
export function toggle(label, get, set, note) {
  const b = h('button', { class: 'sws', role: 'switch', onclick: () => { const v = !get(); set(v); live(); commit(label); mark(); } }, h('span', {}, label, note ? h('small', { style: 'display:block;color:var(--dim);font-size:13px' }, note) : null), h('i'));
  const mark = () => b.setAttribute('aria-checked', !!get());
  return sync(b, mark);
}
export const SWATCH = ['#ffffff', '#161616', '#e8402a', '#ff9f1c', '#ffd645', '#22b573', '#2aa7e0', '#2b4fd8', '#ff6fa3', '#8d6e55'];
export function colors(label, get, set, list = SWATCH) {
  const box = h('div', { class: 'sw' }), go = (v) => { set(v); live(); commit(label); mark(); };
  for (const c of list) box.append(h('button', { style: `background:${c}`, data: { c }, 'aria-label': `${label} ${c}`, onclick: () => go(c) }));
  const pick = h('input', { type: 'color', 'aria-label': `${label}を細かく選ぶ`, oninput: (e) => { set(e.target.value); live(); mark(); }, onchange: () => commit(label) });
  box.append(h('label', {}, pick));
  const mark = () => { const v = String(get() || '').toLowerCase(); for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.c === v); if (isColor(v)) pick.value = v; };
  mark();
  return h('div', { class: 'fld' }, h('span', {}, label), sync(box, mark));
}
export const btn = (label, fn, { i, cls = '' } = {}) => h('button', { class: 'btn ' + cls, onclick: fn }, i ? ico(i, 18) : null, label);
export const item = (i, t, d, fn, right) => h('button', { class: 'item', onclick: fn }, ico(i, 24), h('div', {}, h('b', {}, t), d ? h('small', {}, d) : null), right || null);
export const note = (t) => h('p', { class: 'note' }, t);
export { kfVal };
