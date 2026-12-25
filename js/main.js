// 起動、再生、読み込み、保存、モードの行き来。画面の並びは shell.js が受け持つ
import { $, $$, S, h, icon, clamp, clone, debounce, dialog, emit, inClaude, on, toast, mkCanvas } from './util.js';
import { H, Store, aTracks, lateAudio, asset, clipAt, clipFromAsset, duration, edit, get, hold, insert, isMedia, loops, mk, newProject, place, redo, resetHistory, seqs, select, selected, settle, syncDur, undo, upgrade } from './project.js';
import { Renderer, PreviewSource } from './render.js';
import { Stage, drawBox, drawOverlay, initStage, layout, setMode } from './stage.js';
import { Peek, fitZoom, initTimeline, reveal, setZoom, toView } from './timeline.js';
import { swapAsset } from './edits.js';
import { setR } from './panels.js';
import { importFiles, addAsset, audioCtx } from './media.js';
import { Clock, rebuildSynth, timelineBeats } from './audio.js';
import { addAssets, setRenderer } from './actions.js';
import { downloads, safeName, saveFile } from './export.js';
import { exportDialog } from './exportui.js';
import { flatten, frameToImage, hint, initImage, openImageDoc, renderLayers, renderOpts, setTool } from './image.js';
import { agentReady, ask, closeLog, isBusy, showTips, stopAgent, showHelp } from './agent.js';
import { adobePanel } from './adobe.js';
import { demoVideo } from './demo.js';
import { unzip, zip } from './zip.js';
import { cutWaiting } from './cut.js';
import { ensureFont } from './text.js';
import { App, bar, closePanel, docked, head, initShell, keys, mediaChanged, meter, onSelect, onTool, onVTool, openPanel, rail, refreshDocks, repanel, resPaint, reshape, sheetId, status, time, tools, wide } from './shell.js';
import * as Dock from './dock.js';
import { keyDialog } from './cmd.js';
import { Src, openSource, pauseSource } from './source.js';
import { autoCaption } from './scriptui.js';
import { Speech } from './speech.js';
import './fxctl.js';
import { bins } from './bin.js';
import { applyFx, setFxR } from './fxui.js';
import './soundui.js';
import { needPath, stabAt } from './analyze.js';
import { bindCompare, playPre, setMon, stopPre } from './monitor.js';
import { loadPref, setGfxR } from './graphics.js';
import { bake, camClip, camGrid, seqAsset, setCam } from './seq.js';

const app = $('#app');
let R, src, dirty = true, until = Infinity, beats = [], slow = 0, lastF = 0;

