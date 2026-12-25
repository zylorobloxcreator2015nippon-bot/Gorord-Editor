// 文字と図形の描画。どちらも Canvas2D に描いてからテクスチャとして合成する
import { clamp, emit, EASE, mkCanvas, hex2rgb, mulberry, clone } from './util.js';

export const FONTS = [
  // [表示名, ファミリー, 太さ, 分類]
  ['角ゴシック', 'Noto Sans JP', 900, '定番'], ['角ゴ 中太', 'Noto Sans JP', 700, '定番'], ['丸ゴシック', 'M PLUS Rounded 1c', 800, '定番'], ['明朝', 'Shippori Mincho B1', 800, '定番'], ['やさしい丸', 'Zen Maru Gothic', 900, '定番'],
  ['極太', 'Dela Gothic One', 400, 'インパクト'], ['ロック', 'RocknRoll One', 400, 'インパクト'], ['荒々しい', 'Reggae One', 400, 'インパクト'], ['太マーカー', 'Potta One', 400, 'インパクト'], ['立体', 'Rampart One', 400, 'インパクト'], ['もちもち', 'Mochiy Pop One', 400, 'かわいい'],
  ['さくらんぼ', 'Cherry Bomb One', 400, 'かわいい'], ['丸文字', 'Hachi Maru Pop', 400, 'かわいい'], ['キウイ', 'Kiwi Maru', 500, 'かわいい'], ['マジック', 'Yusei Magic', 400, '手書き'], ['硬筆', 'Klee One', 600, '手書き'], ['てがき', 'New Tegomin', 400, '手書き'], ['筆', 'Yuji Syuku', 400, '和風'],
  ['アンチック', 'Zen Antique', 400, '和風'], ['デコ明朝', 'Kaisei Decol', 700, '和風'], ['ドット', 'DotGothic16', 400, 'レトロ'], ['スティック', 'Stick', 400, 'レトロ'], ['線路', 'Train One', 400, 'レトロ'],
  ['Bebas', 'Bebas Neue', 400, '欧文'], ['Anton', 'Anton', 400, '欧文'], ['Oswald', 'Oswald', 700, '欧文'], ['Playfair', 'Playfair Display', 800, '欧文'], ['Pacifico', 'Pacifico', 400, '欧文'], ['Marker', 'Permanent Marker', 400, '欧文'], ['Righteous', 'Righteous', 400, '欧文'],
];
const T = (o) => ({ font: 'Noto Sans JP', w: 900, size: 0.085, color: '#ffffff', align: 'center', lh: 1.28, ls: 0, strokes: [], ...o });
/** 文字スタイル [名前, style, anim] */
export const TEXT_PRESETS = {
  caption: ['字幕', T({ size: 0.058, w: 700, strokes: [{ w: 0.16, c: '#000000' }] })],
  outline: ['白黒ふち', T({ strokes: [{ w: 0.2, c: '#111111' }] })],
  variety: ['バラエティ', T({ font: 'Dela Gothic One', w: 400, size: 0.105, color: '#ffe14a', strokes: [{ w: 0.36, c: '#ffffff' }, { w: 0.22, c: '#d9261c' }], shadow: { x: 0, y: 0.06, b: 0.02, c: '#000000', o: 0.45 } }), { in: { id: 'pop', dur: 0.35 } }],
  shock: ['ドン！', T({ font: 'Reggae One', w: 400, size: 0.13, color: '#ffffff', strokes: [{ w: 0.3, c: '#000000' }, { w: 0.15, c: '#e2231a' }], extr: { d: 0.05, c: '#000000' } }), { in: { id: 'stamp', dur: 0.3 }, loop: { id: 'shake' } }],
  bar: ['ニュース帯', T({ size: 0.062, w: 900, bg: { c: '#c8102e', o: 1, px: 0.45, py: 0.22, r: 0 } }), { in: { id: 'wipe', dur: 0.4 } }],
  label: ['白ラベル', T({ hl: '#e0301e', size: 0.06, w: 700, color: '#1a1a1a', bg: { c: '#ffffff', o: 1, px: 0.42, py: 0.26, r: 0.22 } }), { in: { id: 'up', dur: 0.4 } }],
  marker: ['蛍光ペン', T({ hl: '#e0301e', size: 0.075, color: '#141414', bg: { c: '#ffe600', o: 1, px: 0.18, py: -0.02, r: 0.04, half: true } }), { in: { id: 'wipe', dur: 0.5 } }],
  cinema: ['映画字幕', T({ font: 'Shippori Mincho B1', w: 800, size: 0.058, ls: 0.16, shadow: { x: 0, y: 0.03, b: 0.25, c: '#000000', o: 0.7 } }), { in: { id: 'fade', dur: 0.8 }, out: { id: 'fade', dur: 0.6 } }],
  title: ['タイトル', T({ font: 'Shippori Mincho B1', w: 800, size: 0.12, ls: 0.12, shadow: { x: 0, y: 0.03, b: 0.35, c: '#000000', o: 0.45 } }), { in: { id: 'blur', dur: 0.9 }, out: { id: 'fade', dur: 0.5 } }],
  neon: ['ネオン', T({ font: 'M PLUS Rounded 1c', w: 800, size: 0.095, color: '#fff4fb', glow: { c: '#ff2f92', b: 0.5 }, strokes: [{ w: 0.05, c: '#ff5fb0' }] }), { in: { id: 'flicker', dur: 0.6 } }],
  pop: ['ポップ', T({ font: 'Mochiy Pop One', w: 400, size: 0.095, color: '#ff5b8a', strokes: [{ w: 0.3, c: '#ffffff' }], shadow: { x: 0.04, y: 0.06, b: 0, c: '#ff9fbc', o: 1 } }), { in: { id: 'bounce', dur: 0.6 }, loop: { id: 'wave' } }],
  gold: ['ゴールド', T({ font: 'Shippori Mincho B1', w: 800, size: 0.12, grad: ['#fff6cf', '#c98a1b', 90], strokes: [{ w: 0.08, c: '#4a2b05' }], shadow: { x: 0, y: 0.04, b: 0.12, c: '#000000', o: 0.6 } }), { in: { id: 'zoom', dur: 0.6 } }],
  solid3d: ['立体文字', T({ font: 'Dela Gothic One', w: 400, size: 0.12, color: '#ffffff', extr: { d: 0.13, c: '#1746c7' }, strokes: [{ w: 0.05, c: '#1746c7' }] }), { in: { id: 'pop', dur: 0.4 } }],
  brush: ['筆文字', T({ font: 'Yuji Syuku', w: 400, size: 0.15, shadow: { x: 0, y: 0.02, b: 0.2, c: '#000000', o: 0.6 } }), { in: { id: 'wipe', dur: 0.8 } }],
  vert: ['縦書き', T({ font: 'Shippori Mincho B1', w: 800, size: 0.085, vert: true, ls: 0.1, shadow: { x: 0, y: 0, b: 0.3, c: '#000000', o: 0.65 } }), { in: { id: 'type', dur: 1.2 } }],
  hand: ['手書き', T({ font: 'Yusei Magic', w: 400, size: 0.088, strokes: [{ w: 0.12, c: '#2b2b2b' }] }), { in: { id: 'type', dur: 0.8 } }],
  dot: ['ゲーム', T({ font: 'DotGothic16', w: 400, size: 0.075, color: '#ffffff', bg: { c: '#101b6b', o: 0.95, px: 0.5, py: 0.4, r: 0.12, bc: '#ffffff', bw: 0.06 }, align: 'left' }), { in: { id: 'type', dur: 1.2 } }],
  horror: ['ホラー', T({ font: 'Reggae One', w: 400, size: 0.12, color: '#b3000f', strokes: [{ w: 0.05, c: '#240003' }], glow: { c: '#ff0018', b: 0.3 } }), { loop: { id: 'shake' }, in: { id: 'flicker', dur: 0.8 } }],
  chalk: ['ミニマル', T({ font: 'Zen Maru Gothic', w: 900, size: 0.05, ls: 0.3 }), { in: { id: 'fade', dur: 0.6 } }],
  mag: ['マガジン', T({ font: 'Playfair Display', w: 800, size: 0.17, ls: -0.02 }), { in: { id: 'up', dur: 0.6 } }],
  poster: ['ポスター', T({ font: 'Anton', w: 400, size: 0.2, lh: 1.05, color: '#ffffff' }), { in: { id: 'chars', dur: 0.8 } }],
  karaoke: ['カラオケ', T({ size: 0.07, w: 900, strokes: [{ w: 0.18, c: '#101010' }], hl: '#ffd400' }), { loop: { id: 'karaoke' } }],
  talk: ['話題の字幕', T({ font: 'M PLUS Rounded 1c', w: 800, size: 0.075, strokes: [{ w: 0.22, c: '#101010' }], hl: '#ffe14a' }), { in: { id: 'pop', dur: 0.18 }, loop: { id: 'word' } }],
  cool: ['クール', T({ font: 'Noto Sans JP', w: 900, size: 0.1, grad: ['#ffffff', '#6fc3ff', 90], strokes: [{ w: 0.1, c: '#0a2a5e' }] }), { in: { id: 'left', dur: 0.4 } }],
  craft: ['クラフト', T({ hl: '#b3261e', font: 'Klee One', w: 600, size: 0.062, color: '#3c2a1a', bg: { c: '#d9b98a', o: 1, px: 0.5, py: 0.3, r: 0.02 } }), { in: { id: 'fade', dur: 0.4 } }],
};
export const ANIM_IN = { none: 'なし', fade: 'ふわっと', pop: 'ポン', up: '下から', down: '上から', left: '左から', right: '右から', zoom: 'ズーム', blur: 'ぼかし', bounce: '弾む', stamp: 'スタンプ', spin: '回転', wipe: '横に出る', type: 'タイプ', chars: '1文字ずつ', flicker: '点滅' };
export const ANIM_OUT = { none: 'なし', fade: 'ふわっと', pop: '縮む', up: '上へ', down: '下へ', left: '左へ', right: '右へ', zoom: '拡大', blur: 'ぼかし', wipe: '横に消える', type: '1文字ずつ' };
export const ANIM_LOOP = { none: 'なし', pulse: '鼓動', shake: 'ふるえる', swing: 'ゆれる', float: '浮かぶ', blink: '点滅', wave: '波打つ', karaoke: 'カラオケ', word: '話す言葉だけ' };
const CHAR_ANIMS = new Set(['type', 'chars', 'wave', 'karaoke', 'word']);

