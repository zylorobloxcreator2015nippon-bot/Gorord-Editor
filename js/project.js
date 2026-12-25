// プロジェクトのデータと編集操作。UIもAIエージェントも、必ずここの関数を通して編集する
import { S, emit, uid, clamp, lerp, clone, round, EASE, bezier, mkCanvas } from './util.js';

export const RATIOS = {
  '9:16': [1080, 1920, 'TikTok / リール / ショート'],
  '16:9': [1920, 1080, 'YouTube / 横動画'],
  '1:1': [1080, 1080, '正方形の投稿'],
  '4:5': [1080, 1350, 'Instagram 縦投稿'],
  '3:4': [1080, 1440, '縦写真'],
  '4:3': [1440, 1080, '従来のテレビ比率'],
  '21:9': [1920, 822, '映画のワイド'],
};
export const KIND_ORDER = { main: 0, overlay: 1, fx: 2, text: 3, audio: 9 };
export const MIN = 0.1;
/** 1秒あたりのコマ数の標準 */
export const FPS = 60;
const TRACKS = () => [{ id: 'main', kind: 'main' }, { id: 'v2', kind: 'overlay' }, { id: 'v3', kind: 'overlay' }, { id: 'a1', kind: 'audio' }, { id: 'a2', kind: 'audio' }, { id: 'a3', kind: 'audio' }];

export function newProject(kind = 'video', w = 1080, hh = 1920) {
  return {
    v: 2, id: uid('p'), kind, name: kind === 'image' ? '無題の画像' : '無題の動画', w, h: hh, fps: S.pref?.fps || FPS,
    bg: kind === 'image' ? 'none' : '#000000', bgBlur: 0,
    tracks: kind === 'image' ? [{ id: 'layers', kind: 'layer' }] : TRACKS(),
    clips: [], beats: [], marks: [],
  };
}

/** クリップ（画像モードではレイヤー）の初期値 */
export function mk(type, props = {}) {
  const c = {
    id: uid(type[0]), type, track: null, start: 0, dur: 3,
    x: 0, y: 0, scale: 1, rot: 0, op: 1, fit: 'contain', blend: 'normal',
    grade: {}, fx: [], kf: {},
  };
  if (type === 'video' || type === 'audio') Object.assign(c, { in: 0, len: 3, speed: 1, vol: 1, pitch: true });
  return Object.assign(c, props);
}

// ---- 参照 ----
export const get = (id, P = S.P) => P.clips.find((c) => c.id === id);
export const asset = (c) => (c && c.asset ? S.assets.get(c.asset) : null);
export const track = (id, P = S.P) => P.tracks.find((t) => t.id === id);
export const kindOf = (c, P = S.P) => track(c.track, P)?.kind;
export const end = (c) => c.start + c.dur;
export const mains = (P = S.P) => P.clips.filter((c) => c.track === 'main').sort((a, b) => a.start - b.start);
export const selected = () => (S.sel.length ? get(S.sel[S.sel.length - 1]) : null);
/** 映像トラック（下から上へ V1, V2…）と音声トラック（A1, A2…） */
export const vTracks = (P = S.P) => P.tracks.filter((t) => t.kind !== 'audio');
export const aTracks = (P = S.P) => P.tracks.filter((t) => t.kind === 'audio');
export const trackName = (id, P = S.P) => { const t = track(id, P); if (!t) return ''; const A = t.kind === 'audio'; return (A ? 'A' : 'V') + ((A ? aTracks(P) : vTracks(P)).indexOf(t) + 1); };
export const onTrack = (id, P = S.P) => P.clips.filter((c) => c.track === id).sort((a, b) => a.start - b.start);
/** 同じ段で、すき間なく次に続くクリップ */
export const nextOf = (c, P = S.P) => P.clips.find((x) => x !== c && x.track === c.track && Math.abs(x.start - end(c)) < 0.02);
export const prevOf = (c, P = S.P) => P.clips.find((x) => x !== c && x.track === c.track && Math.abs(end(x) - c.start) < 0.02);
/** 映像と音のつながり（リンク）と、まとめたグループ */
export const partners = (c, P = S.P) => (c?.link && S.linked !== false ? P.clips.filter((x) => x !== c && x.link === c.link) : []);
export const withLinks = (ids, P = S.P) => { const out = new Set(ids); for (const i of ids) { const c = get(i, P); if (!c) continue; for (const x of partners(c, P)) out.add(x.id); if (c.grp) for (const x of P.clips) if (x.grp === c.grp) out.add(x.id); } return [...out]; };
/** 映像クリップの音（つながった音声クリップ）。なければ自分 */
export const soundOf = (c, P = S.P) => (c?.type === 'video' && c.link ? P.clips.find((x) => x.link === c.link && x.type === 'audio') || c : c);
export const visualOf = (c, P = S.P) => (c?.type === 'audio' && c.link ? P.clips.find((x) => x.link === c.link && x.type === 'video') || c : c);
export const isVisual = (c) => c.type !== 'audio';
export const isMedia = (c) => ['video', 'image', 'gen', 'paint'].includes(c.type);
/** 作品の長さ。BGMと効果音のはみ出しは数えない */
export function duration(P = S.P) { let v = 0, a = 0; for (const c of P.clips) if (c.type === 'audio' && (c.role === 'bgm' || c.role === 'sfx')) a = Math.max(a, end(c)); else v = Math.max(v, end(c)); return v || a; }
/** 時刻 t に出ているか。開始時刻は丸めてあるので、切れ目で1コマ抜けないように、ごくわずかに早めから出す */
export const shows = (c, t) => !c.off && t >= c.start - 1e-4 && t < end(c) - 2e-5;
export function clipAt(t, P = S.P) {
  const m = mains(P);
  return m.findLast((c) => shows(c, t)) || (t >= duration(P) ? m[m.length - 1] : null);
}
/** 選ぶ。つながった音やグループも一緒に選び、いちばん後ろが主役になる */
export function select(ids) {
  const l = (Array.isArray(ids) ? ids : ids ? [ids] : []).filter((i) => get(i));
  S.sel = S.P?.kind === 'image' ? l : [...withLinks(l).filter((i) => !l.includes(i)), ...l]; S.gap = null;
  emit('select');
}

// ---- 速度と素材時間 ----
/** 速度カーブ [[位置0〜1, 速度], …] から「経過時間→素材内の位置」の表を作る */
const curveCache = new Map();
export function curveTable(c) {
  const key = c.len.toFixed(4) + '|' + JSON.stringify(c.curve);
  let r = curveCache.get(key);
  if (r) return r;
  const N = 240, T = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) T[i + 1] = T[i] + (c.len / N) / Math.max(0.05, speedAtPos(c.curve, (i + 0.5) / N));
  r = { N, T, total: T[N] };
  if (curveCache.size > 60) curveCache.clear();
  curveCache.set(key, r);
  return r;
}
export function speedAtPos(cv, p) {
  if (p <= cv[0][0]) return cv[0][1];
  for (let i = 1; i < cv.length; i++) if (p <= cv[i][0]) {
    const x = (p - cv[i - 1][0]) / (cv[i][0] - cv[i - 1][0] || 1e-6);
    return lerp(cv[i - 1][1], cv[i][1], x * x * (3 - 2 * x));
  }
  return cv[cv.length - 1][1];
}
/** クリップ内の経過秒 u → 素材の先頭からの長さ */
export function srcPos(c, u) {
  if (!c.curve) return u * (c.speed || 1);
  const { N, T, total } = curveTable(c);
  if (u <= 0) return u * speedAtPos(c.curve, 0);
  if (u >= total) return c.len + (u - total) * speedAtPos(c.curve, 1);
  let a = 0, b = N;
  while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= u) a = m; else b = m; }
  return ((a + (u - T[a]) / (T[b] - T[a] || 1e-9)) / N) * c.len;
}
/** クリップ内の経過秒 u → 素材の時刻 */
export function srcTime(c, u) {
  const p = srcPos(c, u);
  const t = c.rev ? c.in + c.len - p : c.in + p;
  const a = asset(c);
  return clamp(t, 0, Math.max(0, (a?.dur ?? 1e9) - 0.02));
}
export const rateAt = (c, u) => (c.curve ? speedAtPos(c.curve, clamp(srcPos(c, u) / c.len, 0, 1)) : c.speed || 1);
export function syncDur(c) {
  if (c.type !== 'video' && c.type !== 'audio') return;
  c.dur = c.curve ? curveTable(c).total : c.len / (c.speed || 1);
}

