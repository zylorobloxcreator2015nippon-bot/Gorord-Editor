// 画面の枠組み：プロ配置（自由に並べるパネル）、メニュー、ツール、再生バー。画像モードは左右のドックと下のツール
import { $, $$, S, h, ico, icon, clamp, cssv, debounce, dialog, emit, on, tcf, parseTc, toast, inClaude } from './util.js';
import { H, aTracks, asset, clipAt, duration, edit, end, get, hasBoard, hold, isMedia, live, mains, restore, select, selected, seqTabs, split, toMain, toOverlay, track, trackName, vTracks } from './project.js';
import { Stage, layout, resetView, setMode, zoomView } from './stage.js';
import { LABELS, Lane, VTOOLS, fitZoom, label, patchOf, reveal, setVTool, showClip, targeted, toView, zoomAt } from './timeline.js';
import { PANELS } from './panels.js';
import { autoColor, cutSilence, detachAudio, freezeFrame, kenBurns, snapToBeats } from './actions.js';
import * as Ed from './edits.js';
import { Act, B, Sel, TOOLS, hasSel, layerName, newDialog, renderLayers, renderOpts, setTool } from './image.js';
import { closeLog } from './agent.js';
import { Src, markSource, openSource, pauseSource, seekSource, sendSource, sourceView, toggleSource } from './source.js';
import { chips, note, prop, slider } from './ui.js';
import { BLENDS } from './gl.js';
import { plain } from './text.js';
import { stopPreview, Clock } from './audio.js';
import * as Dock from './dock.js';
import { CMD, MAC, closePop, cmd, keyDialog, keyText, popMenu, popOpen, popOwner, run, runKey } from './cmd.js';

export const App = {}; // main.js が play, pause, seek などを入れる
export const wide = matchMedia('(min-width:1000px)');
const app = $('#app');
/** 動画モードのプロ配置か（かんたん表示と画像モードでは使わない） */
export const docked = () => S.mode === 'video' && !S.simple;

// ---- 追加のパネル ----
PANELS.src = { t: 'ソース', i: 'picture-in-picture-2', render: (r) => { r.classList.add('flush'); r.append(sourceView()); }, leave: pauseSource };
PANELS.history = { t: 'ヒストリー', i: 'history', render: (r) => { r.append(h('div', { class: 'hist' }, H.list.map((x, i) => h('button', { 'aria-current': i === H.i, class: i > H.i ? 'fut' : '', onclick: () => { restore(i); emit('resize'); emit('repanel'); } }, x.label)).reverse())); } };
PANELS.info = { t: '情報', i: 'info', render: (r) => { const c = selected(), P = S.P, a = c && asset(c), F = P.fps, L = [['シーケンス', P.name], ['画面', `${P.w}×${P.h}　${F}fps`], ['長さ', tcf(duration(P), F)], ['段', `映像 ${vTracks(P).length}　音声 ${aTracks(P).length}`], ['クリップ', `${P.clips.length}個`]]; if (c) L.push(0, ['選択中', label(c) || '—'], ['段', trackName(c.track, P)], ['始まり', tcf(c.start, F)], ['終わり', tcf(end(c), F)], ['長さ', tcf(c.dur, F)], a?.w ? ['素材', `${a.w}×${a.h}${a.fps ? `　${Math.round(a.fps * 100) / 100}fps` : ''}`] : null, c.in !== undefined ? ['使う範囲', `${tcf(c.in, F)} – ${tcf(c.in + c.len, F)}`] : null); r.append(h('dl', { class: 'info' }, L.filter((x) => x !== null).map((x) => (x ? [h('dt', {}, x[0]), h('dd', {}, x[1])] : h('hr'))))); } };
PANELS.brushcolor = { t: '描く色', i: 'palette', render: (r) => import('./ui.js').then((u) => r.replaceChildren(u.colors('色', () => B.color, (v) => { B.color = v; rail(); emit('opts'); }))) };
const row = (i, t, f, d) => h('button', { class: 'item', onclick: f }, ico(i, 22), h('div', {}, h('b', {}, t), d ? h('small', {}, d) : null));
PANELS.addlayer = { t: 'レイヤーを追加', i: 'plus', lib: 1, render: (r) => { const tab = (id, k, v) => () => { for (const w of ['a', 'b', 's']) rootOf(id, w)._tab = v; openPanel(id); }; r.append(h('div', { class: 'list' }, row('image', '写真を重ねる', () => $('#file').click(), 'この端末から選びます'), row('type', '文字', () => openPanel('text'), '袋文字や筆文字など'), row('shapes', '図形・スタンプ', () => openPanel('text2'), '矢印、吹き出し、集中線など'), row('sliders-horizontal', '調整レイヤー', () => { Act.adjust(); openPanel('grade'); }, '下の絵をまとめて色調整'), row('sparkles', '効果', () => openPanel('fx'), '粒子、光漏れ、コミックなど'), row('images', '背景', tab('media', '_tab', 'gen'), '風景や和柄、グラデーション'), inClaude() && row('cloud', 'Adobeから', tab('media', '_tab', 'adobe'), 'StockやLightroomの写真'), row('square-stack', '全部を1枚にまとめる', () => { Act.merge(); closePanel(); }, 'レイヤーを統合します'))); } };
PANELS.layer = { t: 'レイヤー', i: 'layers', render: (r) => { const c = selected(); if (!c) return; r.append(prop(c, 'op', { label: '不透明度', min: 0, max: 1, def: 1, fmt: (v) => Math.round(v * 100) + '%' }), h('div', { class: 'list' }, row('pencil', '名前を変更', async () => { const n = await dialog({ title: 'レイヤーの名前', input: layerName(c) }); if (n) edit('名前を変更', () => { get(c.id).name = n; }); }), row('arrow-up', 'ひとつ前面へ', Act.up), row('arrow-down', 'ひとつ背面へ', Act.down), row(c.lock ? 'lock-open' : 'lock', c.lock ? 'ロックを外す' : '動かないようにロック', () => edit('ロック', () => { const q = get(c.id); q.lock = !q.lock; })), row('copy', '複製', Act.dup), row('square-stack', '全部を1枚にまとめる', () => { Act.merge(); closePanel(); }), row('trash-2', '削除', () => rmLayer(c)))); } };
const rmLayer = (c) => edit('レイヤーを削除', (P) => { P.clips = P.clips.filter((q) => q.id !== c.id); });

// ---- パネルの器 ----
const roots = {}; let sheet = null;
export const rootOf = (id, w) => (roots[w + id] ||= h('div', { class: 'pb pb-' + id }));
function fill(id, w) { const r = rootOf(id, w), p = PANELS[id], y = r.scrollTop; if (id === 'src' && r.firstChild) { sourceView(); return r; } r.replaceChildren(); try { p.render(r); } catch (e) { console.error(id, e); r.append(note('この画面を表示できませんでした')); } r.scrollTop = y; if (y) requestAnimationFrame(() => { r.scrollTop = y; }); return r; }
const tabTo = (id, v) => { for (const w of ['a', 'b', 's', 'd']) rootOf(id, w)._tab = v; };

// ---- 左右のドック（広い画面の画像モード） ----
const DOCK = { a: ['clip', 'grade', 'look', 'fx', 'text', 'media'], b: ['layers', 'history'] };
const NAME = { clip: { video: 'プロパティ', image: 'プロパティ' }, grade: { video: 'カラー', image: '色調整' }, layers: 'レイヤー', media: { video: 'プロジェクト', image: '素材' }, fx: { video: 'エフェクト', image: '効果' }, text: { video: 'グラフィック', image: '文字' }, trans: { video: 'トランジション', image: '切り替え' }, look: { video: 'ルック', image: 'フィルター' }, audio: { video: 'BGM・効果音', image: '音' } }, tabName = (id) => { const n = NAME[id]; return typeof n === 'string' ? n : n?.[S.mode] || PANELS[id].t; };
const cur = { a: 'clip', b: 'layers' }, elOf = (k) => $(k === 'a' ? '#insp' : '#lib'), imgDock = () => S.mode === 'image' && wide.matches;
function drawDock(k) {
  if (!imgDock() || !S.P) return; const id = cur[k], el = elOf(k), x = el.querySelector('.tabs')?.scrollLeft || 0;
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, DOCK[k].map((i) => h('button', { role: 'tab', 'aria-selected': i === id, onclick: () => showDock(i) }, tabName(i)))), body = id === 'clip' ? inspector() : id === 'layers' ? layersDock() : fill(id, k);
  el.replaceChildren(tabs, body); tabs.scrollLeft = x; const on_ = tabs.querySelector('[aria-selected=true]').getBoundingClientRect(), tr = tabs.getBoundingClientRect(); if (on_.right > tr.right) tabs.scrollLeft += on_.right - tr.right + 16; else if (on_.left < tr.left) tabs.scrollLeft -= tr.left - on_.left + 16;
}
export function showDock(id) { if (docked()) return Dock.show(id); const k = DOCK.a.includes(id) ? 'a' : DOCK.b.includes(id) ? 'b' : null; if (!k) return false; if (cur[k] !== id) { PANELS[cur[k]]?.leave?.(); if (cur[k] === 'clip') shutSecs(); stopPreview(); } cur[k] = id; drawDock(k); return true; }
const box = () => rootOf('clip', docked() ? 'd' : 'a'), shutSecs = () => $$('details.sec[open]', box()).forEach((d) => { if (PANELS[d.dataset.p].leave) { d.open = false; PANELS[d.dataset.p].leave(); } });

