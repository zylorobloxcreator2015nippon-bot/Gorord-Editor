// シーケンス：いくつも作って行き来する、入れ子にする、マルチカメラにする
import { S, h, clamp, clone, dialog, emit, on, round, toast, uid } from './util.js';
import { H, RATIOS, aTracks, asset, clearRange, clipFromAsset, duration, edit, end, frame, get, hold, isMedia, isVisual, lane, mk, newProject, partners, resetHistory, select, selected, seqP, seqs, soundOf, srcTime, track, vTracks, withLinks, sized } from './project.js';
import { lufs, renderMix } from './mix.js';
import { peaksOf } from './media.js';
import { bins } from './bin.js';
import { popMenu } from './cmd.js';

/** シーケンスを、ほかのシーケンスに置ける素材として登録する */
export function seqAsset(P) { const id = 'q_' + P.id; let a = S.assets.get(id); if (!a) { a = { id, kind: 'seq', seq: P.id, ver: 0 }; S.assets.set(id, a); } Object.assign(a, { name: P.name, w: P.w, h: P.h, dur: Math.max(1 / P.fps, duration(P)) }); return a; }
/** 中身が変わったシーケンスの音と見本を作り直す */
export async function bake(P) { const a = seqAsset(P), key = JSON.stringify([P.clips, P.tracks, P.mix, P.clips.map((c) => { const b = asset(c); return b ? [b.buffer ? 1 : 0, b.kind === 'seq' ? b.ver : 0] : 0; })]); if (a.key === key) return a; a.key = key; a.ver++; delete a.clean; const m = await renderMix(P).catch(() => null); a.buffer = m; a.peaks = m ? peaksOf(m) : null; a.noAudio = !m; emit('audio'); emit('thumbs', a.id); emit('needthumb', a); return a; }

/** 別のシーケンスを開く */
export function openSeq(id) {
  const P = seqs().find((q) => q.id === id); if (!P || P === S.P) return; emit('pause'); (S.hs ||= {})[S.P.id] = { list: H.list, i: H.i, t: S.t }; bake(S.P); const old = S.P; S.openSeq ||= new Set(); S.openSeq.add(old.id); S.openSeq.add(P.id);
  S.P = S.docs.video = P; S.sel = []; const o = S.hs[P.id]; S.t = Math.min(o?.t || 0, duration(P)); if (o) { H.list = o.list; H.i = o.i; } else resetHistory(); refit(P); emit('reopen');
}
/** 入れ子の元が変わったら、置いた側の長さを確かめる */
function refit(P) { for (const c of P.clips) { const q = seqP(asset(c)); if (q) { const a = seqAsset(q); if (c.in + c.len > a.dur) { c.in = Math.min(c.in, Math.max(0, a.dur - 0.05)); c.len = a.dur - c.in; c.dur = c.len / (c.speed || 1); } } } }
export function addSeq(o = {}) { const P = newProject('video', o.w || S.P?.w || 1080, o.h || S.P?.h || 1920); if (S.P) P.fps = o.fps || S.P.fps; P.name = o.name || `シーケンス ${seqs().length + 1}`; seqs().push(P); return P; }
export async function newSeq(o = {}) {
  const a = o.from && S.assets.get(o.from); if (a) { const P = addSeq({ w: a.w, h: a.h, name: a.name }); seqAsset(P); openSeq(P.id); edit('素材を配置', () => { const c = clipFromAsset(a); c.track = 'main'; c.start = 0; S.P.clips.push(c); }); toast('素材に合わせたシーケンスを作りました'); return P; }
  const s = await seqDialog({ title: '新しいシーケンス', ok: '作る', name: `シーケンス ${seqs().length + 1}`, w: S.P.w, h: S.P.h, fps: S.P.fps }); if (!s) return; const P = addSeq(s); seqAsset(P); openSeq(P.id); return P;
}
const FPS_ = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 120], SIZES_ = [...Object.entries(RATIOS).map(([k, [w, h2, d]]) => [w, h2, `${k}　${d}`]), [3840, 2160, '4K 横'], [2160, 3840, '4K 縦'], [2560, 1440, '2K 横'], [1280, 720, 'HD 横']];
/** シーケンスの設定 */
export async function seqDialog({ title, ok, name, w, h: hh, fps, bg }) {
  const n = h('input', { type: 'text', value: name, 'aria-label': '名前' }), W = h('input', { type: 'text', inputMode: 'numeric', value: w, 'aria-label': '幅' }), H2 = h('input', { type: 'text', inputMode: 'numeric', value: hh, 'aria-label': '高さ' }), P = h('select', { 'aria-label': '画面の大きさ', onchange: () => { const s = SIZES_[+P.value]; if (s) { W.value = s[0]; H2.value = s[1]; } } }, h('option', { value: '' }, '自分で決める'), SIZES_.map(([a, b, t], i) => h('option', { value: i, selected: a === w && b === hh }, t))), F = h('select', { 'aria-label': 'コマ数' }, FPS_.map((f) => h('option', { value: f, selected: Math.abs(f - fps) < 0.01 }, `${f}コマ/秒`)));
  const r = await dialog({ title, ok, body: h('div', { class: 'form' }, h('label', {}, '名前', n), h('label', {}, '画面の大きさ', P), h('div', { class: 'two' }, h('label', {}, '幅', W), h('label', {}, '高さ', H2)), h('label', {}, 'なめらかさ', F)) }); if (!r) return null; const e = (v, d) => clamp(Math.round((parseInt(v) || d) / 2) * 2, 64, 4096); return { name: n.value.trim() || name, w: e(W.value, w), h: e(H2.value, hh), fps: +F.value, bg };
}
export async function seqSettings() { const P = S.P, s = await seqDialog({ title: 'シーケンスの設定', ok: '決定', name: P.name, w: P.w, h: P.h, fps: P.fps }); if (!s) return; edit('シーケンスの設定', (Q) => { hold(); const w0 = Q.w, h0 = Q.h; Object.assign(Q, s); sized(Q, w0, h0); if (Q.bg === undefined) Q.bg = P.bg || '#000000'; }); emit('resize'); emit('named'); }

