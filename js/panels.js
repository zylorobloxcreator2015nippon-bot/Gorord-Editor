// 素材・文字・音・効果・色などのパネル
import { $, S, h, ico, emit, on, clamp, toast, tc, clone, round, EASE_NAMES, dialog, mkCanvas, isColor, inClaude } from './util.js';
import { RATIOS, SPEED_CURVES, soundOf, asset, clipAt, commit, duration, edit, end, get, getProp, insert, isMedia, isVisual, live, mains, mk, ratioName, select, selected, setKf, setProp, setRatio, setSpeed, partners, setTransition, syncDur, trackKind, lane, toMain, toOverlay, kfTimes, localT } from './project.js';
import { ANIM_IN, ANIM_LOOP, ANIM_OUT, FONTS, SHAPES, TEXT_PRESETS, plain, shapeSample, textSample, ensureFont } from './text.js';
import { FX, GEN, TRANS } from './shaders.js';
import { BLENDS } from './gl.js';
import { hueUi, secUi, vigUi } from './grade2.js';
import { ID_CURVE, LOOKS, applyLookTo, curveLut, drawScope, parseCube } from './color.js';
import { GENRES, SFX, VOICE, bgmAsset, preview, sfxAsset, stopPreview, timelineBeats, voiceSegments, detectBeats } from './audio.js';
import { STYLES, addAssets, addBgm, addCaptions, addFx, addGen, addSfx, addShape, addText, autoColor, autoEdit, cutSilence, detachAudio, freezeFrame, kenBurns, matchColor, rawOf, snapToBeats, splitHere, deleteSel } from './actions.js';
import { btn, cards, chips, colors, deg, item, kfButton, note, pct, pct0, prop, sec, seg, slider, sync, toggle } from './ui.js';
import { Stage, setMode } from './stage.js';
import { genSprite } from './timeline.js';
import { captionsOf, parseSrt, toSrt, saveFile, safeName } from './export.js';
import { resetCut } from './cut.js';

let R, frameThumb = null;
export const setR = (r) => { R = r; };
export const PANELS = {};
const def = (id, t, i, render, o = {}) => { PANELS[id] = { t, i, render, ...o }; };
const need = (root, t = 'タイムラインのクリップを選ぶと調整できます') => root.append(note(t));
const re = () => emit('repanel');
const pickFile = (accept, fn) => { const f = $('#file2'); f.value = ''; f.accept = accept; f.onchange = () => f.files[0] && fn(f.files[0]); f.click(); };

// ---- 素材 ----
def('media', '素材', 'images', (root) => {
  const tab = (root._tab ||= 'dev');
  root.append(seg([['dev', 'この端末'], ['gen', '背景'], ...(inClaude() ? [['adobe', 'Adobe']] : [])], () => root._tab, (v) => { root._tab = v; re(); }));
  if (tab === 'gen') {
    const g = {}; for (const k in GEN) (g[GEN[k][1]] ||= []).push(k);
    for (const c of ['風景', 'デザイン', '質感', '無地']) root.append(h('h3', {}, c), cards(g[c].map((k) => [k, GEN[k][0], (cv) => { const s = genSprite(k, GEN[k][3], 16 / 9, 2, 90); cv.width = s.w; cv.height = s.hh; cv.getContext('2d').drawImage(s.cv, 0, 0, s.w, s.hh, 0, 0, s.w, s.hh); }]), { cls: 'wide', pick: (k) => { addGen(k); emit('added'); } }));
    return;
  }
  if (tab === 'adobe') { const b = h('div', { class: 'stack' }); root.append(b); emit('adobe', b); return; }
  root.append(btn('動画・写真・音楽を読み込む', () => $('#file').click(), { i: 'plus', cls: 'pri big' }));
  const as = [...S.assets.values()].filter((a) => ['video', 'image', 'audio'].includes(a.kind) && !a.hidden && !a.synth && (!a.demo || S.P.demo || S.P.clips.some((c) => c.asset === a.id)));
  if (!as.length) root.append(note('ファイルはこの端末の中だけで処理し、どこにも送りません。'));
  const wide = matchMedia('(min-width:1000px)').matches, box = cards(as.map((a) => [a.id, a.name, a.kind === 'audio' ? h('span', { class: 'th' }, ico('music', 26)) : (cv) => { cv.width = 150; cv.height = 150; const g = cv.getContext('2d'); const s = a.kind === 'image' ? a.cv : a.thumbs?.cv; if (!s) return; const w = a.kind === 'image' ? a.w : a.thumbs.tw, hh = a.kind === 'image' ? a.h : a.thumbs.th, k = Math.max(150 / w, 150 / hh); g.drawImage(s, 0, 0, w, hh, (150 - w * k) / 2, (150 - hh * k) / 2, w * k, hh * k); if (a.kind === 'video') { g.fillStyle = 'rgba(0,0,0,.62)'; g.fillRect(0, 122, 150, 28); g.fillStyle = '#fff'; g.font = '700 17px sans-serif'; g.fillText(tc(a.dur, 0), 9, 142); } }]), { pick: (id) => { if (wide) { emit('source', id); return; } addAssets([S.assets.get(id)]); emit('added'); } });
  for (const el of box.children) {
    const id = el.dataset.v, a = S.assets.get(id);
    if (wide) { el.draggable = true; el.title = '押すとソースで確認、ダブルクリックで末尾に追加'; el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/asset', id); e.dataTransfer.effectAllowed = 'copy'; }); el.addEventListener('dblclick', () => { addAssets([a]); emit('added'); }); } else if (a?.kind === 'video') { const b = h('span', { class: 'cm', role: 'button', tabindex: 0, 'aria-label': '使う範囲を選ぶ', onclick: (e) => { e.stopPropagation(); emit('source', id); } }, ico('scissors', 16)); el.append(b); }
  }
  root.append(box); if (as.length) root.append(note(wide ? 'タイムラインへドラッグしても置けます。' : '押すと末尾に追加します。はさみを押すと、使う範囲を選べます。'));
}, { lib: 1 });

// ---- おまかせ ----
def('auto', 'おまかせ', 'wand-sparkles', (root) => {
  root.append(note('今ある素材から、いい場面を選んで1本に仕上げます。あとから全部直せます。'));
  const list = h('div', { class: 'list' });
  for (const k in STYLES) { const s = STYLES[k]; list.append(item(s.i, s.n, `${s.d}　BGM：${GENRES[s.g].n}`, async (e) => { const b = e.currentTarget, o = b.querySelector('small'), t = o.textContent; if (list.dataset.busy) return; list.dataset.busy = 1; b.querySelector('.icw').classList.add('face', 'spin'); try { const r = await autoEdit(k, { onStep: (m) => { o.textContent = m; } }); if (r) { toast(`${r.style}：${r.n}カット、${r.dur.toFixed(1)}秒に仕上げました`); emit('seek', 0); emit('play'); } } catch (err) { console.error(err); toast('仕上げの途中で止まりました。もう一度お試しください'); } finally { o.textContent = t; delete list.dataset.busy; b.querySelector('.icw')?.classList.remove('face', 'spin'); } })); }
  root.append(list, h('h3', {}, '手早く整える'), h('div', { class: 'list' },
    item('captions', '話した内容に字幕を付ける', '声を聞き取って、全部に付ける', () => emit('autocaption')),
    item('text-cursor-input', '文章を選んで切る', '話した言葉を読みながら編集', () => emit('panel', 'script')),
    item('audio-lines', '話していない部分をカット', '間を詰めてテンポを上げる', () => { const v = mains().filter((c) => c.type === 'video' && asset(c)?.peaks); if (!v.length) return toast('声の入った動画がありません'); const r = cutSilence(v.map((c) => c.id)); toast(r.cut > 0.2 ? `${r.cut.toFixed(1)}秒ぶんの間を詰めました` : '詰められる間は見つかりませんでした'); }),
    item('drum', '切れ目をビートに合わせる', '曲の拍に合わせて長さを調整', () => { const n = snapToBeats(2); toast(n ? `${n}か所を拍に合わせました` : '先に音楽を追加してください'); }),
    item('sun', '全部の色を自動補正', '明るさと色かぶりを整える', async () => { const n = await autoColor(mains().map((c) => c.id)); toast(n ? `${n}クリップを補正しました` : '補正できる映像がありません'); }),
    item('scan-face', '顔をモザイクでかくす', '映っている人の顔を探して、動きに付いていく', () => emit('runcmd', 'clip.face')),
    item('vibrate-off', '手ぶれを補正する', '選んだ動画の揺れをなめらかに', () => emit('runcmd', 'clip.stab')),
    item('focus', '主役を真ん中にそろえる', '人や物が画面の中央に来るように動かす', () => emit('runcmd', 'clip.reframe')),
    item('sunset', '最初と最後をフェード', '黒からゆっくり始まり、黒へ消えて終わる', () => emit('runcmd', 'seq.fade')),
    item('expand', '写真にゆっくりした動き', '寄る・引くを交互に付ける', () => { const m = mains().filter((c) => c.type !== 'video'); if (!m.length) return toast('写真や背景のクリップがありません'); edit('写真に動き', () => m.forEach((c, i) => kenBurns(c, i % 2 ? -1 : 1))); toast(`${m.length}枚に動きを付けました`); })));
}, { lib: 1 });

// ---- 文字 ----
def('text', '文字', 'type', (root) => {
  const tab = (root._tab ||= 'style');
  root.append(seg([['style', 'スタイル'], ...(S.mode === 'video' ? [['tpl', '型']] : []), ['caption', '字幕'], ['shape', '図形'], ['emoji', '絵文字']], () => root._tab, (v) => { root._tab = v; re(); }));
  if (tab === 'tpl') return PANELS.tpl?.render(root);
  if (tab === 'caption') return captionPanel(root);
  if (tab === 'shape') { root.append(cards(Object.keys(SHAPES).map((k) => [k, SHAPES[k][0], h('span', { class: 'th' }, shapeSample(k, 52))]), { cls: 'sm', pick: (k) => { addShape(k); emit('added'); } })); return; }
  if (tab === 'emoji') { const E = '😀😂🥹😍🥳😎🤔😭😡😱🙏👏👍👎✌️💪👀🔥✨⭐💯💥💡❤️💔🎉🎁🎂🎄🍣🍜🍺☕🌸🌊🏔️🌙☀️🌈❄️🚗✈️🚄📷🎬🎧📱💻🐶🐱🐼🦊🏆⚽🎮🛒💰📍✅❌⚠️❗❓➡️⬇️'; root.append(cards([...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(E)].map((x) => [x.segment, '', h('span', { class: 'em' }, x.segment)]), { cls: 'sm', pick: (e) => { const c = addText(e, 'outline', { dur: 3 }); edit('絵文字', () => { const q = get(c.id); q.text.strokes = []; q.text.size = 0.2; q.anim = { in: { id: 'pop', dur: 0.3 } }; }); emit('added'); } })); return; }
  root.append(cards(Object.entries(TEXT_PRESETS).map(([k, [n, s]]) => [k, n, (cv) => { cv.width = 220; cv.height = 110; const draw = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, 220, 110); g.drawImage(textSample(s, s.vert ? 'あア\n亜' : n.slice(0, 5), 220, 110, 44), 0, 0); }; draw(); ensureFont(s.font, s.w, n + 'あア亜').then(draw); }]), { cls: 'txt', pick: (k) => { const c = selected(); if (c?.type === 'text' && root._apply) { applyTextStyle(c, k); return; } const n = addText('テキスト', k, {}); emit('added'); emit('panel', 'textedit'); setTimeout(() => $('#txt-str')?.select(), 60); return n; } }));
}, { lib: 1 });
export function applyTextStyle(c, k) { edit('文字スタイル', () => { const q = get(c.id), [, s, a] = TEXT_PRESETS[k]; q.text = { ...clone(s), str: q.text.str, preset: k, size: Math.min(s.size, Math.max(q.text.size, 0.04)) === s.size ? s.size : q.role === 'caption' ? q.text.size : s.size, box: q.text.box }; q.anim = clone(a || {}); }); }

