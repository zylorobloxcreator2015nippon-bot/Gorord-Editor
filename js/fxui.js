// エフェクト、トランジション、マーカー、スコープのパネル。探す、並べる、引いて付ける
import { $, S, h, ico, clone, dialog, emit, on, tcf, toast, uid } from './util.js';
import { asset, edit, end, get, hold, insert, isVisual, mk, nextOf, select, selected, setTransition, soundOf, visualOf } from './project.js';
import { FX, TRANS } from './shaders.js';
import { drawScope } from './color.js';
import { VOICE } from './audio.js';
import { PANELS, thumbOf } from './panels.js';
import { btn, cards, chips, note, slider, seg, sync } from './ui.js';
import { carry, markColor } from './timeline.js';
import { MARKS, addTransition, audioFade, chapters, editMark } from './edits.js';
import { popMenu } from './cmd.js';

const re = () => emit('repanel'), byCat = (O) => { const m = {}; for (const k in O) (m[O[k][1]] ||= []).push(k); return m; };
let q = '', R = null; export const setFxR = (r) => { R = r; };
const LS = { get(k) { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('この端末には保存できませんでした'); } } };
/** お気に入りと、自分で作ったプリセット */
const favs = () => LS.get('maki-fav'), presets = () => LS.get('maki-presets');
const star = (id) => { const l = favs(); LS.set('maki-fav', l.includes(id) ? l.filter((x) => x !== id) : [...l, id]); re(); };

