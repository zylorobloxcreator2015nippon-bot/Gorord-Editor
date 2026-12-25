// パネルを自由に並べられる作業画面。境目を引いて大きさを変え、タブをつかんで別の場所へ移せる
import { $, h, ico, clamp, emit, on } from './util.js';

const REG = {}; let root = null, tree = null, max = null, opt = {}, key = '';
/** パネルを登録する。{ t: 名前, el(): 中身の要素, tabs?(): 特別なタブ, thin?: 幅, leave?(), side?(): 右上に置くもの, fixed? } */
export const panel = (id, o) => { REG[id] = o; };
export const has = (id) => !!REG[id];
const clone = (x) => JSON.parse(JSON.stringify(x));
export const G = (...ids) => ({ g: ids, a: ids[0] }), T_ = (id) => ({ x: id }), row = (r, ...c) => ({ s: 'row', r, c }), col = (r, ...c) => ({ s: 'col', r, c });
const each = (n, f, p = null, i = 0) => { if (!n) return; f(n, p, i); (n.c || []).forEach((k, j) => each(k, f, n, j)); };
const find = (id) => { let r = null; each(tree, (n, p, i) => { if (n.g?.includes(id)) r = { n, p, i }; }); return r; };
export const isOpen = (id) => !!find(id);
export const isShown = (id) => { const q = find(id); return !!q && q.n.a === id && (!max || visibleInMax(q.n)); };
export const shown = () => { const l = []; each(tree, (n) => { if (n.g) l.push(n.a); }); return l; };

const store = (v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('maki-dock:' + key) || 'null'); if (v === null) localStorage.removeItem('maki-dock:' + key); else localStorage.setItem('maki-dock:' + key, JSON.stringify(v)); } catch { /* 保存できない環境では、その場限り */ } return null; };
const ok = (n) => (n ? (n.x ? !!REG[n.x] : n.g ? (n.g = n.g.filter((i) => REG[i])).length > 0 && ((n.a = n.g.includes(n.a) ? n.a : n.g[0]), true) : Array.isArray(n.c) && n.c.length > 0 && n.c.every(ok)) : false);
/** 配置を読み込む。前に自分で変えた並びがあれば、それを使う */
export function load(k, preset, fresh) { leaveAll(); key = k; max = null; const s = fresh ? null : store(); tree = s && ok(s) ? s : clone(preset); if (fresh) store(null); ok(tree); draw(); }
export const save = () => store(tree);
export function mount(el, o = {}) { root = el; opt = o; }
export function unmount() { leaveAll(); max = null; root?.replaceChildren(); }
const leaveAll = () => { if (tree) each(tree, (n) => { if (n.g) REG[n.a]?.leave?.(); }); };