// ---- 1コマ描く ----
/** まんなかに w×hh で置く */
const place2 = (o, w, hh) => { const x = (o.w - w) / 2 / o.w, y = (o.h - hh) / 2 / o.h; return { m: [(2 * w) / o.w, 0, 0, 0, (2 * hh) / o.h, 0, -1 + 2 * x, -1 + 2 * y, 1], w, h: hh }; };
/** 拍の直後に1、次第に0へ。ビートに反応する効果が使う */
const beatAt = (t) => { if (!beats.length) return Math.exp(-((t * 2) % 1) * 4); let a = 0, b = beats.length; while (a < b) { const m = (a + b) >> 1; if (beats[m] <= t) a = m + 1; else b = m; } return a ? Math.exp(-(t - beats[a - 1]) * 7) : 0; };
/** 切り抜き中は、そのクリップの全体だけを見せる */
function cropView(P) { const c = get(Stage.data?.c?.id); if (!c) return P; return { ...P, bg: '#101010', tracks: [{ id: 'main', kind: 'main' }], clips: [{ ...c, track: 'main', crop: null, x: 0, y: 0, scale: 1, rot: 0, op: 1, fit: 'contain', kf: {}, pin: null, mask: null, maskImg: null, anim: null, radius: 0, border: 0, shadow: null, trans: null, flipH: false, flipV: false }] }; }
function frameAt(w, hh, opt = {}) { const P = Stage.mode === 'crop' && !opt.full ? cropView(S.P) : S.P, t = P.kind === 'image' ? 0 : Peek.t ?? S.t; return R.frame(P, t, src, w, hh, { beat: beatAt(t), ...opt }); }
function draw() {
  const P = S.P, t = Peek.t ?? S.t; if (R.eng.lost) return;
  const mc = S.mcview && P.kind !== 'image' && !S.simple && camClip(t); S.grid = mc ? camGrid(mc) : null;
  if (S.grid) { const G = S.grid, k = Math.min(R.cv.width / G.P.w, R.cv.height / G.P.h), w = Math.round(G.P.w * k), hh = Math.round(G.P.h * k); src.prime(G.P, t, S.playing); const a = R.frame(G.P, t, src, w, hh, {}), o = R.eng.rt(R.cv.width, R.cv.height); R.eng.clear(o, [0, 0, 0, 1]); R.eng.layer(o, a, place2(o, w, hh), {}); R.eng.free(a); R.boxes.clear(); R.present(o); G.w = w / R.cv.width; G.h = hh / R.cv.height; drawBox(); drawOverlay(); return; }
  if (S.playing && P.kind !== 'image' && !S.compare) { const f = playPre(t, src); if (f) { const o = R.eng.rt(R.cv.width, R.cv.height); R.eng.copy({ ...R.eng.upload(f.key, f.src, f.w, f.h, f.ver) }, o); src.pool.pauseAll(); R.present(o); drawBox(); return; } } else stopPre();
  if (P.kind !== 'image') src.prime(P, t, S.playing && Peek.t === null);
  const rt = frameAt(R.cv.width, R.cv.height, { boxes: true, bypass: S.bypass || (Stage.mode === 'pick' ? Stage.data?.bypass : null) });
  if (S.compare && P.kind !== 'image') { const b = R.frame(P, S.compare.t ?? t, src, R.cv.width, R.cv.height, { beat: beatAt(t), raw: S.compare.t === undefined }), o = R.eng.wipe(b, rt, S.compare.x, S.compare.v); R.eng.free(b, rt); R.present(o); drawOverlay(); } else R.present(rt);
  drawBox();
}
/** 今の画面を小さく描いて画素を読む */
function readFrame(w, hh, opt) { const rt = frameAt(w, hh, opt), px = R.eng.read(rt); R.eng.free(rt); dirty = true; return px; }
function setupRenderer() {
  R = new Renderer($('#cv')); src = new PreviewSource(1600);
  src.raw = (c) => { const a = asset(c); if (a?.kind === 'image') return a.cv; const it = src.pool.map.get(src.key(c)); return it?.ok && it.v.readyState >= 2 ? it.v : null; };
  R.probe = (long) => { const k = long / Math.max(S.P.w, S.P.h), w = Math.max(4, Math.round(S.P.w * k)), hh = Math.max(4, Math.round(S.P.h * k)); return { px: readFrame(w, hh, { full: true }), w, h: hh }; };
  R.sample = (u, v, bypass) => { const w = 480, hh = Math.max(4, Math.round((480 * S.P.h) / S.P.w)), px = readFrame(w, hh, { bypass }), x = Math.floor(u * (w - 1)), y = Math.floor(v * (hh - 1)); let r = 0, g = 0, b = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= hh) continue; const q = (Y * w + X) * 4; r += px[q]; g += px[q + 1]; b += px[q + 2]; n++; } return '#' + [r, g, b].map((z) => Math.round(z / n).toString(16).padStart(2, '0')).join(''); };
  let th = null, tk = '';
  R.lastThumb = () => { const c = selected() && isMedia(selected()) ? selected() : S.mode === 'video' ? clipAt(S.t) : null, k = [S.t.toFixed(2), c?.id, H.i, S.mode].join(); if (th && tk === k) return th; const w = 132, hh = clamp(Math.round((132 * S.P.h) / S.P.w), 74, 190), px = readFrame(w, hh, { bypass: c?.id }); th = mkCanvas(w, hh); th.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, hh), 0, 0); th._v = R._tv = (R._tv || 0) + 1; tk = k; return th; };
  setRenderer(R); setR(R); setFxR(R); R.stab = stabAt; setMon(R, App); setGfxR(R); App.beatAt = beatAt; initImage(R); window.__maki = { S, R, src, H, App };
  R.cv.addEventListener('webglcontextrestored', () => location.reload());
}
let acc_ = 0, nF = 0, tF = 0, rate = 1;
function loop(now) {
  requestAnimationFrame(loop);
  if (S.exporting || !S.P) return;
  const dt = lastF ? now - lastF : 16; lastF = now; const gap = 1000 / (S.P.fps || 60);
  if (S.playing) {
    acc_ += dt; if (acc_ < gap - 1.5) return; acc_ = Math.min(acc_ - gap, gap);
    const D = duration(), stop = Math.min(until, D); let t = Clock.now();
    if (t >= stop - 0.001) { if (S.loop && !back_) { const r = S.P.io, a = r && stop === r[1] ? r[0] : until < D ? from_ : 0; play(a, until); return; } t = stop >= D ? Math.max(0, D - 1 / S.P.fps) : stop; const k = back_; pause(); if (k !== null) { S.t = k; emit('time'); dirty = true; return; } }
    S.t = clamp(t, 0, D); dirty = true; emit('time');
    nF++; tF += dt * Math.max(1, Math.round(gap / dt)) || dt; if (now - (loop.t0 || now) > 500 || !loop.t0) { if (loop.t0) { rate = (nF * 1000) / (now - loop.t0); resPaint(rate); if (S.mode === 'video' && (S.res || 'auto') === 'auto') { slow = rate < Math.min(S.P.fps, 58) * 0.72 ? slow + 1 : Math.max(0, slow - 0.5); if (slow >= 2 && (S.quality || 1) > 0.35) { S.quality = (S.quality || 1) * 0.75; slow = 0; layout(); } } } loop.t0 = now; nF = 0; tF = 0; }
  } else { loop.t0 = 0; nF = 0; if (S.back) { S.t = Math.max(0, S.t - (Math.min(dt, 100) / 1000) * S.back); if (!S.t) S.back = 0; dirty = true; emit('time'); } }
  meter(); emit('meter');
  if (dirty) { dirty = false; try { draw(); } catch (e) { console.error('draw', e); } }
}