// ---- 用意してあるプリセット：効果と動きの組み合わせ ----
export const PRESET = {
  zoomin: ['ゆっくり寄る', (c) => { c.kf.scale = [{ t: 0, v: 1, e: 'io' }, { t: c.dur, v: 1.18, e: 'io' }]; }], zoomout: ['ゆっくり引く', (c) => { c.kf.scale = [{ t: 0, v: 1.18, e: 'io' }, { t: c.dur, v: 1, e: 'io' }]; }],
  panl: ['左へ流す', (c) => { c.scale = Math.max(c.scale, 1.16); c.kf.x = [{ t: 0, v: 0.07, e: 'lin' }, { t: c.dur, v: -0.07, e: 'lin' }]; }], panr: ['右へ流す', (c) => { c.scale = Math.max(c.scale, 1.16); c.kf.x = [{ t: 0, v: -0.07, e: 'lin' }, { t: c.dur, v: 0.07, e: 'lin' }]; }],
  blurin: ['ぼけから始まる', (c) => { const k = uid('e'); c.fx.push({ id: 'gauss', a: 0, k }); c.kf[`f.${k}.a`] = [{ t: 0, v: 0.9, e: 'out' }, { t: 0.6, v: 0, e: 'lin' }]; }], blurout: ['ぼけて終わる', (c) => { const k = uid('e'); c.fx.push({ id: 'gauss', a: 0, k }); c.kf[`f.${k}.a`] = [{ t: Math.max(0, c.dur - 0.6), v: 0, e: 'in' }, { t: c.dur, v: 0.9, e: 'lin' }]; }],
  flyl: ['左から入る', (c) => { c.kf.x = [{ t: 0, v: -1.1, e: 'out' }, { t: 0.5, v: c.x, e: 'lin' }]; }], flyr: ['右から入る', (c) => { c.kf.x = [{ t: 0, v: 1.1, e: 'out' }, { t: 0.5, v: c.x, e: 'lin' }]; }], popin: ['弾んで出る', (c) => { c.kf.scale = [{ t: 0, v: 0, e: 'back' }, { t: 0.45, v: c.scale, e: 'lin' }]; }], spinin: ['回って入る', (c) => { c.kf.rot = [{ t: 0, v: -200, e: 'out' }, { t: 0.6, v: 0, e: 'lin' }]; c.kf.scale = [{ t: 0, v: 0, e: 'out' }, { t: 0.6, v: c.scale, e: 'lin' }]; }],
  pip1: ['小窓（右上）', (c) => { Object.assign(c, { scale: 0.34, x: 0.29, y: -0.3, radius: 0.12, border: 0.012, borderColor: '#ffffff', shadow: { blur: 0.25, y: 0.03, op: 0.5 } }); }], pip2: ['小窓（左下）', (c) => { Object.assign(c, { scale: 0.34, x: -0.29, y: 0.3, radius: 0.12, border: 0.012, borderColor: '#ffffff', shadow: { blur: 0.25, y: 0.03, op: 0.5 } }); }], round: ['丸い小窓', (c) => { Object.assign(c, { scale: 0.4, x: 0.28, y: 0.28, radius: 1, fit: 'cover' }); }],
  cinema: ['映画風', (c) => { c.look = { id: 'teal', a: 0.8 }; c.fx.push({ id: 'letter', a: 0.8, k: uid('e') }, { id: 'grain', a: 0.25, k: uid('e') }); }], old: ['古いビデオ', (c) => { c.fx.push({ id: 'vhs', a: 0.7, k: uid('e') }, { id: 'stripe', a: 0.3, k: uid('e') }); }], dream: ['夢の中', (c) => { c.fx.push({ id: 'mist', a: 0.8, k: uid('e') }, { id: 'bokeh', a: 0.4, k: uid('e') }); }], news: ['監視カメラ', (c) => { c.fx.push({ id: 'bw', a: 1, k: uid('e') }, { id: 'stripe', a: 0.4, k: uid('e') }, { id: 'viewfinder', a: 1, k: uid('e') }); }], tilt3d: ['斜めに傾ける', (c) => { c.fx.push({ id: 'basic3d', a: 0.4, k: uid('e'), p1: 28, p2: 8, p3: 0.12 }); }],
};
const LOOKKEYS = ['grade', 'look', 'curves', 'hc', 'hsl', 'hsls', 'vig', 'wheels', 'fx', 'kf', 'x', 'y', 'scale', 'sx', 'sy', 'rot', 'op', 'blend', 'radius', 'border', 'borderColor', 'shadow', 'crop', 'mask', 'masks', 'anim', 'vig', 'hsls'];
/** 選んだクリップの設定を、名前を付けて取っておく */
export async function savePreset() { const c = selected() && visualOf(selected()); if (!c || !isVisual(c)) return toast('設定を取っておきたいクリップを選んでください'); const n = await dialog({ title: 'プリセットに保存', body: '効果、色、動き、位置の設定をまとめて取っておきます。', input: 'マイプリセット', ok: '保存' }); if (!n?.trim()) return; const d = { dur: c.dur }; for (const k of LOOKKEYS) if (c[k] !== undefined) d[k] = clone(c[k]); LS.set('maki-presets', [...presets(), { id: uid('u'), n: n.trim(), d }]); toast('プリセットに保存しました'); re(); }
function usePreset(id, c0) {
  const l = c0 ? [c0] : S.sel.map((i) => get(i)).filter((c) => c && isVisual(c)); if (!l.length) return toast('先にクリップを選んでください'); const me = presets().find((p) => p.id === id);
  edit(`プリセット「${me?.n || PRESET[id][0]}」`, () => { hold(); for (const x of l) { const c = get(x.id); c.kf ||= {}; c.fx ||= []; if (!me) { PRESET[id][1](c); continue; } const d = clone(me.d), k = c.dur / (d.dur || c.dur); delete d.dur; const map = {}; for (const f of d.fx || []) { map[f.k] = uid('e'); f.k = map[f.k]; } const kf = {}; for (const key in d.kf || {}) kf[key.replace(/^f\.(\w+)\./, (m, z) => `f.${map[z] || z}.`)] = d.kf[key].map((q2) => ({ ...q2, t: Math.round(q2.t * k * 1000) / 1000 })); Object.assign(c, d, { kf: { ...c.kf, ...kf }, fx: [...c.fx, ...(d.fx || [])] }); } }); re();
}
/** 効果を付ける。落とした先か、選んだもの。なければ重ねる */
export function applyFx(id, clip, at) {
  if (id.startsWith('p:')) return usePreset(id.slice(2), clip); if (id.startsWith('t:')) { if (clip) { S.jointOn = false; select(clip.id); } return addTransition(id.slice(2)); } if (id.startsWith('v:')) return applyVoice(id.slice(2), clip);
  const l = clip ? [clip] : S.sel.map((i) => get(i)).filter((c) => c && isVisual(c)); if (!FX[id]) return;
  if (!l.length) { edit(`効果「${FX[id][0]}」`, () => { hold(); const c = insert(mk('fx', { start: at ?? S.t, dur: 3, fx: [{ id, a: FX[id][3], k: uid('e') }] })); S.sel = [c.id]; }); toast('効果のクリップを重ねました。下の映像ぜんぶにかかります'); return; }
  edit(`効果「${FX[id][0]}」`, () => { hold(); for (const x of l) { const c = get(x.id); c.fx = [...(c.fx || []), { id, a: FX[id][3], k: uid('e') }]; } }); re();
}
function applyVoice(id, clip) { const l = (clip ? [clip] : S.sel.map((i) => get(i))).map((c) => c && soundOf(c)).filter((c) => c && (c.type === 'audio' || c.vol)); if (!l.length) return toast('音のクリップを選んでください'); edit(`音の効果「${VOICE[id]}」`, () => { hold(); for (const c of l) get(c.id).voice = id === 'none' ? undefined : id; }); emit('play', end(l[0]) - l[0].start > 3 ? undefined : undefined); re(); }
on('fxdrop', ({ id, t, clip, track: tr }) => { const c = clip && get(clip), v = c && (id.startsWith('v:') ? soundOf(c) : visualOf(c)); if (id.startsWith('t:') && v) { const near = Math.abs(end(v) - t) < Math.abs(v.start - t) ? 'out' : 'in', p = near === 'in' ? S.P.clips.find((x) => x.track === v.track && Math.abs(end(x) - v.start) < 0.02) : null; edit('切り替えを付ける', () => { hold(); const x = get((p || v).id), side = p ? 'out' : near; setTransition(x, id.slice(2), S.trdur || 0.6, side === 'out' && !nextOf(x) ? 'end' : side); }); return; } applyFx(id, v, t); void tr; });

