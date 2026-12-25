// ソース：素材を先に見て、使う範囲（イン・アウト）を決めてからタイムラインに入れる
import { S, h, ico, clamp, emit, tcf, toast, throttleFrame } from './util.js';
import { asset, clipFromAsset, edit, end, hold, place, loops } from './project.js';
import { patchOf } from './timeline.js';
import { urlOf } from './media.js';

export const Src = { id: null, in: 0, out: 0, t: 0, focus: false, use: 'av' };
let root, screen, v, bar, tcNow, tcLen, name, playB, useBox, raf = 0;
const A = () => S.assets.get(Src.id), dur = () => A()?.dur || 3, fps = () => S.P?.fps || 30;

/** 最初に見せる素材（まだ何も選ばれていないとき） */
const first = () => [...S.assets.values()].find((a) => a.kind === 'video' && !a.hidden) || [...S.assets.values()].find((a) => a.kind === 'image' && !a.hidden);
export function openSource(id, range) {
  const a = S.assets.get(id); if (!a) return; pauseSource();
  Src.id = id; Src.in = range?.[0] ?? 0; Src.out = range?.[1] ?? (a.dur || 3); Src.t = Src.in; Src.use = 'av'; if (root) load();
}
export function pauseSource() { v?.pause?.(); cancelAnimationFrame(raf); raf = 0; if (playB) playB.replaceChildren(ico('play', 18)); }
export function toggleSource() { if (!v?.play) return; if (v.paused) { emit('pause'); if (v.currentTime >= Src.out - 0.05) v.currentTime = Src.in; v.muted = false; v.play().catch(() => {}); playB.replaceChildren(ico('pause', 18)); const run = () => { Src.t = v.currentTime; paint(); if (v.currentTime >= Src.out) { pauseSource(); return; } raf = requestAnimationFrame(run); }; raf = requestAnimationFrame(run); } else pauseSource(); }
export function seekSource(t) { Src.t = clamp(t, 0, dur()); if (v?.play) { if (!v.paused) pauseSource(); v.currentTime = Math.min(Src.t, Math.max(0, dur() - 0.03)); } paint(); }
export function markSource(side) { if (side === 'in') { Src.in = Math.min(Src.t, dur() - 0.1); if (Src.out <= Src.in + 0.05) Src.out = dur(); } else { Src.out = Math.max(Src.t, 0.1); if (Src.in >= Src.out - 0.05) Src.in = 0; } paint(); }
/** タイムラインへ。how: insert / over / stack / end */
export function sendSource(how = 'insert') {
  const a = A(); if (!a) return toast('先に素材を選んでください'); if (loops(a)) return toast('このシーケンスは、自分の中には置けません'); pauseSource();
  const len = Math.max(0.1, Src.out - Src.in), n = { insert: '挿入', over: '上書き', stack: '上に重ねる', end: '末尾に追加' }[how], only = a.kind === 'video' ? Src.use : 'av';
  const io = S.P.io, t = how !== 'end' && io ? io[0] : S.t, c = edit(n, () => {
    const o = a.kind === 'image' ? {} : { in: Src.in, len }, A = a.kind === 'audio', V = patchOf('v')?.id, AU = patchOf('a')?.id; let r;
    if (only === 'a' || A) r = place(clipFromAsset({ ...a, kind: 'audio' }, { ...o, ...(A ? {} : { name: a.name }) }), how === 'stack' ? 'stack' : how, t, AU); else r = place(clipFromAsset(a, { ...o, ...(only === 'v' ? { vol: 0 } : {}) }), how, t, how === 'stack' ? null : V);
    if (how !== 'end') hold(); S.sel = [r.id]; return r;
  });
  if (c) { emit('seek', how === 'end' ? c.start + 0.01 : end(c)); emit('added'); toast(`「${a.name}」を${n === '挿入' ? '挿入しました' : n === '上書き' ? '上書きしました' : n === '上に重ねる' ? '上に重ねました' : '末尾に追加しました'}`); }
}

