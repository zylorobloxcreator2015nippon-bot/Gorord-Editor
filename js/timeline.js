// タイムライン：映像（V1, V2…）と音声（A1, A2…）のトラック。自由に置く、切る、伸ばす、ずらす、つなぐ
import { $, S, h, ico, icon, clamp, emit, on, tc, tcf, throttleFrame, clone, toast, mkCanvas, cssv } from './util.js';
import { H as Hist, aTracks, addTrack, asset, clipAt, commit, delTrack, drop, duration, edit, end, frame, gapAt, get, kfTimes, kfVal, live, mains, moveClips, nextOf, onTrack, partners, reflow, reorder, roll, select, setKf, setSpeed, slide, srcTime, track, trackName, trim, trimFree, trimRipple, vTracks, withLinks } from './project.js';
import { timelineBeats } from './audio.js';
import { plain, SHAPES } from './text.js';
import { FX, GEN, TRANS } from './shaders.js';

const BAR = 15; // クリップの名札の高さ
let SZ = { v: 46, v0: 26, a: 38, a0: 24, head: 48 };
/** タイムラインのツール [id, 名前, アイコン, キー, 説明] */
export const VTOOLS = [
  ['sel', '選択', 'mouse-pointer-2', 'V'], ['fwd', 'トラックの前方選択', 'arrow-right-to-line', 'A', '押した所から後ろを全部選びます。そのまま引くとまとめて動きます'],
  ['ripple', 'リップル', 'fold-horizontal', 'B', '端を引くと、後ろも一緒に詰まります'], ['roll', 'ローリング', 'square-split-horizontal', 'N', 'つなぎ目を引くと、両側の長さが同時に変わります'],
  ['rate', 'レート調整', 'gauge', 'R', '端を引くと、長さに合わせて速さが変わります'], ['razor', 'レーザー', 'slice', 'C', '押した所で切れます'],
  ['slip', 'スリップ', 'move-horizontal', 'Y', '左右になぞると、使う場面だけがずれます'], ['slide', 'スライド', 'arrow-right-left', 'U', '左右に引くと、前後のクリップを伸び縮みさせて動きます'],
  ['pen', 'ペン', 'pen-tool', 'P', '線を押すとキーフレームが増えます。画面ではマスクや図形の線を描けます'], ['hand', '手のひら', 'hand', 'H'], ['zoom', 'ズーム', 'zoom-in', 'Z', '押すと拡大、右クリックや長押しで縮小します'], ['text', '文字', 'type', 'T', 'タイムラインや画面を押すと文字を置きます'],
];
export function setVTool(t) { S.vtool = t; if (inner) for (const [k] of VTOOLS) inner.classList.toggle('t-' + k, k === t); emit('vtool'); }
let sc, inner, ruler, head, center = false, pad = 0, els = new Map(), lanes = new Map(), txs = new Map(), drag = null, beats = [], quiet = false, R, frozen = null;
const X = (t) => pad + t * S.pps, Tm = (x) => (x - pad) / S.pps;
export const Peek = { t: null };
S.linked ??= true; S.magnet ??= false; S.bands ??= true;

export function initTimeline(renderer) {
  R = renderer; sc = $('#tl-scroll'); inner = $('#tl-in'); ruler = $('#ruler'); head = $('#playhead');
  sc.addEventListener('scroll', onScroll, { passive: true });
  inner.addEventListener('pointerdown', down);
  inner.addEventListener('contextmenu', (e) => { const c = e.target.closest('.clip'); e.preventDefault(); if (S.vtool === 'zoom') { zoomAt(e.clientX, 0.6); return; } if (drag?.on && drag.type !== 'scrub') return; if (e.pointerType === 'touch') return; if (c) { if (!S.sel.includes(c.dataset.id)) select(c.dataset.id); emit('clipmenu', { x: e.clientX, y: e.clientY, id: c.dataset.id }); } else { const l = e.target.closest('.lane'); if (l) emit('lanemenu', { x: e.clientX, y: e.clientY, track: l.dataset.track, t: timeAt(e) }); } });
  inner.addEventListener('dblclick', (e) => { const c = e.target.closest('.clip'); if (c && S.vtool !== 'zoom') emit('clipopen', c.dataset.id); });
  sc.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); zoomAt(e.clientX, Math.exp(-e.deltaY * 0.004)); } else if (!center && !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && sc.scrollHeight <= sc.clientHeight + 2) { e.preventDefault(); sc.scrollLeft += e.deltaY; }
  }, { passive: false });
  // 2本指で拡大縮小
  let pin = null;
  sc.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { pin = { d: gap(e), pps: S.pps }; cancelDrag(); } }, { passive: true });
  sc.addEventListener('touchmove', (e) => { if (pin && e.touches.length === 2) { e.preventDefault(); setZoom(pin.pps * (gap(e) / pin.d), (e.touches[0].clientX + e.touches[1].clientX) / 2); } else if (drag?.on) e.preventDefault(); }, { passive: false });
  sc.addEventListener('touchend', (e) => { if (e.touches.length < 2) pin = null; });
  new ResizeObserver(() => { measure(); render(); }).observe(sc);
  // 一覧からドラッグして置く（素材・効果・切り替え）
  const spot = (e) => spotAt(e.clientX, e.clientY, !(e.ctrlKey || e.metaKey));
  sc.addEventListener('dragover', (e) => { if (![...e.dataTransfer.types].some((x) => x.startsWith('text/maki') || x === 'text/asset')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; const { t } = spot(e); Object.assign($('#snapline').style, { display: 'block', left: X(t) + 'px' }); });
  sc.addEventListener('dragleave', () => { $('#snapline').style.display = 'none'; });
  sc.addEventListener('drop', (e) => { const id = e.dataTransfer.getData('text/asset'), it = e.dataTransfer.getData('text/maki'); if (!id && !it) return; e.preventDefault(); const s = spot(e); $('#snapline').style.display = 'none'; emit(id ? 'tldrop' : 'fxdrop', { id: id || it, ...s }); });
  on('change', () => render()); on('live', () => render(true)); on('select', mark); on('thumbs', throttleFrame(() => paint())); on('time', follow); on('doc', () => { els.forEach((e) => e.remove()); els.clear(); txs.forEach((e) => e.remove()); txs.clear(); lanes.forEach((l) => l.el.remove()); lanes.clear(); measure(); render(); requestAnimationFrame(toView); });
  on('audio', () => { if (S.P.kind !== 'image') render(); });
  measure();
}
/** 画面の点が、タイムラインのどこか。外なら null */
export function spotAt(x, y, over = true) { const r = sc.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null; const l = document.elementsFromPoint(x, y), t = snapT(Math.max(0, Tm(x - r.left + sc.scrollLeft)), null); return { t, track: l.find((q) => q.classList?.contains('lane'))?.dataset.track, clip: l.find((q) => q.classList?.contains('clip'))?.dataset.id, over }; }
/** 一覧の項目を、指で長押ししてからタイムラインへ運べるようにする */
export function carry(el, type, id, ghost) {
  el.draggable = matchMedia('(hover:hover)').matches; el.addEventListener('dragstart', (e) => { e.dataTransfer.setData(type === 'asset' ? 'text/asset' : 'text/maki', id); e.dataTransfer.effectAllowed = 'copy'; });
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; let g = null, tm = 0; const x0 = e.clientX, y0 = e.clientY, begin = () => { navigator.vibrate?.(12); g = h('div', { class: 'carry' }, ghost?.() || el.textContent); document.body.append(g); at(x0, y0); el._drag = true; }, at = (x, y) => { g.style.transform = `translate(${x - 40}px,${y - 54}px)`; const s = spotAt(x, y); $('#snapline').style.display = s ? 'block' : 'none'; if (s) $('#snapline').style.left = X(s.t) + 'px'; };
    const mv = (q) => { if (!g) { if (Math.hypot(q.clientX - x0, q.clientY - y0) > 9) end_(); return; } at(q.clientX, q.clientY); }, end_ = (q) => { clearTimeout(tm); removeEventListener('pointermove', mv); removeEventListener('pointerup', end_); removeEventListener('pointercancel', cancel); if (g) { g.remove(); const s = q && spotAt(q.clientX, q.clientY); $('#snapline').style.display = 'none'; if (s) emit(type === 'asset' ? 'tldrop' : 'fxdrop', { id, ...s }); setTimeout(() => { el._drag = false; }, 50); } }, cancel = () => { g?.remove(); g = null; end_(); el._drag = false; $('#snapline').style.display = 'none'; };
    tm = setTimeout(begin, 380); addEventListener('pointermove', mv); addEventListener('pointerup', end_); addEventListener('pointercancel', cancel); });
  el.addEventListener('touchmove', (e) => { if (el._drag) e.preventDefault(); }, { passive: false }); // 指で運んでいる間は、一覧を動かさない
  el.addEventListener('contextmenu', (e) => { if (el._drag) e.preventDefault(); });
}
const gap = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
export const zoomAt = (cx, k) => setZoom(S.pps * k, cx);
export function setZoom(v, cx) {
  const r = sc.getBoundingClientRect(), mid = r.left + pad + (r.width - pad) / 2; if (cx === undefined && !center) { const x = X(S.t) - sc.scrollLeft; cx = x > pad && x < r.width ? r.left + x : mid; }
  const t = center ? S.t : Tm(sc.scrollLeft + cx - r.left), px = center ? 0 : cx - r.left;
  S.pps = clamp(v, 2, 2400); render(true); quiet = true;
  if (center) sc.scrollLeft = t * S.pps; else sc.scrollLeft = X(t) - px; emit('zoom');
}
export function fitZoom() { const d = duration() || 5; setZoom((sc.clientWidth - (center ? 60 : pad + 24)) / d * (center ? 0.9 : 1)); if (!center) sc.scrollLeft = 0; }
/** 置き方：プロ配置では再生位置が動き、かんたん表示では中央に固定する */
function measure() {
  const wide = matchMedia('(min-width:1000px)').matches; center = !!S.simple; SZ = wide ? { v: 54, v0: 34, a: 46, a0: 34, head: 150 } : { v: 45, v0: 25, a: 38, a0: 24, head: 50 };
  pad = center ? Math.round(sc.clientWidth / 2) : SZ.head + 2; sc.parentElement.classList.toggle('center', center); sc.style.setProperty('--headw', (center ? 40 : SZ.head) + 'px');
}
/** V1 と A1 の境目が真ん中に来るようにする */
export function toView() {
  const m = lanes.get('main')?.el; if (!m) return; const hh = sc.clientHeight, bot = m.offsetTop + m.offsetHeight, y = Math.max(0, bot - 26 - (hh - 26) * 0.56);
  const tops = [...lanes.values()].map((l) => l.el.offsetTop - 27).filter((v) => v + hh >= bot + 24), best = tops.reduce((p, q) => (Math.abs(q - y) < Math.abs(p - y) ? q : p), 1e9);   // 上の端が段の途中で切れないようにそろえる
  sc.scrollTop = Math.abs(best - y) < 48 ? Math.max(0, best) : y;
}