// ---- 再生 ----
let from_ = 0, back_ = null;
/** 再生。ret を渡すと、終わったあとその位置へ戻る */
async function play(from, to = Infinity, ret = null) {
  if (S.mode === 'image' || !S.P.clips.length || S.exporting) return;
  const D = duration(); S.back = 0; pauseSource(); if (from === undefined) from = S.t >= D - 0.06 ? 0 : S.t; Clock.rate = 1;
  until = to; back_ = ret; from_ = from; S.t = clamp(from, 0, D); await Clock.start(S.t); S.playing = true; S.touching = false; acc_ = 0; bar(); drawBox();
}
function pause() { S.back = 0; Clock.rate = 1; if (!S.playing) return; S.playing = false; until = Infinity; back_ = null; Clock.halt(); src.pool.pauseAll(); bar(); dirty = true; emit('time'); resPaint(); }
function seek(t) { pause(); S.t = clamp(t, 0, duration()); dirty = true; emit('time'); }
/** J・L：押すたびに速くなる */
async function shuttle(d) { if (d < 0) { const v = S.back ? Math.min(8, S.back * 2) : 1; pause(); S.back = v; return; } if (S.back) { pause(); return; } if (!S.playing) return play(); const r = Math.min(4, (Clock.rate || 1) * 2), t = S.t; Clock.halt(); await Clock.start(t, r); }
async function full() { const s = $('#stage'); try { if (document.fullscreenElement) await document.exitFullscreen(); else if (s.requestFullscreen) await s.requestFullscreen(); else throw 0; } catch { app.classList.toggle('cine'); layout(); } }

