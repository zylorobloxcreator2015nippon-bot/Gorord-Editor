// 画像モード：レイヤー、選択範囲、ブラシ、消しゴム、不要物の消去、スタンプ、部分補正
import { $, S, h, ico, icon, clamp, clone, emit, on, toast, uid, round, mkCanvas, dialog } from './util.js';
import { asset, commit, edit, get, insert, isMedia, live, mk, newProject, resetHistory, select, selected } from './project.js';
import { Stage, drawOverlay, layout, resetView, setMode, toDoc } from './stage.js';
import { canvasAsset } from './media.js';
import { eraseObject } from './inpaint.js';
import { subjectMask, maskCanvas } from './cut.js';
import { SHAPES, plain, shapeSample, textSample } from './text.js';
import { addShape, addText, textClip } from './actions.js';
import { renderStill } from './export.js';
import { genSprite } from './timeline.js';
import { btn, chips, slider, pct0, colors, note, toggle, cards } from './ui.js';
import { FX, GEN } from './shaders.js';

let R, sel = null, ants = null, antT = 0, busy = false;
export const B = { size: 60, hard: 0.6, op: 1, color: '#e8402a', tol: 0.14, contig: true, op2: 'new', restore: false, shape: 'rect' };
export const TOOLS = [['move', '移動', 'mouse-pointer-2'], ['select', '選択', 'square-dashed'], ['crop', '切り抜き', 'crop'], ['brush', 'ブラシ', 'brush'], ['erase', '消しゴム', 'eraser'], ['heal', '不要物を消す', 'bandage'], ['clone', 'スタンプ', 'stamp'], ['local', '部分補正', 'contrast'], ['text', '文字', 'type'], ['shape', '図形', 'shapes'], ['fill', '塗り', 'paint-bucket'], ['hand', '手のひら', 'hand']];
const doc = () => S.P;
export const hasSel = () => !!sel;

// ---- 開く・新規 ----
export function openImageDoc(a) {
  const k = Math.min(1, 4096 / Math.max(a.w, a.h)), P = newProject('image', Math.round(a.w * k), Math.round(a.h * k));
  P.name = a.name; P.clips = [mk('image', { asset: a.id, name: a.name, track: 'layers', dur: 1e6 })];
  setDoc(P);
}
export function setDoc(P) { S.docs.image = P; S.P = P; S.sel = P.clips.length ? [P.clips[P.clips.length - 1].id] : []; sel = null; ants = null; resetHistory(); S.view = { z: 1, x: 0, y: 0 }; emit('doc'); emit('change', {}); emit('select'); }
export async function newDialog() {
  const list = [['1080×1080', 1080, 1080, '投稿'], ['1080×1350', 1080, 1350, '縦投稿'], ['1080×1920', 1080, 1920, 'ストーリー'], ['1280×720', 1280, 720, 'サムネイル'], ['1920×1080', 1920, 1080, 'ワイド'], ['1500×500', 1500, 500, 'ヘッダー'], ['2480×3508', 2480, 3508, 'A4 印刷'], ['1181×1748', 1181, 1748, 'はがき']]; let pick = list[0];
  const body = cards(list.map((x) => [x[0], `${x[3]}`, h('span', { class: 'th' }, h('i', { style: `display:block;border:2.5px solid currentColor;border-radius:3px;width:${(x[1] / Math.max(x[1], x[2])) * 40}px;height:${(x[2] / Math.max(x[1], x[2])) * 40}px` }))]), { get: () => pick[0], pick: (v) => { pick = list.find((x) => x[0] === v); } });
  if (!(await dialog({ title: '新しい画像', body, ok: '作る' }))) return false;
  const P = newProject('image', pick[1], pick[2]); P.bg = '#ffffff'; P.name = pick[3]; setDoc(P); return true;
}
/** 今の動画の画面を、画像モードで開く */
export async function frameToImage() { const P = S.P, r = await renderStill(R, S.t, P.w, P.h), a = canvasAsset(r.canvas, P.name + ' のコマ'); return a; }
export async function flatten() { const P = doc(), r = await renderStill(R, 0, P.w, P.h); return canvasAsset(r.canvas, P.name); }

// ---- 座標 ----
/** レイヤーの素材px（幅 mw, 高さ mh とみなす） → 作品px の行列 */
export function layerMatrix(c, mw, mh) {
  const b = R.boxes.get(c.id), P = doc(); if (!b) return new DOMMatrix([P.w / mw, 0, 0, P.h / mh, 0, 0]);
  const k = P.w / R.cv.width, p = b.pts.map(([x, y]) => [x * k, y * k]); let cr = c.crop ? [c.crop.l, c.crop.t, 1 - c.crop.r, 1 - c.crop.b] : [0, 0, 1, 1];
  if (c.flipH) cr = [cr[2], cr[1], cr[0], cr[3]]; if (c.flipV) cr = [cr[0], cr[3], cr[2], cr[1]];
  const ux = 1 / ((cr[2] - cr[0]) * mw), uy = 1 / ((cr[3] - cr[1]) * mh), ex = [(p[1][0] - p[0][0]) * ux, (p[1][1] - p[0][1]) * ux], ey = [(p[3][0] - p[0][0]) * uy, (p[3][1] - p[0][1]) * uy];
  return new DOMMatrix([ex[0], ex[1], ey[0], ey[1], p[0][0] - ex[0] * cr[0] * mw - ey[0] * cr[1] * mh, p[0][1] - ex[1] * cr[0] * mw - ey[1] * cr[1] * mh]);
}
const maskDims = (c) => { const a = asset(c), P = doc(), b = R.boxes.get(c.id), w = c.type === 'adjust' || c.type === 'fx' ? P.w : a?.w || b?.sw || P.w, hh = c.type === 'adjust' || c.type === 'fx' ? P.h : a?.h || b?.sh || P.h, k = Math.min(1, 1600 / Math.max(w, hh)); return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(hh * k))]; };
/** レイヤーマスクを編集できる状態で用意する（履歴のため毎回コピーを作る） */
function maskFor(c, base = '#ffffff') {
  const old = c.maskImg && S.assets.get(c.maskImg), [w, hh] = old ? [old.w, old.h] : maskDims(c), cv = mkCanvas(w, hh), g = cv.getContext('2d');
  if (old) g.drawImage(old.cv, 0, 0); else { g.fillStyle = base; g.fillRect(0, 0, w, hh); }
  const a = canvasAsset(cv, 'マスク', { hidden: true }); c.maskImg = a.id; return a;
}

