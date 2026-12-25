// Adobeとの連携：つないであるAdobeアカウントから素材を探し、取り込み、Adobe側で加工する
import { S, h, ico, dialog, emit, toast } from './util.js';
import { addAsset } from './media.js';
import { addAssets } from './actions.js';
import { asset, edit, get, selected } from './project.js';
import { btn, chips, note } from './ui.js';

const NAME = 'Adobe';
let mcp, inited, state = { scope: 'StockAsset', q: '', list: null, err: '', busy: false };
const conn = () => (mcp ||= window.claude?.use ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null));
const WHY = { needs_reauth: 'Adobeへのサインインが切れています。Claudeの設定の「コネクタ」でつなぎ直してください。', server_not_connected: 'Adobeがつながっていません。Claudeの設定の「コネクタ」からAdobeを追加すると使えます。', selection_required: '使うAdobeコネクタを選んでください。', not_in_manifest: 'このページでのAdobeの利用が許可されていません。', not_granted: 'このページでのAdobeの利用が許可されていません。', blocked_by_policy: 'この機能は今のアカウントでは使えません。', approval_required: 'Adobeの利用には許可が必要です。もう一度押して許可してください。', server_unavailable: 'Adobeが応答していません。少し待ってからお試しください。', response_too_large: '画像が大きすぎて受け取れませんでした。' };
class Say extends Error {}
async function call(tool, input = {}) {
  const m = await conn(); if (!m) throw new Say('この画面ではAdobeに接続できません。claude.ai かClaudeアプリで開くと使えます。');
  if (!inited && tool !== 'adobe_mandatory_init') { inited = m.callTool(NAME, 'adobe_mandatory_init', {}).catch((e) => { inited = null; throw e; }); await inited; }
  return m.callTool(NAME, tool, input);
}
const why = (e) => (e instanceof Say ? e.message : WHY[e?.code] || (e?.code === 'tool_error' ? `Adobeから：${String(e.message || '').slice(0, 140)}` : 'Adobeとのやりとりに失敗しました。もう一度お試しください。'));
function bytes(b64, type) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type }); }
async function picture(url, size) {
  const r = await call('asset_inline_preview', { presignedUrl: url, size }), im = (r.content || []).find((c) => c.type === 'image' && c.data);
  if (im) return bytes(im.data, im.mimeType || 'image/jpeg');
  const p = r.payload; const d = p && (p.base64 || p.data || p.image); if (typeof d === 'string') return bytes(d.replace(/^data:[^,]+,/, ''), p.mimeType || 'image/jpeg');
  throw new Say('画像を受け取れませんでした。');
}
/** 返り値のどこかにある画像のURLを探す */
function findUrl(o, keys = ['outputUrl', 'output_url', 'presignedAssetUrl', 'downloadUrl', 'download_url', 'presignedUrl', 'url']) {
  const q = [o]; while (q.length) { const x = q.shift(); if (!x || typeof x !== 'object') continue; for (const k of keys) if (typeof x[k] === 'string' && x[k].startsWith('https://')) return x[k]; q.push(...Object.values(x)); } return null;
}
const find = (o, k) => { const q = [o]; while (q.length) { const x = q.shift(); if (!x || typeof x !== 'object') continue; if (x[k] !== undefined) return x[k]; q.push(...Object.values(x)); } };

