// 命令の一覧。メニュー、キーボード、ツールバー、右クリックが、みんな同じ命令を呼ぶ
import { $, $$, S, h, ico, dialog, emit, on, toast } from './util.js';

export const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** id → { n: 名前, k: キー, f: 実行, i: アイコン, m: 使うモード } */
export const CMD = {};
export const cmd = (id, n, k, f, o = {}) => { CMD[id] = { n, k: k || '', f, ...o }; };
let user = {}; try { user = JSON.parse(localStorage.getItem('maki-keys') || '{}'); } catch { /* 保存できない環境 */ }
export const keyOf = (id) => user[id] ?? CMD[id]?.k ?? '';
export const run = (id, ...a) => { const c = CMD[id]; if (!c) return console.warn('命令がありません', id); return c.f(...a); };
const nice = (k) => (MAC ? k.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : k);
export const keyText = (id) => keyOf(id).split(' / ').map(nice).join(' / ');

const NAMED = { ' ': 'Space', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', delete: 'Delete', backspace: 'Backspace', home: 'Home', end: 'End', enter: 'Enter', escape: 'Esc', tab: 'Tab', pageup: 'PageUp', pagedown: 'PageDown' };
/** 押されたキー → 「Ctrl+Shift+K」の形 */
export function keyName(e) {
  let k = e.key; if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return ''; const low = k.toLowerCase(); let sh = e.shiftKey; k = NAMED[low] || (/^Key[A-Z]$/.test(e.code) && (e.altKey || e.ctrlKey || e.metaKey) ? e.code.slice(3) : k.length === 1 ? k.toUpperCase() : k); if (k.length === 1 && !/[A-Z0-9]/.test(k)) sh = false; if (/^Digit\d$/.test(e.code) && (sh || e.altKey)) k = e.code.slice(5);
  return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (sh ? 'Shift+' : '') + k;
}
let table = null; const rebuild = () => { table = {}; for (const id in CMD) for (const k of keyOf(id).split(' / ')) if (k) (table[(CMD[id].m || 'video') + ':' + k] ||= []).push(id); };
/** キーに割り当てた命令を実行する。見つかれば true */
export function runKey(e) { if (!table) rebuild(); const ids = table[S.mode + ':' + keyName(e)]; if (!ids) return false; for (const id of ids) { const c = CMD[id]; if (c.when && !c.when()) continue; c.f(); e.preventDefault(); return true; } return false; }

// ---- 小さなメニュー ----
let pop = null, popFrom = null;
export const closePop = () => { pop?.remove(); pop = null; popFrom = null; $$('#menubar button').forEach((b) => b.setAttribute('aria-expanded', 'false')); };
export const popOpen = () => !!pop;
export const popOwner = () => popFrom;
/** items: [[名前, 右に出す文字, 実行], 0（区切り）, '命令のid', { sub: 名前, items }] */
export function popMenu({ x, y, items, right, from, title }) {
  closePop(); popFrom = from || null; const list = h('div', { class: 'pop', role: 'menu' }), put = (its, tt) => {
    list.replaceChildren(...[tt ? h('button', { class: 'bk', onclick: (e) => { e.stopPropagation(); put(items, title); } }, h('span', {}, '‹ ' + tt)) : title ? h('p', { class: 'pt' }, title) : null].filter(Boolean), ...its.map((q) => {
      if (!q) return h('hr'); if (typeof q === 'string') { const c = CMD[q]; if (!c) { console.warn('命令がありません', q); return h('hr'); } const on_ = c.on?.(); q = [c.n, on_ === undefined ? keyText(q) : on_ ? '✓' : '', c.f, c.when ? !c.when() : false]; }
      if (q.sub) return h('button', { role: 'menuitem', 'aria-haspopup': 'menu', onclick: (e) => { e.stopPropagation(); put(q.items, q.sub); fit(); } }, h('span', {}, q.sub), h('kbd', {}, '›'));
      return h('button', { role: 'menuitem', disabled: !!q[3], onclick: () => { closePop(); q[2]?.(); } }, h('span', {}, q[0]), h('kbd', {}, q[1] || ''));
    })); };
  put(items); pop = list; document.body.append(list);
  const fit = () => { const r = list.getBoundingClientRect(), W = innerWidth, H = innerHeight; let l = right ? x - r.width : x, t = y; l = Math.max(6, Math.min(l, W - r.width - 6)); if (t + r.height > H - 6) t = Math.max(6, Math.min(y - 8 - r.height > 40 && !from ? y - 8 - r.height : H - r.height - 6, H - r.height - 6)); list.style.left = l + 'px'; list.style.top = t + 'px'; }; fit();
}
on('popmenu', popMenu);
addEventListener('pointerdown', (e) => { if (pop && !e.target.closest('.pop,#menubar')) { closePop(); } }, true);
addEventListener('blur', () => closePop());

// ---- キーの割り当てを変える ----
export async function keyDialog() {
  const list = h('div', { class: 'klist' }), find = h('input', { type: 'search', placeholder: '命令やキーを探す', 'aria-label': '命令やキーを探す', oninput: () => fill() }); let wait = null;
  const fill = () => { const q = find.value.trim().toLowerCase(), used = {}; for (const id in CMD) if ((CMD[id].m || 'video') === S.mode) for (const k of keyOf(id).split(' / ')) if (k) used[k] = (used[k] || 0) + 1; list.replaceChildren(...Object.entries(CMD).filter(([id, c]) => (c.m || 'video') === S.mode && c.n && (!q || (c.n + keyOf(id)).toLowerCase().includes(q))).map(([id, c]) => { const dup = keyOf(id).split(' / ').some((k) => used[k] > 1 && !c.when); return h('div', { class: 'krow' + (dup ? ' dup' : '') }, h('span', {}, c.n), h('button', { class: 'btn sm', 'aria-label': `${c.n}のキー`, onclick: (e) => { wait?.b && (wait.b.textContent = keyText(wait.id) || '—'); wait = { id, b: e.currentTarget }; wait.b.textContent = 'キーを押す'; } }, keyText(id) || '—'), user[id] !== undefined ? h('button', { class: 'ib s', title: '元のキーに戻す', 'aria-label': '元のキーに戻す', onclick: () => { delete user[id]; keep(); fill(); } }, ico('undo-2', 15)) : h('i')); })); };
  const keep = () => { table = null; try { localStorage.setItem('maki-keys', JSON.stringify(user)); } catch { /* その場限り */ } emit('keys'); };
  const grab = (e) => { if (!wait) return; e.preventDefault(); e.stopPropagation(); const k = keyName(e); if (!k) return; if (k === 'Esc') { wait = null; fill(); return; } user[wait.id] = k === 'Backspace' || k === 'Delete' ? '' : k; wait = null; keep(); fill(); }; addEventListener('keydown', grab, true); fill();
  const r = await dialog({ title: 'キーボード操作', cancel: '全部を元に戻す', ok: '閉じる', body: h('div', { class: 'kbox' }, find, h('p', { class: 'note' }, 'キーの所を押してから新しいキーを押すと、割り当てが変わります。Deleteで割り当てなしになります。'), list) }); removeEventListener('keydown', grab, true); if (r === false && Object.keys(user).length) { user = {}; keep(); toast('キーを元に戻しました'); }
}
export { $ };