// ---- モードの切り替え ----
async function mode(m) {
  if (m === S.mode && S.P) return; pause(); closePanel(); closeLog(); if (S.mode === 'image' || !S.seqs?.includes(S.P)) S.docs[S.mode] = S.P; else S.docs.video = S.P; S.hist ||= {}; S.hist[S.mode] = { list: H.list, i: H.i };
  S.mode = m; app.dataset.mode = m; $$('#modes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === m)); S.sel = [];
  if (S.docs[m]) { S.P = S.docs[m]; const o = S.hist[m]; if (o) { H.list = o.list; H.i = o.i; } else resetHistory(); } else if (m === 'image') { S.P = newProject('image', 1080, 1350); S.docs.image = S.P; await sampleImage(); } else await openDemo();
  S.tool = 'move'; setMode('select'); S.view = { z: 1, x: 0, y: 0 };
  $('#ask-in').placeholder = (inClaude() ? 'AIに頼む：例' : '言葉で編集：例') + (m === 'image' ? '「背景を消して文字を入れて」' : '「テンポよく切って字幕も」');
  emit('doc'); reshape(); emit('change', { auto: true }); emit('select'); emit('opts'); hist(); named();
}
/** 画像モードを初めて開いたときの見本 */
async function sampleImage() {
  const { textClip } = await import('./actions.js'), P = S.P; P.name = '見本のポスター'; P.bg = '#0d1020';
  const g = mk('gen', { gen: 'mount', track: 'layers', dur: 1e6, name: '山並み', t0: 2 }), l = mk('adjust', { track: 'layers', dur: 1e6, name: '下を暗く', grade: { exposure: -0.3 }, mask: { type: 'linear', x: 0, y: 0.18, w: 0.6, h: 0.6, rot: 180, feather: 0.7, round: 0 } });
  const a = textClip('山が、\n呼んでいる。', 'title', { x: 0, y: -0.24 }); a.text.size = 0.115; const b = textClip('冬山ハイク入門　1月24日（日）', 'label', { x: 0, y: 0.4 }); b.text.size = 0.042; b.text.bg = null; b.text.color = '#ffffff';
  for (const c of [a, b]) Object.assign(c, { track: 'layers', start: 0, dur: 1e6 }); P.clips = [g, l, a, b]; resetHistory();
}
async function toImage() { toast('この画面を画像モードに送っています'); const a = await frameToImage(); await mode('image'); openImageDoc(a); toast('画像モードで開きました'); }
async function toVideo() { const a = await flatten(); await mode('video'); addAssets([a]); toast('動画のタイムラインに追加しました'); }
const pickOne = (accept, fn) => { const f = $('#file2'); f.value = ''; f.accept = accept; f.onchange = () => f.files[0] && fn(f.files[0]); f.click(); };
const replaceSel = (c) => pickOne('video/*,image/*', async (f) => { const [a] = await importFiles([f]); if (!a) return; edit('差し替え', () => { hold(); swapAsset(get(c.id), a); }); toast('差し替えました'); });

// ---- 読み込み ----
async function openFiles(files, fresh) {
  files = [...files]; if (!files.length) return;
  const pj = files.find((f) => /\.zip$/i.test(f.name)); if (pj) return loadProject(pj);
  toast(files.length > 1 ? `${files.length}個を読み込んでいます` : '読み込んでいます');
  if (S.mode === 'image') { const as = await importFiles(files.filter((f) => !/^(video|audio)/.test(f.type))); if (!as.length) return; if (!fresh && S.P.clips.length && !/^見本/.test(S.P.name)) edit('写真を重ねる', () => { for (const a of as) { const c = insert(mk('image', { asset: a.id, name: a.name })); S.sel = [c.id]; } }); else { openImageDoc(as[0]); if (as.length > 1) edit('写真を重ねる', () => as.slice(1).forEach((a) => insert(mk('image', { asset: a.id, name: a.name })))); } closePanel(); toast('開きました'); return; }
  const demo = S.P.demo && H.i <= 0, as = await importFiles(files); if (!as.length) return;
  if (demo && as.some((a) => a.kind !== 'audio')) { const v = as.find((a) => a.kind !== 'audio'), P = newProject('video', ...(v.w > v.h ? [1920, 1080] : v.w === v.h ? [1080, 1080] : [1080, 1920])); S.P = S.docs.video = P; S.seqs = [P]; S.t = 0; resetHistory(); emit('doc'); layout(); named(); }
  const list = as.sort((a, b) => (a.kind === 'audio') - (b.kind === 'audio')), c = addAssets(list); openSource(list[0].id); select(as.length === 1 && c ? c.id : []); closePanel(); fitZoom(); toast(as.length > 1 ? `${as.length}個を追加しました` : '追加しました');
}
async function openDemo() {
  const { P, bgm } = await demoVideo(); S.P = P; S.docs.video = P; S.seqs = [P]; S.openSeq = new Set(); S.pj = null; S.t = 1.75; resetHistory();
  bgm().then(({ a, len }) => { if (!S.assets.has(a.id)) return; const c = mk('audio', { asset: a.id, name: a.name, role: 'bgm', start: 0, in: 0, len, vol: 0.8, fo: 1, duck: true }), put = (q) => { if (q.clips.some((y) => y.role === 'bgm')) return; q.clips.push({ ...clone(c), track: aTracks(q)[1].id }); }; syncDur(c); if (!P.clips.some((x) => x.role === 'bgm') && P.demo) put(P); for (const x of H.list) { const q = JSON.parse(x.s); if (q.id === P.id && q.demo) { put(q); x.s = JSON.stringify(q); } } if (S.P === P) { emit('audio'); emit('change', { auto: true }); } }).catch((e) => console.warn(e));
}
const reopen = () => { for (const c of S.P.clips) { const a = asset(c); if (c.stab?.on && a?.kind === 'video' && !a.path) { needPath(a); break; } } emit('doc'); emit('change', { auto: true }); emit('select'); layout(); hist(); named(); };
async function restoreDoc(d) {
  const miss = []; for (const m of d.meta || []) { if (S.assets.has(m.id) || m.kind === 'seq') continue; try { if (m.synth) await rebuildSynth(m); else if (m.src) await addAsset({ id: m.id, kind: m.kind, name: m.name, src: m.src }); else { const s = await Store.loadAsset(m.id); if (!s) { miss.push(m.name); continue; } if (s.lut) S.assets.set(s.id, s); else await addAsset({ ...s, name: m.name || s.name }); } } catch (e) { console.warn(e); miss.push(m.name); } }
  if (miss.length) toast(`${miss.length}個の素材が見つかりませんでした`); return openDoc(d);
}
/** 保存した作品を開く。シーケンスが複数あるときは全部戻す */
function openDoc(d) { const P = upgrade(d.P); if (P.kind === 'image') return P; const l = (d.seqs || []).map((q) => (q.id === P.id ? P : upgrade(q))); S.seqs = l.length ? l : [P]; if (!S.seqs.includes(P)) S.seqs.unshift(P); S.openSeq = new Set(); S.hs = {}; S.pj = d.pj || { bins: [], at: {} }; S.docs.video = P; for (const q of S.seqs) if (q !== P) { seqAsset(q); } for (const q of S.seqs) if (q !== P) bake(q); return P; }
const docOf = () => (S.P.kind === 'image' ? { P: S.P } : { P: S.P, seqs: seqs(), pj: bins() }), idsOf = (d) => [...new Set((d.seqs || [d.P]).flatMap((P) => P.clips.flatMap((c) => [c.asset, c.maskImg, c.lut, c.cut?.asset, ...(c.cams || []).map((m) => m.asset)])).filter(Boolean).concat(S.P.kind === 'image' ? [] : [...S.assets.values()].filter((a) => ['video', 'image', 'audio'].includes(a.kind) && !a.hidden && !a.synth && (!a.demo || S.P.demo)).map((a) => a.id)))].filter((i) => S.assets.get(i) && S.assets.get(i).kind !== 'seq');
async function openSaved(kind) { const d = await Store.loadDoc(kind); if (!d) return false; const P = await restoreDoc(d); if (S.mode !== kind) await mode(kind); S.P = S.docs[kind] = P; S.sel = []; S.t = 0; resetHistory(); reopen(); return true; }
async function saveProject() {
  toast('プロジェクトをまとめています'); const P = S.P, d0 = docOf(), ids = idsOf(d0), files = [], meta = [];
  for (const id of ids) { const a = S.assets.get(id); if (!a) continue; const m = { id, kind: a.kind, name: a.name, src: a.src, synth: a.synth, asr: a.asr, lut: a.lut ? { n: a.lut.n, data: [...a.lut.data] } : undefined }; if (!a.src && !a.synth && !a.lut) { let b = a.blob; if (!b && a.cv) b = await new Promise((r) => a.cv.toBlob(r)); if (b) { m.file = 'media/' + id; m.type = b.type; files.push({ name: m.file, data: b }); } } meta.push(m); }
  const r = await saveFile(safeName(P.name) + '.zip', await zip([{ name: 'project.json', data: JSON.stringify({ app: 'maki', ...d0, meta }) }, ...files])); if (r === 'saved') toast('保存しました'); else if (r !== 'declined') toast(r);
}
async function loadProject(f) { try { const z = await unzip(f), d = JSON.parse(await z['project.json'].text()); if (d.app !== 'maki') throw 0; for (const m of d.meta) { if (S.assets.has(m.id)) continue; if (m.synth) await rebuildSynth(m); else if (m.src) await addAsset(m); else if (m.lut) S.assets.set(m.id, { ...m, lut: { n: m.lut.n, data: Uint8Array.from(m.lut.data) } }); else if (z[m.file]) { await addAsset({ id: m.id, kind: m.kind, name: m.name, asr: m.asr, blob: new Blob([z[m.file]], { type: m.type }) }); if (m.asr) Store.saveSpeech(m); } } const k = d.P.kind; if (S.mode !== k) await mode(k); S.P = S.docs[k] = openDoc(d); S.sel = []; S.t = 0; resetHistory(); closePanel(); reopen(); toast('プロジェクトを開きました'); } catch (e) { console.error(e); toast('Gorordのプロジェクトファイルではないようです'); } }

// ---- メニューから呼ぶもの ----
const named = () => { $('#pname').textContent = S.P.name; head(); if (docked()) for (const id of ['program', 'timeline']) Dock.refresh(id); };
async function rename() { const n = await dialog({ title: '作品の名前', input: S.P.name }); if (n) { edit('名前を変更', (P) => { P.name = n.slice(0, 60); }); named(); } }
async function newVideo() { if (H.i > 0 && !(await dialog({ title: '新しく始めますか？', body: '今の動画は「前回の続き」に残りません。残したいときは、先にプロジェクトを保存してください。', ok: '新しく始める' }))) return; S.P = S.docs.video = newProject('video'); S.seqs = [S.P]; S.openSeq = new Set(); S.pj = null; S.sel = []; S.t = 0; resetHistory(); reopen(); openPanel('media'); }
const IMG_KEYS = [['V', '移動'], ['M L W', '四角・なげなわ・自動選択'], ['B E', 'ブラシ・消しゴム'], ['J S', '不要物を消す・スタンプ'], ['O', '部分補正'], ['C T G', '切り抜き・文字・塗り'], ['[ ]', 'ブラシの大きさ'], ['X D', '色を入れ替え・初期化'], ['Space', '押す間は手のひら'], ['Ctrl+J', 'コピーしてレイヤーに'], ['Ctrl+D', '選択を解除'], ['Ctrl+Shift+I', '選択を反転'], ['Ctrl+M / U', 'カーブ・色別'], ['Ctrl+E', '1枚にまとめる'], ['Ctrl+0 / 1', '全体・実寸'], ['/', 'AIに頼む']];
const keysHelp = () => (S.mode === 'video' ? keyDialog() : dialog({ title: 'キーボード操作', cancel: null, body: h('div', { class: 'keys' }, ...IMG_KEYS.map(([k, t]) => h('div', {}, h('kbd', {}, k), t))) }));
const about = () => dialog({ title: 'Gorordについて', cancel: null, body: h('div', { style: 'font-size:14px;margin-bottom:14px' }, h('p', {}, '読み込んだ写真・動画・音は、この端末の中だけで処理します。話した言葉の聞き取りも端末の中で行います。' + (inClaude() ? 'AIに頼んだときは、編集内容、画面の縮小画像、聞き取った文章をClaudeに送ります（音は送りません）。Adobeの機能を使ったときだけ、つないだAdobeアカウントとやりとりします。' : 'このサイト版は、AIやAdobeとの接続を使わず、入れた素材をどこにも送りません。文字のフォントだけは、Google Fontsから受け取ります。')), h('p', {}, 'Gorordは独立したツールで、AdobeやCapCutが提供・公認するものではありません。'), h('p', {}, '使っているもの：Mediabunny（MPL-2.0。AACとMP3の変換にFFmpegとLAMEを含む）、TensorFlow.js（Apache-2.0）、MediaPipe Selfie Segmentation（Apache-2.0）、U²-Net-p（Apache-2.0）、whisper.cpp と Whisper（MIT）、gifenc（MIT）、Lucide（ISC）、Google Fonts の各書体（OFL）。'), h('p', {}, h('a', { href: 'vendor/licenses.txt', target: '_blank', rel: 'noopener' }, '利用条件の全文'))) });
async function resume() { if (!(await openSaved(S.mode))) toast('保存された作業はまだありません'); }
async function demo() { if (S.mode === 'image') { S.docs.image = null; S.P = newProject('image', 1080, 1350); S.docs.image = S.P; await sampleImage(); S.sel = []; reopen(); } else { await openDemo(); S.sel = []; reopen(); } }
/** スマホのロゴメニュー */
function menu() {
  const m = h('div', { class: 'menu', onclick: (e) => { if (e.target === m) m.remove(); } }), it = (i, t, f) => h('button', { onclick: () => { m.remove(); f(); } }, h('span', { class: 'icw', html: icon(i) }), t), img = S.mode === 'image';
  m.append(h('div', {}, it('plus', img ? '新しい画像' : '新しい動画', img ? () => import('./image.js').then((q) => q.newDialog()) : newVideo), it('folder-open', img ? '写真を開く' : '素材を読み込む', img ? App.openPhoto : () => $('#file').click()), it('pencil', '名前を変更', rename), h('hr'), it(img ? 'film' : 'image', img ? '動画のタイムラインに送る' : 'この画面を画像モードで編集', img ? toVideo : toImage), it('history', '前回の続きを開く', resume), h('hr'), it('save', 'プロジェクトを保存（.zip）', saveProject), it('upload', 'プロジェクトを開く', App.openProject), h('hr'), App.install ? it('download', 'アプリとして入れる', App.install) : '', img || wide.matches ? '' : it('smartphone', S.simple ? 'プロ配置にする' : 'かんたん表示にする', () => simple()), it('sun-moon', '画面を明るく・暗くする', () => import('./shell.js').then((q) => q.bright())), it('clapperboard', '見本をもう一度開く', demo), it('info', 'Gorordについて', about)));
  document.body.append(m);
}
const doUndo = () => { const l = undo(); if (l) toast(`元に戻しました：${l}`); emit('resize'); repanel(); }, doRedo = () => { const l = redo(); if (l) toast(`やり直しました：${l}`); emit('resize'); repanel(); };
function hist() { $('#b-undo').disabled = H.i <= 0; $('#b-redo').disabled = H.i >= H.list.length - 1; }
/** かんたん表示とプロ配置を切り替える */
function simple(v = !S.simple) { S.simple = v; S.magnet = v; try { localStorage.setItem('maki-simple', v ? '1' : ''); } catch { /* その場限り */ } reshape(); emit('doc'); emit('select'); requestAnimationFrame(toView); toast(v ? 'かんたん表示にしました。メニューから戻せます' : 'プロ配置にしました'); }
Object.assign(App, { play, pause, seek, full, shuttle, simple, undo: doUndo, redo: doRedo, newVideo, resume, saveProject, rename, keysHelp, about, demo, toImage, toVideo, replaceSel,  openProject: () => pickOne('.zip,application/zip', loadProject), openPhoto: () => pickOne('image/*,.heic', (f) => openFiles([f], true)), exportDialog: (type) => exportDialog({ type, R, src, beatAt, pause, toVideo, dirty: () => { dirty = true; } }) });

// ---- つなぎ込み ----
const save = debounce(() => { if (S.P && !(S.P.demo && H.i <= 0) && S.P.clips.length) Store.saveDoc(clone(docOf()), idsOf(docOf())); }, 1200), rePlay = debounce(() => { if (S.playing) play(S.t, until); }, 160);
function wire() {
  $('#b-undo').innerHTML = icon('undo-2'); $('#b-redo').innerHTML = icon('redo-2'); $('#ask-go').innerHTML = icon('arrow-up', 21); $('#ask-mic').innerHTML = icon('mic', 19); $('#tl-add').innerHTML = icon('plus', 20);
  $('#b-undo').onclick = doUndo; $('#b-redo').onclick = doRedo; $('#b-export').onclick = App.exportDialog; $('#b-menu').onclick = menu; $('#pname').onclick = rename; $('#tl-add').onclick = () => $('#file').click();
  $$('#modes button').forEach((b) => { b.onclick = () => mode(b.dataset.mode); });
  $('#file').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; openFiles(f); };
  $('#ask').onsubmit = (e) => { e.preventDefault(); if (isBusy()) return stopAgent(); const i = $('#ask-in'), t = i.value; i.value = ''; i.blur(); if (t.trim()) ask(t); else showTips(); };
  $('#ask-in').onfocus = () => { if (!$('#ask-in').value) showTips(); agentReady(); };
  addEventListener('keydown', keys); addEventListener('keyup', (e) => { if (e.key === ' ') S.space = false; });
  const isFile = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragover', (e) => { if (!isFile(e)) return; e.preventDefault(); document.body.classList.add('dropping'); }); addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); }); addEventListener('drop', (e) => { document.body.classList.remove('dropping'); if (e.dataTransfer?.files?.length) { e.preventDefault(); openFiles(e.dataTransfer.files); } });
  addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); openFiles(f); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('pointerdown', () => audioCtx().resume?.().catch(() => {}), { once: true });
  bindCompare(); wide.addEventListener('change', () => { reshape(); emit('doc'); }); $('#rail').addEventListener('contextmenu', (e) => e.preventDefault());

  for (const e of ['frame', 'font', 'live']) on(e, () => { dirty = true; });
  on('resize', () => { layout(); head(); }); on('repanel', repanel); on('panel', openPanel); on('closepanel', closePanel); on('adobe', adobePanel);
  on('source', (id) => { if (Src.id !== id) openSource(id); if (docked()) { openPanel('src'); Dock.refresh('src'); Src.focus = true; } else openPanel('src'); });
  on('pause', pause); on('play', (to) => play(S.t, to)); on('seek', seek); on('scrub', (t) => { if (S.playing || S.back) pause(); S.t = t; dirty = true; emit('time'); }); on('time', time);
  on('select', onSelect); on('history', () => { hist(); refreshDocks(); }); on('import', openFiles); on('stagetap', () => { if (S.mode === 'video' && !sheetId() && S.playing) pause(); });
  on('added', () => { if (!docked() && !wide.matches && sheetId() !== 'text') closePanel(); }); on('opts', () => { if (S.mode === 'image') { renderOpts($('#opts')); tools(); rail(); refreshDocks(); } });
  on('tldrop', ({ id, t, track: tr, over }) => { const a = S.assets.get(id); if (!a) return; if (loops(a)) return toast('このシーケンスは、自分の中には置けません'); const c = edit('素材を配置', () => { hold(); const q = place(clipFromAsset(a, a.kind === 'audio' && a.dur > 20 && !S.P.clips.some((x) => x.role === 'bgm') ? { role: 'bgm', duck: true, vol: 0.8 } : {}), over ? 'over' : 'insert', t, tr); S.sel = [q.id]; return q; }); if (c) select(c.id); });
  on('vtool', onVTool); on('tltool', onTool); on('reopen', reopen); on('pj', () => save()); on('path', (a) => Store.savePath(a)); on('proxied', () => { src.pool.clear(); dirty = true; }); on('playrange', ([a, b]) => { const t = S.t; play(a, b, t); });
  on('needthumb', (a) => { if (a.kind !== 'seq') return; const P = seqs().find((q) => q.id === a.seq); if (!P?.clips.length) return; import('./actions.js').then(async (m) => { const n = Math.max(1, Math.min(8, Math.ceil(a.dur / 2))), l = await m.grab(Array.from({ length: n }, (_, i) => ((i + 0.4) / n) * a.dur), 190, P).catch(() => null); if (!l) return; const w = l[0].w, hh = l[0].h, cv = mkCanvas(w * n, hh), g = cv.getContext('2d'); l.forEach((f, i) => g.putImageData(new ImageData(new Uint8ClampedArray(f.px.buffer), w, hh), i * w, 0)); a.thumbs = { cv, n, tw: w, th: hh, cols: n, step: a.dur / n, done: n }; emit('thumbs', a.id); }); });
  on('stagetext', ([u, v]) => import('./actions.js').then((m) => { m.addText('テキスト', 'outline', { start: S.t, x: u - 0.5, y: v - 0.5 }); import('./timeline.js').then((q) => q.setVTool('sel')); openPanel('textedit'); setTimeout(() => $('#txt-str')?.select(), 80); }));
  on('stagetap', () => { const G = S.grid; if (!G) return; });
  on('change', (d) => { dirty = true; src.refresh(S.P); beats = S.mode === 'video' ? timelineBeats() : []; time(); if (!d?.auto) save(); if (S.playing) rePlay(); if (d?.undo) layout(); if (S.mode === 'image') { renderLayers($('#layers'), null); renderOpts($('#opts')); refreshDocks(); } if ($('#pname').textContent !== S.P.name) named(); });
  const rebake = debounce(() => { for (const q of S.seqs || []) if (q !== S.P) bake(q); }, 400);
  on('audio', () => { rebake(); lateAudio(); beats = S.mode === 'video' ? timelineBeats() : []; if (S.playing) rePlay(); }); on('live', debounce(() => { if (S.playing) rePlay(); }, 120));
  $('#stage').addEventListener('pointerdown', (e) => { const G = S.grid; if (!G || S.mode !== 'video') return; e.stopImmediatePropagation(); const r = $('#view').getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - 0.5) / G.w + 0.5, y = ((e.clientY - r.top) / r.height - 0.5) / G.h + 0.5; if (x < 0 || y < 0 || x > 1 || y > 1) return; setCam(Math.floor(y * G.row) * G.col + Math.floor(x * G.col), S.playing); }, true);
  on('assets', debounce(mediaChanged, 200)); on('thumbs', debounce(mediaChanged, 700)); on('doc', () => { src.pool.clear(); src.refresh(S.P); layout(); head(); }); on('named', named);
  on('view', status); on('cut', () => { if (S.mode === 'video') hint(cutWaiting() ? '切り抜く相手を見つけています。初回は少しかかります' : ''); });
  on('autocaption', () => { openPanel('caption'); autoCaption(); }); on('speech', () => hint(Speech.busy && !$('.hearing') && !isBusy() ? Speech.step : ''));
  on('agentcmd', (k) => { if (k === 'top') { seek(0); play(); } else if (k === 'help') showHelp(); else if (k === 'tips') showTips(); else if (App[k]) App[k](); });
  on('agent', () => { $('#ask-go').innerHTML = icon(isBusy() ? 'circle-stop' : 'arrow-up', 21); $('#ask-go').setAttribute('aria-label', isBusy() ? '止める' : '送る'); });
}
async function mic() { const d = await window.claude?.use?.('dictation').catch(() => null); if (!d) return; const b = $('#ask-mic'), i = $('#ask-in'); b.hidden = false; let on_ = false, base = ''; b.onclick = () => { if (on_) { d.stop(); return; } base = i.value; d.start().catch(() => { b.hidden = true; }); }; d.onState?.(({ state }) => { on_ = state === 'listening'; b.setAttribute('aria-pressed', on_); }); d.onPartial?.(({ text }) => { i.value = base + text; }); d.onFinal?.(({ text }) => { base += text; i.value = base; }); }