function onScroll() {
  if (center) { if (quiet) quiet = false; else if (!S.playing || S.touching) { const t = clamp(sc.scrollLeft / S.pps, 0, duration()); if (Math.abs(t - S.t) > 0.002) emit('scrub', t); } }
  if (!center) follow(); paint();
}
/** 再生位置が変わったとき */
function follow() {
  if (!inner || S.P?.kind === 'image') return;
  if (center) { const x = Math.round(S.t * S.pps); if (Math.abs(sc.scrollLeft - x) > 0.6 && !S.touching) { quiet = true; sc.scrollLeft = x; } head.style.transform = `translateX(${Math.round(sc.clientWidth / 2)}px)`; head.style.visibility = ''; } else {
    const x = X(S.t); head.style.transform = `translateX(${Math.round(x - sc.scrollLeft)}px)`; head.style.visibility = x - sc.scrollLeft < pad - 3 || x - sc.scrollLeft > sc.clientWidth + 2 ? 'hidden' : '';
    if (S.playing && S.pageScroll !== false) { const v = x - sc.scrollLeft; if (v > sc.clientWidth - 24 || v < pad) sc.scrollLeft = x - pad - 30; }
  }
}
/** 再生位置が見える所までずらす */
export function reveal() { if (center || !sc) return; const v = X(S.t) - sc.scrollLeft; if (v < pad + 4 || v > sc.clientWidth - 20) sc.scrollLeft = X(S.t) - pad - (sc.clientWidth - pad) * 0.35; }

/** 選んだクリップの段が見えていなければ、上下にずらす */
export function showClip(id) { const c = get(id), l = c && lanes.get(c.track)?.el; if (!l || !sc || drag || !sc.clientHeight) return; const a = l.offsetTop, b = a + l.offsetHeight; if (a < sc.scrollTop + 27) sc.scrollTop = Math.max(0, a - 29); else if (b > sc.scrollTop + sc.clientHeight) sc.scrollTop = b - sc.clientHeight + 3; }