function captionPanel(root) {
  const cs = captionsOf(), top = h('div', { class: 'stack' }); root.append(top); emit('captionbox', top);
  root.append(h('div', { class: 'sweep' }, btn('ここに字幕', () => { const e = cs.find((c) => S.t >= c.start && S.t < end(c)); if (e) { select(e.id); emit('panel', 'textedit'); return; } edit('字幕を追加', () => { const nx = cs.find((c) => c.start > S.t), P = S.P; const c = mk('text', { start: S.t, dur: Math.min(2.5, nx ? nx.start - S.t : 9), role: 'caption', y: P.h > P.w ? 0.3 : 0.39, text: { ...clone(TEXT_PRESETS.caption[1]), str: '字幕', preset: 'caption', box: 0.88 } }); insert(c); S.sel = [c.id]; }); emit('panel', 'textedit'); }, { i: 'plus' }), btn('台本から', scriptDialog, { i: 'file-text' })),
    h('div', { class: 'sweep' }, btn('SRTを読む', () => pickFile('.srt,.vtt,text/plain', async (f) => { const l = parseSrt(await f.text()); if (!l.length) return toast('字幕を読み取れませんでした'); addCaptions(l); toast(`${l.length}件の字幕を読み込みました`); re(); }), { i: 'folder-open' }), btn('SRTを保存', async () => { if (!cs.length) return toast('字幕がまだありません'); const r = await saveFile(safeName(S.P.name) + '.txt', toSrt()); if (r !== 'saved' && r !== 'declined') toast(r); }, { i: 'download' })));
  if (!cs.length) { root.append(note('台本があるときは「台本から」を押すと、声のある区間に合わせて割り付けます。')); return; }
  root.append(h('h3', {}, '全部まとめて変える'), chips(Object.entries(TEXT_PRESETS).filter(([k]) => ['caption', 'outline', 'talk', 'karaoke', 'label', 'bar', 'variety', 'cinema', 'pop', 'hand', 'marker'].includes(k)).map(([k, v]) => [k, v[0]]), () => cs[0].text.preset, (k) => edit('字幕スタイル', () => captionsOf().forEach((c) => { const s = clone(TEXT_PRESETS[k][1]); c.text = { ...s, str: c.text.str, preset: k, size: Math.min(s.size, 0.068), box: 0.88 }; c.anim = clone(TEXT_PRESETS[k][2] || {}); }))),
    slider({ label: '大きさ', min: 0.03, max: 0.14, step: 0.001, def: 0.058, fmt: (v) => Math.round(v * 1000), get: () => captionsOf()[0]?.text.size, set: (v) => captionsOf().forEach((c) => { c.text.size = v; }) }),
    slider({ label: '上下の位置', min: -0.48, max: 0.48, def: 0.3, get: () => captionsOf()[0]?.y, set: (v) => captionsOf().forEach((c) => { c.y = v; }) }));
  for (const c of cs) root.append(h('div', { class: 'cap' }, h('button', { class: 't', onclick: () => { emit('seek', c.start + 0.01); select(c.id); } }, tc(c.start)), h('input', { type: 'text', value: c.text.str, 'aria-label': `${tc(c.start)}の字幕`, onchange: (e) => edit('字幕を直す', () => { get(c.id).text.str = e.target.value; }) }), h('button', { class: 'ib', 'aria-label': '消す', onclick: () => { edit('字幕を消す', (P) => { P.clips = P.clips.filter((q) => q.id !== c.id); }); re(); } }, ico('x', 18))));
}
async function scriptDialog() {
  const ta = h('textarea', { rows: 7, placeholder: '1行が1つの字幕になります。\n長い文は自動で分けます。', id: 'script-in', 'aria-label': '台本' });
  const ok = await dialog({ title: '台本から字幕を作る', body: ta, ok: '割り付ける' });
  if (!ok || !ta.value.trim()) return;
  const n = layScript(ta.value); toast(`${n}件の字幕を割り付けました`); re();
}
/** 台本の行を、声のある区間（なければ全体）に文字数の割合で配る */
export function layScript(txt, preset = 'caption') {
  const max = S.P.h > S.P.w ? 16 : 24, lines = [];
  for (const l of txt.split(/\n+/).map((x) => x.trim()).filter(Boolean)) { let q = l; while ([...q].length > max * 1.5) { const cs = [...q], w = cs.slice(0, Math.ceil(max * 1.4)).join(''), m = Math.max(w.lastIndexOf('、'), w.lastIndexOf('。'), w.lastIndexOf('！'), w.lastIndexOf('？'), w.lastIndexOf(' ')), at = m > max * 0.4 ? m + 1 : max; lines.push(q.slice(0, at).trim()); q = q.slice(at).trim(); } if (q) lines.push(q); }
  const D = duration(), vs = [];
  for (const c of S.P.clips) if ((c.type === 'video' || c.type === 'audio') && !['bgm', 'sfx'].includes(c.role) && asset(c)?.peaks && c.vol !== 0 && !c.curve) for (const v of voiceSegments(asset(c), { gap: 0.3 })) { const s = Math.max(c.start, c.start + (v.s - c.in) / c.speed), e = Math.min(end(c), c.start + (v.e - c.in) / c.speed); if (e - s > 0.2) vs.push([s, e]); }
  const segs = vs.length ? vs.sort((a, b) => a[0] - b[0]) : [[Math.min(0.3, D * 0.03), D - 0.2]], tot = segs.reduce((a, [s, e]) => a + e - s, 0), len = lines.map((l) => Math.max(3, [...plain(l)].length)), sum = len.reduce((a, b) => a + b, 0), out = [];
  const at = (x) => { for (const [s, e] of segs) { if (x <= e - s + 1e-6) return s + x; x -= e - s; } return segs[segs.length - 1][1]; };
  let p = 0; lines.forEach((l, i) => { const a = p, b = p + (len[i] / sum) * tot; out.push({ s: round(at(a + 0.001)), e: round(Math.max(at(b) - 0.04, at(a) + 0.4)), text: l }); p = b; });
  addCaptions(out, preset); return out.length;
}