/** 選んだものを1つのシーケンスにまとめて、入れ子にする */
export function nest() {
  const ids = withLinks(S.sel), cs = ids.map((i) => get(i)).filter(Boolean); if (!cs.length) return toast('まとめるクリップを選んでください'); const P = S.P, t0 = Math.min(...cs.map((c) => c.start)), t1 = Math.max(...cs.map(end)), Q = addSeq({ name: `入れ子 ${seqs().length}` });
  const V = vTracks(P), A = aTracks(P), vis = cs.filter(isVisual), aud = cs.filter((c) => !isVisual(c)), lowV = Math.min(...vis.map((c) => V.findIndex((t) => t.id === c.track))), lowA = Math.min(...aud.map((c) => A.findIndex((t) => t.id === c.track)));
  const need = (k, n) => { const L = () => Q.tracks.filter((t) => (t.kind === 'audio') === (k === 'audio')); while (L().length <= n) { const t = { id: uid(k[0]), kind: k }; if (k === 'audio') Q.tracks.push(t); else Q.tracks.splice(L().length, 0, t); } return L()[n].id; };
  Q.clips = cs.map((c) => { const n = clone(c); n.start = round(c.start - t0, 4); n.track = isVisual(c) ? need('overlay', V.findIndex((t) => t.id === c.track) - lowV) : need('audio', A.findIndex((t) => t.id === c.track) - lowA); return n; });
  const a = seqAsset(Q); let made; edit('入れ子にする', (R) => { hold(); R.clips = R.clips.filter((c) => !ids.includes(c.id)); const v = mk('video', { asset: a.id, name: Q.name, in: 0, len: t1 - t0, dur: t1 - t0, vol: 0, start: t0, track: vis.length ? V[lowV].id : 'main', fit: 'contain' }); if (vis.length) { clearRange(R, v.track, v.start, end(v)); R.clips.push(v); made = v; } if (aud.length) { const x = mk('audio', { asset: a.id, name: Q.name, in: 0, len: t1 - t0, dur: t1 - t0, start: t0, track: A[lowA].id }); clearRange(R, x.track, x.start, end(x)); if (vis.length) v.link = x.link = uid('k'); R.clips.push(x); made ||= x; } });
  select(made.id); bake(Q); emit('pj'); toast('1つにまとめました。2回押すと中を開けます');
}

