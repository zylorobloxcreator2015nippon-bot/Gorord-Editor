// AIエージェント：映像のコマとタイムラインの状態をClaudeに見せ、返ってきた操作を1つずつ実行する
import { $, S, h, ico, emit, inClaude, clamp, clone, num, round, toast, isColor, mkCanvas, canvasBlob, EASE_NAMES } from './util.js';
import { H, RATIOS, SPEED_CURVES, asset, commit, duration, edit, end, get, hold, insert, isMedia, isVisual, mains, mk, moveClips, partners, ratioName, remove, reorder, restore, select, setKf, setRatio, setSpeed, setTransition, soundOf, split, srcPos, syncDur, trackName, trim, sized, addTrack, vTracks } from './project.js';
import { cutScenes, hideFace, reframe, stabilize, trackIt } from './analyze.js';
import { TPL, addTemplate } from './graphics.js';
import { matchLoud, remix } from './soundui.js';
import { nest } from './seq.js';
import { EQS } from './mix.js';
import { newSec } from './grade2.js';
import { STYLES, addBgm, addCaptions, addFx, addGen, addSfx, addShape, addText, autoColor, autoEdit, cutSilence, freezeFrame, grab, kenBurns, matchColor, snapToBeats, textClip } from './actions.js';
import { GENRES, SFX, VOICE, timelineBeats, detectBeats } from './audio.js';
import { FX, GEN, TRANS } from './shaders.js';
import { LOOKS } from './color.js';
import { BLENDS } from './gl.js';
import { ANIM_IN, ANIM_LOOP, ANIM_OUT, SHAPES, TEXT_PRESETS, ensureFont, plain, textImage } from './text.js';
import { GRADE_KEYS, applyTextStyle, layScript } from './panels.js';
import { Act, layerName } from './image.js';
import { resetCut } from './cut.js';
import { command, local } from './phrases.js';
import { Speech, cutAt, cutFillers, cutWords, fillers, follow, hear, heard, keepWords, lines, needHear, toCaptions, voiceClips } from './speech.js';

let sample = null, ready = null, ctl = null, turns = [], alias = new Map(), log, busy = false;
export const agentReady = () => (ready ||= (async () => { if (!window.claude?.use) return null; const s = await window.claude.use('sample').catch(() => null); sample = s; emit('agent'); return s; })());
export const isBusy = () => busy;
export const aiReady = () => !!sample;

// ---- 状態を短くまとめる ----
const short = (v) => round(v, 2);
function state() {
  const P = S.P, img = P.kind === 'image'; alias = new Map(); let n = 0;
  const list = img ? P.clips : [...P.clips].filter((c) => !(c.type === 'audio' && c.link && partners(c).some((x) => x.type === 'video' && Math.abs(x.start - c.start) < 0.05 && Math.abs(x.dur - c.dur) < 0.1))).sort((a, b) => a.start - b.start), rows = [];
  for (const c of list) {
    const id = (img ? 'L' : 'c') + ++n; alias.set(id, c.id); const a = asset(c), o = { id };
    if (!img) { o.track = trackName(c.track); o.start = short(c.start); o.dur = short(c.dur); } else if (c.hidden) o.hidden = true;
    o.type = c.role === 'caption' ? 'caption' : c.role || c.type;
    if (c.type === 'text') o.text = plain(c.text.str); else if (c.type === 'gfx') { o.template = c.tpl || c.name; o.lines = c.items.filter((q) => q.text).map((q) => plain(q.text.str)); } else if (c.type === 'shape') o.shape = c.shape.id; else if (c.type === 'gen') o.name = GEN[c.gen]?.[0]; else o.name = (img ? layerName(c) : c.name || '').slice(0, 30);
    if (c.type === 'video') { o.source = `${short(c.in)}-${short(c.in + c.len)}/${short(a?.dur || 0)}秒`; if (a?.peaks) o.voice = true; if (c.stab?.on) o.stabilized = true; }
    const au = soundOf(c); if (c.speed && c.speed !== 1) o.speed = c.speed; if (au.vol !== undefined && au.vol !== 1 && !(au === c && c.type === 'video' && a?.noAudio)) o.vol = short(au.vol); if (au.afx && Object.keys(au.afx).length) o.sound = Object.keys(au.afx);
    if (c.look) o.look = c.look.id; if (Object.keys(c.grade || {}).length) o.color = c.grade; if (c.fx?.length) o.fx = c.fx.map((f) => f.id); if (c.trans) o.transition = c.trans.id; if (c.cut?.on) o.cutout = c.cut.mode;
    if (isVisual(c) && (c.x || c.y || c.scale !== 1)) { o.x = short(c.x); o.y = short(c.y); o.scale = short(c.scale); }
    rows.push(o);
  }
  const s = { mode: P.kind, name: P.name, canvas: `${P.w}x${P.h}`, ratio: ratioName(), selected: S.sel.map((i) => [...alias].find((x) => x[1] === i)?.[0]).filter(Boolean) };
  if (!img) { s.fps = P.fps; if (P.ti) s.smooth = P.ti; if (P.marks?.length) s.markers = P.marks.slice(0, 40).map((m) => [short(m.t), m.n || '']); s.duration = short(duration()); s.playhead = short(S.t); const b = P.clips.find((c) => c.role === 'bgm'); if (b && asset(b)?.buffer) { detectBeats(asset(b)); s.bpm = asset(b).bpm || asset(b).bpm2; s.beat0 = short(timelineBeats()[0] || 0); } }
  return `${JSON.stringify(s)}\n${img ? 'layers（下から順）' : 'clips'}:\n${rows.slice(0, 80).map((r) => JSON.stringify(r)).join('\n')}${img ? '' : talk()}`;
}
/** 話した内容を行ごとに。行の番号は、切ったり直したりするときの指し先になる */
let said = new Map();
function talk() {
  if (!heard()) { said = new Map(); return voiceClips().length ? '\n話した内容: まだ聞き取っていません' : ''; }
  const l = lines(), f = fillers().length; said = new Map(l.map((x) => [x.id, x]));
  return `${f ? `\n言いよどみ（えっと、など）: ${f}か所` : ''}\n話した内容（音声認識の結果。漢字の誤変換や聞き間違いがあります）:\n${l.slice(0, 500).map((x) => `${x.id} [${x.s.toFixed(1)}-${x.e.toFixed(1)}] ${x.text}`).join('\n')}`;
}
/** Claudeに見せるコマの一覧表 */
async function sheet() {
  const P = S.P, img = P.kind === 'image', D = duration();
  let ts = [0];
  if (!img) { const m = mains(); ts = m.length && m.length <= 9 ? m.flatMap((c) => (m.length <= 4 && c.dur > 2 ? [c.start + c.dur * 0.25, c.start + c.dur * 0.75] : [c.start + c.dur / 2])) : Array.from({ length: 9 }, (_, i) => ((i + 0.5) / 9) * D); ts = ts.filter((t) => t < D).slice(0, 9); if (!ts.length) return null; }
  const fr = await grab(ts, img ? 900 : 360), w = fr[0].w, hh = fr[0].h, cols = img ? 1 : fr.length <= 3 ? fr.length : w > hh ? 3 : Math.min(5, fr.length), pad = 22, cv = mkCanvas(cols * (w + 6), Math.ceil(fr.length / cols) * (hh + pad + 4)), g = cv.getContext('2d');
  g.fillStyle = '#222'; g.fillRect(0, 0, cv.width, cv.height); g.font = '700 14px sans-serif'; g.textBaseline = 'middle';
  fr.forEach((f, i) => { const x = (i % cols) * (w + 6), y = Math.floor(i / cols) * (hh + pad + 4), t = mkCanvas(w, hh); const im = new ImageData(new Uint8ClampedArray(f.px.buffer), w, hh); t.getContext('2d').putImageData(im, 0, 0); g.drawImage(t, x, y + pad); g.fillStyle = '#fff'; g.fillText(img ? `画像全体 ${P.w}x${P.h}` : `${f.t.toFixed(1)}秒 ${[...alias].find(([, id]) => { const c = get(id); return c?.track === 'main' && f.t >= c.start && f.t < end(c); })?.[0] || ''}`, x + 4, y + pad / 2); });
  return canvasBlob(cv, 'image/jpeg', 0.82);
}

