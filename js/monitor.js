// プログラムモニター：目安の線、前後の比較、くり返し再生、先に描いておくプレビュー、なめらか補間、録音と録画
import { $, S, h, clamp, dialog, emit, mkCanvas, on, sleep, toast } from './util.js';
import { aTracks, asset, clipFromAsset, duration, edit, end, get, hold, lane, place, select, selected, track, trackName } from './project.js';
import { Stage, drawOverlay } from './stage.js';
import { exportVideo } from './export.js';
import { addAsset, blobOf, importFiles, loadMB, mkVideo, urlOf } from './media.js';
import { job } from './analyze.js';
import { cssv } from './util.js';

let R = null, App = null; export const setMon = (r, a) => { R = r; App = a; };
// ---- 目安の線 ----
const SNS = { tiktok: ['縦動画（TikTok・リール・ショート）', [[0, 0, 1, 0.11], [0, 0.79, 1, 0.21], [0.83, 0.42, 0.17, 0.37]]], yt: ['横動画（YouTube）', [[0, 0.88, 1, 0.12], [0.8, 0.03, 0.18, 0.1]]] };
Stage.extra = (g, w, hh) => {
  if (S.mode !== 'video' || S.exporting) return; const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }; g.lineWidth = 1;
  if (S.grid3) { g.strokeStyle = '#ffffff80'; for (const k of [1 / 3, 2 / 3]) { line(w * k, 0, w * k, hh); line(0, hh * k, w, hh * k); } }
  if (S.safe) { g.strokeStyle = '#ffffffb0'; for (const k of [0.05, 0.1]) g.strokeRect(w * k, hh * k, w * (1 - k * 2), hh * (1 - k * 2)); line(w / 2 - 9, hh / 2, w / 2 + 9, hh / 2); line(w / 2, hh / 2 - 9, w / 2, hh / 2 + 9); }
  if (S.sns) { g.fillStyle = '#ff604044'; g.strokeStyle = '#ff6040'; for (const [x, y, a, b] of SNS[S.P.h > S.P.w ? 'tiktok' : 'yt'][1]) { g.fillRect(x * w, y * hh, a * w, b * hh); g.strokeRect(x * w + 0.5, y * hh + 0.5, a * w - 1, b * hh - 1); } }
  for (const [k, l] of Object.entries(S.P.guides || {})) for (const v of l) { g.strokeStyle = '#4ad6ff'; if (k === 'x') line(v * w, 0, v * w, hh); else line(0, v * hh, w, v * hh); }
  if (S.compare) { const x = S.compare.x * w; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, hh / 2, 11, 0, 7); g.fill(); g.fillStyle = '#111'; g.font = '700 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('↔', x, hh / 2 + 0.5); g.textBaseline = 'top'; g.font = '700 11px "IBM Plex Sans JP",sans-serif'; for (const [t, tx, al] of [[S.compare.t === undefined ? '調整前' : '比べるコマ', 6, 'left'], [S.compare.t === undefined ? '調整後' : '今のコマ', w - 6, 'right']]) { g.textAlign = al; const m = g.measureText(t).width; g.fillStyle = '#000a'; g.fillRect(al === 'left' ? tx - 4 : tx - m - 4, 6, m + 8, 17); g.fillStyle = '#fff'; g.fillText(t, tx, 9); } }
  if (S.grid) { const G = S.grid, W = w * G.w, H = hh * G.h, ox = (w - W) / 2, oy = (hh - H) / 2, c = S.P.clips.find((x) => x.cams && S.t >= x.start - 1e-4 && S.t < end(x)); g.font = '700 12px "IBM Plex Sans JP",sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; for (let i = 0; i < G.n; i++) { const x = ox + ((i % G.col) * W) / G.col, y = oy + (Math.floor(i / G.col) * H) / G.row, a = W / G.col, b = H / G.row, on_ = c?.cam === i; g.strokeStyle = on_ ? '#ff6040' : '#ffffff40'; g.lineWidth = on_ ? 3 : 1; g.strokeRect(x + 2, y + 2, a - 4, b - 4); g.fillStyle = on_ ? '#ff6040' : '#000a'; g.fillRect(x + 5, y + 5, 20, 18); g.fillStyle = '#fff'; g.fillText(String(i + 1), x + 11, y + 8); } }
};
async function guides() { const G = S.P.guides || { x: [], y: [] }, x = h('input', { type: 'text', value: G.x.map((v) => Math.round(v * 100)).join(', '), 'aria-label': 'たての線' }), y = h('input', { type: 'text', value: G.y.map((v) => Math.round(v * 100)).join(', '), 'aria-label': 'よこの線' }), p = (s) => s.split(/[,、\s]+/).map(Number).filter((v) => v > 0 && v < 100).map((v) => v / 100); if (!(await dialog({ title: 'ガイドの線', ok: '決定', body: h('div', { class: 'form' }, h('p', { class: 'note' }, '画面の左上を0、右下を100とした位置を、カンマで区切って入れます。例：50 / 33, 67'), h('label', {}, 'たての線（左から）', x), h('label', {}, 'よこの線（上から）', y)) }))) return; edit('ガイド', (P) => { hold(); const a = p(x.value), b = p(y.value); P.guides = a.length || b.length ? { x: a, y: b } : undefined; }); drawOverlay(); }