// ---- キーフレーム ----
export function kfVal(c, key, u, base) {
  const a = c.kf?.[key];
  if (!a || !a.length) return base;
  if (u <= a[0].t) return a[0].v;
  const last = a[a.length - 1];
  if (u >= last.t) return last.v;
  let i = 1;
  while (a[i].t < u) i++;
  const p = a[i - 1], n = a[i];
  const x = (u - p.t) / (n.t - p.t || 1e-6), k = Array.isArray(p.e) ? bezier(p.e, x) : (EASE[p.e || 'io'] || EASE.io)(x); if (Array.isArray(p.v)) return p.v.map((v, j) => (Array.isArray(v) ? v.map((q, m) => lerp(q, n.v[j]?.[m] ?? q, k)) : lerp(v, n.v[j] ?? v, k)));
  return lerp(p.v, n.v, k);
}
export const localT = (c, t = S.t) => clamp(t - c.start, 0, c.dur);
export function setKf(c, key, u, v, e = 'io') {
  const a = ((c.kf ||= {})[key] ||= []);
  const i = a.findIndex((k) => Math.abs(k.t - u) < 0.6 / (S.P?.fps || FPS));
  if (i >= 0) { a[i].v = v; if (e) a[i].e = e; } else { a.push({ t: round(u, 4), v, e: e || a.findLast((k) => k.t < u)?.e || 'io' }); a.sort((x, y) => x.t - y.t); }
}
const DEF = { sx: 1, sy: 1, scale: 1, op: 1, vol: 1, x: 0, y: 0, rot: 0, ax: 0, ay: 0, pan: 0 };
/** 効果の1つを、k（通し番号）で探す */
export const fxOf = (c, k) => c.fx?.find((f) => (f.k ||= uid('e')) === k);
/** 項目の置き場所 [入れ物, 名前]。g.=色 m.=マスク cr.=クロップ f.<k>.=効果 */
function slot(c, key, make) {
  const [a, b, d] = key.split('.'); if (!b) return [c, key];
  if (a === 'g') return [make ? (c.grade ||= {}) : c.grade, b]; if (a === 'm') return [make ? (c.mask ||= { type: 'circle' }) : c.mask, b]; if (a === 'cr') return [make ? (c.crop ||= { l: 0, t: 0, r: 0, b: 0 }) : c.crop, b]; if (a === 'f') { const f = fxOf(c, b); return [d.startsWith('m_') ? (make && f ? (f.mask ||= { type: 'circle' }) : f?.mask) : f, d.replace('m_', '')]; }
  return [c, key];
}
export const baseOf = (c, key) => { const [o, k] = slot(c, key); return o?.[k] ?? DEF[key] ?? 0; };
/** 値を読む（キーフレーム込み） / 書く（キーフレームがある項目は今の時刻に打つ） */
export function getProp(c, key, t = S.t) { const base = baseOf(c, key); return S.P.kind === 'image' ? base : kfVal(c, key, t - c.start, base); }
export function setProp(c, key, v, t = S.t) {
  if (c.kf?.[key]?.length && S.P.kind !== 'image') { setKf(c, key, localT(c, t), v, null); return; }
  const [o, k] = slot(c, key, true); if (!o) return; if (key.startsWith('g.') && Math.abs(v) < 1e-6) delete o[k]; else o[k] = v;
}
export const TKEYS = ['x', 'y', 'scale', 'rot', 'op'];
export function toggleKf(c, keys = TKEYS) {
  const u = localT(c);
  const has = keys.some((k) => c.kf?.[k]?.some((q) => Math.abs(q.t - u) < 0.012));
  for (const k of keys) {
    if (has) {
      c.kf[k] = (c.kf[k] || []).filter((q) => Math.abs(q.t - u) >= 0.012);
      if (!c.kf[k].length) delete c.kf[k];
    } else setKf(c, k, u, getProp(c, k));
  }
  return !has;
}
export const kfTimes = (c) => [...new Set(Object.values(c.kf || {}).flat().map((k) => round(k.t, 2)))].sort((a, b) => a - b);

// ---- 履歴 ----
export const H = { list: [], i: -1, docs: {} };
export function resetHistory() { H.list = [{ label: '開始', s: JSON.stringify(S.P) }]; H.i = 0; emit('history'); }
export function commit(label = '編集') {
  const s = JSON.stringify(S.P);
  if (H.list[H.i]?.s === s) return;
  H.list = H.list.slice(0, H.i + 1);
  H.list.push({ label, s });
  if (H.list.length > 120) H.list.shift();
  H.i = H.list.length - 1;
  emit('history'); emit('change', { label });
}
export function restore(i) {
  if (i < 0 || i >= H.list.length) return false;
  H.i = i;
  const id = S.P.id;
  S.P = JSON.parse(H.list[i].s);
  S.P.id = id;
  S.docs[S.mode] = S.P;
  if (splitAV(S.P)) settle(S.P);
  S.sel = S.sel.filter((x) => get(x));
  emit('history'); emit('change', { undo: true }); emit('select');
  return true;
}
/** 読み込みのあとで音が分かった動画を、映像と音に分ける。履歴には残さない */
export function lateAudio() { const P = S.P; if (!P || P.kind === 'image' || S.dragging || !splitAV(P)) return; settle(P); if (H.list[H.i]) H.list[H.i].s = JSON.stringify(P); emit('change', { auto: true }); }
export const undo = () => { const l = H.list[H.i]?.label; return restore(H.i - 1) ? l : null; };
export const redo = () => (restore(H.i + 1) ? H.list[H.i].label : null);

// ---- レイアウト ----
export const frame = (t, P = S.P) => Math.round(t * (P.fps || FPS)) / (P.fps || FPS);
const layout = (P) => { let e = 0; return mains(P).map((c) => { const q = { id: c.id, start: c.start, dur: c.dur, in: c.in || 0, speed: c.speed || 1, lead: Math.max(0, c.start - e) }; e = c.start + c.dur; return q; }); };
/**
 * V1 を前から並べ直す。はじめからあったすき間は残し、編集で空いた所だけを詰める。
 * 上の段のもの（文字や効果など）は、乗っている映像と一緒に動かす
 */