// ---- マルチカメラ ----
/** 音の波形を比べて、b が a より何秒遅れて始まっているかを求める */
export function audioOffset(a, b, max = 120) {
  const E = (p, k) => { const n = Math.floor(p.length / k), o = new Float32Array(n); let pr = 0, m = 0; for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < k; j++) v += p[i * k + j]; v = Math.log(1e-3 + v / k); o[i] = Math.max(0, v - pr) + 0.15 * v; pr = v; m += o[i]; } m /= n; for (let i = 0; i < n; i++) o[i] -= m; return o; }, score = (x, y, l) => { let s = 0, n = 0, ex = 0, ey = 0; for (let i = Math.max(0, l), e = Math.min(x.length, y.length + l); i < e; i++) { s += x[i] * y[i - l]; ex += x[i] ** 2; ey += y[i - l] ** 2; n++; } return n < 20 ? -1 : (s / Math.sqrt(ex * ey + 1e-9)) * Math.min(1, n / (Math.min(x.length, y.length) * 0.4)); };
  const A = E(a, 5), B = E(b, 5), M = Math.min(max * 20, Math.max(A.length, B.length)); let best = -2, bl = 0; for (let l = -M; l <= M; l++) { const s = score(A, B, l); if (s > best) { best = s; bl = l; } } const A1 = E(a, 1), B1 = E(b, 1); let b2 = -2, f = bl * 5; for (let l = bl * 5 - 8; l <= bl * 5 + 8; l++) { const s = score(A1, B1, l); if (s > b2) { b2 = s; f = l; } } return { off: f / 100, score: Math.max(best, b2) };
}
/** 選んだクリップを、音を手がかりに時間を合わせる */
export function syncByAudio() {
  const cs = [...new Set(S.sel.map((i) => soundOf(get(i))))].filter((c) => asset(c)?.peaks); if (cs.length < 2) return toast('音の入ったクリップを2つ以上選んでください'); const base = cs.reduce((a, c) => (c.dur > a.dur ? c : a)); let n = 0;
  edit('音で同期', () => { hold(); for (const x of cs) { if (x === base) continue; const c = get(x.id), { off, score } = audioOffset(asset(base).peaks, asset(c).peaks); if (score < 0.12) continue; const want = base.start + (off + c.in - base.in), d = want - c.start; for (const y of [c, ...partners(c)]) { y.start = Math.max(0, y.start + d); const L = y.track; y.track = null; const kind = y.type === 'audio' ? 'audio' : 'overlay'; const busy = S.P.clips.some((o) => o !== y && o.track === L && y.start < end(o) - 0.004 && end(y) > o.start + 0.004); y.track = busy ? lane(S.P, kind, y.start, y.dur, y.id) : L; } n++; } }); toast(n ? `${n}個のクリップを音で合わせました` : '似た音が見つかりませんでした');
}
/** 同時に撮った映像をまとめて、カメラを切り替えられる1本にする */
export async function makeMulti() {
  const vs = [...new Set(S.sel.map((i) => get(i)))].filter((c) => c?.type === 'video' && asset(c)?.kind === 'video'); if (vs.length < 2) return toast('同じ場面を撮った動画を、2つ以上選んでください'); const base = vs.reduce((a, c) => (c.dur > a.dur ? c : a)), pb = asset(base).peaks; let bad = 0;
  const cams = vs.map((c) => { const p = asset(c).peaks; let off = 0; if (c !== base) { const r = pb && p ? audioOffset(pb, p) : { score: 0 }; if (r.score > 0.12) off = -r.off; else { bad++; off = c.in - base.in - (c.start - base.start); } } return { asset: c.asset, name: c.name, off: round(off, 3) }; }); const k0 = vs.indexOf(base); // off：基準のカメラの時刻に足すと、そのカメラの時刻になる
  let made; edit('マルチカメラ', (P) => { hold(); const drop = new Set(vs.filter((c) => c !== base).flatMap((c) => [c.id, ...partners(c).map((x) => x.id)])); P.clips = P.clips.filter((c) => !drop.has(c.id)); const c = get(base.id); c.cams = cams; c.cam = k0; made = c; }); select(made.id); S.mcview = true; emit('frame'); toast(bad ? `${cams.length}台をまとめました。音で合わせられないものは、置いた位置で合わせています` : `${cams.length}台のカメラを音で合わせました。画面を押すと切り替わります`);
}
/** カメラを切り替える。再生中や cut のときは、その場で切ってから替える */
export function setCam(k, cut) {
  const c = S.P.clips.find((x) => x.cams && S.t >= x.start - 1e-4 && S.t < end(x)); if (!c || !c.cams[k]) return false; if (c.cam === k) return true;
  const go = (q) => { const d = q.cams[k].off - q.cams[q.cam || 0].off, a = S.assets.get(q.cams[k].asset); q.asset = q.cams[k].asset; q.name = q.cams[k].name; q.in = clamp(q.in + d, 0, Math.max(0, (a?.dur || 1e9) - 0.05)); q.len = Math.min(q.len, (a?.dur || 1e9) - q.in); q.dur = q.len / (q.speed || 1); q.cam = k; };
  edit(`カメラ${k + 1}`, () => { hold(); let q = get(c.id); if (cut && S.t > q.start + 0.05) { const b = splitV(q, S.t); if (b) q = b; } go(q); }); return true;
}
const splitV = (c, t) => { const u = t - c.start, b = clone(c); b.id = uid('v'); const p = srcTime(c, u) - c.in; b.in = c.in + p; b.len = c.len - p; b.start = frame(t); b.dur = b.len / (c.speed || 1); c.len = p; c.dur = p / (c.speed || 1); delete c.trans; delete b.link; S.P.clips.push(b); return b; };
export const camClip = (t = S.t) => S.P?.clips.find((x) => x.cams && t >= x.start - 1e-4 && t < end(x));
/** カメラを並べて見るための、仮の1コマの設計図 */
export function camGrid(c) { const n = c.cams.length, col = Math.ceil(Math.sqrt(n)), rw = Math.ceil(n / col), base = c.cams[c.cam || 0].off; return { P: { kind: 'video', id: 'grid', w: S.P.w * col, h: S.P.h * rw, fps: S.P.fps, bg: '#000000', tracks: c.cams.map((_, i) => ({ id: i ? 'g' + i : 'main', kind: i ? 'overlay' : 'main' })), clips: c.cams.map((m, i) => { const a = S.assets.get(m.asset); return { ...mk('video', { asset: m.asset, vol: 0, in: Math.max(0, c.in - base + m.off), len: Math.min(c.len, a?.dur || c.len), speed: c.speed || 1 }), id: `${c.id}cam${i}`, start: c.start, dur: c.dur, track: i ? 'g' + i : 'main', scale: 1 / Math.max(col, rw) * 0.985, x: ((i % col) + 0.5) / col - 0.5, y: (Math.floor(i / col) + 0.5) / rw - 0.5, fit: 'contain' }; }) }, col, row: rw, n }; }

