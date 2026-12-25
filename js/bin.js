// プロジェクトパネル：素材、シーケンス、フォルダ（ビン）を並べて管理する
import { $, S, h, ico, clamp, dialog, emit, on, round, tc, toast, uid, inClaude } from './util.js';
import { asset, clipFromAsset, duration, edit, end, get, hold, insert, isMedia, lane, mk, place, select, selected, seqs, vTracks, loops } from './project.js';
import { GEN } from './shaders.js';
import { PANELS } from './panels.js';
import { btn, cards, note, seg } from './ui.js';
import { carry, genSprite, patchOf } from './timeline.js';
import { popMenu, run } from './cmd.js';
import { addGen } from './actions.js';
import { canvasAsset } from './media.js';
import { Src } from './source.js';

/** フォルダと、素材の置き場所。作品と一緒に保存する */
export const bins = () => (S.pj ||= { bins: [], at: {} });
const V = { cur: null, q: '', find: false, sort: 'new', list: false, sel: new Set() };
const re = () => emit('repanel');
const items = () => [...S.assets.values()].filter((a) => ['video', 'image', 'audio', 'seq'].includes(a.kind) && !a.hidden && !a.synth && !(a.kind === 'seq' && !seqs().some((q) => q.id === a.seq)) && (!a.demo || S.P.demo || seqs().some((q) => q.clips.some((c) => c.asset === a.id))));
export const usesOf = (id) => seqs().reduce((n, P) => n + P.clips.filter((c) => c.asset === id && !(c.type === 'audio' && c.link)).length, 0);
const kindN = { video: '動画', image: '写真', audio: '音', seq: 'シーケンス' }, icoOf = { video: 'film', image: 'image', audio: 'music', seq: 'rows-3' };
/** 見本の小さな絵 */
export function thumb(a, cv, w = 150, hh = 150) {
  cv.width = w; cv.height = hh; const g = cv.getContext('2d'), s = a.kind === 'image' ? a.cv : a.thumbs?.cv, W = a.kind === 'image' ? a.w : a.thumbs?.tw, H = a.kind === 'image' ? a.h : a.thumbs?.th; g.fillStyle = '#2a2a2d'; g.fillRect(0, 0, w, hh);
  if (a.kind === 'audio' && a.peaks) { g.fillStyle = '#6fa8df'; const n = 40, p = a.peaks; for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor((i / n) * p.length), e = Math.floor(((i + 1) / n) * p.length); j < e; j++) m = Math.max(m, p[j]); const y = Math.max(2, m * hh * 0.7); g.fillRect((i / n) * w + 1, (hh - y) / 2, w / n - 2, y); } return; }
  if (!s || !W) return; const k = Math.max(w / W, hh / H), sx = a.kind === 'image' ? 0 : a._ph ? (a._ph % a.thumbs.cols) * W : 0, sy = a.kind === 'image' ? 0 : a._ph ? Math.floor(a._ph / a.thumbs.cols) * H : 0; g.drawImage(s, sx, sy, W, H, (w - W * k) / 2, (hh - H * k) / 2, W * k, H * k);
}
const words = (a) => (a.asr?.words || []).map((w) => w.t || w.w || '').join('');
/** 名前か、文字起こしの中身で探す */
const match = (a, q) => (a.name + ' ' + kindN[a.kind] + ' ' + words(a)).toLowerCase().includes(q);
const SORT = { new: '追加した順', name: '名前', kind: '種類', dur: '長さ', used: '使った数' };
function order(l) { const f = { name: (a, b) => a.name.localeCompare(b.name, 'ja'), kind: (a, b) => a.kind.localeCompare(b.kind), dur: (a, b) => (b.dur || 0) - (a.dur || 0), used: (a, b) => usesOf(b.id) - usesOf(a.id) }[V.sort]; return f ? l.sort(f) : l; }