export function reflow(P, before) {
  if (P.kind === 'image') return;
  for (const c of P.clips) quant(c, P);
  const M = mains(P), have = new Set(M.map((c) => c.id)), carry = {}; let k = 0, t = 0; const now = {}, moved = new Map();
  for (const b of before || []) { if (!have.has(b.id)) k += b.lead; else { carry[b.id] = b.lead + k; k = 0; } }
  for (const c of M) { const s = c._moved ? Math.max(t, c.start) : t + (carry[c.id] ?? 0); moved.set(c.id, s - c.start); c.start = s; t = s + c.dur; now[c.id] = c; }
  if (before) for (const c of P.clips) {
    if (c.track === 'main') continue;
    const v = c.link && S.linked !== false ? M.find((m) => m.link === c.link) : null; if (v) { c.start = Math.max(0, c.start + (moved.get(v.id) || 0)); continue; }
    if (c.role === 'bgm' || c._moved) continue;
    const b = before.findLast((m) => c.start >= m.start - 1e-3), n = b && now[b.id]; if (!n) continue;
    c.start = Math.max(0, c.start < b.start + b.dur - 1e-3 ? c.start + n.start - b.start - ((n.in || 0) - b.in) / b.speed : c.start + n.start + n.dur - b.start - b.dur);
  }
  settle(P);
}
/** 長さをコマの数にそろえる */
function quant(c, P) {
  syncDur(c); if (c.curve) return; const d = Math.max(1 / P.fps, frame(c.dur, P)); if (c.type !== 'video' && c.type !== 'audio') { c.dur = d; return; }
  const a = asset(c), sp = c.speed || 1; let l = d * sp; if (a?.dur && c.in + l > a.dur + 1e-6) l = Math.max(sp / P.fps, (Math.floor(((a.dur - c.in) / sp) * P.fps + 1e-6) / P.fps) * sp); c.len = l; c.dur = l / sp;
}
/** コマの位置にそろえ、映像の音を音声トラックに分け、重なりをほどく */
export function settle(P) {
  if (P.kind === 'image') return;
  for (const c of P.clips) { quant(c, P); c.start = Math.max(0, frame(c.start, P)); }
  splitAV(P); tidy(P);
  for (const c of P.clips) delete c._moved;
}
/** 音の入った動画は、映像と音声のクリップに分けて、つないでおく */
export function splitAV(P) {
  let n = 0; if (P.kind === 'image' || !(P.v >= 2)) return 0;
  for (const c of [...P.clips]) {
    if (c.type !== 'video' || c.link || c.vol === 0) continue; const a = asset(c); if (!a || a.noAudio || a.hasAudio === false || (a.hasAudio === undefined && !a.peaks)) continue;
    const L = uid('k'), q = { ...mk('audio', { asset: c.asset, name: c.name, in: c.in, len: c.len, speed: c.speed, curve: c.curve ? clone(c.curve) : undefined, rev: c.rev, start: c.start, dur: c.dur, vol: c.vol ?? 1, pitch: c.pitch }), link: L };
    for (const k of ['fi', 'fo', 'voice', 'duck', 'role', 'afx', 'pan', 'grp']) if (c[k] !== undefined) { q[k] = c[k]; if (k !== 'grp') delete c[k]; }
    if (c.kf?.vol) { q.kf.vol = c.kf.vol; delete c.kf.vol; } c.vol = 0; c.link = L;
    const A = aTracks(P), i = vTracks(P).findIndex((t) => t.id === c.track), w = A[i]; q.track = w && !busyAt(P, w.id, q.start, q.dur) ? w.id : lane(P, 'audio', q.start, q.dur); P.clips.push(q); n++;
  }
  return n;
}
export const busyAt = (P, tr, s, d, skip) => P.clips.some((o) => o.track === tr && o.id !== skip && !(skip?.has?.(o.id)) && s < end(o) - 0.004 && s + d > o.start + 0.004);
export function tidy(P) {
  if (P.kind === 'image') return;
  // 同じ段で重なったもの：V1 は前のクリップの終わりを縮め、ほかの段は空いている段へ移す
  const m = mains(P); m.forEach((c, i) => { const n = m[i + 1]; if (n && end(c) > n.start + 0.004) { if (n.start - c.start < 0.02) n.start = end(c); else trimTo(c, n.start); } });
  for (const t of P.tracks) { if (t.kind === 'main') continue; const l = onTrack(t.id, P); for (let i = 1; i < l.length; i++) for (let j = 0; j < i; j++) if (l[j].track === t.id && l[i].start < end(l[j]) - 0.004 && end(l[i]) > l[j].start + 0.004) { l[i].track = lane(P, trackKind(l[i]), l[i].start, l[i].dur, l[i].id); break; } }
  const used = new Set(P.clips.map((c) => c.track)); P.tracks = P.tracks.filter((t) => !t.auto || used.has(t.id));
}
const trimTo = (c, t) => { const d = Math.max(0.02, t - c.start); if (c.type === 'video' || c.type === 'audio') { if (c.curve) { c.speed = c.len / c.dur; c.curve = null; } if (c.rev) c.in += c.len - d * (c.speed || 1); c.len = d * (c.speed || 1); } c.dur = d; syncDur(c); };
/** 空いている段を探す。文字はいちばん上、映像と効果は文字の下。なければ段を足す */
export function lane(P, kind, start, dur, skip) {
  const free = (t) => !t.lock && !busyAt(P, t.id, start, dur, skip);
  if (kind === 'audio') { const A = aTracks(P), t = A.find(free); if (t) return t.id; const n = { id: uid('a'), kind: 'audio', auto: 1 }; P.tracks.push(n); return n.id; }
  const V = vTracks(P), hit = (t) => P.clips.filter((c) => c.track === t.id && c.id !== skip && start < end(c) - 0.004 && start + dur > c.start + 0.004), top = kind === 'text';
  let low = 1; for (let i = V.length - 1; i >= 1; i--) if (hit(V[i]).some((c) => top || (c.type !== 'text' && c.type !== 'shape') )) { low = i + 1; break; }
  for (let i = low; i < V.length; i++) if (free(V[i])) return V[i].id; else if (!top) { const n = { id: uid('v'), kind: 'overlay', auto: 1 }; P.tracks.splice(P.tracks.indexOf(V[i]), 0, n); return n.id; }
  const n = { id: uid('v'), kind: 'overlay', auto: 1 }; P.tracks.splice(P.tracks.indexOf(V[V.length - 1]) + 1, 0, n); return n.id;
}
export function addTrack(kind = 'overlay', at) { const P = S.P, t = { id: uid(kind[0]), kind }; if (kind === 'audio') P.tracks.push(t); else { const V = vTracks(P); P.tracks.splice(P.tracks.indexOf(V[at ?? V.length - 1]) + 1, 0, t); } return t; }
export function delTrack(id) { const P = S.P, t = track(id); if (!t || t.kind === 'main' || (t.kind === 'audio' && aTracks(P).length < 2)) return false; P.clips = P.clips.filter((c) => c.track !== id); P.tracks = P.tracks.filter((x) => x !== t); return true; }
/** 以前の形で保存した作品を、今のトラックの形に直す */
export function upgrade(P) {
  if (!P || P.kind === 'image' || P.v >= 2) return P;
  P.tracks = [...P.tracks].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]); for (const t of P.tracks) if (t.kind === 'text' || t.kind === 'fx') t.kind = 'overlay';
  while (vTracks(P).length < 3) P.tracks.splice(vTracks(P).length, 0, { id: uid('v'), kind: 'overlay' }); while (aTracks(P).length < 3) P.tracks.push({ id: uid('a'), kind: 'audio' });
  P.marks = (P.marks || []).map((m) => (typeof m === 'number' ? { t: m } : m)); P.v = 2; settle(P); return P;
}