// ---- 先に描いておくプレビュー ----
const keyOf = () => { const P = S.P, s = JSON.stringify([P.id, P.w, P.h, P.bg, P.fps, P.ti, P.tracks.map((t) => [t.id, t.hidden, t.solo]), P.clips.filter((c) => c.type !== 'audio')]); let k = 5381; for (let i = 0; i < s.length; i++) k = ((k * 33) ^ s.charCodeAt(i)) >>> 0; return s.length + ':' + k; };
let pres = [], cur = '', last = null; on('change', () => { cur = keyOf(); }); on('doc', () => { cur = keyOf(); });
/** その時刻に使える、描いておいた動画 */
export const preAt = (t) => pres.find((p) => p.key === cur && t >= p.a - 1e-3 && t < p.b - 0.02);
S.barsOf = () => { if (!S.P) return []; const l = pres.filter((p) => p.key === cur).map((p) => [p.a, p.b, 'ok']), F = S.P.ti || null; for (const c of S.P.clips) if (c.type !== 'audio' && !c.off && ((c.fx?.filter((f) => !f.off).length || 0) > 2 || (c.type === 'video' && (c.ti || F) === 'flow') || asset(c)?.kind === 'seq')) if (!l.some(([a, b, k]) => k === 'ok' && c.start >= a - 0.01 && end(c) <= b + 0.01)) l.unshift([c.start, end(c), 'warn']); return l; };
async function prerender() {
  if (!S.P.clips.length || S.exporting) return; emit('pause'); const r = S.P.io || [0, duration()], j = job('プレビューを描いています'); S.exporting = true;
  try { const ac = new AbortController(), v = await exportVideo(R, { short: Math.min(720, Math.min(S.P.w, S.P.h)), fps: S.P.fps, q: 'mid', from: r[0], to: r[1], mute: true, beat: App.beatAt }, (p, m) => { try { j.step(p, `プレビューを描いています　${m}`); } catch { ac.abort(); } }, ac.signal); cur = keyOf(); const a = { id: 'pre' + Date.now(), kind: 'video', blob: v.blob, dur: v.dur, w: v.w, h: v.h }; pres = pres.filter((p) => p.key === cur && (p.b <= r[0] || p.a >= r[1])).concat({ a: r[0], b: r[1], key: cur, asset: a }); toast('描き終わりました。緑の線の所はなめらかに再生できます'); } catch (e) { if (!e.cancelled) { console.error(e); toast('描けませんでした'); } } finally { S.exporting = false; j.end(); emit('resize'); emit('live'); }
}
/** 再生中に、描いておいた動画があればそれを使う */
export function playPre(t, src) { const p = preAt(t); if (!p) { if (last) { last.v.pause(); last = null; } return null; } const v = (p.v ||= mkVideo(urlOf(p.asset))), w = t - p.a; last = p; if (v.readyState < 2) { v.play().catch(() => {}); return null; } const d = v.currentTime - w; if (v.paused) { v.currentTime = w; v.play().catch(() => {}); } else if (Math.abs(d) > 0.2) v.currentTime = w + 0.03; else v.playbackRate = clamp(1 - d * 1.2, 0.8, 1.2); void src; p.n = (p.n || 0) + 1; return { key: 'pre', src: v, w: v.videoWidth, h: v.videoHeight, ver: -1 }; }
export const stopPre = () => { if (last) { last.v.pause(); last = null; } };