def('textedit', '文字の編集', 'type', (root) => {
  const c = selected(); if (c?.type !== 'text') return need(root, '文字を選ぶと編集できます');
  const t = () => get(c.id)?.text || c.text, tab = (root._tab ||= 'edit');
  const ta = h('textarea', { id: 'txt-str', rows: 2, value: t().str, 'aria-label': '文字', oninput: (e) => { t().str = e.target.value; live(); }, onchange: () => commit('文字を直す') });
  root.append(ta, seg([['edit', 'フォント'], ['style', 'スタイル'], ['deco', '飾り'], ['anim', '動き']], () => root._tab, (v) => { root._tab = v; re(); }));
  if (tab === 'edit') {
    root.append(h('div', { class: 'sweep' }, seg([['left', '左'], ['center', '中央'], ['right', '右']], () => t().align, (v) => { t().align = v; live(); commit('そろえ方'); }), seg([['false', '横書き'], ['true', '縦書き']], () => !!t().vert, (v) => { t().vert = v === 'true'; live(); commit('書く方向'); })),
      slider({ label: '大きさ', min: 0.02, max: 0.4, step: 0.001, def: 0.085, fmt: (v) => Math.round(v * 1000), get: () => t().size, set: (v) => { t().size = v; } }), colors('文字色', () => (t().grad ? '' : t().color), (v) => { t().color = v; t().grad = null; }),
      slider({ label: '字間', min: -0.15, max: 0.6, def: 0, get: () => t().ls || 0, set: (v) => { t().ls = v; } }), slider({ label: '行間', min: 0.9, max: 2.2, def: 1.28, fmt: (v) => v.toFixed(2), get: () => t().lh || 1.28, set: (v) => { t().lh = v; } }), slider({ label: '折り返し幅', min: 0.2, max: 1.4, def: 0.9, fmt: pct0, get: () => t().box || 0.9, set: (v) => { t().box = v; } }), slider({ label: 'カーブ', min: -1, max: 1, def: 0, get: () => t().curve || 0, set: (v) => { t().curve = v; } }),
      h('h3', {}, 'フォント'), cards(FONTS.map(([n, f, w]) => [f + '|' + w, n, (cv) => { cv.width = 220; cv.height = 110; const str = /[^\x00-\x7f]/.test(t().str) && !/Bebas|Anton|Oswald|Playfair|Pacifico|Permanent|Righteous/.test(f) ? [...plain(t().str)].slice(0, 4).join('') : 'Abc'; const d = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, 220, 110); g.drawImage(textSample({ font: f, w, color: '#fff', strokes: [] }, str, 220, 110, 48), 0, 0); }; d(); ensureFont(f, w, str).then(d); }]), { cls: 'txt', get: () => t().font + '|' + t().w, pick: (v) => { const [f, w] = v.split('|'); t().font = f; t().w = +w; live(); commit('フォント'); } }));
  } else if (tab === 'style') { root.append(cards(Object.entries(TEXT_PRESETS).map(([k, [n, s]]) => [k, n, (cv) => { cv.width = 220; cv.height = 110; const d = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, 220, 110); g.drawImage(textSample(s, n.slice(0, 5), 220, 110, 44), 0, 0); }; d(); ensureFont(s.font, s.w, n).then(d); }]), { cls: 'txt', get: () => t().preset, pick: (k) => { applyTextStyle(get(c.id), k); } })); } else if (tab === 'deco') {
    const st = (i) => t().strokes?.[i], up = (i, o) => { const a = (t().strokes ||= []); while (a.length <= i) a.push({ w: 0, c: '#000000' }); a[i] = { ...a[i], ...o }; };
    root.append(slider({ label: 'ふち', min: 0, max: 0.5, def: 0, fmt: pct0, get: () => st(0)?.w || 0, set: (v) => up(0, { w: v }) }), colors('ふちの色', () => st(0)?.c, (v) => up(0, { c: v, w: st(0)?.w || 0.15 })), slider({ label: '内側のふち', min: 0, max: 0.4, def: 0, fmt: pct0, get: () => st(1)?.w || 0, set: (v) => up(1, { w: v }) }), colors('内側の色', () => st(1)?.c, (v) => up(1, { c: v, w: st(1)?.w || 0.08 })),
      h('h3', {}, '影と光'), slider({ label: '影', min: 0, max: 1, def: 0, fmt: pct0, get: () => t().shadow?.o || 0, set: (v) => { t().shadow = { x: 0.02, y: 0.04, b: 0.2, c: '#000000', ...t().shadow, o: v }; } }), slider({ label: '影のぼかし', min: 0, max: 0.8, def: 0.2, fmt: pct0, get: () => t().shadow?.b ?? 0.2, set: (v) => { t().shadow = { x: 0.02, y: 0.04, c: '#000000', o: 0.6, ...t().shadow, b: v }; } }), slider({ label: '発光', min: 0, max: 1.2, def: 0, fmt: pct0, get: () => t().glow?.b || 0, set: (v) => { t().glow = v ? { c: '#ff2f92', ...t().glow, b: v } : null; } }), colors('発光の色', () => t().glow?.c, (v) => { t().glow = { b: 0.5, ...t().glow, c: v }; }), slider({ label: '立体', min: 0, max: 0.35, def: 0, fmt: pct0, get: () => t().extr?.d || 0, set: (v) => { t().extr = v ? { c: '#1a1a1a', ...t().extr, d: v } : null; } }), colors('立体の色', () => t().extr?.c, (v) => { t().extr = { d: 0.1, ...t().extr, c: v }; }),
      h('h3', {}, '背景とグラデーション'), toggle('背景の帯', () => !!t().bg, (v) => { t().bg = v ? { c: '#161616', o: 0.8, px: 0.45, py: 0.22, r: 0.2 } : null; re(); }), t().bg ? [colors('帯の色', () => t().bg?.c, (v) => { t().bg = { ...t().bg, c: v }; }), slider({ label: '帯の濃さ', min: 0, max: 1, def: 0.8, fmt: pct0, get: () => t().bg?.o ?? 1, set: (v) => { t().bg.o = v; } }), slider({ label: '帯の丸み', min: 0, max: 1, def: 0.2, fmt: pct0, get: () => t().bg?.r ?? 0.2, set: (v) => { t().bg.r = v; } })] : null, toggle('グラデーション', () => !!t().grad, (v) => { t().grad = v ? ['#ffffff', '#ffb02e', 90] : null; re(); }), t().grad ? [colors('上の色', () => t().grad?.[0], (v) => { t().grad = [v, t().grad[1], 90]; }), colors('下の色', () => t().grad?.[1], (v) => { t().grad = [t().grad[0], v, 90]; })] : null, colors('*強調* の色', () => t().hl || '#ffd400', (v) => { t().hl = v; }), note('文字の中で *ここだけ* のように囲むと、その部分が強調の色になります。'));
  } else animPanel(root, c);
});
function animPanel(root, c) {
  const q = () => get(c.id) || c, A = () => (q().anim ||= {}), pv = () => { emit('seek', q().start); emit('play', Math.min(end(q()), q().start + 2.2)); };
  const mkp = (k, list, ttl) => [h('h3', {}, ttl), chips(Object.entries(list), () => A()[k]?.id || 'none', (v) => { if (v === 'none') delete A()[k]; else A()[k] = { dur: 0.5, ...A()[k], id: v }; live(); commit(ttl); pv(); }, true)];
  const chars = c.type === 'text', drop = (l) => (chars ? l : Object.fromEntries(Object.entries(l).filter(([k]) => !['type', 'chars', 'wipe', 'wave', 'karaoke', 'word', 'flicker'].includes(k))));
  root.append(...mkp('in', drop(ANIM_IN), '出るとき'), slider({ label: '長さ', min: 0.1, max: 3, step: 0.05, def: 0.5, fmt: sec, get: () => A().in?.dur ?? 0.5, set: (v) => { if (A().in) A().in.dur = v; } }), ...mkp('out', drop(ANIM_OUT), '消えるとき'), slider({ label: '長さ', min: 0.1, max: 3, step: 0.05, def: 0.5, fmt: sec, get: () => A().out?.dur ?? 0.5, set: (v) => { if (A().out) A().out.dur = v; } }), ...mkp('loop', drop(ANIM_LOOP), '表示中ずっと'), slider({ label: '速さ', min: 0.3, max: 3, step: 0.05, def: 1, fmt: (v) => v.toFixed(1) + '倍', get: () => A().loop?.sp ?? 1, set: (v) => { if (A().loop) A().loop.sp = v; } }));
}
def('anim', '動き', 'activity', (root) => {
  const c = selected(); if (!c || c.type === 'audio') return need(root);
  if (isMedia(c)) root.append(h('div', { class: 'sweep' }, btn('ゆっくり寄る', () => edit('ゆっくり寄る', () => kenBurns(get(c.id), 1)), { i: 'zoom-in' }), btn('ゆっくり引く', () => edit('ゆっくり引く', () => kenBurns(get(c.id), -1)), { i: 'zoom-out' })));
  animPanel(root, c);
});