let depth = 0;
let still = false;
/** この編集では後ろを詰めない（空いた所をそのまま残す） */
export const hold = () => { still = true; };
/** 動かしたあとの後始末。画面を直接触っている間の編集で使う */
export function drop(label) { S.dragging = false; settle(S.P); for (const t of S.P.tracks) if (t.id.includes('~')) { const id = uid(t.kind === 'audio' ? 'a' : 'v'); for (const c of S.P.clips) if (c.track === t.id) c.track = id; t.id = id; } for (const c of [...S.P.clips]) if (c.id.includes('~')) { const id = uid(c.type[0]); S.sel = S.sel.map((x) => (x === c.id ? id : x)); c.id = id; } S.sel = S.sel.filter((x) => get(x)); commit(label); emit('select'); }
/** 編集をひとまとまりで実行し、並べ直して履歴に残す */
export function edit(label, fn) {
  const P = S.P;
  if (depth) return fn(P);
  depth++; still = false;
  const before = layout(P);
  let r;
  try { r = fn(P); } finally { depth--; }
  if (still) settle(P); else reflow(P, before); still = false;
  S.sel = S.sel.filter((x) => get(x));
  commit(label);
  emit('select');
  return r;
}
/** 途中経過（つまみのドラッグ中など）。履歴には残さない */
export function live(fn) { fn?.(S.P); emit('live'); }

// ---- 追加 ----
/** 置く段の決め方：音、効果、文字、重ねる映像 */
export const trackKind = (c) => (c.type === 'audio' ? 'audio' : c.type === 'fx' || c.type === 'adjust' ? 'fx' : c.type === 'text' || c.type === 'shape' || c.type === 'gfx' ? 'text' : 'overlay');
export function insert(c, where = 'auto') {
  const P = S.P;
  if (P.kind === 'image') {
    c.track = 'layers'; c.start = 0; c.dur = 1e6;
    const s = selected();
    const i = s ? P.clips.indexOf(s) + 1 : P.clips.length;
    P.clips.splice(i, 0, c);
    return c;
  }
  if (isMedia(c) && (where === 'main' || where === 'auto')) {
    c.track = 'main';
    const m = mains(P), cur = clipAt(S.t);
    if (where === 'main' && cur && m.length) {
      // 再生位置の近いほうの切れ目に入れる
      c.start = S.t - cur.start < cur.dur / 2 ? cur.start - 0.001 : end(cur) - 0.001;
    } else c.start = m.length ? end(m[m.length - 1]) + 0.001 : 0;
  } else {
    if (c.role === 'bgm') { const A = aTracks(P); c.track = [...A].reverse().find((t) => !t.lock && !busyAt(P, t.id, c.start, c.dur, c.id))?.id; } c.track ||= lane(P, trackKind(c), c.start, c.dur, c.id);
    c._moved = true;
  }
  P.clips.push(c);
  return c;
}
export function clipFromAsset(a, props = {}) {
  if (a.kind === 'video' || a.kind === 'seq') return mk('video', { asset: a.id, name: a.name, in: 0, len: a.dur, dur: a.dur, ...props });
  if (a.kind === 'audio') return mk('audio', { asset: a.id, name: a.name, in: 0, len: a.dur, dur: a.dur, ...props });
  return mk('image', { asset: a.id, name: a.name, dur: S.pref?.still || 3, ...props });
}