const L = (o, k = 0) => Object.entries(o).map(([i, v]) => `${i}(${Array.isArray(v) ? v[k] : v.n || v})`).join(' ');
const GUIDE_V = () => `使える操作（clip は一覧の id。"all" はメイン（V1）全部。track は V1 がいちばん下の映像、V2、V3…と上に重なり、A1、A2…は音。動画に付いた音は動画の id で扱う。時刻は秒、x,y は中央が0で端が±0.5、下が＋）:
{"op":"split","clip","at"} 切る／{"op":"trim","clip","from","to"} クリップ内の from〜to 秒だけ残す／{"op":"delete","clips":[]}／{"op":"order","clips":[]} メインの並び順／{"op":"move","clip","start"} メイン以外を移動／{"op":"duration","clip","sec"} 写真・文字などの長さ
{"op":"speed","clip","rate":0.1〜10} または "curve":${L(SPEED_CURVES)}／{"op":"reverse","clip"}／{"op":"freeze","clip","at","sec"} 静止／{"op":"silence","clip":"all"} 話していない間を詰める／{"op":"beat","every":2} 切れ目を曲の拍に合わせる
{"op":"volume","clip","v":0〜2,"fadeIn","fadeOut"}／{"op":"fade","in":true,"out":true,"sec":1} 作品の始まりと終わりを、黒（"white":true で白）と音でフェード／{"op":"voice","clip","type":${L(VOICE)}}／{"op":"music","genre":${L(GENRES)},"volume":0.7}／{"op":"sfx","id":${L(SFX)},"at"}
{"op":"transition","after":clip|"all","id":${L(TRANS)},"dur":0.6}／{"op":"zoom","clip","dir":"in|out","amount":0.15} ゆっくり寄る・引く／{"op":"keys","clip","prop":"x|y|scale|rot|op","points":[[クリップ内の秒,値],…]}
{"op":"captions","items":[[開始,終了,"文"],…],"preset"} 字幕一式（前の字幕は入れ替え）／{"op":"script","text":"改行区切り"} 台本を声の区間に自動で割り付け
{"op":"subtitle","fix":{"t3":"正しい文"},"preset"} 話した内容の全行をそのまま字幕に（時刻は自動）。fix には、文脈から誤変換や聞き間違いを直した行だけを書く。英語などに訳す字幕は全行を fix に書く
{"op":"cut","lines":["t4","t5"]} その行の所を切って詰める／{"op":"cut","from","to"} タイムラインの秒で切って詰める／{"op":"keep","lines":[…]} その行の所だけ残す／{"op":"filler"} 「えっと」などの言いよどみを切る
{"op":"template","id":${L(TPL)},"lines":["1つ目の文字","2つ目の文字"],"start","dur"} 図形と文字を組み合わせたテロップ／{"op":"marker","at","name"} 名前を付けるとチャプターになる
{"op":"smooth","clip"} 足りないコマを作って60コマでなめらかに（clip なしで全体）／{"op":"fps","value":24〜120}／{"op":"stabilize","clip"} 手ぶれ補正／{"op":"scenes","clip","mode":"cut|mark"} 場面の切れ目で切る／{"op":"track","clip":文字などのid} 下の動画に映った物に付いて動かす（先に place で物の上へ置く）／{"op":"hideface","clip"} 映っている人の顔を探してモザイクでかくす。動きに付いていく（clip を "all" にすると全部）
{"op":"denoise","clip","noise":0〜1,"echo":0〜1} 雑音・響きを取る／{"op":"eq","clip","preset":${L(EQS, 0)}}／{"op":"loudness"} 声の大きさをそろえる／{"op":"remix","sec"} BGMを自然につないで指定の長さに（省くと動画の長さ）／{"op":"nest","clips":[]} 1つにまとめる
{"op":"ratio","value":"${Object.keys(RATIOS).join('|')}"}／{"op":"reframe","value":"9:16"} 比率を変えて主役が真ん中に来るように全部を動かす／{"op":"fill"} 全クリップを画面いっぱいに／{"op":"backdrop","value":"blur" か "#rrggbb"} 余白／{"op":"auto","style":${L(STYLES)},"title","length"} 素材から1本を自動で仕上げる（大きな作り直し向き）`;
const GUIDE_I = () => `使える操作（clip はレイヤーの id。x,y は中央が0で端が±0.5、下が＋）:
{"op":"removebg","clip"} 背景を透明に／{"op":"blurbg","clip","amount":0〜1}／{"op":"adjust","set":{色の項目},"area":{"shape":"circle|rect|linear","x","y","w","h","feather":0.3}} その範囲だけ補正（area なしで全体）
{"op":"erase","x","y","w","h"} その楕円の中の物を消して周りの模様で埋める（x,y,w,h は画像全体に対する割合。x,y は中央が0）／{"op":"front","clip"}／{"op":"back","clip"}／{"op":"delete","clips":[]}／{"op":"canvas","w","h"}／{"op":"ratio","value"}／{"op":"backdrop","value":"none" か "#rrggbb"}`;
const COMMON = () => `{"op":"color","clip","set":{${GRADE_KEYS.join(',')}: それぞれ-1〜1（sharp,fade,skin,blur は0〜1。vig は周辺の明るさで、マイナスが暗い）}}／{"op":"pick","clip","hue":0〜360,"width":5〜180,"set":{"exp","con","sat","temp","tint","hue": それぞれ-1〜1}} その色の所だけを直す（例：空は210、肌は20、葉は100）／{"op":"look","clip","id":${L(LOOKS)},"amount":0.8}／{"op":"autocolor","clip"}
{"op":"effect","id":${L(FX)},"amount":0〜1,"clip" または "start","dur"}
{"op":"text","text","preset":${L(TEXT_PRESETS)},"start","dur","x","y","size":0.04〜0.25,"color":"#rrggbb","in":${L(ANIM_IN)},"out","loop":${L(ANIM_LOOP)}}（*強調* で一部の色を変えられる。改行は\\n）／{"op":"edittext","clip","text","preset","color","size"}
{"op":"shape","id":${L(SHAPES)},"x","y","scale","rot","start","dur"}／{"op":"background","id":${L(GEN)},"dur"}
{"op":"place","clip","x","y","scale","rot","opacity"}／{"op":"cutout","clip","mode":"remove|blur|color|bw|dim|off","color"} 人物や主役の切り抜き／{"op":"chroma","clip","color":"#1fbf3a"}／{"op":"mask","clip","type":"circle|rect|linear|heart|star","x","y","w","h","feather"}／{"op":"blend","clip","mode":${L(BLENDS)}}／{"op":"crop","clip","l","t","r","b"}（0〜1の割合で切り落とす）
{"op":"name","text"} 作品名／{"op":"look_again"} 編集後の画面を見てから続きを決めたいとき、最後に1回だけ`;
const RULES = (img) => `あなたは動画・画像編集ソフト「Gorord」の編集エージェントです。利用者の頼みを、下の操作の組み合わせで実際に編集して実現します。
返事は1行に1つのJSONだけを書きます。説明文やコードブロックは書きません。
1行目: {"say":"これから何をするか、一言"}
続き: 操作の行を必要なだけ。上から順に実行されます。split すると後ろ側に新しい id「元の id + b」（例 c1b）が付きます。
最後: {"done":"何をどう変えたか、短く具体的に","next":["続けて頼めそうなこと",…最大3つ、各16字以内]}
頼みがあいまいで結果が大きく変わるときだけ、操作を書かずに {"ask":"質問","options":["…","…"]} を1行だけ返します。それ以外は妥当に判断して進めます。
頼まれた範囲だけを変えます。映像に写っていないことを字幕や文字で事実として書きません。人の名前や身元を推測しません。できないことを頼まれたら、done に正直に書き、近い方法を挙げます。話した内容が一覧にあるとき、字幕は captions ではなく subtitle で付け、話を削る・縮める・見どころを選ぶ頼みは行番号の cut や keep で行い、話の意味が途中で切れないように選びます。
編集の勘どころ: 最初の2秒で引きつける。文字は1枚13〜16字で読み切れる長さ。効果とトランジションは控えめに、意味のある所だけ。色は肌が不自然にならない範囲で。縦動画の字幕は y 0.25〜0.32、画面の端や下15%は避ける。
${img ? GUIDE_I() : GUIDE_V()}
${COMMON()}`;

