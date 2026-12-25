// 声を文字にする：クリップの声を聞き取り、字幕づくりと「文字で切る」編集に使う。音は端末の外に出ない
import { S, clamp, dialog, emit, h, round } from './util.js';
import { Store, asset, cutRanges, duration, edit, end, mains, srcPos, track } from './project.js';
import { voiceSegments } from './audio.js';
import { decodeAudio } from './media.js';
import { addCaptions } from './actions.js';
import { STANDALONE } from './text.js';

export const LANGS = [['ja', '日本語'], ['en', '英語'], ['zh', '中国語'], ['ko', '韓国語'], ['auto', '自動']];
export const Speech = { lang: 'ja', busy: false, step: '', p: 0, text: '', err: '' };
const say = (o) => { Object.assign(Speech, o); emit('speech'); };

// ---- 声の入ったクリップ ----
export const voiceClips = (P = S.P) => (P.kind === 'image' ? [] : P.clips.filter((c) => (c.type === 'video' || (c.type === 'audio' && !['bgm', 'sfx'].includes(c.role))) && c.vol !== 0 && !c.rev && !track(c.track, P)?.muted && !asset(c)?.noAudio && !asset(c)?.demo && !asset(c)?.synth).sort((a, b) => a.start - b.start));
/** 素材の時刻 → タイムラインの時刻 */
function toTl(c, t) {
  const p = clamp(t - c.in, 0, c.len); if (!c.curve) return c.start + p / (c.speed || 1);
  let a = 0, b = c.dur; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (srcPos(c, m) < p) a = m; else b = m; } return c.start + a;
}

// ---- 認識の働き手 ----
let W = null, seq = 0; const wait = new Map(); let stop = null, quit = null;
function worker() {
  if (W) return W; W = new Worker(new URL('./speech-worker.js', import.meta.url), { type: 'module' });
  W.onmessage = ({ data: d }) => { if (d.load !== undefined) { if (d.net) say({ step: `聞き取る機能を読み込んでいます　${Math.round(d.load / 1e6)} / ${Math.round(d.total / 1e6)}MB`, p: d.load / d.total }); return; } const j = wait.get(d.id); if (!j) return; if (d.started) { try { localStorage.setItem('maki-speech', '1'); } catch { /* 保存できない環境 */ } j.on?.(); } else if (d.text !== undefined) j.text?.(d.text); else { wait.delete(d.id); d.error ? j.ng(new Error(d.error)) : j.ok(d.r); } };
  W.onerror = (e) => { console.warn('speech', e.message); for (const j of wait.values()) j.ng(new Error('worker')); wait.clear(); free(); };
  return W;
}
function free() { W?.terminate(); W = null; }
const run = (pcm, o) => new Promise((ok, ng) => { const id = ++seq; wait.set(id, { ok, ng, on: o.on, text: o.text }); worker().postMessage({ id, pcm, lang: o.lang, prompt: o.prompt }, [pcm.buffer]); });
export function cancelSpeech() { stop = true; quit?.(new Error('cancel')); wait.clear(); free(); }
const had = () => { try { return !!localStorage.getItem('maki-speech'); } catch { return false; } };

/** 16kHz・モノラルに直す */
async function pcm16(buf, s, e) {
  const n = Math.max(20000, Math.ceil((e - s) * 16000) + 3200);
  try { const c = new OfflineAudioContext(1, n, 16000), b = c.createBufferSource(); b.buffer = buf; b.connect(c.destination); b.start(0, s, e - s); return (await c.startRendering()).getChannelData(0); } catch {
    const r = buf.sampleRate / 16000, d = buf.getChannelData(0), o = new Float32Array(n), i0 = s * buf.sampleRate; for (let i = 0; i < (e - s) * 16000; i++) { let v = 0, k = 0; for (let j = Math.floor(i0 + i * r); j < i0 + (i + 1) * r; j++) { v += d[j] || 0; k++; } o[i] = v / (k || 1); } return o;
  }
}
/** 声のある所だけを、30秒に収まるまとまりに分ける */
function chunks(a, s0, e0) {
  const list = []; const quietAt = (x, y) => { let b = x, m = 9; for (let i = Math.floor(x * 100); i < y * 100; i++) { const v = Math.max(a.peaks[i - 4] || 0, a.peaks[i] || 0, a.peaks[i + 4] || 0); if (v < m) { m = v; b = i / 100; } } return b; };
  for (const v of voiceSegments(a, { gap: 0.6, min: 0.15, pad: 0.2, sens: 0.7 })) { let s = Math.max(v.s, s0); const e = Math.min(v.e, e0); while (e - s > 27) { const m = quietAt(s + 17, s + 27); list.push([s, m]); s = m; } if (e - s > 0.2) list.push([s, e]); }
  const out = []; for (const [s, e] of list) { const l = out[out.length - 1]; if (l && e - l[0] <= 27 && s - l[1] < 2.2) l[1] = e; else out.push([s, e]); } return out;
}

