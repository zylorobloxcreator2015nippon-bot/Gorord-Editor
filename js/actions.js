// まとまった編集操作。画面のボタンもAIエージェントも同じものを使う
import { S, clamp, clone, emit, mulberry, round, sleep, toast, uid } from './util.js';
import { asset, clipFromAsset, cutRanges, duration, edit, end, frame, get, hold, insert, isMedia, kindOf, mains, mk, partners, setKf, setSpeed, setTransition, soundOf, split, splitAV, srcPos, SPEED_CURVES, syncDur, trackKind, trim, unlink } from './project.js';
import { TEXT_PRESETS } from './text.js';
import { bgmAsset, sfxAsset, timelineBeats, voiceSegments, GENRES, SFX } from './audio.js';
import { autoGrade, matchLut } from './color.js';
import { ExportSource } from './export.js';
import { FX, GEN } from './shaders.js';
import { canvasAsset } from './media.js';

let R;
export const setRenderer = (r) => { R = r; };

// ---- 追加 ----
export function addAssets(list, where = 'auto') {
  return edit('素材を追加', () => {
    let last;
    for (const a of list) {
      const c = clipFromAsset(a);
      if (a.kind === 'audio') { c.start = S.P.clips.length ? S.t : 0; if (a.dur > 20) { c.role = 'bgm'; c.start = 0; c.duck = true; c.vol = 0.8; } insert(c); } else insert(c, where);
      last = c;
    }
    if (last) S.sel = [last.id];
    return last;
  });
}
export const addGen = (gen, dur = 4) => edit('背景を追加', () => { const c = insert(mk('gen', { gen, dur, name: GEN[gen]?.[0] })); S.sel = [c.id]; return c; });
export function textClip(str, preset = 'outline', o = {}) {
  const [, st, an] = TEXT_PRESETS[preset] || TEXT_PRESETS.outline, c = mk('text', { start: o.start ?? S.t, dur: o.dur ?? 3, text: { ...clone(st), str, preset }, anim: clone(an || {}) });
  for (const k of ['x', 'y', 'scale', 'rot', 'role']) if (o[k] !== undefined) c[k] = o[k];
  if (o.size) c.text.size = o.size; if (o.color) c.text.color = o.color; if (o.box) c.text.box = o.box;
  for (const k of ['in', 'out', 'loop']) if (o[k]) c.anim[k] = o[k] === 'none' ? undefined : { id: o[k], dur: k === 'loop' ? undefined : 0.45 };
  return c;
}
export const addText = (str, preset, o) => edit('文字を追加', () => { const c = insert(textClip(str, preset, o)); S.sel = [c.id]; return c; });
/** 字幕をまとめて。list: [{s,e,text}] */
export function addCaptions(list, preset = 'caption', o = {}) {
  return edit('字幕を追加', (P) => {
    if (o.replace !== false) P.clips = P.clips.filter((c) => c.role !== 'caption');
    const y = P.h > P.w ? 0.3 : 0.39;
    for (const q of list) if (q.text && q.e > q.s) { const c = insert(textClip(q.text, preset, { start: Math.max(0, q.s), dur: Math.max(q.ks ? 0.12 : 0.3, q.e - q.s), y: o.y ?? y, role: 'caption', box: 0.88 })); if (q.ks) Object.assign(c, { ks: q.ks, said: q.text, kt: q.kt, kd: c.dur }); }
  });
}
export const addShape = (id, o = {}) => edit('図形を追加', () => { const c = insert(mk('shape', { start: S.t, dur: 3, shape: { id, size: 0.32 }, anim: { in: { id: 'pop', dur: 0.3 } }, ...o })); S.sel = [c.id]; return c; });
/** 効果。clip を渡せばそのクリップに、なければ再生位置に重ねる */
export function addFx(id, { clip, start, dur, a, ...x } = {}) {
  if (!FX[id]) return null;
  return edit(`効果「${FX[id][0]}」`, () => {
    if (clip) { clip.fx = [...(clip.fx || []).filter((f) => f.id !== id), { id, a: a ?? FX[id][3], ...x }]; return clip; }
    const c = insert(mk('fx', { start: start ?? S.t, dur: dur ?? Math.min(3, Math.max(0.5, duration() - S.t) || 3), fx: [{ id, a: a ?? FX[id][3], ...x }] })); S.sel = [c.id]; return c;
  });
}
export async function addBgm(genre = 'pop', { vol = 0.75, replace = true, seed, duck = true } = {}) {
  const d = Math.max(6, duration() || 20), a = await bgmAsset(genre, d, seed);
  return edit(`BGM「${GENRES[genre]?.n || genre}」`, (P) => {
    if (replace) P.clips = P.clips.filter((c) => c.role !== 'bgm');
    const c = clipFromAsset(a, { role: 'bgm', start: 0, vol, duck, len: Math.min(a.dur, d), fo: 1 }); syncDur(c);
    return insert(c);
  });
}
export const addSfx = (id, t = S.t, vol = 0.9) => edit(`効果音「${SFX[id]?.[0] || id}」`, () => insert(clipFromAsset(sfxAsset(id), { role: 'sfx', start: Math.max(0, t), vol })));