// ---- 操作の実行 ----
const C = (id) => { const c = get(alias.get(String(id)) || String(id)); if (!c) throw new Error('対象のクリップが見つかりませんでした'); return c; };
const many = (v) => { if (v === 'all' || v === undefined || v === null) return S.P.kind === 'image' ? S.P.clips.filter(isMedia) : mains(); return (Array.isArray(v) ? v : [v]).map(C); };
const keysOf = (l) => { const k = [l ?? []].flat().flatMap((x) => { const m = /^t?(\d+)\s*[-–〜~]\s*t?(\d+)$/.exec(String(x)); return m ? Array.from({ length: Math.max(0, m[2] - m[1] + 1) }, (_, i) => 't' + (+m[1] + i)) : [String(x)]; }).flatMap((x) => said.get(x)?.ks || []); if (!k.length) throw new Error('その行が見つかりませんでした'); return k; };
/** 音の相手。動画なら、つながった音声クリップ */
const sounds = (v) => [...new Set((v === 'all' || v === undefined ? S.P.clips.filter((c) => (c.type === 'audio' && !['bgm', 'sfx'].includes(c.role)) || (c.type === 'video' && !c.link && asset(c)?.peaks)) : many(v)).map((c) => soundOf(c)))].filter((c) => c.type === 'audio' || c.type === 'video');
const nm = (c) => (c.type === 'gfx' ? `テロップ「${c.name}」` : c.type === 'text' ? `「${plain(c.text.str).slice(0, 10)}」` : S.P.kind === 'image' ? layerName(c) : c.track === 'main' ? `${mains().indexOf(c) + 1}番目のクリップ` : c.name || 'クリップ');
const n01 = (v, d, a = 0, b = 1) => clamp(num(v, d), a, b);
export const OPS = {
  split(o) { const c = C(o.clip), at = num(o.at, S.t), b = edit('分割', () => split(c.id, at)); if (!b) throw new Error('その位置では分割できません'); alias.set(o.clip + 'b', b.id); return `${at.toFixed(1)}秒で分割`; },
  trim(o) { const c = C(o.clip), d = c.dur, f = n01(o.from, 0, 0, d - 0.1), t = n01(o.to, d, f + 0.1, d); edit('長さを調整', () => { if (t < d) trim(c, 'r', c.start + t); if (f > 0) trim(c, 'l', c.start + f); }); return `${nm(C(o.clip))}を${(t - f).toFixed(1)}秒に`; },
  delete(o) { const cs = many(o.clips ?? o.clip); edit('削除', () => remove(cs.map((c) => c.id))); return `${cs.length}個を削除`; },
  order(o) { const ids = (o.clips || []).map((x) => C(x)).filter((c) => c.track === 'main'); edit('並べ替え', () => ids.forEach((c, i) => reorder(c.id, i))); return '並び順を変更'; },
  move(o) { const c = C(o.clip); if (c.track === 'main') throw new Error('メインは order で並べます'); edit('移動', () => { hold(); moveClips([c.id, ...partners(c).map((x) => x.id)], num(o.start) - c.start); }); return `${nm(c)}を${num(o.start).toFixed(1)}秒へ`; },
  duration(o) { const c = C(o.clip), s = n01(o.sec, 3, 0.1, 600); edit('長さ', () => { if (c.type === 'video' || c.type === 'audio') trim(c, 'r', c.start + s); else c.dur = s; }); return `${nm(c)}を${s.toFixed(1)}秒に`; },
  speed(o) { const cs = many(o.clip); if (o.curve && SPEED_CURVES[o.curve]) { edit('速度の変化', () => cs.filter((c) => c.type === 'video').forEach((c) => setSpeed(c, 1, SPEED_CURVES[o.curve][1]))); return `速度を「${SPEED_CURVES[o.curve][0]}」に`; } const r = n01(o.rate, 1, 0.1, 10); edit('速度', () => cs.forEach((c) => setSpeed(c, r))); return `${cs.length > 1 ? '全体' : nm(cs[0])}を${r}倍速に`; },
  reverse(o) { const c = C(o.clip); if (c.type !== 'video') throw new Error('動画だけ逆再生できます'); edit('逆再生', () => { const v = o.on === undefined ? !c.rev : !!o.on; for (const x of [c, ...partners(c)]) x.rev = v; }); return `${nm(c)}を逆再生に`; },
  async freeze(o) { const c = C(o.clip); emit('seek', num(o.at, c.start + c.dur / 2)); await freezeFrame(c.id, n01(o.sec, 1.5, 0.2, 20)); return '静止フレームを挿入'; },
  silence(o) { const r = cutSilence(many(o.clip).map((c) => c.id)); if (r.cut < 0.2) throw new Error('詰められる無音がありません'); return `無音を${r.cut.toFixed(1)}秒ぶんカット`; },
  beat(o) { const n = snapToBeats(n01(o.every, 2, 1, 16)); if (!n) throw new Error('音楽がないので拍に合わせられません'); return `${n}か所を拍に合わせた`; },
  volume(o) { const cs = sounds(o.clip); edit('音量', () => cs.forEach((c) => { if (o.v !== undefined) c.vol = n01(o.v, 1, 0, 2); if (o.fadeIn !== undefined) c.fi = n01(o.fadeIn, 0, 0, c.dur); if (o.fadeOut !== undefined) c.fo = n01(o.fadeOut, 0, 0, c.dur); })); return o.v === 0 ? '消音' : '音量を調整'; },
  voice(o) { const cs = sounds(o.clip); edit('声の加工', () => cs.forEach((c) => { c.voice = o.type === 'none' ? undefined : VOICE[o.type] ? o.type : undefined; })); return `声を「${VOICE[o.type] || 'なし'}」に`; },
  async music(o) { const g = GENRES[o.genre] ? o.genre : 'pop'; await addBgm(g, { vol: n01(o.volume, 0.7) }); emit('audio'); return `BGM「${GENRES[g].n}」を作曲して追加`; },
  sfx(o) { if (!SFX[o.id]) throw new Error('その効果音はありません'); addSfx(o.id, num(o.at, S.t)); return `効果音「${SFX[o.id][0]}」を${num(o.at, S.t).toFixed(1)}秒に`; },
  transition(o) { if (!TRANS[o.id] && o.id !== 'none') throw new Error('その切り替えはありません'); const m = mains(), cs = o.after === 'all' ? m.slice(0, -1) : [C(o.after)]; let n = 0; edit('切り替え', () => cs.forEach((c) => { if (setTransition(c, o.id, num(o.dur, 0.6))) n++; })); if (!n) throw new Error('つなぎ目がありません'); return o.id === 'none' ? '切り替えを外した' : `切り替え「${TRANS[o.id][0]}」を${n}か所`; },
  zoom(o) { const cs = many(o.clip).filter(isVisual); edit('ゆっくりズーム', () => cs.forEach((c) => kenBurns(c, o.dir === 'out' ? -1 : 1, n01(o.amount, 0.15, 0.02, 2)))); return `${cs.length > 1 ? cs.length + 'クリップ' : nm(cs[0])}に${o.dir === 'out' ? '引く' : '寄る'}動き`; },
  keys(o) { const c = C(o.clip), k = ['x', 'y', 'scale', 'rot', 'op'].includes(o.prop) ? o.prop : 'scale'; edit('キーフレーム', () => { c.kf[k] = []; for (const [t, v] of o.points || []) setKf(c, k, clamp(num(t), 0, c.dur), num(v)); }); return `${nm(c)}に動きを設定`; },
  captions(o) { const l = (o.items || []).map((x) => (Array.isArray(x) ? { s: num(x[0]), e: num(x[1]), text: String(x[2] || '') } : { s: num(x.s ?? x.start), e: num(x.e ?? x.end), text: String(x.text || '') })).filter((x) => x.text); if (!l.length) throw new Error('字幕の中身がありません'); addCaptions(l, TEXT_PRESETS[o.preset] ? o.preset : 'caption'); return `字幕を${l.length}枚追加`; },
  script(o) { return `台本から字幕を${layScript(String(o.text || ''), TEXT_PRESETS[o.preset] ? o.preset : 'caption')}枚割り付け`; },
  subtitle(o) { const n = toCaptions({ preset: TEXT_PRESETS[o.preset] ? o.preset : 'caption', fix: o.fix && typeof o.fix === 'object' ? o.fix : {}, list: said.size ? follow([...said.values()]) : undefined }); if (!n) throw new Error('字幕にできる言葉がありません'); return `話した内容を${n}枚の字幕に`; },
  cut(o) { if (o.lines) { const d = cutWords(keysOf(o.lines), 'いらない話を切る'); if (d < 0.05) throw new Error('切れる所がありませんでした'); return `${[o.lines].flat().length}か所の話、${d.toFixed(1)}秒ぶんを切って詰めた`; } const a = num(o.from, -1), b = num(o.to, -1); if (a < 0 || b - a < 0.05) throw new Error('切る範囲が読み取れませんでした'); const d = cutAt([[a, b]], '範囲を切る'); return `${a.toFixed(1)}〜${b.toFixed(1)}秒を切って詰めた`; },
  keep(o) { const d = keepWords(keysOf(o.lines), '話を選んで残す'); if (d < 0.05) throw new Error('残す所を見つけられませんでした'); return `選んだ話だけを残し、${duration().toFixed(1)}秒に`; },
  filler() { const r = cutFillers(); if (!r.n) throw new Error('言いよどみは見つかりませんでした'); return `言いよどみを${r.n}か所、${r.cut.toFixed(1)}秒ぶんカット`; },
  ratio(o) { let ok; edit('比率', () => { ok = setRatio(o.value); }); if (!ok) throw new Error('その比率はありません'); emit('resize'); return `画面を${o.value}に`; },
  fill() { edit('画面いっぱいに', () => mains().filter(isMedia).forEach((c) => { c.fit = 'cover'; c.scale = 1; c.x = c.y = 0; })); return '全クリップを画面いっぱいに'; },
  backdrop(o) { const v = o.value; if (!(v === 'blur' || v === 'none' || isColor(v))) throw new Error('色の指定が読み取れません'); edit('背景', (P) => { P.bg = v; }); emit('resize'); return v === 'blur' ? '余白をぼかし背景に' : v === 'none' ? '背景を透明に' : '背景の色を変更'; },
  async auto(o) { const r = await autoEdit(STYLES[o.style] ? o.style : 'vlog', { title: o.title, length: num(o.length, 0) || undefined }); if (!r) throw new Error('素材がありません'); return `「${r.style}」で${r.n}カット、${r.dur.toFixed(1)}秒に仕上げ`; },
  color(o) { const cs = many(o.clip).filter((c) => isMedia(c) || c.type === 'adjust'), ks = Object.entries(o.set || {}).filter(([k]) => GRADE_KEYS.includes(k)); if (!cs.length || !ks.length) throw new Error('色を変える対象がありません'); edit('色の調整', () => cs.forEach((c) => { for (const [k, v] of ks) { const x = clamp(num(v), ['sharp', 'fade', 'skin', 'blur'].includes(k) ? 0 : -1, 1); if (x) c.grade[k] = x; else delete c.grade[k]; } })); return `色を調整（${cs.length > 1 ? cs.length + 'クリップ' : nm(cs[0])}）`; },
  look(o) { const cs = many(o.clip).filter(isMedia); if (o.id && o.id !== 'none' && !LOOKS[o.id]) throw new Error('そのフィルターはありません'); edit('フィルター', () => cs.forEach((c) => { if (!o.id || o.id === 'none') delete c.look; else c.look = { id: o.id, a: n01(o.amount, 0.8) }; })); return LOOKS[o.id] ? `フィルター「${LOOKS[o.id][0]}」` : 'フィルターを外した'; },
  async autocolor(o) { const n = await autoColor(many(o.clip).map((c) => c.id)); if (!n) throw new Error('補正できる映像がありません'); return `${n}枚を自動補正`; },
  async matchcolor(o) { const n = await matchColor(many(o.clip).map((c) => c.id), C(o.ref).id); return `${n}枚の色を合わせた`; },
  effect(o) { if (!FX[o.id]) throw new Error('その効果はありません'); if (S.P.kind === 'image' && !o.clip) { Act.fxLayer(o.id); const c = S.P.clips.find((x) => x.id === S.sel[0]); if (c?.fx?.[0] && o.amount !== undefined) edit('効果の強さ', () => { c.fx[0].a = n01(o.amount, 0.7); }); } else addFx(o.id, { clip: o.clip && o.clip !== 'all' ? C(o.clip) : undefined, start: o.clip === 'all' ? 0 : num(o.start, S.t), dur: o.clip === 'all' ? duration() : num(o.dur, 3), a: o.amount === undefined ? undefined : n01(o.amount, 0.7) }); return `効果「${FX[o.id][0]}」`; },
  text(o) { const st = { start: num(o.start, S.P.kind === 'image' ? 0 : S.t), dur: n01(o.dur, 3, 0.2, 600), x: n01(o.x, 0, -0.7, 0.7), y: n01(o.y, 0, -0.7, 0.7) }; if (o.size) st.size = n01(o.size, 0.085, 0.02, 0.5); if (isColor(o.color)) st.color = o.color; if (ANIM_IN[o.in]) st.in = o.in; if (ANIM_OUT[o.out]) st.out = o.out; if (ANIM_LOOP[o.loop]) st.loop = o.loop; addText(String(o.text || ''), TEXT_PRESETS[o.preset] ? o.preset : 'outline', st); return `文字「${plain(o.text).slice(0, 12)}」を追加`; },
  edittext(o) { const c = C(o.clip); if (c.type === 'gfx') { const l = Array.isArray(o.lines) ? o.lines : [o.text]; edit('文字を直す', () => { c.items.filter((q) => q.text).forEach((q, i) => { if (l[i] !== undefined) q.text.str = String(l[i]); }); }); return 'テロップの文字を直した'; } if (c.type !== 'text') throw new Error('文字ではありません'); if (TEXT_PRESETS[o.preset]) applyTextStyle(c, o.preset); edit('文字を直す', () => { const q = get(c.id); if (o.text !== undefined) q.text.str = String(o.text); if (isColor(o.color)) { q.text.color = o.color; q.text.grad = null; } if (o.size) q.text.size = n01(o.size, 0.085, 0.02, 0.5); }); return `文字を「${plain(get(c.id).text.str).slice(0, 12)}」に`; },
  shape(o) { if (!SHAPES[o.id]) throw new Error('その図形はありません'); addShape(o.id, { start: num(o.start, S.P.kind === 'image' ? 0 : S.t), dur: n01(o.dur, 3, 0.2, 600), x: n01(o.x, 0, -0.7, 0.7), y: n01(o.y, 0, -0.7, 0.7), scale: n01(o.scale, 1, 0.05, 10), rot: num(o.rot) }); return `図形「${SHAPES[o.id][0]}」を追加`; },
  background(o) { if (!GEN[o.id]) throw new Error('その背景はありません'); const c = addGen(o.id, n01(o.dur, 4, 0.3, 120)); if (S.P.kind === 'image') edit('背景を奥へ', (P) => { P.clips.unshift(P.clips.splice(P.clips.findIndex((x) => x.id === c.id), 1)[0]); }); return `背景「${GEN[o.id][0]}」を追加`; },
  place(o) { const c = C(o.clip); edit('配置', () => { for (const [k, q, a, b] of [['x', 'x', -1.5, 1.5], ['y', 'y', -1.5, 1.5], ['scale', 'scale', 0.02, 20], ['rot', 'rot', -720, 720], ['opacity', 'op', 0, 1]]) if (o[k] !== undefined) { c[q] = clamp(num(o[k], c[q]), a, b); if (c.kf) delete c.kf[q]; } }); return `${nm(c)}の位置を調整`; },
  cutout(o) { const cs = many(o.clip).filter((c) => isMedia(c) && asset(c)); if (!cs.length) throw new Error('切り抜ける映像がありません'); edit('AI切り抜き', () => cs.forEach((c) => { resetCut(c); if (o.mode === 'off') { if (c.cut) c.cut.on = false; } else c.cut = { soft: 0.3, grow: 0, ...c.cut, on: true, mode: ['remove', 'blur', 'color', 'bw', 'dim', 'invert'].includes(o.mode) ? o.mode : 'remove', ...(isColor(o.color) ? { color: o.color } : {}) }; })); return { remove: '背景を消した', blur: '背景をぼかした', color: '背景を単色に', bw: '背景を白黒に', dim: '背景を暗く', off: '切り抜きを解除' }[o.mode] || '切り抜き'; },
  chroma(o) { const c = C(o.clip); edit('クロマキー', () => { c.key = { on: true, sim: 0.18, smooth: 0.08, spill: 0.15, color: isColor(o.color) ? o.color : '#1fbf3a' }; }); return '単色の背景を透明に'; },
  mask(o) { const c = C(o.clip); edit('マスク', () => { c.mask = { type: ['circle', 'rect', 'linear', 'mirror', 'heart', 'star'].includes(o.type) ? o.type : 'circle', x: num(o.x), y: num(o.y), w: n01(o.w, 0.6, 0.02, 4), h: n01(o.h, 0.6, 0.02, 4), rot: 0, feather: n01(o.feather, 0.1), round: 0, inv: !!o.inv }; }); return `${nm(c)}にマスク`; },
  blend(o) { const c = C(o.clip); if (!BLENDS[o.mode]) throw new Error('その描画モードはありません'); edit('描画モード', () => { c.blend = o.mode; }); return `描画モード「${BLENDS[o.mode]}」`; },
  crop(o) { const c = C(o.clip); edit('切り抜き', () => { c.crop = { l: n01(o.l, 0, 0, 0.9), t: n01(o.t, 0, 0, 0.9), r: n01(o.r, 0, 0, 0.9), b: n01(o.b, 0, 0, 0.9) }; if (c.crop.l + c.crop.r > 0.95 || c.crop.t + c.crop.b > 0.95) delete c.crop; }); return `${nm(c)}を切り抜き`; },
  name(o) { edit('作品名', (P) => { P.name = String(o.text || '').slice(0, 40) || P.name; }); emit('named'); return `作品名を「${S.P.name}」に`; },
  template(o) { const id = TPL[o.id] ? o.id : Object.keys(TPL).find((k) => TPL[k][0] === o.id); if (!id) throw new Error('そのテロップの型はありません'); addTemplate(id, { start: num(o.start, S.t), dur: o.dur ? n01(o.dur, 4, 0.5, 600) : 0, lines: Array.isArray(o.lines) ? o.lines : o.text ? [o.text] : undefined }); return `テロップ「${TPL[id][0]}」を追加`; },
  direction(o) { const cs = S.sel.map((i) => get(i)).filter((c) => c?.type === 'text'), l = cs.length ? cs : S.P.clips.filter((c) => c.type === 'text' && c.role !== 'caption' && S.t >= c.start && S.t < end(c)); if (!l.length) throw new Error('文字を選んでから頼んでください'); edit('書く方向', () => { hold(); for (const c of l) c.text.vert = !!o.vert; }); return o.vert ? '縦書きに' : '横書きに'; },
  nospeech() { throw new Error('話し声の入った動画がまだありません'); },
  cannot(o) { throw new Error(o.why || 'できませんでした'); },
  stills(o) { const cs = mains().filter((c) => c.type === 'image' || c.type === 'gen'), v = n01(o.sec, 3, 0.1, 600); if (!cs.length) throw new Error('写真のクリップがありません'); edit('写真の長さ', () => cs.forEach((c) => { c.dur = v; })); return `写真${cs.length}枚を${v}秒ずつに`; },
  vol(o) { const bg = S.P.clips.filter((c) => c.role === 'bgm'), l = o.who === 'bgm' ? bg : o.who === 'voice' ? sounds('all') : [...new Set([...sounds('all'), ...bg])]; if (!l.length) throw new Error(o.who === 'bgm' ? 'BGMがまだありません' : '音の入ったクリップがありません'); edit('音量', () => { hold(); for (const c of l) c.vol = clamp(round((c.vol ?? 1) * num(o.k, 1), 3), 0, 3); }); return `${{ bgm: 'BGM', voice: '声' }[o.who] || '音'}を${o.k < 1 ? '小さく' : '大きく'}`; },
  fade(o) {
    if (!mains().length) throw new Error('クリップがありません'); const d = n01(o.sec, 1, 0.1, 5), D = duration(), name = (k) => `フェード${k === 'in' ? 'イン' : 'アウト'}`;
    edit('フェード', (P) => {
      hold(); for (const k of ['in', 'out']) { if (!o[k]) continue; P.clips = P.clips.filter((c) => !(c.type === 'gen' && c.name === name(k))); // いちばん上に、だんだん変わる黒を重ねる。文字や効果も一緒に消える
        const c = mk('gen', { gen: 'solid', gp: { c1: o.white ? '#ffffff' : '#000000' }, name: name(k), start: k === 'in' ? 0 : Math.max(0, D - d), dur: Math.min(d, D), fit: 'cover' }), a = k === 'in' ? 1 : 0; c.kf = { op: [{ t: 0, v: a, e: 'lin' }, { t: c.dur, v: 1 - a, e: 'lin' }] }; const top = vTracks(P).pop(); c.track = P.clips.some((x) => x.track === top.id && x.start < c.start + c.dur && end(x) > c.start) || top.kind === 'main' ? Object.assign(addTrack('overlay'), { auto: 1 }).id : top.id; P.clips.push(c); }
      for (const c of P.clips) if (c.type === 'audio') { if (o.in && c.start < 0.1) c.fi = Math.min(d, c.dur); if (o.out && end(c) > D - 0.1) c.fo = Math.min(d, c.dur); }
    }); return o.in && o.out ? '最初と最後をフェード' : o.in ? 'だんだん現れる始まりに' : 'だんだん消える終わりに';
  },
  flip(o) { const cs = many(o.clip).filter(isVisual); if (!cs.length) throw new Error('クリップがありません'); edit(o.axis === 'v' ? '上下反転' : '左右反転', () => { hold(); for (const c of cs) { const k = o.axis === 'v' ? 'flipV' : 'flipH'; c[k] = !c[k]; } }); return `${nm(cs[0])}を${o.axis === 'v' ? '上下' : '左右'}に反転`; },
  style(o) { const cs = many(o.ids ?? o.clip).filter((c) => c.type === 'text' || c.type === 'gfx'); if (!cs.length) throw new Error('文字がありません'); if (TEXT_PRESETS[o.preset]) cs.forEach((c) => c.type === 'text' && applyTextStyle(c, o.preset)); edit('文字の見た目', () => { hold(); for (const c of cs) { const q = get(c.id); for (const x of q.items ? q.items.filter((i) => i.text) : [q]) { if (o.k) x.text.size = clamp(round(x.text.size * o.k, 4), 0.012, 0.6); if (isColor(o.color)) { x.text.color = o.color; x.text.grad = null; } if (o.font) { [x.text.font, x.text.w] = o.font; ensureFont(o.font[0], o.font[1], plain(x.text.str)); } x.anim ||= {}; if (ANIM_LOOP[o.loop]) x.anim.loop = { id: o.loop }; if (ANIM_IN[o.in]) x.anim.in = { id: o.in, dur: 0.5 }; } for (const k of ['x', 'y']) if (o[k] !== undefined) { q[k] = clamp(num(o[k]), -0.7, 0.7); if (q.kf) delete q.kf[k]; } if (q.text && (o.y !== undefined || o.k > 1)) { const e = textImage({ ...q, id: 'fit.' + q.id }, S.P.w, S.P.h, 0, true), m = Math.max(0, 0.48 - e.bh / S.P.h / 2); q.y = clamp(q.y || 0, -m, m); } } }); return `${cs.length > 1 ? `${cs.length}枚の文字` : nm(get(cs[0].id))}${o.k ? (o.k > 1 ? 'を大きく' : 'を小さく') : o.preset ? `を「${TEXT_PRESETS[o.preset]?.[0]}」の見た目に` : o.color ? 'の色を変更' : o.font ? 'のフォントを変更' : o.x !== undefined || o.y !== undefined ? 'を移動' : 'に動きを付けた'}`; },
  async hideface(o) { const cs = many(o.clip).filter((c) => (c.type === 'video' || c.type === 'image') && asset(c)); if (!cs.length) throw new Error('人が映っている動画か写真がありません'); let n = 0; for (const c of cs) n += (await hideFace(c.id)) || 0; if (!n) throw new Error('人の顔を見つけられませんでした'); return `${n > 1 ? `${n}か所の` : ''}顔をモザイクでかくした`; },
  marker(o) { const t = Math.max(0, num(o.at, S.t)); edit('マーカー', (P) => { hold(); (P.marks ||= []).push({ t: round(t, 3), ...(o.name ? { n: String(o.name).slice(0, 60) } : {}) }); P.marks.sort((a, b) => a.t - b.t); }); return `${t.toFixed(1)}秒にマーカー${o.name ? `「${o.name}」` : ''}`; },
  smooth(o) { edit('60コマでなめらかに', (P) => { hold(); if (o.clip && o.clip !== 'all') C(o.clip).ti = 'flow'; else { P.fps = Math.max(60, P.fps); P.ti = o.on === false ? undefined : 'flow'; } }); emit('resize'); return o.clip && o.clip !== 'all' ? `${nm(C(o.clip))}のコマを補ってなめらかに` : '全体を60コマでなめらかに'; },
  fps(o) { const v = clamp(num(o.value, 60), 12, 120); edit('コマ数', (P) => { hold(); P.fps = v; }); emit('resize'); return `${v}コマ/秒に`; },
  async stabilize(o) { const cs = many(o.clip).filter((c) => c.type === 'video' && !c.stab?.on); if (!cs.length) throw new Error('手ぶれを補正できる動画がありません'); let n = 0; for (const c of cs) { if (c.stab) { edit('手ぶれ補正', () => { hold(); get(c.id).stab.on = true; }); n++; } else if (await stabilize(c.id)) n++; } if (!n) throw new Error('手ぶれを補正できませんでした'); return `${n}クリップの手ぶれを補正`; },
  async scenes(o) { const n = await cutScenes(many(o.clip).map((c) => c.id), o.mode === 'mark' ? 'mark' : 'cut', n01(o.sens, 0.5)); if (!n) throw new Error('場面の切れ目は見つかりませんでした'); return `場面の切れ目${n}か所${o.mode === 'mark' ? 'にマーカー' : 'で分割'}`; },
  async track(o) { const c = C(o.clip), host = o.on ? C(o.on) : [...mains()].find((x) => c.start < end(x) && end(c) > x.start && x.type === 'video'); if (!host) throw new Error('追いかける動画がありません'); emit('seek', Math.max(c.start, host.start)); await trackIt({ id: c.id, follow: host.id }); if (!get(c.id).kf?.x) throw new Error('動きを追いかけられませんでした'); return `${nm(c)}を、映っている物に付けて動かした`; },
  async reframe(o) { const v = RATIOS[o.value] ? o.value : undefined, n = await reframe(v); if (!n) throw new Error('構図を合わせられませんでした'); return `${v ? `画面を${v}にして、` : ''}主役が真ん中に来るように調整`; },
  denoise(o) { const cs = sounds(o.clip); if (!cs.length) throw new Error('音の入ったクリップがありません'); const nr = n01(o.noise, o.echo ? 0 : 0.6), dr = n01(o.echo, 0); edit('雑音を取る', () => { hold(); for (const c of cs) { c.afx = { ...c.afx, nr }; if (dr) c.afx.dr = dr; if (!nr) delete c.afx.nr; } }); emit('audio'); return dr && !nr ? '部屋の響きを取った' : '雑音を取った'; },
  eq(o) { const k = EQS[o.preset] ? o.preset : 'voice', cs = sounds(o.clip); if (!cs.length) throw new Error('音の入ったクリップがありません'); edit('音質', () => { hold(); for (const c of cs) { c.afx = { ...c.afx, eqp: k }; delete c.afx.eq; } }); return `音質を「${EQS[k][0]}」に`; },
  loudness() { const cs = S.P.clips.filter((c) => c.type === 'audio' && !['bgm', 'sfx'].includes(c.role)); const n = matchLoud(cs, -16); if (!n) throw new Error('大きさをそろえる声がありません'); return `${n}か所の声の大きさをそろえた`; },
  remix(o) { const c = S.P.clips.find((x) => x.role === 'bgm'); if (!c) throw new Error('BGMがありません'); const want = o.sec ? n01(o.sec, 20, 2, 3600) : Math.max(...S.P.clips.filter((x) => x.role !== 'bgm').map(end), 2); const r = remix(c, want); if (r !== true) { if (/だいたい/.test(r)) return 'BGMは、もうだいたいその長さです'; throw new Error(r || 'BGMを作り直せませんでした'); } return `BGMを${want.toFixed(1)}秒に合わせてつなぎ直した`; },
  nest(o) { select(many(o.clips).map((c) => c.id)); nest(); return '1つにまとめた'; },
  pick(o) { const cs = many(o.clip).filter((c) => isMedia(c) || c.type === 'adjust'); if (!cs.length) throw new Error('色を変える対象がありません'); const set = {}; for (const [k, v] of Object.entries(o.set || {})) if (['exp', 'con', 'sat', 'temp', 'tint', 'hue'].includes(k)) set[k] = clamp(num(v), -1, 1); edit('選んだ色を直す', () => { hold(); for (const c of cs) c.hsls = { ...newSec((((num(o.hue) % 360) + 360) % 360) / 360, 0.5, 0.5), w: n01(o.width, 40, 4, 360) / 720, s0: 0.12, s1: 1, l0: 0.05, l1: 1, soft: 0.2, inv: !!o.inv, ...set }; }); return `${Math.round(num(o.hue))}°付近の色だけを調整`; },
  // 画像モード
  async removebg(o) { const c = o.clip ? C(o.clip) : S.P.clips.find((x) => isMedia(x) && asset(x)?.cv); if (!(await Act.removeBg(c))) throw new Error('背景を見分けられませんでした'); return '背景を透明に'; },
  blurbg(o) { return OPS.cutout({ clip: o.clip || 'all', mode: 'blur' }) && (edit('ぼかしの強さ', () => many(o.clip || 'all').forEach((c) => { if (c.cut) c.cut.amt = n01(o.amount, 0.5, 0.05, 1); })), '背景をぼかした'); },
  adjust(o) { const set = {}; for (const [k, v] of Object.entries(o.set || {})) if (GRADE_KEYS.includes(k)) set[k] = clamp(num(v), -1, 1); edit('部分補正', () => { const c = insert(mk('adjust', { name: '色調整', grade: set, start: num(o.start, 0), dur: num(o.dur, duration() || 3) })); if (o.area) c.mask = { type: ['circle', 'rect', 'linear', 'mirror'].includes(o.area.shape) ? o.area.shape : 'circle', x: num(o.area.x), y: num(o.area.y), w: n01(o.area.w, 0.5, 0.02, 4), h: n01(o.area.h, 0.5, 0.02, 4), rot: num(o.area.rot), feather: n01(o.area.feather, 0.4), round: 0 }; }); return o.area ? '一部だけ色を補正' : '全体の色を補正'; },
  async erase(o) { const P = S.P, m = mkCanvas(P.w * Math.min(1, 1400 / Math.max(P.w, P.h)), P.h * Math.min(1, 1400 / Math.max(P.w, P.h))), g = m.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.ellipse((0.5 + num(o.x)) * m.width, (0.5 + num(o.y)) * m.height, (n01(o.w, 0.1, 0.005, 1) / 2) * m.width, (n01(o.h, 0.1, 0.005, 1) / 2) * m.height, 0, 0, 7); g.fill(); await Act.heal(m); return '不要な物を消した'; },
  front(o) { const c = C(o.clip); edit('最前面へ', (P) => { P.clips.push(P.clips.splice(P.clips.indexOf(c), 1)[0]); }); return `${nm(c)}を最前面へ`; },
  back(o) { const c = C(o.clip); edit('最背面へ', (P) => { P.clips.unshift(P.clips.splice(P.clips.indexOf(c), 1)[0]); }); return `${nm(c)}を最背面へ`; },
  canvas(o) { edit('キャンバスの大きさ', (P) => { const w0 = P.w, h0 = P.h; P.w = Math.round(n01(o.w, P.w, 16, 4096)); P.h = Math.round(n01(o.h, P.h, 16, 4096)); sized(P, w0, h0); }); emit('resize'); return `大きさを${S.P.w}×${S.P.h}に`; },
};