// ---- 選択範囲 ----
const SK = () => Math.min(1, 1400 / Math.max(doc().w, doc().h));
function mkSel() { const k = SK(), cv = mkCanvas(doc().w * k, doc().h * k); return { cv, k, g: cv.getContext('2d', { willReadFrequently: true }) }; }
/** draw(g) で白く塗った形を、今の設定（新規・足す・引く）で選択範囲に合わせる */
function combine(draw, op = B.op2) {
  const n = mkSel(); n.g.fillStyle = '#fff'; draw(n.g, n.k);
  if (sel && op !== 'new') { const m = mkSel(); m.g.drawImage(sel.cv, 0, 0); m.g.globalCompositeOperation = op === 'sub' ? 'destination-out' : 'source-over'; m.g.drawImage(n.cv, 0, 0); sel = m; } else sel = n;
  outline(); emit('sel');
}
function outline() {
  ants = null; if (!sel) { drawOverlay(); return; }
  const q = Math.min(1, 520 / Math.max(sel.cv.width, sel.cv.height)), w = Math.max(2, Math.round(sel.cv.width * q)), hh = Math.max(2, Math.round(sel.cv.height * q)), t = mkCanvas(w, hh), g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(sel.cv, 0, 0, w, hh);
  const d = g.getImageData(0, 0, w, hh).data, at = (x, y) => x >= 0 && y >= 0 && x < w && y < hh && d[(y * w + x) * 4 + 3] > 127, p = new Path2D(); let n = 0;
  for (let y = 0; y <= hh; y++) { let s = -1; for (let x = 0; x <= w; x++) { const e = x < w && at(x, y) !== at(x, y - 1); if (e && s < 0) s = x; if (!e && s >= 0) { p.moveTo(s, y); p.lineTo(x, y); s = -1; n++; } } }
  for (let x = 0; x <= w; x++) { let s = -1; for (let y = 0; y <= hh; y++) { const e = y < hh && at(x, y) !== at(x - 1, y); if (e && s < 0) s = y; if (!e && s >= 0) { p.moveTo(x, s); p.lineTo(x, y); s = -1; n++; } } }
  if (!n) { sel = null; toast('選択範囲が空になりました'); } else ants = { p, w, h: hh };
  drawOverlay();
}
export function drawAnts(g, W) { if (!ants || !sel) return; g.save(); const k = W / ants.w; g.scale(k, k); g.lineWidth = 1.5 / k; g.strokeStyle = '#fff'; g.stroke(ants.p); g.setLineDash([5 / k, 5 / k]); g.lineDashOffset = -antT / k; g.strokeStyle = '#000'; g.stroke(ants.p); g.restore(); }
setInterval(() => { if (S.mode === 'image' && ants && !document.hidden) { antT = (antT + 1.4) % 10; drawOverlay(); } }, 130);
export const Sel = {
  none() { sel = null; ants = null; drawOverlay(); emit('sel'); },
  all() { combine((g) => g.fillRect(0, 0, g.canvas.width, g.canvas.height), 'new'); },
  invert() { if (!sel) return this.all(); const n = mkSel(); n.g.fillStyle = '#fff'; n.g.fillRect(0, 0, n.cv.width, n.cv.height); n.g.globalCompositeOperation = 'destination-out'; n.g.drawImage(sel.cv, 0, 0); sel = n; outline(); emit('sel'); },
  /** 半径 r px だけぼかす。grow は広げる（＋）縮める（−） */
  soften(r, grow = 0) { if (!sel) return; const { width: w, height: hh } = sel.cv, im = sel.g.getImageData(0, 0, w, hh), a = new Float32Array(w * hh); for (let i = 0; i < a.length; i++) a[i] = im.data[i * 4 + 3] / 255; const rr = Math.max(1, Math.round((r || Math.abs(grow)) * sel.k)); let b = box(box(a, w, hh, rr), w, hh, rr); if (grow) { const th = grow > 0 ? 0.12 : 0.88; for (let i = 0; i < b.length; i++) b[i] = clamp((b[i] - th) / 0.08 + 0.5, 0, 1); } for (let i = 0; i < b.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = b[i] * 255; } sel.g.putImageData(im, 0, 0); outline(); },
  async subject(model = 'subject') {
    if (busy) return; busy = true; hint('主役を探しています。初回は少し時間がかかります');
    try { const f = R.probe(1024, true), cv = mkCanvas(f.w, f.h); cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.px.buffer), f.w, f.h), 0, 0); const m = await subjectMask(cv, model); fromMask(m); } catch (e) { console.error(e); toast('主役を見つけられませんでした'); } finally { busy = false; hint(); }
  },
  wand(u, v) {
    const k = SK(), w = Math.round(doc().w * k), hh = Math.round(doc().h * k), f = R.probe(Math.max(w, hh), true), d = f.px, W = f.w, H = f.h, x0 = clamp(Math.floor(u * W), 0, W - 1), y0 = clamp(Math.floor(v * H), 0, H - 1), p0 = (y0 * W + x0) * 4, r = d[p0], g = d[p0 + 1], b = d[p0 + 2], al = d[p0 + 3], t = B.tol * 442, out = new Uint8Array(W * H);
    const same = (i) => { i *= 4; return Math.abs(d[i + 3] - al) < 60 && Math.sqrt((d[i] - r) ** 2 + (d[i + 1] - g) ** 2 + (d[i + 2] - b) ** 2) <= t; };
    if (B.contig) { const st = [y0 * W + x0]; out[st[0]] = 255; while (st.length) { const i = st.pop(), x = i % W; if (x > 0 && !out[i - 1] && same(i - 1)) { out[i - 1] = 255; st.push(i - 1); } if (x < W - 1 && !out[i + 1] && same(i + 1)) { out[i + 1] = 255; st.push(i + 1); } if (i >= W && !out[i - W] && same(i - W)) { out[i - W] = 255; st.push(i - W); } if (i < W * (H - 1) && !out[i + W] && same(i + W)) { out[i + W] = 255; st.push(i + W); } } } else for (let i = 0; i < W * H; i++) if (same(i)) out[i] = 255;
    const a = Float32Array.from(out, (x) => x / 255), s = box(a, W, H, 1); fromMask({ data: Uint8ClampedArray.from(s, (x) => clamp((x - 0.2) * 1.7, 0, 1) * 255), w: W, h: H }, B.op2);
  },
};
function fromMask(m, op = 'new') { const t = mkCanvas(m.w, m.h), im = new ImageData(m.w, m.h); for (let i = 0; i < m.data.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = m.data[i]; } t.getContext('2d').putImageData(im, 0, 0); combine((g) => { g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, g.canvas.width, g.canvas.height); }, op); }
function box(s, w, h2, r) { const t = new Float32Array(s.length), o = new Float32Array(s.length), k = 1 / (2 * r + 1); for (let y = 0; y < h2; y++) { let v = 0; const b = y * w; for (let x = -r; x <= r; x++) v += s[b + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { t[b + x] = v * k; v += s[b + Math.min(w - 1, x + r + 1)] - s[b + Math.max(0, x - r)]; } } for (let x = 0; x < w; x++) { let v = 0; for (let y = -r; y <= r; y++) v += t[clamp(y, 0, h2 - 1) * w + x]; for (let y = 0; y < h2; y++) { o[y * w + x] = v * k; v += t[Math.min(h2 - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } } return o; }
/** 選択範囲をレイヤーのマスクにする。keep=false なら選択した所を隠す */
function applySel(c, keep = true) {
  const a = maskFor(c), g = a.cv.getContext('2d'), M = layerMatrix(c, a.w, a.h).inverse(), t = mkCanvas(a.w, a.h), q = t.getContext('2d');
  q.setTransform(M); q.imageSmoothingQuality = 'high'; q.drawImage(sel.cv, 0, 0, doc().w, doc().h); q.setTransform(1, 0, 0, 1, 0, 0);
  // 黒地に白で範囲を描き、今のマスクに掛け合わせる
  const m = mkCanvas(a.w, a.h), z = m.getContext('2d'); z.fillStyle = keep ? '#000' : '#fff'; z.fillRect(0, 0, a.w, a.h); if (!keep) { q.globalCompositeOperation = 'source-in'; q.fillStyle = '#000'; q.fillRect(0, 0, a.w, a.h); } z.drawImage(t, 0, 0);
  g.globalCompositeOperation = 'multiply'; g.drawImage(m, 0, 0); a.ver++;
}
const cur = () => { const c = selected(); return c && !c.lock ? c : null; };
const needSel = () => { if (!sel) toast('先に範囲を選んでください'); return !!sel; };
export const Act = {
  mask() { const c = cur(); if (!c || !needSel()) return; edit('選択範囲を残す', () => applySel(get(c.id))); Sel.none(); },
  del() { const c = cur(); if (!c) return; if (!sel) { edit('レイヤーを削除', (P) => { P.clips = P.clips.filter((x) => x.id !== c.id); }); return; } edit('選択範囲を消す', () => applySel(get(c.id), false)); },
  copy() { const c = cur(); if (!c) return; edit('コピーしてレイヤーに', (P) => { const b = clone(c); b.id = uid('i'); b.name = (c.name || 'レイヤー') + ' のコピー'; P.clips.splice(P.clips.findIndex((x) => x.id === c.id) + 1, 0, b); if (sel) { R.boxes.set(b.id, R.boxes.get(c.id)); applySel(b); } S.sel = [b.id]; }); if (sel) Sel.none(); },
  fill(color = B.color) { edit('塗りつぶし', () => { const c = insert(mk('gen', { gen: 'solid', gp: { c1: color }, name: '塗り' })); S.sel = [c.id]; if (sel) { const P = doc(); R.boxes.set(c.id, { pts: [[0, 0], [R.cv.width, 0], [R.cv.width, R.cv.height], [0, R.cv.height]], sw: P.w, sh: P.h }); applySel(c); } }); },
  adjust(g = {}) { return edit('調整レイヤー', () => { const c = insert(mk('adjust', { name: '色調整', grade: g })); S.sel = [c.id]; if (sel) { const a = maskFor(c, '#000000'), q = a.cv.getContext('2d'); q.drawImage(sel.cv, 0, 0, a.w, a.h); a.ver++; } return c; }); },
  fxLayer(id) { edit(`効果「${FX[id][0]}」`, () => { const c = insert(mk('fx', { name: FX[id][0], fx: [{ id, a: FX[id][3] }] })); S.sel = [c.id]; if (sel) { const a = maskFor(c, '#000000'); a.cv.getContext('2d').drawImage(sel.cv, 0, 0, a.w, a.h); a.ver++; } }); },
  async removeBg(c = cur(), model = 'subject') { if (!c || !isMedia(c) || !asset(c)?.cv) return toast('写真のレイヤーを選んでください'); if (busy) return; busy = true; hint('背景を取り除いています。初回は少し時間がかかります'); try { const m = await subjectMask(asset(c).cv, model), a = canvasAsset(maskCanvas(m), 'マスク', { hidden: true }); edit('背景を削除', (P) => { const q = get(c.id); q.maskImg = a.id; q.maskInv = false; if (P.clips.length === 1) P.bg = 'none'; }); emit('resize'); return true; } catch (e) { console.error(e); toast('背景を見分けられませんでした'); } finally { busy = false; hint(); } },
  async heal(mask) { const c = healTarget(); if (!c) return toast('写真のレイヤーを選んでください'); busy = true; hint('まわりの模様で埋めています'); await new Promise((r) => setTimeout(r, 30)); try { const a = asset(c), m = mkCanvas(Math.min(1600, a.w), Math.round((Math.min(1600, a.w) * a.h) / a.w)), g = m.getContext('2d'); g.setTransform(layerMatrix(c, m.width, m.height).inverse()); g.drawImage(mask, 0, 0, doc().w, doc().h); const o = await eraseObject(a.cv, m); if (o) { const n = canvasAsset(o, a.name); edit('不要物を消す', () => { get(c.id).asset = n.id; }); } } catch (e) { console.error(e); toast('うまく埋められませんでした。範囲を少し小さくしてお試しください'); } finally { busy = false; hint(); } },
  healSel() { if (needSel()) { const m = sel.cv; Sel.none(); return this.heal(m); } },
  up() { shift(1); }, down() { shift(-1); },
  async merge() { const a = await flatten(); edit('全部を1枚に', (P) => { P.clips = [mk('image', { asset: a.id, name: '統合した画像', track: 'layers', dur: 1e6 })]; S.sel = [P.clips[0].id]; }); },
  dup() { const c = cur(); if (c) edit('レイヤーを複製', (P) => { const b = clone(c); b.id = uid('i'); b.name = (c.name || 'レイヤー') + ' のコピー'; b.x += 0.02; b.y += 0.02; P.clips.splice(P.clips.findIndex((x) => x.id === c.id) + 1, 0, b); S.sel = [b.id]; }); },
  cropToSel() { if (!needSel()) return; const d = sel.g.getImageData(0, 0, sel.cv.width, sel.cv.height), w = d.width; let x0 = w, y0 = d.height, x1 = 0, y1 = 0; for (let y = 0; y < d.height; y++) for (let x = 0; x < w; x++) if (d.data[(y * w + x) * 4 + 3] > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } cropDoc(x0 / w, y0 / d.height, (x1 + 1) / w, (y1 + 1) / d.height); Sel.none(); },
};
const shift = (k) => { const c = selected(); if (!c) return; edit(k > 0 ? '前面へ' : '背面へ', (P) => { const i = P.clips.findIndex((x) => x.id === c.id), j = clamp(i + k, 0, P.clips.length - 1); P.clips.splice(j, 0, P.clips.splice(i, 1)[0]); }); };
const healTarget = () => { const c = selected(); if (c && asset(c)?.cv && isMedia(c)) return c; return [...doc().clips].reverse().find((x) => asset(x)?.cv && isMedia(x) && !x.hidden); };
/** キャンバスを切り抜く（全レイヤーを同じだけずらす） */
export function cropDoc(x0, y0, x1, y1) { edit('キャンバスを切り抜く', (P) => { const w = P.w, hh = P.h, nw = Math.max(8, Math.round((x1 - x0) * w)), nh = Math.max(8, Math.round((y1 - y0) * hh)), cx = (x0 + x1) / 2 - 0.5, cy = (y0 + y1) / 2 - 0.5; for (const c of P.clips) { if (c.type === 'adjust' || c.type === 'fx') continue; const a = asset(c), as = a ? (a.w * (1 - (c.crop ? c.crop.l + c.crop.r : 0))) / (a.h * (1 - (c.crop ? c.crop.t + c.crop.b : 0))) : 1, fit = (W, H) => (c.type === 'text' ? Math.min(W, H) * 1 : c.type === 'shape' ? Math.min(W, H) : c.type === 'gen' ? 1 : c.fit === 'cover' ? Math.max(W / as, H) : Math.min(W / as, H)); if (c.type === 'gen') continue; c.scale *= fit(w, hh) / fit(nw, nh); c.x = ((c.x - cx) * w) / nw; c.y = ((c.y - cy) * hh) / nh; } P.w = nw; P.h = nh; }); emit('resize'); }
export const hint = (t) => { const e = $('#hint'); e.hidden = !t; if (t) e.textContent = t; };

// ---- 筆 ----
/** 点の列をなめらかな線として塗る。k は作品px→キャンバスpx */
function stroke(g, pts, k, color, size = B.size, hard = B.hard) {
  const r = Math.max(0.5, (size * k) / 2), d = Math.ceil(r * 2 + 2), tip = mkCanvas(d, d), t = tip.getContext('2d'), gr = t.createRadialGradient(d / 2, d / 2, r * clamp(hard, 0, 0.97), d / 2, d / 2, r), [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  gr.addColorStop(0, `rgba(${cr},${cg},${cb},1)`); gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`); t.fillStyle = gr; t.fillRect(0, 0, d, d);
  const st = Math.max(0.6, r * (hard > 0.8 ? 0.12 : 0.2)); let [px, py] = pts[0]; const dab = (x, y) => g.drawImage(tip, x * k - d / 2, y * k - d / 2); dab(px, py);
  let left = 0; for (const [x, y] of pts.slice(1)) { const L = Math.hypot(x - px, y - py) * k; let a = st - left; for (; a <= L; a += st) dab(px + ((x - px) * a) / L, py + ((y - py) * a) / L); left = L - (a - st); px = x; py = y; }
}
const brushTool = (o) => ({ many: true, pts: null, at: null,
  down(e, [u, v]) { if (busy) return; if (o.can && !o.can()) return; this.pts = [[u * doc().w, v * doc().h]]; o.start?.(this.pts[0]); this.at = [u, v]; this.live(); },
  move(e, [u, v]) { this.at = [u, v]; if (!this.pts) return drawOverlay(); const p = [u * doc().w, v * doc().h], l = this.pts[this.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < B.size * 0.03) return; this.pts.push(p); this.live(); },
  hover(e, p) { this.at = p; drawOverlay(); }, live() { o.live?.(this.pts); drawOverlay(); },
  up(e) { const p = this.pts; this.pts = null; if (e.pointerType !== 'mouse') this.at = null; if (p) o.done(p); drawOverlay(); }, cancel() { if (this.pts) o.cancel?.(); this.pts = null; drawOverlay(); },
  draw(g, W, H) { const k = W / doc().w; if (this.pts && o.show) { const c = (this.tmp ||= mkCanvas(1, 1)); if (c.width !== Math.round(W) || c.height !== Math.round(H)) { c.width = W; c.height = H; } const t = c.getContext('2d'); t.clearRect(0, 0, c.width, c.height); o.show(t, this.pts, k); g.save(); g.globalAlpha = o.alpha?.() ?? B.op; if (sel && o.clip !== false) { t.globalCompositeOperation = 'destination-in'; t.drawImage(sel.cv, 0, 0, c.width, c.height); t.globalCompositeOperation = 'source-over'; } g.drawImage(c, 0, 0, W, H); g.restore(); } drawAnts(g, W); if (this.at) { g.beginPath(); g.arc(this.at[0] * W, this.at[1] * H, Math.max(2, (B.size * k) / 2), 0, 7); g.lineWidth = 1.4; g.strokeStyle = '#000'; g.stroke(); g.lineWidth = 0.8; g.strokeStyle = '#fff'; g.stroke(); } o.extra?.(g, W, H, this); } });
let er = null, clone0 = null, cloneOff = null;
Stage.tools.brush = brushTool({ show: (g, p, k) => stroke(g, p, k, B.color), done(pts) { edit('ブラシ', (P) => { let c = selected(), a; const old = c?.paint && asset(c); const cv = mkCanvas(P.w, P.h), g = cv.getContext('2d'); if (old && old.w === P.w && old.h === P.h && !c.x && !c.y && c.scale === 1 && !c.rot) g.drawImage(old.cv, 0, 0); else c = null; const t = mkCanvas(P.w, P.h), q = t.getContext('2d'); stroke(q, pts, 1, B.color); if (sel) { q.globalCompositeOperation = 'destination-in'; q.drawImage(sel.cv, 0, 0, P.w, P.h); } g.globalAlpha = B.op; g.drawImage(t, 0, 0); a = canvasAsset(cv, 'ブラシ', { hidden: true }); if (c) c.asset = a.id; else { c = insert(mk('image', { asset: a.id, name: 'ブラシ', paint: true })); S.sel = [c.id]; } }); } });
Stage.tools.erase = brushTool({ clip: false, can() { const c = selected(); if (!c) { toast('消したいレイヤーを選んでください'); return false; } return true; },
  start() { const c = selected(), a = maskFor(c), b = mkCanvas(a.w, a.h); b.getContext('2d').drawImage(a.cv, 0, 0); er = { a, b, M: layerMatrix(c, a.w, a.h).inverse() }; },
  live(pts) { const { a, b, M } = er, g = a.cv.getContext('2d'), t = mkCanvas(a.w, a.h), q = t.getContext('2d'); q.setTransform(M); stroke(q, pts, 1, B.restore ? '#ffffff' : '#000000'); if (sel) { q.globalCompositeOperation = 'destination-in'; q.drawImage(sel.cv, 0, 0, doc().w, doc().h); } g.globalAlpha = 1; g.drawImage(b, 0, 0); g.globalAlpha = B.op; g.drawImage(t, 0, 0); g.globalAlpha = 1; a.ver++; live(); },
  done() { er = null; commit(B.restore ? '消した所を戻す' : '消しゴム'); }, cancel() { if (er) { er.a.cv.getContext('2d').drawImage(er.b, 0, 0); er.a.ver++; er = null; live(); } } });
Stage.tools.heal = brushTool({ alpha: () => 0.5, clip: false, show: (g, p, k) => stroke(g, p, k, '#ff3b20', B.size, 0.95), done(pts) { const m = mkSel(); stroke(m.g, pts, m.k, '#ffffff', B.size * 1.06, 0.9); Act.heal(m.cv); } });
Stage.tools.clone = brushTool({ alpha: () => B.op,
  can() { if (!clone0) { return true; } return true; },
  start(p) { if (!clone0) return; cloneOff ||= [clone0[0] - p[0], clone0[1] - p[1]]; const f = R.probe(1400, true), c = mkCanvas(f.w, f.h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.px.buffer), f.w, f.h), 0, 0); this.src = c; Stage.tools.clone.src = c; },
  show(g, p, k) { if (!clone0) return; stroke(g, p, k, '#000000'); g.globalCompositeOperation = 'source-in'; g.drawImage(Stage.tools.clone.src, -cloneOff[0] * k, -cloneOff[1] * k, doc().w * k, doc().h * k); g.globalCompositeOperation = 'source-over'; },
  async done(pts) { if (!clone0) { clone0 = pts[0]; cloneOff = null; toast('写したい場所を覚えました。塗ると同じ絵が写ります'); emit('opts'); return; } const off = cloneOff, P = doc(), r = await renderStill(R, 0, P.w, P.h); edit('スタンプ', () => { const t = mkCanvas(P.w, P.h), q = t.getContext('2d'); stroke(q, pts, 1, '#000000'); if (sel) { q.globalCompositeOperation = 'destination-in'; q.drawImage(sel.cv, 0, 0, P.w, P.h); } q.globalCompositeOperation = 'source-in'; q.drawImage(r.canvas, -off[0], -off[1]); const old = selected(), keep = old?.stamp && asset(old), cv = mkCanvas(P.w, P.h), g = cv.getContext('2d'); if (keep) g.drawImage(keep.cv, 0, 0); g.globalAlpha = B.op; g.drawImage(t, 0, 0); const a = canvasAsset(cv, 'スタンプ', { hidden: true }); if (keep) old.asset = a.id; else { const c = insert(mk('image', { asset: a.id, name: 'スタンプ', stamp: true })); S.sel = [c.id]; } }); },
  extra(g, W, H, T) { if (!clone0) return; const p = T.pts && cloneOff ? T.pts[T.pts.length - 1].map((v, i) => v + cloneOff[i]) : clone0, x = (p[0] / doc().w) * W, y = (p[1] / doc().h) * H; g.strokeStyle = '#fff'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke(); g.strokeStyle = '#111'; g.lineWidth = 1.4; g.stroke(); } });
Stage.tools.local = brushTool({ clip: false,
  start() { let c = selected(); if (!(c?.type === 'adjust' && c.maskImg)) { c = insert(mk('adjust', { name: '部分補正', grade: { bright: 0.28 } })); S.sel = [c.id]; } const a = maskFor(c, '#000000'), b = mkCanvas(a.w, a.h); b.getContext('2d').drawImage(a.cv, 0, 0); er = { a, b }; emit('select'); },
  live(pts) { const { a, b } = er, g = a.cv.getContext('2d'); g.drawImage(b, 0, 0); const t = mkCanvas(a.w, a.h); stroke(t.getContext('2d'), pts, a.w / doc().w, B.restore ? '#000000' : '#ffffff', B.size, Math.min(B.hard, 0.5)); g.globalAlpha = B.op; g.drawImage(t, 0, 0); g.globalAlpha = 1; a.ver++; live(); }, done() { er = null; commit('部分補正'); }, cancel() { er = null; } });
Stage.tools.marquee = { many: true, p: null,
  down(e, [u, v]) { if (B.shape === 'wand') { Sel.wand(u, v); return; } this.p = [[u, v]]; }, move(e, q) { if (!this.p) return; if (B.shape === 'lasso') this.p.push(q); else this.p[1] = q; drawOverlay(); },
  up() { const p = this.p; this.p = null; if (!p) return; const q = p[1] || p[0]; if (B.shape !== 'lasso' && Math.hypot((q[0] - p[0][0]) * Stage.vw, (q[1] - p[0][1]) * Stage.vh) < 4) { Sel.none(); return; } combine((g) => { const W = g.canvas.width, H = g.canvas.height; g.beginPath(); this.path(g, p, W, H); g.fill(); }); },
  path(g, p, W, H) { const a = p[0], b = p[1] || a; if (B.shape === 'rect') g.rect(a[0] * W, a[1] * H, (b[0] - a[0]) * W, (b[1] - a[1]) * H); else if (B.shape === 'ellipse') g.ellipse(((a[0] + b[0]) / 2) * W, ((a[1] + b[1]) / 2) * H, (Math.abs(b[0] - a[0]) / 2) * W, (Math.abs(b[1] - a[1]) / 2) * H, 0, 0, 7); else { p.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.closePath(); } },
  cancel() { this.p = null; }, draw(g, W, H) { drawAnts(g, W); if (!this.p || this.p.length < 2) return; g.beginPath(); this.path(g, this.p, W, H); g.lineWidth = 1.6; g.strokeStyle = '#fff'; g.setLineDash([]); g.stroke(); g.setLineDash([5, 5]); g.strokeStyle = '#111'; g.stroke(); g.setLineDash([]); } };
Stage.tools.doccrop = { enter() { const T = Stage.tools.crop; T.enter({ c: {}, sw: doc().w, sh: doc().h, r: null }); T.D.r = { l: 0, t: 0, r: 0, b: 0 }; this.T = T; }, down(...a) { this.T.down(...a); }, move(...a) { this.T.move(...a); }, up() { this.T.up(); }, draw(g) { this.T.draw(g); } };

export function setTool(t) {
  S.tool = t; clone0 = t === 'clone' ? clone0 : null; cloneOff = null;
  setMode({ move: 'select', hand: 'select', select: 'marquee', crop: 'doccrop', text: 'select', shape: 'select', fill: 'select' }[t] || t);
  Stage.over = ['move', 'hand', 'text', 'shape', 'fill'].includes(t) ? (g, W) => drawAnts(g, W) : null;
  if (t === 'text') { emit('panel', 'text'); S.tool = 'move'; } if (t === 'shape') { emit('panel', 'text2'); S.tool = 'move'; }
  drawOverlay(); emit('opts'); emit('select');
}
/** ツールごとの設定の列 */
export function renderOpts(root) {
  const t = S.tool, c = selected(), size = () => slider({ label: '太さ', min: 2, max: 600, def: 60, log: 1, fmt: (v) => Math.round(v), get: () => B.size, set: (v) => { B.size = v; drawOverlay(); } }), hard = () => slider({ label: '硬さ', min: 0, max: 1, def: 0.6, fmt: pct0, get: () => B.hard, set: (v) => { B.hard = v; } }), op = () => slider({ label: '濃さ', min: 0.05, max: 1, def: 1, fmt: pct0, get: () => B.op, set: (v) => { B.op = v; } }), chip = (n, f, i, on_) => h('button', { class: 'chip', 'aria-pressed': on_ === undefined ? null : String(on_), onclick: f }, i ? ico(i, 16) : null, n), re = () => emit('opts');
  root.replaceChildren();
  const add = (...x) => root.append(...x.flat().filter(Boolean));
  if (t === 'select') add([['rect', '四角', 'square-dashed'], ['ellipse', '円', 'circle-dashed'], ['lasso', 'なげなわ', 'lasso'], ['wand', '自動選択', 'wand']].map(([k, n, i]) => chip(n, () => { B.shape = k; re(); }, i, B.shape === k)), chip('主役を選択', () => Sel.subject(), 'scan-face'), B.shape === 'wand' ? [slider({ label: '許容', min: 0.01, max: 0.6, def: 0.14, fmt: pct0, get: () => B.tol, set: (v) => { B.tol = v; } }), chip('つながった所だけ', () => { B.contig = !B.contig; re(); }, null, B.contig)] : null, [['new', '新しく'], ['add', '足す'], ['sub', '引く']].map(([k, n]) => chip(n, () => { B.op2 = k; re(); }, null, B.op2 === k)));
  if (t === 'brush') { const w = colors('', () => B.color, (v) => { B.color = v; }); w.style.gridTemplateColumns = 'auto'; w.firstChild.remove(); w.style.flex = 'none'; w.querySelector('.sw').style.flexWrap = 'nowrap'; add(size(), hard(), op(), w); }
  if (t === 'erase') add(chip('消す', () => { B.restore = false; re(); }, 'eraser', !B.restore), chip('戻す', () => { B.restore = true; re(); }, 'undo-2', B.restore), size(), hard(), op());
  if (t === 'heal') add(size(), h('span', { style: 'white-space:nowrap;font-size:14px' }, '消したいものを塗ってください'));
  if (t === 'clone') add(chip(clone0 ? '写す元を選び直す' : '画面を押して写す元を選ぶ', () => { clone0 = null; cloneOff = null; re(); drawOverlay(); }, 'pipette', !clone0), size(), hard(), op());
  if (t === 'local') add(chip('塗る', () => { B.restore = false; re(); }, 'brush', !B.restore), chip('はがす', () => { B.restore = true; re(); }, 'eraser', B.restore), size(), chip('補正の内容', () => emit('panel', 'grade'), 'sliders-horizontal'));
  if (t === 'crop') add([[0, '自由'], [1, '1:1'], [0.8, '4:5'], [0.5625, '9:16'], [1.77778, '16:9'], [1.41421, 'A4横'], [0.70711, 'A4縦']].map(([v, n]) => chip(n, () => { Stage.tools.crop.setRatio(v); })), btn('切り抜く', () => { const r = Stage.tools.crop.D.r; setTool('move'); if (r.l + r.r + r.t + r.b > 0.002) cropDoc(r.l, r.t, 1 - r.r, 1 - r.b); }, { cls: 'pri', i: 'check' }));
  if (t === 'fill') { const w = colors('', () => B.color, (v) => { B.color = v; }); w.style.gridTemplateColumns = 'auto'; w.firstChild.remove(); w.style.flex = 'none'; w.querySelector('.sw').style.flexWrap = 'nowrap'; add(btn(sel ? '選択範囲を塗る' : '全体を塗る', () => Act.fill(), { i: 'paint-bucket', cls: 'pri' }), w); }
  if (t === 'hand') add(chip('全体を表示', resetView, 'maximize'), chip('等倍', () => { S.view.z = 1 / ((Stage.k / S.view.z) * (devicePixelRatio || 1)); layout(); }));
  if (sel) add(chip('解除', () => Sel.none(), 'x'), chip('反転', () => Sel.invert(), 'arrow-right-left'), chip('ぼかす', () => Sel.soften(8), 'droplet'), chip('広げる', () => Sel.soften(0, 6), 'plus'), chip('縮める', () => Sel.soften(0, -6), 'minus'), chip('ここだけ残す', () => Act.mask(), 'check'), chip('消す', () => Act.del(), 'trash-2'), chip('コピー', () => Act.copy(), 'copy'), chip('ここだけ補正', () => { Act.adjust({ bright: 0.15 }); Sel.none(); emit('panel', 'grade'); }, 'sliders-horizontal'), chip('自然に消す', () => Act.healSel(), 'bandage'), chip('この大きさに切る', () => Act.cropToSel(), 'crop'));
  else if (t === 'move') add(!c ? h('span', { style: 'font-size:14px;color:var(--dim)' }, 'レイヤーを選ぶと動かせます') : [isMedia(c) && asset(c) && !c.paint ? chip('背景を削除', () => Act.removeBg(c), 'person-standing') : null, chip('前面へ', () => Act.up(), 'arrow-up'), chip('背面へ', () => Act.down(), 'arrow-down'), chip('複製', () => Act.dup(), 'copy'), c.maskImg ? chip('マスクを外す', () => edit('マスクを外す', () => { delete get(c.id).maskImg; }), 'circle-dashed') : null, c.maskImg ? chip('マスクを反転', () => edit('マスクを反転', () => { const q = get(c.id); q.maskInv = !q.maskInv; })) : null, chip('削除', () => { Act.del(); }, 'trash-2')]);
}

// ---- レイヤー一覧 ----
export function layerThumb(c, cv) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
  const fit = (im, w, hh) => { const k = Math.min(W / w, H / hh); g.drawImage(im, (W - w * k) / 2, (H - hh * k) / 2, w * k, hh * k); }, a = asset(c);
  if (a?.cv) fit(a.cv, a.w, a.h); else if (c.type === 'text') { g.fillStyle = '#59626b'; g.fillRect(0, 0, W, H); g.drawImage(textSample(c.text, [...plain(c.text.str)].slice(0, 4).join(''), W, H, H * 0.4), 0, 0); } else if (c.type === 'shape') { g.fillStyle = '#59626b'; g.fillRect(0, 0, W, H); fit(shapeSample(c.shape.id, 80), 80, 80); } else if (c.type === 'gen') { const s = genSprite(c.gen, c.gp, 1.2, 1, 80); g.drawImage(s.cv, 0, 0, s.w, s.hh, 0, 0, W, H); } else { g.fillStyle = '#2f2f2f'; g.fillRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(W / 2, H / 2, H * 0.24, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(W / 2, H / 2, H * 0.24, -1.57, 1.57); g.fill(); }
}
export const layerName = (c) => c.name || (c.type === 'text' ? plain(c.text.str).slice(0, 12) : c.type === 'shape' ? SHAPES[c.shape.id][0] : c.type === 'gen' ? GEN[c.gen][0] : 'レイヤー');
const TY = { image: '画像', text: '文字', shape: '図形', gen: '背景', adjust: '調整', fx: '効果' };
export function renderLayers(strip, list) {
  const cs = [...doc().clips].reverse();
  if (strip) strip.replaceChildren(h('button', { class: 'laynew', 'aria-label': 'レイヤーを追加', onclick: () => emit('panel', 'addlayer') }, ico('plus', 24)), ...cs.map((c) => { const cv = h('canvas', { width: 124, height: 112 }); layerThumb(c, cv); return h('div', { class: 'lay' + (c.hidden ? ' off' : ''), role: 'button', tabindex: 0, 'aria-pressed': S.sel.includes(c.id), onclick: () => { if (S.sel.includes(c.id)) emit('panel', 'layer'); else select(c.id); } }, cv, h('span', {}, layerName(c)), h('button', { class: 'eye', 'aria-label': c.hidden ? '表示する' : '隠す', html: icon(c.hidden ? 'eye-off' : 'eye', 14), onclick: (e) => { e.stopPropagation(); edit(c.hidden ? '表示' : '非表示', () => { const q = get(c.id); q.hidden = !q.hidden; }); } })); }));
  if (list) list.replaceChildren(...cs.map((c) => { const cv = h('canvas', { width: 92, height: 80 }); layerThumb(c, cv); return h('div', { class: 'lrow', role: 'button', tabindex: 0, 'aria-pressed': S.sel.includes(c.id), draggable: true, onclick: () => select(c.id), ondblclick: () => rename(c), ondragstart: (e) => e.dataTransfer.setData('text/layer', c.id), ondragover: (e) => e.preventDefault(), ondrop: (e) => { const id = e.dataTransfer.getData('text/layer'); if (!id || id === c.id) return; e.preventDefault(); e.stopPropagation(); edit('並べ替え', (P) => { const m = P.clips.splice(P.clips.findIndex((x) => x.id === id), 1)[0]; P.clips.splice(P.clips.findIndex((x) => x.id === c.id) + 1, 0, m); }); } }, h('button', { class: 'ib s', 'aria-label': c.hidden ? '表示する' : '隠す', onclick: (e) => { e.stopPropagation(); edit(c.hidden ? '表示' : '非表示', () => { const q = get(c.id); q.hidden = !q.hidden; }); } }, ico(c.hidden ? 'eye-off' : 'eye', 16)), cv, h('div', {}, h('b', {}, layerName(c)), h('small', {}, `${TY[c.type] || ''}${c.maskImg ? '・マスクあり' : ''}${c.op < 1 ? '・' + Math.round(c.op * 100) + '%' : ''}`)), h('button', { class: 'ib s', 'aria-label': c.lock ? 'ロックを外す' : 'ロック', onclick: (e) => { e.stopPropagation(); edit(c.lock ? 'ロックを外す' : 'ロック', () => { const q = get(c.id); q.lock = !q.lock; }); }, style: c.lock ? '' : 'opacity:.3' }, ico(c.lock ? 'lock' : 'lock-open', 15))); }));
}
async function rename(c) { const n = await dialog({ title: 'レイヤーの名前', input: layerName(c) }); if (n) edit('名前を変更', () => { get(c.id).name = n; }); }
export function initImage(r) { R = r; on('sel', () => emit('opts')); }
export { addShape, addText, textClip, round, toDoc, toggle, note, chips };