// ---- クリップ設定（選んだものに合わせて並ぶ） ----
const SEC = { video: { media: ['transform', 'blend', 'speed', 'vol', 'cut', 'mask', 'key', 'anim', 'crop'], text: ['textedit', 'transform', 'blend', 'mask'], shape: ['shapecolor', 'transform', 'anim', 'blend'], gfx: ['gfxedit', 'transform', 'blend', 'mask'], audio: ['vol', 'speed'], fx: ['mask', 'blend'], adjust: ['mask', 'blend'], none: ['ratio'] }, image: { media: ['transform', 'blend', 'cut', 'mask', 'key'], text: ['textedit', 'transform', 'blend'], shape: ['shapecolor', 'transform', 'blend'], fx: ['mask', 'blend'], adjust: ['mask', 'blend'], none: ['ratio'] } };
const opened = new Set(['transform', 'gfxedit', 'textedit', 'ratio', 'vol', 'shapecolor']);
const clipKey = () => { const c = selected(); return [S.mode, S.P?.id, c?.id, c?.type, c?.asset].join(); };
/** 開いている項目の中身だけを描き直す */
const refill = () => $$('details.sec[open]', box()).forEach((d) => { if (d.querySelector('.pb')) fill(d.dataset.p, 'i'); });
function inspector() {
  const c = selected(), k = !c ? 'none' : isMedia(c) ? 'media' : c.type, r = box(), y = r.scrollTop, key = clipKey(); r.className = 'acc';
  if (r._key === key && r.firstChild) return r;
  if (r._key) for (const d of r.querySelectorAll('details.sec[open]')) PANELS[d.dataset.p]?.leave?.(); r._key = key;
  const ids = (SEC[S.mode][k] || []).filter((x) => (x !== 'crop' && x !== 'cut' && x !== 'key') || c.type !== 'gen').filter((x) => x !== 'speed' || ['video', 'audio', 'gen'].includes(c?.type)).filter((x) => x !== 'vol' || ['video', 'audio'].includes(c?.type));
  const name = !c ? (S.mode === 'image' ? 'キャンバス' : 'プロジェクト') : S.mode === 'image' ? layerName(c) : c.type === 'text' ? plain(c.text.str).replace(/\n/g, ' ') : c.name || (c.type === 'fx' ? '効果' : c.type === 'adjust' ? '色調整' : '選択中');
  r.replaceChildren(h('div', { class: 'who' }, h('b', {}, name), c && S.mode === 'video' ? h('span', {}, tcf(c.dur, S.P.fps).slice(3)) : null), ...ids.map((id) => { const lv = PANELS[id].leave, d = h('details', { class: 'sec', open: opened.has(id) && !lv, data: { p: id }, ontoggle: () => { if (d.open) { opened.add(id); if (!d.querySelector('.pb')) d.append(fill(id, 'i')); } else { opened.delete(id); lv?.(); d.querySelector('.pb')?.remove(); } } }, h('summary', {}, PANELS[id].t)); if (d.open) d.append(fill(id, 'i')); return d; }));
  if (y) requestAnimationFrame(() => { r.scrollTop = y; }); return r;
}
/** レイヤーのドック：合成方法、不透明度、一覧、よく使う操作 */
function layersDock() {
  const r = rootOf('layers', 'b'), c = selected(); r.className = 'ldock';
  const sel = h('select', { 'aria-label': '描画モード', disabled: !c, onchange: () => edit('描画モード', () => { get(c.id).blend = sel.value; }) }, Object.entries(BLENDS).map(([k, n]) => h('option', { value: k, selected: (c?.blend || 'normal') === k }, n))), ib = (i, l, f, off) => h('button', { class: 'ib s', 'aria-label': l, title: l, disabled: !!off, onclick: f }, ico(i, 17)), list = h('div', { class: 'llist' });
  r.replaceChildren(h('div', { class: 'lhead' }, sel, c ? prop(c, 'op', { label: '不透明度', min: 0, max: 1, def: 1, fmt: (v) => Math.round(v * 100) + '%' }) : null), list, h('div', { class: 'lfoot' }, ib('sparkles', '効果を重ねる', () => showDock('fx')), ib('circle-dot', '選択範囲をマスクにする', Act.mask, !c || !hasSel()), ib('contrast', '調整レイヤー', () => { Act.adjust(); showDock('grade'); }), ib('type', '文字を追加', () => openPanel('text')), ib('square-plus', '塗りのレイヤー', () => Act.fill()), ib('image', '写真を重ねる', () => $('#file').click()), ib('trash-2', '削除', () => c && rmLayer(c), !c)));
  renderLayers(null, list); return r;
}


// ---- プロ配置 ----
const prog = h('div', { id: 'prog' }), work = $('#work');
const small = () => !wide.matches, shape = () => (wide.matches ? 'w' : innerHeight < 540 && innerWidth > innerHeight ? 'l' : innerWidth >= 700 ? 't' : 'p');
const { G, T_, row: Row, col: Col } = Dock, TL = () => Row([1], T_('tools'), G('timeline'), T_('meters'));
const ALL = ['media', 'fx', 'trans', 'fxctl', 'clip', 'grade', 'text', 'sound', 'audio', 'script', 'look', 'mixer', 'scopes', 'markers', 'auto', 'history', 'info'], first = (id, l = ALL) => ({ g: [...l], a: id });
/** 作業ごとの並び [名前, 広い画面, スマホで最初に出すパネル, スマホの高さの割合] */
const WS = {
  edit: ['編集', () => Col([0.56, 0.44], Row([0.5, 0.5], G('src', 'fxctl', 'clip', 'mixer', 'script'), G('program')), Row([0.27, 0.73], G('media', 'fx', 'trans', 'text', 'audio', 'markers', 'history', 'info', 'auto'), TL())), 'media', [0.39, 0.18, 0.43]],
  color: ['カラー', () => Col([0.62, 0.38], Row([0.27, 0.45, 0.28], G('scopes', 'fxctl', 'src'), G('program'), G('grade', 'look', 'clip')), Row([0.22, 0.78], G('media', 'fx', 'history'), TL())), 'grade', [0.4, 0.36, 0.24]],
  fx: ['エフェクト', () => Col([0.6, 0.4], Row([0.36, 0.4, 0.24], G('fxctl', 'src', 'clip'), G('program'), G('fx', 'trans', 'media', 'history')), TL()), 'fx', [0.38, 0.35, 0.27]],
  audio: ['オーディオ', () => Col([0.56, 0.44], Row([0.36, 0.38, 0.26], G('mixer', 'fxctl', 'src'), G('program'), G('sound', 'audio', 'media')), TL()), 'sound', [0.27, 0.36, 0.37]],
  text: ['グラフィック', () => Col([0.6, 0.4], Row([0.3, 0.42, 0.28], G('src', 'fxctl', 'media'), G('program'), G('text', 'clip', 'look')), TL()), 'text', [0.4, 0.35, 0.25]],
  script: ['文字起こし', () => Col([0.62, 0.38], Row([0.42, 0.58], G('script', 'src', 'media'), G('program')), TL()), 'script', [0.3, 0.44, 0.26]],
};
S.ws = 'edit';
const preset = (id) => { const w = WS[id], k = shape(); if (k === 'w') return w[1](); if (k === 'l') return Col([0.54, 0.46], Row([0.44, 0.56], first(w[2], ['src', ...ALL]), G('program')), TL()); if (k === 't') return Col([0.42, 0.2, 0.38], Row([0.5, 0.5], G('src', 'fxctl', 'clip'), G('program')), first(['fxctl', 'clip'].includes(w[2]) ? 'media' : w[2], ALL.filter((x) => !['fxctl', 'clip'].includes(x))), TL()); return Col([...w[3]], G('program', 'src'), first(w[2]), TL()); };
const pn = (id, o = {}) => Dock.panel(id, { t: () => tabName(id), el: () => (id === 'clip' ? inspector() : fill(id, 'd')), leave: () => { PANELS[id]?.leave?.(); if (id === 'clip') shutSecs(); if (id === 'audio') stopPreview(); if (id === 'src') Src.focus = false; }, ...o });
/** 画面のあいだを移し替える部品。組み替えの途中で外れていても見失わないように持っておく */
const NODE = Object.fromEntries(['stage', 'bar', 'tl', 'rail', 'meter'].map((k) => [k, $('#' + k)]));
const park = h('div', { id: 'park', hidden: true });
/** 今の並びに出ていない部品は、見えない所に置いておく */
on('dockdrawn', () => { if (!park.isConnected) document.body.append(park); for (const n of [prog, NODE.tl, NODE.rail, NODE.meter]) if (!n.isConnected) park.append(n); });
function regs() {
  pn('src', { t: () => (S.assets.get(Src.id) ? `ソース：${S.assets.get(Src.id).name}` : 'ソース') });
  Dock.panel('program', { t: () => `プログラム：${S.P?.name || ''}`, fixed: true, el: () => { prog.append(NODE.stage, NODE.bar); return prog; }, side: resBtn });
  Dock.panel('timeline', { t: 'タイムライン', fixed: true, el: () => NODE.tl, tabs: () => seqTabs() });
  Dock.panel('tools', { thin: 1, el: () => NODE.rail }); Dock.panel('meters', { thin: 1, el: () => NODE.meter });
  for (const id of ALL) if (PANELS[id] || id === 'clip') pn(id);
}
let wsKey = '';
/** 画面に合わせてプロ配置を組み立てる。戻すときは部品を元の場所へ返す */
export function dockUp(fresh) {
  const on_ = docked(); app.classList.toggle('docked', on_); work.hidden = !on_; const mb = $('#menubar'); if (on_ && small()) { if (mb.parentNode !== app) $('#top').after(mb); } else if (mb.parentNode !== $('#top')) $('#modes').after(mb);
  if (!on_) { if (wsKey) { Dock.unmount(); wsKey = ''; } for (const n of Object.values(NODE)) if (n.parentNode !== app) app.append(n); layout(); return; }
  const k = shape() + ':' + S.ws; Dock.mount(work, { keep: small() ? 'program' : null }); if (k !== wsKey || fresh) { wsKey = k; Dock.load(k, preset(S.ws), fresh); } else Dock.draw();
}
export function setWs(id, keep) { S.ws = id; if (docked() && !keep) dockUp(); wsbar(); tools(); }
function wsbar() { const el = $('#wsbar'); if (S.mode === 'image') { el.replaceChildren(); return; } if (innerWidth < 1500) { el.replaceChildren(h('button', { class: 'wsb', 'aria-label': '作業の切り替え', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.right, y: r.bottom + 4, right: true, title: 'ワークスペース', items: [...Object.entries(WS).map(([k, [t]]) => [t, S.ws === k ? '✓' : '', () => setWs(k)]), 0, 'ws.reset', ...(small() ? ['view.simple'] : [])] }); } }, ico('layout-dashboard', 17), h('span', {}, WS[S.ws][0]))); return; } el.replaceChildren(...Object.entries(WS).map(([k, [t]]) => h('button', { role: 'tab', 'aria-selected': S.ws === k, onclick: () => setWs(k) }, t))); }
const HOME = { transform: 1, blend: 1, speed: 1, vol: 1, cut: 1, mask: 1, key: 1, anim: 1, crop: 1, textedit: 1, gfxedit: 1, shapecolor: 1, ratio: 1 };
export function openPanel(id) {
  if (id === 'text2') { id = 'text'; tabTo('text', 'shape'); } if (id === 'caption') { id = 'text'; tabTo('text', 'caption'); } if (id === 'tpl') { id = 'text'; tabTo('text', 'tpl'); } if (id === 'anim' && docked() && selected()?.type === 'text') { id = 'textedit'; tabTo('textedit', 'anim'); rootOf('textedit', 'i')._tab = 'anim'; } if (id === 'sfx') { id = 'audio'; tabTo('audio', 'sfx'); }
  const p = PANELS[id]; if (!p) return; closeLog();
  if (docked()) {
    if (id === 'ratio' && selected()) select([]);
    if (HOME[id]) { opened.add(id); box()._key = null; if (shape() === 'p') Dock.grow('clip', 0.31); Dock.show('clip', ['fxctl', 'media']); const d = $(`details[data-p="${id}"]`, box()); if (d) { if (!d.open) d.open = true; requestAnimationFrame(() => d.scrollIntoView({ block: 'start' })); } return; }
    if (shape() === 'p' && !['media', 'src'].includes(id)) Dock.grow(id, 0.31); if (Dock.isShown(id)) { if (id !== 'src') Dock.refresh(id); return; } Dock.show(id, id === 'src' ? ['program'] : ['media', 'fx']); return;
  }
  if (imgDock()) { if (id === 'addlayer') { quickAdd(); return; } if (showDock(id)) return; cur.a = 'clip'; drawDock('a'); const d = $(`#insp details[data-p="${id}"]`); if (d) { d.open = true; requestAnimationFrame(() => d.scrollIntoView({ block: 'nearest' })); } return; }
  if (sheet && sheet !== id) PANELS[sheet].leave?.();
  sheet = id; const s = $('#sheet'); s.hidden = false; app.classList.add('sheet-open'); app.classList.toggle('tall', !!p.tall || id === 'src');
  s.replaceChildren(h('div', { class: 'ph' }, h('h2', {}, tabName(id)), ibt('undo-2', '元に戻す', App.undo), ibt('check', '閉じる', closePanel)), fill(id, 's')); s.scrollTop = 0;
}
export function closePanel() { if (docked()) { shutSecs(); if (Stage.mode !== 'select') setMode('select'); stopPreview(); return; } if (sheet) { PANELS[sheet].leave?.(); sheet = null; } $('#sheet').hidden = true; app.classList.remove('sheet-open', 'tall'); stopPreview(); }
export const sheetId = () => sheet;
const FREE = new Set(['src', 'program', 'timeline']);
export function repanel() { if (docked()) { for (const id of Dock.shown()) if (!FREE.has(id)) { if (id === 'clip' && box()._key === clipKey()) refill(); else Dock.refresh(id); } return; } if (sheet) fill(sheet, 's'); if (!imgDock()) return; if (cur.a === 'clip' && box()._key === clipKey()) refill(); else drawDock('a'); drawDock('b'); }
/** 履歴やレイヤーなど、編集のたびに変わるところだけ描き直す */
export function refreshDocks() { if (docked()) { for (const id of ['history', 'markers', 'mixer', 'info']) if (Dock.isShown(id)) fill(id, 'd'); return; } if (!imgDock()) { if (sheet === 'history') fill('history', 's'); return; } for (const k of ['a', 'b']) if (['history', 'layers', 'mixer'].includes(cur[k])) drawDock(k); }
export function mediaChanged() { if (docked()) { if (Dock.isShown('media') && !/gen|adobe/.test(rootOf('media', 'd')._tab || '')) fill('media', 'd'); if (Dock.isShown('src') && !Src.id) Dock.refresh('src'); return; } if (sheet === 'media') fill('media', 's'); if (imgDock()) for (const k of ['a', 'b']) if (cur[k] === 'media' && !/gen|adobe/.test(rootOf('media', k)._tab || '')) drawDock(k); }
let lastSel = null;
export function onSelect() {
  const c = selected(), now = c?.id || null, changed = now !== lastSel; lastSel = now; if (changed && c && S.mode === 'video') requestAnimationFrame(() => showClip(c.id));
  if (docked()) {
    for (const id of Dock.shown()) { if (id === 'clip') { if (box()._key !== clipKey()) Dock.refresh('clip'); } else if (['fx', 'trans', 'look', 'grade', 'fxctl', 'sound', 'info'].includes(id) && (changed || id === 'trans')) fill(id, 'd'); }
    tlbar(); return;
  }
  if (sheet) { const p = PANELS[sheet]; if (!p.lib && !['history', 'mixer', 'src', 'brushcolor'].includes(sheet)) { if (!c && !['grade', 'ratio'].includes(sheet)) closePanel(); else fill(sheet, 's'); } }
  if (S.mode === 'video' && changed && c) { const w = c.type === 'audio' ? 'audio' : c.type === 'text' || c.type === 'shape' ? 'text' : c.type === 'fx' ? 'fx' : c.type === 'adjust' ? 'color' : S.ws === 'text' ? 'edit' : S.ws; if (w !== S.ws) S.ws = w; }
  if (imgDock()) { if (cur.a === 'grade' || (cur.a === 'clip' && (box()._key !== clipKey() || !box().isConnected))) drawDock('a'); for (const k of ['a', 'b']) if (['fx', 'look', 'trans', 'layers'].includes(cur[k])) drawDock(k); }
  wsbar(); tools();
  if (S.mode === 'image') { renderLayers($('#layers'), null); renderOpts($('#opts')); }
}

