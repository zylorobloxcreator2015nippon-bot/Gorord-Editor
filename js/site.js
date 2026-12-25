// サイト版だけの機能：電波がなくても開けるようにする、アプリとして入れる、ほかのアプリから素材を受け取る
import { S, dialog, h, toast } from './util.js';

const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** ホーム画面に置けるようにする。iPhoneは手順だけを案内する */
function installable(App) {
  if (installed()) return;
  if (ios) { App.install = () => dialog({ title: 'ホーム画面に追加', cancel: null, body: h('ol', { class: 'steps' }, h('li', {}, '画面の下か上にある共有ボタン（□に↑の印）を押す'), h('li', {}, '「ホーム画面に追加」を選ぶ'), h('li', {}, '右上の「追加」を押す')) }); return; }
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); App.install = async () => { await e.prompt(); const r = await e.userChoice.catch(() => null); if (r?.outcome === 'accepted') App.install = null; }; });
  addEventListener('appinstalled', () => { App.install = null; toast('アプリとして入りました'); });
}

/** 新しい版が届いたら知らせる。編集中の作品は、開き直したあとに自動で戻る */
async function offline({ busy, mode, dirty }) {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller, reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  let asked = false;
  const offer = () => { const w = reg.waiting; if (!w || !had) return; if (busy() || S.playing) { setTimeout(offer, 20000); return; } toast('新しい版があります', { label: '更新する', fn: () => { asked = true; if (dirty()) try { sessionStorage.setItem('maki-resume', mode()); } catch { /* 自動では戻せない */ } w.postMessage('skip'); } }); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  if (reg.waiting) setTimeout(offer, 9000);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); }); });
}

/** Androidの「共有」から届いたファイルを開く */
async function shared(openFiles) {
  if (!new URLSearchParams(location.search).has('shared')) return;
  history.replaceState(null, '', location.pathname);
  const c = await caches.open('maki-share'), l = [];
  for (const k of await c.keys()) { const r = await c.match(k), b = await r.blob(); l.push(new File([b], decodeURIComponent(r.headers.get('x-name') || '素材'), { type: r.headers.get('content-type') || b.type })); await c.delete(k); }
  if (l.length) await openFiles(l);
}

export async function init(ctx) {
  installable(ctx.App);
  window.launchQueue?.setConsumer(async (p) => { if (p.files?.length) ctx.openFiles(await Promise.all(p.files.map((f) => f.getFile()))); });
  await shared(ctx.openFiles).catch((e) => console.warn(e));
  await offline(ctx).catch(() => { /* 電波があるときは、そのまま使える */ });
}