function load() {
  const a = A(); screen.replaceChildren(); v = null; name.textContent = a ? a.name : 'ソース';
  if (!a) { screen.append(h('p', {}, '素材を選ぶと、ここで中身を確認できます')); paint(); return; }
  if (a.kind === 'video') { v = h('video', { src: urlOf(a), playsInline: true, preload: 'auto', muted: true, onseeked: () => paint(), onloadeddata: () => { v.currentTime = Math.max(0.01, Src.t); } }); screen.append(v); } else if (a.kind === 'image') { const c = h('canvas'), k = Math.min(1, 720 / Math.max(a.w, a.h)); c.width = a.w * k; c.height = a.h * k; c.getContext('2d').drawImage(a.cv, 0, 0, c.width, c.height); screen.append(c); } else { v = h('audio', { src: urlOf(a), preload: 'auto' }); const c = h('canvas', { width: 600, height: 200, class: 'wv' }), g = c.getContext('2d'); g.fillStyle = '#6fa8df'; const p = a.peaks || []; for (let x = 0; x < 200; x++) { let m = 0; for (let i = Math.floor((x / 200) * p.length), e = Math.floor(((x + 1) / 200) * p.length); i < e; i++) m = Math.max(m, p[i]); const hh = Math.max(2, m * 180); g.fillRect(x * 3, 100 - hh / 2, 2, hh); } screen.append(c, v); }
  useBox.hidden = !(a.kind === 'video' && a.peaks); for (const b of useBox.children) b.setAttribute('aria-pressed', b.dataset.v === Src.use); paint();
}
const paint = throttleFrame(() => {
  if (!root) return; const D = dur(), p = (x) => clamp(x / D, 0, 1).toFixed(5), still = A()?.kind === 'image';
  bar.style.setProperty('--i', p(Src.in)); bar.style.setProperty('--o', p(Src.out)); bar.style.setProperty('--t', p(Src.t)); bar.classList.toggle('still', still);
  tcNow.textContent = still ? '静止画' : tcf(Src.t, fps()); tcLen.textContent = still ? '3秒で追加' : `範囲 ${tcf(Src.out - Src.in, fps()).slice(3)}`;
});
export function sourceView() {
  if (!root) {
    const b = (i, l, f, k) => h('button', { class: 'ib s', 'aria-label': l, title: k ? `${l}（${k}）` : l, onclick: f }, ico(i, 18));
    let d = null; const at = (e) => { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left - 8) / (r.width - 16), 0, 1) * dur(); };
    bar = h('div', { class: 'sbar', onpointerdown: (e) => { if (!A() || A().kind === 'image') return; bar.setPointerCapture(e.pointerId); const t = at(e), k = 12 / (bar.clientWidth / dur()); d = Math.abs(t - Src.in) < k && Math.abs(t - Src.in) <= Math.abs(t - Src.out) ? 'in' : Math.abs(t - Src.out) < k ? 'out' : 't'; mv(e); }, onpointermove: (e) => d && mv(e), onpointerup: () => { d = null; }, onpointercancel: () => { d = null; } }, h('i', { class: 'rg' }), h('i', { class: 'in' }), h('i', { class: 'out' }), h('i', { class: 'now' }));
    const mv = (e) => { const t = at(e); if (d === 'in') Src.in = Math.min(t, Src.out - 0.1); else if (d === 'out') Src.out = Math.max(t, Src.in + 0.1); seekSource(t); };
    playB = h('button', { class: 'ib s pl', 'aria-label': 'ソースを再生', onclick: toggleSource }, ico('play', 18));
    useBox = h('div', { class: 'use', role: 'group', 'aria-label': '使う部分' }, [['av', '映像と音'], ['v', '映像だけ'], ['a', '音だけ']].map(([k, t]) => h('button', { data: { v: k }, onclick: () => { Src.use = k; for (const x of useBox.children) x.setAttribute('aria-pressed', x.dataset.v === k); } }, t)));
    root = h('div', { class: 'srcv', onpointerdown: () => { Src.focus = true; } }, (screen = h('div', { class: 'scr', onclick: toggleSource })), bar,
      h('div', { class: 'sinfo' }, (tcNow = h('b')), (name = h('span', { class: 'nm' })), (tcLen = h('span'))),
      h('div', { class: 'sbtn' }, b('brackets', 'イン点からアウト点まで再生', () => { seekSource(Src.in); setTimeout(toggleSource, 60); }), h('button', { class: 'btn sm', title: 'イン点（I）', onclick: () => markSource('in') }, 'イン'), b('step-back', '1コマ戻る', () => seekSource(Src.t - 1 / fps())), playB, b('step-forward', '1コマ進む', () => seekSource(Src.t + 1 / fps())), h('button', { class: 'btn sm', title: 'アウト点（O）', onclick: () => markSource('out') }, 'アウト')),
      useBox, h('div', { class: 'sput' }, h('button', { class: 'btn pri', title: '再生位置に割り込ませる（,）', onclick: () => sendSource('insert') }, '挿入'), h('button', { class: 'btn', title: '再生位置から置き換える（.）', onclick: () => sendSource('over') }, '上書き'), h('button', { class: 'btn', onclick: () => sendSource('stack') }, '重ねる'), h('button', { class: 'btn', onclick: () => sendSource('end') }, '末尾へ')));
  }
  if (!Src.id || !S.assets.has(Src.id)) { const a = first(); if (a) { Src.id = null; openSource(a.id); return root; } }
  if (!screen.firstChild || (v && !v.isConnected && !root.contains(v))) load(); else paint();
  return root;
}
export { asset };