// ---- 結果を「ひと息の言葉」ごとに分ける ----
const PUNCT = /[、。，．,.!?！？…：:；;]/;
const FILL = /^(?:え[ーぇ]*っ?と[ーぉ]*|え[ーぇ]+|あ[ーぁ]+|う[ーぅ]*ん*[ーぅ]+ん*|ん[ーぅん]+|あの[ーぉう]*|その[ーぉう]+|まあ|なんか|まー)$/;
const segmenter = (l) => { try { return new Intl.Segmenter(l === 'auto' ? 'ja' : l, { granularity: 'word' }); } catch { return null; } };
const BOGUS = /ご視聴(?:いただき)?(?:、)?ありがとう|チャンネル登録|字幕(?:視聴|作成|by)|最後までご視聴|thanks for watching|subscribe/i;
function phrases(r, off, a, lang) {
  const out = [], sg = segmenter(lang), cjk = !['en', 'ko'].includes(r.lang || lang), voice = voiceSegments(a, { gap: 0.12, min: 0.04, pad: 0.03, sens: 0.6 });
  for (const s of r.segs || []) {
    // 文字の途中で切れた断片をつなぎ、1文字ずつに時刻を割り当てる
    const dec = new TextDecoder('utf-8', { fatal: true }); let hex = '', t0 = null, txt = ''; const T = []; let ps = 0, pn = 0;
    for (const [w0, w1, d0, d1, p, hx] of s.t) {
      if (!hex) t0 = d1 > 0 ? d0 : w0; hex += hx; ps += p; pn++; let str; try { str = dec.decode(Uint8Array.from(hex.match(/../g) || [], (x) => parseInt(x, 16))); } catch { if (hex.length < 24) continue; str = ''; }
      hex = ''; const t1 = d1 > 0 ? d1 : w1, n = str.length; for (let i = 0; i < n; i++) T.push([off + (t0 + ((t1 - t0) * i) / n) / 100, off + (t0 + ((t1 - t0) * (i + 1)) / n) / 100]); txt += str;
    }
    const bare = txt.trim(); if (!bare || /^[\s(（\[【♪〜～]*(?:音楽|拍手|笑|♪)?[\s)）\]】♪〜～]*$/.test(bare)) continue; if (BOGUS.test(bare) && (ps / pn < 0.6 || s.ns > 0.3)) continue;
    // 単語 → 助詞や語尾をくっつけて、文節くらいの大きさに
    let at = 0; const words = sg ? [...sg.segment(txt)].map((x) => [x.segment, x.index]) : txt.split(cjk ? /(?<=[、。！？])|(?=[、。！？])/ : /(?<=\s)|(?=\s)/).map((x) => { const r_ = [x, at]; at += x.length; return r_; }); let cur = null; const push = () => { if (cur?.t.trim()) out.push(cur); cur = null; };
    for (const [w, i] of words) {
      const a0 = T[i]?.[0] ?? off, a1 = T[i + w.length - 1]?.[1] ?? a0;
      if (/^\s+$/.test(w)) { if (cur) cur.t += cjk ? '' : ' '; if (!cjk) push(); continue; }
      if (PUNCT.test(w[0]) && w.length < 3) { if (cur) { cur.t += w; if (/[。！？!?.．]/.test(w)) cur.end = 1; } push(); continue; }
      const tail = cur && cjk && /^[ぁ-ゖー]{1,4}$/.test(w) && !STANDALONE.test(w) && a0 - cur.e < 0.35 && !FILL.test(cur.t), digits = cur && /[0-9０-９]$/.test(cur.t) && !/^[ぁ-ゖ]/.test(w);
      if (tail || digits) { cur.t += w; cur.e = a1; } else { push(); cur = { t: w, s: a0, e: a1 }; }
    }
    push(); if (out.length) out[out.length - 1].stop = 1;
  }
  // 前後の無音を除いて、実際に声の出ている所に合わせる
  let k = 0; for (const p of out) { while (k < voice.length && voice[k].e <= p.s + 0.02) k++; let s = p.s, e = p.e; if (voice[k] && voice[k].s < p.e) s = Math.max(s, voice[k].s); for (let j = k; j < voice.length && voice[j].s < p.e; j++) e = Math.min(p.e, voice[j].e); p.s = round(Math.min(s, p.e - 0.05), 3); p.e = round(Math.max(e, p.s + 0.08), 3); }
  for (let i = 1; i < out.length; i++) if (out[i].s < out[i - 1].e) out[i - 1].e = Math.max(out[i - 1].s + 0.04, out[i].s);
  for (let i = 0; i < out.length; i++) { const p = out[i], b = p.t.replace(/[、。，．,.\s…]/g, ''); if (FILL.test(b) && (!/^(?:あの|まあ|なんか)$/.test(b) || /[、,]/.test(p.t) || (out[i + 1] && out[i + 1].s - p.e > 0.18))) p.f = 1; }
  return out;
}

