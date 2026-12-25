// 音声認識の働き手（Web Worker）。whisper.cpp を WebAssembly で動かし、16kHzの音を文字と時刻にする。
// 通信するのは最初のモデルの読み込みだけで、音はこの端末から出ない
import load from '../vendor/asr.js';

const PARTS = 15, PART = 4194240, SIZE = 59707625, KEY = 'base-q5_1/';
const lenOf = (i) => Math.min(PART, SIZE - i * PART);

// ---- 端末への保存（2回目からは読み込みなし） ----
const open = () => new Promise((ok, ng) => { const r = indexedDB.open('maki-speech', 1); r.onupgradeneeded = () => r.result.createObjectStore('parts'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
let db = null;
const tx = (mode, fn) => new Promise((ok, ng) => { const t = db.transaction('parts', mode), q = fn(t.objectStore('parts')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ng(t.error); });

const TABLE = new Uint8Array(128); for (let i = 0; i < 64; i++) TABLE['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.charCodeAt(i)] = i;
/** base64 の1行を out の o 番目から書き込み、書いた長さを返す */
function decode(s, out, o) {
  if (Uint8Array.fromBase64) { const b = Uint8Array.fromBase64(s); out.set(b, o); return b.length; }
  let n = s.length; while (s[n - 1] === '=') n--;
  let i = 0, w = o;
  for (; i + 3 < n; i += 4) { const v = (TABLE[s.charCodeAt(i)] << 18) | (TABLE[s.charCodeAt(i + 1)] << 12) | (TABLE[s.charCodeAt(i + 2)] << 6) | TABLE[s.charCodeAt(i + 3)]; out[w++] = v >> 16; out[w++] = (v >> 8) & 255; out[w++] = v & 255; }
  if (n - i >= 2) { const v = (TABLE[s.charCodeAt(i)] << 18) | (TABLE[s.charCodeAt(i + 1)] << 12) | (n - i > 2 ? TABLE[s.charCodeAt(i + 2)] << 6 : 0); out[w++] = v >> 16; if (n - i > 2) out[w++] = (v >> 8) & 255; }
  return w - o;
}
async function part(i, onBytes) {
  if (db) { const b = await tx('readonly', (s) => s.get(KEY + i)).catch(() => null); if (b?.byteLength === lenOf(i)) { onBytes(b.byteLength, false); return new Uint8Array(b); } }
  let err;
  for (let k = 0; k < 3; k++) {
    let got = 0;
    try {
      const r = await fetch(new URL(`../models/speech/${String(i + 1).padStart(2, '0')}.json`, import.meta.url)); if (!r.ok) throw new Error('HTTP ' + r.status);
      let text = '';
      if (r.body?.getReader) { const rd = r.body.getReader(), dec = new TextDecoder(), l = []; for (;;) { const { done, value } = await rd.read(); if (done) break; const n = Math.min(lenOf(i) - got, Math.round(value.length * 0.75)); got += n; onBytes(n, true); l.push(dec.decode(value, { stream: true })); } text = l.join(''); } else text = await r.text();
      const out = new Uint8Array(lenOf(i)); let o = 0; for (const s of JSON.parse(text)) o += decode(s, out, o);
      if (o !== lenOf(i)) throw new Error('size'); onBytes(o - got, true);
      if (db) await tx('readwrite', (s) => s.put(out.buffer.slice(0), KEY + i)).catch(() => { db = null; });
      return out;
    } catch (e) { err = e; onBytes(-got, true); await new Promise((r) => setTimeout(r, 600 * (k + 1))); }
  }
  throw err;
}

// ---- 認識 ----
let M = null, chunks = [], ci = 0, co = 0, live = 0;
async function ready() {
  if (M) return;
  db = await open().catch(() => null);
  let done = 0, net = false; const list = new Array(PARTS); let next = 0;
  const tell = (n, web) => { done += n; net ||= web; postMessage({ load: done, total: SIZE, net }); };
  await Promise.all([0, 1, 2].map(async () => { while (next < PARTS) { const i = next++; list[i] = await part(i, tell); } }));
  chunks = list; ci = co = 0;
  const m = await load({
    readModel(dst, n) { let k = 0; while (k < n && ci < chunks.length) { const c = chunks[ci], z = Math.min(n - k, c.length - co); m_.HEAPU8.set(c.subarray(co, co + z), dst + k); k += z; co += z; if (co >= c.length) { chunks[ci] = null; ci++; co = 0; } } return k; },
    modelEof: () => ci >= chunks.length,
    onSegment: (t) => postMessage({ id: live, text: t }),
    print() {}, printErr(s) { console.warn('speech', s); },
  });
  const m_ = m; if (!m._asr_load(2, 1)) throw new Error('model');
  chunks = []; M = m;
}
onmessage = async ({ data: { id, pcm, lang = 'ja', prompt = '' } }) => {
  live = id;
  try {
    await ready(); if (!pcm) { postMessage({ id, done: true }); return; }
    postMessage({ id, started: true });
    const p = M._malloc(pcm.length * 4), l = M.stringToNewUTF8(lang), q = M.stringToNewUTF8(prompt), sec = pcm.length / 16000;
    M.HEAPF32.set(pcm, p >> 2);
    // 聞く長さに合わせて窓を縮めると、短い声はそのぶん速く終わる
    const r = M.UTF8ToString(M._asr_run(p, pcm.length, l, q, Math.min(1500, Math.ceil(((sec + 2) * 50) / 64) * 64), 1));
    for (const x of [p, l, q]) M._free(x);
    postMessage({ id, done: true, r: r ? JSON.parse(r) : { segs: [] } });
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
