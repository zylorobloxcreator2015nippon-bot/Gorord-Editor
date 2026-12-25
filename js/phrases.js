// 手元だけで分かる言い回し：AIにつながっていないときに、日本語の頼みを編集の操作に読みかえる
import { S, clamp, round } from './util.js';
import { RATIOS, asset, duration, end, get, isMedia, isVisual, mains, soundOf } from './project.js';
import { FX, TRANS } from './shaders.js';
import { LOOKS } from './color.js';
import { FONTS, SHAPES, TEXT_PRESETS } from './text.js';
import { voiceClips } from './speech.js';

let clause = '';
const image = () => S.P.kind === 'image', cannot = (why) => ({ op: 'cannot', why });
/** 「」の中の言葉 */
const quoted = (t) => [...t.matchAll(/[「『"]([^」』"]+)[」』"]/g)].map((x) => x[1]);
const first = (t) => { const m = quoted(t); return m.length ? m : undefined; };
const wide_ = (r) => mains().some((c) => { const a = asset(c); return a?.w && RATIOS[r] && a.w / a.h > 1 !== RATIOS[r][0] / RATIOS[r][1] > 1; });

// ---- どのクリップのことか ----
const here = () => mains().find((c) => S.t >= c.start && S.t < end(c))?.id || mains()[0]?.id;
const sel1 = () => pointed(clause)?.[0] || S.sel[0] || here();
const scope = () => pointed(clause)?.[0] || (S.sel.length && isMedia(get(S.sel[0]) || {}) ? S.sel[0] : 'all');
const selV = () => S.sel.find((i) => get(i)?.type === 'video') || 'all';
const selA = () => { const c = S.sel.map((i) => get(i)).find((x) => x && (x.type === 'audio' || (x.type === 'video' && soundOf(x) !== x))); return c ? c.id : 'all'; };
/** 「最後の字幕」「2番目のクリップ」のような指し方から対象を探す */
function pointed(t) {
  const cap = /字幕|テロップ|文字|テキスト/.test(t), bgm = /BGM|音楽|曲/i.test(t), fx = /効果(?!音)|エフェクト/.test(t), P = S.P;
  let l = bgm ? P.clips.filter((c) => c.role === 'bgm') : cap ? P.clips.filter((c) => c.type === 'text' && (!/字幕|テロップ/.test(t) || c.role === 'caption')).sort((a, b) => a.start - b.start) : fx ? P.clips.filter((c) => c.type === 'fx').sort((a, b) => a.start - b.start) : /クリップ|カット目|シーン|場面|動画|映像|写真|最後|最初|\d番目/.test(t) ? mains() : null;
  if (!l) return null; const n = /(\d+)\s*(?:番目|つ目|個目|枚目|カット目)/.exec(t);
  if (n) l = l.slice(n[1] - 1, +n[1]); else if (/最後|ラスト|末尾/.test(t)) l = l.slice(-1); else if (/最初|冒頭|先頭/.test(t)) l = l.slice(0, 1); else if (!cap && !bgm && !fx) return null;
  return l.map((c) => c.id);
}
/** 見た目を変える文字。順番の指定 → 選んでいる物 → 今の画面 → 全部 */
function texts(t) {
  const all = S.P.clips.filter((c) => c.type === 'text' || c.type === 'gfx').sort((a, b) => a.start - b.start), caps = all.filter((c) => c.role === 'caption'), rest = all.filter((c) => c.role !== 'caption'); if (/\d番目|最後|最初/.test(t)) { const p = pointed(t); if (p?.length) return p; }
  if (/字幕/.test(t) && caps.length) return caps.map((c) => c.id); const sel = S.sel.filter((i) => ['text', 'gfx'].includes(get(i)?.type)); if (sel.length) return sel;
  if (/テロップ/.test(t) && caps.length) return caps.map((c) => c.id); const now = image() ? rest : rest.filter((c) => S.t >= c.start && S.t < end(c)); return (now.length ? now : rest.length ? rest : all).map((c) => c.id);
}

// ---- 数・時間・色・強さ ----
const KD = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }, kan = (s) => { let n = 0, c = 0; for (const x of s) if (x === '十') { n += (c || 1) * 10; c = 0; } else c = c * 10 + KD[x]; return String(n + c); };
/** 全角や漢数字をそろえる。「」の中は変えない */
const tidy = (t) => t.replace(/[「『"][^」』"]*[」』"]|[^「『"]+/g, (m) => (/^[「『"]/.test(m) && m.length > 1 ? m : m.normalize('NFKC').replace(/ひとつめ|ひとつ目/g, '1番目').replace(/ふたつめ|ふたつ目/g, '2番目').replace(/みっつめ|みっつ目/g, '3番目').replace(/[〇一二三四五六七八九十]+(?=\s*(?:秒|分|番目|つ目|個目|枚目|倍|度|コマ|カット目))/g, (k, i, s) => (k === '十' && s[i + 1] === '分' ? k : kan(k)))));
const TM = String.raw`(?:(\d+(?:\.\d+)?)\s*分)?\s*(?:(\d+(?:\.\d+)?)\s*秒)?(半)?`, TS = String.raw`(?=\d)(?:\d+(?:\.\d+)?\s*分)?\s*(?:\d+(?:\.\d+)?\s*秒)?半?`;
const secs = (s) => { const m = new RegExp('^' + TM).exec(s.trim()); return m ? (+m[1] || 0) * 60 + (+m[2] || 0) + (m[3] ? (m[2] ? 0.5 : 30) : 0) : 0; };
const GO = '(?:消|削|カット|切|いらな|除|なくし|飛ば|取り除|不要)';
const COL = { ピンク: '#ff6fa5', オレンジ: '#ff8a1e', 水色: '#5cc8ff', グレー: '#9a9a9a', 赤: '#e8352e', 白: '#ffffff', 黒: '#161616', 黄: '#ffd400', 青: '#2f6cff', 緑: '#2fb457', 橙: '#ff8a1e', 紫: '#8a4fd3', 金: '#e0b040', 茶: '#8a5a33', 灰: '#9a9a9a', 紺: '#1f2f66' }, CR = `(${Object.keys(COL).join('|')})`;
const amt = (t) => (/ちょっと|少し|すこし|ほんのり|やや|軽く|うっすら/.test(t) ? 0.5 : /すごく|めちゃ|かなり|とても|思いっきり|強く|がっつり|もっと|さらに/.test(t) ? 1.5 : 1);
/** 今の色から、頼まれたぶんだけ動かす */
const tone = (set) => (m, t) => { const clip = scope(), c = clip === 'all' ? (image() ? S.P.clips.find(isMedia) : mains()[0]) : get(clip), k = amt(t); return { op: 'color', clip, set: Object.fromEntries(Object.entries(set).map(([q, v]) => [q, round(clamp((c?.grade?.[q] || 0) + v * k, ['sharp', 'skin', 'blur', 'fade'].includes(q) ? 0 : -1, 1), 3)])) }; };
const whole = (o) => (image() ? {} : { clip: 'all', ...o });
const TX = /字幕|テロップ|文字|テキスト|タイトル|題名|見出し|フォント|キャプション/;
/** 文字の見た目 */
const styled = (o) => (m, t) => { if (!TX.test(t)) return null; const ids = texts(t); return ids.length ? { op: 'style', ids, ...(typeof o === 'function' ? o(m, t) : o) } : cannot('文字がまだありません。「こんにちは」を入れて、のように「」で囲んで頼むと入ります'); };

const FONT = [[/明朝/, '明朝'], [/丸ゴシック/, '丸ゴシック'], [/ゴシック/, '角ゴシック'], [/筆/, '筆'], [/手書き|てがき/, 'てがき'], [/マーカー|マジック/, 'マジック'], [/ドット|ゲーム/, 'ドット'], [/丸文字|かわい/, '丸文字'], [/極太|太い/, '極太']];
const SE = [[/拍手/, 'clap'], [/シャッター|カシャ/, 'shutter'], [/不正解|ブブー|はずれ|間違/, 'wrong'], [/正解|ピンポン/, 'correct'], [/ドラム/, 'drum'], [/爆発|ドカン|ドーン|衝撃|インパクト/, 'impact'], [/心臓|ドクン|ドキドキ|鼓動/, 'heart'], [/コイン/, 'coin'], [/ビーム|レーザー/, 'laser'], [/ポチャン|しずく|水/, 'water'], [/タイピング|キーボード|カタカタ/, 'type'], [/クリック|カチッ/, 'click'], [/ジャーン|ファンファーレ|お祝い|じゃーん/, 'tada'], [/きらきら|キラキラ|きらめ/, 'kira'], [/チーン/, 'chin'], [/ドドン|太鼓/, 'dodon'], [/ドン/, 'don'], [/ポン|ぽん/, 'pop'], [/ピコン|通知/, 'ding'], [/ヒューン|落ちる/, 'fall'], [/ボヨ|はねる|跳ね/, 'boyon'], [/シャキーン|剣/, 'shakin'], [/盛り上/, 'riser'], [/シュッ|ヒュッ|風を切|切り替え/, 'whoosh']];
const SHP = [[/矢印/, 'arrow'], [/丸で囲/, 'ring'], [/四角で囲/, 'box'], [/下線/, 'under'], [/吹き出し|ふきだし/, 'bubble'], [/チェック/, 'check'], [/バツ|ばつ/, 'cross'], [/まる|マル|丸/, 'maru'], [/びっくり|ビックリ/, 'bang'], [/はてな|ハテナ/, 'hatena'], [/星/, 'star'], [/ハート/, 'heart'], [/怒り/, 'anger'], [/汗/, 'sweat'], [/音符/, 'note'], [/四角|長方形/, 'rect'], [/三角/, 'tri'], [/リボン/, 'ribbon'], [/マステ|テープ/, 'tape'], [/写真枠/, 'frame'], [/カーソル/, 'cursor']];
const FXW = [[/きらきら|キラキラ|きらめ/, 'spark'], [/ゆらゆら|水面/, 'wave'], [/シェイク|振動|揺ら/, 'shake'], [/VHS|ビデオテープ|昔のビデオ/i, 'vhs'], [/枠|額縁/, 'frame'], [/光(?:を|が)?(?:漏れ|入れ|差)/, 'leak'], [/火|炎|燃/, 'fire'], [/泡|シャボン/, 'bubbles'], [/稲妻|雷/, 'lightning'], [/霧|もや|煙/, 'fog'], [/紙吹雪|お祝い/, 'confetti'], [/桜|花びら/, 'sakura'], [/雨/, 'rain'], [/雪/, 'snow'], [/4分割|四分割/, 'quad'], [/魚眼/, 'fisheye'], [/集中線/, 'speed'], [/ハート/, 'hearts'], [/ホタル|蛍/, 'firefly'], [/グリッチ|バグ/, 'glitch'], [/モザイク/, 'mosaic'], [/ミニチュア/, 'tilt'], [/鉛筆|スケッチ/, 'sketch'], [/油絵/, 'oil'], [/漫画|マンガ|コミック/, 'comic'], [/ネオン/, 'neon'], [/ホログラム/, 'holo'], [/万華鏡/, 'kaleido'], [/フラッシュ|点滅/, 'strobe']];
const fxAt = (id) => ({ op: 'effect', id, ...(S.sel.length && isVisual(get(S.sel[0]) || {}) ? { clip: S.sel[0] } : image() ? {} : { start: S.t, dur: 3 }) });
const genre = (t) => (/ロー?ファイ|作業/.test(t) ? 'lofi' : /静か|チル|落ち着|ゆったり/.test(t) ? 'chill' : /映画|壮大|感動|オーケストラ/.test(t) ? 'cinema' : /和風|琴|日本/.test(t) ? 'wa' : /ゲーム|8ビット|ピコピコ/.test(t) ? 'game' : /ジャズ|カフェ|おしゃれ/.test(t) ? 'jazz' : /ギター|アコ/.test(t) ? 'acoustic' : /ヒップ/.test(t) ? 'hiphop' : /激し|ノリ|ダンス|ハウス|クラブ/.test(t) ? 'house' : /さわやか|爽やか|明る/.test(t) ? 'bright' : 'pop');
const other = () => { const l = ['pop', 'lofi', 'house', 'cinema', 'acoustic', 'hiphop', 'chill', 'jazz', 'bright'], c = S.P.clips.find((x) => x.role === 'bgm'), i = l.findIndex((g) => asset(c || {})?.synth?.genre === g || (c?.name || '').includes(g)); return l[(i + 1 + Math.floor(Math.random() * (l.length - 1))) % l.length]; };
const bgms = () => S.P.clips.filter((c) => c.role === 'bgm');
const style_ = (t) => (/シネマ|映画/.test(t) ? 'cinema' : /旅|travel/i.test(t) ? 'travel' : /商品|紹介/.test(t) ? 'product' : /思い出|しっとり/.test(t) ? 'memory' : /ノリ|テンポ|激し|かっこ/.test(t) ? 'hype' : /バラエティ|にぎやか|楽し|面白/.test(t) ? 'variety' : /レトロ/.test(t) ? 'retro' : /和風|日本/.test(t) ? 'wa' : 'vlog');
const cut = (a, b) => { const D = duration(); a = Math.max(0, a); b = Math.min(D, b); return b - a > 0.05 ? { op: 'cut', from: round(a, 3), to: round(b, 3) } : cannot(`この動画の長さは${D.toFixed(1)}秒です。切る所が見つかりませんでした`); };
const vid = (f) => (m, t) => (image() ? null : f(m, t));
const re = (s, f = '') => new RegExp(s, f);

const today = () => { const d = new Date(); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };

/** [読み取る形, 操作を返す関数, まぜてよいか]。上から順に試し、まぜてよい（1）もの以外は、当たったらその文は終わり */
const RULES = [
  // 時間で切る
  [re(`(?:最初|冒頭|先頭|頭|はじめ|初め)の?(${TS})(?:間|くらい|ぐらい|ほど|だけ)?(?:を|は|、|ぶん|分)?.*${GO}`), vid((m) => (secs(m[1]) ? cut(0, secs(m[1])) : null))],
  [re(`(?:最後|ラスト|終わり|末尾|おわり|後ろ)の?(${TS})(?:間|くらい|ぐらい|ほど|だけ)?(?:を|は|、|ぶん|分)?.*${GO}`), vid((m) => (secs(m[1]) ? cut(duration() - secs(m[1]), duration()) : null))],
  [re(`(${TS})(?:目)?(?:から|〜|～|~|-)(${TS})(?:目)?(?:まで|の間)?.*(?:だけ|のみ).*(?:残|使|に)`), vid((m) => { const a = secs(m[1]), b = secs(m[2]); return b > a ? [cut(b, 1e9), a > 0.05 ? cut(0, a) : null].filter((x) => x && x.op !== 'cannot') : null; })],
  [re(`(${TS})(?:目)?(?:から|〜|～|~|-)(${TS})(?:目)?(?:まで|の間|を|は|の).*${GO}`), vid((m) => (secs(m[2]) > secs(m[1]) ? cut(secs(m[1]), secs(m[2])) : null))],
  [re(`(${TS})(?:目)?(?:以降|から後|から先|より後|のあと|の後).*${GO}`), vid((m) => (secs(m[1]) ? cut(secs(m[1]), 1e9) : null))],
  [re(`(${TS})(?:目)?(?:まで|より前|以前|の前).*${GO}`), vid((m) => (secs(m[1]) ? cut(0, secs(m[1])) : null))],
  [re(`ここ(?:から|より)(?:後|うしろ|後ろ|先|あと)?(?:を|は|の部分)?.*${GO}`), vid(() => cut(S.t, 1e9))], [re(`ここ(?:まで|より前|から前)(?:を|は|の部分)?.*${GO}`), vid(() => cut(0, S.t))],
  [re(`(${TS})(?:目)?(?:の(?:ところ|所|位置|地点))?で(?:切|分割|カット|分け|わけ)`), vid((m) => { const t = secs(m[1]), c = mains().find((x) => t > x.start + 0.05 && t < end(x) - 0.05); return c ? { op: 'split', clip: c.id, at: t } : cannot('その時刻には切るクリップがありません'); })],
  [/ここで(?:切|分割|カット|分け|わけ)|(?:今|いま)の(?:ところ|所|位置)で(?:切|分)/, vid(() => ({ op: 'split', clip: here(), at: S.t }))],
  // 長さ
  [re(`(?:写真|画像|静止画).*?(${TS})(?:ずつ)?(?:に|で)`), vid((m) => (secs(m[1]) ? { op: 'stills', sec: secs(m[1]) } : null))],
  [re(`(${TS})(?:くらい|ぐらい|ほど|以内)?に(?:まとめ|縮|短く|収め|おさめ|凝縮|ダイジェスト)`), vid((m, t) => (secs(m[1]) && !/BGM|音楽|曲/i.test(t) ? { op: 'auto', style: style_(t), length: secs(m[1]) } : null))],
  [re(`(?:BGM|音楽|曲)の?(?:長さ)?を?(${TS})`, 'i'), vid((m) => (secs(m[1]) ? { op: 'remix', sec: secs(m[1]) } : null))],
  [re(`(${TS})(?:くらい|ぐらい|ほど)?に(?:して|する|合わせ|$)`), vid((m, t) => { const s = secs(m[1]), D = duration(); if (!s) return null; const c = TX.test(t) ? get(texts(t)[0]) : S.sel.length === 1 ? get(S.sel[0]) : null; if (c && !['video', 'audio'].includes(c.type)) return { op: 'duration', clip: c.id, sec: s }; return D > s + 0.05 ? cut(s, 1e9) : cannot(`今の長さは${D.toFixed(1)}秒で、${s}秒より短いです。写真や動画を足してください`); })],
  // なめらかさ・速さ
  [/(?:なめらか|滑らか|ぬるぬる|ヌルヌル).*スロー|スロー.*(?:なめらか|滑らか|ぬるぬる|ヌルヌル)/, () => [{ op: 'speed', clip: sel1(), rate: 0.5 }, { op: 'smooth', clip: sel1() }]], [/60\s*(?:コマ|fps|フレーム)|なめらか|滑らか|ぬるぬる|ヌルヌル/i, vid(() => ({ op: 'smooth' }))], [/(24|25|30|48|50|120)\s*(?:コマ|fps|フレーム)/i, vid((m) => ({ op: 'fps', value: +m[1] }))],
  [/逆再生|巻き戻/, vid(() => ({ op: 'reverse', clip: sel1() }))], [/(\d+(?:\.\d+)?)\s*倍(?:速|に(?:速|早)|の速)/, vid((m) => ({ op: 'speed', clip: sel1(), rate: +m[1] }))], [/(?:緩急|スピードランプ|速さを.*変化)/, vid(() => ({ op: 'speed', clip: sel1(), curve: 'hero' }))], [/(?:元|もと|普通|ふつう)の(?:速さ|スピード|速度)|等倍/, vid(() => ({ op: 'speed', clip: sel1(), rate: 1 }))], [/スロー|ゆっくり(?:に|再生|動)|遅く/, vid((m, t) => ({ op: 'speed', clip: sel1(), rate: /ちょっと|少し/.test(t) ? 0.7 : /すごく|超|めちゃ/.test(t) ? 0.25 : 0.5 }))], [/倍速|早送り|早回し|速く|早く/, vid((m, t) => ({ op: 'speed', clip: sel1(), rate: /ちょっと|少し/.test(t) ? 1.3 : 2 }))],
  // 自動で直す
  [/(?:顔|人の?顔|顔出し).*(?:モザイク|隠|かく|ぼか|見えな|わから|分から)|モザイク.*顔/, () => ({ op: 'hideface', clip: pointed(clause)?.[0] || S.sel.find((i) => isMedia(get(i) || {})) || 'all' })],
  [/手[ぶブ振]れ|(?:画面|映像).*(?:揺れ|ゆれ|ぶれ|ブレ).*(?:止|直|補正|なく|減|抑)/, vid(() => ({ op: 'stabilize', clip: selV() }))], [/(?:場面|シーン|カット)(?:ごと|の切れ目|の変わり目|が変わ)/, vid((m, t) => ({ op: 'scenes', clip: selV(), mode: /マーカー|印/.test(t) ? 'mark' : 'cut' }))], [/リフレーム|主役.*(?:真ん中|まんなか|中央|収ま)/, vid((m, t) => ({ op: 'reframe', value: /縦/.test(t) ? '9:16' : /横/.test(t) ? '16:9' : /正方形/.test(t) ? '1:1' : undefined }))],
  [/(?:追いかけ|追従|追尾|ついてい|付いてい)/, vid(() => { const c = get(S.sel[S.sel.length - 1]); return c && c.type !== 'video' ? { op: 'track', clip: c.id } : cannot('先に、動かしたい文字や図形を選んでから頼んでください'); })],
  // 話した言葉
  [/(?:えっと|えーと|えー|あのー|言いよど|フィラー|口ぐせ|口癖)/, vid(() => (voiceClips().length ? { op: 'filler' } : { op: 'nospeech' }))], [/無音|(?:しゃべ|話し|喋)て(?:い)?ない|間を詰め|間をつめ/, vid(() => ({ op: 'silence', clip: 'all' }))], [/文字起こし|書き起こし/, vid(() => (voiceClips().length ? { op: 'subtitle' } : { op: 'nospeech' }))],
  [/(?:話|声|しゃべ|喋|言っ|セリフ|自動).*(?:字幕|テロップ)|(?:字幕|テロップ)(?:を|も)?(?:自動|全部|ぜんぶ|付け|つけ|入れ|作|お願い|ほしい|欲しい|$)/, vid(() => (quoted(clause).length ? null : voiceClips().length ? { op: 'subtitle' } : { op: 'nospeech' }))],
  // 型
  [/エンドロール|スタッフロール/, vid(() => ({ op: 'template', id: 'endcard', start: duration() }))], [/(?:おわり|終わり|最後)の(?:画面|あいさつ|挨拶)/, vid(() => ({ op: 'template', id: 'endcard', start: duration() }))], [/名前の?(?:テロップ|帯|紹介)|(?:テロップ|帯)で名前/, vid(() => { const q = first(clause); return { op: 'template', id: 'name1', lines: q && [q[0], q[1] || ''], start: S.t }; })], [/ニュース(?:風|みたい|速報|っぽ)/, vid(() => { const q = first(clause); return { op: 'template', id: 'news', lines: q?.length === 1 ? ['速報', q[0]] : q, start: S.t }; })], [/カウントダウン|3[・、,]?2[・、,]?1/, vid(() => ({ op: 'template', id: 'count', start: S.t }))], [/チャンネル登録/, vid(() => ({ op: 'template', id: 'sub', start: S.t }))], [/(?:章|チャプター)の?(?:タイトル|題名|扉)/, vid(() => { const q = first(clause); return { op: 'template', id: 'chapter', lines: q?.length === 1 ? ['01', q[0]] : q, start: S.t }; })], [/(?:進みぐあい|進み具合|進捗|プログレス)/, vid(() => ({ op: 'template', id: 'bar' }))], [/ランキング|第\d+位/, vid((m, t) => ({ op: 'template', id: 'rank', lines: first(clause) ? [/第\d+位/.exec(t)?.[0] || '第1位', first(clause)[0]] : undefined, start: S.t }))], [/質問と答え|Q&A|クイズ/i, vid(() => { const q = first(clause); return { op: 'template', id: 'ask', lines: q?.length === 2 ? ['Q', q[0], 'A', q[1]] : undefined, start: S.t }; })], [/流れる(?:文字|テロップ)|(?:文字|テロップ).*流/, vid(() => ({ op: 'template', id: 'crawl', lines: first(clause), start: S.t }))], [/(?:ビフォー|before).*(?:アフター|after)/i, vid(() => ({ op: 'template', id: 'before', start: S.t }))],
  [/場所.*(?:テロップ|表示|入れ)/, vid(() => { const q = first(clause); return { op: 'template', id: 'place', lines: q && [q[0], q[1] || today()], start: S.t }; })], [/(?:日付|今日の日)(?:を|も)?.*(?:入れ|付け|つけ|表示)/, () => ({ op: 'text', text: today(), preset: 'cinema', x: 0.3, y: 0.42, size: 0.045, start: image() ? 0 : S.t, dur: 4 })],
  // 吹き出し・文字を入れる
  [/(?:吹き出し|ふきだし).*[「『"]([^」』"]+)[」』"]|[「『"]([^」』"]+)[」』"].*(?:吹き出し|ふきだし)/, (m) => { const s = [...(m[1] || m[2])], n = s.length, two = n > 7, k = two ? Math.ceil(n / 2) : n; return [{ op: 'shape', id: 'bubble', start: image() ? 0 : S.t, dur: 3, y: -0.2, scale: 1.7 }, { op: 'text', text: two ? s.slice(0, k).join('') + '\n' + s.slice(k).join('') : s.join(''), preset: 'chalk', color: '#161616', size: round(clamp(0.33 / k, 0.025, 0.085), 3), start: image() ? 0 : S.t, dur: 3, y: -0.21 }]; }],
  [/マーカー.*(?:付け|つけ|置|打|入れ)/, vid(() => ({ op: 'marker', at: S.t, name: first(clause)?.[0] }))],
  [/(?:文字|タイトル|題名|見出し|表題|テキスト|字幕|キャプション|テロップ|コメント|セリフ)[^「『"]*[「『"]([^」』"]+)[」』"]|[「『"]([^」』"]+)[」』"]/, (m, t) => ({ op: 'text', text: m[1] || m[2], preset: /タイトル|題名|見出し|表題/.test(t) ? 'title' : /字幕|キャプション/.test(t) ? 'caption' : Object.keys(TEXT_PRESETS).find((k) => t.replace(/[「『"][^」』"]*[」』"]/g, '').includes(TEXT_PRESETS[k][0])) || (/派手|大きく|目立/.test(t) ? 'variety' : 'outline'), start: image() ? 0 : /最初|冒頭|はじめ/.test(t) ? 0.3 : /最後|終わり|ラスト/.test(t) ? Math.max(0, duration() - 3) : S.t, dur: 3, x: /左/.test(t) ? -0.22 : /右/.test(t) ? 0.22 : 0, y: /字幕/.test(t) ? (S.P.h > S.P.w ? 0.3 : 0.39) : /上/.test(t) ? -0.3 : /下/.test(t) ? 0.3 : 0 })],
  // 文字の見た目
  [/縦書き|横書き/, (m) => ({ op: 'direction', vert: m[0] === '縦書き' })], [/(?:もっと|少し|ちょっと)?(?:大き|でか)く/, styled((m, t) => ({ k: 1 + 0.3 * amt(t) }))], [/小さく/, styled((m, t) => ({ k: 1 / (1 + 0.3 * amt(t)) }))], [re(`${CR}(?:い|色)?(?:に|く)`), styled((m) => ({ color: COL[m[1]] }))],
  [/(?:フォント|書体|手書き|明朝|ゴシック|筆文字|丸文字|ネオン|立体|ゴールド|ポップ|ホラー|バラエティ|カラオケ|ニュース帯|マーカー|蛍光)/, styled((m, t) => { const k = Object.keys(TEXT_PRESETS).find((x) => t.includes(TEXT_PRESETS[x][0])); if (k && !/フォント|書体/.test(t)) return { preset: k }; const f = FONT.find(([r]) => r.test(t)), q = FONTS.find(([n]) => n === f?.[1]); return q ? { font: [q[1], q[2]] } : k ? { preset: k } : {}; })],
  [/(?:左上|右上|左下|右下|上|下|左|右|真ん中|まんなか|中央)(?:の方)?(?:に|へ)/, styled((m) => ({ ...(/左/.test(m[0]) ? { x: -0.25 } : /右/.test(m[0]) ? { x: 0.25 } : /真|まん|中央/.test(m[0]) ? { x: 0, y: 0 } : {}), ...(/上/.test(m[0]) ? { y: -0.34 } : /下/.test(m[0]) ? { y: 0.34 } : {}) }))], [/動か|動きを|アニメ|ふわふわ|ゆらゆら|点滅|はねさせ|ポン/, styled((m, t) => (/ふわふわ/.test(t) ? { loop: 'float' } : /ゆらゆら/.test(t) ? { loop: 'swing' } : /点滅/.test(t) ? { loop: 'blink' } : { in: 'pop' }))],
  [/(?:タイトル|題名|見出し)(?:を|も)?(?:入れ|付け|つけ|作|追加)/, () => ({ op: 'text', text: /無題|見本/.test(S.P.name) ? 'タイトル' : S.P.name, preset: 'title', start: image() ? 0 : S.t, dur: 3 })], [/(?:文字|テキスト)(?:を|も)?(?:入れ|付け|つけ|追加)/, () => ({ op: 'text', text: 'テキスト', preset: 'outline', start: image() ? 0 : S.t, dur: 3 })],
  // 音
  [/(?:ノイズ|雑音|ザーザー|風の音|ざわざわ|ホワイトノイズ|環境音).*(?:消|取|除|減|抑|なく|カット)/, vid(() => ({ op: 'denoise', clip: selA(), noise: 0.7 }))], [/(?:響き|反響|こもり|残響|エコー).*(?:消|取|除|減|抑|なく)/, vid(() => ({ op: 'denoise', clip: selA(), echo: 0.7 }))], [/(?:声|音量|音の大きさ|音).*(?:そろえ|揃え|均一|同じ大きさ|ばらつき)/, vid(() => ({ op: 'loudness' }))], [/声を?(?:もっと)?(?:はっきり|聞きやすく|くっきり|クリア)/, vid(() => ({ op: 'eq', clip: selA(), preset: 'voice' }))],
  [/(?:BGM|音楽|曲)の?(?:長さ|尺).*(?:合わせ|ぴったり|そろえ)|(?:BGM|音楽|曲)を.*(?:長さ|最後まで)/i, vid(() => ({ op: 'remix' }))], [/(?:BGM|音楽|曲).*(?:小さ|下げ|控えめ|しぼ|絞)/i, vid((m, t) => ({ op: 'vol', who: 'bgm', k: 1 - 0.4 * Math.min(1.4, amt(t)) }))], [/(?:BGM|音楽|曲).*(?:大き|上げ|うるさ)/i, vid((m, t) => ({ op: 'vol', who: 'bgm', k: /うるさ/.test(t) ? 0.5 : 1 + 0.4 * amt(t) }))], [/(?:BGM|音楽|曲).*(?:消|なし|なくし|止め|外し|いらな|削除)/i, vid(() => (bgms().length ? { op: 'delete', clips: bgms().map((c) => c.id) } : cannot('BGMは入っていません')))], [/(?:BGM|音楽|曲).*(?:変え|別の|違う|チェンジ|ほかの|他の)/i, vid((m, t) => ({ op: 'music', genre: genre(t) === 'pop' && !/ポップ/.test(t) ? other() : genre(t), volume: 0.7 }))], [/(?:曲|音楽|BGM|ビート|拍|リズム)に.*(?:合わせ|ノ|乗)|ビート|拍(?!手)/i, vid(() => ({ op: 'beat', every: 2 }))],
  [/(?:拍手|シャッター|正解|不正解|ドラム|爆発|心臓|コイン|ビーム|水|タイピング|クリック|ファンファーレ|キラキラ|太鼓|通知).*(?:音|SE)|効果音|サウンドエフェクト/i, vid((m, t) => ({ op: 'sfx', id: (SE.find(([r]) => r.test(t)) || [0, 'pop'])[1], at: S.t }))],
  [/ロボット.*声|ロボットみたい/, vid(() => ({ op: 'voice', clip: selA(), type: 'robot' }))], [/高い声|ヘリウム|声を?.*高く/, vid(() => ({ op: 'voice', clip: selA(), type: 'high' }))], [/低い声|匿名|声を?.*低く/, vid(() => ({ op: 'voice', clip: selA(), type: 'low' }))], [/電話(?:の声|っぽ|風|みたい|越し)/, vid(() => ({ op: 'voice', clip: selA(), type: 'phone' }))], [/ラジオ(?:の声|っぽ|風|みたい)/, vid(() => ({ op: 'voice', clip: selA(), type: 'radio' }))], [/エコー|やまびこ/, vid(() => ({ op: 'voice', clip: selA(), type: 'echo' }))], [/ホール|お風呂|響かせ/, vid(() => ({ op: 'voice', clip: selA(), type: 'hall' }))], [/声(?:を|の加工を)?(?:元|もと|普通)に/, vid(() => ({ op: 'voice', clip: selA(), type: 'none' }))],
  [/(?:声|話し声|しゃべり|音声).*(?:大き|上げ)/, vid((m, t) => ({ op: 'vol', who: 'voice', k: 1 + 0.45 * amt(t) }))], [/(?:声|話し声|しゃべり|音声).*(?:小さ|下げ)/, vid((m, t) => ({ op: 'vol', who: 'voice', k: 1 - 0.35 * Math.min(1.5, amt(t)) }))], [/(?:音量|音).*(?:大き|上げ)/, vid((m, t) => ({ op: 'vol', who: 'all', k: 1 + 0.4 * amt(t) }))], [/(?:音量|音).*(?:小さ|下げ)|うるさ/, vid((m, t) => ({ op: 'vol', who: 'all', k: 1 - 0.4 * Math.min(1.4, amt(t)) }))], [/消音|ミュート|音(?:を|声を|だけ)(?:消|なく|切|カット|無)|音なし/, vid(() => ({ op: 'volume', clip: S.sel.length ? sel1() : 'all', v: 0 }))],
  [/(?:BGM|音楽|曲(?:を|が))/i, vid((m, t) => ({ op: 'music', genre: genre(t), volume: 0.7 }))],
  // つなぎ・動き
  [/(?<!クロス)フェード|(?:だんだん|ゆっくり|じわっと|ふわっと).*(?:暗く|消え|明るく|始ま|終わ)|(?:暗く|黒く)なって終わ/, vid((m, t) => { const i = /フェードイン|明るく|始ま|最初|はじめ/.test(t), o = /フェードアウト|暗く|消え|終わ|最後|ラスト/.test(t); return { op: 'fade', in: i || !o, out: o || !i, white: /白/.test(t) }; })],
  [/(?:切り替え|トランジション|つなぎ|つなぎ目)/, vid((m, t) => (/消|外|なし|なくし/.test(t) ? { op: 'transition', after: 'all', id: 'none' } : { op: 'transition', after: 'all', id: Object.keys(TRANS).find((k) => t.includes(TRANS[k][0])) || (/派手|激し|かっこ/.test(t) ? 'whip' : 'fade'), dur: 0.6 }))], [/ズームアウト|引いて|引く(?:動き|感じ)|遠ざ/, vid(() => ({ op: 'zoom', clip: S.sel.length ? sel1() : 'all', dir: 'out', amount: 0.15 }))], [/ズーム|寄って|寄る|動きを付け|近づ/, vid((m, t) => ({ op: 'zoom', clip: pointed(t)?.[0] || (S.sel.length ? sel1() : 'all'), dir: 'in', amount: 0.15 * amt(t) }))],
  [/静止|止め絵|フリーズ|ストップさせ|時間を止/, vid(() => ({ op: 'freeze', clip: here(), at: S.t, sec: 1.5 }))],
  // 並べ方・向き
  [/(\d+)\s*(?:番目|つ目|個目|枚目)と\s*(\d+)\s*(?:番目|つ目|個目|枚目).*(?:入れ替え|入れかえ|交換|逆)/, vid((m) => { const l = mains().map((c) => c.id), a = m[1] - 1, b = m[2] - 1; if (!l[a] || !l[b]) return cannot(`クリップは${l.length}個です`); [l[a], l[b]] = [l[b], l[a]]; return { op: 'order', clips: l }; })], [/(?:並び|順番|順序|順).*(?:逆|反対)/, vid(() => ({ op: 'order', clips: mains().map((c) => c.id).reverse() }))], [/(\d+)\s*(?:番目|つ目|個目|枚目).*を?(最初|先頭|頭|最後|後ろ)(?:に|へ)/, vid((m) => { const l = mains().map((c) => c.id), x = l.splice(m[1] - 1, 1)[0]; if (!x) return cannot(`クリップは${l.length}個です`); if (/最後|後ろ/.test(m[2])) l.push(x); else l.unshift(x); return { op: 'order', clips: l }; })],
  [/左右.*(?:反転|逆|入れ替え)|鏡(?:に|みたい|映し)|(?:^|[^色])反転/, () => ({ op: 'flip', clip: sel1(), axis: 'h' })], [/上下.*(?:反転|逆)|逆さ|さかさ/, () => ({ op: 'flip', clip: sel1(), axis: 'v' })], [/(\d+)?\s*度?.*(?:回転|回して|傾け)|向きを(?:変え|直)/, (m, t) => { const c = get(sel1()), d = +(m[1] || (/傾/.test(t) ? 8 : 90)) * (/左|反時計/.test(t) ? -1 : 1); return c ? { op: 'place', clip: c.id, rot: (((c.rot || 0) + d + 540) % 360) - 180 } : null; }],
  // 画面の形
  [/ストーリ|縦(?:動画|長|に|型)|9[:：対]16|ショート|リール|TikTok|ティックトック/i, () => (!image() && wide_('9:16') ? { op: 'reframe', value: '9:16' } : [{ op: 'ratio', value: '9:16' }, ...(image() ? [] : [{ op: 'fill' }])])], [/インスタ|4[:：対]5/i, () => [{ op: 'ratio', value: '4:5' }, ...(image() ? [] : [{ op: 'fill' }])]], [/横(?:動画|長|に|型)|16[:：対]9|YouTube|ユーチューブ/i, () => [{ op: 'ratio', value: '16:9' }, ...(image() ? [] : [{ op: 'fill' }])]], [/正方形|真四角|1[:：対]1/, () => [{ op: 'ratio', value: '1:1' }, ...(image() ? [] : [{ op: 'fill' }])]], [/21[:：対]9|(3)[:：対](4)|(4)[:：対](3)/, (m) => ({ op: 'ratio', value: m[0].replace(/[：対]/, ':') })], [/画面いっぱい|余白.*(?:消|なく)|黒い(?:帯|余白|ふち).*(?:消|なく)/, vid(() => ({ op: 'fill' }))], [re(`(?:余白|まわり|周り|すき間|隙間).*(?:ぼか|${CR})`), vid((m) => ({ op: 'backdrop', value: m[1] ? COL[m[1]] : 'blur' }))],
  // 背景
  [re(`(?:グリーンバック|クロマキー|ブルーバック)|${CR}(?:い|の|色の?)?背景.*(?:消|透明|抜|切り抜)`), (m, t) => ({ op: 'chroma', clip: sel1(), color: /ブルー/.test(t) ? '#2f6cff' : m[1] ? COL[m[1]] : '#1fbf3a' })], [re(`背景を?(?:真っ|うすい|薄い)?${CR}(?:い|色)?(?:に|く)`), (m) => ({ op: 'cutout', clip: scope(), mode: 'color', color: COL[m[1]] })], [/背景.*白黒|人(?:だけ|物だけ).*(?:色|カラー)/, () => ({ op: 'cutout', clip: scope(), mode: 'bw' })], [/背景.*暗/, () => ({ op: 'cutout', clip: scope(), mode: 'dim' })], [/背景.*ぼか/, () => ({ op: 'cutout', clip: scope(), mode: 'blur' })], [/背景.*(?:消|透明|切り抜|削除|なく|抜)|(?:人|主役|商品)(?:だけ|を)?.*切り抜|切り抜いて/, () => (image() ? { op: 'removebg' } : { op: 'cutout', clip: scope(), mode: 'remove' })],
  // おまかせ
  [/自動.*(?:色|明るさ)|(?:色|明るさ).*(?:自動|整え|補正|直)|自動補正/, () => ({ op: 'autocolor', clip: 'all' })], [/おまかせ|お任せ|(?:いい|良い)感じ|自動で|編集して|まとめて$|テンポ.*よく|(?:Vlog|ブイログ)|(?:思い出|旅行|旅)(?:の(?:動画|ムービー)|ムービー|動画)/i, (m, t) => (image() ? { op: 'autocolor', clip: 'all' } : { op: 'auto', style: style_(t), title: first(clause)?.[0] })],
  // 消す
  [/(?:消して|消す|削除|外して|取って|なくして|いらない|カットして)/, (m, t) => { const ids = pointed(t); return ids?.length ? { op: 'delete', clips: ids } : null; }], [/(?:これ|それ|選択|選んだ).*(?:消|削除)|^(?:消して|削除)/, () => (S.sel.length ? { op: 'delete', clips: S.sel } : cannot('先に、消したいクリップを選んでください'))],
  // 色と雰囲気（ほかと組み合わせてよい）
  [/(?:フィルター|雰囲気|色)(?:を|は)?(?:全部)?(?:外|なし|元に|もとに|消)/, () => ({ op: 'look', clip: 'all', id: 'none' })], [/(赤|橙|オレンジ|黄色?|緑|水色|青|紫|ピンク)だけ(?:に|を|色|残)/, (m) => ({ op: 'pick', clip: scope(), hue: { 赤: 0, 橙: 28, オレンジ: 28, 黄: 52, 黄色: 52, 緑: 115, 水色: 185, 青: 215, 紫: 275, ピンク: 330 }[m[1]], width: 50, inv: true, set: { sat: -1 } })],
  [/(?:空|海|水)(?:を|の色を)(?:もっと)?(?:青|鮮やか|きれい|濃)/, () => ({ op: 'pick', clip: scope(), hue: 210, width: 70, set: { sat: 0.45, exp: -0.06 } })], [/(?:緑|葉|葉っぱ|草|木|森|芝)(?:を|の色を)(?:もっと)?(?:鮮やか|きれい|濃|深)/, () => ({ op: 'pick', clip: scope(), hue: 100, width: 80, set: { sat: 0.35, exp: -0.05 } })],
  [/(?:周り|まわり|四隅|ふち|周辺|端).*暗く|ビネット/, tone({ vig: -0.5 }), 1], [/白黒|モノクロ/, () => ({ op: 'look', clip: 'all', id: 'mono', amount: 1 }), 1], [/セピア/, () => ({ op: 'look', clip: 'all', id: 'sepia', amount: 0.9 }), 1],
  [/映画(?:っぽ|みたい|風|の(?:ような|雰囲気))|シネマ/, () => [{ op: 'look', clip: 'all', id: 'teal', amount: 0.75 }, ...(image() ? [] : [{ op: 'effect', id: 'letter', clip: 'all', amount: 0.8 }])], 1], [/フィルム(?:っぽ|風|カメラ)|レトロ|昔(?:っぽ|風|の)|昭和|懐かし/, () => [{ op: 'look', clip: 'all', id: 'neg', amount: 0.9 }, { op: 'effect', id: 'grain', ...whole(), amount: 0.35 }], 1], [/エモ/, () => [{ op: 'look', clip: 'all', id: 'summer', amount: 0.85 }, { op: 'effect', id: 'leak', ...whole(), amount: 0.35 }, { op: 'effect', id: 'grain', ...whole(), amount: 0.25 }], 1], [/おしゃれ|オシャレ|お洒落|洗練/, () => [{ op: 'look', clip: 'all', id: 'nordic', amount: 0.85 }], 1], [/かっこ(?:よ|い|良)|カッコ|クール/, () => [{ op: 'look', clip: 'all', id: 'teal', amount: 0.85 }, { op: 'color', clip: 'all', set: { contrast: 0.18, vig: -0.3 } }], 1], [/かわい|可愛/, () => [{ op: 'look', clip: 'all', id: 'pink', amount: 0.6 }, { op: 'color', clip: 'all', set: { exposure: 0.1, fade: 0.15 } }], 1], [/怖|こわ|ホラー|不気味/, () => [{ op: 'look', clip: 'all', id: 'thriller', amount: 0.9 }, { op: 'color', clip: 'all', set: { vig: -0.6, exposure: -0.12 } }], 1], [/さわやか|爽やか|透明感/, () => ({ op: 'look', clip: 'all', id: 'clear', amount: 0.9 }), 1], [/おいし|美味し|料理/, () => ({ op: 'look', clip: 'all', id: 'food', amount: 0.85 }), 1], [/夏(?:っぽ|らし|の)/, () => ({ op: 'look', clip: 'all', id: 'summer', amount: 0.85 }), 1], [/冬(?:っぽ|らし|の)/, () => ({ op: 'look', clip: 'all', id: 'winter', amount: 0.85 }), 1], [/夜(?:っぽ|らし|の(?:雰囲気|感じ|色))/, () => ({ op: 'look', clip: 'all', id: 'night', amount: 0.85 }), 1], [/夕(?:方|焼け|暮れ)/, () => ({ op: 'look', clip: 'all', id: 'gold', amount: 0.8 }), 1], [/チェキ|インスタント/, () => ({ op: 'look', clip: 'all', id: 'instant', amount: 0.9 }), 1],
  [/明るく/, tone({ exposure: 0.18, shadows: 0.16 }), 1], [/暗く/, (m, t) => (/周り|まわり|四隅|ふち|周辺|端|背景/.test(t) ? null : tone({ exposure: -0.2 })(m, t)), 1], [/鮮やか|あざやか|くっきり|はっきり|ビビッド/, tone({ vib: 0.32, contrast: 0.18, sat: 0.08 }), 1], [/暖か|あたたか|温か/, tone({ temp: 0.28 }), 1], [/青く|涼し|冷た|クール/, tone({ temp: -0.28 }), 1], [/美肌|肌/, tone({ skin: 0.55 }), 1], [/(?:やわらか|柔らか|ふんわり|淡く)/, tone({ contrast: -0.15, fade: 0.22, highlights: -0.1 }), 1], [/シャープ|鮮明/, tone({ sharp: 0.45 }), 1], [/色を?(?:薄く|落ち着)/, tone({ sat: -0.25 }), 1], [/コントラスト/, (m, t) => tone({ contrast: /下|弱|低/.test(t) ? -0.22 : 0.22 })(m, t), 1],
  [/ぼかし(?:て|を)|ピンぼけ/, tone({ blur: 0.35 }), 1],
];
/** 効果・フィルター・図形は、名前をそのまま書いても分かる */
const byName = (t) => {
  const put = /出し|出して|入れ|付け|つけ|置|追加|描|表示|のせ|載せ/.test(t), s = SHP.find(([r]) => r.test(t)); if (put && s && !/たくさん|いっぱい|降らせ|舞|飛ば/.test(t)) return { op: 'shape', id: s[1], start: image() ? 0 : S.t, dur: 3 };
  for (const k in FX) if (t.includes(FX[k][0])) return fxAt(k); const f = FXW.find(([r]) => r.test(t)); if (f && FX[f[1]]) return fxAt(f[1]);
  for (const k in LOOKS) if (t.includes(LOOKS[k][0])) return { op: 'look', clip: 'all', id: k, amount: 0.85 }; for (const k in SHAPES) if (put && t.includes(SHAPES[k][0])) return { op: 'shape', id: k, start: image() ? 0 : S.t, dur: 3 }; return null;
};

