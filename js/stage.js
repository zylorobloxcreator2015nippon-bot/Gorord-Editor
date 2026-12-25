// プレビュー上の操作：選ぶ、動かす、拡大、回す、切り抜く、マスクを動かす
import { $, S, h, clamp, emit, on, num, round, toast } from './util.js';
import { commit, edit, end, get, getProp, hold, insert, isMedia, live, mk, select, selected, setProp } from './project.js';
import { tracePath } from './text.js';

let R, view, stage, ov, box, g;
const guides = [];
export const Stage = { mode: 'select', data: null, tools: {}, vw: 1, vh: 1, k: 1, over: null };
export const V = () => ({ w: Stage.vw, h: Stage.vh });

export function initStage(renderer) {
  R = renderer; view = $('#view'); stage = $('#stage'); ov = $('#ov'); box = $('#sbox'); g = ov.getContext('2d');
  for (const k of ['tl', 'tr', 'bl', 'br', 'rot']) box.append(h('i', { data: { h: k } }));
  for (let i = 0; i < 2; i++) { const e = h('div', { class: 'guide', hidden: true }); stage.append(e); guides.push(e); }
  stage.addEventListener('pointerdown', down); stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => { if (S.mode !== 'image') return; e.preventDefault(); zoomView(e.ctrlKey || e.metaKey || !e.shiftKey ? Math.exp(-e.deltaY * 0.0016) : 1, e.clientX, e.clientY); }, { passive: false });
  stage.addEventListener('dblclick', (e) => { const c = hit(e); if (c?.type === 'text' || c?.type === 'gfx') { select(c.id); emit('panel', c.type === 'gfx' ? 'gfxedit' : 'textedit'); } });
  new ResizeObserver(() => layout()).observe(stage);
  on('select', drawBox);
}
/** 画面に合わせてキャンバスの大きさを決める */
export function layout() {
  const P = S.P; if (!P) return;
  const w = stage.clientWidth, hh = stage.clientHeight, m = S.mode === 'image' ? 26 : S.simple ? 8 : 4, k = Math.min((w - m * 2) / P.w, (hh - m * 2) / P.h) * (S.mode === 'image' ? S.view.z : 1);
  if (k <= 0) return;
  Object.assign(Stage, { vw: P.w * k, vh: P.h * k, k });
  view.style.width = Stage.vw + 'px'; view.style.height = Stage.vh + 'px';
  const x = S.mode === 'image' ? S.view.x : 0, y = S.mode === 'image' ? S.view.y : 0;
  view.style.transform = `translate(${-Stage.vw / 2 + x}px,${-Stage.vh / 2 + y}px)`;
  view.classList.toggle('alpha', P.kind === 'image' && P.bg === 'none');
  // 再生の画質。自動のときは、コマ落ちしないように細かさを下げる
  const dpr = Math.min(2, devicePixelRatio || 1), cap = S.mode === 'image' ? 2200 : matchMedia('(min-width:1000px)').matches ? 1280 : 960, auto = S.mode === 'image' || !S.res || S.res === 'auto', q = auto ? Math.min(1, (cap * (S.quality || 1)) / Math.max(Stage.vw * dpr, Stage.vh * dpr)) : 1;
  const cw = Math.min(auto ? P.w : Math.round(P.w * S.res), Math.max(16, Math.round(Stage.vw * dpr * q))), ch = Math.max(16, Math.round((cw * P.h) / P.w));
  if (!S.exporting && (R.cv.width !== cw || R.cv.height !== ch)) { R.cv.width = cw; R.cv.height = ch; }
  const od = Math.min(dpr, 1600 / Math.max(Stage.vw, Stage.vh)); ov.width = Math.round(Stage.vw * od); ov.height = Math.round(Stage.vh * od); Stage.od = od;
  emit('frame'); emit('view'); drawOverlay();
}
export function zoomView(k, cx, cy) {
  const r = stage.getBoundingClientRect(), px = cx - r.left - r.width / 2 - S.view.x, py = cy - r.top - r.height / 2 - S.view.y, z = clamp(S.view.z * k, 0.2, 16), q = z / S.view.z;
  S.view = { z, x: S.view.x + px * (1 - q), y: S.view.y + py * (1 - q) }; if (z <= 1.001 && k < 1) S.view = { z, x: S.view.x * 0.8, y: S.view.y * 0.8 };
  layout();
}
export const resetView = () => { S.view = { z: 1, x: 0, y: 0 }; layout(); };
/** 画面座標 → 作品の座標（0〜1） */
export function toDoc(e) { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
const inside = (pts, x, y) => { let c = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
export function hit(e) {
  const [u, v] = toDoc(e), x = u * R.cv.width, y = v * R.cv.height, P = S.P, cur = selected();
  if (cur) { const b = R.boxes.get(cur.id); if (b && inside(b.pts, x, y)) return cur; }
  const ids = [...R.boxes.keys()].reverse();
  for (const id of ids) { const c = get(id, P); if (c && !c.lock && inside(R.boxes.get(id).pts, x, y)) return c; }
  return null;
}
export function setMode(m, data) { Stage.mode = m; Stage.data = data || null; Stage.over = null; stage.style.cursor = m === 'pick' ? 'crosshair' : ''; Stage.tools[m]?.enter?.(data); drawBox(); drawOverlay(); emit('frame'); }

// ---- ポインター ----
const pts = new Map();
let d = null;
function down(e) {
  if (e.target.closest('button')) return;
  emit('stagedown');
  pts.set(e.pointerId, e);
  try { stage.setPointerCapture(e.pointerId); } catch { /* 離れた後 */ }
  if (pts.size === 2) return pinchStart();
  if (pts.size > 2) return;
  const T = Stage.tools[Stage.mode]; if (S.mode === 'video' && S.vtool === 'text' && !S.simple && Stage.mode === 'select') { emit('stagetext', toDoc(e)); return; }
  if (S.mode === 'image' && (S.tool === 'hand' || e.button === 1 || S.space)) { d = { pan: 1, x: e.clientX, y: e.clientY, v: { ...S.view } }; return; }
  if (T) { d = { tool: T }; T.down?.(e, toDoc(e)); return; }
  const hd = e.target.closest('#sbox i')?.dataset.h, c = hd ? selected() : hit(e);
  if (!c) { d = { empty: 1, x: e.clientX, y: e.clientY, v: { ...S.view } }; return; }
  emit('pause');
  if (!S.sel.includes(c.id)) select(c.id);
  const b = R.boxes.get(c.id), r = view.getBoundingClientRect();
  d = { c, hd, x: e.clientX, y: e.clientY, p: snap0(c), b, cx: r.left + (b.cx / R.cv.width) * r.width, cy: r.top + (b.cy / R.cv.height) * r.height, moved: false };
}
const snap0 = (c) => ({ x: getProp(c, 'x'), y: getProp(c, 'y'), scale: getProp(c, 'scale'), rot: getProp(c, 'rot') });
function pinchStart() {
  const [a, b] = [...pts.values()], c = selected(), dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), ang = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX), mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
  if (d?.tool) d.tool.cancel?.();
  // 画像モード：小さなレイヤーを選んでいるときはその大きさを、それ以外は画面の拡大率を変える
  const bx = c && R.boxes.get(c.id), small = bx && (bx.w < R.cv.width * 0.97 || bx.h < R.cv.height * 0.97);
  if (S.mode === 'image' && (Stage.mode !== 'select' || S.tool !== 'move' || !small)) { d = { zoom: 1, dist, mx, my }; return; }
  if (c && R.boxes.has(c.id) && Stage.mode === 'select') { d = { pinch: 1, c, p: snap0(c), dist, ang, mx, my }; } else if (Stage.tools[Stage.mode]?.pinch) d = { tpinch: Stage.tools[Stage.mode], dist, ang, mx, my, s: Stage.tools[Stage.mode].pinch('start') };
}
function move(e) {
  if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') Stage.tools[Stage.mode]?.hover?.(e, toDoc(e)); return; }
  pts.set(e.pointerId, e);
  if (!d) return;
  if (d.pan || (d.empty && S.mode === 'image' && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 && S.view.z > 1.01)) { d.moved = true; S.view = { ...d.v, x: d.v.x + e.clientX - d.x, y: d.v.y + e.clientY - d.y }; layout(); return; }
  if (d.zoom || d.pinch || d.tpinch) {
    if (pts.size < 2) return;
    const [a, b] = [...pts.values()], dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), ang = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX), mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
    if (d.zoom) { S.view.x += mx - d.mx; S.view.y += my - d.my; const k = dist / d.dist; d.dist = dist; d.mx = mx; d.my = my; zoomView(k, mx, my); return; }
    const k = dist / d.dist; let r = ((ang - d.ang) * 180) / Math.PI;
    if (d.tpinch) { d.tpinch.pinch('move', d.s, k, r); return; }
    r = d.p.rot + r; const q = Math.round(r / 90) * 90; if (Math.abs(r - q) < 4) r = q;
    setProp(d.c, 'scale', clamp(round(d.p.scale * k, 4), 0.02, 20)); setProp(d.c, 'rot', round(r, 1)); setProp(d.c, 'x', d.p.x + (mx - d.mx) / Stage.vw); setProp(d.c, 'y', d.p.y + (my - d.my) / Stage.vh); live(); d.moved = true; return;
  }
  if (d.tool) { const L = e.getCoalescedEvents?.() || []; if (d.tool.many && L.length > 1) for (const q of L) d.tool.move?.(q, toDoc(q)); else d.tool.move?.(e, toDoc(e)); return; }
  if (!d.c) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (!d.moved && Math.hypot(dx, dy) < 5) return;
  d.moved = true;
  if (d.hd === 'rot') { let a = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI - 90; const q = Math.round(a / 45) * 45; if (Math.abs(a - q) < 4) a = q; setProp(d.c, 'rot', round(((a + 540) % 360) - 180, 1)); } else if (d.hd) { const k = Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / Math.max(4, Math.hypot(d.x - d.cx, d.y - d.cy)); setProp(d.c, 'scale', clamp(round(d.p.scale * k, 4), 0.02, 20)); } else {
    let x = d.p.x + dx / Stage.vw, y = d.p.y + dy / Stage.vh;
    [x, y] = magnet(x, y, d); setProp(d.c, 'x', round(x, 4)); setProp(d.c, 'y', round(y, 4));
  }
  live();
}
/** 中央と端に吸い付かせて、線を出す */
function magnet(x, y, d) {
  const tx = 7 / Stage.vw, ty = 7 / Stage.vh, w = d.b.w / R.cv.width / 2, hh = d.b.h / R.cv.height / 2; let gx = null, gy = null;
  if (S.snap) {
    for (const [v, at] of [[0, 0.5], [-0.5 + w, 0], [0.5 - w, 1]]) if (Math.abs(x - v) < tx) { x = v; gx = at; break; }
    for (const [v, at] of [[0, 0.5], [-0.5 + hh, 0], [0.5 - hh, 1]]) if (Math.abs(y - v) < ty) { y = v; gy = at; break; }
  }
  const r = view.getBoundingClientRect(), s = stage.getBoundingClientRect();
  guides[0].hidden = gx === null; guides[1].hidden = gy === null;
  if (gx !== null) guides[0].style.cssText = `left:${r.left - s.left + gx * r.width - 0.5}px;top:${r.top - s.top}px;width:1px;height:${r.height}px`;
  if (gy !== null) guides[1].style.cssText = `top:${r.top - s.top + gy * r.height - 0.5}px;left:${r.left - s.left}px;height:1px;width:${r.width}px`;
  return [x, y];
}
function up(e) {
  pts.delete(e.pointerId); if (!d) return;
  const q = d;
  if (q.tool) { d = null; q.tool.up?.(e, toDoc(e)); return; }
  if (pts.size && (q.pinch || q.zoom || q.tpinch)) return;
  d = null; guides.forEach((x) => { x.hidden = true; });
  if (q.tpinch) { commit('マスク'); return; }
  if (q.moved && (q.c || q.pinch)) commit(q.hd === 'rot' ? '回転' : q.hd || q.pinch ? '大きさ' : '位置'); else if (q.empty && !q.moved) { select([]); emit('stagetap'); }
}