// ---- フォント ----
const fontState = new Map();
export function ensureFont(family, weight = 400, str = 'あア亜A1') {
  if (!family) return Promise.resolve();
  const key = family + weight;
  let st = fontState.get(key);
  if (!st) {
    st = { done: new Set() };
    fontState.set(key, st);
    st.css = new Promise((ok) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}:wght@${weight}&display=swap`;
      l.onload = () => ok(true); l.onerror = () => ok(false);
      document.head.append(l);
      setTimeout(() => ok(false), 8000);
    });
  }
  const s = [...new Set(str)].filter((c) => !st.done.has(c)).join('');
  if (!s) return Promise.resolve();
  return st.css.then(() => document.fonts.load(`${weight} 40px "${family}"`, s)).then((f) => {
    for (const c of s) st.done.add(c);
    if (f.length) { fontVer++; emit('font'); }
  }).catch(() => {});
}
export let fontVer = 0;

// ---- 文字組み ----
/** *強調* の印を外して、文字ごとの強調フラグを付ける */
export function parseMarks(str) {
  const out = []; let hl = false;
  for (const ch of [...String(str)]) { if (ch === '*' || ch === '＊') { hl = !hl; continue; } out.push({ ch, hl }); }
  return out;
}
export const plain = (s) => String(s || '').replace(/[*＊]/g, '');
const ROT = /[ー〜～…‥―—–\-（）()「」『』【】［］\[\]〈〉《》：:＝=→←]/;
const SMALL = /[、。，．]/, KO = /[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/;

let mctx;
function measure(font, ch) { mctx ||= mkCanvas(4, 4).getContext('2d'); if (mctx.font !== font) mctx.font = font; return mctx.measureText(ch).width; }

/** 前の言葉にくっつけず、1つの言葉として扱うひらがな */
export const STANDALONE = /^(この|その|あの|どの|こう|そう|どう|とても|すごく|もう|まだ|また|まず|さて|そして|それで|それ|これ|あれ|どれ|ここ|そこ|あそこ|でも|だから|だけど|けど|しかし|ただ|なので|じゃあ|では|はい|いや|うん|ええ|えっと|えーと|えー|あー|うーん|まあ|なんか|ちょっと|やっぱり|みなさん|みんな|こんにちは|おはよう|ありがとう|よろしく|すみません|ごめん|いつも|たぶん|ずっと|ほんと|ほんとに|本当に|ぜひ|つまり|例えば|たとえば|いちばん|きれい|おいしい|かわいい|うれしい|たのしい)/;
let wordSeg; const segs = (t) => { try { wordSeg ||= new Intl.Segmenter('ja', { granularity: 'word' }); return [...wordSeg.segment(t)]; } catch { return null; } };
const balanced = new Map();
/** 中央ぞろえの折り返し：行の長さをそろえ、言葉の途中では折らない。折る位置（文字の番号）を返す */
function breaks(gs, ls, maxW, key) {
  if (balanced.has(key)) return balanced.get(key); const n = gs.length, X = [0]; for (const g of gs) X.push(X[X.length - 1] + g.w + ls);
  const cost = new Array(n + 1).fill(12), chs = gs.map((g) => g.ch), at = [0]; for (const c of chs) at.push(at[at.length - 1] + c.length); const idx = new Map(at.map((x, i) => [x, i])), words = segs(chs.join(''));
  for (const w of words || []) { const i = idx.get(w.index); if (i !== undefined) cost[i] = /^[ぁ-ゖー]{1,4}$/.test(w.segment) && !STANDALONE.test(w.segment) ? 7 : 1.2; }
  for (let i = 1; i < n; i++) { const p = chs[i - 1], c = chs[i]; if (/[一-龠々]/.test(p) && /[一-龠々]/.test(c)) cost[i] = Math.max(cost[i], 6); if (/[0-9０-９]/.test(p)) cost[i] = Math.max(cost[i], 10); if (/[、。，．,.！？!?…・\s]/.test(p)) cost[i] = 0; if (SMALL.test(c) || KO.test(c) || /[」』）)ー！？!?…]/.test(c) || /[「『（(]/.test(p) || (/[A-Za-z0-9]/.test(c) && /[A-Za-z0-9]/.test(p))) cost[i] = 1e6; }
  const min = Math.ceil(X[n] / (maxW + ls)); let out = null;
  for (let L = Math.max(2, min); L <= min + 2 && !out; L++) {
    const goal = X[n] / L, B = Array.from({ length: L + 1 }, () => new Array(n + 1).fill(Infinity)), F = B.map((r) => r.map(() => 0)); B[0][0] = 0;
    for (let l = 1; l <= L; l++) for (let j = l; j <= n; j++) { if (j < n && l === L) continue; for (let i = l - 1; i < j; i++) { const w = X[j] - X[i] - ls; if (w > maxW || B[l - 1][i] === Infinity) continue; const v = B[l - 1][i] + (j < n ? cost[j] : 0) + ((w - goal) / maxW) ** 2 * 26; if (v < B[l][j]) { B[l][j] = v; F[l][j] = i; } } }
    if (B[L][n] < 1e5) { out = []; for (let l = L, j = n; l > 1; l--) { j = F[l][j]; out.unshift(j); } }
  }
  if (balanced.size > 300) balanced.clear(); balanced.set(key, out); return out;
}

/** 1文字ごとの位置を計算する。座標は中央が原点 */
function layoutText(s, fs, maxW) {
  const font = `${s.italic ? 'italic ' : ''}${s.w || 400} ${fs}px "${s.font}", "Hiragino Sans", "Noto Sans JP", sans-serif`;
  const chars = parseMarks(s.str), ls = (s.ls || 0) * fs, lh = (s.lh || 1.28) * fs, glyphs = [];
  let lines = [[]];
  for (const g of chars) {
    if (g.ch === '\n') { lines.push([]); continue; }
    const w = s.vert ? fs : measure(font, g.ch);
    const cur = lines[lines.length - 1], used = cur.reduce((a, b) => a + b.w + ls, 0);
    if (maxW && used + w > maxW && cur.length) {
      if (/[A-Za-z0-9]/.test(g.ch)) {   // 欧文は単語の途中で折らない
        let k = cur.length; while (k > 0 && /[A-Za-z0-9]/.test(cur[k - 1].ch)) k--;
        if (k > 0) { lines.push(cur.splice(k)); lines[lines.length - 1].push({ ...g, w }); continue; }
      }
      if (SMALL.test(g.ch) || KO.test(g.ch) || /[」』）)ー！？!?]/.test(g.ch)) { cur.push({ ...g, w }); continue; }
      lines.push([]);
    }
    lines[lines.length - 1].push({ ...g, w });
  }
  // 中央ぞろえは、段落ごとに行の長さをそろえ直す
  if (maxW && !s.vert && s.align === 'center') {
    const paras = [[]]; for (const g of chars) { if (g.ch === '\n') paras.push([]); else paras[paras.length - 1].push({ ...g, w: measure(font, g.ch) }); }
    const all = []; let ok = true; for (const p of paras) { if (p.reduce((a, b) => a + b.w + ls, -ls) <= maxW) { all.push(p); continue; } const b = p.length <= 160 ? breaks(p, ls, maxW, font + maxW.toFixed(1) + '|' + ls + p.map((g) => g.ch).join('')) : null; if (!b) { ok = false; break; } let k = 0; for (const j of [...b, p.length]) { all.push(p.slice(k, j)); k = j; } }
    if (ok) lines = all;
  }
  lines = lines.length ? lines : [[]];
  let W = 0, H = 0, i = 0;
  if (s.vert) {
    H = Math.max(...lines.map((l) => l.length * (fs + ls) - ls), fs); W = lines.length * lh;
    lines.forEach((l, li) => {
      const x = W / 2 - lh * (li + 0.5), h = l.length * (fs + ls) - ls;
      let y = s.align === 'left' ? -H / 2 : s.align === 'right' ? H / 2 - h : -h / 2;
      if (s.align === 'center' && lines.length > 1) y = -H / 2;
      for (const g of l) { glyphs.push({ ...g, i: i++, li, x, y: y + fs / 2, r: ROT.test(g.ch) ? 90 : 0, ox: SMALL.test(g.ch) ? fs * 0.6 : KO.test(g.ch) ? fs * 0.1 : 0, oy: SMALL.test(g.ch) ? -fs * 0.58 : KO.test(g.ch) ? -fs * 0.08 : 0, w: fs }); y += fs + ls; }
    });
  } else {
    const ws = lines.map((l) => l.reduce((a, b) => a + b.w + ls, -ls));
    W = Math.max(...ws, fs * 0.3); H = lines.length * lh;
    lines.forEach((l, li) => {
      let x = s.align === 'left' ? -W / 2 : s.align === 'right' ? W / 2 - ws[li] : -ws[li] / 2;
      for (const g of l) { glyphs.push({ ...g, i: i++, li, x: x + g.w / 2, y: -H / 2 + lh * (li + 0.5), r: 0, ox: 0, oy: 0 }); x += g.w + ls; }
    });
    if (s.curve) {   // 円弧に沿わせる
      const R = W / (s.curve * 3.2);
      for (const g of glyphs) { const a = g.x / R, rr = R - g.y; g.x = Math.sin(a) * rr; g.y = R - Math.cos(a) * rr - H * 0; g.r = (a * 180) / Math.PI; }
      const ys = glyphs.map((g) => g.y), xs = glyphs.map((g) => g.x), cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      for (const g of glyphs) g.y -= cy;
      H = Math.max(...ys) - Math.min(...ys) + lh; W = Math.max(...xs) - Math.min(...xs) + fs * 1.2;
    }
  }
  return { font, glyphs, W, H, fs, lines: lines.length, lineW: lines.map((l) => l.reduce((a, b) => a + b.w + ls, -ls)), lh };
}

/** 声に合わせて進む位置。c.kt は聞き取りから作った字幕が持つ [始まる秒, 終わる秒, 文字の割合の始, 終] の並び。なければ一定の速さで進む */
function spoken(c, u, d) {
  const k = c.kt; if (!k?.length || Math.abs((c.kd || 0) - c.dur) > 0.4) { const p = clamp(u / Math.max(0.3, d), 0, 1), w = Math.floor(p * 4) / 4; return { p, a: w, b: w + 0.25 }; }
  let j = 0; while (j < k.length - 1 && u >= k[j + 1][0]) j++; const [s, e, a, b] = k[j]; return { p: a + (b - a) * clamp((u - s) / Math.max(0.05, e - s), 0, 1), a: u < s - 0.02 ? -1 : a, b: u < s - 0.02 ? -1 : b };
}
/** アニメーションの状態。whole は四角形全体、per は1文字ごと */
export function animState(c, u, n = 1) {
  const st = { dx: 0, dy: 0, s: 1, r: 0, op: 1, blur: 0, clip: null, per: null };
  const A = c.anim || {};
  const apply = (id, x, out) => {        // x: 0→1 で現れきる
    const e = EASE.out(x), k = 1 - e, sg = out ? -1 : 1;
    switch (id) {
      case 'fade': st.op *= x; break;
      case 'pop': st.s *= out ? Math.max(0.001, e) : Math.max(0.001, EASE.back(x)); st.op *= clamp(x * 4, 0, 1); break;
      case 'up': st.dy += 0.08 * k * sg; st.op *= x; break;
      case 'down': st.dy -= 0.08 * k * sg; st.op *= x; break;
      case 'left': st.dx -= 0.22 * k; st.op *= clamp(x * 2, 0, 1); break;
      case 'right': st.dx += 0.22 * k; st.op *= clamp(x * 2, 0, 1); break;
      case 'zoom': st.s *= out ? 1 + 0.6 * k : 1 + 0.5 * k; st.op *= x; break;
      case 'blur': st.blur += k * 0.9; st.op *= clamp(x * 1.6, 0, 1); break;
      case 'bounce': st.dy -= 0.18 * (1 - EASE.bounce(x)); st.op *= clamp(x * 5, 0, 1); break;
      case 'stamp': st.s *= 1 + 1.8 * (1 - EASE.in(clamp(x * 1.6, 0, 1))); st.op *= clamp(x * 3, 0, 1); if (x > 0.62) st.dx += Math.sin(x * 60) * 0.006 * (1 - x) * 2.6; break;
      case 'spin': st.r += -200 * k; st.s *= Math.max(0.001, e); st.op *= clamp(x * 3, 0, 1); break;
      case 'wipe': st.clip = [out ? 1 - e : 0, out ? 1 : e]; break;
      case 'flicker': st.op *= x >= 1 ? 1 : (Math.sin(x * 47) > 0.1 || x > 0.85 ? 1 : 0.15) * clamp(x * 5, 0, 1); break;
      case 'type': st.per = (i) => ({ op: i < Math.floor(x * n + 0.001) ? 1 : 0 }); break;
      case 'chars': st.per = (i) => { const y = EASE.out(clamp((x * (n + 4) - i) / 4, 0, 1)); return { op: y, dy: (1 - y) * 0.5, s: 0.6 + 0.4 * y }; }; break;
    }
  };
  const d = c.dur || 1;
  if (A.in && A.in.id !== 'none' && A.in.id && u < A.in.dur) apply(A.in.id, clamp(u / Math.max(0.05, A.in.dur), 0, 1), false);
  if (A.out && A.out.id !== 'none' && A.out.id && u > d - A.out.dur) apply(A.out.id, clamp((d - u) / Math.max(0.05, A.out.dur), 0, 1), true);
  const sp = A.loop?.sp || 1, tt = u * sp;
  switch (A.loop?.id) {
    case 'pulse': st.s *= 1 + 0.05 * Math.abs(Math.sin(tt * 3.6)); break;
    case 'shake': { const k = Math.floor(tt * 16); st.dx += (Math.sin(k * 12.9) * 0.5) * 0.012; st.dy += (Math.cos(k * 7.7) * 0.5) * 0.012; break; }
    case 'swing': st.r += Math.sin(tt * 3) * 5; break;
    case 'float': st.dy += Math.sin(tt * 2) * 0.012; break;
    case 'blink': st.op *= 0.45 + 0.55 * (Math.sin(tt * 7) > -0.2 ? 1 : 0); break;
    case 'wave': { const p = st.per; st.per = (i) => { const q = p ? p(i) : {}; return { ...q, dy: (q.dy || 0) + Math.sin(tt * 5 - i * 0.55) * 0.1 }; }; break; }
    case 'karaoke': { const p = st.per, q = spoken(c, u, d - (A.out?.dur || 0) - 0.15); st.per = (i) => ({ ...(p ? p(i) : {}), hot: i / n < q.p }); break; }
    case 'word': { const p = st.per, q = spoken(c, u, d); st.per = (i) => { const on = (i + 0.5) / n > q.a && (i + 0.5) / n < q.b, r = p ? p(i) : {}; return { ...r, hot: on, s: (r.s || 1) * (on ? 1.06 : 1) }; }; break; }
  }
  return st;
}
export const isCharAnim = (c) => c.anim && [c.anim.in, c.anim.out, c.anim.loop].some((a) => a && CHAR_ANIMS.has(a.id));

function roundRect(g, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const rgba = (c, o) => { const [r, g, b] = hex2rgb(c); return `rgba(${r},${g},${b},${o})`; };

function paint(g, L, s, per) {
  const fs = L.fs;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.miterLimit = 2; g.font = L.font;
  const each = (fn, dx = 0, dy = 0) => {
    for (const q of L.glyphs) {
      const p = per ? per(q.i) : null;
      if (p && p.op === 0) continue;
      g.save();
      if (p && p.op !== undefined) g.globalAlpha *= p.op;
      g.translate(q.x + dx + (p?.dx || 0) * fs, q.y + dy + (p?.dy || 0) * fs);
      if (q.r) g.rotate((q.r * Math.PI) / 180);
      if (p?.s) g.scale(p.s, p.s);
      fn(q, p);
      g.restore();
    }
  };
  // 行全体を1回で描けるときは字詰めを保つ
  const b = s.bg;
  if (b && b.c) {
    g.fillStyle = rgba(b.c, b.o ?? 1);
    const px = (b.px ?? 0.4) * fs, py = (b.py ?? 0.2) * fs, r = (b.r ?? 0.2) * fs;
    if (b.half && !s.vert) L.lineW.forEach((w, i) => { const y = -L.H / 2 + L.lh * i, x = s.align === 'left' ? -L.W / 2 : s.align === 'right' ? L.W / 2 - w : -w / 2; roundRect(g, x - px, y + L.lh * 0.42, w + px * 2, L.lh * 0.48, r); g.fill(); });
    else { roundRect(g, -L.W / 2 - px, -L.H / 2 - py, L.W + px * 2, L.H + py * 2, r); g.fill(); if (b.bw) { g.lineWidth = b.bw * fs; g.strokeStyle = b.bc || '#ffffff'; const m = b.bw * fs * 1.1; roundRect(g, -L.W / 2 - px + m, -L.H / 2 - py + m, L.W + px * 2 - m * 2, L.H + py * 2 - m * 2, r); g.stroke(); } }
  }
  const outer = Math.max(0, ...(s.strokes || []).map((k) => k.w)) * fs;
  const body = () => each((q) => { if (outer) { g.lineWidth = outer; g.strokeText(q.ch, q.ox, q.oy); } g.fillText(q.ch, q.ox, q.oy); });
  if (s.glow) { g.save(); g.fillStyle = g.strokeStyle = s.glow.c; g.shadowColor = s.glow.c; for (const k of [1, 0.55, 0.25]) { g.shadowBlur = s.glow.b * fs * 1.6 * k; body(); } g.restore(); }
  if (s.shadow) {
    const o = s.shadow; g.save(); g.fillStyle = g.strokeStyle = rgba(o.c || '#000000', o.o ?? 0.6);
    if (o.b > 0.01) { const far = 9999; g.shadowColor = rgba(o.c || '#000000', o.o ?? 0.6); g.fillStyle = g.strokeStyle = o.c || '#000000'; g.shadowBlur = o.b * fs * 1.4; g.shadowOffsetX = far + o.x * fs; g.shadowOffsetY = o.y * fs; each((q) => { if (outer) { g.lineWidth = outer; g.strokeText(q.ch, q.ox, q.oy); } g.fillText(q.ch, q.ox, q.oy); }, -far, 0); } else each((q) => { if (outer) { g.lineWidth = outer; g.strokeText(q.ch, q.ox, q.oy); } g.fillText(q.ch, q.ox, q.oy); }, o.x * fs, o.y * fs);
    g.restore();
  }
  if (s.extr) { g.fillStyle = g.strokeStyle = s.extr.c; const n = Math.max(2, Math.ceil(s.extr.d * fs / 1.2)); for (let i = n; i > 0; i--) { const k = (i / n) * s.extr.d * fs; each((q) => { if (outer) { g.lineWidth = outer; g.strokeText(q.ch, q.ox, q.oy); } g.fillText(q.ch, q.ox, q.oy); }, k * 0.55, k); } }
  for (const k of [...(s.strokes || [])].sort((x, y) => y.w - x.w)) { g.strokeStyle = k.c; g.lineWidth = k.w * fs; each((q) => g.strokeText(q.ch, q.ox, q.oy)); }
  let fill = s.color || '#ffffff';
  each((q, p) => {
    if (p?.hot || q.hl) g.fillStyle = s.hl || '#ffd400';
    else if (s.grad) { const gr = g.createLinearGradient(0, -fs * 0.5, 0, fs * 0.5); gr.addColorStop(0, s.grad[0]); gr.addColorStop(1, s.grad[1]); g.fillStyle = gr; } else g.fillStyle = fill;
    g.fillText(q.ch, q.ox, q.oy);
  });
}

const cache = new Map();
/** 文字レイヤーの画像。{cv, w, h, ver, st} */
export function textImage(c, W, H, u, still = false) {
  const s = c.text, base = Math.min(W, H), fs = Math.max(4, s.size * base * (c.scale > 1 ? Math.min(3, c.scale) : 1));
  let ks = c.scale > 1 ? Math.min(3, c.scale) : 1;
  ensureFont(s.font, s.w, plain(s.str));
  const n = [...plain(s.str).replace(/\n/g, '')].length || 1;
  const st = still ? animState({ dur: 1e9 }, 1e6) : animState(c, u, n);
  let e = cache.get(c.id);
  const moving = !still && (st.clip || (st.per && isCharAnim(c)));
  const key = moving ? null : JSON.stringify(s) + fs.toFixed(1) + '|' + fontVer + '|' + (W | 0);
  if (e && key && e.key === key) { e.st = st; e.used = performance.now(); return e; }
  let L = layoutText(s, fs, s.vert ? 0 : (s.box || 0.9) * W * ks), pad = Math.ceil(fs * (0.35 + Math.max(0, ...(s.strokes || []).map((k) => k.w)) / 2 + (s.glow ? s.glow.b * 1.6 : 0) + (s.shadow ? s.shadow.b * 1.4 + Math.max(Math.abs(s.shadow.x), Math.abs(s.shadow.y)) : 0) + (s.extr ? s.extr.d : 0) + (s.bg ? Math.max(s.bg.px ?? 0.4, s.bg.py ?? 0.2) : 0) + (st.per ? 0.55 : 0)));
  if (L.W + pad * 2 > 4096 && !s.vert) { const q = 4090 / (L.W + pad * 2); ks *= q; pad = Math.floor(pad * q); L = layoutText(s, fs * q, (s.box || 0.9) * W * ks); }   // とても長い1行は、小さく描いて広げる
  const w = Math.min(4096, Math.ceil((L.W + pad * 2) / 2) * 2), hh = Math.min(4096, Math.ceil((L.H + pad * 2) / 2) * 2);
  if (!e) { e = { cv: mkCanvas(w, hh), ver: 0 }; cache.set(c.id, e); if (cache.size > 80) for (const [k, v] of cache) if (v.used < performance.now() - 20000) cache.delete(k); }
  const cv = e.cv;
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  const g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, hh);
  if (st.clip) { g.save(); g.beginPath(); const x0 = pad * 0.4, ww = w - x0 * 2; g.rect(x0 + ww * st.clip[0], 0, ww * (st.clip[1] - st.clip[0]), hh); g.clip(); }
  g.translate(w / 2, hh / 2);
  paint(g, L, s, st.per);
  if (st.clip) g.restore();
  Object.assign(e, { w: w / ks, h: hh / ks, bw: (L.W + (s.bg ? (s.bg.px ?? 0.4) * fs * 2 : 0)) / ks, bh: (L.H + (s.bg ? (s.bg.py ?? 0.2) * fs * 2 : 0)) / ks, ver: e.ver + 1, key, st, used: performance.now() });
  return e;
}
/** 右から左へ流れる文字の、横位置の動き。長さは実際の幅に合わせる */
export function flowX(c, W, H, d) { const e = textImage(c, W, H, 0, true), w = e.w / W / 2; return [{ t: 0, v: 0.5 + w, e: 'lin' }, { t: d, v: -0.5 - w, e: 'lin' }]; }
export async function fontsReady(clips) { await Promise.all(clips.flatMap((c) => (c.items ? c.items : [c])).filter((c) => c.text).map((c) => ensureFont(c.text.font, c.text.w, plain(c.text.str)))); }

/** スタイル一覧用の小さな見本 */
export function textSample(style, str, w, h, size) {
  const cv = mkCanvas(w, h), g = cv.getContext('2d'), s = { ...clone(style), str };
  ensureFont(s.font, s.w, str);
  let fs = size || h * 0.42, L = layoutText(s, fs, 0);
  const k = Math.min(1, (w * 0.86) / (L.W + (s.bg ? fs * 0.9 : fs * 0.3)), (h * 0.8) / (L.H + (s.bg ? fs * 0.4 : 0)));
  if (k < 1) { fs *= k; L = layoutText(s, fs, 0); }
  g.translate(w / 2, h / 2); paint(g, L, s, null);
  return cv;
}

// ---- 図形・スタンプ ----
export const SHAPES = {
  arrow: ['矢印', '#e8402a'], curve: ['手書き矢印', '#ffffff'], ring: ['丸で囲む', '#e8402a'], under: ['下線', '#ffd23f'], box: ['四角で囲む', '#ffd23f'], check: ['チェック', '#22b573'], cross: ['バツ', '#e8402a'], maru: ['マル', '#e8402a'],
  bang: ['！', '#ffd23f'], hatena: ['？', '#4aa8ff'], burst: ['爆発', '#ffd23f'], bubble: ['吹き出し', '#ffffff'], square: ['角吹き出し', '#ffffff'], think: ['もくもく', '#ffffff'], star: ['星', '#ffd23f'], heart: ['ハート', '#ff5b7f'], anger: ['怒り', '#e8402a'], sweat: ['汗', '#5bc0ff'], shine: ['キラッ', '#fff3b0'], note: ['音符', '#ffffff'],
  vrect: ['長方形', '#ff6040'], vell: ['楕円', '#ff6040'], vpoly: ['多角形', '#ff6040'], vline: ['直線', '#ff6040'], path: ['ペンの線', '#ff6040'], rect: ['四角', '#ffffff'], circle: ['円', '#ffffff'], tri: ['三角', '#ffffff'], line: ['線', '#ffffff'], ribbon: ['リボン', '#e8402a'], cursor: ['カーソル', '#ffffff'], tape: ['マステ', '#f2b8a0'], frame: ['写真枠', '#ffffff'],
};
/** p: 0〜1 で描き進む（手書き風の図形だけ） */
function drawShape(g, id, c1, c2, p) {
  g.lineCap = g.lineJoin = 'round'; g.fillStyle = g.strokeStyle = c1;
  if (id === 'vrect') { roundRect(g, -46, -30, 92, 60, 8); g.fill(); return; } if (id === 'vell') { g.beginPath(); g.ellipse(0, 0, 46, 32, 0, 0, 7); g.fill(); return; } if (id === 'vpoly') { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(Math.cos(i * 1.0472) * 44, Math.sin(i * 1.0472) * 44); g.closePath(); g.fill(); return; } if (id === 'vline') { g.lineWidth = 5; g.beginPath(); g.moveTo(-44, 0); g.lineTo(44, 0); g.stroke(); return; } if (id === 'path') { g.lineWidth = 6; g.stroke(new Path2D('M-44 24C-30-46 6-40 4 0S34 40 44-26')); return; }
  const line = (pts, w, k = p) => { let len = 0; const seg = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); len += d; } let left = len * k; g.lineWidth = w; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length && left > 0; i++) { const d = seg[i - 1], q = Math.min(1, left / (d || 1)); g.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * q, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * q); left -= d; } g.stroke(); };
  const poly = (pts) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.fill(); };
  const out = (fn, w = 7) => { g.save(); g.lineWidth = w * 2; g.strokeStyle = c2 || '#1a1a1a'; fn(); g.stroke(); g.restore(); fn(); g.fill(); };
  const path = (d) => new Path2D(d);
  switch (id) {
    case 'arrow': poly([[-46, -11], [8, -11], [8, -32], [48, 0], [8, 32], [8, 11], [-46, 11]]); break;
    case 'curve': { const a = []; for (let i = 0; i <= 30; i++) { const t = i / 30; const m = 1 - t; a.push([m * m * m * -44 + 3 * m * m * t * -30 + 3 * m * t * t * 6 + t * t * t * 36, m * m * m * 18 + 3 * m * m * t * 58 + 3 * m * t * t * 34 + t * t * t * -36]); } line(a, 7, Math.min(1, p * 1.25)); if (p > 0.78) { line([[36, -36], [15, -25]], 7, 1); line([[36, -36], [47, -15]], 7, 1); } break; }
    case 'ring': { const a = []; for (let i = 0; i <= 80; i++) { const t = i / 80, q = -2.2 + t * 7.1; a.push([Math.cos(q) * (44 - t * 3), Math.sin(q) * (30 + t * 5) + t * 2]); } line(a, 5.5); break; }
    case 'maru': g.lineWidth = 13; g.beginPath(); g.arc(0, 0, 38, -1.57, -1.57 + 6.284 * p); g.stroke(); break;
    case 'under': { const a = []; for (let i = 0; i <= 30; i++) a.push([-47 + i * 3.13, Math.sin(i * 0.5) * 1.5 + 1]); line(a, 12); break; }
    case 'box': line([[-46, -30], [46, -31], [47, 30], [-46, 31], [-46, -32]], 6); break;
    case 'check': line([[-34, 2], [-9, 28], [38, -30]], 15); break;
    case 'cross': line([[-32, -32], [32, 32]], 15, Math.min(1, p * 2)); if (p > 0.5) line([[32, -32], [-32, 32]], 15, p * 2 - 1); break;
    case 'bang': out(() => { g.beginPath(); g.moveTo(-11, -46); g.lineTo(11, -46); g.lineTo(6, 14); g.lineTo(-6, 14); g.closePath(); }, 4); out(() => { g.beginPath(); g.arc(0, 33, 10, 0, 7); }, 4); break;
    case 'hatena': g.font = '900 104px "Noto Sans JP",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.strokeStyle = c2 || '#1a1a1a'; g.strokeText('?', 0, 4); g.fillText('?', 0, 4); break;
    case 'burst': { const r = mulberry(7), a = []; for (let i = 0; i < 32; i++) { const q = (i / 32) * 6.2832, R = i % 2 ? 31 + r() * 4 : 43 + r() * 7; a.push([Math.cos(q) * R * 1.02, Math.sin(q) * R * 0.86]); } g.save(); g.fillStyle = c2 || '#1a1a1a'; poly(a.map(([x, y]) => [x * 1.07, y * 1.08])); g.restore(); poly(a); break; }
    case 'bubble': out(() => { g.beginPath(); g.ellipse(0, -6, 45, 31, 0, 1.9, 1.35 + 6.2832); g.lineTo(-20, 44); g.closePath(); }, 2.6); break;
    case 'square': out(() => { roundRect(g, -46, -34, 92, 56, 9); g.moveTo(-14, 22); g.lineTo(-18, 42); g.lineTo(6, 22); }, 2.6); break;
    case 'think': out(() => { g.beginPath(); for (const [x, y, r] of [[-24, -8, 19], [0, -19, 21], [24, -8, 19], [12, 8, 18], [-12, 8, 18]]) { g.moveTo(x + r, y); g.arc(x, y, r, 0, 7); } g.moveTo(-17, 34); g.arc(-22, 34, 5, 0, 7); g.moveTo(-29, 44); g.arc(-32, 44, 3, 0, 7); }, 2.6); break;
    case 'star': { const a = []; for (let i = 0; i < 10; i++) { const q = -1.5708 + (i * Math.PI) / 5, R = i % 2 ? 20 : 47; a.push([Math.cos(q) * R, Math.sin(q) * R + 3]); } poly(a); break; }
    case 'heart': g.fill(path('M0 40C-60 2-46-40-20-40-8-40 0-30 0-22 0-30 8-40 20-40 46-40 60 2 0 40Z')); break;
    case 'anger': g.lineWidth = 11; for (let i = 0; i < 4; i++) { g.save(); g.rotate((i * Math.PI) / 2); g.beginPath(); g.moveTo(9, -40); g.quadraticCurveTo(10, -10, 40, -9); g.stroke(); g.restore(); } break;
    case 'sweat': g.fill(path('M0-44C10-20 26-4 26 14A26 26 0 1 1-26 14C-26-4-10-20 0-44Z')); g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(-10, 16, 5, 10, 0.3, 0, 7); g.fill(); break;
    case 'shine': for (const [x, y, r] of [[-8, 6, 38], [28, -28, 17], [30, 28, 11]]) g.fill(path(`M${x} ${y - r}Q${x + r * 0.1} ${y - r * 0.1} ${x + r} ${y}Q${x + r * 0.1} ${y + r * 0.1} ${x} ${y + r}Q${x - r * 0.1} ${y + r * 0.1} ${x - r} ${y}Q${x - r * 0.1} ${y - r * 0.1} ${x} ${y - r}Z`)); break;
    case 'note': g.beginPath(); g.ellipse(-22, 32, 14, 11, -0.35, 0, 7); g.ellipse(24, 22, 14, 11, -0.35, 0, 7); g.fill(); poly([[-13, -32], [38, -44], [38, 22], [31, 22], [31, -24], [-6, -15], [-6, 32], [-13, 32]]); break;
    case 'rect': g.fillRect(-50, -32, 100, 64); break;
    case 'circle': g.beginPath(); g.arc(0, 0, 48, 0, 7); g.fill(); break;
    case 'tri': poly([[0, -42], [48, 40], [-48, 40]]); break;
    case 'line': line([[-49, 0], [49, 0]], 4); break;
    case 'ribbon': g.save(); g.globalAlpha *= 0.72; poly([[-50, -8], [-30, -8], [-30, 26], [-50, 26], [-42, 9]]); poly([[50, -8], [30, -8], [30, 26], [50, 26], [42, 9]]); g.restore(); g.fillRect(-38, -18, 76, 34); break;
    case 'cursor': g.save(); g.scale(1.5, 1.5); g.translate(-9, -14); { const q = path('M0 0V26L7 20 12 31 17 29 12 18H21Z'); g.lineWidth = 3.4; g.strokeStyle = c2 || '#1a1a1a'; g.stroke(q); g.fill(q); } g.restore(); break;
    case 'tape': { const a = [], b = []; for (let i = 0; i <= 7; i++) { a.push([-49 + (i % 2) * 3, -13 + i * 3.71]); b.push([49 - (i % 2) * 3, 13 - i * 3.71]); } g.globalAlpha *= 0.86; poly([...a, ...b]); g.fillStyle = 'rgba(255,255,255,.28)'; for (let i = 0; i < 9; i++) g.fillRect(-42 + i * 10.4, -13, 4, 26); break; }
    case 'frame': g.beginPath(); g.rect(-46, -50, 92, 100); g.rect(40, -44, -80, 74); g.fill('evenodd'); break;
    default: g.fillRect(-40, -40, 80, 80);
  }
}
const HAND = new Set(['curve', 'ring', 'maru', 'under', 'box', 'check', 'cross', 'line']);
/** ペンの点列を線にする。点は [x, y, 入る取っ手 x, y, 出る取っ手 x, y] */
export function tracePath(g, pts, closed, X, Y) { if (!pts?.length) return; const P = (q, i) => [X(q[i]), Y(q[i + 1])]; g.moveTo(...P(pts[0], 0)); const n = pts.length; for (let i = 1; i <= (closed ? n : n - 1); i++) { const a = pts[i - 1], b = pts[i % n], h1 = a.length > 4 ? [X(a[0] + a[4]), Y(a[1] + a[5])] : P(a, 0), h2 = b.length > 4 ? [X(b[0] + b[2]), Y(b[1] + b[3])] : P(b, 0); g.bezierCurveTo(...h1, ...h2, ...P(b, 0)); } if (closed) g.closePath(); }
export const VEC = new Set(['vrect', 'vell', 'vpoly', 'vline', 'path']);
/** 大きさ・塗り・線を細かく決められる図形 */
function vecImage(c, W, H, u, still) {
  const s = c.shape, m = Math.min(W, H), ks = Math.min(3, Math.max(1, c.scale)), st = still ? animState({ dur: 1e9 }, 1e6) : animState(c, u), k = m * ks, ww = Math.max(2, (s.w ?? 0.4) * k), hh = Math.max(2, (s.h ?? 0.24) * k), sw = (s.sw || 0) * k, pad = sw + 4 + (s.id === 'path' ? 0.02 * k : 0); let e = cache.get(c.id); const key = JSON.stringify(s) + [ww | 0, hh | 0].join(); if (e && e.key === key) { e.st = st; e.used = performance.now(); return e; }
  const w = Math.ceil(ww + pad * 2), h2 = Math.ceil(hh + pad * 2); if (!e) { e = { cv: mkCanvas(w, h2), ver: 0 }; cache.set(c.id, e); } const cv = e.cv; cv.width = Math.min(4096, w); cv.height = Math.min(4096, h2); const g = cv.getContext('2d'); g.translate(w / 2, h2 / 2); g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath();
  if (s.id === 'vrect') g.roundRect(-ww / 2, -hh / 2, ww, hh, (s.r || 0) * Math.min(ww, hh) * 0.5); else if (s.id === 'vell') g.ellipse(0, 0, ww / 2, hh / 2, 0, 0, Math.PI * 2); else if (s.id === 'vpoly') { const n = Math.max(3, s.n || 6), star = s.star || 0; for (let i = 0; i < n * (star ? 2 : 1); i++) { const q = -Math.PI / 2 + (i * Math.PI * 2) / (n * (star ? 2 : 1)), R_ = star && i % 2 ? 1 - star : 1; g.lineTo((Math.cos(q) * ww * R_) / 2, (Math.sin(q) * hh * R_) / 2); } g.closePath(); } else if (s.id === 'vline') { g.moveTo(-ww / 2, 0); g.lineTo(ww / 2, 0); } else tracePath(g, s.pts, s.closed, (x) => (x - 0.5) * ww, (y) => (y - 0.5) * hh);
  if (s.fill !== false && s.id !== 'vline' && !(s.id === 'path' && !s.closed)) { if (s.grad) { const a = ((s.ga || 0) * Math.PI) / 180, gr = g.createLinearGradient((-Math.sin(a) * ww) / 2, (-Math.cos(a) * hh) / 2, (Math.sin(a) * ww) / 2, (Math.cos(a) * hh) / 2); gr.addColorStop(0, s.c1 || '#ff6040'); gr.addColorStop(1, s.c3 || '#ffc93c'); g.fillStyle = gr; } else g.fillStyle = s.c1 || '#ff6040'; g.fill(); }
  if (sw || s.id === 'vline' || (s.id === 'path' && !s.closed)) { g.lineWidth = sw || 0.012 * k; g.strokeStyle = s.id === 'vline' || (s.id === 'path' && !s.closed) ? s.c1 || '#ff6040' : s.c2 || '#ffffff'; if (s.dash) g.setLineDash([g.lineWidth * 2.4, g.lineWidth * 2]); g.stroke(); if (s.head && s.id === 'vline') { const z = g.lineWidth * 3; g.setLineDash([]); g.beginPath(); g.moveTo(ww / 2 - z, -z * 0.8); g.lineTo(ww / 2, 0); g.lineTo(ww / 2 - z, z * 0.8); g.stroke(); } }
  Object.assign(e, { w: w / ks, h: h2 / ks, bw: ww / ks, bh: hh / ks, ver: e.ver + 1, key, st, used: performance.now() }); return e;
}
export function shapeImage(c, W, H, u, still = false) {
  if (VEC.has(c.shape.id)) return vecImage(c, W, H, u, still);
  const s = c.shape, size = Math.max(8, (s.size || 0.3) * Math.min(W, H) * Math.min(3, Math.max(1, c.scale)));
  const ks = Math.min(3, Math.max(1, c.scale)), st = still ? animState({ dur: 1e9 }, 1e6) : animState(c, u);
  const p = HAND.has(s.id) && !still && s.draw !== false ? clamp(u / 0.45, 0, 1) : 1;
  let e = cache.get(c.id);
  const key = JSON.stringify(s) + (size | 0) + '|' + p.toFixed(3);
  if (e && e.key === key) { e.st = st; e.used = performance.now(); return e; }
  const w = Math.ceil(size * 1.24), hh = w;
  if (!e) { e = { cv: mkCanvas(w, hh), ver: 0 }; cache.set(c.id, e); }
  if (e.cv.width !== w) { e.cv.width = w; e.cv.height = hh; }
  const g = e.cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, hh); g.translate(w / 2, hh / 2); g.scale(size / 100, size / 100);
  drawShape(g, s.id, s.c1 || SHAPES[s.id]?.[1] || '#ffffff', s.c2, EASE.io(p));
  Object.assign(e, { w: w / ks, h: hh / ks, bw: size / ks, bh: size / ks, ver: e.ver + 1, key, st, used: performance.now() });
  return e;
}
export function shapeSample(id, px) { const cv = mkCanvas(px, px), g = cv.getContext('2d'); g.translate(px / 2, px / 2); g.scale(px / 128, px / 128); drawShape(g, id, SHAPES[id][1], undefined, 1); return cv; }
export const dropTextCache = (id) => cache.delete(id);
