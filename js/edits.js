// タイムラインの編集命令。ボタンもキーもメニューも、ここの関数を呼ぶ
import { S, h, clamp, clone, dialog, emit, parseTc, round, tcf, toast, uid } from './util.js';
import { aTracks, asset, clipAt, closeGap, copyClips, cutRanges, duplicate, duration, edit, end, extractRange, frame, get, getProp, group, hasBoard, hold, insert, isMedia, isVisual, liftRange, linkUp, mains, moveClips, nextOf, onTrack, openGap, partners, pasteAttrs, pasteClips, place, prevOf, remove, rippleDelete, roll, select, selected, setIo, setSpeed, setTransition, soundOf, split, srcTime, toggleMark, track, trimFree, trimRipple, ungroup, unlink, vTracks, withLinks } from './project.js';
import { patchOf, targeted } from './timeline.js';
import { Src, openSource, seekSource } from './source.js';

const E = () => 0.6 / S.P.fps, locked = (c) => !!track(c.track)?.lock, need = '先にクリップを選んでください';
/** 再生位置にかかっているクリップ */
export const under = (t = S.t) => S.P.clips.filter((c) => t > c.start + E() && t < end(c) - E() && !locked(c));
const once = (l) => { const seen = new Set(); return l.filter((c) => { if (!c.link || S.linked === false) return true; if (seen.has(c.link)) return false; seen.add(c.link); return true; }); };
const scene = () => under().filter((c) => c.track === 'main' || targeted(track(c.track)));

// ---- 切る・消す ----
export function splitHere() {
  const l = under(); if (!l.length) { toast('再生位置にクリップがありません'); return false; }
  let cs = l.filter((c) => S.sel.includes(c.id)); if (!cs.length) cs = l.filter((c) => targeted(track(c.track))); if (!cs.length) cs = [l[l.length - 1]];
  const made = edit('分割', () => { hold(); return once(cs).map((c) => split(c.id, S.t)).filter(Boolean); }); if (made?.length) { select(made.map((c) => c.id)); navigator.vibrate?.(10); } else toast('切れ目に近すぎて分割できません'); return !!made?.length;
}
export function splitAll() { const l = under(); if (!l.length) return toast('再生位置にクリップがありません'); edit('すべての段を分割', () => { hold(); for (const c of once(l)) split(c.id, S.t); }); }
/** 消す。空いた所は残す（自動で詰める設定のときは詰める） */
export function deleteSel(ripple = S.magnet || S.simple) {
  if (S.jointOn && S.joint) { const c = get(S.joint); if (c && (S.jside === 'in' ? c.tin : c.trans)) { edit('切り替えを消す', () => { delete get(c.id)[S.jside === 'in' ? 'tin' : 'trans']; }); S.jointOn = false; emit('select'); return; } }
  if (!S.sel.length) { if (S.gap) return shutGap(); return toast(need); }
  const ids = S.sel.filter((i) => !locked(get(i))); if (!ids.length) return toast('この段はロックされています'); const n = once(ids.map((i) => get(i))).length;
  edit(ripple ? 'リップル削除' : n > 1 ? `${n}個を削除` : '削除', () => { if (ripple) rippleDelete(ids); else { hold(); remove(ids); } }); select([]);
}
export const rippleDel = () => { if (S.gap && !S.sel.length) return shutGap(); return deleteSel(true); };
/** 選んだすき間を詰める */
export function shutGap() { const g = S.gap; if (!g) return toast('詰めたいすき間を押して選んでください'); edit('すき間を詰める', (P) => { hold(); closeGap(P, g.a, g.b); }); S.gap = null; emit('gap', null); }
export function shutAll() {
  const L = [], P = S.P; let e = 0; for (const c of mains()) { if (c.start - e > 0.02) L.push([e, c.start]); e = Math.max(e, end(c)); } if (!L.length) return toast('V1 にすき間はありません');
  edit('すき間を全部詰める', () => { hold(); for (const [a, b] of L.reverse()) closeGap(P, a, b); }); toast(`${L.length}か所のすき間を詰めました`);
}
/** 再生位置まで削る。ripple なら後ろを詰める */
export function cutSide(side, ripple = true) {
  const l = under(), c = l.find((x) => S.sel.includes(x.id) && isVisual(x)) || l.find((x) => S.sel.includes(x.id)) || l.filter((x) => targeted(track(x.track))).find((x) => x.track === 'main') || l.find((x) => targeted(track(x.track))) || l[0]; if (!c) return toast('削りたいクリップの途中に再生位置を合わせてください');
  const t = S.t, st = c.start; edit(side === 'l' ? '前を削る' : '後ろを削る', () => { hold(); (ripple ? trimRipple : trimFree)(get(c.id), side, t); }); if (side === 'l' && ripple) emit('seek', st);
}
/** 選んだつなぎ目（なければ近いつなぎ目）を再生位置まで動かす */
export function extendEdit() {
  let a = S.jointOn && get(S.joint); if (!a) { const l = mains(); a = l.slice(0, -1).filter((c) => nextOf(c)).sort((x, y) => Math.abs(end(x) - S.t) - Math.abs(end(y) - S.t))[0]; } const b = a && nextOf(a); if (!b) return toast('動かせるつなぎ目がありません'); edit('つなぎ目を再生位置へ', () => { hold(); roll(get(a.id), get(b.id), S.t); });
}
export function lift() { const r = S.P.io; if (!r) return toast('先にイン点とアウト点を付けてください'); edit('リフト', () => liftRange(r[0], r[1])); }
export function extract() { const r = S.P.io; if (!r) return toast('先にイン点とアウト点を付けてください'); extractRange(r[0], r[1]); emit('seek', r[0]); }

