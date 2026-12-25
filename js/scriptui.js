// 「文字起こし」の画面と自動字幕。聞き取った言葉を読みながら、押して移動し、選んだ所を切る
import { $$, S, h, ico, emit, on, throttleFrame, toast, tc } from './util.js';
import { edit, get } from './project.js';
import { PANELS } from './panels.js';
import { captionsOf } from './export.js';
import { btn, note } from './ui.js';
import { LANGS, Speech, cancelSpeech, cutAt, cutFillers, cutWords, fillers, hear, heard, keepWords, lines, needHear, rangesOf, script, toCaptions, voiceClips } from './speech.js';
import { aiReady, polish } from './agent.js';

const re = () => emit('repanel');
let skip = true, style = 'caption';

// ---- 聞き取りの開始と途中経過 ----
/** 声を聞き取る。できたら true */
export async function listen() {
  if (Speech.busy) return false;
  if (!voiceClips().length) { toast(S.P.demo ? '見本には声が入っていません。話している動画を読み込んでください' : '声の入った動画がありません'); return false; }
  try { const r = await hear(); if (r === false) toast('話し声が見つかりませんでした'); return r === true; } catch (e) { toast(e.message); return false; }
}
export async function autoCaption() { if (!(await listen())) return; const n = toCaptions({ skip, preset: style }); toast(n ? `${n}枚の字幕を付けました` : '字幕にする言葉がありません'); re(); }

function progress() {
  const b = h('div', { class: 'hearing', role: 'status' }, h('div', { class: 'row' }, h('b', {}, Speech.step), btn('やめる', cancelSpeech, { cls: 'sm' })), h('div', { class: 'prog' }, h('i', { style: `width:${Speech.p * 100}%` })), h('p', { class: 'lv' }, Speech.text || '\u00a0'));
  return b;
}
let was = false;
on('speech', throttleFrame(() => {
  if (Speech.busy !== was) { was = Speech.busy; re(); return; }
  for (const e of $$('.hearing')) { e.querySelector('b').textContent = Speech.step; e.querySelector('.prog i').style.width = Speech.p * 100 + '%'; const l = e.querySelector('.lv'); l.textContent = Speech.text || '\u00a0'; }
}));
const lang = () => { const s = h('select', { 'aria-label': '話している言葉', onchange: () => { Speech.lang = s.value; re(); } }, LANGS.map(([v, t]) => h('option', { value: v, selected: Speech.lang === v }, t))); return h('label', { class: 'pick' }, h('span', {}, '話している言葉'), s); };
const SMALL = 'はじめての時だけ、聞き取る機能（約80MB）を読み込みます。聞き取りはこの端末の中で行います。';

// ---- 字幕の画面の先頭 ----
on('captionbox', (r) => {
  if (Speech.busy) return r.append(progress());
  const cs = captionsOf().length;
  r.append(btn(cs ? '話した内容から作り直す' : '話した内容を自動で字幕にする', autoCaption, { i: 'captions', cls: cs ? 'full' : 'pri big' }));
  if (!cs) r.append(lang(), h('button', { class: 'sws', role: 'switch', 'aria-checked': skip, onclick: (e) => { skip = !skip; e.currentTarget.setAttribute('aria-checked', skip); } }, h('span', {}, '「えっと」などを省く'), h('i')), note(SMALL));
  else r.append(btn('AIで誤変換を直す', fixAll, { i: 'wand-sparkles', cls: 'full' }));
});
/** 字幕の聞き間違いや変換ミスを、前後の文脈から直す */
async function fixAll(ev) {
  const b = ev?.currentTarget, cs = captionsOf(); if (!cs.length || b?.disabled) return; if (b) { b.disabled = true; b.lastChild.textContent = '読み直しています…'; }
  try {
    const fix = await polish(cs.map((c) => c.text.str)); const n = Object.keys(fix).length;
    if (n) edit('AIで誤変換を直す', () => { for (const i in fix) { const c = get(cs[i]?.id); if (c) c.text.str = fix[i]; } }); toast(n ? `${n}枚の字幕を直しました` : '直すところは見つかりませんでした');
  } catch (e) { toast(e.message); }
  re();
}

