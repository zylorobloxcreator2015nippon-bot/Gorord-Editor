// Gorordを、電波がない場所でも開けるようにする。版が変わると、古い写しは自動で消える
const VERSION = '129365342bc6', FILES = ["./", "./css/app.css", "./demo/city.mp4", "./demo/sea.mp4", "./demo/snow.mp4", "./favicon.ico", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon.svg", "./icons/maskable-512.png", "./js/actions.js", "./js/adobe.js", "./js/agent.js", "./js/analyze.js", "./js/audio.js", "./js/bin.js", "./js/cmd.js", "./js/color.js", "./js/cut.js", "./js/demo.js", "./js/denoise-worker.js", "./js/dock.js", "./js/edits.js", "./js/export.js", "./js/exportui.js", "./js/flow.js", "./js/fxctl.js", "./js/fxui.js", "./js/gl.js", "./js/grade2.js", "./js/graphics.js", "./js/icons.js", "./js/image.js", "./js/inpaint.js", "./js/interchange.js", "./js/main.js", "./js/media.js", "./js/mix.js", "./js/monitor.js", "./js/panels.js", "./js/phrases.js", "./js/project.js", "./js/render.js", "./js/scriptui.js", "./js/seq.js", "./js/shaders.js", "./js/shaders2.js", "./js/shell.js", "./js/site.js", "./js/soundui.js", "./js/source.js", "./js/speech-worker.js", "./js/speech.js", "./js/stage.js", "./js/text.js", "./js/timeline.js", "./js/ui.js", "./js/util.js", "./js/zip.js", "./manifest.webmanifest", "./vendor/asr.js", "./vendor/asr.wasm", "./vendor/gifenc.esm.js", "./vendor/licenses.txt", "./vendor/mediabunny-aac-encoder.min.js", "./vendor/mediabunny-mp3-encoder.min.js", "./vendor/mediabunny.min.js", "./vendor/tf-backend-webgl.min.js", "./vendor/tf-core.min.js"];
const SHELL = `maki-${VERSION}`, MODELS = 'maki-models-1', FONTS = 'maki-fonts-1', SHARE = 'maki-share', KEEP = [SHELL, MODELS, FONTS, SHARE];

self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))))));
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('maki-') && !KEEP.includes(k)) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });

const ok = (r) => r && (r.ok || r.type === 'opaque');
/** 写しがあればそれを、なければ取りに行って写しを残す */
async function keep(name, req) {
  const c = await caches.open(name), hit = await c.match(req); if (hit) return hit;
  const r = await fetch(req); if (ok(r) && r.status !== 206) await c.put(req, r.clone()).catch(() => { /* 空きがない */ }); return r;
}
/** 先に写しを返し、裏で新しくする */
async function fresh(e, name) {
  const c = await caches.open(name), hit = await c.match(e.request), get = fetch(e.request).then((r) => { if (ok(r)) c.put(e.request, r.clone()).catch(() => {}); return r; });
  if (hit) { e.waitUntil(get.catch(() => {})); return hit; } return get;
}
/** ほかのアプリの「共有」から届いたファイルを預かり、開いた画面に渡す */
async function take(req) {
  const c = await caches.open(SHARE), f = await req.formData(), l = f.getAll('media').filter((x) => x instanceof File && x.size);
  for (const k of await c.keys()) await c.delete(k);
  await Promise.all(l.map((x, i) => c.put(`./shared/${i}`, new Response(x, { headers: { 'content-type': x.type || 'application/octet-stream', 'x-name': encodeURIComponent(x.name) } }))));
  return Response.redirect(l.length ? './?shared=1' : './', 303);
}
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url), root = new URL('./', self.location), here = u.origin === root.origin && u.pathname.startsWith(root.pathname), path = here ? u.pathname.slice(root.pathname.length) : '';
  if (q.method === 'POST' && here && path === 'share') { e.respondWith(take(q)); return; }
  if (q.method !== 'GET' || q.headers.has('range')) return;
  if (here) {
    if (path.startsWith('models/')) { e.respondWith(keep(MODELS, q)); return; }
    const key = path === '' || path === 'index.html' ? './' : FILES.includes('./' + path) ? './' + path : null;
    if (key) e.respondWith(caches.open(SHELL).then((c) => c.match(key)).then((r) => r || fetch(q)));
  } else if (u.host === 'fonts.googleapis.com') e.respondWith(fresh(e, FONTS)); else if (u.host === 'fonts.gstatic.com') e.respondWith(keep(FONTS, q));
});