/** 選択枠を今の位置に合わせる */
export function drawBox() {
  const c = selected(), b = c && R.boxes.get(c.id), on_ = b && Stage.mode === 'select' && !S.playing && !S.exporting && !['fx', 'adjust', 'audio'].includes(c.type) && (S.mode === 'image' ? S.tool === 'move' : S.t >= c.start - 0.02 && S.t <= end(c) + 0.02);
  box.hidden = !on_; if (!on_) return;
  const kx = Stage.vw / R.cv.width, ky = Stage.vh / R.cv.height, w = b.w * kx, hh = b.h * ky;
  box.style.width = w + 'px'; box.style.height = hh + 'px'; box.style.transform = `translate(${b.cx * kx - w / 2}px,${b.cy * ky - hh / 2}px) rotate(${b.rot}deg)`;
  box.classList.toggle('lite', c.track === 'main' && isMedia(c) && S.mode === 'video' && Math.abs(num(c.scale, 1) - 1) < 0.001 && !c.x && !c.y && !c.rot);
}
export function drawOverlay() {
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, ov.width, ov.height); g.scale(Stage.od || 1, Stage.od || 1);
  Stage.tools[Stage.mode]?.draw?.(g, Stage.vw, Stage.vh);
  Stage.over?.(g, Stage.vw, Stage.vh); Stage.extra?.(g, Stage.vw, Stage.vh);
}