// ---- 文字起こし ----
const sel = new Set(); let anchor = null, q = '', ws = [], box = null, foot = null;
const idx = (k) => ws.findIndex((w) => w.k === k);
const pick = (a, b) => { sel.clear(); const [i, j] = [idx(a), idx(b)].sort((x, y) => x - y); for (let k = Math.max(0, i); k <= j; k++) sel.add(ws[k].k); mark(); };
function mark() { if (!box) return; for (const e of box.querySelectorAll('.w')) e.setAttribute('aria-pressed', sel.has(e.dataset.k)); bar(); }
function bar() {
  if (!foot) return; if (!sel.size) { foot.hidden = true; return; } const t = rangesOf([...sel], ws).reduce((s, [a, b]) => s + b - a, 0); foot.hidden = false;
  const grow = (d) => () => { const on_ = ws.map((w, i) => (sel.has(w.k) ? i : -1)).filter((i) => i >= 0), i = d < 0 ? on_[0] - 1 : on_[on_.length - 1] + 1; if (ws[i]) { sel.add(ws[i].k); mark(); } };
  foot.replaceChildren(h('div', { class: 'row' }, h('button', { class: 'ib', 'aria-label': '前の言葉も選ぶ', title: '前の言葉も選ぶ', onclick: grow(-1) }, ico('chevron-left')), h('span', {}, `${t.toFixed(1)}秒を選択中`), h('button', { class: 'ib', 'aria-label': '次の言葉も選ぶ', title: '次の言葉も選ぶ', onclick: grow(1) }, ico('chevron-right')), h('i', { class: 'sp' }), h('button', { class: 'ib', 'aria-label': '選択をやめる', onclick: () => { sel.clear(); mark(); } }, ico('x'))),
    h('div', { class: 'sweep' }, btn('ここを切る', () => { const d = cutWords([...sel]); sel.clear(); done(d); }, { i: 'scissors', cls: 'pri' }), btn('ここだけ残す', () => { const d = keepWords([...sel]); sel.clear(); done(d); }, { i: 'crop' })));
}
const done = (d) => { toast(d > 0.05 ? `${d.toFixed(1)}秒ぶんを切りました` : '切れる所がありませんでした'); emit('seek', S.t); draw(); };

function draw() {
  if (!box?.isConnected) return; ws = script(); for (const k of [...sel]) if (idx(k) < 0) sel.delete(k);
  const out = []; let p = null, prev = null; const f = q.trim().toLowerCase();
  const open = (w) => { p = h('div', { class: 'para' }, h('button', { class: 't', 'aria-label': `${tc(w.s)}から次の切れ目までを選ぶ`, title: 'この文を選ぶ', onclick: () => { const l = [...p_.querySelectorAll('.w')]; emit('seek', w.s + 0.01); pick(l[0].dataset.k, l[l.length - 1].dataset.k); } }, tc(w.s, 0)), h('p')); const p_ = p; out.push(p); };
  for (const w of ws) {
    const gap = prev ? w.s - prev.e : 0; if (!p || prev.end || prev.k.split(':')[0] !== w.k.split(':')[0] || gap > 1.6 || (prev.stop && p.lastChild.textContent.length > 26)) open(w);
    if (prev && gap > 0.8 && prev.c === w.c) { const a = prev, b = w; p.lastChild.append(h('button', { class: 'pz', title: 'この間を詰める', 'aria-label': `${gap.toFixed(1)}秒の間を詰める`, onclick: () => done(cutAt([[a.e + 0.12, b.s - 0.1]], '間を詰める')) }, `${gap.toFixed(1)}秒の間`)); }
    p.lastChild.append(h('button', { class: 'w' + (w.f ? ' f' : '') + (f && w.t.toLowerCase().includes(f) ? ' hit' : ''), data: { k: w.k }, 'aria-pressed': sel.has(w.k) }, w.t)); prev = w;
  }
  // 検索語が言葉をまたぐときも見つける
  if (f) { const all = ws.map((w) => w.t).join('').toLowerCase(); let at = 0; const es = [...out].flatMap((x) => [...x.querySelectorAll('.w')]), st = ws.map((w) => { const x = at; at += w.t.length; return x; }); for (let i = all.indexOf(f); i >= 0; i = all.indexOf(f, i + 1)) st.forEach((x, k) => { if (x < i + f.length && x + ws[k].t.length > i) es[k].classList.add('hit'); }); }
  const y = box.scrollTop; box.replaceChildren(...(out.length ? out : [note('ここに残っている言葉はありません。')])); box.scrollTop = y; mark(); now();
}
const now = throttleFrame(() => {
  if (!box?.isConnected || !ws.length) return; const i = ws.findLastIndex((w) => w.s <= S.t + 0.02), k = i >= 0 && S.t < ws[i].e + 0.25 ? ws[i].k : null, o = box.querySelector('.w.now'); if (o?.dataset.k === k) return; o?.classList.remove('now');
  const e = k && box.querySelector(`.w[data-k="${CSS.escape(k)}"]`); if (!e) return; e.classList.add('now'); if (S.playing) e.scrollIntoView({ block: 'nearest' });
});
on('time', now); on('change', throttleFrame(draw)); on('script', throttleFrame(draw));