// ---- 動かす ----
export const nudge = (n) => { if (!S.sel.length) return toast(need); edit('コマ単位で移動', () => { hold(); moveClips(S.sel, n / S.P.fps); }); };
export const hop = (d) => { const c = selected(); if (!c) return toast(need); edit(d > 0 ? '上の段へ' : '下の段へ', () => { hold(); const A = c.type === 'audio'; moveClips(A || !c.link ? S.sel : S.sel.filter((i) => get(i).type !== 'audio'), 0, A ? 0 : d, A ? -d : 0); }); };
/** 選んだものを隣と入れ替える */
export function swap(d) { const c = selected(), o = c && (d > 0 ? nextOf(c) : prevOf(c)); if (!o) return toast('入れ替える相手がありません'); const [a, b] = d > 0 ? [c, o] : [o, c]; edit('順番を入れ替え', () => { hold(); const A = get(a.id), B = get(b.id), s = A.start, pa = partners(A), pb = partners(B), da = B.dur, db = A.start - B.start; delete A.trans; delete B.trans; B.start = s; A.start = s + B.dur; for (const p of pb) p.start += db; for (const p of pa) p.start += da; }); }
export const moveToHead = () => { if (!S.sel.length) return toast(need); const t0 = Math.min(...S.sel.map((i) => get(i).start)); edit('再生位置へ移動', () => { hold(); moveClips(S.sel, S.t - t0); }); };

// ---- コピーと貼り付け ----
export const doCopy = () => { const n = copyClips(S.sel); toast(n ? 'コピーしました' : 'コピーするものを選んでください'); emit('board'); return n; };
export const doCut = () => { if (doCopy()) deleteSel(); };
export function doPaste(ins) { if (!hasBoard()) return toast('先にコピーしてください'); const l = edit(ins ? '挿入して貼り付け' : '貼り付け', () => { hold(); return pasteClips(S.t, ins); }); if (l?.length) { select(l.map((c) => c.id)); emit('seek', Math.max(...l.map(end))); } }
export const doAttrs = () => { const n = edit('設定を貼り付け', () => pasteAttrs()); toast(n ? '見た目の設定を貼り付けました' : '貼り付け先を選んでください'); };
export function clearAttrs() { if (!S.sel.length) return toast(need); edit('設定を消す', () => { for (const i of S.sel) { const c = get(i); for (const k of ['look', 'lut', 'lutA', 'curves', 'hc', 'hsl', 'hsls', 'matte', 'stab', 'wheels', 'crop', 'mask', 'masks', 'maskImg', 'key', 'cut', 'radius', 'border', 'shadow', 'stab', 'voice', 'afx', 'pin', 'pv', 'vig']) delete c[k]; c.grade = {}; c.fx = c.type === 'fx' ? c.fx : []; c.kf = {}; if (c.type !== 'text') delete c.anim; Object.assign(c, { x: 0, y: 0, scale: 1, rot: 0, op: 1, blend: 'normal' }); if (c.type === 'audio') c.vol = 1; } }); toast('設定を消しました'); }
export const doDup = () => { const l = once(S.sel.map((i) => get(i))); if (!l.length) return toast('複製するものを選んでください'); const b = edit('複製', () => l.map((c) => { const r = place0(c); return r; })); if (b?.length) select(b.map((c) => c.id)); };
const place0 = (c) => { const P = S.P, e = Math.max(end(c), ...partners(c).map(end)), n = nextOf(c); if (n && c.track === 'main') { hold(); openGap(P, e, c.dur, new Set([c.id, ...partners(c).map((x) => x.id)])); } else hold(); return duplicate(c.id); };