// ---- 切り抜き ----
const hds = [['l', 't'], ['r', 't'], ['l', 'b'], ['r', 'b'], ['l'], ['r'], ['t'], ['b']];
Stage.tools.crop = {
  enter(D) { D.r = { l: 0, t: 0, r: 0, b: 0, ...D.c.crop }; this.D = D; },
  rect() { const D = this.D, a = D.sw / D.sh, W = Stage.vw, H = Stage.vh, f = Math.min(W / a, H), w = f * a; return { x: (W - w) / 2, y: (H - f) / 2, w, h: f }; },
  down(e, [u, v]) {
    const q = this.rect(), r = this.D.r, x = (u * Stage.vw - q.x) / q.w, y = (v * Stage.vh - q.y) / q.h; let best = null, bd = 40;
    for (const k of hds) { const hx = k.includes('l') ? r.l : k.includes('r') ? 1 - r.r : (r.l + 1 - r.r) / 2, hy = k.includes('t') ? r.t : k.includes('b') ? 1 - r.b : (r.t + 1 - r.b) / 2, z = Math.hypot((hx - x) * q.w, (hy - y) * q.h); if (z < bd) { bd = z; best = k; } }
    this.q = { k: best, x, y, o: { ...r } };
  },
  move(e, [u, v]) {
    const q = this.rect(), D = this.D, p = this.q; if (!p) return; const dx = (u * Stage.vw - q.x) / q.w - p.x, dy = (v * Stage.vh - q.y) / q.h - p.y, r = { ...p.o }, m = 0.04;
    if (!p.k) { const w = 1 - r.l - r.r, hh = 1 - r.t - r.b; r.l = clamp(r.l + dx, 0, 1 - w); r.r = 1 - w - r.l; r.t = clamp(r.t + dy, 0, 1 - hh); r.b = 1 - hh - r.t; } else {
      if (p.k.includes('l')) r.l = clamp(r.l + dx, 0, 1 - r.r - m); if (p.k.includes('r')) r.r = clamp(r.r - dx, 0, 1 - r.l - m);
      if (p.k.includes('t')) r.t = clamp(r.t + dy, 0, 1 - r.b - m); if (p.k.includes('b')) r.b = clamp(r.b - dy, 0, 1 - r.t - m);
      if (D.ratio) { const a = D.sw / D.sh; let w = 1 - r.l - r.r, hh = (w * a) / D.ratio; if (p.k.length === 1 && (p.k[0] === 't' || p.k[0] === 'b')) { hh = 1 - r.t - r.b; w = (hh * D.ratio) / a; } if (hh > 1) { hh = 1; w = D.ratio / a; } if (w > 1) { w = 1; hh = a / D.ratio; } if (p.k.includes('l')) r.l = clamp(1 - r.r - w, 0, 1 - w); else r.r = clamp(1 - r.l - w, 0, 1 - w); if (p.k.includes('t')) r.t = clamp(1 - r.b - hh, 0, 1 - hh); else r.b = clamp(1 - r.t - hh, 0, 1 - hh); r.l = 1 - r.r - w; r.t = 1 - r.b - hh; }
    }
    D.r = r; drawOverlay();
  },
  up() { this.q = null; },
  setRatio(v) { const D = this.D; D.ratio = v; if (v) { const a = D.sw / D.sh; let w = 1, hh = a / v; if (hh > 1) { hh = 1; w = v / a; } D.r = { l: (1 - w) / 2, r: (1 - w) / 2, t: (1 - hh) / 2, b: (1 - hh) / 2 }; } drawOverlay(); },
  draw(g2) {
    const q = this.rect(), r = this.D.r, x = q.x + r.l * q.w, y = q.y + r.t * q.h, w = (1 - r.l - r.r) * q.w, hh = (1 - r.t - r.b) * q.h;
    g2.fillStyle = 'rgba(0,0,0,.6)'; g2.beginPath(); g2.rect(0, 0, Stage.vw, Stage.vh); g2.rect(x, y, w, hh); g2.fill('evenodd');
    g2.strokeStyle = 'rgba(255,255,255,.4)'; g2.lineWidth = 1; g2.beginPath(); for (const k of [1 / 3, 2 / 3]) { g2.moveTo(x + w * k, y); g2.lineTo(x + w * k, y + hh); g2.moveTo(x, y + hh * k); g2.lineTo(x + w, y + hh * k); } g2.stroke();
    g2.strokeStyle = '#fff'; g2.lineWidth = 1.5; g2.strokeRect(x, y, w, hh); g2.lineWidth = 4; g2.beginPath(); const c = Math.min(20, w / 3, hh / 3);
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + hh, 1, -1], [x + w, y + hh, -1, -1]]) { g2.moveTo(cx + sx * c, cy); g2.lineTo(cx, cy); g2.lineTo(cx, cy + sy * c); } g2.stroke();
  },
};
// ---- マスクの形 ----
Stage.tools.mask = {
  enter(D) { this.D = D; },
  geo() { const c = this.D.c, b = R.boxes.get(c.id), W = Stage.vw, H = Stage.vh, whole = c.type === 'fx' || c.type === 'adjust'; if (!b && !whole) return null; const k = W / R.cv.width, pre = this.D.pre || 'm.', m = (q) => getProp(c, pre + q); return { cx: whole ? W / 2 : b.cx * k, cy: whole ? H / 2 : b.cy * k, w: whole ? W : b.w * k, h: whole ? H : b.h * k, rot: whole ? 0 : (b.rot * Math.PI) / 180, m }; },
  local(u, v) { const q = this.geo(); if (!q) return null; const x = u * Stage.vw - q.cx, y = v * Stage.vh - q.cy, c = Math.cos(-q.rot), s = Math.sin(-q.rot); return { q, x: (x * c - y * s) / q.w, y: (x * s + y * c) / q.h }; },
  down(e, [u, v]) {
    const p = this.local(u, v); if (!p) return; const { q } = p, mx = q.m('x'), my = q.m('y'), rr = (q.m('rot') * Math.PI) / 180, w = q.m('w') || 0.6, hh = q.m('h') || 0.6, X = (p.x - mx) * q.w, Y = (p.y - my) * q.h, lx = X * Math.cos(rr) + Y * Math.sin(rr), ly = -X * Math.sin(rr) + Y * Math.cos(rr);
    const near = (a, b) => Math.hypot(lx - a, ly - b) < 26;
    this.s = { p, o: { x: mx, y: my, w, h: hh, rot: q.m('rot') }, k: near((w * q.w) / 2, 0) ? 'w' : near(0, (hh * q.h) / 2) ? 'h' : near((w * q.w) / 2, (hh * q.h) / 2) ? 'wh' : near(0, (-hh * q.h) / 2 - 28) ? 'rot' : 'move' };
  },
  move(e, [u, v]) {
    const s = this.s, n = this.local(u, v), c = this.D.c; if (!s || !n) return; const { q } = n, pre = this.D.pre || 'm.', set = (k, x) => setProp(c, pre + k, round(x, 4)), rr = (s.o.rot * Math.PI) / 180;
    if (s.k === 'move') { set('x', s.o.x + n.x - s.p.x); set('y', s.o.y + n.y - s.p.y); } else { const X = (n.x - s.o.x) * q.w, Y = (n.y - s.o.y) * q.h, lx = X * Math.cos(rr) + Y * Math.sin(rr), ly = -X * Math.sin(rr) + Y * Math.cos(rr); if (s.k.includes('w')) set('w', clamp((Math.abs(lx) * 2) / q.w, 0.02, 4)); if (s.k.includes('h') && s.k !== 'rot') set('h', clamp((Math.abs(ly) * 2) / q.h, 0.02, 4)); if (s.k === 'rot') { let a = (Math.atan2(Y, X) * 180) / Math.PI + 90; if (Math.abs(a - Math.round(a / 45) * 45) < 4) a = Math.round(a / 45) * 45; set('rot', a); } }
    live(); drawOverlay();
  },
  up() { if (this.s) commit('マスク'); this.s = null; },
  pinch(ph, s, k, r) { const c = this.D.c, p = this.D.pre || 'm.'; if (ph === 'start') return { w: getProp(c, p + 'w') || 0.6, h: getProp(c, p + 'h') || 0.6, rot: getProp(c, p + 'rot') || 0 }; setProp(c, p + 'w', s.w * k); setProp(c, p + 'h', s.h * k); setProp(c, p + 'rot', s.rot + r); live(); drawOverlay(); },
  draw(g2) {
    const q = this.geo(), mk_ = this.D.mask ? this.D.mask() : this.D.c.mask; if (!q || !mk_) return; const w = q.m('w') || 0.6, hh = q.m('h') || 0.6, t = mk_.type;
    g2.save(); g2.translate(q.cx, q.cy); g2.rotate(q.rot); g2.translate(q.m('x') * q.w, q.m('y') * q.h); g2.rotate((q.m('rot') * Math.PI) / 180);
    const W = (w * q.w) / 2, H = (hh * q.h) / 2; g2.setLineDash([6, 5]); g2.lineWidth = 1.6; g2.strokeStyle = '#fff'; g2.shadowColor = '#000'; g2.shadowBlur = 3; g2.beginPath();
    if (t === 'linear') { g2.moveTo(-3000, 0); g2.lineTo(3000, 0); } else if (t === 'mirror') { g2.moveTo(-3000, -H); g2.lineTo(3000, -H); g2.moveTo(-3000, H); g2.lineTo(3000, H); } else if (t === 'circle') g2.ellipse(0, 0, W, H, 0, 0, 7); else if (t === 'path') tracePath(g2, getProp(this.D.c, 'm.pts') || mk_.pts, true, (x) => (x - 0.5) * W * 2, (y) => (y - 0.5) * H * 2); else g2.rect(-W, -H, W * 2, H * 2); g2.stroke(); g2.setLineDash([]);
    g2.fillStyle = '#fff'; for (const [x, y] of t === 'linear' ? [[0, -H - 28]] : t === 'mirror' ? [[0, H], [0, -H - 28]] : [[W, 0], [0, H], [W, H], [0, -H - 28]]) { g2.beginPath(); g2.arc(x, y, 7, 0, 7); g2.fill(); } g2.fillStyle = '#ff5a38'; g2.beginPath(); g2.arc(0, 0, 5, 0, 7); g2.fill(); g2.restore();
  },
};
// ---- スポイト ----
Stage.tools.pick = {
  enter(D) { this.D = D; }, down(e, p) { this.go(p); }, move(e, p) { this.go(p); }, hover() {},
  go([u, v]) { const c = R.sample(clamp(u, 0, 1), clamp(v, 0, 1), this.D.bypass); this.p = [u, v, c]; this.D.live?.(c); drawOverlay(); },
  up() { const D = this.D, c = this.p?.[2]; this.p = null; setMode(D.back || 'select', D.backData); D.done?.(c); },
  draw(g2) { if (!this.p) return; const [u, v, c] = this.p, x = u * Stage.vw, y = v * Stage.vh - 46; g2.beginPath(); g2.arc(x, y, 24, 0, 7); g2.fillStyle = c; g2.fill(); g2.lineWidth = 3; g2.strokeStyle = '#fff'; g2.stroke(); g2.beginPath(); g2.arc(x, y + 46, 4, 0, 7); g2.lineWidth = 2; g2.stroke(); },
};