// ---- 映像を見る ----
/** 指定した時刻の仕上がりを小さく描いて取り出す */
export async function grab(times, long = 320, P = S.P, opt = {}) {
  const k = long / Math.max(P.w, P.h), W = Math.max(8, Math.round(P.w * k)), H = Math.max(8, Math.round(P.h * k)), src = new ExportSource(P, long * 1.6), out = [];
  await src.open(times);
  try { for (let i = 0; i < times.length; i++) { await src.prepare(i, times[i]); const rt = R.frame(P, times[i], src, W, H, opt), px = R.eng.read(rt); R.eng.free(rt); out.push({ px, w: W, h: H, t: times[i] }); } } finally { src.close(); R.eng.sweep(); emit('frame'); }
  return out;
}
/** クリップの素の映像（調整前） */
export async function rawOf(c, u = c.dur / 2, long = 200) {
  const a = asset(c), w = a?.w || S.P.w, h = a?.h || S.P.h;
  const bare = { ...clone(c), id: c.id + '_raw', track: 'main', start: 0, kf: {}, x: 0, y: 0, scale: 1, rot: 0, op: 1, grade: {}, look: null, lut: null, curves: null, hsl: null, wheels: null, fx: [], mask: null, maskImg: null, key: null, cut: null, anim: null, blend: 'normal', trans: null, crop: null, radius: 0, border: 0, shadow: null, hidden: false, pin: null };
  if (S.P.kind === 'image') bare.dur = 1;
  const P = { kind: 'video', w, h, bg: '#000000', tracks: [{ id: 'main', kind: 'main' }], clips: [bare] };
  return (await grab([clamp(S.P.kind === 'image' ? 0 : u, 0, Math.max(0, bare.dur - 0.01))], long, P))[0];
}
export async function autoColor(ids) {
  const cs = ids.map((i) => get(i)).filter((c) => c && isMedia(c)); if (!cs.length) return 0;
  const gs = []; for (const c of cs) gs.push(autoGrade((await rawOf(c)).px));
  edit('自動補正', () => cs.forEach((c, i) => { const q = get(c.id); q.grade = { ...q.grade, ...gs[i] }; for (const k in q.grade) if (!q.grade[k]) delete q.grade[k]; }));
  return cs.length;
}
export async function matchColor(ids, refId) {
  const ref = get(refId); if (!ref) return 0;
  const rp = (await rawOf(ref)).px; let n = 0; const luts = [];
  for (const id of ids) { if (id === refId) continue; const c = get(id); if (!c || !isMedia(c)) continue; const l = matchLut((await rawOf(c)).px, rp), a = { id: uid('l'), kind: 'lut', name: '色合わせ', lut: l, ver: 1 }; S.assets.set(a.id, a); luts.push([id, a.id]); n++; }
  edit('色を合わせる', () => { for (const [id, l] of luts) { const c = get(id); c.lut = l; c.lutA = 0.9; } });
  return n;
}
/** 今の画面を静止画の素材にして差し込む */
export async function freezeFrame(id, d = 2) {
  const c = get(id), u = S.t - c.start; if (!c || u < 0 || u > c.dur) return null;
  const a = asset(c), f = await rawOf(c, u, Math.min(1920, Math.max(a?.w || 1080, a?.h || 1080))), cv = document.createElement('canvas'); cv.width = f.w; cv.height = f.h;
  const im = new ImageData(new Uint8ClampedArray(f.px.buffer), f.w, f.h); cv.getContext('2d').putImageData(im, 0, 0);
  const s = canvasAsset(cv, '静止フレーム');
  return edit('静止フレーム', () => { const q = get(id), b = split(id, S.t), x = { ...clone(q), id: uid('i'), type: 'image', asset: s.id, dur: d, name: '静止', kf: {} }; for (const k of ['in', 'len', 'speed', 'vol', 'rev', 'trans', 'tin', 'pitch', 'curve', 'fi', 'fo', 'anim', 'link', 'stab', 'cams', 'cam']) delete x[k]; const at = b ? b.start : end(q); if (q.track !== 'main') { hold(); const own = new Set([...(b ? [b, ...partners(b)] : []), ...S.P.clips.filter((c2) => c2.track === q.track && c2 !== q && c2.start >= at - 0.01)]); for (const c2 of own) { c2.start += d; c2._moved = true; } x.start = at; x._moved = true; S.P.clips.push(x); return x; } x.start = at - 0.0005; S.P.clips.push(x); if (b) b.start += 0.0001; return x; });
}
/** 映像と音を別々に動かせるようにする */
export const detachAudio = (id) => edit('音を分ける', (P) => { const c = get(id); splitAV(P); const a = soundOf(c); unlink([id]); return a; });