/** 選んだ素材をタイムラインへ */
export function put(how) {
  const l = [...V.sel].map((i) => S.assets.get(i)).filter((a) => a && !loops(a)); if (!l.length) return toast(V.sel.size ? 'このシーケンスは、自分の中には置けません' : '素材を選んでください'); let last = null;
  edit({ insert: '挿入', over: '上書き', stack: '重ねる', end: '末尾に追加' }[how], () => { let t = S.t; for (const a of l) { const bgm = a.kind === 'audio' && a.dur > 20 && !S.P.clips.some((x) => x.role === 'bgm') && how !== 'over' && how !== 'insert', c = clipFromAsset(a, bgm ? { role: 'bgm', duck: true, vol: 0.8 } : {}); if (bgm) { c.start = 0; insert(c); } else { place(c, how, t, how === 'stack' ? null : patchOf(a.kind === 'audio' ? 'a' : 'v')?.id); if (how !== 'end') { hold(); t += c.dur; } } last = c; } }); if (last) { select(last.id); if (how !== 'end') emit('seek', how === 'stack' ? last.start : end(last)); emit('added'); }
}
async function addBin() { const n = await dialog({ title: '新しいフォルダ', input: 'フォルダ', ok: '作る' }); if (!n?.trim()) return; const b = { id: uid('b'), name: n.trim(), up: V.cur }; bins().bins.push(b); for (const i of V.sel) bins().at[i] = b.id; V.sel.clear(); emit('pj'); re(); }
function rename(a) { return dialog({ title: '名前を変更', input: a.name }).then((n) => { if (!n?.trim()) return; a.name = n.trim(); if (a.kind === 'seq') { const P = seqs().find((q) => q.id === a.seq); if (P) P.name = a.name; emit('named'); } emit('pj'); re(); }); }
function drop(ids) { const l = ids.filter((i) => S.assets.has(i)), used = l.reduce((n, i) => n + usesOf(i), 0); const go = () => { for (const i of l) { const a = S.assets.get(i); if (a.kind === 'seq') { if (a.seq === S.P.id) continue; S.seqs = S.seqs.filter((q) => q.id !== a.seq); } a.hidden = true; for (const P of seqs()) P.clips = P.clips.filter((c) => c.asset !== i); } V.sel.clear(); edit('素材を削除', () => { hold(); S.P.sync = (S.P.sync || 0) + 1; }); emit('pj'); re(); }; if (used) dialog({ title: '使っている素材です', body: `タイムラインの${used}か所からも消えます。`, ok: '削除', danger: true }).then((ok) => ok && go()); else go(); }
export function dropUnused() { const l = items().filter((a) => a.kind !== 'seq' && !usesOf(a.id)); if (!l.length) return toast('使っていない素材はありません'); drop(l.map((a) => a.id)); toast(`${l.length}個を片づけました`); }
const menuFor = (a, x, y) => popMenu({ x, y, title: a.name, items: [a.kind === 'seq' ? ['タイムラインで開く', '', () => emit('openseq', a.seq)] : ['ソースで開く', '', () => emit('source', a.id)], ['挿入', '', () => put('insert')], ['上書き', '', () => put('over')], ['上に重ねる', '', () => put('stack')], ['末尾に追加', '', () => put('end')], 0, ['名前を変更…', '', () => rename(a)], { sub: 'フォルダへ移す', items: [['（一番上）', bins().at[a.id] ? '' : '✓', () => mv(null)], ...bins().bins.map((b) => [b.name, bins().at[a.id] === b.id ? '✓' : '', () => mv(b.id)])] }, a.kind === 'video' ? ['軽い動画を作って編集を速くする', a.proxy ? '✓' : '', () => emit('proxy', a.id)] : null, a.kind !== 'audio' && a.kind !== 'seq' ? ['この素材に合わせた新しいシーケンス', '', () => emit('newseq', { from: a.id })] : null, ['使っている所を選ぶ', `${usesOf(a.id)}か所`, () => { select(S.P.clips.filter((c) => c.asset === a.id).map((c) => c.id)); const c = selected(); if (c) emit('seek', c.start); }], 0, ['削除', '', () => drop([...V.sel])]].filter((q) => q !== null) });
const mv = (b) => { for (const i of V.sel) { if (b) bins().at[i] = b; else delete bins().at[i]; } emit('pj'); re(); };