// ---- 描画 ----
const setIc = (b, n, z) => { if (b.dataset.i !== n) { b.dataset.i = n; b.innerHTML = icon(n, z); } };
/** 段の高さ。使っていない段は細くする */
const hOf = (t) => (frozen?.[t.id] ? frozen[t.id] : t.h ? clamp(t.h, 18, 200) : (t.kind === 'audio' ? (used.has(t.id) ? SZ.a : SZ.a0) : used.has(t.id) ? SZ.v + (t.kind === 'main' ? 4 : 0) : SZ.v0));
let used = new Set();
/** 狙いの段か（編集点の移動や貼り付けの対象） */
export const targeted = (t) => t.tg ?? (t.kind === 'main' || t.kind === 'audio');
/** ソースの置き先 */
export const patchOf = (k) => { const P = S.P, L = k === 'a' ? aTracks(P) : vTracks(P), id = P.patch?.[k]; return L.find((t) => t.id === id) || L[0]; };
function laneEl(t) {
  let l = lanes.get(t.id); if (l) return l;
  const A = t.kind === 'audio', id = t.id, tap = (fn) => (e) => { e.stopPropagation(); fn(e); }, tg = (label, k) => () => edit(label, (P) => { const q = track(id, P); q[k] = !q[k]; });
  const no = h('button', { class: 'tn', title: '段のメニュー', onclick: tap((e) => { const r = e.currentTarget.getBoundingClientRect(); emit('lanemenu', { x: r.left, y: r.bottom, track: id, head: true }); }) }, h('b'), h('i')), src = h('button', { class: 'th1 src desk', title: 'ソースの置き先', 'aria-label': 'ソースの置き先', onclick: tap(() => edit('ソースの置き先', (P) => { (P.patch ||= {})[A ? 'a' : 'v'] = id; })) }, A ? 'A1' : 'V1');
  const b1 = h('button', { class: 'th1' + (A ? ' tx' : ''), title: A ? 'ミュート' : '表示・非表示', onclick: tap(tg(A ? 'ミュートの切り替え' : '表示の切り替え', A ? 'muted' : 'hidden')) }, A ? 'M' : null), b2 = A ? h('button', { class: 'th1 desk tx', title: 'ソロ（この段だけ聞く）', onclick: tap(tg('ソロの切り替え', 'solo')) }, 'S') : null, b3 = h('button', { class: 'th1 desk', title: 'ロック', onclick: tap(tg('ロックの切り替え', 'lock')) }), rec = A ? h('button', { class: 'th1 desk', title: 'この段にナレーションを録音', 'aria-label': 'この段にナレーションを録音', onclick: tap(() => emit('voiceover', id)) }, ico('mic', 13)) : null;
  const grip = h('div', { class: 'hgrip desk', title: '段の高さ', onpointerdown: (e) => { e.stopPropagation(); e.preventDefault(); const y = e.clientY, h0 = l.el.offsetHeight, up_ = A ? 1 : -1; grip.setPointerCapture(e.pointerId); grip.onpointermove = (q) => { track(id).h = clamp(h0 + (q.clientY - y) * up_, 18, 200); render(true); paint(); }; grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; commit('段の高さ'); }; }, ondblclick: () => { delete track(id).h; commit('段の高さ'); } });
  l = { el: h('div', { class: `lane ${A ? 'audio' : 'video'} ${t.kind}`, data: { track: id } }, h('div', { class: 'head' }, src, no, b1, b2, b3, rec, grip)),
    state(name, q) { const k = [name, q.name, q.hidden, q.muted, q.solo, q.lock, q.tg, patchOf(A ? 'a' : 'v')?.id === id].join(); if (this.k === k) return; this.k = k; const off = A ? q.muted : q.hidden, nm = q.name || (A ? '音声' : '映像'); no.firstChild.textContent = name; no.lastChild.textContent = q.name || ''; no.setAttribute('aria-label', `${name} ${nm}のメニュー`); no.classList.toggle('on', targeted(q)); src.classList.toggle('on', patchOf(A ? 'a' : 'v')?.id === id); b1.setAttribute('aria-pressed', !!off); b1.setAttribute('aria-label', A ? `${name}をミュート` : `${name}を表示・非表示`); if (A) { b2.setAttribute('aria-pressed', !!q.solo); b2.setAttribute('aria-label', `${name}だけ聞く`); } else setIc(b1, off ? 'eye-off' : 'eye', 14); setIc(b3, q.lock ? 'lock' : 'lock-open', 13); b3.setAttribute('aria-pressed', !!q.lock); b3.setAttribute('aria-label', `${name}をロック`); this.el.classList.toggle('off', !!off); this.el.classList.toggle('locked', !!q.lock); this.el.classList.toggle('solo', !!q.solo); } };
  lanes.set(id, l); return l;
}
export const isV = (c) => c.type === 'video' || c.type === 'image' || c.type === 'gen';
const hasFx = (c) => !!(c.fx?.some((f) => !f.off) || c.look?.id || c.lut || c.key?.on || c.cut?.on || c.mask?.type || c.masks?.length || c.curves || c.hsl || c.wheels || c.stab?.on || Object.keys(c.grade || {}).length || Object.keys(c.kf || {}).length || c.anim?.in || c.anim?.out || c.anim?.loop || c.voice || c.afx);
export const label = (c) => (c.type === 'text' ? plain(c.text.str).replace(/\n/g, ' ') : c.type === 'shape' ? SHAPES[c.shape.id]?.[0] || '図形' : c.type === 'fx' ? (c.fx || []).map((f) => FX[f.id]?.[0]).join('・') || '効果' : c.type === 'adjust' ? c.name || '調整レイヤー' : c.type === 'gfx' ? c.items.filter((q) => q.text).map((q) => plain(q.text.str).replace(/\n/g, ' ')).join('・') || c.name : c.type === 'gen' ? c.name || GEN[c.gen]?.[0] : c.name || '');
/** 札の色（ラベル） */
export const LABELS = { violet: ['すみれ', '#7a5fb5'], steel: ['鋼', '#4a5863'], teal: ['青緑', '#1f7a78'], green: ['若葉', '#4c8a3f'], sand: ['砂', '#b08a4a'], rose: ['ばら', '#b0506c'], sky: ['空', '#3c78b8'], brick: ['れんが', '#a54a34'] };
const kindName = (c) => ({ video: '動画', image: '写真', gen: '背景', text: '文字', shape: '図形', fx: '効果', adjust: '調整レイヤー', gfx: 'グラフィック', audio: '音' }[c.type] || '');
export function render(fast) {
  const P = S.P; if (!P || P.kind === 'image' || !inner) return;
  const D = duration(P), w = X(D) + (center ? pad : Math.max(240, sc.clientWidth * 0.7)); inner.style.width = Math.max(w, sc.clientWidth) + 'px';
  used = new Set(P.clips.map((c) => c.track));
  const V = vTracks(P), A = aTracks(P), order = [...[...V].reverse(), ...A], seen = new Set(); if (center) for (const t of [...order]) if (!used.has(t.id) && t.kind !== 'main') order.splice(order.indexOf(t), 1);
  order.forEach((t, i) => { const l = laneEl(t); l.el.style.order = i + 1; l.el.style.height = hOf(t) + 'px'; l.el.classList.toggle('thin', hOf(t) < 30); if (!l.el.parentNode) inner.append(l.el); l.state(t.kind === 'audio' ? `A${A.indexOf(t) + 1}` : `V${V.indexOf(t) + 1}`, t); seen.add(t.id); });
  for (const [id, l] of lanes) if (!seen.has(id)) { l.el.remove(); lanes.delete(id); }
  const alive = new Set();
  for (const c of P.clips) {
    let e = els.get(c.id);
    if (!e) {
      e = h('div', { class: `clip k-${c.type === 'gfx' ? 'text gfx' : c.type}`, data: { id: c.id }, tabindex: '0', role: 'button' }, h('div', { class: 'body' }, h('canvas', { class: 'strip' }), h('i', { class: 'fxb' }, 'fx'), h('span', { class: 'lab' })), h('i', { class: 'hd l' }), h('i', { class: 'hd r' }), h('div', { class: 'kfs' }));
      e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); select(c.id); } });
      els.set(c.id, e);
    }
    const bed = lanes.get(c.track)?.el; if (!bed) { e.remove(); continue; }
    if (e.parentNode !== bed) bed.append(e);
    const L = X(c.start), W = Math.max(3, c.dur * S.pps - 1);
    e.style.left = L + 'px'; e.style.width = W + 'px'; if (c.color) e.style.setProperty('--c', LABELS[c.color]?.[1]); else e.style.removeProperty('--c');
    e.classList.toggle('sel', S.sel.includes(c.id)); e.classList.toggle('tiny', W < 34); e.classList.toggle('offc', !!c.off); e.classList.toggle('dyed', !!c.color); e.classList.toggle('lk', !!c.link); e.classList.toggle('gp', !!c.grp);
    e.classList.toggle('drag', !!drag?.on && drag.type === 'move' && (drag.ids || []).includes(c.id)); e.classList.toggle('hasfx', hasFx(c));
    const lb = e.querySelector('.lab'), a = asset(c), tx = [label(c), c.cams ? `［カメラ${(c.cam || 0) + 1}］` : a?.kind === 'seq' ? '［入れ子］' : '', c.rev ? '逆' : '', c.curve ? '速度変化' : c.speed && Math.abs(c.speed - 1) > 0.004 ? `${Math.round(c.speed * 100)}%` : ''].filter(Boolean).join(' ');
    if (lb.textContent !== tx) lb.textContent = tx;
    e.setAttribute('aria-label', `${trackName(c.track, P)} ${kindName(c)} ${tx} ${tc(c.start)}から${c.dur.toFixed(1)}秒`);
    if (!fast) { const kb = e.querySelector('.kfs'), ks = kfTimes(c); if (kb.dataset.k !== ks.join() + S.pps) { kb.dataset.k = ks.join() + S.pps; kb.replaceChildren(...ks.map((t) => h('b', { style: `left:${t * S.pps}px` }))); } }
    alive.add(c.id);
  }
  for (const [id, e] of els) if (!alive.has(id)) { e.remove(); els.delete(id); }
  joints(P);
  const m = mains(P), add = $('#tl-add'), bed = lanes.get('main')?.el; if (add) { add.hidden = !center && P.clips.length > 0; add.style.left = X(m.length ? end(m[m.length - 1]) : 0) + 8 + 'px'; if (bed && add.parentNode !== bed) bed.append(add); }
  if (!fast) beats = timelineBeats(P);
  paint(); follow();
}
/** つなぎ目と切り替え。どの段にも付く */
function joints(P) {
  const alive = new Set(), put = (key, c, side, l, w, tr, n) => {
    let j = txs.get(key); if (!j) { j = h('button', { class: 'tx_', data: { a: c.id, side } }, h('i', { class: 'te l' }), h('span'), h('i', { class: 'te r' })); txs.set(key, j); }
    const bed = lanes.get(c.track)?.el; if (!bed) return; if (j.parentNode !== bed) bed.append(j); alive.add(key); j.dataset.a = c.id;
    j.classList.toggle('on', !!tr); j.classList.toggle('sel', S.joint === c.id && (S.jside || 'out') === side && S.jointOn); j.style.left = l + 'px'; j.style.width = w + 'px'; const s = j.querySelector('span'), nm = tr ? (c.type === 'audio' ? 'クロスフェード' : TRANS[tr.id]?.[0] || '切り替え') : ''; if (s.textContent !== nm) s.textContent = nm; j.setAttribute('aria-label', tr ? `切り替え：${nm}` : `${trackName(c.track, P)}のつなぎ目に切り替えを付ける`); j.classList.toggle('mini', !tr && Math.min(c.dur, n?.dur ?? 9) * S.pps < 40);
  };
  for (const t of P.tracks) {
    if (t.kind === 'audio') { for (const c of onTrack(t.id, P)) if (c.trans) { const n = nextOf(c, P), d = c.trans.dur; put(c.id + 'o', c, 'out', X(end(c) - (n ? d / 2 : d)), d * S.pps, c.trans, n); } continue; }
    const l = onTrack(t.id, P); l.forEach((c, i) => {
      const n = l[i + 1] && Math.abs(l[i + 1].start - end(c)) < 0.02 ? l[i + 1] : null;
      if (c.trans) put(c.id + 'o', c, 'out', X(end(c) - (n ? c.trans.dur / 2 : c.trans.dur)), c.trans.dur * S.pps, c.trans, n); else if (n && !(drag?.on)) put(c.id + 'o', c, 'out', X(end(c)) - 7, 14, null, n);
      if (c.tin) put(c.id + 'i', c, 'in', X(c.start), c.tin.dur * S.pps, c.tin, null);
    });
  }
  for (const [k, e] of txs) if (!alive.has(k)) { e.remove(); txs.delete(k); }
}
const mark = () => { for (const [id, e] of els) e.classList.toggle('sel', S.sel.includes(id)); for (const j of txs.values()) j.classList.toggle('sel', !!S.jointOn && S.joint === j.dataset.a && (S.jside || 'out') === j.dataset.side); paint(); };