// ---- 編集操作 ----
/** t で2つに分け、後ろ側を返す。つながった音も同じ所で分ける */
export function split(id, t = S.t, alone) {
  const c = get(id), b = split1(c, t); if (!b || !c.link || alone) return b;
  const L = uid('k'), P = S.P; b.link = L; for (const p of P.clips.filter((x) => x.link === c.link && x !== c && x !== b)) { const q = split1(p, t); if (q) q.link = L; else if (p.start >= t - 0.06) p.link = L; } return b;
}
function split1(c, t) {
  const E = 0.6 / (S.P.fps || FPS);
  if (!c || t <= c.start + E || t >= end(c) - E) return null;
  const u = t - c.start;
  const b = clone(c);
  if (S.dragging) { let k = c.id + '~'; while (get(k)) k += '~'; b.id = k; } else b.id = uid(c.type[0]);
  if (c.type === 'video' || c.type === 'audio') {
    const p = srcPos(c, u), len = c.len;
    if (c.curve) {
      const q = p / len, s = speedAtPos(c.curve, q);
      const l = c.curve.filter((k) => k[0] < q).map((k) => [k[0] / q, k[1]]).concat([[1, s]]);
      const r = [[0, s]].concat(c.curve.filter((k) => k[0] > q).map((k) => [(k[0] - q) / (1 - q), k[1]]));
      c.curve = l; b.curve = r;
    }
    if (c.rev) { b.in = c.in; b.len = len - p; c.in += len - p; c.len = p; } else { c.len = p; b.in = c.in + p; b.len = len - p; }
    syncDur(c); syncDur(b);
    c.fo && (b.fo = c.fo, c.fo = 0); b.fi = 0;
  } else { b.dur = c.dur - u; c.dur = u; if (c.type === 'gen') b.t0 = (c.t0 || 0) + u; if (c.type === 'gfx') { b.t0 = (c.t0 || 0) + u; c.t1 = (c.t1 || 0) + b.dur; } }
  b.start = t; b._moved = c.track !== 'main'; delete b.tin;
  // キーフレームを左右に分ける
  for (const k of Object.keys(c.kf || {})) {
    const v = kfVal(c, k, u, null), arr = c.kf[k];
    const L = arr.filter((q) => q.t < u - 0.02), R = arr.filter((q) => q.t > u + 0.02).map((q) => ({ ...q, t: round(q.t - u, 3) }));
    c.kf[k] = [...L, { t: round(u, 3), v, e: 'io' }];
    b.kf[k] = [{ t: 0, v, e: L.length ? L[L.length - 1].e : 'io' }, ...R];
  }
  delete c.trans;
  if (c.anim?.out) { b.anim = { ...b.anim, in: undefined }; c.anim = { ...c.anim, out: undefined }; } else if (b.anim) delete b.anim.in;
  S.P.clips.push(b);
  return b;
}
export function remove(ids) {
  const P = S.P; ids = Array.isArray(ids) ? ids : [ids]; if (P.kind !== 'image') ids = withLinks(ids);
  P.clips = P.clips.filter((c) => !ids.includes(c.id));
}
export function duplicate(id) {
  const c = get(id), P = S.P, b = clone(c);
  b.id = uid(c.type[0]);
  if (P.kind === 'image') { b.name = (c.name || 'レイヤー') + ' のコピー'; P.clips.splice(P.clips.indexOf(c) + 1, 0, b); return b; }
  b.start = c.track === 'main' ? end(c) - 0.001 : end(c); delete b.trans;
  if (c.track !== 'main') { b.track = busyAt(P, c.track, b.start, b.dur) ? lane(P, trackKind(c), b.start, b.dur, b.id) : c.track; b._moved = true; }
  P.clips.push(b);
  if (b.link) { b.link = uid('k'); for (const p of partners(c)) { const q = { ...clone(p), id: uid(p.type[0]), link: b.link, start: b.start + p.start - c.start, _moved: true }; q.track = busyAt(P, p.track, q.start, q.dur) ? lane(P, trackKind(p), q.start, q.dur, q.id) : p.track; P.clips.push(q); } }
  return b;
}
/** 端を t まで動かす。つながった音も同じだけ動かす */
export function trim(c, side, t) {
  const e0 = side === 'l' ? c.start : end(c), P = S.P, ps = partners(c); trim1(c, side, t); const d = (side === 'l' ? c.start : end(c)) - e0; for (const p of ps) trim1(p, side, (side === 'l' ? p.start : end(p)) + d);
}
function trim1(c, side, t) {
  const a = asset(c);
  const media = c.type === 'video' || c.type === 'audio';
  const sp = c.curve ? null : c.speed || 1;
  if (side === 'l') {
    const MIN = 1 / (S.P.fps || FPS); let u = clamp(t - c.start, -c.start, c.dur - MIN);
    if (media) {
      if (c.curve) { const p = srcPos(c, Math.max(0, u)); c.speed = c.len / c.dur; c.curve = null; u = p / c.speed; }
      const s = c.speed || 1;
      u = Math.max(u, -(c.rev ? (a ? a.dur - c.in - c.len : 0) : c.in) / s);
      if (!c.rev) c.in = Math.max(0, c.in + u * s);
      c.len -= u * s;
    } else { if (c.type === 'gen') c.t0 = (c.t0 || 0) + u; c.dur -= u; }
    c.start += u;
    for (const k of Object.keys(c.kf || {})) c.kf[k] = c.kf[k].map((q) => ({ ...q, t: Math.max(0, round(q.t - u, 3)) }));
  } else {
    let d = Math.max(1 / (S.P.fps || FPS), t - c.start);
    if (media) {
      const s = sp || c.len / c.dur;
      if (!sp) { c.curve = null; c.speed = s; }
      const max = a ? (c.rev ? c.in + c.len : a.dur - c.in) / s : d;
      d = Math.min(d, max);
      if (c.rev) c.in = c.in + c.len - d * s;
      c.len = d * s;
    } else c.dur = d;
  }
  syncDur(c);
}
export function setSpeed(c, v, curve = null, alone) {
  if (!alone) for (const p of partners(c)) setSpeed(p, v, curve, true);
  const old = c.dur;
  c.curve = curve ? clone(curve) : null;
  if (!curve) c.speed = clamp(v, 0.1, 16);
  if (c.type === 'video' || c.type === 'audio') syncDur(c);
  else c.dur = clamp(old * (c._sp || 1) / c.speed, MIN, 600);
  c._sp = c.speed;
  const k = c.dur / old;
  for (const key of Object.keys(c.kf || {})) c.kf[key] = c.kf[key].map((q) => ({ ...q, t: round(q.t * k, 3) }));
}
export const SPEED_CURVES = {
  montage: ['モンタージュ', [[0, 1.2], [0.2, 4], [0.45, 0.4], [0.6, 0.4], [0.8, 4], [1, 1.2]]],
  hero: ['ヒーロー', [[0, 3], [0.35, 3], [0.48, 0.35], [0.7, 0.35], [0.82, 3], [1, 3]]],
  bullet: ['バレット', [[0, 5], [0.3, 5], [0.42, 0.25], [0.62, 0.25], [0.75, 5], [1, 5]]],
  jump: ['ジャンプ', [[0, 0.5], [0.4, 0.5], [0.5, 5], [0.6, 0.5], [1, 0.5]]],
  flashin: ['出だし速く', [[0, 5], [0.3, 4], [0.5, 1], [1, 0.8]]],
  flashout: ['終わり速く', [[0, 0.8], [0.5, 1], [0.7, 4], [1, 5]]],
};
/** 今のフレームで止める静止画を差し込む */
export function freeze(id, still, d = 2) {
  const c = get(id);
  const b = split(id, S.t);
  const f = mk('image', { ...clone({ ...c, kf: {}, curve: undefined }), id: uid('i'), type: 'image', asset: still, dur: d, name: '静止' });
  for (const k of ['in', 'len', 'speed', 'vol', 'rev', 'trans', 'pitch']) delete f[k];
  f.start = b ? b.start - 0.0005 : end(c) - 0.0005;
  S.P.clips.push(f);
  return f;
}
/** 画面の大きさが変わったあとに呼ぶ直し。グラフィックの並びと字幕の位置を合わせる */
export const onSize = [];
export function sized(P, w0, h0) {
  if (Math.abs(P.w / P.h - w0 / h0) < 0.01) return;
  const y = (w, hh) => (hh > w ? 0.3 : 0.39), a = y(w0, h0), b = y(P.w, P.h);
  if (a !== b) for (const c of P.clips) if (c.role === 'caption' && Math.abs(c.y - a) < 0.012) c.y = b;
  for (const f of onSize) f(P, w0, h0);
}
export function setRatio(r) {
  const P = S.P, v = RATIOS[r];
  if (!v) return false;
  const s = Math.min(P.w, P.h) >= 1080 ? 1 : Math.min(P.w, P.h) / 1080;
  const w0 = P.w, h0 = P.h; P.w = Math.round((v[0] * s) / 2) * 2; P.h = Math.round((v[1] * s) / 2) * 2; sized(P, w0, h0);
  return true;
}
export const ratioName = (P = S.P) => Object.keys(RATIOS).find((k) => Math.abs(RATIOS[k][0] / RATIOS[k][1] - P.w / P.h) < 0.01) || `${P.w}×${P.h}`;
/** つなぎ目の切り替え。どの段でも使える。次のクリップがないときは、その端から消える */
export function setTransition(c, id, d = 0.6, side = 'out') {
  const n = side === 'out' ? nextOf(c) : null;
  if (side === 'in') { if (!id || id === 'none') delete c.tin; else c.tin = { id, dur: clamp(d, 0.1, c.dur * 0.9) }; return true; }
  if (!n && side !== 'end') return false;
  if (!id || id === 'none') delete c.trans;
  else c.trans = { id, dur: clamp(d, 0.1, Math.min(c.dur, n ? n.dur : 1e9) * 0.9) };
  return true;
}
/**
 * タイムラインの時刻の範囲 [[始, 終], …] を切り取り、空いた所を全部の段で詰める。取り除いた秒数を返す。
 * 声の入った別撮りの音も同じ所で切るので、映像とずれない
 */