on('openseq', openSeq); on('closeseq', (id) => { S.openSeq?.delete(id); emit('dockdraw'); }); on('newseq', newSeq); on('seqlist', ({ x, y }) => popMenu({ x, y, items: seqs().map((q) => [q.name, q === S.P ? '✓' : '', () => openSeq(q.id)]) }));
on('commands', (C) => {
  C('seq.set', 'シーケンスの設定…', '', seqSettings); C('seq.nest', '入れ子にする', '', nest, { i: 'layers-2' }); C('clip.sync', '音で時間を合わせる', '', syncByAudio); C('mc.make', 'マルチカメラにまとめる', '', makeMulti); C('mon.multi', 'マルチカメラの画面', 'Shift+0', () => { S.mcview = !S.mcview; if (S.mcview && !camClip()) toast('マルチカメラのクリップがある所で表示されます'); emit('frame'); }, { on: () => !!S.mcview });
  for (let i = 1; i <= 9; i++) { C('mc.' + i, `カメラ${i}に切り替え`, String(i), () => setCam(i - 1, S.playing), { when: () => !!camClip() }); C('mc.c' + i, `ここで切ってカメラ${i}`, `Ctrl+${i}`, () => setCam(i - 1, true), { when: () => !!camClip() }); }
});
export { bins, isMedia, lufs, selected, track };