// ---- 画面 ----
const el = () => (log ||= $('#log'));
const face = (spin) => h('span', { class: 'face' + (spin ? ' spin' : ''), html: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M2 20.5h10a8.5 8.5 0 1 0-8.5-8.5"/><path d="M12 7.5a4.5 4.5 0 1 0 4.5 4.5"/></svg>' });
export const closeLog = () => { el().hidden = true; };
function openLog(you) {
  const e = el(); e.hidden = false;
  e.replaceChildren(h('button', { class: 'ib x', 'aria-label': '閉じる', onclick: closeLog }, ico('x', 20)), you ? h('div', { class: 'you' }, you) : null, h('div', { class: 'ai' }, face(true), h('div', {}, h('p', { class: 'msg' }, '考えています…'), h('ul', { class: 'steps' }))));
  return { msg: e.querySelector('.msg'), steps: e.querySelector('.steps'), root: e, face: e.querySelector('.ai .face') };
}
const step = (ui, ok, t) => { ui.steps.append(h('li', { class: ok ? '' : 'ng' }, ico(ok ? 'check' : 'triangle-alert', 16), h('span', {}, t))); ui.root.scrollTop = 1e6; };
export const TIPS = { video: ['テンポよく編集して', '60コマでなめらかに', '手ぶれを補正して', 'BGMをつけて', '映画っぽい色にして', '無音をカット', '縦動画にして'], image: ['背景を切り抜いて', '色を自動補正して', '映画っぽい色に', '背景をぼかして', 'くっきり鮮やかに', '透明感のある色に'] };
/** 使える言い回しの一覧。AIにつながっていないときの手引き */
const HELP = { video: [['切る・並べる', ['ここで切って', '最初の3秒を消して', '5秒から8秒をカットして', '1番目と2番目を入れ替えて', '30秒にまとめて', '写真を3秒ずつにして']], ['色と雰囲気', ['色を自動補正して', '少し明るくして', '映画っぽくして', 'エモい感じにして', '白黒にして', '空を青くして']], ['文字', ['「ありがとう」を入れて', '題名を入れて「夏の旅」', '字幕を大きくして', '文字を黄色にして', '名前のテロップを入れて「田中 はな」', 'カウントダウンを入れて']], ['音', ['カフェっぽいBGMをつけて', 'BGMを小さくして', '雑音を消して', '拍手の音を入れて', '声をはっきりさせて', '曲に合わせて切って']], ['動きと画面', ['手ぶれを補正して', '60コマでなめらかに', 'スローにして', 'ゆっくり寄って', '背景をぼかして', '顔にモザイクをかけて', '縦動画にして', '最初と最後をフェードして']], ['そのほか', ['元に戻して', '書き出して', '最初から見せて']]], image: [['色と雰囲気', ['色を自動補正して', '少し明るくして', '透明感を出して', '映画っぽくして', '赤だけ残して', '周りを暗くして']], ['文字と図形', ['「SALE」を入れて', '題名を入れて「冬の山」', '文字を大きくして', '矢印を付けて', '星を入れて']], ['画面', ['背景を消して', '背景をぼかして', '左右反転して', '正方形にして', '顔にモザイクをかけて']], ['そのほか', ['元に戻して', '書き出して']]] };
export function showHelp() {
  if (busy) return; const e = el(); e.hidden = false; e.replaceChildren(h('button', { class: 'ib x', 'aria-label': '閉じる', onclick: closeLog }, ico('x', 20)), h('p', { style: 'font-weight:700;margin-bottom:4px' }, 'こう頼めます'), h('p', { class: 'note', style: 'color:var(--dim);font-size:13px' }, '「、」でつなぐと、いくつか一度に頼めます。'), ...HELP[S.mode].flatMap(([t, l]) => [h('h3', { class: 'hh' }, t), h('div', { class: 'chips wrap' }, l.map((x) => h('button', { class: 'chip', onclick: () => ask(x) }, x)))])); e.scrollTop = 0;
}
export function showTips() {
  if (busy || !el().hidden) return; const e = el(); e.hidden = false;
  const t = [...TIPS[S.mode]], talk_ = S.mode === 'video' && voiceClips().length; if (talk_) t.unshift('話した内容に字幕を付けて', '「えっと」を切って'); if (talk_ && sample) t.splice(1, 0, '話の見どころを30秒にまとめて'); if (sample && S.mode === 'video' && !talk_) t.splice(1, 0, '映像に合う字幕を考えて付けて'); if (sample && S.mode === 'image') t.splice(1, 0, 'この写真に合うキャッチコピーを入れて');
  e.replaceChildren(h('button', { class: 'ib x', 'aria-label': '閉じる', onclick: closeLog }, ico('x', 20)), h('p', { style: 'font-weight:700;margin-bottom:10px' }, 'どう仕上げますか？'), h('div', { class: 'chips wrap' }, t.map((x) => h('button', { class: 'chip', onclick: () => ask(x) }, x))), sample ? null : h('p', { class: 'note', style: 'color:var(--dim);font-size:13px;margin-top:10px' }, inClaude() ? '今はAIに接続していないため、決まった言い回しに対応しています。' : 'このサイト版では、上の例のような決まった言い回しで編集できます。'), sample ? null : h('button', { class: 'btn sm', style: 'margin-top:8px', onclick: showHelp }, 'ほかの頼み方を見る'));
}

/** 流れてくる文章を行ごとに読み、完成したJSONだけを取り出す。読めなかった数も数える */
function reader(on_) {
  let i = 0, buf = '', bad = 0;
  const eat = (line) => {
    line = line.trim(); if (!line || line.startsWith('```')) return;
    if (buf && /^\{\s*"(?:op|say|done|ask)"/.test(line)) { bad++; buf = ''; }
    buf += (buf ? '\n' : '') + line; const s = buf.replace(/^[^{]*/, '').replace(/,\s*$/, ''); if (!s) { buf = ''; return; }
    try { const o = JSON.parse(s); buf = ''; on_(o); } catch { const l = s.split(/(?<=\})\s*(?=\{\s*"(?:op|say|done|ask)")/); if (l.length > 1) { buf = ''; for (const p of l) { try { on_(JSON.parse(p)); } catch { bad++; } } } }
  };
  const feed = (all) => { let j; while ((j = all.indexOf('\n', i)) >= 0) { eat(all.slice(i, j)); i = j + 1; } };
  return { feed, end(all) { feed(all); eat(all.slice(i)); i = all.length; if (buf) { bad++; buf = ''; } return bad; } };
}

const ERR = { not_granted: 'AIの利用が許可されていません。許可すると、自由な言葉で頼めるようになります。', sampling_disabled: 'このアカウントではAIを利用できません。', rate_limited: 'AIの利用が混み合っています。少し待ってからもう一度お試しください。', session_expired: 'サインインの期限が切れています。ページを開き直してください。', refused: 'この内容には対応できませんでした。別の言い方でお試しください。' };
const TALK = /字幕|テロップ|文字起こし|話(?!題)|しゃべ|喋|言っ|言いよど|セリフ|台詞|トーク|発言|要約|見どころ|見せ場|えっと|えー|あのー|フィラー|いらない|無駄|不要な|短く|縮め|切り抜き動画|ハイライト|翻訳|英訳|英語(?:の?字幕|に)/;
export async function ask(text) {
  text = String(text || '').trim(); if (!text || busy) return; const go = command(text); if (go) { closeLog(); emit('agentcmd', go); return; }
  busy = true; const app = $('#app'); app.classList.add('busy'); emit('agent'); emit('pause');
  const i0 = H.i, mode = S.mode, ui = openLog(text); let next = [], done = '', asked = null, n = 0, fail = 0;
  const runOp = async (o) => { const f = OPS[o.op]; if (!f) return; try { const r = await f(o); n++; step(ui, true, r || o.op); } catch (e) { fail++; console.warn(o, e); step(ui, false, e.message || 'できませんでした'); } await new Promise((r) => setTimeout(r, 90)); };
  try {
    await Promise.race([agentReady(), new Promise((r) => setTimeout(r, 1500))]);
    said = new Map();
    let quit_ = false;
    if (mode === 'video' && voiceClips().length && needHear() && (sample ? TALK.test(text) : local(text).ops.some((o) => ['subtitle', 'filler'].includes(o.op)))) {
      ui.msg.textContent = '話している内容を聞き取ります…'; const r = await hear({ onStep: (t) => { ui.msg.textContent = t; } }).catch((e) => { step(ui, false, e.message); return false; }); if (r === true) step(ui, true, '話した内容を聞き取った'); quit_ = r === 'stop';
    }
    if (quit_) done = '取りやめました。';
    else if (!sample) {
      alias = new Map(); const { ops, miss } = local(text);
      if (!ops.length) { done = 'その頼み方にはまだ対応していません。下の例のように頼むか、ツールから編集してください。'; next = TIPS[mode].slice(0, 3).concat('使い方'); } else { ui.msg.textContent = '編集しています'; for (const o of ops) await runOp(o); done = n ? 'できました。' : '今の状態ではできませんでした。'; if (miss.length) done += `「${miss.join('」「')}」は読み取れなかったので、まだ反映していません。`; }
    } else {
      let again = 0, note_ = '';
      do {
        ui.msg.textContent = again ? '仕上がりを見直しています…' : '映像を見ています…';
        const st = state(), lim = await sample.limits().catch(() => null); let blob = null;
        if (lim?.images && (S.P.clips.length || S.P.kind === 'image')) blob = await sheet().catch((e) => { console.warn(e); return null; });
        ui.msg.textContent = again ? '仕上がりを見直しています…' : '編集を考えています…';
        const q = `今の状態:\n${st}\n${blob ? (S.P.kind === 'image' ? '添付は今の画像です。' : '添付は各時刻の仕上がり画面の一覧です（左上に秒とクリップid）。') : ''}\n\n${note_ || `頼み: ${text}`}`;
        const input = [{ role: 'user', content: RULES(S.P.kind === 'image') }, { role: 'assistant', content: '{"say":"了解しました"}' }, ...turns.slice(-6), { role: 'user', content: q }];
        let chain = Promise.resolve(), look = false; ctl = new AbortController(); S.agentCtl = ctl;
        const take = reader((o) => { chain = chain.then(async () => { if (ctl.signal.aborted) return; if (o.say && !o.op) ui.msg.textContent = o.say; if (o.ask) asked = o; if (o.done) { done = String(o.done); next = (o.next || []).map(String).slice(0, 3); } if (o.op === 'look_again' || o.op === 'look' && !o.id) look = true; else if (o.op) await runOp(o); }); });
        const r = await sample(input, { signal: ctl.signal, cache: false, onText: ({ text: t }) => take.feed(t), ...(blob ? { images: [blob] } : {}) });
        const bad = take.end(r.text); await chain; if (bad) { fail += bad; step(ui, false, `${bad}件の指示を読み取れませんでした`); } if (r.truncated) { fail++; step(ui, false, '長くなりすぎたため、途中までの編集です'); }
        if (look && again < 2 && n) { again++; note_ = `頼み: ${text}\nここまで編集しました。添付の仕上がりを見て、直すべき所があれば操作を続け、なければ操作なしで done を書いてください。`; } else again = 9;
      } while (again < 9);
      turns.push({ role: 'user', content: `頼み: ${text}` }, { role: 'assistant', content: JSON.stringify(asked ? { ask: asked.ask } : { done: done || '編集しました' }) });
    }
  } catch (e) {
    if (e?.code === 'cancelled') done = n ? 'ここで止めました。' : '取りやめました。'; else { console.error('agent', e); done = ERR[e?.code] || 'AIとのやりとりが途中で切れました。もう一度お試しください。'; if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled'].includes(e?.code)) { sample = null; ready = Promise.resolve(null); const { ops, miss } = local(text); if (ops.length && !n) { for (const o of ops) await runOp(o); done = n ? 'AIなしで分かる範囲を編集しました。' + (miss.length ? `「${miss.join('」「')}」は反映していません。` : '') + (ERR[e.code] || '') : done; } } }
  }
  busy = false; ctl = S.agentCtl = null; app.classList.remove('busy'); emit('agent'); ui.face.classList.remove('spin');
  if (asked) { ui.msg.textContent = asked.ask; ui.root.append(h('div', { class: 'chips wrap' }, (asked.options || []).slice(0, 5).map((x) => h('button', { class: 'chip', onclick: () => ask(String(x)) }, String(x))))); return; }
  ui.msg.textContent = done || (n ? 'できました。' : '変更はありません。');
  if (n + fail > 2) { const d = h('details', { class: 'did' }, h('summary', {}, `${n}件の編集を実行${fail ? `、${fail}件は実行できませんでした` : ''}`)); ui.steps.replaceWith(d); d.append(ui.steps); }
  if (n && i0 !== H.i) { ui.root.append(h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: (e) => { restore(i0); emit('resize'); e.currentTarget.closest('#log').hidden = true; toast('AIの編集を取り消しました'); } }, ico('undo-2', 17), '取り消す'), S.mode === 'video' ? h('button', { class: 'btn', onclick: () => { closeLog(); emit('seek', 0); emit('play'); } }, ico('play', 17), '最初から見る') : null)); }
  if (next.length) ui.root.append(h('div', { class: 'chips wrap', style: 'margin-top:10px' }, next.map((x) => h('button', { class: 'chip', onclick: () => ask(x) }, x))));
  ui.root.scrollTop = 0;
}
export const stopAgent = () => { if (Speech.busy) import('./speech.js').then((m) => m.cancelSpeech()); ctl?.abort(); };
/** 字幕の誤変換を直す。直した行だけを { 番号: 文 } で返す */
export async function polish(rows) {
  await agentReady(); if (!sample) throw new Error('AIに接続していないため、この機能は使えません'); const fix = {}, P = S.P;
  const words = P.clips.filter((c) => c.type === 'text' && c.role !== 'caption').map((c) => plain(c.text.str).replace(/\n/g, '')).slice(0, 8).join('、');
  const q = `動画の字幕です。音声認識で作ったため、漢字の誤変換や聞き間違いが混ざっています。前後の文脈から、話した人が言ったはずの正しい表記に直してください。言い回しは変えず、足さず、省かず、確信の持てない所はそのままにします。${P.name && !/^無題/.test(P.name) ? `作品名: ${P.name}　` : ''}${words ? `画面の文字: ${words}` : ''}\n直した行だけを、1行に1つのJSON {"i":番号,"t":"直した文"} で書きます。直す行がなければ {"i":-1} だけを書きます。説明は書きません。\n\n${rows.map((t, i) => `${i} ${plain(t).replace(/\n/g, ' ')}`).join('\n')}`;
  const take = reader((o) => { const t = String(o.t ?? '').trim(); if (rows[o.i] !== undefined && t && t !== rows[o.i] && [...t].length < [...rows[o.i]].length * 2 + 8) fix[o.i] = t; });
  try { const r = await sample([{ role: 'user', content: q }], { cache: false, onText: ({ text: t }) => take.feed(t) }); take.end(r.text); } catch (e) { console.warn('polish', e); if (!Object.keys(fix).length) throw new Error(ERR[e?.code] || 'AIとのやりとりが途中で切れました。もう一度お試しください'); }
  return fix;
}
export { clone, commit, select, srcPos, syncDur, textClip, EASE_NAMES };