export function cutRanges(list, label = 'カット') {
  const R = []; for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) { const l = R[R.length - 1]; if (b - a < 0.02) continue; if (l && a <= l[1] + 0.06) l[1] = Math.max(l[1], b); else R.push([a, b]); }
  if (!R.length) return 0;
  const talk = (c) => c.track === 'main' || (c.type === 'audio' && c.role !== 'bgm' && c.role !== 'sfx'), total = (P) => { const m = mains(P); return m.length ? end(m[m.length - 1]) : duration(P); };
  return edit(label, (P) => {
    const D = total(P), out = new Set();
    for (const [a, b] of [...R].reverse()) for (const c of P.clips.filter((c) => talk(c) && !out.has(c.id) && c.start < b - 0.01 && end(c) > a + 0.01)) {
      let r = c; if (a > c.start + 0.02) r = split1(c, a); if (!r) continue; // 端に近すぎる切れ端は残す
      if (b < end(r) - 0.02) split1(r, b); out.add(r.id);
    }
    // 残ったメインの動いた量から、上に乗ったものの新しい時刻を決める
    let n = 0, e0 = 0; const M = mains(P).map((c) => { const q = { a: c.start, b: end(c), n: 0, on: !out.has(c.id) }; q.n = n += Math.max(0, c.start - e0) * (R.some(([x, y]) => x <= e0 + 0.01 && y >= c.start - 0.01) ? 0 : 1); if (q.on) n += c.dur; e0 = q.b; return q; }), gone = (t) => R.reduce((s, [a, b]) => s + Math.max(0, Math.min(t, b) - a), 0);
    const to = (t) => { if (!M.length) return t - gone(t); const q = M.find((x) => t < x.b - 1e-4); return q ? q.n + (q.on ? Math.max(0, t - q.a) : 0) : n + Math.max(0, t - D); };
    P.clips = P.clips.filter((c) => !out.has(c.id)); relink(P); hold(); let at = 0; for (const c of mains(P)) { c.start = to(c.start); at = end(c); } const less = M.length ? D - n : gone(D);
    for (const c of [...P.clips]) {
      if (c.track === 'main') continue;
      if (c.role === 'bgm') { if (Math.abs(end(c) - D) < 0.6 && c.start < 0.1 && !c.curve) { c.len = Math.max(1, c.len - less * (c.speed || 1)); syncDur(c); } continue; }
      const s = to(c.start), e = to(end(c)); if (c.type !== 'audio' && c.type !== 'video') { if (e - s < 0.12) { P.clips.splice(P.clips.indexOf(c), 1); continue; } c.dur = e - s; } c.start = round(s, 4); c._moved = true;
    }
    if (P.marks) for (const m of P.marks) m.t = round(to(m.t), 3); P.io = null; S.t = Math.max(0, to(S.t));
    return less;
  });
}
/** メインのクリップを並べ替える */
export function reorder(id, index) {
  const m = mains(), c = get(id);
  const rest = m.filter((x) => x.id !== id);
  const i = clamp(index, 0, rest.length);
  c.track = 'main';
  let t = 0;
  for (const x of [...rest.slice(0, i), c, ...rest.slice(i)]) { const d = t - x.start; x.start = t; for (const p of partners(x)) p.start += d; t += x.dur; } // つながった音も一緒に
  for (const x of m) if (x.trans && x === m[m.length - 1]) delete x.trans;
}
export function toOverlay(id) {
  const c = get(id), P = S.P;
  const t = c.start;
  c.track = lane(P, 'overlay', t, c.dur, id); c._moved = true; c.start = t; delete c.trans;
  for (const p of partners(c)) p._moved = true;
  if (c.scale === 1) c.scale = 0.5;
}
export function toMain(id) { const c = get(id), s0 = c.start; c.track = 'main'; c.start = (clipAt(c.start)?.start ?? 0) + 0.001; for (const p of partners(c)) p.start += c.start - s0; if (c.scale === 0.5) c.scale = 1; }
/** 上の段・下の段へ */
export function shiftTrack(id, dir) {
  const c = get(id), P = S.P, L = c.type === 'audio' ? aTracks(P) : vTracks(P); let i = L.findIndex((t) => t.id === c.track) + dir * (c.type === 'audio' ? -1 : 1); if (i < 0) return false;
  if (i >= L.length) { const t = addTrack(c.type === 'audio' ? 'audio' : 'overlay'); t.auto = 1; c.track = t.id; } else { if (L[i].lock) return false; clearRange(P, L[i].id, c.start, end(c), new Set([id])); c.track = L[i].id; } c._moved = true; delete c.trans; return true;
}
// ---- 自由な配置 ----
/** ある段の a〜b を空ける。はみ出した分は残す */
export function clearRange(P, tr, a, b, keep = new Set()) {
  for (const c of P.clips.filter((x) => x.track === tr && !keep.has(x.id) && x.start < b - 0.004 && end(x) > a + 0.004)) {
    let r = c; if (a > c.start + 0.008) r = split1(c, a) || null; if (!r) { trim1(c, 'r', a); continue; }
    if (b < end(r) - 0.008) split1(r, b); P.clips = P.clips.filter((x) => x !== r);
  }
}
/** t で全部の段を開き、後ろを d 秒ずらす */
export function openGap(P, t, d, skip = new Set()) {
  for (const c of [...P.clips]) { if (skip.has(c.id) || track(c.track, P)?.lock || c.role === 'bgm') continue; if (c.start < t - 0.008 && end(c) > t + 0.008 && c.type !== 'fx' && c.type !== 'adjust') split1(c, t); }
  for (const c of P.clips) if (!skip.has(c.id) && c.start >= t - 0.008 && !track(c.track, P)?.lock && c.role !== 'bgm') { c.start += d; c._moved = true; }
}
/** 空いた a〜b を全部の段で詰める */
export function closeGap(P, a, b) { const d = b - a; for (const c of P.clips) { if (track(c.track, P)?.lock || c.role === 'bgm') continue; if (c.start >= b - 0.008) c.start -= d; else if (c.start > a) c.start = a; } }
/** 選んだものを消して、その時間を全部の段で詰める（リップル削除） */
export function rippleDelete(ids) {
  const P = S.P, all = withLinks(ids).map((i) => get(i)).filter(Boolean), base = all.filter((c) => c.track === 'main'), R = []; for (const c of (base.length ? base : all).sort((x, y) => x.start - y.start)) { const l = R[R.length - 1]; if (l && c.start <= l[1] + 0.01) l[1] = Math.max(l[1], end(c)); else R.push([c.start, end(c)]); }
  hold(); P.clips = P.clips.filter((c) => !all.includes(c)); for (const [a, b] of R.reverse()) closeGap(P, a, b);
}
/** 端の伸ばせる範囲：同じ段の前後のクリップまで */
export function room(c, P = S.P) { let a = 0, b = Infinity; for (const x of P.clips) { if (x === c || x.track !== c.track) continue; if (end(x) <= c.start + 0.004) a = Math.max(a, end(x)); else if (x.start >= end(c) - 0.004) b = Math.min(b, x.start); } return [a, b]; }
/** ふつうのトリム：後ろは動かさず、隣のクリップにはぶつかって止まる */
export function trimFree(c, side, t) { for (const x of [c, ...partners(c)]) { const [a, b] = room(x), off = side === 'l' ? x.start - c.start : end(x) - end(c); t = side === 'l' ? Math.max(t, a - off) : Math.min(t, b - off); } trim(c, side, t); }
/** リップル：縮めた・伸ばした分だけ、後ろにある全部の段を動かす */
export function trimRipple(c, side, t) {
  const P = S.P, own = new Set([c.id, ...partners(c).map((x) => x.id)]), s0 = c.start, e0 = end(c), at = new Map([...own].map((i) => [i, get(i).start])); trim(c, side, t); const d = side === 'r' ? end(c) - e0 : s0 - c.start;
  if (side === 'l') for (const i of own) get(i).start = at.get(i);
  for (const x of P.clips) if (!own.has(x.id) && x.start >= e0 - 0.008 && !track(x.track, P)?.lock && x.role !== 'bgm') x.start = Math.max(0, x.start + d); return d;
}
/** ローリング：つなぎ目だけを動かす。全体の長さは変わらない */
export function roll(a, b, t) {
  const A = [a, ...partners(a)], B = [b, ...partners(b)], F = 1 / S.P.fps, cut = end(a); let lo = a.start + F, hi = end(b) - F;
  for (const x of A) { const as = asset(x); if (as?.dur && as.kind !== 'image' && !x.curve) hi = Math.min(hi, x.start + (x.rev ? x.in + x.len : as.dur - x.in) / (x.speed || 1)); }
  for (const x of B) { const as = asset(x); if (as?.dur && as.kind !== 'image' && !x.curve) lo = Math.max(lo, x.start - (x.rev ? as.dur - x.in - x.len : x.in) / (x.speed || 1)); }
  t = clamp(t, lo, hi); for (const x of A) if (Math.abs(end(x) - cut) < 0.05) trim1(x, 'r', t); for (const x of B) if (Math.abs(x.start - cut) < 0.05) trim1(x, 'l', t); return t;
}
/** スライド：自分の中身は変えずに、前後のクリップを伸び縮みさせて動く */
export function slide(c, d) {
  const P = S.P, own = [c, ...partners(c)]; for (const x of own) { const p = prevOf(x, P), n = nextOf(x, P), F = 1 / P.fps, lim = (y, k) => { const a = asset(y); return a?.dur && a.kind !== 'image' && !y.curve ? (k === 'r' ? (y.rev ? y.in : a.dur - y.in - y.len) : y.rev ? a.dur - y.in - y.len : y.in) / (y.speed || 1) : 1e9; }; const [ra, rb] = room(x); d = p ? clamp(d, F - p.dur, lim(p, 'r')) : Math.max(d, ra - x.start); d = n ? clamp(d, -lim(n, 'l'), n.dur - F) : Math.min(d, rb - end(x)); x._p = p; x._n = n; }
  for (const x of own) { if (x._p) trim1(x._p, 'r', end(x._p) + d); if (x._n) trim1(x._n, 'l', x._n.start + d); x.start += d; delete x._p; delete x._n; } return d;
}
/** 選んだものをまとめて動かす。重なった相手は上書きし、insert のときは後ろへずらす */
export function moveClips(ids, dt, dv = 0, da = 0, insert_ = false) {
  const P = S.P, cs = ids.map((i) => get(i)).filter((c) => c && !track(c.track, P)?.lock), set = new Set(cs.map((c) => c.id)); if (!cs.length) return 0; dt = Math.max(dt, -Math.min(...cs.map((c) => c.start)));
  const grow = (k, n) => { const L = () => (k === 'audio' ? aTracks(P) : vTracks(P)); while (L().length <= n && L().length < 40) { const t = { id: `${k}~${L().length}`, kind: k, auto: 1 }; if (k === 'audio') P.tracks.push(t); else P.tracks.splice(P.tracks.indexOf(L()[L().length - 1]) + 1, 0, t); } return L(); };
  for (const [k, dd] of [['overlay', dv], ['audio', da]]) { if (!dd) continue; const l = cs.filter((c) => (c.type === 'audio') === (k === 'audio')); if (!l.length) continue; const T = k === 'audio' ? aTracks(P) : vTracks(P), ix = l.map((c) => T.findIndex((t) => t.id === c.track)), mv = Math.max(dd, -Math.min(...ix)), L = grow(k, Math.max(...ix) + mv); l.forEach((c, i) => { const t = L[ix[i] + mv]; if (t && !t.lock) c.track = t.id; }); }
  if (insert_) { const a = Math.min(...cs.map((c) => c.start)) + dt, b = Math.max(...cs.map(end)) + dt; openGap(P, a, b - a, set); }
  for (const c of cs) c.start += dt; for (const c of cs) clearRange(P, c.track, c.start, end(c), set); return dt;
}
/** 段の空き（押した所のすき間） */
export function gapAt(tr, t, P = S.P) { const l = onTrack(tr, P), n = l.find((c) => c.start > t), p = l.findLast((c) => end(c) <= t + 1e-3); if (!n || l.some((c) => t >= c.start && t < end(c))) return null; return { track: tr, a: p ? end(p) : 0, b: n.start }; }
/** イン〜アウトを空ける（リフト）・抜き取って詰める（抽出） */
export function liftRange(a, b) { const P = S.P; hold(); for (const t of P.tracks) if (!t.lock) clearRange(P, t.id, a, b); relink(P); }
export function extractRange(a, b) { return cutRanges([[a, b]], '抽出'); }
/** 切り分けたあと、映像と音のつながりを付け直す */
function relink(P) { const g = {}; for (const c of P.clips) if (c.link) (g[c.link] ||= []).push(c); for (const k in g) { const l = g[k], v = l.filter((c) => c.type === 'video'), a = l.filter((c) => c.type === 'audio'); if (v.length < 2 && a.length < 2) continue; for (const x of v) { const y = a.find((q) => Math.abs(q.start - x.start) < 0.05); x.link = uid('k'); if (y) { y.link = x.link; a.splice(a.indexOf(y), 1); } } for (const q of a) delete q.link; } }
export const unlink = (ids) => { const L = new Set(ids.map((i) => get(i)?.link).filter(Boolean)); for (const c of S.P.clips) if (L.has(c.link)) delete c.link; return L.size; };
export function linkUp(ids) { const l = ids.map((i) => get(i)).filter(Boolean), v = l.find((c) => c.type === 'video'), a = l.filter((c) => c.type === 'audio'); if (!v || !a.length) return false; const L = uid('k'); v.link = L; for (const x of a) x.link = L; return true; }
export function group(ids) { const g = uid('g'); for (const i of ids) { const c = get(i); if (c) c.grp = g; } }
export function ungroup(ids) { for (const i of withLinks(ids)) { const c = get(i); if (c) delete c.grp; } }