// ---- 60コマでなめらかに ----
function smooth() { const on_ = !(S.P.ti === 'flow' && S.P.fps >= 60); edit(on_ ? '60コマでなめらかに' : 'なめらか補間をやめる', (P) => { hold(); if (on_) { P.fps = Math.max(60, P.fps); P.ti = 'flow'; } else delete P.ti; }); emit('repanel'); emit('resize'); toast(on_ ? '全部60コマにしました。コマの足りない動画は、間のコマを作って補います（書き出しと「プレビューを描く」で反映）' : 'コマの補間をやめました'); }

// ---- 軽い動画（プロキシ） ----
export async function makeProxy(id) {
  const a = S.assets.get(id); if (!a || a.kind !== 'video') return; if (a.proxy) { a.useProxy = !a.useProxy; emit('proxied', a); toast(a.useProxy ? '軽い動画で編集します' : '元の動画で編集します'); return; } if (!window.VideoEncoder) return toast('この端末では作れません');
  const j = job('軽い動画を作っています'); let cv; try { const M = await loadMB(), long = 960, k = Math.min(1, long / Math.max(a.w, a.h)); if (k === 1) return toast('この動画はもう十分軽いので、そのまま使えます'); const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(await blobOf(a)) }), output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() }); cv = await M.Conversion.init({ input, output, video: { width: Math.round((a.w * k) / 2) * 2, height: Math.round((a.h * k) / 2) * 2, fit: 'fill', forceTranscode: true, quality: new M.Quality({ bitrate: 2600000 }), keyFrameInterval: 0.5 }, audio: { discard: true }, showWarnings: false }); if (!cv.isValid) throw new Error('この動画からは作れませんでした'); cv.onProgress = (p) => { try { j.step(p); } catch { cv.cancel(); } }; await cv.execute(); a.proxy = { blob: new Blob([output.target.buffer], { type: 'video/mp4' }) }; a.useProxy = true; emit('proxied', a); toast('軽い動画で編集します。書き出しには元の動画を使います'); } catch (e) { if (!j.stopped) { console.error(e); toast(e.message?.length < 50 ? e.message : '軽い動画を作れませんでした'); } } finally { j.end(); }
}
on('proxy', makeProxy);