// ---- 下のツール（スマホの画像モードと、かんたん表示） ----
const T = (i, t, f, o = {}) => ({ i, t, f, ...o }), P_ = (id, t, i) => T(i || PANELS[id].i, t || tabName(id), () => openPanel(id));
const { splitHere, deleteSel, cutSide, doCopy, doPaste, doAttrs, doDup, doMark } = Ed;
const still = async (c) => { if (S.t < c.start || S.t > end(c)) App.seek(c.start + c.dur / 2); await freezeFrame(c.id); toast('静止フレームを入れました'); };
const quiet = () => { const v = (selected()?.type === 'video' ? [selected()] : mains().filter((c) => c.type === 'video' && asset(c)?.peaks)); if (!v.length) return toast('声の入った動画がありません'); const r = cutSilence(v.map((c) => c.id)); toast(r.cut > 0.2 ? `${r.cut.toFixed(1)}秒ぶんの間を詰めました` : '詰められる間は見つかりませんでした'); };
const beat = () => { const n = snapToBeats(2); toast(n ? `${n}か所を拍に合わせました` : '先に音楽を追加してください'); };
const auto = async () => { const c = selected(); const n = await autoColor(c && isMedia(c) ? [c.id] : mains().map((x) => x.id)); toast(n ? `${n}クリップを自動補正しました` : '補正できる映像がありません'); };
const layerMove = (c) => edit(c.track === 'main' ? '重ねに移動' : 'メインに移動', () => (c.track === 'main' ? toOverlay : toMain)(c.id));
const slip = () => { const on_ = S.vtool === 'slip'; setVTool(on_ ? 'sel' : 'slip'); toast(on_ ? 'スリップを終わりました' : 'クリップを左右になぞると、使う場面だけがずれます'); };
function toolset() {
  const c = selected();
  if (S.mode === 'image') return [T('plus', '追加', () => openPanel('addlayer')), c?.type === 'text' ? P_('textedit', '文字編集') : null, P_('grade', '色調整'), P_('look'), P_('fx'), c && isMedia(c) && asset(c) && !c.paint ? T('person-standing', '背景削除', () => Act.removeBg(c)) : null, c && !['adjust', 'fx'].includes(c.type) ? P_('transform', '変形') : null, c ? P_('blend') : null, c ? P_('mask') : null, c && isMedia(c) && asset(c) ? P_('cut', 'AI背景') : null, P_('ratio', '大きさ'), P_('history'), c ? T('copy', '複製', Act.dup) : null, c ? T('trash-2', '削除', () => rmLayer(c), { warn: 1 }) : null].filter(Boolean);
  const v = c?.type === 'video', m = c && isMedia(c), md = m && c.type !== 'gen', tx = c?.type === 'text', sh = c?.type === 'shape', au = c?.type === 'audio', sp = T('scissors', '分割', splitHere), dup = T('copy', '複製', doDup), del = T('trash-2', '削除', deleteSel, { warn: 1 }), cp = T('clipboard', 'コピー', doCopy), ps = hasBoard() ? T('clipboard-paste', '貼り付け', doPaste) : null;
  let l;
  switch (S.ws) {
    case 'color': l = [m || c?.type === 'adjust' || !c ? P_('grade', '色調整') : null, P_('look'), T('wand-sparkles', '自動補正', auto), c ? P_('blend') : null, c ? P_('mask', '範囲') : null, hasBoard() && c ? T('clipboard-paste', '設定を貼付', doAttrs) : null, c?.type === 'adjust' ? sp : null, c?.type === 'adjust' ? del : null]; break;
    case 'fx': l = [P_('fx', c?.type === 'fx' ? '強さ' : '効果'), P_('trans'), c && c.type !== 'fx' && !au ? P_('anim') : null, m ? T('zoom-in', '寄る', () => edit('ゆっくり寄る', () => kenBurns(get(c.id), 1))) : null, c && !au ? P_('mask', c.type === 'fx' ? '場所' : 'マスク') : null, m ? P_('key') : null, md ? P_('cut') : null, c && !au ? P_('blend') : null, c?.type === 'fx' ? sp : null, c?.type === 'fx' ? dup : null, c?.type === 'fx' ? del : null]; break;
    case 'audio': l = [v || au ? P_('vol') : null, au ? P_('speed') : null, au ? sp : null, P_('audio', 'BGM'), T('audio-lines', '効果音', () => openPanel('sfx')), v && asset(c)?.peaks ? T('unfold-horizontal', '音を分ける', () => { detachAudio(c.id); toast('音を別の段に分けました'); }) : null, T('scissors-line-dashed', '無音カット', quiet), T('drum', '拍に合わせる', beat), P_('mixer'), au ? dup : null, au ? del : null]; break;
    case 'text': l = [tx ? P_('textedit', '文字編集') : null, c?.type === 'gfx' ? P_('gfxedit', '文字と色') : null, sh ? P_('shapecolor', '色') : null, tx || sh ? P_('transform', '位置') : null, tx || sh ? P_('anim') : null, P_('text', '文字'), T('captions', '字幕', () => openPanel('caption')), P_('script'), T('shapes', '図形', () => openPanel('text2')), tx || sh ? sp : null, tx || sh ? P_('blend') : null, tx || sh ? cp : null, tx || sh ? dup : null, tx || sh ? del : null]; break;
    default: l = [P_('media'), sp, T('arrow-left-to-line', '前を削る', () => cutSide('l')), T('arrow-right-to-line', '後ろを削る', () => cutSide('r')), v || c?.type === 'gen' ? P_('speed') : null, m ? P_('transform', '位置') : null, md ? P_('crop') : null, v ? T('move-horizontal', 'スリップ', slip, { on: S.vtool === 'slip' }) : null, v ? T('snowflake', '静止', () => still(c)) : null, m ? T('layers', c.track === 'main' ? '重ねへ' : 'メインへ', () => layerMove(c)) : null, md ? T('replace', '差し替え', () => App.replaceSel(c)) : null, c ? null : P_('auto'), c ? null : P_('script', '文字で編集'), c ? cp : null, ps, c ? dup : null, T('flag', 'マーカー', doMark), m ? T('image', '画像編集', () => App.toImage()) : null, P_('ratio', '比率'), P_('history'), c ? del : null];
  }
  return l.filter(Boolean);
}
export function tools() {
  if (!S.P) return; if (docked()) { tlbar(); return; } const b = $('#tools'), old = b.querySelector('.trow'), x = old?.scrollLeft || 0, k = S.mode + S.ws + (S.mode === 'image' ? '' : selected()?.id || ''), same = b._k === k; b._k = k;
  const tr = h('div', { class: 'trow' }, toolset().map((t) => h('button', { class: 'tool' + (t.warn ? ' warn' : ''), 'aria-pressed': t.on === undefined ? null : !!t.on, onclick: t.f }, ico(t.i, 21), h('span', {}, t.t))));
  b.replaceChildren(...(S.mode === 'video' ? [h('div', { class: 'wst', role: 'tablist' }, Object.entries(WS).filter(([id]) => id !== 'script').map(([id, [t]]) => h('button', { role: 'tab', 'aria-selected': S.ws === id, onclick: () => setWs(id) }, t)))] : []), tr); tr.scrollLeft = same ? x : 0;
}
/** 縦のツール列。動画はタイムラインの道具、画像は描く・選ぶ道具 */
export function rail() {
  const el = $('#rail'), y = el.scrollTop, KEY = { move: 'V', select: 'M', crop: 'C', brush: 'B', erase: 'E', heal: 'J', clone: 'S', local: 'O', text: 'T', shape: 'U', fill: 'G', hand: 'H' };
  const b = (i, n, k, on_, f, x) => h('button', { class: 'rb', 'aria-label': n, title: k ? `${n}（${k}）` : n, 'aria-pressed': on_, onclick: f, oncontextmenu: x || null }, ico(i, small() && S.mode === 'video' ? 17 : 19));
  el.replaceChildren(...(S.mode === 'image' ? [...TOOLS.map(([k, n, i]) => b(i, n, KEY[k], S.tool === k, () => { setTool(k); hintTool(n); })), h('button', { class: 'rb fg', 'aria-label': '描く色', title: '描く色', onclick: () => (wide.matches ? $('#fgpick').click() : openPanel('brushcolor')) }, h('i', { style: `background:${B.color}` })), h('input', { type: 'color', id: 'fgpick', value: B.color, tabindex: -1, 'aria-hidden': true, oninput: (e) => { B.color = e.target.value; el.querySelector('.fg i').style.background = B.color; } })] : VTOOLS.map(([k, n, i, key, d]) => b(i, n, key, (S.vtool || 'sel') === k, () => { setVTool(k); if (small()) toast(d || `${n}ツール`); })))); el.scrollTop = y;
}
let hT; const hintTool = (n) => { if (wide.matches) return; const e = $('#hint'); e.hidden = false; e.textContent = n; clearTimeout(hT); hT = setTimeout(() => { if (e.textContent === n) e.hidden = true; }, 1100); };
export function onVTool() { rail(); if (S.simple) tools(); if (S.vtool !== 'pen' && Stage.mode === 'pen') setMode('select'); if (S.vtool === 'pen' && docked() && Stage.tools.pen) setMode('pen'); emit('frame'); }
function quickAdd() { const m = h('div', { class: 'menu', onclick: (e) => { if (e.target === m || e.target.closest('.item')) m.remove(); } }), b = h('div', { class: 'pb', style: 'right:10px;left:auto;bottom:70px;top:auto;width:320px' }); PANELS.addlayer.render(b); m.append(b); document.body.append(m); }