/** 押す：その言葉へ移動して選ぶ。なぞる（スマホは長押ししてから）：続けて選ぶ */
function gestures(el) {
  let st = null, T; const at = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.w');
  el.addEventListener('pointerdown', (e) => { const w = e.target.closest('.w'); if (!w) return; st = { k: w.dataset.k, x: e.clientX, y: e.clientY, on: e.pointerType === 'mouse', mv: false, id: e.pointerId }; if (!st.on) T = setTimeout(() => { if (!st) return; st.on = st.mv = true; anchor = st.k; pick(st.k, st.k); navigator.vibrate?.(10); }, 340); });
  el.addEventListener('pointermove', (e) => { if (!st) return; const d = Math.hypot(e.clientX - st.x, e.clientY - st.y); if (!st.on) { if (d > 8) { clearTimeout(T); st = null; } return; } if (d > 5) st.mv = true; if (st.mv) { const w = at(e); if (w) { anchor = st.k; pick(st.k, w.dataset.k); } } });
  const up = (e) => { clearTimeout(T); if (!st) return; const { k, mv } = st; st = null; if (mv) return; if (e.type !== 'pointerup') return; if (e.shiftKey && anchor) return pick(anchor, k); const w = ws[idx(k)]; if (!w) return; const again = sel.size === 1 && sel.has(k); anchor = k; sel.clear(); if (!again) sel.add(k); mark(); emit('seek', w.s + 0.01); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('touchmove', (e) => { if (st?.on) e.preventDefault(); }, { passive: false }); el.addEventListener('contextmenu', (e) => e.preventDefault());
}

PANELS.script = { t: '文字起こし', i: 'text-cursor-input', lib: 1, tall: 1, render: (r) => {
  box = foot = null;
  if (Speech.busy) { r.append(progress()); return; }
  if (!heard()) { r.append(h('p', {}, '話した言葉が文章になり、いらない所を選んで切るだけで動画を編集できます。'), btn('話した言葉を文字にする', async () => { if (await listen()) re(); }, { i: 'audio-lines', cls: 'pri big' }), lang(), note(SMALL)); return; }
  const n = fillers().length, all = script(), gaps = all.map((w, i) => [all[i - 1], w]).filter(([p, w]) => p && p.c === w.c && w.s - p.e > 0.8), chip = (i, t, f) => h('button', { class: 'chip', onclick: f }, ico(i, 16), t);
  const s = h('input', { type: 'search', placeholder: '言葉を探す', value: q, 'aria-label': '言葉を探す', oninput: () => { q = s.value; draw(); box.querySelector('.hit')?.scrollIntoView({ block: 'nearest' }); } });
  r.append(h('div', { class: 'chips' }, chip('captions', '字幕にする', autoCaption),
    n ? chip('scissors-line-dashed', `言いよどみ${n}か所を切る`, () => { const x = cutFillers(); toast(`${x.n}か所、${x.cut.toFixed(1)}秒ぶんを切りました`); re(); }) : null,
    gaps.length ? chip('between-horizontal-start', `間${gaps.length}か所を詰める`, () => { const d = cutAt(gaps.map(([p, w]) => [p.e + 0.12, w.s - 0.1]), '間をまとめて詰める'); toast(`${d.toFixed(1)}秒ぶん詰めました`); re(); }) : null,
    chip('copy', '文章をコピー', () => navigator.clipboard.writeText(lines({ max: 60 }).map((l) => l.text).join('\n')).then(() => toast('文章をコピーしました'), () => toast('コピーできませんでした')))), s);
  if (needHear()) r.append(h('div', { class: 'row' }, h('span', { class: 'note' }, 'まだ聞き取っていない声があります'), h('i', { class: 'sp' }), btn('聞き取る', async () => { await listen(); re(); }, { cls: 'sm' })));
  box = h('div', { class: 'script' }); foot = h('div', { class: 'sfoot', hidden: true }); gestures(box); r.append(box, foot); requestAnimationFrame(draw);
} };
export { aiReady, lines };