// ---- 素材の配置（挿入・上書き・重ねる） ----
/** how: insert（割り込み）/ over（上書き）/ stack（上の段に重ねる）/ end（末尾）。tr で置く段を選べる */
export function place(c, how = 'insert', t = S.t, tr) {
  const P = S.P, A = c.type === 'audio', T = track(tr, P); syncDur(c); if (T && (T.kind === 'audio') !== A) tr = null;
  if (how === 'stack' || (A && !tr && how !== 'over')) { c.start = Math.max(0, t); c.track = A ? (busyAt(P, tr || '', c.start, c.dur) || !tr ? lane(P, 'audio', c.start, c.dur, c.id) : tr) : lane(P, trackKind(c), c.start, c.dur, c.id); c._moved = true; P.clips.push(c); return c; }
  c.track = tr || (A ? aTracks(P)[0].id : isMedia(c) ? 'main' : lane(P, trackKind(c), t, c.dur, c.id));
  if (how === 'end') { const l = onTrack(c.track, P); c.start = l.length ? end(l[l.length - 1]) + (c.track === 'main' ? 0.001 : 0) : 0; if (c.track !== 'main') c._moved = true; P.clips.push(c); return c; }
  hold(); c.start = Math.max(0, t); c._moved = true;
  if (how === 'over') { clearRange(P, c.track, t, t + c.dur); relink(P); } else openGap(P, t, c.dur);
  P.clips.push(c); return c;
}
// ---- コピーと貼り付け ----
let board = null;
const ATTR = ['grade', 'look', 'lut', 'lutA', 'curves', 'hc', 'hsl', 'hsls', 'wheels', 'vig', 'fx', 'blend', 'op', 'crop', 'mask', 'masks', 'key', 'cut', 'anim', 'radius', 'border', 'borderColor', 'shadow'], AATTR = ['vol', 'fi', 'fo', 'voice', 'afx', 'pan', 'duck'];
export const hasBoard = () => !!board;
export function copyClips(ids = S.sel) { const cs = [...new Set(ids)].map((i) => get(i)).filter(Boolean); if (!cs.length) return 0; const t0 = Math.min(...cs.map((c) => c.start)); board = cs.map((c) => ({ kind: kindOf(c), off: c.start - t0, c: clone(c) })); return cs.length; }
export function pasteClips(t = S.t, ins = false) {
  if (!board) return []; const P = S.P, links = {}, img = P.kind === 'image';
  if (img) return board.map(({ c }) => { if (c.type === 'audio') return null; const n = { ...clone(c), id: uid(c.type[0]), start: 0, dur: 1e6, track: 'layers' }; delete n.link; P.clips.push(n); return n; }).filter(Boolean);
  const made = new Set(), len = Math.max(...board.map(({ off, c }) => off + (c.dur > 1e5 ? 3 : c.dur))); if (ins) openGap(P, t, len);
  return board.map(({ off, c }) => { const n = { ...clone(c), id: uid(c.type[0]), start: t + off, _moved: true }; if (n.dur > 1e5) n.dur = 3; if (n.track === 'layers') n.track = null; delete n.trans; delete n.tin; delete n.grp; if (n.link) n.link = links[n.link] ||= uid('k'); const T = track(n.track, P); if (!T || T.lock || (T.kind === 'audio') !== (n.type === 'audio')) n.track = isMedia(n) ? 'main' : lane(P, trackKind(n), n.start, n.dur, n.id); if (!ins) clearRange(P, n.track, n.start, end(n), made); made.add(n.id); P.clips.push(n); return n; }).filter(Boolean);
}
export function pasteAttrs(ids = S.sel) { const V = board?.find((b) => b.c.type !== 'audio')?.c, A = board?.find((b) => b.c.type === 'audio')?.c; let n = 0; for (const id of ids) { const c = get(id), f = c?.type === 'audio' ? A : V; if (!c || !f) continue; for (const k of c.type === 'audio' ? AATTR : ATTR) { if (f[k] === undefined) delete c[k]; else c[k] = clone(f[k]); } n++; } return n; }
// ---- 目印と範囲 ----
export function toggleMark(t = S.t, o = {}) { const P = S.P, l = (P.marks ||= []), i = l.findIndex((m) => Math.abs(m.t - t) < 0.06); if (i >= 0) l.splice(i, 1); else { l.push({ t: round(t, 3), ...o }); l.sort((a, b) => a.t - b.t); } return i < 0; }
export function setIo(side, t = S.t) { const P = S.P, D = duration(P); let [a, b] = P.io || [0, D]; if (side === 'in') { a = t; if (b <= a + 0.05) b = D; } else { b = t; if (a >= b - 0.05) a = 0; } P.io = a <= 0.001 && b >= D - 0.001 ? null : [round(a, 3), round(b, 3)]; }