// ---- タイムラインの上の帯 ----
const TB = ['|', 'tl.snap', 'tl.link', 'tl.magnet', 'mark.add', '|', 'edit.split', 'trim.l', 'trim.r', 'edit.del', 'edit.rdel', '|', 'edit.copy', 'edit.paste', 'edit.dup', 'clip.speed', 'clip.link', 'clip.on', 'seq.nest', '|', 'tl.bands', 'tl.set'];
export function tlbar() {
  const el = $('#tlbar'); if (!docked()) { el.replaceChildren(); el._k = ''; return; } const c = selected(), key = [S.snap, S.linked, S.magnet, S.bands, S.multi, !!c, c?.off, !!c?.link, small()].join(); if (el._k === key && el.firstChild) return; el._k = key; const x = el.querySelector('.tbs')?.scrollLeft || 0;
  const strip = h('div', { class: 'tbs' }, ...(small() ? ['tl.multi'] : []).concat(TB).map((id) => { if (id === '|') return h('i', { class: 'sepr' }); const q = CMD[id]; if (!q) return null; const on_ = q.on?.(); return h('button', { class: 'tb', 'aria-label': q.n, title: `${q.n}${keyText(id) ? `（${keyText(id)}）` : ''}`, 'aria-pressed': on_ === undefined ? null : !!on_, onclick: (e) => q.f(e) }, ico(q.i || 'square', 16)); }));
  el.replaceChildren(h('button', { class: 'tcb', title: '再生位置を入力', 'aria-label': '再生位置を入力', onclick: askTime }, tcf(S.t, S.P?.fps || 60).slice(small() ? 3 : 0)), strip, h('div', { class: 'tbz' }, ...[['zoom-out', '縮小', () => zoomAt(undefined, 1 / 1.5)], ['expand', '全体を表示', fitZoom], ['zoom-in', '拡大', () => zoomAt(undefined, 1.5)]].map(([i, n, f]) => h('button', { class: 'tb', 'aria-label': `タイムラインを${n}`, title: `タイムラインを${n}`, onclick: f }, ico(i, 16))))); strip.scrollLeft = x;
}

// ---- 再生バー ----
const ibt = (i, l, f, c = '') => h('button', { class: 'ib ' + c, 'aria-label': l, title: l, onclick: f }, ico(i, docked() ? 18 : 20));
export const step = (d) => App.seek(S.t + d / S.P.fps);
export async function askTime() { const v = await dialog({ title: '再生位置を入力', input: tcf(S.t, S.P.fps), ok: '移動' }); if (!v) return; const t = parseTc(v, S.P.fps); if (t === null) toast('時刻を読み取れませんでした。例：00:00:05:00 や 5.2'); else { App.seek(t); reveal(); } }
export function bar() {
  const b = $('#bar'), img = S.mode === 'image'; head(); if (img) { b.hidden = true; return; } b.hidden = false; const v = docked() ? (small() ? 'p' : 'w') : 's';
  if (b._v !== v) { b._v = v; b.className = 'b-' + v; const tm = h('button', { class: 'time', 'aria-label': '再生位置を入力', title: '押すと時刻を入力できます', onclick: askTime }, h('b'), h('i')), play = h('button', { class: 'ib play', onclick: () => run('play.toggle') }), c = (i, id) => ibt(i, `${CMD[id].n}${keyText(id) ? `（${keyText(id)}）` : ''}`, () => run(id));
    if (v === 's') b.replaceChildren(tm, h('div', { class: 'mid' }, c('skip-back', 'go.prev'), c('step-back', 'go.back'), play, c('step-forward', 'go.fwd'), c('skip-forward', 'go.next')), h('div', { class: 'rgt' }, ibt('scissors', '再生位置で分割', splitHere), ibt('maximize', '全画面', App.full)));
    else b.replaceChildren(tm, h('div', { class: 'mid' }, c('arrow-left-to-line', 'io.in'), c('arrow-right-to-line', 'io.out'), v === 'w' ? c('flag', 'mark.add') : null, c('skip-back', 'go.prev'), c('step-back', 'go.back'), play, c('step-forward', 'go.fwd'), c('skip-forward', 'go.next'), ...(v === 'w' ? [c('square-arrow-out-up-right', 'range.lift'), c('fold-horizontal', 'range.extract'), c('camera', 'mon.still')] : [])), h('div', { class: 'rgt' }, v === 'w' ? h('span', { class: 'dur' }) : null, ibt('settings-2', 'モニターの設定', (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.right, y: r.top, right: true, items: MON() }); }))); }
  const p = b.querySelector('.play'), k = S.playing ? 'pause' : 'play'; if (p.dataset.k !== k) { p.dataset.k = k; p.innerHTML = icon(k, docked() ? 19 : 21); p.querySelector('svg').style.fill = 'currentColor'; p.setAttribute('aria-label', S.playing ? '一時停止' : '再生'); p.title = S.playing ? '一時停止（Space）' : '再生（Space）'; } time();
}
const MON = () => ['range.lift', 'range.extract', 'mon.still', 0, 'mon.loop', 'mon.safe', 'mon.grid', 'mon.guide', 'mon.sns', 'mon.compare', 'mon.comparet', 0, { sub: `再生の画質：${resName()}`, items: RES.map(([v, n]) => [n, String(S.res || 'auto') === String(v) ? '✓' : '', () => setRes(v)]) }, 'mon.render', 'mon.unrender', 'mon.smooth', 0, 'mark.add', 'io.clear', 'play.around', 'play.io', 'view.full'];
const RES = [['auto', '自動'], [1, 'フル画質'], [0.5, '1/2'], [0.25, '1/4']], resName = () => RES.find(([v]) => String(v) === String(S.res || 'auto'))?.[1];
export const setRes = (v) => { S.res = v; S.quality = 1; layout(); resPaint(); };
let resEl = null; function resBtn() { resEl = h('button', { class: 'resb', title: '再生の画質とコマ数', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.right, y: r.bottom + 2, right: true, title: '再生の画質', items: [...RES.map(([v, n]) => [n, String(S.res || 'auto') === String(v) ? '✓' : '', () => setRes(v)]), 0, 'mon.render', 'mon.smooth', 'seq.set'] }); } }); resPaint(); return resEl; }
export function resPaint(f) { if (!resEl || !S.P) return; const n = resName(), t = `${f ? `${Math.min(Math.round(f), S.P.fps)}/` : ''}${S.P.fps}fps・${n}`; if (resEl.textContent !== t) resEl.textContent = t; resEl.classList.toggle('low', !!f && f < S.P.fps * 0.7); }
export function time() {
  if (!S.P || S.mode === 'image') return; const F = S.P.fps, w = docked() && !small() ? 0 : 3, t = tcf(S.t, F), b = $('#bar .time b'); if (b) { b.textContent = t.slice(w); const i = $('#bar .time i'), d = tcf(duration(), F).slice(w); if (i && i.textContent !== d) i.textContent = d; }
  const q = $('#tlbar .tcb'); if (q) q.textContent = small() ? t.slice(3) : t; const cn = $('#corner b'); if (cn && !small()) cn.textContent = t;
}
export function head() { const P = S.P; if (!P) return; $('#shd').replaceChildren(h('b', {}, P.name), h('span', {}, S.mode === 'image' ? `${P.w} × ${P.h} px` : `${P.w} × ${P.h}　${P.fps}コマ/秒`)); status(); }
export function status() { const e = $('#status'); e.hidden = S.mode !== 'image'; if (S.mode === 'image') e.textContent = `${Math.round(Stage.k * 100)}%`; }