// ---- 音 ----
let playing = null;
def('audio', '音', 'music', (root) => {
  const tab = (root._tab ||= 'bgm');
  root.append(seg([['bgm', 'BGM'], ['sfx', '効果音'], ['file', '読み込む']], () => root._tab, (v) => { root._tab = v; stopPreview(); re(); }));
  if (tab === 'file') { root.append(btn('音楽や声のファイルを選ぶ', () => pickFile('audio/*,video/*', (f) => emit('import', [f])), { i: 'plus', cls: 'pri big' }), note('動画ファイルを選ぶと、音だけを取り出して追加します。MP3、M4A、WAVなどに対応しています。')); return; }
  if (tab === 'sfx') { root.append(note('押すと鳴って、再生位置に追加します。'), cards(Object.keys(SFX).map((k) => [k, SFX[k][0], h('span', { class: 'th' }, ico('audio-lines', 24))]), { cls: 'sm', pick: (k) => { preview(sfxAsset(k).buffer); addSfx(k); } })); return; }
  root.append(note('長さを今の動画に合わせて、その場で作曲します。自分の動画に自由に使えます。'));
  const list = h('div', { class: 'list' });
  for (const k in GENRES) { const g = GENRES[k]; let made = null;
    const play = h('button', { class: 'ib', 'aria-label': `${g.n}を試聴`, onclick: async (e) => { e.stopPropagation(); const b = e.currentTarget; if (playing === k) { stopPreview(); playing = null; b.replaceChildren(ico('play', 20)); return; } b.replaceChildren(ico('hourglass', 20)); made ||= await bgmAsset(k, 24, 1 + Math.floor(Math.random() * 9000), 'try_' + k).then((a) => { a.hidden = true; return a; }); playing = k; list.querySelectorAll('.ib').forEach((x) => x.replaceChildren(ico('play', 20))); b.replaceChildren(ico('pause', 20)); const s = await preview(made.buffer, 14); s.onended = () => { if (playing === k) { playing = null; b.replaceChildren(ico('play', 20)); } }; } }, ico('play', 20));
    list.append(h('div', { class: 'item' }, play, h('div', {}, h('b', {}, g.n), h('small', {}, `${g.d}　♩${g.bpm}`)), btn('使う', async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = '作曲中'; stopPreview(); try { await addBgm(k, { seed: made?.synth.seed }); toast(`${g.n}のBGMを入れました`); emit('audio'); } finally { b.disabled = false; b.textContent = '使う'; } }, {}))); }
  root.append(list);
}, { lib: 1 });
def('vol', '音量', 'volume-2', (root) => {
  const c = soundOf(selected()); if (!c || !['video', 'audio'].includes(c.type)) return need(root, '音のあるクリップを選ぶと調整できます');
  const q = () => get(c.id) || c, a = asset(c);
  if (a?.noAudio) root.append(note('この動画には音が入っていません。'));
  root.append(slider({ label: '音量', min: 0, max: 2, def: 1, fmt: pct0, get: () => q().vol ?? 1, set: (v) => { q().vol = v; } }), slider({ label: 'フェードイン', min: 0, max: 5, step: 0.1, def: 0, fmt: sec, get: () => q().fi || 0, set: (v) => { q().fi = Math.min(v, q().dur); } }), slider({ label: 'フェードアウト', min: 0, max: 5, step: 0.1, def: 0, fmt: sec, get: () => q().fo || 0, set: (v) => { q().fo = Math.min(v, q().dur); } }));
  if (c.type === 'audio') root.append(toggle('声のときに下げる', () => !!q().duck, (v) => { q().duck = v; }, '動画の声がある間だけBGMを小さくします'));
  root.append(h('h3', {}, '声と音の加工'), chips(Object.entries(VOICE), () => q().voice || 'none', (v) => { q().voice = v === 'none' ? undefined : v; live(); commit('声の加工'); emit('play', q().start + 3); }, true));
  const vc = selected(); if (vc?.type === 'video' && !a?.noAudio) root.append(h('div', { class: 'sweep' }, btn('音だけ動かす', () => { detachAudio(vc.id); toast('映像と音を別々に動かせます'); }, { i: 'audio-lines' }), btn('無音をカット', () => { const r = cutSilence([vc.id]); toast(r.cut > 0.2 ? `${r.cut.toFixed(1)}秒ぶん詰めました` : '詰められる間はありません'); }, { i: 'scissors' })));
  if (a?.buffer && c.type === 'audio' && c.role !== 'sfx') { detectBeats(a); root.append(note(`テンポ：♩${a.bpm || a.bpm2 || '不明'}　目盛りの赤い点が拍の位置です。`), btn('切れ目を拍に合わせる', () => { const n = snapToBeats(2); toast(n ? `${n}か所を合わせました` : '合わせられる切れ目がありません'); }, { i: 'drum', cls: 'full' })); }
});