// ---- 聞き取り ----
const covered = (a, s, e, lang) => a.asr && (a.asr.lang === lang) && a.asr.ranges.some(([x, y]) => x <= s + 0.3 && y >= e - 0.3);
const jobs = (lang = Speech.lang) => { const m = new Map(); for (const c of voiceClips()) { const l = m.get(c.asset) || m.set(c.asset, []).get(c.asset); l.push([c.in, c.in + c.len]); } const out = []; for (const [id, l] of m) { const a = S.assets.get(id); l.sort((x, y) => x[0] - y[0]); const u = []; for (const [s, e] of l) { const q = u[u.length - 1]; if (q && s - q[1] < 3) q[1] = Math.max(q[1], e); else u.push([s, e]); } for (const [s, e] of u) if (!covered(a, s, e, lang)) out.push({ a, s, e }); } return out; };
export const heard = () => voiceClips().some((c) => asset(c)?.asr);
export const needHear = () => jobs().length > 0;

/** はじめて使うときだけ、読み込む量を知らせて確かめる */
async function consent() { return had() || dialog({ title: '話した言葉を文字にします', body: h('div', {}, h('p', {}, 'はじめての時だけ、聞き取る機能（約80MB）を読み込みます。Wi‑Fiにつないでいるときがおすすめです。'), h('p', { class: 'dim' }, '聞き取りはこの端末の中で行い、声を外に送りません。')), ok: '読み込む' }); }

/** タイムラインで使っている声を全部聞き取る。できたら true、声がなければ false、読み込みを断ったら null、途中で止めたら 'stop' */
export async function hear({ onStep, lang = Speech.lang } = {}) {
  if (Speech.busy) return null; const vs = voiceClips(); if (!vs.length) return false;
  for (const c of vs) await decodeAudio(asset(c)); const list = jobs(lang); if (!list.length) return heard();
  const plan = list.flatMap((j) => (j.a.peaks ? chunks(j.a, j.s, j.e).map((c) => ({ ...j, c })) : [])); if (!plan.length) return false;
  if (!(await consent())) return null;
  stop = null; say({ busy: true, err: '', text: '', p: 0, step: '準備しています' }); const tell = () => onStep?.(Speech.step); const off = setInterval(tell, 300);
  const total = plan.reduce((x, { c }) => x + c[1] - c[0], 0), gone = new Promise((_, ng) => { quit = ng; }); gone.catch(() => {}); let done = 0, n = 0, rate = 0.35, tick = 0;
  try {
    const got = new Map(); let ctx = '';
    for (const { a, c: [s, e] } of plan) {
      const pcm = await pcm16(a.buffer, s, e), len = e - s; let t0 = 0; const show = (k) => { const v = Math.min(1, (done + len * k) / total); say({ step: `聞き取っています　${Math.round(v * 100)}%`, p: v }); }; clearInterval(tick); tick = setInterval(() => { if (t0) show(Math.min(0.96, (performance.now() - t0) / 1000 / (len * rate + 1))); }, 250);
      const r = await Promise.race([run(pcm, { lang, prompt: lang === 'ja' ? 'こんにちは。今日は、動画を撮りに来ました。' : '', on: () => { t0 = performance.now(); show(0); }, text: (t) => { ctx = (ctx + t).slice(-60); say({ text: ctx.trim() }); } }), gone]);
      if (t0 && len > 4) rate = (performance.now() - t0) / 1000 / len;
      const w = phrases(r, s, a, lang); n += w.length; (got.get(a) || got.set(a, []).get(a)).push(...w); done += len; t0 = 0;
    }
    for (const { a, s, e } of list) { const old = a.asr?.lang === lang ? a.asr : { lang, ranges: [], words: [] }, w = (got.get(a) || []).filter((x) => x.s >= s - 0.3 && x.s <= e + 0.3); a.asr = { lang, ranges: [...old.ranges.filter(([x, y]) => y < s || x > e), [round(s), round(e)]], words: [...old.words.filter((x) => x.s < s - 0.3 || x.s > e + 0.3), ...w].sort((x, y) => x.s - y.s) }; Store.saveSpeech(a); }
    say({ busy: false, p: 1, step: '', text: '' }); emit('script'); return n > 0 || heard();
  } catch (e) {
    const c = stop || e.message === 'cancel'; if (!c) console.error('speech', e); free(); wait.clear();
    say({ busy: false, step: '', text: '', err: c ? '' : /HTTP|fetch|network|load|size/i.test(e.message) ? '聞き取る機能を読み込めませんでした。通信を確かめて、もう一度お試しください。' : '途中で聞き取れなくなりました。ほかのアプリやタブを閉じて、もう一度お試しください。' }); if (c) return 'stop'; throw new Error(Speech.err);
  } finally { clearInterval(off); clearInterval(tick); quit = null; setTimeout(() => { if (!Speech.busy) free(); }, 20000); }
}