/** 音量メーター */
const pk = [0, 0], hold_ = [0, 0], ht = [0, 0]; let mk_ = '';
export function meter() {
  const cv = $('#meter'); if (!docked() || !cv.clientHeight) return; const L = Clock.level(), now = performance.now(); for (const i of [0, 1]) { pk[i] = Math.max(L[i], pk[i] * 0.93 - 0.002, 0); if (L[i] >= hold_[i] || now - ht[i] > 1600) { hold_[i] = L[i]; ht[i] = now; } }
  const k = pk.map((v) => v.toFixed(3)).join() + hold_.map((v) => v.toFixed(2)) + cv.clientHeight + document.documentElement.dataset.ui; if (k === mk_) return; mk_ = k;
  const d = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H0 = cv.clientHeight, slim = W < 30; if (cv.width !== W * d || cv.height !== H0 * d) { cv.width = W * d; cv.height = H0 * d; } const g = cv.getContext('2d'), v = cssv; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H0);
  const y0 = 8, hh = H0 - 16, Y = (db) => y0 + (-db / 54) * hh, gr = g.createLinearGradient(0, y0, 0, y0 + hh); gr.addColorStop(0, v('--pen')); gr.addColorStop(0.12, v('--tape')); gr.addColorStop(0.34, v('--ok')); gr.addColorStop(1, v('--ok')); const bw = slim ? 4 : 7, gp = slim ? 5.5 : 9, x0 = slim ? (W - 9.5) / 2 : 6;
  for (const i of [0, 1]) { const x = x0 + i * gp, db = Math.max(-54, 20 * Math.log10(pk[i] || 1e-6)), hd = 20 * Math.log10(hold_[i] || 1e-6); g.fillStyle = v('--table3'); g.fillRect(x, y0, bw, hh); g.fillStyle = gr; g.fillRect(x, Y(db), bw, y0 + hh - Y(db)); if (hd > -53) { g.fillStyle = hd > -0.3 ? v('--pen') : v('--ink'); g.fillRect(x, Y(Math.min(0, hd)), bw, 1.5); } }
  if (slim) return; g.fillStyle = v('--dim'); g.font = '500 9px "IBM Plex Sans JP",sans-serif'; g.textBaseline = 'middle'; for (const q of [0, -6, -12, -24, -36, -48]) if (hh > 90 || q % 12 === 0) g.fillText(String(-q), 27, Y(q));
}

