// 共通の小道具：DOM、数値、イベント、共有状態
import { ICONS } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
export const round = (v, n = 2) => +(+v).toFixed(n);
export const uid = (p = 'c') => p + Math.random().toString(36).slice(2, 8);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
export const clone = (o) => JSON.parse(JSON.stringify(o));

export const isTouch = matchMedia('(pointer: coarse)').matches;
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 要素を作る。props: class, style, on…, data, html（アイコンなど自前の文字列だけ） */
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('aria') && typeof v === 'boolean') { e.setAttribute(k, String(v)); continue; }
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') typeof v === 'string' ? (e.style.cssText = v) : Object.assign(e.style, v);
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k in e && !k.startsWith('aria') && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  add(e, kids);
  return e;
}
function add(e, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(e, k);
    else e.append(k.nodeType ? k : document.createTextNode(k));
  }
}

export function icon(name, size = 20) {
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ICONS[name] || ICONS.square}</svg>`;
}
export const ico = (name, size) => {
  const s = document.createElement('span');
  s.className = 'icw';
  s.innerHTML = icon(name, size);
  return s;
};

/** 12.34 秒 → 0:12.3 */
export function tc(s, d = 1) {
  s = Math.max(0, s || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(d).padStart(d ? 3 + d : 2, '0')}`;
}

/** 12.5 秒 → 00:00:12:15（時:分:秒:コマ） */
/** Claudeの中で開いているか。サイト版（GitHub Pagesなど）では false */
export const inClaude = () => !!window.claude?.use || !!window.__makiHost;
export function tcf(s, fps = 30) { const n = Math.round(Math.max(0, s || 0) * fps); fps = Math.round(fps); const p = (v) => String(v).padStart(2, '0'), x = Math.floor(n / fps); return `${p(Math.floor(x / 3600))}:${p(Math.floor(x / 60) % 60)}:${p(x % 60)}:${p(n % fps)}`; }
/** 「12.5」「1:20」「00:00:12:15」を秒にする。読めなければ null */
export function parseTc(t, fps = 30) { t = String(t).trim().replace(/[;．。]/g, (c) => (c === ';' ? ':' : '.')).replace(/[０-９：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)); if (!/^[\d:.]+$/.test(t)) return null; const q = t.split(':').map(Number); if (q.some(Number.isNaN)) return null; if (q.length === 4) return q[0] * 3600 + q[1] * 60 + q[2] + q[3] / fps; if (q.length === 3) return q[0] * 60 + q[1] + q[2] / fps; if (q.length === 2) return q[0] * 60 + q[1]; return q[0]; }

export const EASE = {
  lin: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
  io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  back: (x) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2,
  bounce: (x) => {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
  hold: (x) => (x >= 1 ? 1 : 0),
};
/** 3次ベジエの緩急。e=[x1,y1,x2,y2] */
export function bezier([x1, y1, x2, y2], x) { if (x <= 0) return 0; if (x >= 1) return 1; const B = (a, b, t) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t * t + t ** 3; let lo = 0, hi = 1, t = x; for (let i = 0; i < 22; i++) { const v = B(x1, x2, t); if (Math.abs(v - x) < 1e-5) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; } return B(y1, y2, t); }
export const EASE_NAMES = { io: 'なめらか', lin: '一定', in: 'だんだん速く', out: 'だんだん遅く', back: '行きすぎて戻る', bounce: '弾む', hold: '切り替え' };

export function hex2rgb(s) {
  s = String(s || '#000').replace('#', '');
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  const n = parseInt(s.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgb01 = (s) => hex2rgb(s).map((v) => v / 255);
export const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export const isColor = (s) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(s || ''));

export function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 共有状態とイベント ----
export const S = {
  mode: 'video',
  P: null,            // 開いているプロジェクト
  docs: { video: null, image: null },
  assets: new Map(),  // 素材。履歴やJSONには入れない
  t: 0,
  playing: false,
  sel: [],            // 選択中クリップのid
  pps: 56,            // 1秒あたりのピクセル
  snap: true,
  follow: true,
  tool: 'move',
  view: { z: 1, x: 0, y: 0 },
  exporting: false,
};

const listeners = {};
export const on = (ev, fn) => { (listeners[ev] ||= []).push(fn); };
export const emit = (ev, data) => { for (const f of listeners[ev] || []) { try { f(data); } catch (e) { console.error(ev, e); } } };

// ---- トースト ----
let toastTimer;
export function toast(msg, act) {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.replaceChildren(h('span', {}, msg));
  if (act) t.append(h('button', { onclick: () => { act.fn(); t.classList.remove('on'); } }, act.label));
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), act ? 6000 : 2800);
}

/** ページ内のダイアログ。{title, body, ok, cancel} → true/false、入力欄ありなら文字列 */
export function dialog({ title, body, ok = 'OK', cancel = 'キャンセル', input, danger }) {
  return new Promise((res) => {
    const close = (v) => { d.close(); d.remove(); res(v); };
    let field;
    const d = h('dialog', { class: 'dlg', oncancel: (e) => { e.preventDefault(); close(input !== undefined ? null : false); } },
      h('h2', {}, title),
      body ? (typeof body === 'string' ? h('p', {}, body) : body) : null,
      input !== undefined ? (field = h('input', { type: 'text', value: input, id: 'dlg-input', 'aria-label': title })) : null,
      h('div', { class: 'row end' },
        cancel ? h('button', { class: 'btn', onclick: () => close(input !== undefined ? null : false) }, cancel) : null,
        h('button', { class: 'btn ' + (danger ? 'danger' : 'pri'), onclick: () => close(input !== undefined ? field.value : true) }, ok)));
    document.body.append(d);
    d.showModal();
    field?.select();
    field?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); close(field.value); } });
  });
}

/** 連続呼び出しを次の描画にまとめる */
export function throttleFrame(fn) {
  let q = false;
  return (...a) => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(...a); }); };
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

const loaded = {};
/** 自分のファイルにあるライブラリを必要になったときだけ読む */
export function loadScript(src) {
  return (loaded[src] ||= new Promise((ok, ng) => {
    const s = h('script', { src, onload: ok, onerror: () => { delete loaded[src]; ng(new Error(src + ' を読み込めませんでした')); } });
    document.head.append(s);
  }));
}

/** 画面の色の変数を、キャンバスで使える色に直す（明るい・暗い画面の切り替えに追従） */
let probe, tone = '', tones = {};
export function cssv(name) { const ui = document.documentElement.dataset.ui || ''; if (ui !== tone) { tone = ui; tones = {}; } if (tones[name]) return tones[name]; if (!probe) { probe = h('i', { hidden: true }); document.body.append(probe); } probe.style.color = `var(${name})`; return (tones[name] = getComputedStyle(probe).color); }

export const mkCanvas = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
export const canvasBlob = (c, type = 'image/png', q = 0.92) => new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error('画像を書き出せませんでした'))), type, q));