// ---- タイムライン上の言葉 ----
/** 今のタイムラインに残っている言葉を、順番に並べて返す */
export function script(P = S.P) {
  const out = [];
  for (const c of voiceClips(P)) { const a = asset(c), w = a?.asr?.words; if (!w) continue; w.forEach((p, i) => { const m = (p.s + p.e) / 2; if (m < c.in || m > c.in + c.len) return; out.push({ k: a.id + ':' + i, c: c.id, t: p.t, s: toTl(c, Math.max(p.s, c.in)), e: toTl(c, Math.min(p.e, c.in + c.len)), end: p.end, stop: p.stop, f: p.f }); }); }
  return out.sort((x, y) => x.s - y.s);
}
export const fillers = () => script().filter((w) => w.f);
const lenOf = (t) => { let n = 0; for (const ch of t) n += ch.codePointAt(0) < 0x2000 ? 0.55 : 1; return n; };
const clean = (t) => t.replace(/^[、。，．\s]+|[、。，．\s]+$/g, '').replace(/。/g, ' ').replace(/\s+/g, ' ');
/** 言葉を、読みやすい長さの行にまとめる */
export function lines({ skip = true, max } = {}, P = S.P) {
  const M = max || (P.h > P.w ? 18 : 24), all = script(P), out = []; let run_ = [], um = []; const ws = all.filter((w) => { if (skip && w.f) { um.push(w.k); return false; } w.um = um; um = []; return true; });
  const cost = (l, last) => { const n = lenOf(clean(l.map((w) => w.t).join(''))), w = l[l.length - 1]; if (n > M * 1.25 && l.length > 1) return 1e4 + n; const b = last ? 0 : w.end ? 0 : /[、,]$/.test(w.t.trim()) ? 1.2 : w.gap > 0.3 ? 1 : /(?:は|が|を|に|へ|と|で|も|から|まで|ので|けど|て|ば|たら|ます|です|した|よ|ね|の)$/.test(w.t) ? 4 : 9; return b + (n > M ? (n - M) * 3 : ((M * 0.72 - n) / M) ** 2 * 14) + 2; };
  const flush = () => { const n = run_.length; if (!n) return; const best = new Array(n + 1).fill(1e9), from = new Array(n + 1).fill(0); best[0] = 0; for (let i = 1; i <= n; i++) for (let j = i - 1; j >= 0 && i - j < 24; j--) { const v = best[j] + cost(run_.slice(j, i), i === n); if (v < best[i]) { best[i] = v; from[i] = j; } if (lenOf(run_.slice(j, i).map((w) => w.t).join('')) > M * 1.6) break; } const cut = []; for (let i = n; i > 0; i = from[i]) cut.unshift([from[i], i]); for (const [a, b] of cut) { const l = run_.slice(a, b); out.push({ s: l[0].s, e: l[l.length - 1].e, text: clean(l.map((w) => w.t).join('')), ks: l.flatMap((w) => [...w.um, w.k]), ws: l }); } run_ = []; };
  ws.forEach((w, i) => { const nx = ws[i + 1]; w.gap = nx ? nx.s - w.e : 9; run_.push(w); if (w.gap > 0.9 || (w.end && w.gap > 0.15)) flush(); }); flush();
  return space(out.filter((l) => l.text).map((l, i) => ({ ...l, id: 't' + (i + 1) })), P);
}
/** 出る時刻と消える時刻を、次の行と重ならない範囲で少し広げる */
const space = (l, P = S.P) => l.map((x, i) => { const nx = l[i + 1] ? l[i + 1].s - 0.06 : Math.max(x.e, duration(P)), s = Math.max(0, x.s - 0.06), N = x.text.length || 1; let k = 0; const kt = x.ws.map((w) => { const t = clean(w.t), i = Math.max(k, x.text.indexOf(t, k)); k = Math.min(N, i + t.length); return [round(w.s - s, 2), round(w.e - s, 2), round(i / N, 3), round(k / N, 3)]; }); return { ...x, kt, s: round(s, 3), e: round(Math.max(s + 0.12, Math.min(Math.max(x.e + 0.35, s + 0.7), nx - 0.005)), 3) }; });
/** 前に数えた行を、切ったあとのタイムラインの時刻に合わせ直す。一部だけ切られた行は残った言葉にする */
export function follow(list) {
  const left = new Map(script().map((w) => [w.k, w]));
  return space(list.map((l) => { const all = l.ks.map((k) => left.get(k)), w = all.filter((x) => x && !x.f); if (!w.length) return null; const part = w.length < l.ks.filter((k) => !wordOf(k)?.f).length; return { ...l, part, s: w[0].s, e: w[w.length - 1].e, ks: all.filter(Boolean).map((x) => x.k), ws: w, text: part ? clean(w.map((x) => x.t).join('')) : l.text }; }).filter(Boolean).sort((a, b) => a.s - b.s));
}
const wordOf = (k) => { const i = k.lastIndexOf(':'); return S.assets.get(k.slice(0, i))?.asr?.words[+k.slice(i + 1)]; };
/** 聞き取った言葉を字幕にする。fix: { t3: '直した文' } */
export function toCaptions({ preset = 'caption', fix = {}, skip = true, list } = {}) {
  const l = (list || lines({ skip })).map((x) => ({ ...x, text: String((x.part ? null : fix[x.id]) ?? x.text).trim() })).filter((x) => x.text); if (l.length) addCaptions(l, preset); return l.length;
}