const thumb = (k) => (cv) => thumbOf(cv, (e, w, hh, base) => e.fx(base, { id: k }, 1.37, 0.8));
const VI = { high: 'chevron-up', low: 'chevron-down', robot: 'cpu', phone: 'smartphone', radio: 'radio', echo: 'repeat', hall: 'waves', clear: 'mic', bass: 'speaker' };
const oldFx = PANELS.fx.render;
PANELS.fx.render = (root) => {
  if (S.mode === 'image' || S.simple) return oldFx(root); const cats = byCat(FX), F = favs(), tab = (root._t2 ||= 'プリセット'), names = ['プリセット', ...(F.length ? ['お気に入り'] : []), ...Object.keys(cats), '音の効果'];
  root.append(h('div', { class: 'bbar' }, h('input', { type: 'search', value: q, placeholder: `効果を探す（${Object.keys(FX).length}種類）`, 'aria-label': '効果を探す', oninput: (e) => { q = e.target.value; list(); } }), h('button', { class: 'tb', title: '今の設定をプリセットに保存', 'aria-label': '今の設定をプリセットに保存', onclick: savePreset }, ico('save', 16))));
  const box = h('div'), tabs = chips(names.map((n) => [n, n]), () => root._t2, (v) => { root._t2 = v; q = ''; re(); }); root.append(tabs, box);
  const deco = (el, id, o = {}) => { for (const b of el.children) { const v = (o.pre || '') + b.dataset.v; carry(b, 'fx', v, () => b.textContent); b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (b._drag) return; popMenu({ x: e.clientX, y: e.clientY, title: b.textContent, items: [['選んだクリップに付ける', '', () => applyFx(v)], ['全体に重ねる', '', () => { select([]); applyFx(v); }], o.pre ? null : [F.includes(b.dataset.v) ? 'お気に入りから外す' : 'お気に入りに入れる', '', () => star(b.dataset.v)], o.del ? ['このプリセットを消す', '', () => { LS.set('maki-presets', presets().filter((p) => p.id !== b.dataset.v)); re(); }] : null].filter(Boolean) }); }); } return el; };
  const list = () => {
    const s = q.trim().toLowerCase(), hit = (n) => n.toLowerCase().includes(s), pick = (k, el) => { if (el?._drag) return; applyFx(k); }; box.replaceChildren();
    if (s) { const l = Object.keys(FX).filter((k) => hit(FX[k][0]) || hit(FX[k][1])), t = Object.keys(TRANS).filter((k) => hit(TRANS[k][0])); if (l.length) box.append(deco(cards(l.map((k) => [k, FX[k][0], thumb(k)]), { pick }))); if (t.length) box.append(h('h3', {}, 'トランジション'), deco(cards(t.map((k) => [k, TRANS[k][0], trThumb(k)]), { pick: (k, el) => el._drag || applyFx('t:' + k) }), 0, { pre: 't:' })); if (!l.length && !t.length) box.append(note('見つかりませんでした。')); return; }
    if (tab === 'プリセット') { const me = presets(); if (me.length) box.append(h('h3', {}, '自分のプリセット'), deco(cards(me.map((p) => [p.id, p.n, h('span', { class: 'th' }, ico('star', 24))]), { pick: (k, el) => el._drag || usePreset(k) }), 0, { pre: 'p:', del: 1 })); if (me.length) box.append(h('h3', {}, '用意してあるもの')); box.append(deco(cards(Object.keys(PRESET).map((k) => [k, PRESET[k][0], pthumb(k)]), { pick: (k, el) => el._drag || usePreset(k) }), 0, { pre: 'p:' }), note('クリップを選んでから押すと付きます。長押しして引くと、タイムラインのクリップに直接落とせます。')); return; }
    if (tab === '音の効果') { box.append(deco(cards(Object.keys(VI).map((k) => [k, VOICE[k], h('span', { class: 'th' }, ico(VI[k], 26))]), { pick: (k, el) => el._drag || applyVoice(k) }), 0, { pre: 'v:' }), btn('声や音を整える', () => emit('panel', 'sound'), { i: 'sliders-vertical', cls: 'full' })); return; }
    const l = tab === 'お気に入り' ? F.filter((k) => FX[k]) : cats[tab] || []; box.append(deco(cards(l.map((k) => [k, FX[k][0], thumb(k)]), { pick })));
  }; list();
};
const pthumb = (k) => (cv) => { const g = cv.getContext('2d'), t = R?.lastThumb?.(); cv.width = 150; cv.height = 100; g.fillStyle = '#101011'; g.fillRect(0, 0, 150, 100); if (!t) return; const c = { dur: 3, kf: {}, fx: [], x: 0, y: 0, scale: 1, rot: 0, op: 1 }; try { PRESET[k][1](c); } catch { /* 見本なし */ } const val = (n, d) => { const a = c.kf[n]; return a ? a[0].v * 0.4 + a[a.length - 1].v * 0.6 : c[n] ?? d; }, s = Math.max(0.05, val('scale', 1)), K = Math.max(150 / t.width, 100 / t.height) * s, w = t.width * K, hh = t.height * K; g.save(); g.translate(75 + val('x', 0) * 150, 50 + val('y', 0) * 100); g.rotate((val('rot', 0) * Math.PI) / 180 / 4); if (c.fx.some((f) => f.id === 'gauss')) g.globalAlpha = 0.6; g.drawImage(t, -w / 2, -hh / 2, w, hh); g.restore(); };
const trThumb = (k) => (cv) => thumbOf(cv, (e, w, hh, base) => { const B = e.gen('mount', w, hh, 2), o = e.rt(w, hh); e.trans(base, B, k, 0.45, o); e.free(base, B); return o; });