async function search(root) {
  if (state.busy) return; state.busy = true; state.err = ''; state.list = null; draw(root);
  try {
    const inp = { entityScope: state.scope, query: state.q || (state.scope === 'StockAsset' ? 'nature landscape' : ''), limit: 18, locale: 'ja-JP' };
    if (state.scope === 'StockAsset') inp.filters = { pricing: 'free', contentType: 'Photo', ...(S.P.h > S.P.w ? { orientation: 'portrait' } : S.P.w > S.P.h ? { orientation: 'landscape' } : {}) };
    if (state.scope === 'CCAsset') { inp.filters = { mediaType: ['image/jpeg', 'image/png'] }; inp.sortBy = 'modifyDate'; }
    const r = await call('asset_search', inp), l = r.payload?.assets || find(r.payload, 'assets') || [];
    state.list = l.filter((a) => typeof (a.renditionURL || a.renditionUrl) === 'string').map((a) => ({ id: String(a.id), name: String(a.name || '素材'), url: a.renditionURL || a.renditionUrl, src: a.sourceType, w: a.width, h: a.height }));
  } catch (e) { state.err = why(e); } finally { state.busy = false; draw(root); }
}
async function use(a, b) {
  const stock = state.scope === 'StockAsset';
  if (stock && !(await dialog({ title: 'Adobe Stockから取り込む', body: `「${a.name.slice(0, 60)}」を、あなたのAdobeアカウントで無料素材としてライセンスし、このプロジェクトに追加します。`, ok: 'ライセンスして追加' }))) return;
  b.disabled = true; b.classList.add('busy'); toast('Adobeから取り込んでいます');
  try {
    let url = a.url;
    if (stock) { const r = await call('asset_license_and_download_stock', { assetId: a.id, size: '2400' }); if (find(r.payload, 'confirmationRequired')) throw new Say('この素材は無料ではないため、取り込みを止めました。'); url = findUrl(r.payload); if (!url) throw new Say('ダウンロード先を受け取れませんでした。'); }
    const blob = await picture(url, 2400), as = await addAsset({ kind: 'image', name: a.name.slice(0, 40), blob, remote: url });
    addAssets([as]); emit('added'); toast('追加しました');
  } catch (e) { toast(why(e)); } finally { b.disabled = false; b.classList.remove('busy'); }
}
const JOBS = { bg: ['背景を削除', (u) => ['image_remove_background', { imageURI: u }]], tone: ['自動トーン補正', (u) => ['image_apply_auto_tone', { imageURIs: [u] }]], cine: ['シネマ調', (u) => ['image_apply_preset', { edits: [{ presetName: 'Style: Cinematic II - CN11', images: [u] }] }]], film: ['フィルム調', (u) => ['image_apply_preset', { edits: [{ presetName: 'Style: Vintage - VN03', images: [u] }] }]], bw: ['高コントラスト白黒', (u) => ['image_apply_preset', { edits: [{ presetName: 'B&W - B&W High Contrast', images: [u] }] }]] };
async function job(k, b) {
  const c = selected(), a = c && asset(c); if (!a?.remote) return; b.disabled = true; toast('Adobeで加工しています');
  try {
    const [t, inp] = JOBS[k][1](a.remote); let r = await call(t, inp), id;
    for (let i = 0; i < 20 && (id = find(r.payload, 'status') === 'working' && find(r.payload, 'taskId')); i++) r = await call('image_get_task_status', { taskId: id });
    const url = findUrl(r.payload); if (!url) throw new Say('加工後の画像を受け取れませんでした。');
    const n = await addAsset({ kind: 'image', name: `${a.name}（${JOBS[k][0]}）`, blob: await picture(url, 2400), remote: url });
    edit(`Adobe：${JOBS[k][0]}`, () => { get(c.id).asset = n.id; }); toast('加工した画像に差し替えました');
  } catch (e) { toast(why(e)); } finally { b.disabled = false; }
}
export function adobePanel(root) { draw(root); }
function draw(root) {
  if (!root.isConnected && root._was) return; root._was = true;
  const c = selected(), rem = c && asset(c)?.remote;
  const inp = h('input', { type: 'search', id: 'adobe-q', value: state.q, placeholder: state.scope === 'StockAsset' ? '例：海 夕日' : '名前や内容で探す', 'aria-label': 'Adobeの素材を探す', enterkeyhint: 'search', oninput: (e) => { state.q = e.target.value; } });
  root.replaceChildren(...[
    rem ? h('div', { class: 'list' }, h('h3', { style: 'margin:0' }, '選んだ写真をAdobeで加工'), h('div', { class: 'chips wrap' }, Object.entries(JOBS).map(([k, j]) => h('button', { class: 'chip', onclick: (e) => job(k, e.currentTarget) }, j[0])))) : null,
    chips([['StockAsset', 'Adobe Stock 無料'], ['LightroomAsset', 'Lightroom'], ['CCAsset', 'Creative Cloud']], () => state.scope, (v) => { state.scope = v; state.list = null; state.err = ''; draw(root); }),
    h('form', { class: 'row', onsubmit: (e) => { e.preventDefault(); inp.blur(); search(root); } }, inp, btn('探す', () => {}, { cls: 'pri' })),
    state.busy ? note('Adobeを探しています…') : null, state.err ? note(state.err) : null,
    state.list && !state.list.length ? note('見つかりませんでした。別の言葉でお試しください。') : null,
    state.list ? h('div', { class: 'cards wide' }, state.list.map((a) => { const im = h('span', { class: 'th' }, ico('image', 24)), b = h('button', { class: 'card', onclick: () => use(a, b) }, im, h('span', {}, a.name)); thumb(a, im); return b; })) : null,
    !state.list && !state.err && !state.busy ? note('Claudeにつないだ自分のAdobeアカウントを使います。写真を取り込むと、背景の削除やLightroomのプリセットもAdobe側で実行できます。') : null,
  ].filter(Boolean));
  root.querySelector('form .btn').type = 'submit';
}
const thumbs = new Map(); let q = [], n = 0;
function thumb(a, im) { const put = (u) => { im.replaceChildren(h('img', { src: u, alt: '', style: 'width:100%;height:100%;object-fit:cover' })); }; if (thumbs.has(a.id)) return put(thumbs.get(a.id)); q.push([a, put]); pump(); }
function pump() { while (n < 4 && q.length) { const [a, put] = q.shift(); n++; picture(a.url, 240).then((b) => { const u = URL.createObjectURL(b); thumbs.set(a.id, u); put(u); }).catch(() => {}).finally(() => { n--; pump(); }); } }