// ---- つなぐ・まとめる ----
export const toggleLink = () => { if (!S.sel.length) return toast(need); const on = S.sel.some((i) => get(i)?.link); let r; edit(on ? 'リンクを外す' : 'リンクする', () => { r = on ? unlink(S.sel) : linkUp(S.sel); }); toast(on ? '映像と音を別々に動かせます' : r ? '映像と音をつなぎました' : '動画と音を1つずつ選んでください'); if (on) select(S.sel.slice(-1)); };
export const doGroup = () => { if (S.sel.length < 2) return toast('まとめるものを2つ以上選んでください'); edit('グループ化', () => group(S.sel)); toast('グループにしました'); };
export const unGroup = () => { edit('グループを解除', () => ungroup(S.sel)); };
export const toggleOn = () => { if (!S.sel.length) return toast(need); const on = S.sel.some((i) => !get(i).off); edit(on ? '無効にする' : '有効にする', () => { hold(); for (const i of S.sel) if (on) get(i).off = true; else delete get(i).off; }); };
export const paintLabel = (k) => { if (!S.sel.length) return toast(need); edit('ラベルの色', () => { hold(); for (const i of S.sel) if (k) get(i).color = k; else delete get(i).color; }); };
export const sameLabel = () => { const k = selected()?.color, t = selected()?.type; if (!t) return toast(need); select(S.P.clips.filter((c) => (k ? c.color === k : !c.color && c.type === t)).map((c) => c.id)); };
export const fitFrame = (m) => { const l = S.sel.map((i) => get(i)).filter((c) => isMedia(c)); if (!l.length) return toast('動画か写真を選んでください'); edit(m === 'cover' ? '画面いっぱいに' : '全体を表示', () => { hold(); for (const c of l) { c.fit = m; c.scale = 1; c.x = c.y = 0; } }); };

// ---- 選ぶ ----
export const selAll = () => select(S.P.clips.filter((c) => !locked(c)).map((c) => c.id));
export const selHead = () => { const l = scene(); if (!l.length) return toast('再生位置にクリップがありません'); select(l.sort((a, b) => (a.track === 'main') - (b.track === 'main')).map((c) => c.id)); };
export function selNext(d) { const c = selected(), l = onTrack(c?.track || 'main'); if (!l.length) return; const i = c ? l.indexOf(c) + d : d > 0 ? l.findIndex((x) => x.start >= S.t - 0.01) : l.findLastIndex((x) => x.start <= S.t); const n = l[clamp(i, 0, l.length - 1)]; if (n) { select(n.id); emit('seek', n.start); } }
export const selFwd = (one) => { const t = S.t, tr = one && selected()?.track; select(S.P.clips.filter((c) => end(c) > t + 0.01 && !locked(c) && (!tr || c.track === tr)).map((c) => c.id)); };