function pick(a, e, el) {
  if (el._drag) return; if (e.shiftKey || e.ctrlKey || e.metaKey || S.multi) { if (V.sel.has(a.id)) V.sel.delete(a.id); else V.sel.add(a.id); } else { const again = V.sel.has(a.id) && V.sel.size === 1; V.sel.clear(); if (!again || e.pointerType !== 'touch') V.sel.add(a.id); }
  if (V.sel.size === 1 && matchMedia('(min-width:1000px)').matches && a.kind !== 'seq') { if (Src.id !== a.id) emit('source', a.id); } re();
}
function files(root) {
  const B = bins(), q = V.q.trim().toLowerCase(), up = (id) => B.bins.find((b) => b.id === id)?.up || null, l = order(items().filter((a) => (q ? match(a, q) : (B.at[a.id] || null) === V.cur))), dirs = q ? [] : B.bins.filter((b) => (b.up || null) === V.cur);
  if (V.cur) { const path = []; for (let i = V.cur; i; i = up(i)) path.unshift(B.bins.find((b) => b.id === i)); root.append(h('div', { class: 'crumb' }, h('button', { onclick: () => { V.cur = null; re(); } }, 'プロジェクト'), ...path.map((b) => [' › ', h('button', { onclick: () => { V.cur = b.id; re(); } }, b.name)]))); }
  if (!l.length && !dirs.length) { root.append(h('div', { class: 'empty' }, btn('動画・写真・音楽を読み込む', () => $('#file').click(), { i: 'plus', cls: 'pri big' }), note(q ? '見つかりませんでした。' : 'ファイルはこの端末の中だけで処理し、どこにも送りません。'))); return; }
  const box = h('div', { class: V.list ? 'blist' : 'cards bcards' });
  for (const b of dirs) { const n = Object.values(B.at).filter((x) => x === b.id).length, el = h('button', { class: V.list ? 'brow' : 'card', onclick: () => { V.cur = b.id; V.sel.clear(); re(); }, oncontextmenu: (e) => { e.preventDefault(); popMenu({ x: e.clientX, y: e.clientY, items: [['名前を変更…', '', async () => { const m = await dialog({ title: 'フォルダの名前', input: b.name }); if (m) { b.name = m; emit('pj'); re(); } }], ['フォルダを消す（中身は残す）', '', () => { B.bins = B.bins.filter((x) => x !== b); for (const k in B.at) if (B.at[k] === b.id) { if (b.up) B.at[k] = b.up; else delete B.at[k]; } emit('pj'); re(); }]] }); } }, V.list ? ico('folder', 18) : h('span', { class: 'th' }, ico('folder', 28)), h('span', { class: 'bn' }, b.name), V.list ? h('small', {}, `${n}個`) : null); box.append(el); }
  for (const a of l) {
    const u = usesOf(a.id), cv = h('canvas', { width: 10, height: 10 }), on_ = V.sel.has(a.id), sub = a.kind === 'image' ? `${a.w}×${a.h}` : tc(a.dur || 0, 0), el = h('button', { class: V.list ? 'brow' : 'card', 'aria-pressed': on_, onclick: (e) => pick(a, e, el), ondblclick: () => (a.kind === 'seq' ? emit('openseq', a.seq) : matchMedia('(min-width:1000px)').matches ? (V.sel.clear(), V.sel.add(a.id), put('end')) : emit('source', a.id)), oncontextmenu: (e) => { e.preventDefault(); if (el._drag) return; if (!V.sel.has(a.id)) { V.sel.clear(); V.sel.add(a.id); } menuFor(a, e.clientX, e.clientY); } });
    if (V.list) { el.append(h('span', { class: 'bt' }, cv), h('span', { class: 'bn' }, a.name), h('small', {}, sub), h('small', { class: 'bk' }, u ? `${u}回` : '—')); thumb(a, cv, 72, 44); } else { el.append(h('span', { class: 'th' }, cv, h('i', { class: 'bd' }, sub), h('i', { class: 'bi' + (u ? ' used' : '') }, ico(icoOf[a.kind], 11))), h('span', {}, a.name)); thumb(a, cv, 150, 100); if (a.kind === 'video' && matchMedia('(hover:hover)').matches) el.onpointermove = (e) => { const r = el.getBoundingClientRect(); a._ph = clamp(Math.floor(((e.clientX - r.left) / r.width) * (a.thumbs?.done || 1)), 0, (a.thumbs?.done || 1) - 1); thumb(a, cv, 150, 100); }; }
    carry(el, 'asset', a.id, () => a.name); box.append(el);
  }
  root.append(box);
  if (V.sel.size) { const one = V.sel.size === 1 && S.assets.get([...V.sel][0]), b = (t, f, c = '') => h('button', { class: 'btn sm ' + c, onclick: f }, t); root.append(h('div', { class: 'bfoot' }, V.sel.size > 1 ? h('span', {}, `${V.sel.size}個`) : null, b('末尾に追加', () => put('end'), 'pri'), b('挿入', () => put('insert')), b('上書き', () => put('over')), b('重ねる', () => put('stack')), one && one.kind !== 'seq' ? b('ソース', () => emit('source', one.id)) : null, h('button', { class: 'ib s', 'aria-label': 'ほかの操作', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); menuFor(one || S.assets.get([...V.sel][0]), r.left, r.top); } }, ico('ellipsis', 17)))); }
}
const NEW = ['new.seq', 'new.adjust', 'new.title', 'new.matte', 'new.black', 'new.bars', 'new.count', 0, 'new.bin', 'bin.clean'];
const old = PANELS.media.render;
PANELS.media.render = (root) => {
  if (S.mode === 'image' || S.simple) return old(root); const tab = (root._tab ||= 'dev'); root.classList.add('binp');
  const ib = (i, n, f, on_) => h('button', { class: 'tb', 'aria-label': n, title: n, 'aria-pressed': on_ === undefined ? null : !!on_, onclick: f }, ico(i, 16)), dev = tab === 'dev';
  root.append(h('div', { class: 'bbar' }, seg([['dev', '素材'], ['gen', '背景'], ...(inClaude() ? [['adobe', 'Adobe']] : [])], () => root._tab, (v) => { root._tab = v; re(); }), h('span', { class: 'sp' }), dev ? [ib('download', '読み込む', () => $('#file').click()), ib('plus', '新しく作る', (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.right, y: r.bottom + 2, right: true, title: '新規項目', items: NEW }); }), ib('search', '探す', () => { V.find = !V.find; if (!V.find) V.q = ''; re(); if (V.find) requestAnimationFrame(() => $('#binq')?.focus()); }, V.find), ib(V.list ? 'layout-grid' : 'list', V.list ? '絵で並べる' : '一覧で並べる', () => { V.list = !V.list; re(); }), ib('funnel', '並べ替え', (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.right, y: r.bottom + 2, right: true, title: '並べ替え', items: Object.entries(SORT).map(([k, n]) => [n, V.sort === k ? '✓' : '', () => { V.sort = k; re(); }]) }); })] : null));
  if (dev) { if (V.find) root.append(h('input', { id: 'binq', type: 'search', value: V.q, placeholder: '名前や、話した言葉で探す', 'aria-label': '素材を探す', oninput: (e) => { V.q = e.target.value; const p = e.target.selectionStart; re(); requestAnimationFrame(() => { const i = $('#binq'); if (i) { i.focus(); i.setSelectionRange(p, p); } }); } })); files(root); return; }
  if (tab === 'adobe') { const b = h('div', { class: 'stack' }); root.append(b); emit('adobe', b); return; }
  const g = {}; for (const k in GEN) (g[GEN[k][1]] ||= []).push(k);
  for (const c of ['風景', 'デザイン', '質感', '無地', 'テスト']) if (g[c]) root.append(h('h3', {}, c), cards(g[c].map((k) => [k, GEN[k][0], (cv) => { const s = genSprite(k, GEN[k][3], 16 / 9, 2, 90); cv.width = s.w; cv.height = s.hh; cv.getContext('2d').drawImage(s.cv, 0, 0, s.w, s.hh, 0, 0, s.w, s.hh); }]), { cls: 'wide', pick: (k) => newGen(k) }));
};
/** 背景や調整レイヤーを、再生位置に置く */
export const newGen = (k, o = {}) => edit(`「${GEN[k][0]}」を追加`, () => { hold(); const c = mk('gen', { gen: k, dur: o.dur || 5, name: o.name || GEN[k][0], gp: o.gp, start: S.t }), m = S.P.clips.some((x) => x.track === 'main' && S.t < end(x) && S.t + c.dur > x.start); if (m) { c.track = lane(S.P, 'overlay', c.start, c.dur, c.id); c._moved = true; S.P.clips.push(c); } else place(c, 'over', S.t, 'main'); S.sel = [c.id]; return c; });
on('commands', (C) => {
  C('new.bin', '新しいフォルダ…', 'Ctrl+B', addBin); C('bin.clean', '使っていない素材を片づける', '', dropUnused);
  C('new.adjust', '調整レイヤー', '', () => { edit('調整レイヤー', () => { hold(); const c = insert(mk('adjust', { start: S.t, dur: 5, name: '調整レイヤー' })); S.sel = [c.id]; }); emit('panel', 'grade'); });
  C('new.matte', 'カラーマット…', '', async () => { const i = h('input', { type: 'color', value: '#1d3557', 'aria-label': '色', style: 'width:100%;height:60px' }); if (await dialog({ title: 'カラーマット', body: i, ok: '作る' })) newGen('solid', { gp: { c1: i.value }, name: 'カラーマット' }); });
  C('new.black', 'ブラック', '', () => newGen('solid', { gp: { c1: '#000000' }, name: 'ブラック' })); C('new.bars', 'カラーバーとトーン', '', () => { newGen('bars', { name: 'カラーバー' }); tone(); }); C('new.count', 'カウントダウン', '', () => newGen('count', { dur: 6, name: 'カウントダウン' }));
  C('new.title', '文字', '', () => { import('./actions.js').then((m) => { m.addText('テキスト', 'outline', { start: S.t }); emit('panel', 'textedit'); }); }); C('new.seq', 'シーケンス…', 'Ctrl+N', () => emit('newseq', {}));
});
/** 基準の音（1kHz） */
async function tone() { const { sfxAsset, SFX } = await import('./audio.js'); SFX.tone1k ||= ['1kHzトーン', 5, (t) => Math.sin(6283.185 * t) * 0.1]; const a = sfxAsset('tone1k'), b = selected(); edit('トーンを追加', () => { hold(); const c = place(clipFromAsset(a, { len: 5 }), 'stack', b?.start ?? S.t); c.vol = 1; }); }
export { addGen, asset, canvasAsset, duration, get, isMedia, round, run, vTracks };