// ---- ペン：マスクの形や、線の図形を描く ----
Stage.tools.pen = {
  enter() { const c = selected(); this.c = c && !['audio', 'fx'].includes(c.type) ? c.id : null; const m = this.c && get(this.c).mask; this.pts = m?.type === 'path' ? m.pts : c?.shape?.id === 'path' ? c.shape.pts : null; this.edit = !!this.pts; this.draft = this.edit ? null : []; this.k = null; if (this.edit) hintPen('点を引くと形が変わります。点を2回押すと消えます'); else hintPen(this.c ? '画面を押して、残したい所を囲みます。最初の点に戻ると閉じます' : '画面を押して線を描きます。最初の点に戻ると閉じ、2回押すと終わります'); },
  /** 今編集している形の枠（表示座標） */
  frame() { const c = get(this.c); if (!c) return { cx: Stage.vw / 2, cy: Stage.vh / 2, w: Stage.vw, h: Stage.vh, rot: 0 }; if (this.edit && c.shape?.id === 'path') { const b = R.boxes.get(c.id), k = Stage.vw / R.cv.width; return b && { cx: b.cx * k, cy: b.cy * k, w: b.w * k, h: b.h * k, rot: (b.rot * Math.PI) / 180 }; } const g0 = Stage.tools.mask.geo.call({ D: { c } }); return g0; },
  toLocal([u, v]) { const f = this.frame(); if (!f) return [0, 0]; const x = u * Stage.vw - f.cx, y = v * Stage.vh - f.cy, c = Math.cos(-f.rot), s = Math.sin(-f.rot); return [(x * c - y * s) / f.w + 0.5, (x * s + y * c) / f.h + 0.5]; },
  toView(x, y) { const f = this.frame(); if (!f) return [0, 0]; const a = (x - 0.5) * f.w, b = (y - 0.5) * f.h, c = Math.cos(f.rot), s = Math.sin(f.rot); return [f.cx + a * c - b * s, f.cy + a * s + b * c]; },
  list() { return this.edit ? (get(this.c)?.mask?.type === 'path' ? get(this.c).mask.pts : get(this.c)?.shape?.pts) : this.draft; },
  near([u, v]) { const l = this.list() || [], x = u * Stage.vw, y = v * Stage.vh; let best = null, bd = 20; l.forEach((q, i) => { const put = (a, b, part) => { const [px, py] = this.toView(a, b), d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { i, part }; } }; put(q[0], q[1], 'p'); if (q.length > 4 && this.edit) { put(q[0] + q[2], q[1] + q[3], 'i'); put(q[0] + q[4], q[1] + q[5], 'o'); } }); return best; },
  down(e, p) {
    const l = this.list(), n = this.near(p), now = performance.now(), dbl = this.last && now - this.last < 340 && Math.hypot(p[0] - this.lp[0], p[1] - this.lp[1]) * Stage.vw < 16; this.last = now; this.lp = p;
    if (this.edit) { if (dbl && n?.part === 'p' && l.length > 3) { l.splice(n.i, 1); live(); commit('点を消す'); drawOverlay(); return; } this.k = n; return; }
    if (n?.part === 'p' && n.i === 0 && l.length > 2) { this.finish(true); return; } if (dbl && l.length > 1) { this.finish(false); return; }
    const [x, y] = this.toLocal(p); l.push([round(x, 4), round(y, 4)]); this.k = { i: l.length - 1, part: 'new' }; drawOverlay();
  },
  move(e, p) { if (!this.k) return; const l = this.list(), q = l[this.k.i], [x, y] = this.toLocal(p); if (!q) return; if (this.k.part === 'new') { const dx = x - q[0], dy = y - q[1]; if (Math.hypot(dx * Stage.vw, dy * Stage.vh) > 8) { q.length = 2; q.push(-round(dx, 4), -round(dy, 4), round(dx, 4), round(dy, 4)); } } else if (this.k.part === 'p') { q[0] = round(x, 4); q[1] = round(y, 4); } else { const i = this.k.part === 'i' ? 2 : 4, o = 6 - i, dx = x - q[0], dy = y - q[1]; q[i] = round(dx, 4); q[i + 1] = round(dy, 4); if (!e.altKey) { const L = Math.hypot(q[o], q[o + 1]), D = Math.hypot(dx, dy) || 1; q[o] = round((-dx / D) * L, 4); q[o + 1] = round((-dy / D) * L, 4); } } if (this.edit) live(); drawOverlay(); },
  up() { if (this.k && this.edit) commit('マスクの形'); this.k = null; },
  finish(closed) {
    const pts = this.draft; this.draft = []; if (pts.length < 2) return; const c = get(this.c);
    if (c) { if (pts.length < 3) return toast('3つ以上の点で囲んでください'); edit('ペンのマスク', () => { hold(); const q = get(c.id), m = { type: 'path', pts, x: 0, y: 0, w: 1, h: 1, rot: 0, feather: 0.02 }; if (q.mask?.type) (q.masks ||= []).push({ ...m, mode: 'add' }); else q.mask = m; }); } else {
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = Math.max(0.01, x1 - x0), hh = Math.max(0.01, y1 - y0), P = S.P, m = Math.min(P.w, P.h); edit('線を描く', () => { hold(); const n = insert(mk('shape', { start: P.kind === 'image' ? 0 : S.t, dur: 3, x: (x0 + x1) / 2 - 0.5, y: (y0 + y1) / 2 - 0.5, shape: { id: 'path', closed, pts: pts.map((q) => [(q[0] - x0) / w, (q[1] - y0) / hh, ...(q.length > 4 ? [q[2] / w, q[3] / hh, q[4] / w, q[5] / hh] : [])]), w: (w * P.w) / m, h: (hh * P.h) / m, sw: closed ? 0 : 0.012, c1: S.penc || '#ff6040', c2: '#ffffff' } })); S.sel = [n.id]; });
    } emit('select'); this.enter(); drawOverlay(); emit('pendone');
  },
  hover(e, p) { this.hp = p; if (this.draft?.length) drawOverlay(); },
  draw(g2) {
    const l = this.list(); if (!l?.length) return; g2.lineWidth = 1.6; g2.strokeStyle = '#ff6040'; g2.beginPath(); const f = this.frame(); if (!f) return; const V_ = (q) => this.toView(q[0], q[1]); g2.moveTo(...V_(l[0])); const n = l.length, cl = this.edit; for (let i = 1; i <= (cl ? n : n - 1); i++) { const a = l[i - 1], b = l[i % n]; g2.bezierCurveTo(...(a.length > 4 ? this.toView(a[0] + a[4], a[1] + a[5]) : V_(a)), ...(b.length > 4 ? this.toView(b[0] + b[2], b[1] + b[3]) : V_(b)), ...V_(b)); } if (!cl && this.hp) g2.lineTo(this.hp[0] * Stage.vw, this.hp[1] * Stage.vh); g2.stroke();
    l.forEach((q, i) => { const [x, y] = V_(q); if (q.length > 4 && (this.edit || i === n - 1)) for (const k of [2, 4]) { const [a, b] = this.toView(q[0] + q[k], q[1] + q[k + 1]); g2.strokeStyle = '#ffffff99'; g2.lineWidth = 1; g2.beginPath(); g2.moveTo(x, y); g2.lineTo(a, b); g2.stroke(); g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(a, b, 3.5, 0, 7); g2.fill(); } g2.fillStyle = i ? '#fff' : '#ff6040'; g2.strokeStyle = '#111'; g2.lineWidth = 1; g2.fillRect(x - 4, y - 4, 8, 8); g2.strokeRect(x - 4, y - 4, 8, 8); });
  },
};
const hintPen = (t) => { const e = $('#hint'); if (!e) return; e.hidden = false; e.textContent = t; clearTimeout(hintPen.t); hintPen.t = setTimeout(() => { if (e.textContent === t) e.hidden = true; }, 5200); };
/** 文字ツールで画面を押したとき、押した所に文字を置く */
on('stagedown', () => {});