// ---- イン・アウトとマーカー ----
export const mark = (side) => { edit(side === 'in' ? 'イン点' : 'アウト点', () => { hold(); setIo(side); }); };
export const clearIo = (side) => edit('範囲を消す', (P) => { hold(); if (!P.io || !side) P.io = null; else if (side === 'in') P.io = [0, P.io[1]]; else P.io = [P.io[0], round(duration(P), 3)]; });
export const markClip = (sel) => { const l = sel ? S.sel.map((i) => get(i)) : scene(); if (!l.length) return toast(sel ? need : '再生位置にクリップがありません'); edit('範囲を付ける', (P) => { hold(); P.io = [round(Math.min(...l.map((c) => c.start)), 3), round(Math.max(...l.map(end)), 3)]; }); };
export const goIo = (side) => { const r = S.P.io; if (!r) return toast('イン点とアウト点がありません'); emit('seek', side === 'in' ? r[0] : r[1]); };
export function doMark() { const m = (S.P.marks || []).find((x) => Math.abs(x.t - S.t) < 0.5 / S.P.fps + 0.004); if (m) return editMark(m); edit('マーカー', () => { hold(); toggleMark(frame(S.t), { c: S.markc || 'green' }); }); toast('マーカーを付けました。もう一度押すと名前を付けられます'); }
export const toMark = (d) => { const l = S.P.marks || [], t = d > 0 ? l.find((m) => m.t > S.t + 0.02) ?? l[0] : [...l].reverse().find((m) => m.t < S.t - 0.02) ?? l[l.length - 1]; if (!t) return toast('マーカーはまだありません'); emit('seek', t.t); };
export const MARKS = { green: ['緑', '#4fc08d'], red: ['朱', '#ff6040'], blue: ['青', '#2f6cab'], yellow: ['黄', '#e6b92b'], pink: ['桃', '#b05c84'], white: ['白', '#ededeb'] };
export async function editMark(m) {
  const n = h('input', { type: 'text', value: m.n || '', 'aria-label': '名前', placeholder: '名前' }), note = h('textarea', { rows: 2, value: m.note || '', 'aria-label': 'メモ', placeholder: 'メモ' }), t = h('input', { type: 'text', value: tcf(m.t, S.P.fps), 'aria-label': '時刻' }), d = h('input', { type: 'text', value: tcf(m.d || 0, S.P.fps), 'aria-label': '長さ' }); let c = m.c || 'green'; const sw = h('div', { class: 'sw' }, Object.entries(MARKS).map(([k, [nm, col]]) => h('button', { style: `background:${col}`, 'aria-label': nm, 'aria-pressed': k === c, onclick: (e) => { c = k; for (const b of sw.children) b.setAttribute('aria-pressed', b === e.currentTarget); } })));
  const del = h('button', { class: 'btn', onclick: () => { gone = true; del.closest('dialog').querySelector('.row.end .btn').click(); } }, 'マーカーを消す'); let gone = false;
  const r = await dialog({ title: 'マーカー', ok: '決定', body: h('div', { class: 'form' }, n, note, h('div', { class: 'two' }, h('label', {}, '時刻', t), h('label', {}, '長さ', d)), sw, del) }); if (gone) { edit('マーカーを消す', (P) => { hold(); P.marks = P.marks.filter((x) => x.t !== m.t); }); return; } if (!r) return;
  edit('マーカーを直す', (P) => { hold(); const q = P.marks.find((x) => x.t === m.t); if (!q) return; Object.assign(q, { n: n.value.trim() || undefined, note: note.value.trim() || undefined, c, t: round(Math.max(0, parseTc(t.value, P.fps) ?? m.t), 3), d: round(Math.max(0, parseTc(d.value, P.fps) ?? 0), 3) || undefined }); P.marks.sort((a, b) => a.t - b.t); });
}
/** チャプター用の文字（YouTubeの説明欄に貼れる形） */
export const chapters = () => { const l = (S.P.marks || []).filter((m) => m.n), f = (t) => `${t >= 3600 ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(t >= 3600 ? 2 : 1, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`; return (l.length && l[0].t > 0.5 ? ['0:00 はじめ'] : []).concat(l.map((m) => `${f(m.t)} ${m.n}`)).join('\n'); };