/** パソコンのClaudeアプリで開いているときは、独立したアプリとして入れられる */
function appIcon() { const c = mkCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#19191b'; g.beginPath(); g.roundRect(8, 8, 240, 240, 54); g.fill(); g.strokeStyle = '#ff6040'; g.lineWidth = 20; g.lineCap = 'round'; g.translate(128, 122); g.scale(8.2, 8.2); g.lineWidth = 2.7; g.stroke(new Path2D('M-10 8.5h10a8.5 8.5 0 1 0-8.5-8.5')); g.stroke(new Path2D('M0-4.5a4.5 4.5 0 1 0 4.5 4.5')); return c.toDataURL('image/png'); }
async function desk() {
  const d = await window.claude?.use?.('desktop').catch(() => null); if (!d) return; d.app?.dock?.setIcon(appIcon()).catch(() => {});
  const st = await d.install?.state?.().catch(() => 'unavailable'); if (st === 'available') App.install = () => d.install.request().then((r) => { if (r === 'installed') { App.install = null; toast('アプリとして入れています'); } else if (r === 'failed') toast('入れられませんでした。もう一度お試しください'); }).catch(() => {}); else if (st === 'installed' && d.install.open) App.openApp = () => d.install.open().catch(() => {});
}
async function boot(resume_) {
  try { const u = localStorage.getItem('maki-ui'); if (u) document.documentElement.dataset.ui = u; if (localStorage.getItem('maki-simple') && !wide.matches) { S.simple = true; S.magnet = true; } } catch { /* 保存できない環境 */ }
  loadPref(); try { setupRenderer(); } catch (e) { console.error(e); $('#boot').textContent = 'このブラウザでは映像の描画機能（WebGL2）が使えません。ChromeかSafariの新しい版で開いてください。'; return; }
  initStage(R); wire(); await openDemo(); $('#boot').remove(); initTimeline(R); initShell();
  hist(); named(); reshape(); emit('change', { auto: true }); emit('select'); layout(); setZoom(wide.matches ? 84 : 56); fitZoom(); requestAnimationFrame(() => { toView(); reveal(); }); requestAnimationFrame(loop); emit('time');
  agentReady(); mic(); desk(); downloads(); if (!inClaude()) $('#ask-in').placeholder = '言葉で編集：例「テンポよく切って字幕も」'; if (!inClaude() && window.top === window) import('./site.js').then((m) => m.init({ App, openFiles, busy: () => S.exporting, mode: () => S.mode, dirty: () => H.i > 0 })).catch((e) => console.warn(e)); ensureFont('Noto Sans JP', 700, '字幕あア亜');
  window.claude?.hot?.snapshot?.(() => ({ resume: H.i > 0, mode: S.mode }));
  const saved = await Store.loadDoc('video'); if (saved?.P?.clips?.length) { if (resume_?.resume) await openSaved(resume_.mode || 'video'); else toast('前回の続きがあります', { label: '開く', fn: () => openSaved('video') }); }
  document.documentElement.dataset.ready = '1';
}
const start = (d) => { if (!d) try { const m = sessionStorage.getItem('maki-resume'); if (m) { sessionStorage.removeItem('maki-resume'); d = { resume: true, mode: m }; } } catch { /* 保存できない環境 */ } boot(d).catch((e) => { console.error('boot', e); const b = $('#boot'); if (b) b.textContent = '起動できませんでした。ページを開き直してください。'; }); };
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);
export { setTool };

export { applyFx, settle };