// ---- メニューの中身 ----
const K = MAC ? '⌘' : 'Ctrl+', tabOf = (id, t) => () => { tabTo(id, t); openPanel(id); };
const need = (fn) => () => { const c = selected(); if (!c) return toast(S.mode === 'image' ? '先にレイヤーを選んでください' : '先にクリップを選んでください'); fn(c); };
const flip = (k) => need((c) => edit(k === 'flipH' ? '左右反転' : '上下反転', () => { const q = get(c.id); q[k] = !q[k]; }));
export const bright = () => { const r = document.documentElement, l = r.dataset.ui === 'light'; r.dataset.ui = l ? 'dark' : 'light'; try { localStorage.setItem('maki-ui', r.dataset.ui); } catch { /* 保存できない環境 */ } emit('change', { auto: true }); };
const imgMenu = {
  image: () => [['ファイル', [['新しい画像…', K + 'N', newDialog], ['写真を開く…', K + 'O', () => App.openPhoto()], ['写真を重ねて配置…', '', () => $('#file').click()], ['前回の続きを開く', '', App.resume], 0, ['プロジェクトを保存', K + 'S', App.saveProject], ['プロジェクトを開く…', '', App.openProject], ['名前を変更…', '', App.rename], 0, ['画像を保存…', K + 'Shift+S', App.exportDialog], ['動画のタイムラインに送る', '', () => App.toVideo()]]],
    ['編集', [['元に戻す', K + 'Z', App.undo], ['やり直す', K + 'Shift+Z', App.redo], 0, ['変形', K + 'T', () => { setTool('move'); openPanel('transform'); }], ['塗りつぶす', 'Shift+F5', () => Act.fill()], ['コピー', K + 'C', doCopy], ['貼り付け', K + 'V', doPaste], 0, ['履歴', '', () => openPanel('history')]]],
    ['イメージ', [['自動補正', K + 'Shift+L', need((c) => (isMedia(c) ? autoColor([c.id]) : toast('写真のレイヤーを選んでください')))], ['明るさ・コントラスト', K + 'L', tabOf('grade', 'basic')], ['トーンカーブ', K + 'M', tabOf('grade', 'curve')], ['色相・彩度（色別）', K + 'U', tabOf('grade', 'hsl')], ['カラーホイール', K + 'B', tabOf('grade', 'wheel')], 0, ['左右反転', '', flip('flipH')], ['上下反転', '', flip('flipV')], ['90°回す', '', need((c) => edit('回転', () => { const q = get(c.id); q.rot = ((q.rot || 0) + 90 + 540) % 360 - 180; }))], 0, ['大きさと比率…', K + 'Alt+C', () => { select([]); openPanel('ratio'); }], ['選択範囲の大きさに切る', '', Act.cropToSel]]],
    ['レイヤー', [['選択範囲をコピーして新しいレイヤーに', K + 'J', Act.copy], ['塗りのレイヤー', K + 'Shift+N', () => Act.fill()], ['調整レイヤー', '', () => { Act.adjust(); openPanel('grade'); }], ['複製', '', Act.dup], 0, ['選択範囲だけ残すマスク', '', Act.mask], ['マスクを反転', '', need((c) => edit('マスクを反転', () => { const q = get(c.id); q.maskInv = !q.maskInv; }))], ['マスクを外す', '', need((c) => edit('マスクを外す', () => { delete get(c.id).maskImg; }))], 0, ['ひとつ前面へ', K + ']', Act.up], ['ひとつ背面へ', K + '[', Act.down], ['全部を1枚にまとめる', K + 'E', Act.merge], ['削除', 'Delete', Act.del]]],
    ['選択範囲', [['すべてを選択', K + 'A', () => Sel.all()], ['選択を解除', K + 'D', () => Sel.none()], ['選択範囲を反転', K + 'Shift+I', () => Sel.invert()], 0, ['主役を選択', '', () => Sel.subject()], ['人物を選択', '', () => Sel.subject('person')], 0, ['境界をぼかす', 'Shift+F6', () => Sel.soften(8)], ['広げる', '', () => Sel.soften(0, 6)], ['縮める', '', () => Sel.soften(0, -6)]]],
    ['フィルター', [['フィルター一覧', '', () => openPanel('look')], ['効果一覧', '', () => openPanel('fx')], 0, ['ぼかす', '', () => { Act.adjust({ blur: 0.3 }); openPanel('grade'); }], ['くっきりさせる', '', () => { Act.adjust({ sharp: 0.5 }); openPanel('grade'); }], ['背景を削除', '', need((c) => Act.removeBg(c))], ['顔をモザイクでかくす', '', () => run('clip.face')], ['選んだ所を自然に消す', '', () => Act.healSel()]]],
    ['表示', [['全体を表示', K + '0', resetView], ['実寸で表示', K + '1', actual], ['拡大', K + '+', () => zoomC(1.35)], ['縮小', K + '-', () => zoomC(1 / 1.35)], ['画面を明るく・暗くする', '', bright], 0, ['キーボード操作', '', App.keysHelp], ['見本をもう一度開く', '', App.demo], ...deskItem(), ['Gorordについて', '', App.about]]]],
};
/** 動画のメニュー。中身は命令のid */
const VMENU = () => [
  ['ファイル', ['file.new', 'file.import', { sub: '新規', items: ['new.seq', 'new.bin', 'new.adjust', 'new.matte', 'new.black', 'new.bars', 'new.count', 'new.title'] }, 0, 'file.open', 'file.resume', 'file.save', 'file.rename', 0, 'file.voice', 'file.cam', 'file.screen', 0, 'file.export', 'file.still', 'file.xml', 'file.edl', 'file.srt', 'file.chap', 0, 'seq.set', 'file.pref'].filter(okItem)],
  ['編集', ['edit.undo', 'edit.redo', 0, 'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteins', 'edit.attrs', 'edit.clearattrs', 'edit.dup', 'edit.del', 'edit.rdel', 0, 'sel.all', 'sel.none', 'sel.head', 'sel.fwd', 'sel.label', { sub: 'ラベルの色', items: [...Object.entries(LABELS).map(([k, [n]]) => [n, selected()?.color === k ? '✓' : '', () => Ed.paintLabel(k)]), ['なし', '', () => Ed.paintLabel(null)]] }, 0, 'edit.keys']],
  ['クリップ', ['clip.speed', 'clip.gain', 'clip.freeze', { sub: 'コマの補い方', items: ['ti.none', 'ti.blend', 'ti.flow'] }, 0, 'clip.fit', 'clip.fill', 'clip.fliph', 'clip.flipv', { sub: '自動で直す', items: ['clip.auto', 'clip.stab', 'clip.face', 'clip.reframe', 'clip.scene', 'clip.track'] }, 0, 'clip.on', 'clip.link', 'clip.group', 'clip.ungroup', 'clip.sync', 'seq.nest', 'mc.make', 0, 'clip.replace', 'clip.swapsrc', 'clip.image'].map(subOk).filter(okItem)],
  ['シーケンス', ['seq.set', 'mon.render', 'mon.unrender', 'mon.smooth', 0, 'src.match', 'edit.split', 'edit.splitall', 'trim.l', 'trim.r', 'trim.lk', 'trim.rk', 'trim.ext', 0, 'tr.add', 'tr.audio', 'seq.fade', 0, 'range.lift', 'range.extract', 'tl.gap', 'tl.gaps', 0, 'go.prev', 'go.next', 'tl.zoomin', 'tl.zoomout', 'tl.fit', 0, 'seq.reframe', 'cap.auto', 'cap.script', 'cut.quiet', 'cut.beat', 'audio.remix', 0, 'lane.addv', 'lane.adda', 'lane.clean'].filter(okItem)],
  ['マーカー', ['io.in', 'io.out', 'io.clip', 'io.sel', 'io.goin', 'io.goout', 'io.clear', 0, 'mark.add', 'mark.next', 'mark.prev', 'mark.clear', 'mark.panel', 'file.chap'].filter(okItem)],
  ['グラフィック', ['new.title', 'gfx.tpl', 'gfx.credits', 'gfx.vert', { sub: '図形を追加', items: ['gfx.rect', 'gfx.ellipse', 'gfx.poly', 'gfx.line'] }, 0, { sub: 'そろえる', items: ['al.l', 'al.c', 'al.r', 'al.t', 'al.m', 'al.b', 'al.dh', 'al.dv'] }, 0, 'order.up', 'order.down', 0, 'gfx.panel', 'cap.auto'].map(subOk).filter(okItem)],
  ['表示', ['view.full', { sub: '再生の画質', items: RES.map(([v, n]) => [n, String(S.res || 'auto') === String(v) ? '✓' : '', () => setRes(v)]) }, 'mon.compare', 'mon.comparet', 'mon.multi', 'mon.safe', 'mon.grid', 'mon.guide', 'mon.sns', 'mon.loop', 0, 'tl.snap', 'tl.link', 'tl.magnet', 'tl.bands', { sub: '段の高さ', items: ['lane.s', 'lane.m', 'lane.l'] }, 0, 'view.bright', small() || S.simple ? 'view.simple' : null].filter(okItem)],
  ['ウィンドウ', [{ sub: 'ワークスペース', items: [...Object.entries(WS).map(([k, [t]]) => [t, S.ws === k ? '✓' : '', () => setWs(k)]), 0, 'ws.reset'] }, 0, ...Dock.names().map(([id, n, o]) => [n.replace(/：.*/, ''), o ? '✓' : '', () => (id === 'program' || id === 'timeline' ? Dock.maximize(id) : Dock.show(id, ['media', 'fx']))])]],
  ['ヘルプ', ['help.tips', 'edit.keys', 'help.demo', ...deskItem(), 'help.about'].filter(okItem)],
];
function okItem(x) { return x !== null && (typeof x !== 'string' || !!CMD[x]); }
function subOk(x) { return typeof x === 'object' && x?.sub ? { ...x, items: x.items.filter(okItem) } : x; }
const deskItem = () => (App.install ? [['アプリとして入れる', '', App.install]] : App.openApp ? [['アプリ版を開く', '', App.openApp]] : []);
const zoomC = (k) => { const r = $('#stage').getBoundingClientRect(); zoomView(k, r.left + r.width / 2, r.top + r.height / 2); status(); };
const actual = () => zoomC(1 / (Stage.k * 1));
function openPop(i, btn) { const l = (S.mode === 'image' ? imgMenu.image() : VMENU())[i][1], r = btn.getBoundingClientRect(); popMenu({ x: r.left, y: r.bottom + 3, items: l, from: btn }); btn.setAttribute('aria-expanded', 'true'); }
export function menubar() { closePop(); $('#menubar').replaceChildren(...(S.mode === 'image' ? imgMenu.image() : VMENU()).map(([t], i) => h('button', { 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => (popOwner() === e.currentTarget ? closePop() : openPop(i, e.currentTarget)), onpointerenter: (e) => { if (popOpen() && popOwner()?.closest('#menubar') && popOwner() !== e.currentTarget && e.pointerType === 'mouse') openPop(i, e.currentTarget); } }, t))); }
addEventListener('pointerdown', (e) => { if (!e.target.closest('.srcv')) Src.focus = false; }, true);

/** クリップの右クリック・長押し */
on('clipmenu', ({ x, y, id }) => { const c = get(id); if (!c) return; const A = c.type === 'audio', t = c.type === 'text'; popMenu({ x, y, title: label(c) || trackName(c.track), items: ['edit.split', 'edit.del', 'edit.rdel', 0, 'edit.copy', 'edit.paste', 'edit.attrs', 'edit.dup', 0, t ? ['文字を編集', '', () => openPanel('textedit')] : c.type === 'gfx' ? ['文字と色を変える', '', () => openPanel('gfxedit')] : null, c.type === 'gfx' ? 'gfx.break' : null, ['video', 'audio', 'gen'].includes(c.type) ? 'clip.speed' : null, A ? 'clip.gain' : null, ['エフェクトコントロール', '', () => openPanel('fxctl')], c.type === 'video' ? 'clip.freeze' : null, A ? null : { sub: 'もっと', items: ['clip.fit', 'clip.fill', 'clip.fliph', 'clip.flipv', 'clip.auto', 'clip.stab', 'clip.scene', 'clip.reframe', 'clip.replace', 'clip.swapsrc', 'src.match', 'clip.image'].filter(okItem) }, 0, 'clip.on', 'clip.link', 'clip.group', 'seq.nest', 'mc.make', 'clip.sync', { sub: 'ラベルの色', items: [...Object.entries(LABELS).map(([k, [n]]) => [n, c.color === k ? '✓' : '', () => Ed.paintLabel(k)]), ['なし', '', () => Ed.paintLabel(null)]] }, 0, 'order.up', 'order.down'].filter(okItem) }); });
/** 段の見出し・空いている所のメニュー */
on('lanemenu', ({ x, y, track: id, head: hd, t }) => {
  const q = track(id); if (!q) return; const A = q.kind === 'audio', tg = (n, k, nm) => [n, q[k] ? '✓' : '', () => edit(nm || n, (P) => { hold(); const z = track(id, P); z[k] = !z[k]; })];
  popMenu({ x, y, title: `${trackName(id)}${q.name ? `　${q.name}` : ''}`, items: [...(hd ? [] : [['ここへ貼り付け', '', () => { App.seek(t); doPaste(); }], 'tl.gap', 0]), A ? tg('ミュート', 'muted') : tg('隠す', 'hidden'), A ? tg('ソロ（この段だけ聞く）', 'solo') : null, tg('ロック', 'lock'), ['編集の対象にする', targeted(q) ? '✓' : '', () => edit('編集の対象', (P) => { hold(); const z = track(id, P); z.tg = !targeted(z); })], ['ソースの置き先にする', patchOf(A ? 'a' : 'v')?.id === id ? '✓' : '', () => edit('ソースの置き先', (P) => { hold(); (P.patch ||= {})[A ? 'a' : 'v'] = id; })], 0, A && CMD['file.voice'] ? ['ここにナレーションを録音', '', () => emit('voiceover', id)] : null, ['名前を付ける…', '', async () => { const n = await dialog({ title: `${trackName(id)} の名前`, input: q.name || '' }); if (n !== null) edit('段の名前', (P) => { hold(); track(id, P).name = n.trim() || undefined; }); }], { sub: '高さ', items: [['低い', '', () => hgt(id, 24)], ['ふつう', '', () => hgt(id, null)], ['高い', '', () => hgt(id, 84)], 0, 'lane.s', 'lane.m', 'lane.l'] }, 0, [A ? '下に音声の段を足す' : '上に映像の段を足す', '', () => Lane.add(id)], ['この段を消す', '', () => { if (!Lane.del(id)) toast('この段は消せません'); }], 'lane.clean'].filter(okItem) });
});
const hgt = (id, v) => edit('段の高さ', (P) => { hold(); const z = track(id, P); if (v) z.h = v; else delete z.h; });
on('gap', (g) => { let e = $('#gapbox'); if (!g || !S.gap) { e?.remove(); return; } e ||= h('button', { id: 'gapbox', 'aria-label': '選んだすき間を詰める', onclick: () => run('tl.gap') }, h('span', {}, '詰める')); const lane = $(`.lane[data-track="${g.track}"]`); if (!lane) return; e.style.left = (+getComputedStyle(lane).getPropertyValue('--pad') || 0) + 'px'; e._g = g; lane.append(e); placeGap(); });
const placeGap = () => { const e = $('#gapbox'); if (!e?._g) return; const s = $('#tl-scroll'), pad = parseFloat(getComputedStyle(s).getPropertyValue('--headw')) + 2; e.style.left = pad + e._g.a * S.pps + 'px'; e.style.width = (e._g.b - e._g.a) * S.pps + 'px'; };
on('zoom', placeGap); on('select', () => { if (!S.gap) $('#gapbox')?.remove(); }); on('change', () => { S.gap = null; $('#gapbox')?.remove(); });