// ---- 編集点へ移動 ----
export function jump(d, all) { const P = S.P, T = new Set(P.tracks.filter((t) => all || targeted(t)).map((t) => t.id)), pts = [...new Set([0, duration(), ...P.clips.filter((c) => T.has(c.track)).flatMap((c) => [c.start, end(c)])].map((x) => round(x, 4)))].sort((a, b) => a - b), F = 0.5 / P.fps, t = d < 0 ? pts.filter((x) => x < S.t - F).pop() ?? 0 : pts.find((x) => x > S.t + F) ?? duration(); emit('seek', t); }
/** ソースで同じコマを開く */
export function matchFrame() { const P = S.P, V = [...vTracks(P)].reverse(), c = V.map((t) => under().find((x) => x.track === t.id && x.asset && x.type !== 'audio')).find(Boolean) || under().find((x) => x.asset); if (!c) return toast('再生位置に素材がありません'); const t = srcTime(c, S.t - c.start); openSource(c.asset, [c.in || 0, (c.in || 0) + (c.len || c.dur)]); emit('source', c.asset); seekSource(t); }
/** ソースで開いている素材に差し替える */
export function replaceBySource() { const c = selected(), a = S.assets.get(Src.id); if (!c || !isMedia(c)) return toast('差し替えたいクリップを選んでください'); if (!a || a.kind === 'audio') return toast('ソースに動画か写真を開いてください'); edit('ソースで差し替え', () => { hold(); swapAsset(get(c.id), a, Src.in); }); toast('差し替えました'); }
/** 見た目の設定は残して、素材だけを入れ替える */
export function swapAsset(c, a, at = 0) { const d = c.dur; c.asset = a.id; c.name = a.name; for (const p of partners(c)) { if (a.noAudio || a.kind === 'image') S.P.clips = S.P.clips.filter((x) => x !== p); else Object.assign(p, { asset: a.id, name: a.name, in: at, curve: null }); } if (a.kind === 'image') { c.type = 'image'; for (const k of ['in', 'len', 'speed', 'curve', 'rev', 'link']) delete c[k]; c.dur = d; } else { Object.assign(c, { type: 'video', speed: c.speed || 1, vol: c.vol ?? 0, curve: null, in: Math.min(at, Math.max(0, a.dur - 0.1)) }); c.len = Math.min(a.dur - c.in, d * c.speed); for (const p of partners(c)) p.len = c.len; } }