// ---- 組み立て ----
const elems = new Map(); // 群れ → { el, body }
const visibleInMax = (n) => { if (!max || !n.g) return true; if (n.g.includes(max)) return true; return !!opt.keep && max !== opt.keep && n.a === opt.keep; };
const live = (n) => (n.x ? !max || max === 'timeline' : n.g ? visibleInMax(n) : n.c.some(live));
export function draw() {
  if (!root || !tree) return; elems.clear(); const e = node(tree); root.replaceChildren(...(e ? [e] : [])); for (const [n, q] of elems) attach(n, q); emit('dockdrawn'); emit('resize');
}
function node(n) {
  if (max && !live(n)) return null;
  if (n.x) { const p = REG[n.x], d = h('div', { class: 'thin thin-' + n.x }); d.append(p.el()); return d; }
  if (n.g) { const body = h('div', { class: 'gb' }), bar = h('div', { class: 'gt' }), el = h('section', { class: 'grp' }, bar, body); elems.set(n, { el, body, bar }); return el; }
  const box = h('div', { class: 'split s-' + n.s }), kids = n.c.map((k, i) => [k, i, node(k)]).filter((x) => x[2]); let prev = null; const tot = kids.filter(([k]) => !k.x).reduce((a, [, i]) => a + (n.r?.[i] ?? 1), 0) || 1;
  for (const [k, i, e] of kids) { if (!k.x) e.style.flex = `${(n.r?.[i] ?? 1) / tot} 1 0px`; if (prev && !prev[0].x && !k.x) box.append(divider(n, prev[1], i, prev[2], e)); box.append(e); prev = [k, i, e]; } return box;
}
function divider(n, a, b, ea, eb) {
  const d = h('div', { class: 'dv', role: 'separator', 'aria-label': '境目を動かす', 'aria-orientation': n.s === 'row' ? 'vertical' : 'horizontal' }), H = n.s === 'row';
  d.onpointerdown = (e) => {
    e.preventDefault(); d.setPointerCapture(e.pointerId); d.classList.add('on'); const p0 = H ? e.clientX : e.clientY, A = H ? ea.offsetWidth : ea.offsetHeight, B = H ? eb.offsetWidth : eb.offsetHeight, sum = A + B, r = (n.r ||= n.c.map(() => 1)), rs = r[a] + r[b], min = Math.min(H ? 90 : 58, sum / 3);
    d.onpointermove = (q) => { const v = clamp(A + (H ? q.clientX : q.clientY) - p0, min, sum - min) / sum; r[a] = rs * v; r[b] = rs * (1 - v); const f = (x) => x.style.flexGrow = 0; f(ea); f(eb); const g = +(ea.dataset.g ||= '0'); void g; ea.style.flexGrow = r[a]; eb.style.flexGrow = r[b]; for (const [i, el] of [[a, ea], [b, eb]]) el.style.flexGrow = r[i]; others(n, d); emit('resize'); };
    const done = () => { d.onpointermove = d.onpointerup = d.onpointercancel = null; d.classList.remove('on'); save(); emit('resize'); }; d.onpointerup = done; d.onpointercancel = done;
  };
  d.ondblclick = () => { n.r = n.c.map(() => 1); save(); draw(); };
  return d;
}
/** 境目を動かしている間、同じ並びのほかの箱の割合もそろえておく */
function others(n, d) { const box = d.parentNode; let i = 0; for (const e of box.children) { if (e.classList.contains('dv')) continue; while (max && !live(n.c[i])) i++; if (!n.c[i]?.x) e.style.flexGrow = n.r[i]; i++; } }
/** タブと中身を差し込む */
function attach(n, q) {
  const { el, body, bar } = q, p = REG[n.a]; q.shown = n.a; el.dataset.p = n.a; el.classList.toggle('solo', n.g.length === 1);
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, n.g.flatMap((id) => { const r = REG[id]; if (r.tabs && n.a === id) return r.tabs().map((t) => tabEl(n, id, t.t, t.on, t.f, t.x)); return [tabEl(n, id, typeof r.t === 'function' ? r.t() : r.t, n.a === id)]; }));
  const big = max && n.g.includes(max), side = p.side?.();
  bar.replaceChildren(tabs, side || '', h('button', { class: 'gx', title: big ? '元の大きさに戻す' : 'このパネルを大きくする', 'aria-label': big ? '元の大きさに戻す' : 'このパネルを大きくする', onclick: () => maximize(n.a) }, ico(big ? 'minimize-2' : 'maximize-2', 13)), h('button', { class: 'gx', title: 'パネルのメニュー', 'aria-label': 'パネルのメニュー', onclick: (e) => menuOf(n, e.currentTarget) }, ico('menu', 14)));
  body.replaceChildren(p.el()); const on_ = tabs.querySelector('[aria-selected=true]'); if (on_) requestAnimationFrame(() => { if (!tabs.isConnected) return; const a = on_.getBoundingClientRect(), b = tabs.getBoundingClientRect(); if (a.right > b.right) tabs.scrollLeft += a.right - b.right + 14; else if (a.left < b.left) tabs.scrollLeft -= b.left - a.left + 14; });
}
function tabEl(n, id, text, on_, f, x) {
  const b = h('button', { role: 'tab', 'aria-selected': !!on_, data: { id }, onclick: () => { if (b._moved) return; if (f) f(); else { if (n.a !== id) emit('docktab', id); show(id); } }, ondblclick: () => maximize(id) }, text, x ? h('span', { class: 'tx', role: 'button', 'aria-label': '閉じる', onclick: (e) => { e.stopPropagation(); x(); } }, '×') : null);
  b.onpointerdown = (e) => { if (e.button) return; b._moved = false; const x0 = e.clientX, y0 = e.clientY; let on2 = false, zone = null; const T = e.pointerType !== 'mouse'; let tm = T ? setTimeout(() => begin(), 420) : 0;
    const begin = () => { on2 = true; b._moved = true; navigator.vibrate?.(12); try { b.setPointerCapture(e.pointerId); } catch { /* 離れた後 */ } b.style.touchAction = 'none'; };
    const mv = (q) => { if (!on2) { const d = Math.hypot(q.clientX - x0, q.clientY - y0); if (T) { if (d > 8) { clearTimeout(tm); } return; } if (d < 9) return; begin(); } zone = drop(q.clientX, q.clientY, id); };
    const up = () => { clearTimeout(tm); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); $('#dz')?.remove(); b.style.touchAction = ''; if (on2 && zone) move(id, zone.n, zone.at); setTimeout(() => { b._moved = false; }, 0); }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); };
  return b;
}
/** つかんだタブを置ける所を示す */
function drop(x, y, id) {
  let dz = $('#dz'); if (!dz) { dz = h('div', { id: 'dz' }); document.body.append(dz); }
  for (const [n, q] of elems) { const r = q.el.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue; const u = (x - r.left) / r.width, v = (y - r.top) / r.height, near = [[u, 'l'], [1 - u, 'r'], [v < 0.14 ? 1 : v, 't'], [1 - v, 'b']].sort((a, b) => a[0] - b[0])[0], at = near[0] < 0.24 && !(n.g.length === 1 && n.g[0] === id) ? near[1] : 'c', R = { c: [0, 0, 1, 1], l: [0, 0, 0.5, 1], r: [0.5, 0, 0.5, 1], t: [0, 0, 1, 0.5], b: [0, 0.5, 1, 0.5] }[at]; dz.style.cssText = `left:${r.left + R[0] * r.width}px;top:${r.top + R[1] * r.height}px;width:${R[2] * r.width}px;height:${R[3] * r.height}px`; return { n, at }; }
  dz.style.cssText = 'display:none'; return null;
}
/** 空になった入れ物を片づける */
function prune() { const f = (n) => { if (!n.c) return n; for (let i = n.c.length - 1; i >= 0; i--) { const k = f(n.c[i]); if (!k || (k.g && !k.g.length)) { n.c.splice(i, 1); n.r?.splice(i, 1); } else n.c[i] = k; } return n.c.length > 1 ? n : n.c[0] || null; }; tree = f(tree); }
export function move(id, to, at = 'c') {
  const q = find(id); if (q && q.n === to && at === 'c') return; if (q) { REG[id].leave?.(); q.n.g = q.n.g.filter((x) => x !== id); if (q.n.a === id) q.n.a = q.n.g[0]; }
  if (at === 'c') { to.g.push(id); to.a = id; } else { const n = { g: [id], a: id }, s = at === 'l' || at === 'r' ? 'row' : 'col', first = at === 'l' || at === 't', old = { ...to }; for (const k of Object.keys(to)) delete to[k]; Object.assign(to, { s, r: [1, 1], c: first ? [n, old] : [old, n] }); }
  prune(); max = null; save(); draw(); emit('dock');
}
export function close(id) { const q = find(id); if (!q) return; let n = 0; each(tree, (k) => { if (k.g) n++; }); if (q.n.g.length === 1 && n < 2) return; REG[id].leave?.(); q.n.g = q.n.g.filter((x) => x !== id); if (q.n.a === id) q.n.a = q.n.g[0]; if (max === id) max = null; prune(); save(); draw(); emit('dock'); }
/** パネルを表に出す。なければ、いちばん近い仲間の所に開く */
export function show(id, near) {
  if (!REG[id]) return false; let q = find(id);
  if (!q) { let to = null; for (const k of near || []) if ((to = find(k))) break; if (!to) { let bestN = null; each(tree, (n) => { if (n.g && !n.g.some((x) => REG[x].fixed) && (!bestN || n.g.length > bestN.g.length)) bestN = n; }); to = bestN && { n: bestN }; } if (!to) return false; to.n.g.push(id); q = to; }
  const n = q.n, e = elems.get(n); if (n.a !== id) { REG[n.a]?.leave?.(); n.a = id; } if (max && !visibleInMax(n)) { max = null; save(); draw(); emit('dock'); return true; } save(); if (e) { attach(n, e); emit('dockdrawn'); emit('resize'); } else draw(); emit('dock'); return true;
}
/** 狭すぎるときに、パネルのある段を広げる（縦に積んだ配置だけ） */
export function grow(id, min) { const q = find(id) || (() => { let b = null; each(tree, (n, p, i) => { if (n.g && !n.g.some((x) => REG[x].fixed) && (!b || n.g.length > b.n.g.length)) b = { n, p, i }; }); return b; })(); if (!q?.p || q.p !== tree || tree.s !== 'col' || max) return; const r = (tree.r ||= tree.c.map(() => 1)), tot = r.reduce((a, b) => a + b, 0), v = r[q.i] / tot; if (v >= min - 0.005) return; const k = (1 - min) / (1 - v); tree.r = r.map((x, j) => (j === q.i ? min : (x / tot) * k)); save(); draw(); }
/** 開いているパネルの中身を描き直す */
export function refresh(id) { const q = find(id); if (!q || q.n.a !== id) return; const e = elems.get(q.n); if (e) attach(q.n, e); }
export function maximize(id) { max = max && (max === id || find(max)?.n === find(id)?.n) ? null : id; if (max && find(id).n.a !== id) find(id).n.a = id; draw(); emit('dock'); }
export const isMax = () => max;
export const others_ = () => Object.keys(REG).filter((i) => !REG[i].thin && !isOpen(i));
export const names = () => Object.entries(REG).filter(([, r]) => !r.thin).map(([id, r]) => [id, typeof r.t === 'function' ? r.t() : r.t, isOpen(id)]);
function menuOf(n, b) {
  const nm = (id) => (typeof REG[id].t === 'function' ? REG[id].t() : REG[id].t), r = b.getBoundingClientRect(), off = others_(), split = n.g.length > 1;
  emit('popmenu', { x: r.right, y: r.bottom + 2, right: true, items: [[max ? '元の大きさに戻す' : 'このパネルを大きくする', '', () => maximize(n.a)], split ? [`「${nm(n.a)}」を右に分ける`, '', () => move(n.a, n, 'r')] : null, split ? [`「${nm(n.a)}」を下に分ける`, '', () => move(n.a, n, 'b')] : null, REG[n.a].fixed ? null : [`「${nm(n.a)}」を閉じる`, '', () => close(n.a)], 0, ...n.g.map((id) => [nm(id), n.a === id ? '✓' : '', () => show(id)]), off.length ? 0 : null, ...off.map((id) => [`＋ ${nm(id)}`, '', () => { n.g.push(id); show(id); }]), 0, ['並びを元に戻す', '', () => emit('dockreset')]].filter((x) => x !== null) });
}
on('dockdraw', draw);