// ---- 効果・切り替え・フィルター ----
const byCat = (O) => { const m = {}; for (const k in O) (m[O[k][1]] ||= []).push(k); return m; };
const thumbRT = (cv, fn) => { const w = 132, hh = Math.round(clamp(132 / (S.P.w / S.P.h), 90, 170)), e = R.eng; cv.width = w; cv.height = hh; const rt = fn(e, w, hh), px = e.read(rt); e.free(rt); const im = new ImageData(new Uint8ClampedArray(px.buffer), w, hh); cv.getContext('2d').putImageData(im, 0, 0); };
/** 今の画面を縮めた見本の下地 */
function base(e, w, hh) { const r = e.rt(w, hh); const t = R.lastThumb?.(); if (t) { const u = e.upload('ui.base', t, t.width, t.height, t._v || 0); e.copy(u, r); } else { const g = e.gen('sea', w, hh, 1.4); e.copy(g, r); e.free(g); } return r; }
export const thumbOf = (cv, fn) => thumbRT(cv, (e, w, hh) => fn(e, w, hh, base(e, w, hh)));
def('fx', '効果', 'sparkles', (root) => {
  const c = selected(), onClip = c && isVisual(c) && c.type !== 'fx' && c.type !== 'adjust', self = c?.type === 'fx', cats = byCat(FX), tab = (root._tab ||= Object.keys(cats)[0]);
  const list = () => get(c?.id)?.fx || [];
  if (c && (onClip || self) && list().length) { for (const f of list()) { const q = () => list().find((x) => x.id === f.id) || f; root.append(h('div', { class: 'row' }, h('div', { style: 'flex:1' }, slider({ label: FX[f.id][0], min: 0, max: 1, def: FX[f.id][3], fmt: pct0, get: () => q().a, set: (v) => { q().a = v; } })), h('button', { class: 'ib s', 'aria-label': `${FX[f.id][0]}を外す`, onclick: () => { edit('効果を外す', (P) => { const k = get(c.id); k.fx = k.fx.filter((x) => x.id !== f.id); if (self && !k.fx.length) P.clips = P.clips.filter((x) => x.id !== k.id); }); re(); } }, ico('x', 18)))); if (FX[f.id][4]?.c1) root.append(colors('色', () => q().c1 || FX[f.id][4].c1, (v) => { q().c1 = v; })); if (FX[f.id][4]?.c2) root.append(colors('明るい側の色', () => q().c2 || FX[f.id][4].c2, (v) => { q().c2 = v; })); } if (self) root.append(btn('場所をしぼる（マスク）', () => emit('panel', 'mask'), { i: 'circle-dashed', cls: 'full' })); }
  root.append(note(onClip ? '選んでいるクリップだけにかかります。全体に重ねるときは選択を外してください。' : '再生位置から重ねます。長さはタイムラインで伸ばせます。'), chips(Object.keys(cats).map((k) => [k, k]), () => root._tab, (v) => { root._tab = v; re(); }), cards(cats[tab].map((k) => [k, FX[k][0], (cv) => thumbRT(cv, (e, w, hh) => e.fx(base(e, w, hh), { id: k }, 1.37, 0.8))]), { get: () => (onClip || self ? list().map((f) => f.id).at(-1) : ''), pick: (k) => { if (onClip || self) { const has = list().some((f) => f.id === k); if (has) edit('効果を外す', () => { const q = get(c.id); q.fx = q.fx.filter((f) => f.id !== k); }); else addFx(k, { clip: get(c.id) }); re(); } else { addFx(k); emit('added'); } } }));
}, { lib: 1 });
def('trans', '切り替え', 'blend', (root) => {
  const m = mains(), j = get(S.joint) || (selected()?.track === 'main' ? selected() : null) || clipAt(S.t), c = j && m.indexOf(j) < m.length - 1 ? j : m[m.indexOf(j) - 1];
  if (m.length < 2 || !c) return need(root, 'メインに2つ以上のクリップがあると、つなぎ目に付けられます。');
  const cats = byCat(TRANS), tab = (root._tab ||= '基本'), q = () => get(c.id) || c, pv = () => { emit('seek', Math.max(0, end(q()) - 0.9)); emit('play', end(q()) + 0.9); };
  root.append(note(`${m.indexOf(c) + 1}番目と${m.indexOf(c) + 2}番目のクリップの間`), slider({ label: '長さ', min: 0.1, max: 2, step: 0.05, def: 0.6, fmt: sec, get: () => q().trans?.dur ?? 0.6, set: (v) => { if (q().trans) q().trans.dur = v; } }), h('div', { class: 'sweep' }, btn('すべてに付ける', () => { const t = q().trans; if (!t) return toast('先に切り替えを選んでください'); edit('切り替えを全部に', () => mains().slice(0, -1).forEach((x) => setTransition(x, t.id, t.dur))); toast('すべてのつなぎ目に付けました'); }), btn('外す', () => { edit('切り替えを外す', () => { delete q().trans; }); re(); })), chips(Object.keys(cats).map((k) => [k, k]), () => root._tab, (v) => { root._tab = v; re(); }),
    cards(cats[tab].map((k) => [k, TRANS[k][0], (cv) => thumbRT(cv, (e, w, hh) => { const A = base(e, w, hh), B = e.gen('mount', w, hh, 2), o = e.rt(w, hh); e.trans(A, B, k, 0.5, o); e.free(A, B); return o; })]), { get: () => q().trans?.id || '', pick: (k) => { edit(`切り替え「${TRANS[k][0]}」`, () => setTransition(q(), k, q().trans?.dur || 0.6)); pv(); } }));
}, { lib: 1 });
const targets = () => { const c = selected(); return c && (isMedia(c) || c.type === 'adjust') ? [c] : S.mode === 'video' ? (clipAt(S.t) ? [clipAt(S.t)] : []) : c ? [c] : S.P.clips.filter(isMedia).slice(-1); };
def('look', 'フィルター', 'aperture', (root) => {
  const c = targets()[0]; if (!c) return need(root);
  const q = () => get(c.id) || c, cats = byCat(LOOKS), tab = (root._tab ||= '自然'), src = R.lastThumb?.();
  root.append(slider({ label: '強さ', min: 0, max: 1, def: 0.8, fmt: pct0, get: () => q().look?.a ?? 0.8, set: (v) => { if (q().look) q().look.a = v; } }), chips(Object.keys(cats).map((k) => [k, k]), () => root._tab, (v) => { root._tab = v; re(); }),
    cards([['', 'なし', (cv) => { if (src) { cv.width = src.width; cv.height = src.height; cv.getContext('2d').drawImage(src, 0, 0); } }], ...cats[tab].map((k) => [k, LOOKS[k][0], (cv) => { const s = src || genSprite('sea', {}, 1, 1, 90).cv; cv.width = Math.min(120, s.width); cv.height = Math.round((cv.width * s.height) / s.width); const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(s, 0, 0, cv.width, cv.height); g.putImageData(applyLookTo(g.getImageData(0, 0, cv.width, cv.height), k, 0.9), 0, 0); }])], { get: () => q().look?.id || '', pick: (k) => edit(k ? `フィルター「${LOOKS[k][0]}」` : 'フィルターを外す', () => { const x = q(); if (k) x.look = { id: k, a: x.look?.a ?? 0.8 }; else delete x.look; }) }));
  if (S.mode === 'video') root.append(btn('全部のクリップに使う', () => { const l = q().look; edit('フィルターを全部に', (P) => P.clips.filter(isMedia).forEach((x) => { if (l) x.look = { ...l }; else delete x.look; })); toast('全部のクリップに使いました'); }, { cls: 'full' }));
}, { lib: 1 });