/** 1文ずつに分け、分かった操作と、分からなかった部分を返す */
export function local(text) {
  text = tidy(String(text)).replace(/[「『"]((?:えっ?と|えー+と?|あのー*|うーん|まあ|なんか)[ー、]*)[」』"]/g, '$1'); // 言いよどみは、入れる文字ではなく切る相手として読む
  const Q = [], back = (t) => t.replace(/[\uE100-\uE1FF]/g, (c) => Q[c.charCodeAt(0) - 0xe100]); text = text.replace(/[「『"][^」』"]*[」』"]/g, (m) => String.fromCharCode(0xe100 + Q.push(m) - 1)); // 「」の中では区切らない
  const ops = [], miss = [], key = (o) => JSON.stringify(o), parts = text.split(/[、。,\n!]+|(?<=して)(?=[^\uE100-\uE1FF].{3,})|(?<=(?:[けめしきれい]|[^\uE100-\uE1FF]っ)て)(?=(?!いう|感じ|書|[くほみあおも\uE100-\uE1FF]).{5,})|(?<!(?:入れ|付け|つけ|追加し|出し|書い|のせ|載せ)て)(?<=て)(?=[\uE100-\uE1FF](?:を|って|と|が))|(?<=て[\uE100-\uE1FF])(?=(?!を|って|と|が|の|に|は|も|で).{3,})/).map((x) => back(x).trim()).filter((x) => x.length > 1);
  for (const t of parts) {
    clause = t; const bare = t.replace(/[「『"][^」』"]*[」』"]/g, '「」'), hits = []; let done = false;
    for (const [rx, fn, mix] of RULES) { const m = rx.exec(/「/.test(rx.source) ? t : bare); if (!m || (mix && done)) continue; const r = fn(m, bare); if (!r) continue; for (const o of Array.isArray(r) ? r : [r]) if (o && !hits.some((x) => x.op === o.op && x.id === o.id && x.clip === o.clip && o.op !== 'color' && o.op !== 'cut')) hits.push(o); if (!mix) { done = true; break; } }
    if (!hits.length) { const o = byName(bare); if (o) hits.push(o); }
    if (!hits.length && !/^(?:お願い|よろしく|ください|それ(?:で|から)|あと|そして|次に)/.test(t)) miss.push(t);
    for (const o of hits) { const c = o.op === 'color' && ops.find((x) => x.op === 'color' && x.clip === o.clip); if (c) Object.assign(c.set, o.set); else if (!ops.some((x) => key(x) === key(o))) ops.push(o); }
  }
  return { ops, miss };
}
/** 編集ではなく、画面の操作を頼まれたとき。App のどの動きかを返す */
export function command(text) {
  const t = tidy(String(text)).trim().replace(/[。.!]+$/, ''); for (const [r, k] of [[/^(?:さっきの|今の|いまの|ひとつ|1つ)?(?:を|の編集を)?(?:元に戻し(?:て)?|もとに戻し(?:て)?|戻して|取り消し(?:て)?|取りやめて|undo)$/i, 'undo'], [/^(?:やり直して|やり直し|redo)$/i, 'redo'], [/^(?:動画を|画像を|これを|これで)?(?:書き出し(?:て)?|エクスポート(?:して)?|出力(?:して)?|完成(?:させて)?|保存(?:して)?|ダウンロード(?:して)?)$/, 'exportDialog'], [/^プロジェクトを保存(?:して)?$/, 'saveProject'], [/^(?:動画を)?(?:再生(?:して)?|流して|見せて|プレビュー(?:して)?)$/, 'play'], [/^(?:動画を)?(?:止めて|停止(?:して)?|ストップ|一時停止(?:して)?)$/, 'pause'], [/^(?:最初|頭|はじめ)(?:から(?:見せて|再生(?:して)?|見る)|に戻って)$/, 'top'], [/^(?:前回の)?続き(?:から|を開いて|をやる)?$/, 'resume'], [/^(?:こんにちは|こんばんは|おはよう(?:ございます)?|はじめまして|やあ|hello|hi)$/i, 'tips'], [/^(?:何が?できる(?:の)?|使い方|ヘルプ|help|できること)[?？]?$/i, 'help']]) if (r.test(t)) return k; return null;
}