// ---- 言葉で切る ----
/** 言葉のまとまりを、前後の間を残しすぎないように切れ目の時刻へ直す */
export function rangesOf(keys, ws = script()) {
  const on = new Set(keys), out = [];
  ws.forEach((w, i) => { if (!on.has(w.k)) return; const p = ws[i - 1], n = ws[i + 1], a = p && p.c === w.c ? (on.has(p.k) ? p.e : p.e + Math.min(0.12, Math.max(0, w.s - p.e) * 0.5)) : w.s - 0.05, b = n && n.c === w.c ? (on.has(n.k) ? n.s : Math.max(w.e, n.s - Math.min(0.1, Math.max(0, n.s - w.e) * 0.5))) : w.e + 0.08, l = out[out.length - 1]; if (l && a <= l[1] + 0.02) l[1] = Math.max(l[1], b); else out.push([Math.max(0, a), b]); });
  return out;
}
/** 切ったあと、聞き取りから作った字幕を残った言葉に合わせる。手で直した字幕の文は変えない */
function resync(P) {
  const left = new Map(script(P).map((w) => [w.k, w]));
  P.clips = P.clips.filter((c) => { if (c.role !== 'caption' || !c.ks) return true; const k = c.ks.filter((x) => left.has(x)), was = c.ks.filter((x) => !wordOf(x)?.f).length, is = k.filter((x) => !left.get(x).f).length; if (!is) return false; if (k.length < c.ks.length) { if (is < was && c.text.str === c.said) c.text.str = c.said = clean(k.map((x) => left.get(x)).filter((x) => !x.f).map((x) => x.t).join('')); c.ks = k; delete c.kt; } return true; });
}
export const cutAt = (list, label) => edit(label, (P) => { const d = cutRanges(list, label); if (d) resync(P); return d; }) || 0;
export const cutWords = (keys, label = '言葉で切る') => cutAt(rangesOf(keys), label);
export function keepWords(keys, label = 'ここだけ残す') {
  const D = Math.max(0, ...mains().map(end)) || duration(), R = rangesOf(keys).map(([a, b]) => [Math.max(0, a - 0.05), Math.min(D, b + 0.12)]); if (!R.length) return 0; const out = []; let t = 0;
  for (const [a, b] of R) { if (a - t > 0.05) out.push([t, a]); t = Math.max(t, b); } if (D - t > 0.05) out.push([t, D]); return cutAt(out, label);
}
export const cutFillers = () => { const f = fillers(); return f.length ? { n: f.length, cut: cutWords(f.map((w) => w.k), '言いよどみを切る') } : { n: 0, cut: 0 }; };