// ---- 色 ----
const GR = [['exposure', '露出'], ['bright', '明るさ'], ['contrast', 'コントラスト'], ['highlights', 'ハイライト'], ['shadows', 'シャドウ'], ['whites', '白レベル'], ['blacks', '黒レベル'], ['temp', '色温度', 'linear-gradient(90deg,#3c7bd8,#d9d9d6,#f0a030)'], ['tint', '色かぶり', 'linear-gradient(90deg,#3faa55,#d9d9d6,#c74fb0)'], ['vib', '自然な彩度'], ['sat', '彩度'], ['hue', '色相', 'linear-gradient(90deg,#3cc,#36f,#c3f,#f33,#fc3,#3c3,#3cc)'], ['clarity', '明瞭度'], ['dehaze', 'かすみの除去'], ['sharp', 'シャープ', null, 0], ['fade', '色あせ', null, 0], ['skin', '美肌', null, 0], ['blur', 'ぼかし', null, 0]];
export const GRADE_KEYS = [...GR.map((g) => g[0]), 'vig'], CLR = ['curves', 'hc', 'hsl', 'hsls', 'wheels', 'vig', 'lut', 'look'];
def('grade', '色の調整', 'sliders-horizontal', (root) => {
  const c = targets()[0]; if (!c) return need(root);
  const q = () => get(c.id) || c, tab = (root._tab ||= 'basic');
  root.append(seg([['basic', '基本'], ['curve', 'カーブ'], ['hsl', '色別'], ['wheel', 'ホイール'], ['sec', '特定色'], ['scope', '計測']], () => root._tab, (v) => { root._tab = v; re(); }));
  if (tab === 'basic') {
    root.append(h('div', { class: 'sweep' }, btn('自動補正', async (e) => { e.currentTarget.disabled = true; await autoColor([c.id]); re(); }, { i: 'wand-sparkles', cls: 'pri' }), h('button', { class: 'btn', onpointerdown: () => { S.bypass = c.id; emit('frame'); }, onpointerup: () => { S.bypass = null; emit('frame'); }, onpointerleave: () => { if (S.bypass) { S.bypass = null; emit('frame'); } } }, ico('eye', 18), '押して比べる')));
    for (const [k, n, tr, mn] of GR) root.append(slider({ label: n, min: mn ?? -1, max: 1, def: 0, tr, kf: S.mode === 'video' ? ['g.' + k] : null, get: () => getProp(q(), 'g.' + k), set: (v) => setProp(q(), 'g.' + k, v) }));
    vigUi(root, slider({ label: '強さ', min: -1, max: 1, def: 0, kf: S.mode === 'video' ? ['g.vig'] : null, get: () => getProp(q(), 'g.vig'), set: (v) => setProp(q(), 'g.vig', v) }), q);
    root.append(h('div', { class: 'sweep' }, btn('リセット', () => edit('色をリセット', () => { const x = q(); x.grade = {}; for (const k of CLR) delete x[k]; for (const k in x.kf || {}) if (k.startsWith('g.')) delete x.kf[k]; })), S.mode === 'video' ? btn('全部に使う', () => { const x = clone(q()); edit('色を全部に', (P) => P.clips.filter(isMedia).forEach((y) => { y.grade = clone(x.grade); for (const k of [...CLR, 'lutA']) if (x[k]) y[k] = clone(x[k]); else delete y[k]; })); toast('全部のクリップに使いました'); }) : null),
      h('h3', {}, 'LUT（.cube）'), h('div', { class: 'sweep' }, btn('読み込む', () => pickFile('.cube', async (f) => { try { const a = { id: 'l' + Date.now().toString(36), kind: 'lut', name: f.name, lut: parseCube(await f.text()), ver: 1 }; S.assets.set(a.id, a); edit('LUT', () => { q().lut = a.id; q().lutA = 1; }); re(); } catch (err) { toast(err.message); } }), { i: 'folder-open' }), q().lut ? btn('外す', () => { edit('LUTを外す', () => { delete q().lut; }); re(); }) : null), q().lut ? slider({ label: 'LUTの強さ', min: 0, max: 1, def: 1, fmt: pct0, get: () => q().lutA ?? 1, set: (v) => { q().lutA = v; } }) : null);
    const others = S.mode === 'video' ? mains().filter((x) => x.id !== c.id && isMedia(x)) : [];
    if (others.length) root.append(h('h3', {}, '別のクリップに色を合わせる'), chips(others.map((x) => [x.id, `${mains().indexOf(x) + 1}番目`]), null, async (id) => { const n = await matchColor([c.id], id); toast(n ? '色の傾向を合わせました' : '合わせられませんでした'); }, true));
  } else if (tab === 'curve') { root.append(seg([['rgb', '明るさ'], ['hue', '色ごと']], () => root._cv || 'rgb', (v) => { root._cv = v; re(); })); if (root._cv === 'hue') hueUi(root, q, re); else curveUi(root, q); } else if (tab === 'sec') secUi(root, q, re); else if (tab === 'hsl') hslUi(root, q); else if (tab === 'wheel') wheelUi(root, q); else scopeUi(root);
}, { lib: 0, tall: 1 });
function curveUi(root, q) {
  let ch = (root._ch ||= 'm'); const cv = h('canvas', { class: 'curve', width: 560, height: 560 }), g = cv.getContext('2d'), col = { m: '#fff', r: '#ff6b5e', g: '#5fd07a', b: '#6aa8ff' }, pts = () => ((q().curves ||= {})[ch] ||= clone(ID_CURVE)); let k = -1;
  const draw = () => { g.clearRect(0, 0, 560, 560); g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 2; g.beginPath(); for (const x of [140, 280, 420]) { g.moveTo(x, 0); g.lineTo(x, 560); g.moveTo(0, x); g.lineTo(560, x); } g.moveTo(0, 560); g.lineTo(560, 0); g.stroke(); for (const c of ['r', 'g', 'b', 'm']) { const p = q().curves?.[c]; if (!p && c !== ch) continue; const l = curveLut(p || ID_CURVE); g.globalAlpha = c === ch ? 1 : 0.35; g.strokeStyle = col[c]; g.lineWidth = c === ch ? 5 : 3; g.beginPath(); l.forEach((v, i) => g.lineTo((i / 255) * 560, 560 - v * 560)); g.stroke(); } g.globalAlpha = 1; for (const p of q().curves?.[ch] || ID_CURVE) { g.beginPath(); g.arc(p[0] * 560, 560 - p[1] * 560, 13, 0, 7); g.fillStyle = col[ch]; g.fill(); g.lineWidth = 4; g.strokeStyle = '#1d1d1d'; g.stroke(); } };
  const at = (e) => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)]; };
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); const [x, y] = at(e), p = pts(); k = p.findIndex((z) => Math.hypot(z[0] - x, z[1] - y) < 0.075); if (k < 0) { p.push([x, y]); p.sort((a, b) => a[0] - b[0]); k = p.findIndex((z) => z[0] === x); } draw(); live(); };
  cv.onpointermove = (e) => { if (k < 0 || !e.buttons) return; const [x, y] = at(e), p = pts(), lo = k ? p[k - 1][0] + 0.02 : 0, hi = k < p.length - 1 ? p[k + 1][0] - 0.02 : 1; p[k] = [clamp(x, lo, hi), y]; draw(); live(); };
  cv.onpointerup = () => { k = -1; commit('トーンカーブ'); };
  cv.ondblclick = (e) => { const [x, y] = at(e), p = pts(), i = p.findIndex((z) => Math.hypot(z[0] - x, z[1] - y) < 0.075); if (i > 0 && i < p.length - 1) { p.splice(i, 1); draw(); live(); commit('トーンカーブ'); } };
  const set = (o, n) => { edit(n, () => { q().curves = clone(o); }); draw(); };
  root.append(seg([['m', '全体'], ['r', '赤'], ['g', '緑'], ['b', '青']], () => ch, (v) => { ch = root._ch = v; draw(); }), cv, chips([['s', 'S字'], ['ss', '強いS字'], ['up', '明るく'], ['matte', 'マット'], ['x', 'リセット']], null, (v) => { if (v === 'x') { edit('カーブをリセット', () => { delete q().curves; }); draw(); } else set({ m: { s: [[0, 0], [0.25, 0.2], [0.75, 0.81], [1, 1]], ss: [[0, 0], [0.25, 0.14], [0.75, 0.87], [1, 1]], up: [[0, 0], [0.45, 0.58], [1, 1]], matte: [[0, 0.1], [0.3, 0.28], [0.75, 0.78], [1, 0.95]] }[v] }, 'トーンカーブ'); }), note('線を押すと点が増え、点を2回押すと消えます。'));
  sync(cv, draw);
}
function hslUi(root, q) {
  const N = [['赤', '#e8453c'], ['橙', '#f08a2c'], ['黄', '#ecc92f'], ['緑', '#4cae4f'], ['水', '#35b5bd'], ['青', '#3f6fe0'], ['紫', '#8a56d6'], ['桃', '#dd4fa5']]; let i = (root._i ??= 5);
  const v = (k) => q().hsl?.[i]?.[k] || 0, s = (k, x) => { const a = ((q().hsl ||= {})[i] ||= [0, 0, 0]); a[k] = x; };
  root.append(h('div', { class: 'sw' }, N.map(([n, c], k) => h('button', { style: `background:${c}`, 'aria-label': n, 'aria-pressed': k === i ? 'true' : 'false', onclick: () => { root._i = k; re(); } }))), note(`${N[i][0]}系の色だけを変えます。`), slider({ label: '色相', get: () => v(0), set: (x) => s(0, x) }), slider({ label: '彩度', get: () => v(1), set: (x) => s(1, x) }), slider({ label: '輝度', get: () => v(2), set: (x) => s(2, x) }), btn('リセット', () => { edit('色別をリセット', () => { delete q().hsl; }); }, { cls: 'full' }));
}
function wheelUi(root, q) {
  const mk1 = (k, n) => { const w = h('div', { class: 'wheel' }, h('i')), val = () => q().wheels?.[k] || [0, 0, 0], put = (e) => { const r = w.getBoundingClientRect(); let x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } if (m < 0.08) x = y = 0; (q().wheels ||= {})[k] = [x, y, val()[2]]; live(); mark(); }; const mark = () => { const [x, y] = val(); w.firstChild.style.left = 50 + x * 50 + '%'; w.firstChild.style.top = 50 + y * 50 + '%'; }; w.onpointerdown = (e) => { w.setPointerCapture(e.pointerId); put(e); }; w.onpointermove = (e) => { if (e.buttons) put(e); }; w.onpointerup = () => commit(n + 'の色'); w.ondblclick = () => { (q().wheels ||= {})[k] = [0, 0, val()[2]]; live(); commit(n + 'の色'); }; sync(w, mark); return h('div', {}, w, n); };
  root.append(h('div', { class: 'wheels' }, mk1('l', '暗部'), mk1('m', '中間'), mk1('h', '明部')));
  for (const [k, n] of [['l', '暗部の明るさ'], ['m', '中間の明るさ'], ['h', '明部の明るさ']]) root.append(slider({ label: n, get: () => q().wheels?.[k]?.[2] || 0, set: (v) => { const a = q().wheels?.[k] || [0, 0, 0]; (q().wheels ||= {})[k] = [a[0], a[1], v]; } }));
  root.append(btn('リセット', () => edit('ホイールをリセット', () => { delete q().wheels; }), { cls: 'full' }));
}
function scopeUi(root) {
  const cv = h('canvas', { class: 'scope', width: 480, height: 240 }); let k = (root._sc ||= 'wave');
  root.append(seg([['wave', '波形'], ['parade', 'RGB'], ['vector', 'ベクトル'], ['hist', 'ヒスト']], () => k, (v) => { k = root._sc = v; draw(); }), cv, note('今映っている画面を測っています。波形は上ほど明るく、ベクトルの斜めの線は肌色の目安です。'));
  const draw = () => { const f = R.probe?.(192); if (f) drawScope(cv, k, f.px, f.w, f.h); }; sync(cv, draw); draw(); root._live = setInterval(() => { if (!cv.isConnected) return clearInterval(root._live); if (S.playing) draw(); }, 120);
}