// ---- トランジション ----
S.trdur ??= 0.6; S.trdef ??= 'fade'; let tq = '';
const oldTr = PANELS.trans.render;
PANELS.trans.render = (root) => {
  if (S.simple) return oldTr(root); const cats = byCat(TRANS), tab = (root._tab ||= '基本'), j = S.jointOn && get(S.joint), side = S.jside || 'out', cur = () => { const c = S.jointOn && get(S.joint); return c && (side === 'in' ? c.tin : c.trans); };
  if (j) { const n = nextOf(j); root.append(h('div', { class: 'who' }, h('b', {}, j.type === 'audio' ? '音のクロスフェード' : cur() ? TRANS[cur().id]?.[0] || '切り替え' : '選んだつなぎ目'), h('span', {}, n ? '2つのクリップの間' : side === 'in' ? 'クリップの始まり' : 'クリップの終わり'))); if (cur()) root.append(slider({ label: '長さ', min: 0.05, max: Math.max(1, Math.min(6, j.dur * 0.98, n?.dur ? n.dur * 0.98 : 6)), step: 0.05, def: 0.6, fmt: (v) => v.toFixed(2) + '秒', get: () => cur()?.dur ?? S.trdur, set: (v) => { if (cur()) cur().dur = v; } }), h('div', { class: 'sweep' }, btn('見てみる', () => { const c = get(S.joint), t = side === 'in' ? c.start : end(c); emit('playrange', [Math.max(0, t - 1), t + 1]); }, { i: 'play' }), btn('消す', () => { edit('切り替えを消す', () => { hold(); delete get(S.joint)[side === 'in' ? 'tin' : 'trans']; }); S.jointOn = false; emit('select'); re(); }, { i: 'trash-2' }))); if (j.type === 'audio') return; } else root.append(slider({ label: '付ける長さ', min: 0.1, max: 3, step: 0.05, def: 0.6, fmt: (v) => v.toFixed(2) + '秒', get: () => S.trdur, set: (v) => { S.trdur = v; } }));
  root.append(h('input', { type: 'search', value: tq, placeholder: `トランジションを探す（${Object.keys(TRANS).length}種類）`, 'aria-label': 'トランジションを探す', oninput: (e) => { tq = e.target.value; list(); } }), chips(Object.keys(cats).map((k) => [k, k]), () => root._tab, (v) => { root._tab = v; tq = ''; re(); })); const box = h('div'); root.append(box);
  const list = () => { const s = tq.trim(), l = s ? Object.keys(TRANS).filter((k) => TRANS[k][0].includes(s)) : cats[tab] || []; const el = cards(l.map((k) => [k, TRANS[k][0], trThumb(k)]), { get: () => cur()?.id || '', pick: (k, b) => { if (b._drag) return; S.trdef = k; const c = addTransition(k); if (!c) return; re(); if (!S.playing) { const t = S.jointOn && side === 'in' ? c.start : end(c); emit('playrange', [Math.max(0, t - 0.8), t + 0.8]); } } }); for (const b of el.children) carry(b, 'fx', 't:' + b.dataset.v, () => b.textContent); box.replaceChildren(el); }; list();
  root.append(h('div', { class: 'sweep' }, btn('全部のつなぎ目に', () => { let n = 0; edit('全部に切り替え', () => { hold(); for (const c of S.P.clips) if (isVisual(c) && nextOf(c) && !['fx', 'adjust'].includes(c.type)) { setTransition(c, S.trdef, S.trdur); n++; } }); toast(n ? `${n}か所に付けました` : 'つなぎ目がありません'); }), btn('音のクロスフェード', () => audioFade())), note('クリップを選んで押すと、その前後に付きます。つなぎ目を押してから選ぶこともできます。'));
};