/** その段で、時刻 t に切り替え中なら { a, b, p, id }。a か b がないときは、下の絵から現れる・下の絵へ消える */
export function transitionAt(t, P = S.P, tr = 'main') {
  for (const c of P.clips) {
    if (c.track !== tr || c.off) continue;
    if (c.tin && t >= c.start - 1e-4 && t < c.start + c.tin.dur) return { a: null, b: c, p: clamp((t - c.start) / c.tin.dur, 0, 1), id: c.tin.id };
    if (!c.trans) continue; const cut = end(c), n = nextOf(c, P), d = c.trans.dur;
    if (n && !n.off) { if (t >= cut - d / 2 && t < cut + d / 2) return { a: c, b: n, p: (t - cut + d / 2) / d, id: c.trans.id }; } else if (t >= cut - d && t < cut - 2e-5) return { a: c, b: null, p: clamp((t - cut + d) / d, 0, 1), id: c.trans.id };
  }
  return null;
}

// ---- 端末内への自動保存（IndexedDB） ----
let dbp;
const idb = () => (dbp ||= new Promise((ok, ng) => {
  const r = indexedDB.open('maki', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('assets'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
}));
async function tx(store, mode, fn) {
  const d = await idb();
  return new Promise((ok, ng) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => ng(t.error); });
}
export const Store = {
  async saveAsset(a) {
    if ((!a.blob && !a.lut) || a.blob?.size > 700e6) return;
    const { id, kind, name, w, h, dur, blob, remote, lut } = a;
    try { await tx('assets', 'readwrite', (s) => s.put({ id, kind, name, w, h, dur, blob, remote, lut }, id)); } catch { /* 容量不足などは無視 */ }
  },
  /** 聞き取った言葉。素材そのものは書き直さない */
  async saveSpeech(a) { try { await tx('docs', 'readwrite', (s) => s.put(a.asr, 'asr:' + a.id)); } catch { /* 保存できなくても編集は続ける */ } },
  /** 手ぶれ補正のもとになる、カメラの動き */
  async savePath(a) { try { await tx('docs', 'readwrite', (s) => s.put(a.path, 'path:' + a.id)); } catch { /* なければ計算し直す */ } },
  async saveDoc(d, ids) {
    const P = d.P, meta = ids.map((i) => { const a = S.assets.get(i); return a && { id: a.id, kind: a.kind, name: a.name, w: a.w, h: a.h, dur: a.dur, src: a.src, synth: a.synth }; }).filter(Boolean);
    try { await tx('docs', 'readwrite', (s) => s.put({ ...d, meta, at: Date.now() }, P.kind)); } catch { /* 保存できない環境でも編集は続ける */ }
  },
  async loadDoc(kind) { try { return await tx('docs', 'readonly', (s) => s.get(kind)); } catch { return null; } },
  async loadAsset(id) { try { const a = await tx('assets', 'readonly', (s) => s.get(id)); if (a) { a.asr = await tx('docs', 'readonly', (s) => s.get('asr:' + id)).catch(() => undefined); a.path = await tx('docs', 'readonly', (s) => s.get('path:' + id)).catch(() => undefined); } return a; } catch { return null; } },
  async prune(keep) { try { const ks = await tx('assets', 'readonly', (s) => s.getAllKeys()); for (const k of ks || []) if (!keep.has(k)) { await tx('assets', 'readwrite', (s) => s.delete(k)); await tx('docs', 'readwrite', (s) => s.delete('asr:' + k)); } } catch { /* 任意の掃除 */ } },
};

export { mkCanvas };

// ---- 複数のシーケンス ----
/** 開いている作品の全シーケンス。S.P が今編集しているもの */
export const seqs = () => { S.seqs ||= []; if (S.docs.video && !S.seqs.includes(S.docs.video)) S.seqs = [S.docs.video]; return S.seqs; };
/** 入れ子のシーケンスの中身 */
/** そのシーケンスの中に P が入っているか（自分の中に自分は置けない） */
export function loops(a, P = S.P, seen = new Set()) { const q = a?.kind === 'seq' ? seqs().find((x) => x.id === a.seq) : null; if (!q || seen.has(q.id)) return false; if (q === P || q.id === P.id) return true; seen.add(q.id); return q.clips.some((c) => loops(S.assets.get(c.asset), P, seen)); }
export const seqP = (a) => (a?.kind === 'seq' ? seqs().find((q) => q.id === a.seq) : null);
export const seqTabs = () => { const l = seqs().filter((q) => q === S.P || S.openSeq?.has(q.id)); return l.map((q) => ({ t: q.name, on: q === S.P, f: () => emit('openseq', q.id), x: l.length > 1 && q !== S.P ? () => emit('closeseq', q.id) : null })); };