// ---- 速度・音の大きさ ----
export async function speedDialog() {
  const cs = S.sel.map((i) => get(i)).filter((c) => ['video', 'audio', 'gen'].includes(c?.type)), c = cs.at(-1); if (!c) return toast('動画か音のクリップを選んでください'); const F = S.P.fps, src = c.len ?? c.dur * (c.speed || 1);
  const sp = h('input', { type: 'text', inputMode: 'decimal', value: Math.round((c.curve ? c.len / c.dur : c.speed || 1) * 1000) / 10, 'aria-label': '速度', oninput: () => { const v = parseFloat(sp.value); if (v > 0) du.value = tcf(src / (v / 100), F); } }), du = h('input', { type: 'text', value: tcf(c.dur, F), 'aria-label': 'デュレーション', oninput: () => { const t = parseTc(du.value, F); if (t > 0) sp.value = Math.round((src / t) * 1000) / 10; } }), ck = (t, on) => { const i = h('input', { type: 'checkbox', checked: on }); return [h('label', { class: 'ck' }, i, t), i]; };
  const [a1, rev] = ck('逆再生', !!c.rev), [a2, pit] = ck('声の高さを保つ', c.pitch !== false), [a3, shift] = ck('後ろのクリップも一緒にずらす', true), ti = h('select', { 'aria-label': 'コマの補い方' }, [['', 'そのまま'], ['blend', '混ぜる（ブレンド）'], ['flow', '動きを予測（なめらか）']].map(([v, t]) => h('option', { value: v, selected: (c.ti || '') === v }, t)));
  if (!(await dialog({ title: '速度とデュレーション', ok: '決定', body: h('div', { class: 'form' }, h('div', { class: 'two' }, h('label', {}, '速度（%）', sp), h('label', {}, '長さ', du)), a1, a2, a3, h('label', {}, 'コマの補い方', ti)) }))) return; const v = clamp(parseFloat(sp.value) / 100 || 1, 0.05, 20);
  edit('速度', () => { hold(); for (const q of once(cs)) { const x = get(q.id), e0 = end(x); setSpeed(x, v); for (const y of [x, ...partners(x)]) { y.rev = rev.checked || undefined; y.pitch = pit.checked; if (y.type === 'video') y.ti = ti.value || undefined; } const d = end(x) - e0; if (shift.checked) for (const y of S.P.clips) if (y !== x && !partners(x).includes(y) && y.start >= e0 - 0.008 && y.role !== 'bgm' && !locked(y)) y.start += d; } });
}
export async function gainDialog() {
  const cs = S.sel.map((i) => get(i)).filter((c) => c?.type === 'audio' || (c?.type === 'video' && c.vol)); if (!cs.length) return toast('音のクリップを選んでください'); let mode = 'set'; const val = h('input', { type: 'text', inputMode: 'decimal', value: '0', 'aria-label': 'デシベル' }), pk = cs.map((c) => { const p = asset(c)?.peaks; let m = 0; if (p) for (let i = Math.floor(c.in * 100), e = Math.min(p.length, (c.in + c.len) * 100); i < e; i++) if (p[i] > m) m = p[i]; return m; }), top = Math.max(...pk), r = (v, t) => { const i = h('input', { type: 'radio', name: 'gm', checked: v === mode, onchange: () => { mode = v; val.value = v === 'peak' ? '-1' : '0'; } }); return h('label', { class: 'ck' }, i, t); };
  if (!(await dialog({ title: '音の大きさ（ゲイン）', ok: '決定', body: h('div', { class: 'form' }, h('p', { class: 'note' }, `今いちばん大きい所：${(20 * Math.log10(top || 1e-5)).toFixed(1)}dB`), r('set', '決めた大きさにする'), r('add', '今の大きさから増やす・減らす'), r('peak', 'いちばん大きい所をそろえる'), h('label', {}, 'dB', val)) }))) return; const db = parseFloat(val.value) || 0, k = 10 ** (db / 20);
  edit('ゲイン', () => { hold(); cs.forEach((c, i) => { const q = get(c.id); q.vol = clamp(round(mode === 'set' ? k : mode === 'add' ? (q.vol ?? 1) * k : pk[i] ? k / pk[i] : 1, 3), 0, 4); }); });
}
/** 選んだつなぎ目か、再生位置に近いつなぎ目へ切り替えを付ける */
export function addTransition(id, d) {
  const dur = d || S.trdur || S.pref?.trans || 0.6; let l = []; if (S.jointOn && get(S.joint)) l = [[get(S.joint), S.jside || 'out']]; else if (S.sel.length) for (const c of S.sel.map((i) => get(i)).filter(isVisual)) l.push([c, 'out'], ...(prevOf(c) ? [] : [[c, 'in']])); else { const c = S.P.clips.filter((x) => isVisual(x) && nextOf(x) && targeted(track(x.track))).sort((a, b) => Math.abs(end(a) - S.t) - Math.abs(end(b) - S.t))[0]; if (c) l = [[c, 'out']]; }
  if (!l.length) return toast('切り替えを付けるクリップか、つなぎ目を選んでください'); edit(id ? '切り替えを付ける' : '切り替えを消す', () => { hold(); for (const [c, s] of l) setTransition(get(c.id), id, dur, s === 'out' && !nextOf(c) ? 'end' : s); }); return l[0][0];
}
/** 音のクロスフェード */
export function audioFade(d = 0.5) { const l = S.sel.map((i) => get(i)).filter((c) => c?.type === 'audio'), a = l.length ? l : S.P.clips.filter((c) => c.type === 'audio' && nextOf(c) && Math.abs(end(c) - S.t) < 1); if (!a.length) return toast('音のクリップを選んでください'); edit('音のクロスフェード', () => { hold(); for (const c of a) { const q = get(c.id); if (nextOf(q)) q.trans = { id: 'xfade', dur: Math.min(d, q.dur * 0.9, nextOf(q).dur * 0.9) }; else q.fo = Math.min(d, q.dur / 2); if (!prevOf(q)) q.fi = Math.min(d, q.dur / 2); } }); }
export { aTracks, clipAt, clone, cutRanges, getProp, insert, patchOf, soundOf, uid, withLinks, place };