// ---- 録音・録画 ----
const can = (k) => !!navigator.mediaDevices?.[k] && !window.claude?.use; let rec = null;
const mime = (v) => (v ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']).find((t) => MediaRecorder.isTypeSupported(t));
function recBar(title, stop) { const t = h('b', {}, title), b = h('div', { class: 'jobbar rec', role: 'status' }, h('div', { class: 'row' }, h('i', { class: 'dot' }), t, h('button', { class: 'btn sm pri', onclick: stop }, '止める'))); document.body.append(b); const t0 = performance.now(), iv = setInterval(() => { const s = (performance.now() - t0) / 1000; t.textContent = `${title}　${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; }, 250); return () => { clearInterval(iv); b.remove(); }; }
/** ナレーションを、再生しながらその場で録る */
async function voiceOver(id) {
  if (rec) return rec.stop(); if (!can('getUserMedia')) return toast('この画面ではマイクを使えません。GitHubのサイト版で使えます'); const tr = (id && track(id)) || aTracks().find((t) => !S.P.clips.some((c) => c.track === t.id && end(c) > S.t)) || aTracks().at(-1); let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } }); } catch { return toast('マイクの使用が許可されませんでした'); }
  const t0 = S.t, m = new MediaRecorder(st, { mimeType: mime(false), audioBitsPerSecond: 192000 }), ch = []; m.ondataavailable = (e) => e.data.size && ch.push(e.data); for (const n of [3, 2, 1]) { toast(`${n}`); await sleep(650); } const done = recBar(`${trackName(tr.id)} に録音中`, () => rec?.stop()); let end_; const fin = new Promise((r) => { end_ = r; }); m.onstop = end_; rec = { stop: () => { if (m.state !== 'inactive') m.stop(); emit('pause'); } }; m.start(250); if (S.P.clips.length && t0 < duration() - 0.1) App.play(t0); await fin; rec = null; done(); st.getTracks().forEach((k) => k.stop());
  const blob = new Blob(ch, { type: m.mimeType }); if (blob.size < 800) return toast('録音できませんでした'); const a = await addAsset({ kind: 'audio', name: `ナレーション ${new Date().toTimeString().slice(0, 5)}`, blob }).catch(() => null); if (!a) return toast('録音した音を読めませんでした'); const c = edit('ナレーションを録音', () => { hold(); const q = clipFromAsset(a, { st: 'voice' }); place(q, 'over', t0, tr.id); return q; }); select(c.id); App.seek(t0); toast('録音しました');
}
on('voiceover', voiceOver);
async function capture(kind) {
  if (rec) return rec.stop(); let st; try { st = kind === 'screen' ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: true }) : await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 }, facingMode: 'user' }, audio: true }); } catch { return toast(kind === 'screen' ? '画面の録画が許可されませんでした' : 'カメラの使用が許可されませんでした'); }
  const m = new MediaRecorder(st, { mimeType: mime(true), videoBitsPerSecond: 9e6 }), ch = []; m.ondataavailable = (e) => e.data.size && ch.push(e.data); let pv = null; if (kind !== 'screen') { pv = h('video', { class: 'campv', autoplay: true, muted: true, playsInline: true, srcObject: st }); document.body.append(pv); } const done = recBar(kind === 'screen' ? '画面を録画中' : 'カメラで撮影中', () => rec?.stop()); const fin = new Promise((r) => { m.onstop = r; }); rec = { stop: () => { if (m.state !== 'inactive') m.stop(); } }; st.getVideoTracks()[0].onended = () => rec?.stop(); m.start(500); await fin; rec = null; done(); pv?.remove(); st.getTracks().forEach((k) => k.stop());
  const type = m.mimeType, f = new File(ch, `${kind === 'screen' ? '画面収録' : '撮影'} ${new Date().toTimeString().slice(0, 5).replace(':', '-')}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type: type.split(';')[0] }), [a] = await importFiles([f]); if (a) { toast('プロジェクトに入れました'); emit('source', a.id); }
}
// ---- 比較の線をつかむ ----
export function bindCompare() { const st = $('#stage'); let d = false; st.addEventListener('pointerdown', (e) => { if (!S.compare) return; const r = $('#view').getBoundingClientRect(); if (Math.abs((e.clientX - r.left) / r.width - S.compare.x) * r.width > 26) return; d = true; e.stopImmediatePropagation(); st.setPointerCapture(e.pointerId); }, true); st.addEventListener('pointermove', (e) => { if (!d) return; const r = $('#view').getBoundingClientRect(); S.compare.x = clamp((e.clientX - r.left) / r.width, 0.02, 0.98); emit('frame'); }, true); for (const k of ['pointerup', 'pointercancel']) st.addEventListener(k, () => { d = false; }, true); }

on('commands', (C) => {
  const t = (k, f) => () => { S[k] = !S[k]; f?.(); drawOverlay(); emit('frame'); };
  C('mon.loop', 'くり返し再生', 'Ctrl+Alt+L', () => { S.loop = !S.loop; toast(`くり返し再生：${S.loop ? 'オン' : 'オフ'}`); }, { on: () => !!S.loop }); C('mon.safe', 'セーフマージン', '', t('safe'), { on: () => !!S.safe }); C('mon.grid', '3分割の線', '', t('grid3'), { on: () => !!S.grid3 }); C('mon.sns', 'SNSのボタンと重なる所', '', t('sns'), { on: () => !!S.sns }); C('mon.guide', 'ガイドの線…', '', guides);
  C('mon.compare', '調整の前と後を比べる', '', () => { S.compare = S.compare ? null : { x: 0.5 }; drawOverlay(); emit('frame'); }, { on: () => !!S.compare && S.compare.t === undefined }); C('mon.comparet', '今のコマを、別の時刻と比べる', '', () => { S.compare = S.compare ? null : { x: 0.5, t: S.t }; drawOverlay(); emit('frame'); if (S.compare) toast('再生位置を動かすと、この時刻のコマと並べて見られます'); }, { on: () => S.compare?.t !== undefined });
  C('mon.render', 'プレビューを描いておく（イン〜アウト）', 'Enter', prerender); C('mon.unrender', '描いたプレビューを消す', '', () => { pres = []; emit('live'); toast('消しました'); }); C('mon.smooth', '全部60コマでなめらかに', '', smooth, { on: () => S.P?.ti === 'flow' });
  if (can('getUserMedia')) { C('file.voice', 'ナレーションを録音', 'Shift+R', () => voiceOver()); C('file.cam', 'カメラで撮影', '', () => capture('cam')); } if (can('getDisplayMedia')) C('file.screen', '画面を録画', '', () => capture('screen'));
});
export { SNS, cssv, get, lane, mkCanvas, selected };