// ---- 形・位置 ----
def('transform', '位置と大きさ', 'move', (root) => {
  const c = selected(); if (!c || c.type === 'audio' || c.type === 'fx' || c.type === 'adjust') return need(root);
  const q = () => get(c.id) || c, vid = S.mode === 'video';
  root.append(prop(c, 'scale', { label: '大きさ', min: 0.05, max: 6, def: 1, log: 1, fmt: pct0, kf: vid ? ['scale'] : null, get: () => getProp(q(), 'scale'), set: (v) => setProp(q(), 'scale', v) }));
  for (const [k, n, mn, mx, f, st] of [['x', '左右', -1, 1, pct, 0.001], ['y', '上下', -1, 1, pct, 0.001], ['rot', '回転', -180, 180, deg, 1], ['op', '不透明度', 0, 1, pct0, 0.01]]) root.append(slider({ label: n, min: mn, max: mx, step: st, def: k === 'op' ? 1 : 0, fmt: f, kf: vid ? [k] : null, get: () => getProp(q(), k), set: (v) => setProp(q(), k, v) }));
  root.append(h('div', { class: 'chips wrap' }, ...[['中央', () => { setProp(q(), 'x', 0); setProp(q(), 'y', 0); }], isMedia(c) ? ['全体を表示', () => { q().fit = 'contain'; setProp(q(), 'scale', 1); setProp(q(), 'x', 0); setProp(q(), 'y', 0); }] : null, isMedia(c) ? ['画面いっぱい', () => { q().fit = 'cover'; setProp(q(), 'scale', 1); setProp(q(), 'x', 0); setProp(q(), 'y', 0); }] : null, ['左右反転', () => { q().flipH = !q().flipH; }], ['上下反転', () => { q().flipV = !q().flipV; }], ['90°回す', () => { setProp(q(), 'rot', ((getProp(q(), 'rot') + 270) % 360) - 180); }]].filter(Boolean).map(([n, f]) => h('button', { class: 'chip', onclick: () => edit(n, f) }, n))));
  if (vid) { root.append(h('div', { class: 'row' }, kfButton(['x', 'y', 'scale', 'rot', 'op']), h('span', { style: 'font-size:14px' }, 'まとめてキーフレームを打つ'))); const ks = kfTimes(c); if (ks.length) root.append(chips(ks.map((t, i) => [t, `${i + 1}：${t.toFixed(1)}秒`]), null, (t) => emit('seek', c.start + t)), h('h3', {}, '動きの付き方'), chips(Object.entries(EASE_NAMES), () => Object.values(q().kf)[0]?.[0]?.e || 'io', (v) => edit('動きの付き方', () => { for (const a of Object.values(q().kf)) for (const k of a) k.e = v; }), true), btn('キーフレームを全部消す', () => { edit('キーフレームを消す', () => { q().kf = {}; }); re(); }, { cls: 'full' })); }
  if (isMedia(c)) root.append(h('h3', {}, '台形・遠近'), slider({ label: '左右の遠近', min: -0.4, max: 0.4, def: 0, get: () => q().pv?.[0] || 0, set: (v) => { persp(q(), v, q().pv?.[1] || 0); } }), slider({ label: '上下の遠近', min: -0.4, max: 0.4, def: 0, get: () => q().pv?.[1] || 0, set: (v) => { persp(q(), q().pv?.[0] || 0, v); } }));
});
const persp = (c, a, b) => { c.pv = [a, b]; if (!a && !b) { delete c.pin; delete c.pv; return; } const l = Math.max(0, a) / 2, r = Math.max(0, -a) / 2, t = Math.max(0, b) / 2, d = Math.max(0, -b) / 2; c.pin = [[t, l], [-t, r], [-d, -r], [d, -l]]; };
def('crop', '切り抜き', 'crop', (root) => {
  const c = selected(); if (!c || !isMedia(c) || c.type === 'gen') return need(root, '動画か写真を選ぶと切り抜けます');
  const a = asset(c), D = { c, sw: a?.w || 1, sh: a?.h || 1 };
  setMode('crop', D);
  root.append(chips([['0', '自由'], ['1', '1:1'], ['0.5625', '9:16'], ['1.77778', '16:9'], ['0.8', '4:5'], ['1.33333', '4:3'], ['0.75', '3:4']], () => D.ratio || 0, (v) => Stage.tools.crop.setRatio(+v)), h('div', { class: 'sweep' }, btn('元に戻す', () => { D.r = { l: 0, t: 0, r: 0, b: 0 }; Stage.tools.crop.setRatio(0); }), btn('切り抜く', () => { edit('切り抜き', () => { const q = get(c.id), r = D.r; if (r.l + r.r + r.t + r.b < 0.002) delete q.crop; else q.crop = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v, 4)])); }); emit('closepanel'); }, { cls: 'pri', i: 'check' })));
}, { leave: () => { if (Stage.mode === 'crop') setMode('select'); } });
def('mask', 'マスク', 'circle-dashed', (root) => {
  const c = selected(); if (!c || c.type === 'audio') return need(root);
  const q = () => get(c.id) || c;
  const go = () => { if (q().mask?.type && Stage.mode !== 'mask') setMode('mask', { c: q() }); else if (!q().mask?.type && Stage.mode === 'mask') setMode('select'); else if (Stage.data) Stage.data.c = q(); };
  root.append(chips([['', 'なし'], ['circle', '円'], ['rect', '四角'], ['linear', '直線'], ['mirror', '帯'], ['heart', 'ハート'], ['star', '星']], () => q().mask?.type || '', (v) => { edit('マスク', () => { const x = q(); if (!v) delete x.mask; else x.mask = { x: 0, y: 0, w: 0.6, h: v === 'mirror' ? 0.4 : 0.6, rot: 0, feather: 0.08, round: 0, ...x.mask, type: v }; }); go(); re(); }));
  if (q().mask?.type) root.append(slider({ label: '境目のぼかし', min: 0, max: 1, def: 0.08, fmt: pct0, get: () => q().mask?.feather ?? 0.08, set: (v) => { q().mask.feather = v; } }), slider({ label: '角の丸み', min: 0, max: 1, def: 0, fmt: pct0, get: () => q().mask?.round ?? 0, set: (v) => { q().mask.round = v; } }), toggle('内と外を入れ替える', () => q().mask?.inv, (v) => { q().mask.inv = v; }), S.mode === 'video' ? h('div', { class: 'row' }, kfButton(['m.x', 'm.y', 'm.w', 'm.h', 'm.rot']), h('span', { style: 'font-size:14px' }, '動きに合わせてキーフレームを打つ')) : null, note('画面の点をつまんで動かせます。2本指で大きさと傾きも変えられます。'));
  go();
}, { leave: () => { if (Stage.mode === 'mask') setMode('select'); } });
def('blend', '合成', 'layers', (root) => {
  const c = selected(); if (!c || c.type === 'audio') return need(root);
  const q = () => get(c.id) || c;
  root.append(slider({ label: '不透明度', min: 0, max: 1, def: 1, fmt: pct0, kf: S.mode === 'video' ? ['op'] : null, get: () => getProp(q(), 'op'), set: (v) => setProp(q(), 'op', v) }), h('h3', {}, '描画モード'), chips(Object.entries(BLENDS), () => q().blend || 'normal', (v) => { q().blend = v; live(); commit('描画モード'); }, true));
  if (isMedia(c)) root.append(h('h3', {}, '枠と影'), slider({ label: '角の丸み', min: 0, max: 1, def: 0, fmt: pct0, get: () => q().radius || 0, set: (v) => { q().radius = v; } }), slider({ label: '枠線', min: 0, max: 0.12, step: 0.002, def: 0, fmt: (v) => Math.round(v * 1000), get: () => q().border || 0, set: (v) => { q().border = v; } }), colors('枠の色', () => q().borderColor || '#ffffff', (v) => { q().borderColor = v; }), slider({ label: '影', min: 0, max: 1, def: 0, fmt: pct0, get: () => q().shadow?.op || 0, set: (v) => { q().shadow = v ? { blur: 0.25, y: 0.03, ...q().shadow, op: v } : null; } }));
});
def('key', 'クロマキー', 'pipette', (root) => {
  const c = selected(); if (!c || !isMedia(c)) return need(root);
  const q = () => get(c.id) || c, on_ = (o) => { q().key = { on: true, color: '#1fbf3a', sim: 0.18, smooth: 0.08, spill: 0.15, ...q().key, ...o }; };
  root.append(toggle('背景の色を抜く', () => q().key?.on, (v) => { on_({ on: v }); re(); }), note('グリーンバックなど、単色の背景を透明にします。'));
  if (q().key?.on) root.append(btn('画面から色を選ぶ', () => { toast('抜きたい色を画面で押してください'); setMode('pick', { bypass: c.id, done: (hex) => { if (hex) edit('抜く色', () => on_({ color: hex })); re(); } }); }, { i: 'pipette', cls: 'full' }), colors('抜く色', () => q().key.color, (v) => on_({ color: v }), ['#1fbf3a', '#00b140', '#1d5fe0', '#ffffff', '#000000']), slider({ label: '範囲', min: 0, max: 0.6, def: 0.18, fmt: pct0, get: () => q().key?.sim, set: (v) => on_({ sim: v }) }), slider({ label: 'なめらかさ', min: 0, max: 0.4, def: 0.08, fmt: pct0, get: () => q().key?.smooth, set: (v) => on_({ smooth: v }) }), slider({ label: '色移り除去', min: 0, max: 0.6, def: 0.15, fmt: pct0, get: () => q().key?.spill, set: (v) => on_({ spill: v }) }));
});
def('cut', 'AI切り抜き', 'person-standing', (root) => {
  const c = selected(); if (!c || !isMedia(c) || c.type === 'gen') return need(root, '動画か写真を選んでください');
  const q = () => get(c.id) || c, up = (o) => { q().cut = { on: true, mode: 'remove', soft: 0.3, grow: 0, ...q().cut, ...o }; };
  root.append(chips([['', 'オフ'], ['remove', '背景を消す'], ['blur', '背景をぼかす'], ['color', '背景を単色に'], ['bw', '背景を白黒に'], ['dim', '背景を暗く'], ['invert', c.type === 'video' ? '人物を消す' : '主役を消す']], () => (q().cut?.on ? q().cut.mode : ''), (v) => { resetCut(c); edit('AI切り抜き', () => { if (!v) { if (q().cut) q().cut.on = false; } else up({ on: true, mode: v }); }); re(); }, true));
  if (!q().cut?.on) root.append(note(c.type === 'video' ? '人物を見つけて切り抜きます。計算はこの端末の中だけで行います。' : '人・物・動物などの主役を見つけて切り抜きます。計算はこの端末の中だけで行います。'));
  else { root.append(slider({ label: '範囲', min: -1, max: 1, def: 0, get: () => q().cut?.grow || 0, set: (v) => up({ grow: v }) }), slider({ label: '境目', min: 0, max: 1, def: 0.3, fmt: pct0, get: () => q().cut?.soft ?? 0.3, set: (v) => up({ soft: v }) })); if (q().cut.mode === 'blur') root.append(slider({ label: 'ぼかし', min: 0.05, max: 1, def: 0.5, fmt: pct0, get: () => q().cut?.amt ?? 0.5, set: (v) => up({ amt: v }) })); if (q().cut.mode === 'color') root.append(colors('背景色', () => q().cut?.color || '#ffffff', (v) => up({ color: v }))); if (['remove', 'color'].includes(q().cut.mode)) root.append(slider({ label: '縁取り', min: 0, max: 0.05, step: 0.001, def: 0, fmt: (v) => Math.round(v * 1000), get: () => q().cut?.stroke || 0, set: (v) => up({ stroke: v }) }), colors('縁の色', () => q().cut?.strokeColor || '#ffffff', (v) => up({ strokeColor: v }))); if (c.type !== 'video') root.append(h('h3', {}, '見つけ方'), seg([['subject', '主役を探す'], ['person', '人物だけ']], () => q().cut?.model || 'subject', (v) => { edit('見つけ方', () => up({ model: v })); })); }
});
def('speed', '速度', 'gauge', (root) => {
  const c = selected(); if (!c || !(['video', 'audio', 'gen'].includes(c.type))) return need(root, '動画か音のクリップを選んでください');
  const q = () => get(c.id) || c, re2 = (fn, n) => { edit(n, fn); };
  root.append(slider({ label: '速さ', min: 0.1, max: 10, def: 1, log: 1, fmt: (v) => (v < 10 ? v.toFixed(v < 1 ? 2 : 1) : v.toFixed(0)) + '倍', get: () => (q().curve ? 1 : q().speed || 1), set: (v) => { const r = [0.25, 0.5, 1, 1.5, 2, 3, 4, 5, 8].find((x) => Math.abs(Math.log(x / v)) < 0.035); setSpeed(q(), r || round(v, 2)); relay(); } }), chips([[0.25, '0.25倍'], [0.5, '0.5倍'], [1, '1倍'], [1.5, '1.5倍'], [2, '2倍'], [4, '4倍'], [8, '8倍']], () => (q().curve ? '' : q().speed), (v) => re2(() => setSpeed(q(), v), '速度')));
  if (c.type === 'video') root.append(h('h3', {}, '速度の変化'), cards([['', 'なし'], ...Object.entries(SPEED_CURVES).map(([k, v]) => [k, v[0]])].map(([k, n]) => [k, n, (cv) => { cv.width = 140; cv.height = 100; const g = cv.getContext('2d'); g.strokeStyle = getComputedStyle(root).color; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); if (!k) { g.moveTo(16, 50); g.lineTo(124, 50); } else SPEED_CURVES[k][1].forEach(([x, y]) => g.lineTo(14 + x * 112, 82 - (Math.log(y / 0.2) / Math.log(30)) * 68)); g.stroke(); }]), { get: () => { const s = JSON.stringify(q().curve); return s && s !== 'null' ? Object.keys(SPEED_CURVES).find((k) => JSON.stringify(SPEED_CURVES[k][1]) === s) || '-' : ''; }, pick: (k) => re2(() => setSpeed(q(), 1, k ? SPEED_CURVES[k][1] : null), '速度の変化') }), toggle('逆再生', () => q().rev, (v) => { q().rev = v; }));
  if (c.type !== 'gen') root.append(toggle('声の高さを保つ', () => q().pitch !== false, (v) => { q().pitch = v; }));
});
const relay = () => { /* 速度のドラッグ中も、重なったら後ろをずらす */ let t = 0; for (const c of mains()) { if (c.start < t) { for (const p of partners(c)) p.start += t - c.start; c.start = t; } t = end(c); } };