// ---- 命令の登録 ----
const tog = (k, msg) => () => { S[k] = !S[k]; tlbar(); emit('live'); if (msg) toast(`${msg}：${S[k] ? 'オン' : 'オフ'}`); };
function commands() {
  const C = cmd, v = (f) => f;
  C('play.toggle', '再生・停止', 'Space', () => (S.playing ? App.pause() : App.play()), { i: 'play' }); C('play.k', '止める', 'K', () => App.pause()); C('play.l', '再生（押すたびに速く）', 'L', () => App.shuttle(1)); C('play.j', '逆に再生', 'J', () => App.shuttle(-1));
  C('play.io', 'イン〜アウトを再生', 'Ctrl+Shift+Space', () => (S.P.io ? App.play(S.P.io[0], S.P.io[1]) : toast('イン点とアウト点を付けてください'))); C('play.around', '前後だけ再生', 'Shift+K', () => { const t = S.t; App.play(Math.max(0, t - 2), t + 2, t); });
  C('go.back', '1コマ戻る', '←', () => step(-1)); C('go.fwd', '1コマ進む', '→', () => step(1)); C('go.back5', '5コマ戻る', 'Shift+←', () => step(-5)); C('go.fwd5', '5コマ進む', 'Shift+→', () => step(5)); C('go.prev', '前の編集点へ', '↑', () => { Ed.jump(-1); reveal(); }); C('go.next', '次の編集点へ', '↓', () => { Ed.jump(1); reveal(); }); C('go.prevall', '前の編集点へ（全部の段）', 'Shift+↑', () => Ed.jump(-1, true)); C('go.nextall', '次の編集点へ（全部の段）', 'Shift+↓', () => Ed.jump(1, true)); C('go.start', '先頭へ', 'Home', () => { App.seek(0); reveal(); }); C('go.end', '末尾へ', 'End', () => { App.seek(duration()); reveal(); });
  C('io.in', 'イン点を付ける', 'I', () => Ed.mark('in')); C('io.out', 'アウト点を付ける', 'O', () => Ed.mark('out')); C('io.goin', 'イン点へ移動', 'Shift+I', () => Ed.goIo('in')); C('io.goout', 'アウト点へ移動', 'Shift+O', () => Ed.goIo('out')); C('io.clear', 'イン・アウトを消す', 'Ctrl+Shift+X / Alt+X', () => Ed.clearIo()); C('io.clip', 'クリップの範囲に付ける', 'X', () => Ed.markClip()); C('io.sel', '選んだものの範囲に付ける', '/', () => Ed.markClip(true));
  C('mark.add', 'マーカーを付ける', 'M', doMark, { i: 'flag' }); C('mark.next', '次のマーカーへ', 'Shift+M', () => Ed.toMark(1)); C('mark.prev', '前のマーカーへ', 'Ctrl+Shift+M', () => Ed.toMark(-1)); C('mark.clear', 'マーカーを全部消す', '', () => edit('マーカーを消す', (P) => { hold(); P.marks = []; })); C('mark.panel', 'マーカーの一覧', '', () => openPanel('markers'));
  C('edit.undo', '元に戻す', 'Ctrl+Z', () => App.undo()); C('edit.redo', 'やり直す', 'Ctrl+Shift+Z / Ctrl+Y', () => App.redo()); C('edit.cut', '切り取り', 'Ctrl+X', Ed.doCut); C('edit.copy', 'コピー', 'Ctrl+C', doCopy, { i: 'copy' }); C('edit.paste', '貼り付け', 'Ctrl+V', () => doPaste(), { i: 'clipboard-paste' }); C('edit.pasteins', '挿入して貼り付け', 'Ctrl+Shift+V', () => doPaste(true)); C('edit.attrs', '見た目の設定だけ貼り付け', 'Ctrl+Alt+V', doAttrs); C('edit.clearattrs', '設定を消す', '', Ed.clearAttrs); C('edit.dup', '複製', 'Ctrl+Shift+/', doDup, { i: 'square-stack' }); C('edit.del', '削除', 'Delete / Backspace', () => deleteSel(), { i: 'trash-2' }); C('edit.rdel', 'リップル削除（詰める）', 'Shift+Delete / Shift+Backspace', Ed.rippleDel, { i: 'fold-horizontal' });
  C('edit.split', '再生位置で分割', 'Ctrl+K', splitHere, { i: 'scissors' }); C('edit.splitall', 'すべての段を分割', 'Ctrl+Shift+K', Ed.splitAll); C('trim.l', '前を削って詰める', 'Q', () => cutSide('l'), { i: 'arrow-left-to-line' }); C('trim.r', '後ろを削って詰める', 'W', () => cutSide('r'), { i: 'arrow-right-to-line' }); C('trim.lk', '前を削る（空きを残す）', 'Ctrl+Alt+Q', () => cutSide('l', false)); C('trim.rk', '後ろを削る（空きを残す）', 'Ctrl+Alt+W', () => cutSide('r', false)); C('trim.ext', 'つなぎ目を再生位置へ', 'E', Ed.extendEdit);
  C('range.lift', 'リフト（空けて取り除く）', ';', Ed.lift); C('range.extract', '抽出（詰めて取り除く）', "'", Ed.extract); C('tl.gap', '選んだすき間を詰める', '', Ed.shutGap); C('tl.gaps', 'V1 のすき間を全部詰める', '', Ed.shutAll);
  C('sel.all', 'すべてを選択', 'Ctrl+A', Ed.selAll); C('sel.none', '選択を解除', 'Ctrl+Shift+A', () => { S.jointOn = false; select([]); }); C('sel.head', '再生位置のクリップを選択', 'D', Ed.selHead); C('sel.next', '次のクリップを選択', 'Ctrl+↓', () => Ed.selNext(1)); C('sel.prev', '前のクリップを選択', 'Ctrl+↑', () => Ed.selNext(-1)); C('sel.fwd', '再生位置から後ろを全部選択', '', () => Ed.selFwd()); C('sel.label', '同じラベルのものを選択', '', Ed.sameLabel);
  C('mv.l', '1コマ左へ動かす', 'Alt+←', () => Ed.nudge(-1)); C('mv.r', '1コマ右へ動かす', 'Alt+→', () => Ed.nudge(1)); C('mv.l5', '5コマ左へ動かす', 'Alt+Shift+←', () => Ed.nudge(-5)); C('mv.r5', '5コマ右へ動かす', 'Alt+Shift+→', () => Ed.nudge(5)); C('mv.up', '上の段へ', 'Alt+↑', () => Ed.hop(1)); C('mv.down', '下の段へ', 'Alt+↓', () => Ed.hop(-1)); C('mv.head', '再生位置へ動かす', '', Ed.moveToHead); C('mv.swapl', '前のクリップと入れ替え', 'Ctrl+Alt+←', () => Ed.swap(-1)); C('mv.swapr', '次のクリップと入れ替え', 'Ctrl+Alt+→', () => Ed.swap(1));
  C('clip.speed', '速度とデュレーション…', 'Ctrl+R', Ed.speedDialog, { i: 'gauge' }); C('clip.gain', '音の大きさ（ゲイン）…', 'G', Ed.gainDialog); C('clip.freeze', '静止フレームを入れる', '', need(still)); C('clip.on', '有効・無効', 'Shift+E', Ed.toggleOn, { i: 'eye' }); C('clip.link', 'リンク・リンク解除', 'Ctrl+L', Ed.toggleLink, { i: 'unlink' }); C('clip.group', 'グループ化', 'Ctrl+G', Ed.doGroup); C('clip.ungroup', 'グループ解除', 'Ctrl+Shift+G', Ed.unGroup); C('clip.fit', '全体を表示', '', () => Ed.fitFrame('contain')); C('clip.fill', '画面いっぱいに', '', () => Ed.fitFrame('cover')); C('clip.fliph', '左右反転', '', flip('flipH')); C('clip.flipv', '上下反転', '', flip('flipV')); C('clip.auto', '色を自動補正', '', auto); C('clip.replace', 'ファイルに差し替え…', '', need((c) => App.replaceSel(c))); C('clip.swapsrc', 'ソースの素材に差し替え', '', Ed.replaceBySource); C('clip.image', '画像モードで開く', '', () => App.toImage()); C('src.match', 'ソースで同じコマを開く', 'F', Ed.matchFrame);
  for (const [k, n] of [['none', 'そのまま'], ['blend', '混ぜる（ブレンド）'], ['flow', '動きを予測（なめらか）']]) C('ti.' + k, n, '', () => { const l = S.sel.map((i) => get(i)).filter((c) => c?.type === 'video'); if (!l.length) return toast('動画のクリップを選んでください'); edit('コマの補い方', () => { hold(); for (const c of l) if (k === 'none') delete c.ti; else c.ti = k; }); }, { on: () => (selected()?.ti || 'none') === k });
  C('src.ins', 'ソースを挿入', ',', () => sendSource('insert')); C('src.over', 'ソースを上書き', '.', () => sendSource('over'));
  C('tr.add', '切り替えを付ける', 'Ctrl+D', () => Ed.addTransition(S.trdef || 'fade')); C('tr.audio', '音のクロスフェード', 'Ctrl+Shift+D', () => Ed.audioFade());
  C('tl.snap', '吸い付き', 'S', tog('snap', '吸い付き'), { i: 'magnet', on: () => !!S.snap }); C('tl.link', '映像と音を一緒に選ぶ', '', tog('linked', '映像と音を一緒に選ぶ'), { i: 'link-2', on: () => S.linked !== false }); C('tl.magnet', 'V1 を自動で詰める', '', tog('magnet', 'V1 を自動で詰める'), { i: 'between-horizontal-start', on: () => !!S.magnet }); C('tl.bands', '音量・不透明度の線', '', tog('bands', '音量・不透明度の線'), { i: 'spline', on: () => !!S.bands }); C('tl.multi', '続けて選ぶ（複数選択）', '', tog('multi', '続けて選ぶ'), { i: 'square-dashed-mouse-pointer', on: () => !!S.multi });
  C('tl.set', 'タイムラインの設定', '', (e) => { const r = e?.currentTarget?.getBoundingClientRect() || { right: innerWidth / 2, bottom: innerHeight / 2 }; popMenu({ x: r.right, y: r.bottom + 2, right: true, items: ['tl.snap', 'tl.link', 'tl.magnet', 'tl.bands', 'tl.page', 0, 'lane.addv', 'lane.adda', 'lane.clean', 0, 'lane.s', 'lane.m', 'lane.l'] }); }, { i: 'wrench' }); C('tl.page', '再生に合わせて送る', '', () => { S.pageScroll = S.pageScroll === false; }, { on: () => S.pageScroll !== false });
  C('tl.zoomin', '拡大', '= / + / ^', () => zoomAt(undefined, 1.5)); C('tl.zoomout', '縮小', '-', () => zoomAt(undefined, 1 / 1.5)); C('tl.fit', '全体を表示', '\\ / ¥', fitZoom);
  C('lane.addv', '映像の段を足す', '', () => { Lane.add(vTracks().at(-1).id); requestAnimationFrame(toView); }); C('lane.adda', '音声の段を足す', '', () => Lane.add(aTracks().at(-1)?.id || 'a')); C('lane.clean', '空の段を片づける', '', Lane.clean); C('lane.s', '全部の段を低く', 'Shift+-', () => Lane.size(26)); C('lane.m', '全部の段をふつうに', '', () => Lane.size(null)); C('lane.l', '全部の段を高く', 'Shift+=', () => Lane.size(78));
  C('order.up', '上の段へ', '', () => Ed.hop(1)); C('order.down', '下の段へ', '', () => Ed.hop(-1));
  C('file.new', '新しいプロジェクト…', 'Ctrl+Alt+N', () => App.newVideo()); C('file.import', '読み込み…', 'Ctrl+I', () => $('#file').click()); C('file.open', 'プロジェクトを開く…', 'Ctrl+O', () => App.openProject()); C('file.resume', '前回の続きを開く', '', () => App.resume()); C('file.save', 'プロジェクトを保存', 'Ctrl+S', () => App.saveProject()); C('file.rename', '名前を変更…', '', () => App.rename()); C('file.export', '書き出し…', 'Ctrl+M', () => App.exportDialog()); C('file.still', 'このコマを画像で保存', 'Ctrl+Shift+E', () => App.exportDialog('png')); C('mon.still', 'このコマを画像で保存', '', () => App.exportDialog('png'));
  C('view.full', '全画面', 'Ctrl+`', () => App.full()); C('view.bright', '画面を明るく・暗くする', '', bright); C('view.simple', 'かんたん表示', '', () => App.simple(), { on: () => !!S.simple }); C('ws.reset', 'ワークスペースを元に戻す', 'Alt+Shift+0', () => { dockUp(true); toast('並びを元に戻しました'); }); C('view.max', 'パネルを大きくする', '`', () => Dock.maximize(Dock.isMax() || 'program'));
  Object.keys(WS).forEach((k, i) => C('ws.' + (i + 1), `ワークスペース：${WS[k][0]}`, `Alt+Shift+${i + 1}`, () => setWs(k)));
  C('cap.auto', '話した内容に字幕を付ける…', '', () => emit('autocaption')); C('cap.script', '文字起こしを見ながら切る', '', () => openPanel('script')); C('cut.quiet', '話していない部分をカット', '', quiet); C('cut.beat', '切れ目を拍に合わせる', '', beat); C('gfx.panel', 'グラフィックのパネル', '', () => openPanel('text'));
  C('seq.fade', '最初と最後をフェード', '', () => import('./agent.js').then((m) => { try { toast(m.OPS.fade({ in: true, out: true })); } catch (e) { toast(e.message); } })); on('runcmd', (id) => run(id));
  C('edit.keys', 'キーボード操作…', 'Ctrl+Alt+K', keyDialog); C('help.demo', '見本をもう一度開く', '', () => App.demo()); C('help.about', 'Gorordについて', '', () => App.about()); C('ai.focus', 'AIに頼む', 'Ctrl+/', () => $('#ask-in').focus());
  C('esc', '', 'Esc', () => { if (S.vtool !== 'sel') setVTool('sel'); S.jointOn = false; select([]); closePanel(); closeLog(); });
  for (const [k, n, , key] of VTOOLS) C('tool.' + k, `${n}ツール`, key, () => setVTool(k)); void v;
}