// ---- マーカー ----
PANELS.markers = { t: 'マーカー', i: 'flag', render: (r) => {
  const l = S.P.marks || []; r.append(h('div', { class: 'bbar' }, btn('ここに付ける', () => { import('./edits.js').then((m) => m.doMark()); }, { i: 'flag', cls: 'sm' }), h('span', { class: 'sp' }), l.length ? btn('チャプターをコピー', async () => { const t = chapters(); if (!t) return toast('名前の付いたマーカーがありません'); try { await navigator.clipboard.writeText(t); toast('YouTubeの説明欄に貼れる形でコピーしました'); } catch { dialog({ title: 'チャプター', cancel: null, body: h('textarea', { rows: 8, value: t }) }); } }, { cls: 'sm' }) : null, btn('', (e) => { const b = e.currentTarget.getBoundingClientRect(); popMenu({ x: b.right, y: b.bottom + 2, right: true, title: '付けるマーカーの色', items: Object.entries(MARKS).map(([k, [n]]) => [n, (S.markc || 'green') === k ? '✓' : '', () => { S.markc = k; }]) }); }, { i: 'palette', cls: 'sm' })));
  if (!l.length) return r.append(note('大事な場面に印を付けておけます。Mキーか、タイムラインの上の旗のボタンで付きます。'));
  for (const m of l) r.append(h('div', { class: 'mrow' }, h('i', { style: `background:${markColor(m)}` }), h('button', { class: 't', onclick: () => emit('seek', m.t) }, tcf(m.t, S.P.fps).slice(3)), h('button', { class: 'n', onclick: () => editMark(m) }, m.n || h('small', {}, '名前を付ける'), m.note ? h('small', {}, m.note) : null), h('button', { class: 'ib s', 'aria-label': 'マーカーを消す', onclick: () => edit('マーカーを消す', (P) => { hold(); P.marks = P.marks.filter((x) => x.t !== m.t); }) }, ico('x', 15))));
} };

// ---- スコープ ----
PANELS.scopes = { t: 'スコープ', i: 'chart-column', render: (r) => {
  const list = [['wave', '波形'], ['parade', 'RGBパレード'], ['vector', 'ベクトル'], ['hist', 'ヒストグラム']], on_ = (r._on ||= ['wave', 'vector']), cv = {}; r.append(chips(list, null, (k) => { if (on_.includes(k)) { if (on_.length > 1) on_.splice(on_.indexOf(k), 1); } else on_.push(k); re(); })); for (const b of r.firstChild.children) b.setAttribute('aria-pressed', on_.includes(b.dataset.v));
  const g = h('div', { class: 'scg' }); r.append(g); for (const [k, n] of list) if (on_.includes(k)) g.append(h('figure', {}, (cv[k] = h('canvas', { class: 'scope', width: 480, height: 240 })), h('figcaption', {}, n)));
  const draw = () => { const f = R?.probe?.(192); if (f) for (const k in cv) drawScope(cv[k], k, f.px, f.w, f.h); }; let last = 0; sync(g, () => { const n = performance.now(); if (S.playing && n - last < 110) return; last = n; requestAnimationFrame(() => g.isConnected && draw()); });
} };
export { asset, $, seg };