// ---- 自動カット ----
/** 話していない部分を取り除く。上に乗った字幕や効果も一緒に詰める */
export function cutSilence(ids, { gap = 0.45, sens = 0.5 } = {}) {
  const out = []; let n = 0;
  for (const id of ids) {
    const c = get(id), a = asset(c); if (!c || c.type !== 'video' || !a?.peaks || c.curve || c.rev) continue;
    const seg = voiceSegments(a, { gap, sens }).map((v) => [Math.max(v.s, c.in), Math.min(v.e, c.in + c.len)]).filter(([s, e]) => e - s > 0.15); if (!seg.length) continue;
    const at = (t) => c.start + (t - c.in) / (c.speed || 1); let t = c.in, k = 0; for (const [s, e] of [...seg, [c.in + c.len, 0]]) { if (s - t > 0.2) { out.push([at(t), at(s)]); k += s - t; } t = Math.max(t, e); }
    if (k > 0.25) n += seg.length;
  }
  return { cut: out.length ? cutRanges(out, '無音カット') : 0, n };
}
/** メインの切れ目を拍に合わせる */
export function snapToBeats(every = 2) {
  const beats = timelineBeats(); if (beats.length < 4) return 0;
  let n = 0;
  edit('ビートに合わせる', () => {
    let t = 0;
    for (const c of mains()) {
      const want = t + c.dur; let i = beats.findIndex((b) => b > t + 0.2); if (i < 0) break;
      const cand = beats.filter((b, k) => b > t + 0.25 && (k - i) % every === every - 1 || Math.abs(b - want) < 0.3); let best = cand.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0]; if (!best) { t = want; continue; }
      let d = frame(best) - t; const a = asset(c);
      if (c.type === 'video' && !c.curve) { const max = (c.rev ? c.in + c.len : a.dur - c.in) / c.speed; if (d > max) { const b2 = beats.filter((b) => b > t + 0.25 && b <= t + max).pop(); if (!b2) { t = want; continue; } d = frame(b2) - t; } trim(c, 'r', c.start + d); } else if (c.type !== 'video') c.dur = d;
      t += c.dur; n++;
    }
  });
  return n;
}
/** ゆっくり寄る・引く */
export function kenBurns(c, dir = 1, amt = 0.14) {
  const s = c.scale || 1; c.kf ||= {};
  c.kf.scale = [{ t: 0, v: dir > 0 ? s : s * (1 + amt), e: 'lin' }, { t: round(c.dur, 3), v: dir > 0 ? s * (1 + amt) : s, e: 'lin' }];
}
/** 動きや明るさから、動画のいい場面を選ぶ */
function highlights(a, len) {
  const th = a.thumbs; if (!th?.done || a.dur <= len * 1.3) return Math.max(0, (a.dur - len) / 2);
  const g = th.cv.getContext('2d', { willReadFrequently: true }), sc = []; let prev = null;
  for (let i = 0; i < th.done; i++) { const d = g.getImageData((i % th.cols) * th.tw, Math.floor(i / th.cols) * th.th, th.tw, th.th).data; let l = 0, df = 0, s = 0, n = 0; const cur = []; for (let k = 0; k < d.length; k += 164) { const y = d[k] * 0.3 + d[k + 1] * 0.6 + d[k + 2] * 0.1; cur.push(y); l += y; s += Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]); if (prev) df += Math.abs(y - prev[n]); n++; } l /= n; sc.push((prev ? Math.min(1, df / n / 22) : 0.2) + (s / n / 255) * 0.8 - (l < 24 || l > 236 ? 0.8 : 0)); prev = cur; }
  const w = Math.max(1, Math.round(len / th.step)); let best = -9, bi = 0; for (let i = 0; i + w <= sc.length; i++) { let v = 0; for (let k = 0; k < w; k++) v += sc[i + k]; v = v / w - (i === 0 ? 0.05 : 0); if (v > best) { best = v; bi = i; } }
  return clamp(bi * th.step, 0, a.dur - len);
}