const genCache = new Map();
/** 背景ジェネレーターのコマ見本 */
export function genSprite(gen, gp, ratio, n = 6, hh = 96) {
  const k = gen + JSON.stringify(gp || {}) + ratio.toFixed(2) + n; let s = genCache.get(k);
  if (!s && R) { const w = Math.max(24, Math.round(hh * ratio)), cv = mkCanvas(w * n, hh), g = cv.getContext('2d'); for (let i = 0; i < n; i++) { const rt = R.eng.gen(gen, w, hh, 0.6 + i * 0.9, gp), px = R.eng.read(rt); R.eng.free(rt); const im = g.createImageData(w, hh); im.data.set(px); g.putImageData(im, i * w, 0); } s = { cv, w, hh, n }; genCache.set(k, s); if (genCache.size > 60) genCache.delete(genCache.keys().next().value); }
  return s;
}
/** 音量・不透明度の線。値 → 上からの割合 */
export const band = (c) => (c.type === 'audio' ? { k: 'vol', max: 2, y: (v) => 1 - Math.sqrt(clamp(v, 0, 2) / 2), v: (y) => clamp(1 - y, 0, 1) ** 2 * 2 } : c.type === 'fx' || isV(c) || c.type === 'text' || c.type === 'shape' || c.type === 'gfx' || c.type === 'adjust' ? { k: 'op', max: 1, y: (v) => 1 - clamp(v, 0, 1), v: (y) => clamp(1 - y, 0, 1) } : null);
const bandBox = (c, H) => (c.type === 'audio' ? [4, H - 8] : [BAR + 3, H - BAR - 7]);
/** 画面に見えている範囲だけ、フィルムと波形を描く */
function paint() {
  const P = S.P; if (!P || P.kind === 'image' || !sc?.clientWidth) return;
  const x0 = sc.scrollLeft - 120, x1 = sc.scrollLeft + sc.clientWidth + 120, dpr = Math.min(2, devicePixelRatio || 1), LH = {}; for (const t of P.tracks) LH[t.id] = hOf(t);
  for (const c of P.clips) {
    const e = els.get(c.id); if (!e) continue;
    const L = X(c.start), W = c.dur * S.pps, a = clamp(x0 - L, 0, W), b = clamp(x1 - L, 0, W), cv = e.querySelector('canvas'), full = LH[c.track] || 40, H0 = full - 1, plainK = ['text', 'shape', 'gfx', 'fx', 'adjust'].includes(c.type), as = asset(c), bands = S.bands && full >= 36, sel = S.sel.includes(c.id);
    if (b - a < 1 || (plainK && !(bands && (sel || c.kf?.op)))) { cv.style.display = 'none'; continue; }
    const key = [a | 0, b | 0, S.pps.toFixed(2), H0, c.in, c.len, c.speed, c.rev, c.curve && JSON.stringify(c.curve), as?.thumbs?.done, !!as?.peaks, as?.ver, dpr, c.gen, c.gp && JSON.stringify(c.gp), c.vol, c.op, c.fi, c.fo, c.t0, bands, sel, c.kf?.vol && JSON.stringify(c.kf.vol), c.kf?.op && JSON.stringify(c.kf.op), document.documentElement.dataset.ui].join('|');
    if (cv.dataset.k === key) { cv.style.display = ''; continue; }
    cv.dataset.k = key; cv.style.display = ''; cv.style.left = a + 'px'; cv.style.width = b - a + 'px'; cv.style.height = H0 + 'px'; cv.width = Math.max(1, (b - a) * dpr); cv.height = H0 * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.translate(-a, 0);
    if (c.type === 'audio') { const hh = H0 - (full >= 30 ? 11 : 2); wave(g, c, as, a, b, hh, cssv('--wave'), H0 - hh); } else if (!plainK && full >= 30) {
      const top = BAR + 1, hh = H0 - top; g.imageSmoothingQuality = 'high'; let tw = 60, draw = null;
      if (c.type === 'video' && as?.thumbs) { const th = as.thumbs; tw = (hh * th.tw) / th.th; draw = (u, x) => { const i = clamp(Math.floor(srcTime(c, u) / th.step), 0, Math.max(0, th.done - 1)); if (th.done) g.drawImage(th.cv, (i % th.cols) * th.tw, Math.floor(i / th.cols) * th.th, th.tw, th.th, x, top, tw + 0.5, hh); }; } else if (c.type === 'image' && as?.cv) { as.mini ||= mini(as); tw = (hh * as.w) / as.h; draw = (u, x) => g.drawImage(as.mini, x, top, tw + 0.5, hh); } else if (c.type === 'gen') { const s = genSprite(c.gen, c.gp, P.w / P.h); if (s) { tw = (hh * s.w) / s.hh; draw = (u, x) => { const i = clamp(Math.round((u + (c.t0 || 0) - 0.6) / 0.9), 0, 99) % s.n; g.drawImage(s.cv, i * s.w, 0, s.w, s.hh, x, top, tw + 0.5, hh); }; } }
      if (draw) { tw = Math.max(14, tw); for (let i = Math.floor(a / tw); i * tw < b; i++) draw(Math.min(c.dur, (i * tw + tw / 2) / S.pps), i * tw); }
    }
    if (bands) bandLine(g, c, a, b, full, sel);
  }
  drawRuler(sc.scrollLeft, dpr);
}
function bandLine(g, c, a, b, full, sel) {
  const q = band(c); if (!q) return; const [t, hh] = bandBox(c, full), base = c[q.k] ?? 1, ks = c.kf?.[q.k]; if (!sel && !ks?.length && Math.abs(base - 1) < 0.004) { if (c.type !== 'audio') return; }
  const Y = (v) => t + q.y(v) * hh; g.strokeStyle = c.type === 'audio' ? '#ffd24a' : '#ffffffcc'; g.lineWidth = 1.2; g.beginPath();
  if (ks?.length) for (let x = a; x <= b; x += 3) g.lineTo(x, Y(kfVal(c, q.k, x / S.pps, base))); else { g.moveTo(a, Y(base)); g.lineTo(b, Y(base)); } g.stroke();
  for (const k of ks || []) { const x = k.t * S.pps, y = Y(k.v); if (x < a - 8 || x > b + 8) continue; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#fff'; g.strokeStyle = '#1b1b1b'; g.lineWidth = 1; g.fillRect(-3.4, -3.4, 6.8, 6.8); g.strokeRect(-3.4, -3.4, 6.8, 6.8); g.restore(); }
}
function mini(a) { const k = 96 / a.h, cv = mkCanvas(Math.max(8, a.w * k), 96), g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(a.cv, 0, 0, cv.width, 96); return cv; }
function wave(g, c, as, a, b, H0, col, y0 = 0) {
  const p = as?.peaks; if (!p) return; g.fillStyle = col; const v = c.vol ?? 1, ks = c.kf?.vol;
  for (let x = Math.floor(a / 2) * 2; x < b; x += 2) {
    const u = x / S.pps, t0 = srcTime(c, u), t1 = srcTime(c, (x + 2) / S.pps); let m = 0;
    for (let i = Math.floor(Math.min(t0, t1) * 100), e = Math.max(i + 1, Math.floor(Math.max(t0, t1) * 100)); i < e; i++) if (p[i] > m) m = p[i];
    let k = Math.min(1, m * (ks?.length ? kfVal(c, 'vol', u, v) : v) * 1.05); if (c.fi && u < c.fi) k *= u / c.fi; if (c.fo && u > c.dur - c.fo) k *= (c.dur - u) / c.fo;
    const hh = Math.max(1, k * (H0 - 2)); g.fillRect(x, y0 + (H0 - hh) / 2, 1.4, hh);
  }
}
const MARKC = { green: '--ok', red: '--pen', blue: '--sound', yellow: '--tape', pink: '--fx', white: '--ink' };
export const markColor = (m) => cssv(MARKC[m.c] || '--ok');
function drawRuler(sx, dpr) {
  const w = sc.clientWidth, H0 = 26; ruler.width = w * dpr; ruler.height = H0 * dpr; ruler.style.width = w + 'px';
  const g = ruler.getContext('2d'), v = cssv, P = S.P, F = P.fps; g.scale(dpr, dpr);
  const st = [1 / F, 2 / F, 5 / F, 10 / F, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((q) => q * S.pps >= 66) || 1200, sub = st <= 5.1 / F ? st : st / (st === 1 || st === 0.5 || st === 0.25 || st === 2 ? 4 : 5);
  if (P.io) { const a = X(P.io[0]) - sx, b = X(P.io[1]) - sx; g.fillStyle = v('--pen-soft'); g.fillRect(a, 0, b - a, H0); g.fillStyle = v('--pen'); g.fillRect(a, 0, b - a, 2.5); g.fillRect(a, 0, 2, H0); g.fillRect(b - 2, 0, 2, H0); }
  // レンダリング済み（緑）と、重い所（黄）
  for (const [a, b, c] of S.barsOf?.() || []) { g.fillStyle = v(c === 'ok' ? '--ok' : '--tape'); g.fillRect(X(a) - sx, H0 - 3, (b - a) * S.pps, 3); }
  g.fillStyle = v('--dim'); g.font = '500 10.5px "IBM Plex Sans JP",sans-serif'; g.textBaseline = 'middle'; const D = duration();
  for (let i = Math.max(0, Math.floor(Tm(sx) / sub)); ; i++) { const t = i * sub, x = X(t) - sx; if (x > w) break; const big = i % Math.round(st / sub) === 0; g.globalAlpha = big ? 1 : 0.42; g.fillRect(Math.round(x), big ? 16 : 20, 1, big ? 7 : 3); if (big) g.fillText(st < 1 ? tcf(t, F).slice(3) : `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`, x + 4, 10); }
  g.globalAlpha = 1; g.fillStyle = v('--pen');
  if (beats.length && beats.length < 900 && S.pps > 22) for (const t of beats) { const x = X(t) - sx; if (x > 0 && x < w && t <= D) { g.beginPath(); g.arc(x, 23, 1.3, 0, 7); g.fill(); } }
  for (const m of P.marks || []) { const x = X(m.t) - sx; if (x < -200 || x > w + 8) continue; g.fillStyle = markColor(m); if (m.d) { g.globalAlpha = 0.45; g.fillRect(x, 3, m.d * S.pps, 6); g.globalAlpha = 1; } g.beginPath(); g.moveTo(x - 4.5, 3); g.lineTo(x + 4.5, 3); g.lineTo(x + 4.5, 10); g.lineTo(x, 15); g.lineTo(x - 4.5, 10); g.fill(); }
}

// ---- 操作 ----
/** 近くの切れ目・拍・再生位置に吸い付く */
export function snapT(t, skip) {
  $('#snapline').style.display = 'none'; const P = S.P; if (!S.snap) return frame(t, P);
  const r = 9 / S.pps, cand = [0, S.t, ...(P.marks || []).map((m) => m.t), ...(P.io || [])], no = skip?.has ? skip : new Set(skip ? [skip] : []);
  for (const c of P.clips) if (!no.has(c.id) && !c.id.includes('~')) cand.push(c.start, end(c));
  let best = null, bd = r;
  for (const x of cand) if (Math.abs(x - t) < bd) { bd = Math.abs(x - t); best = x; }
  if (best === null) for (const x of beats) if (Math.abs(x - t) < bd * 0.8) { bd = Math.abs(x - t); best = x; }
  if (best === null) return frame(t, P);
  if (drag && drag.sn !== best) { drag.sn = best; navigator.vibrate?.(6); }
  Object.assign($('#snapline').style, { display: 'block', left: X(best) + 'px' }); return best;
}
const timeAt = (e) => Math.max(0, Tm(e.clientX - sc.getBoundingClientRect().left + sc.scrollLeft));
const laneAt = (x, y) => document.elementsFromPoint(x, y).find((q) => q.classList?.contains('lane'))?.dataset.track;
function down(e) {
  if (e.button > 0 || e.target.closest('#tl-add,.head,#corner')) return;
  const tx = e.target.closest('.tx_'), hit = e.target.closest('.clip'), hd = e.target.closest('.hd'), touch = e.pointerType !== 'mouse', id = hit?.dataset.id, el = id && els.get(id), tool = S.vtool || 'sel', onRuler = !!e.target.closest('#rulerbox'), base = { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, pid: e.pointerId, touch, t: timeAt(e), sx: sc.scrollLeft, sy: sc.scrollTop, shift: e.shiftKey, alt: e.altKey };
  S.touching = touch; const P = S.P, snap0 = () => { drag.base = JSON.stringify(P.clips); drag.tr = JSON.stringify(P.tracks); frozen = Object.fromEntries(P.tracks.map((t) => [t.id, hOf(t)])); };
  if (onRuler) { const mk = (P.marks || []).find((m) => Math.abs(X(m.t) - sc.scrollLeft - (e.clientX - sc.getBoundingClientRect().left)) < (touch ? 11 : 6)); if (center && touch && !mk) { drag = { ...base, type: 'bg' }; bind(); return; } emit('pause'); drag = { ...base, type: mk && !touch ? 'mark' : 'scrub', m: mk, on: true }; if (drag.type === 'scrub') emit('scrub', clamp(timeAt(e), 0, Math.max(duration(), 0.01))); inner.setPointerCapture(e.pointerId); bind(); return; }
  if (tool === 'hand' && !center) { drag = { ...base, type: 'pan', on: true }; inner.setPointerCapture(e.pointerId); bind(); return; }
  if (tool === 'zoom') { drag = { ...base, type: 'zoomtap' }; bind(); return; }
  if (tool === 'text' || (tool === 'razor' && el)) { drag = { ...base, type: 'tap', tool, id }; bind(); return; }
  if (tx) { // つなぎ目：切り替えの長さ、またはつなぎ目そのもの
    const c = get(tx.dataset.a), side = tx.dataset.side, te = e.target.closest('.te'), n = side === 'out' ? nextOf(c) : null; if (track(c.track)?.lock) return;
    drag = { ...base, type: 'joint', a: c.id, b: n?.id, side, id: c.id, el: tx }; snap0(); if (te && tx.classList.contains('on')) { drag.te = te.classList.contains('l') ? 'l' : 'r'; drag.type = 'txlen'; start(); emit('pause'); } else if (tool === 'roll' && n && !touch) { drag.type = 'roll'; start(); emit('pause'); } bind(); return;
  }
  if (!el) { drag = { ...base, type: 'bg' }; if (!touch) { drag.type = 'box'; drag.keep = e.shiftKey ? [...S.sel] : []; } else if (tool !== 'fwd') drag.timer = setTimeout(() => { if (drag && !drag.moved && drag.type === 'bg') { drag.type = 'box'; drag.keep = []; drag.on = true; navigator.vibrate?.(12); try { inner.setPointerCapture(drag.pid); } catch { /* 離れた後 */ } } }, 420); bind(); return; }
  const c = get(id);
  if (track(c.track)?.lock) { drag = { ...base, type: 'locked' }; bind(); return; }
  drag = { ...base, id, el, type: hd ? (hd.classList.contains('l') ? 'l' : 'r') : 'move', t0: c.start, sel: S.sel.includes(id) }; snap0();
  if (tool === 'fwd') { const t = c.start, l = P.clips.filter((q) => q.start >= t - 0.01 && !track(q.track, P)?.lock && (!e.shiftKey || q.track === c.track)); select([...l.map((q) => q.id).filter((q) => q !== id), id]); drag.type = 'move'; drag.sel = true; if (!touch) { bind(); return; } bind(); return; }
  if ((tool === 'slip' && (c.type === 'video' || c.type === 'audio')) || tool === 'slide') { drag.type = tool; if (!S.sel.includes(id)) select(id); emit('pause'); start(); bind(); return; }
  if (tool === 'pen' || (!touch && !hd && S.bands && nearBand(c, e))) { if (penDown(c, e)) { bind(); return; } }
  if (tool === 'rate' && hd && (c.type === 'video' || c.type === 'audio')) drag.rate = true;
  if (tool === 'ripple') drag.ripple = true; if (tool === 'roll' && hd) { const n = hd.classList.contains('r') ? nextOf(c) : null, p = hd.classList.contains('l') ? P.clips.find((q) => q.track === c.track && Math.abs(end(q) - c.start) < 0.02 && q !== c) : null; if (n || p) { drag.type = 'roll'; drag.a = (p || c).id; drag.b = (n || c).id; } }
  if (hd) { e.preventDefault(); if (!S.sel.includes(id)) select(id); emit('pause'); start(); } else if (touch) drag.timer = setTimeout(() => { if (drag && !drag.moved && !drag.on) { if (!S.sel.includes(id)) select(id); navigator.vibrate?.(12); drag.long = true; start(); } }, 330);
  bind();
}
const localY = (c, e) => e.clientY - (els.get(c.id)?.getBoundingClientRect().top ?? 0);
function nearBand(c, e) { const q = band(c), H = hOf(track(c.track)); if (!q || H < 36 || !S.sel.includes(c.id)) return false; const [t, hh] = bandBox(c, H), u = Tm(e.clientX - sc.getBoundingClientRect().left + sc.scrollLeft) - c.start, y = t + q.y(kfVal(c, q.k, u, c[q.k] ?? 1)) * hh; return Math.abs(localY(c, e) - y) < 5; }
/** ペン：線を押すとキーフレームが増え、引くと値が変わる */
function penDown(c, e) {
  const q = band(c), H = hOf(track(c.track)); if (!q || H < 32) return false; const [t, hh] = bandBox(c, H), u = clamp(frame(Tm(e.clientX - sc.getBoundingClientRect().left + sc.scrollLeft) - c.start), 0, c.dur), ks = c.kf?.[q.k] || [], near = ks.find((k) => Math.abs(k.t - u) * S.pps < 9);
  if (!S.sel.includes(c.id)) select(c.id); emit('pause'); Object.assign(drag, { type: 'band', q, top: t, hh, id: c.id, el: els.get(c.id), kt: near?.t ?? null, free: S.vtool !== 'pen' && !near && !e.ctrlKey && !e.metaKey }); if (near && e.altKey) { edit('キーフレームを消す', () => { const x = get(c.id); x.kf[q.k] = x.kf[q.k].filter((k) => k !== x.kf[q.k].find((z) => z.t === near.t)); if (!x.kf[q.k].length) delete x.kf[q.k]; }); drag = null; return true; }
  if (!near && !drag.free) { const x = get(c.id); setKf(x, q.k, u, kfVal(x, q.k, u, x[q.k] ?? 1), 'lin'); drag.kt = +u.toFixed(3); drag.base = JSON.stringify(S.P.clips); live(); }
  start(); drag.moved = true; return true;
}
function start() { drag.on = true; try { inner.setPointerCapture(drag.pid); } catch { /* 離れた後 */ } inner.classList.add('dragging'); }
function bind() { addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancelDrag); }
function unbind() { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancelDrag); $('#snapline').style.display = 'none'; inner.classList.remove('dragging'); clearInterval(drag?.auto); clearTimeout(drag?.timer); $('#mbox')?.remove(); frozen = null; S.dragging = false; }
function move(e) {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.cx = e.clientX; drag.cy = e.clientY; drag.ctrl = e.ctrlKey || e.metaKey; drag.alt = e.altKey;
  if (!drag.moved && Math.hypot(dx, dy) > 5) {
    drag.moved = true; clearTimeout(drag.timer);
    if (drag.type === 'move' && !drag.on) { if (!drag.touch) { if (!S.sel.includes(drag.id)) select(drag.id); emit('pause'); start(); } else if (drag.sel && Math.abs(dx) > Math.abs(dy) * 0.8) { emit('pause'); start(); } }
    if (drag.type === 'joint' && drag.b && (!drag.touch || S.vtool === 'roll') && Math.abs(dx) > Math.abs(dy)) { drag.type = 'roll'; emit('pause'); start(); }
    if (drag.type === 'box') { drag.on = true; try { inner.setPointerCapture(drag.pid); } catch { /* 離れた後 */ } }
  }
  if (!drag.on) return;
  if (drag.type === 'pan') { sc.scrollLeft = drag.sx - dx; sc.scrollTop = drag.sy - dy; return; }
  if (drag.type === 'scrub') { emit('scrub', clamp(timeAt(e), 0, Math.max(duration(), 0.01))); return; }
  if (drag.type === 'mark') { drag.m.t = Math.max(0, snapT(timeAt(e))); drag.moved = true; paint(); return; }
  if (drag.type === 'box') return boxSel();
  apply();
  if (['slip', 'band', 'txlen'].includes(drag.type)) return;
  const r = sc.getBoundingClientRect(), z = 30, v = e.clientX > r.right - z ? 1 : e.clientX < r.left + (center ? 0 : pad) + 8 ? -1 : 0, vy = drag.type === 'move' ? (e.clientY > r.bottom - 14 ? 1 : e.clientY < r.top + 34 ? -1 : 0) : 0;
  if (v !== drag.v || vy !== drag.vy) { drag.v = v; drag.vy = vy; clearInterval(drag.auto); if ((v && !center) || vy) drag.auto = setInterval(() => { if (!center) sc.scrollLeft += v * 6; sc.scrollTop += vy * 4; if (drag?.on) apply(); }, 16); }
}
function boxSel() {
  let b = $('#mbox'); if (!b) { b = h('div', { id: 'mbox' }); inner.append(b); } const r = inner.getBoundingClientRect(), ax = drag.x + drag.sx - sc.scrollLeft, ay = drag.y + drag.sy - sc.scrollTop, x0 = Math.min(ax, drag.cx), x1 = Math.max(ax, drag.cx), y0 = Math.min(ay, drag.cy), y1 = Math.max(ay, drag.cy); b.style.cssText = `left:${x0 - r.left}px;top:${y0 - r.top}px;width:${x1 - x0}px;height:${y1 - y0}px`;
  const ids = []; for (const [id, e] of els) { const q = e.getBoundingClientRect(); if (q.right > x0 && q.left < x1 && q.bottom > y0 && q.top < y1 && !track(get(id)?.track)?.lock) ids.push(id); } drag.found = [...drag.keep, ...ids]; for (const [id, e] of els) e.classList.toggle('sel', drag.found.includes(id));
}
const say = (t) => { if (drag.el) drag.el.dataset.d = t; };
function apply() {
  const P = S.P, dt = (drag.cx - drag.x + sc.scrollLeft - drag.sx) / S.pps, F = P.fps; S.dragging = true;
  P.clips = JSON.parse(drag.base); P.tracks = JSON.parse(drag.tr); let c = get(drag.id); if (!c) return; const own = new Set([c.id, ...partners(c).map((x) => x.id)]);
  const sgn = (d) => `${d < 0 ? '−' : '+'}${tcf(Math.abs(d), F).slice(3)}`;
  if (drag.type === 'slip') {
    const a = asset(c), sp = c.curve ? c.len / c.dur : c.speed || 1, i0 = c.in; c.in = clamp(c.in - ((drag.cx - drag.x) / S.pps) * sp * (c.rev ? -1 : 1), 0, Math.max(0, (a?.dur ?? c.in + c.len) - c.len)); for (const p of partners(c)) p.in = clamp(p.in + c.in - i0, 0, Math.max(0, (asset(p)?.dur ?? 1e9) - p.len));
    Peek.t = S.t >= c.start && S.t < end(c) ? null : c.start + 0.001; say(`${tcf(c.in, F).slice(3)} から`); drag.label = 'スリップ'; drag.moved = true;
  } else if (drag.type === 'slide') { const d = slide(c, snapT(c.start + dt, own) - c.start); say(sgn(d)); drag.label = 'スライド'; drag.moved = true; } else if (drag.type === 'roll') { const t = roll(get(drag.a), get(drag.b), snapT(end(get(drag.a)) + dt, new Set([drag.a, drag.b]))); Peek.t = t; say(tcf(t, F).slice(3)); drag.label = 'ローリング'; } else if (drag.type === 'txlen') {
    const q = drag.side === 'in' ? c.tin : c.trans, n = drag.b && get(drag.b); let d = drag.side === 'in' ? (drag.te === 'r' ? q.dur + dt : q.dur) : n ? q.dur + (drag.te === 'r' ? dt : -dt) * 2 : drag.te === 'l' ? q.dur - dt : q.dur; q.dur = clamp(frame(d), 2 / F, Math.min(c.dur, n?.dur ?? 1e9) * 0.98); say(`${q.dur.toFixed(2)}秒`); drag.label = '切り替えの長さ';
  } else if (drag.type === 'band') {
    const q = drag.q, y = clamp((localY(c, { clientY: drag.cy }) - drag.top) / drag.hh, 0, 1); let v = q.v(y); if (Math.abs(v - 1) < 0.04) v = 1; v = Math.round(v * 100) / 100;
    if (drag.free) { if (c.kf?.[q.k]?.length) { const v0 = kfVal(c, q.k, clamp(drag.t - c.start, 0, c.dur), 1), k = q.k === 'vol' ? v / Math.max(0.01, v0) : null; for (const z of c.kf[q.k]) z.v = clamp(k === null ? z.v + v - v0 : z.v * k, 0, q.max); } else c[q.k] = v; } else { const l = c.kf[q.k], k = l.find((z) => Math.abs(z.t - drag.kt) < 0.002); if (k) { const i = l.indexOf(k); k.v = v; k.t = clamp(frame(drag.kt + dt), (l[i - 1]?.t ?? -1 / F) + 1 / F, (l[i + 1]?.t ?? c.dur + 1 / F) - 1 / F); } }
    say(q.k === 'vol' ? `${(20 * Math.log10(Math.max(v, 0.001))).toFixed(1)}dB` : `${Math.round(v * 100)}%`); drag.label = q.k === 'vol' ? '音量の線' : '不透明度の線';
  } else if (drag.rate) {
    const l = drag.type === 'l', d0 = c.dur, a = l ? snapT(c.start + dt, own) : 0, b = l ? 0 : snapT(end(c) + dt, own), d = Math.max(2 / F, l ? end(c) - a : b - c.start), sp = clamp(c.len / d, 0.1, 16), e0 = end(c); setSpeed(c, sp); if (l) { c.start = e0 - c.dur; for (const p of partners(c)) p.start = e0 - p.dur; } say(`${Math.round(sp * 100)}%`); drag.label = 'レート調整'; void d0;
  } else if (drag.type === 'l' || drag.type === 'r') {
    const s0 = c.start, e0 = end(c), edge = drag.type === 'l' ? s0 : e0, t = snapT(edge + dt, own); let d;
    if (drag.ripple || drag.ctrl) { d = trimRipple(c, drag.type, t); drag.label = 'リップル'; } else if (S.magnet && c.track === 'main') { const lay = mains(P).map((m) => ({ id: m.id, start: m.start, dur: m.dur, in: m.in || 0, speed: m.speed || 1, lead: 0 })); let e = 0; mains(P).forEach((m, i) => { lay[i].lead = Math.max(0, m.start - e); e = end(m); }); trim(c, drag.type, t); reflow(P, lay); c = get(drag.id); d = c.dur - (e0 - s0); } else { trimFree(c, drag.type, t); d = drag.type === 'l' ? c.start - s0 : end(c) - e0; }
    Peek.t = drag.type === 'l' ? c.start + 0.001 : Math.max(c.start, end(c) - 1 / F); say(`${sgn(d)}　${c.dur.toFixed(2)}秒`);
  } else {
    // 移動。つながった音や、選んだ仲間も一緒に動く
    const ids = (drag.ids ||= withLinks(S.sel.includes(c.id) ? S.sel : [c.id])), all = new Set(ids), A = c.type === 'audio', L = A ? aTracks(P) : vTracks(P), over = laneAt(clamp(drag.cx, sc.getBoundingClientRect().left + pad + 2, sc.getBoundingClientRect().right - 4), drag.cy), i0 = L.findIndex((t) => t.id === c.track); let i1 = L.findIndex((t) => t.id === over);
    if (i1 < 0) { const top = lanes.get(L[L.length - 1].id)?.el.getBoundingClientRect(); i1 = over ? i0 : top && (A ? drag.cy > top.bottom : drag.cy < top.top) && drag.cy > sc.getBoundingClientRect().top + 26 ? L.length : i0; }
    if (S.magnet && c.track === 'main' && ids.every((i) => i === c.id || get(i).link === c.link) && i1 === i0) { const tm = Tm(drag.cx - sc.getBoundingClientRect().left + sc.scrollLeft), rest = mains(P).filter((m) => m.id !== c.id); let i = 0, acc = 0; for (const m of rest) { if (tm > acc + m.dur / 2) i++; acc += m.dur; } const lay = mains(P).map((m) => ({ id: m.id, start: m.start, dur: m.dur, in: m.in || 0, speed: m.speed || 1, lead: 0 })); reorder(c.id, i); reflow(P, lay); drag.label = '並べ替え'; live(); return; }
    if (drag.alt && !drag.touch) { for (const i of ids) { const q = clone(get(i)); q.id = i + '~c'; if (q.link) q.link += 'c'; P.clips.push(q); } drag.label = '複製して移動'; } else drag.label = '移動';
    const s = drag.t0 + dt, a = snapT(s, all), b = snapT(s + c.dur, all) - c.dur, best = S.snap && Math.abs(b - s) < Math.abs(a - s) && Math.abs(b - s) > 1e-7 ? b : Math.abs(a - s) > 1e-7 || !S.snap ? a : b; if (S.snap && best === a) snapT(s, all);
    const d = moveClips(ids, best - drag.t0, A ? 0 : i1 - i0, A ? i1 - i0 : 0, drag.ctrl); say(`${sgn(d)}${drag.ctrl ? '　挿入' : ''}`);
  }
  live();
}
function up(e) {
  const d = drag; if (!d) return; unbind(); drag = null; S.touching = false; Peek.t = null;
  if (d.type === 'pan') return;
  if (d.type === 'mark') { if (d.moved) { S.P.marks.sort((a, b) => a.t - b.t); commit('マーカーを移動'); } else emit('markopen', d.m); return; }
  if (d.type === 'zoomtap') { if (!d.moved) zoomAt(e.clientX, e.altKey || d.alt || (d.touch && performance.now() - 0 < 0) ? 1 / 1.8 : 1.8); return; }
  if (d.type === 'tap') { if (!d.moved) emit('tltool', { tool: d.tool, id: d.id, t: d.tool === 'razor' ? snapT(d.t, null) : d.t, all: d.shift, track: laneAt(d.x, d.y) }); $('#snapline').style.display = 'none'; return; }
  if (d.type === 'locked') { if (!d.moved) toast('この段はロックされています'); return; }
  if (d.type === 'joint') { if (!d.moved) { S.joint = d.a; S.jside = d.side; S.jointOn = true; select([]); emit('panel', 'trans'); mark(); } return; }
  if (d.type === 'box') { if (d.found) { S.jointOn = false; select([...new Set(d.found)]); } else { S.jointOn = false; select([]); const tr = laneAt(d.x, d.y), g = tr && gapAt(tr, d.t); if (g) { S.gap = g; emit('gap', g); } } return; }
  if (d.on && d.type !== 'scrub') {
    d.el?.removeAttribute('data-d'); if (d.moved && d.base) { if (d.type === 'move' && S.magnet === false && S.P.clips.some((c) => c.id.endsWith('~c'))) S.sel = S.sel.map((x) => x); drop(d.label || { l: '始まりを調整', r: '終わりを調整' }[d.type] || '移動'); } else { S.dragging = false; emit('live'); if (d.long && d.id) emit('clipmenu', { x: e.clientX, y: e.clientY, id: d.id }); }
    emit('select'); emit('frame'); return;
  }
  if (!d.moved) { S.jointOn = false; if (d.id) { if (e.shiftKey || S.multi) select(S.sel.includes(d.id) ? S.sel.filter((x) => !withLinks([d.id]).includes(x)) : [...S.sel, d.id]); else if (e.altKey) { S.sel = [d.id]; S.gap = null; emit('select'); } else select(S.sel.includes(d.id) && d.touch && !d.shift ? [] : d.id); } else if (d.type === 'bg') { select([]); const tr = laneAt(d.x, d.y), g = tr && gapAt(tr, d.t); if (g) { S.gap = g; emit('gap', g); } else if (!center) emit('scrub', clamp(d.t, 0, Math.max(duration(), 0.01))); } }
}
export function cancelDrag() { if (!drag) return; const d = drag; unbind(); drag = null; S.touching = false; Peek.t = null; d.el?.removeAttribute?.('data-d'); if (d.on && d.base) { S.P.clips = JSON.parse(d.base); S.P.tracks = JSON.parse(d.tr); live(); emit('frame'); emit('select'); } }
/** 段のメニューから呼ぶもの */
export const Lane = {
  add: (id) => edit('段を追加', (P) => { const t = track(id, P); if (t?.kind === 'audio' || id === 'a') { const n = { id: 'a' + Math.random().toString(36).slice(2, 8), kind: 'audio' }, i = P.tracks.indexOf(t); if (i < 0) P.tracks.push(n); else P.tracks.splice(i + 1, 0, n); } else addTrack('overlay', Math.max(0, vTracks(P).indexOf(t))); }),
  del: (id) => { let ok; edit('段を削除', () => { ok = delTrack(id); }); return ok; },
  clean: () => edit('空の段を削除', (P) => { const u = new Set(P.clips.map((c) => c.track)); let a = 0; P.tracks = P.tracks.filter((t) => t.kind === 'main' || u.has(t.id) || (t.kind === 'audio' && !u.size && !a++)); if (!aTracks(P).length) P.tracks.push({ id: 'a1', kind: 'audio' }); }),
  size: (k) => edit('段の高さ', (P) => { for (const t of P.tracks) if (k === null) delete t.h; else t.h = t.kind === 'audio' ? Math.round(k * 0.84) : k; }),
};
export { clone, toast, clipAt, Hist, ico };