// ---- キーボード ----
export function keys(e) {
  const t = e.target; if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) && t.type !== 'range') { if (e.key === 'Escape') t.blur(); return; } if (document.querySelector('dialog[open]') || e.isComposing) return;
  const k = e.key.toLowerCase(), m = e.ctrlKey || e.metaKey, sh = e.shiftKey, al = e.altKey, src = Src.focus && docked() && Dock.isShown('src');
  const run_ = (f, ...a) => { f?.(...a); e.preventDefault(); };
  if (k === 'escape' && popOpen()) return run_(closePop);
  if (S.mode === 'video') {
    if (src && !m && !al) { const q = { ' ': toggleSource, i: () => markSource('in'), o: () => markSource('out'), arrowleft: () => seekSource(Src.t - (sh ? 5 : 1) / S.P.fps), arrowright: () => seekSource(Src.t + (sh ? 5 : 1) / S.P.fps), k: pauseSource, l: toggleSource }[k]; if (q) return run_(q); }
    if (t.tagName === 'BUTTON' && (k === 'enter' || (k === ' ' && t.matches(':focus-visible') && !t.closest('#tl')))) return; runKey(e); return;
  }
  if (m) {
    const c = { z: () => (sh ? App.redo : App.undo)(), y: App.redo, s: () => (sh ? App.exportDialog : App.saveProject)(), c: doCopy, o: () => App.openPhoto() }[k];
    if (k === 'v') { if (al) return run_(doAttrs); return run_(doPaste); } if (c) return run_(c);
    if (S.mode === 'image') { const q = { j: Act.copy, d: () => Sel.none(), a: () => Sel.all(), i: () => sh && Sel.invert(), t: () => { setTool('move'); openPanel('transform'); }, l: () => (sh ? selected() && autoColor([selected().id]) : tabOf('grade', 'basic')()), m: tabOf('grade', 'curve'), u: tabOf('grade', 'hsl'), b: tabOf('grade', 'wheel'), e: Act.merge, ']': Act.up, '[': Act.down, 0: resetView, 1: actual, '+': () => zoomC(1.35), ';': () => zoomC(1.35), '=': () => zoomC(1.35), '-': () => zoomC(1 / 1.35), n: () => (sh ? Act.fill() : newDialog()) }[k]; if (q) run_(q); return; }
  }
  if (S.mode === 'image') {
    const tool = { v: 'move', m: 'select', l: 'select', w: 'select', b: 'brush', e: 'erase', j: 'heal', s: 'clone', o: 'local', c: 'crop', t: 'text', u: 'shape', g: 'fill', h: 'hand' }[k];
    if (tool) return run_(() => { if (tool === 'select') B.shape = { m: 'rect', l: 'lasso', w: 'wand' }[k]; setTool(tool); });
    const q = { ' ': () => { S.space = true; }, delete: Act.del, backspace: Act.del, '[': () => { B.size = Math.max(2, B.size / 1.2); }, ']': () => { B.size = Math.min(600, B.size * 1.2); }, d: () => { B.color = '#161616'; rail(); }, x: () => { [B.color, B.back] = [B.back || '#ffffff', B.color]; rail(); }, enter: () => { if (S.tool === 'crop') $('#opts .btn.pri')?.click(); }, escape: () => { Sel.none(); if (S.tool !== 'move') setTool('move'); }, '/': () => $('#ask-in').focus() }[k]; if (q) { run_(q); emit('opts'); emit('frame'); } return;
  }
}

/** タイムラインのツールで押されたとき */
export function onTool({ tool, id, t, all }) {
  if (tool === 'razor') { const c = get(id); if (!c || track(c.track)?.lock) return; if (all) { App.seek(t); return Ed.splitAll(); } const b = edit('レーザーで分割', () => { hold(); return split(id, t); }); if (b) select(b.id); else toast('端に近すぎて切れません'); } else if (tool === 'text') { App.seek(t); import('./actions.js').then((m) => { m.addText('テキスト', 'outline', { start: t }); setVTool('sel'); openPanel('textedit'); setTimeout(() => $('#txt-str')?.select(), 60); }); }
}
export function initShell() {
  commands(); emit('commands', cmd); regs(); $('#corner').onclick = (e) => { if (!small()) return askTime(); const r = e.currentTarget.getBoundingClientRect(); popMenu({ x: r.left, y: r.bottom + 2, items: ['lane.addv', 'lane.adda', 'lane.clean', 0, 'lane.s', 'lane.m', 'lane.l'] }); };
  on('dockreset', () => run('ws.reset')); on('docktab', (id) => { if (shape() === 'p' && !['media', 'src', 'program', 'info', 'history'].includes(id)) Dock.grow(id, 0.31); }); on('dock', () => { tlbar(); }); on('keys', () => { menubar(); $('#bar')._v = 0; bar(); tlbar(); }); let sh = shape(); addEventListener('resize', debounce(() => { const k = shape(); if (k !== sh) { sh = k; reshape(); } }, 120));
  on('clipopen', (id) => { const c = get(id); if (!c) return; const a = asset(c); if (a?.kind === 'seq') return emit('openseq', a.seq); if (c.type === 'text') openPanel('textedit'); else if (c.type === 'gfx') openPanel('gfxedit'); else if (c.type === 'shape') openPanel('shapecolor'); else if (c.asset) { openSource(c.asset, c.in === undefined ? undefined : [c.in, c.in + c.len]); emit('source', c.asset); } }); on('markopen', (m) => { App.seek(m.t); if (S._mk === m.t) Ed.editMark(m); S._mk = m.t; });
  setVTool('sel'); onVTool(); wsbar(); menubar(); bar();
}
/** 画面の幅やモードが変わったとき */
export function reshape() { closePanel(); $('#bar')._v = 0; $('#tlbar')._k = ''; if (S.vtool === 'hand' && S.simple) setVTool('sel'); dockUp(); wsbar(); menubar(); bar(); rail(); tools(); drawDock('a'); drawDock('b'); layout(); }
export { live, chips, clamp, slider, clipAt, plain };