/** おまかせ編集の型 */
export const STYLES = {
  vlog: { n: 'Vlog日記', d: 'やわらかい色とゆったりしたつなぎ', g: 'lofi', look: ['clear', 0.8], beats: [4, 4, 8, 4], tr: ['fade'], every: 3, title: 'hand', kb: 0.08, i: 'camera' },
  hype: { n: 'ノリ重視', d: 'ビートに合わせて細かく切る', g: 'house', look: ['vivid', 0.8], beats: [2, 2, 1, 1, 2, 4], tr: ['whip', 'zoom', 'shakecut', 'glitcht', 'spin'], every: 1, title: 'poster', fx: ['pulse', 0.6], kb: 0.2, i: 'zap', sfx: 'whoosh' },
  cinema: { n: 'シネマ', d: '映画の色、黒帯、ゆっくり寄る', g: 'cinema', look: ['teal', 0.75], beats: [8, 8, 4, 8], tr: ['fade', 'black'], every: 1, title: 'title', fx: ['letter', 0.8], kb: 0.1, i: 'clapperboard' },
  travel: { n: '旅の記録', d: '夏フィルムの色と光漏れ', g: 'acoustic', look: ['summer', 0.85], beats: [4, 4, 2, 2, 4], tr: ['leakt', 'push', 'fade'], every: 2, title: 'mag', kb: 0.12, i: 'images' },
  product: { n: '商品紹介', d: '明るくすっきり、短くテンポよく', g: 'bright', look: ['clear', 0.7], beats: [4, 2, 2, 4], tr: ['cover', 'split'], every: 2, title: 'label', kb: 0.1, i: 'badge-check' },
  memory: { n: '思い出', d: '色あせたフィルムと静かな曲', g: 'chill', look: ['neg', 0.9], beats: [8, 4, 4, 8], tr: ['fade', 'burn'], every: 1, title: 'cinema', fx: ['film', 0.35], kb: 0.1, i: 'heart' },
  variety: { n: 'バラエティ', d: 'にぎやかな文字と効果音', g: 'pop', look: ['vivid', 0.5], beats: [4, 4, 2, 2], tr: ['burst', 'diag', 'circle', 'pushup'], every: 2, title: 'variety', kb: 0.15, i: 'megaphone', sfx: 'pop' },
  wa: { n: '和', d: '琴と太鼓、墨のにじみ', g: 'wa', look: ['matcha', 0.6], beats: [8, 4, 4], tr: ['ink', 'fade'], every: 1, title: 'brush', kb: 0.08, i: 'waves' },
  retro: { n: 'レトロ', d: 'ビデオテープと8ビット音楽', g: 'game', look: ['retro80', 0.9], beats: [4, 4, 2, 2], tr: ['pixel', 'film', 'glitcht'], every: 2, title: 'dot', fx: ['vhs', 0.55], kb: 0, i: 'smartphone' },
};
/** 今ある素材を、型に沿って1本に仕上げる */
export async function autoEdit(style = 'vlog', { title, length, seed = Date.now() % 9973, onStep = () => {} } = {}) {
  const T = STYLES[style] || STYLES.vlog, P = S.P, r = mulberry(seed);
  let src = mains().filter(isMedia); if (!src.length) { toast('先に動画や写真を追加してください'); return false; }
  // 同じ素材を切っただけのものは1つにまとめて考える
  const seen = new Set(); src = src.filter((c) => { const k = c.type === 'gen' ? c.id : c.asset; if (seen.has(k)) return false; seen.add(k); return true; });
  onStep('いい場面を選んでいます');
  const total = src.reduce((a, c) => a + (c.type === 'video' ? asset(c).dur : 4), 0), want = clamp(length || Math.min(total * 0.8, 12 + src.length * 3), 5, 90);
  onStep(`BGM「${GENRES[T.g].n}」を作っています`);
  const bgm = await bgmAsset(T.g, want + 2, 1 + Math.floor(r() * 9000)), beat = 60 / bgm.bpm;
  await sleep(0);
  const plan = []; let t = 0, i = 0;
  while (t < want - beat && i < 200) {
    const c = src[i % src.length], round_ = Math.floor(i / src.length); if (round_ > 3 && t > want * 0.6) break;
    let d = T.beats[i % T.beats.length] * beat; const a = asset(c); while (d < 0.55) d += beat; const on = (x) => frame(t + x) - t;
    if (c.type === 'video') { if (a.dur < d * 0.6 || (round_ && a.dur < d * (round_ + 1.2))) { i++; if (round_ > 2) break; continue; } d = Math.min(d, Math.floor(a.dur / beat) * beat || a.dur); } else if (round_) { i++; if (i > src.length * 4) break; continue; }
    const q = { ...clone(c), id: uid(c.type[0]), kf: {}, fx: [], look: { id: T.look[0], a: T.look[1] }, curve: null, speed: 1, rev: false, fit: 'cover', x: 0, y: 0, scale: 1, rot: 0, start: t, track: 'main' }; for (const k of ['trans', 'tin', 'anim', 'link', 'grp', 'cams', 'cam', 'crop', 'mask', 'masks']) delete q[k]; if (c.type === 'video') q.vol = soundOf(c).vol ?? 1; d = on(d);
    if (c.type === 'video') { q.len = d; const base = highlights(a, d); q.in = clamp(base + (round_ ? (round_ % 2 ? 1 : -1) * d * 1.3 * Math.ceil(round_ / 2) : 0), 0, Math.max(0, a.dur - d)); syncDur(q); } else q.dur = d;
    if (T.kb) kenBurns(q, i % 2 ? -1 : 1, T.kb);
    plan.push(q); t += q.dur; i++;
  }
  if (!plan.length) return false;
  if (plan.length === 1 && src.length === 1) { const a = asset(plan[0]); if (plan[0].type === 'video') { plan[0].len = Math.min(a.dur, want); syncDur(plan[0]); t = plan[0].dur; } }
  onStep('切り替えと色を付けています');
  const n = plan.length; edit(`おまかせ：${T.n}`, () => {
    const old = new Set(mains().map((c) => c.link).filter(Boolean)); P.clips = P.clips.filter((c) => c.track !== 'main' && !old.has(c.link) && c.role !== 'bgm' && !c.auto && c.role !== 'caption'); P.marks = []; P.io = null;
    plan.forEach((q) => P.clips.push(q)); splitAV(P); const had = P.clips.some((c) => c.type === 'text' && c.start < 3);
    plan.forEach((q, k) => { if (k < n - 1 && (k + 1) % T.every === 0) { const id = T.tr[Math.floor(r() * T.tr.length)]; q.trans = { id: id === 'burst' ? 'circle' : id, dur: round(Math.min(q.dur, plan[k + 1].dur, T.every === 1 && style !== 'hype' ? 1 : 0.5) * 0.7, 2) }; } });
    const D = plan.reduce((a, c) => a + c.dur, 0), m = clipFromAsset(bgm, { role: 'bgm', start: 0, vol: 0.8, duck: true, len: Math.min(bgm.dur, D), fo: Math.min(1.6, D / 4) }); syncDur(m); insert(m);
    if (T.fx) insert(mk('fx', { start: 0, dur: D, fx: [{ id: T.fx[0], a: T.fx[1] }], auto: 1 }));
    const tt = title ?? (P.name && !had && !/^無題/.test(P.name) ? P.name : ''); if (tt) { const x = textClip(tt, T.title, { start: Math.min(0.2, D / 8), dur: Math.min(3.2, D * 0.45) }); x.auto = 1; if (T.title === 'mag' && /[^\x00-\x7f]/.test(tt)) { x.text.font = 'Shippori Mincho B1'; x.text.size = 0.13; } insert(x); }
    if (T.sfx) plan.forEach((q, k) => { if (q.trans && k % 2 === 0) { const e = plan.slice(0, k + 1).reduce((a, c) => a + c.dur, 0); insert(clipFromAsset(sfxAsset(T.sfx), { role: 'sfx', start: Math.max(0, e - 0.18), vol: 0.45, auto: 1 })); } });
    S.sel = [];
  });
  emit('audio');
  return { n, dur: duration(), style: T.n };
}

// ---- 小さな操作 ----
export { splitHere, deleteSel } from './edits.js';
export const setCurve = (c, id) => setSpeed(c, 1, id ? SPEED_CURVES[id][1] : null);
export { setTransition, kindOf, trackKind, setKf, srcPos };