// ---- 全体 ----
def('ratio', '画面の比率', 'proportions', (root) => {
  root.append(cards(Object.entries(RATIOS).map(([k, [w, hh, d]]) => [k, k, h('span', { class: 'th' }, h('i', { style: `display:block;border:2.5px solid currentColor;border-radius:4px;width:${(w / Math.max(w, hh)) * 40}px;height:${(hh / Math.max(w, hh)) * 40}px`, title: d }))]), { cls: 'sm rt', get: () => ratioName(), pick: (k) => { edit(`比率 ${k}`, () => setRatio(k)); emit('resize'); } }), note(RATIOS[ratioName()]?.[2] || `${S.P.w}×${S.P.h}`));
  if (S.mode === 'image') { const w = h('input', { type: 'text', inputMode: 'numeric', value: S.P.w, 'aria-label': '幅' }), hh = h('input', { type: 'text', inputMode: 'numeric', value: S.P.h, 'aria-label': '高さ' }); root.append(h('h3', {}, '大きさ（px）'), h('div', { class: 'row' }, w, '×', hh, btn('変更', () => { const a = clamp(parseInt(w.value) || S.P.w, 16, 4096), b = clamp(parseInt(hh.value) || S.P.h, 16, 4096); edit('キャンバスの大きさ', (P) => { P.w = a; P.h = b; }); emit('resize'); re(); }))); }
  root.append(h('h3', {}, S.mode === 'image' ? '背景' : '余白の背景'), S.mode === 'video' ? chips([['blur', 'ぼかし'], ['#000000', '黒'], ['#ffffff', '白'], ['#f3efe6', '生成り'], ['#e8402a', '朱']], () => S.P.bg, (v) => { edit('余白の背景', (P) => { P.bg = v; }); }, true) : toggle('透明にする', () => S.P.bg === 'none', (v) => { S.P.bg = v ? 'none' : '#ffffff'; emit('resize'); }), colors('色', () => (isColor(S.P.bg) ? S.P.bg : ''), (v) => { S.P.bg = v; emit('resize'); }));
  if (S.mode === 'video') root.append(h('h3', {}, 'なめらかさ'), seg([[24, '24コマ 映画'], [30, '30コマ 標準'], [60, '60コマ なめらか']], () => S.P.fps, (v) => { S.P.fps = v; commit('コマ数'); }), btn('全クリップを画面いっぱいに', () => edit('画面いっぱいに', (P) => P.clips.filter((c) => isMedia(c) && c.track === 'main').forEach((c) => { c.fit = 'cover'; c.scale = 1; c.x = c.y = 0; }))));
});

export { splitHere, deleteSel, toMain, toOverlay, freezeFrame, lane, trackKind, syncDur, setKf, on, mkCanvas, timelineBeats, localT };
