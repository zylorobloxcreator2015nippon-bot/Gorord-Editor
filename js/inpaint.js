// 不要物の消去：まわりの模様を探してきて穴を埋める（PatchMatch を粗い画像から順に）
function worker() {
  onmessage = (e) => { const { px, w, h, mask, id } = e.data; try { const o = fill(px, w, h, mask); postMessage({ id, px: o }, [o.buffer]); } catch (err) { postMessage({ id, err: String(err) }); } };
  function fill(px, w, h, mask) {
    const pyr = [{ w, h, c: Float32Array.from({ length: w * h * 3 }, (_, i) => px[((i / 3) | 0) * 4 + (i % 3)]), m: Uint8Array.from(mask) }];
    while (pyr.length < 7 && Math.min(pyr[pyr.length - 1].w, pyr[pyr.length - 1].h) > 44) pyr.push(half(pyr[pyr.length - 1]));
    let nn = null, prev = null;
    for (let l = pyr.length - 1; l >= 0; l--) {
      const L = pyr[l], r = Math.min(L.w, L.h) < 40 ? 2 : 3, S = setup(L, r);
      if (!S.src.length) { if (l === 0) throw 'no source'; continue; }
      if (!nn) { onion(L); nn = randomNN(L, S); const d = dists(L, S, nn); if (S.tg.length * S.src.length < 5e6) brute(L, S, nn, d); else search(L, S, nn, d, 8, 1); vote(L, S, nn, d); } else { nn = upNN(prev, nn, L, S); vote(L, S, nn, dists(L, S, nn)); }
      const k = pyr.length - 1 - l, em = l === 0 ? 1 : l === 1 ? 2 : Math.max(3, 10 - k * 2);
      for (let i = 0; i < em; i++) { const d = dists(L, S, nn); search(L, S, nn, d, l === 0 ? 1 : 2, l === 0 ? 0.04 : 1); vote(L, S, nn, d, i === em - 1 && l < 2); }
      prev = L;
    }
    const L = pyr[0], out = new Uint8ClampedArray(px);
    for (let i = 0; i < w * h; i++) if (mask[i]) { out[i * 4] = L.c[i * 3]; out[i * 4 + 1] = L.c[i * 3 + 1]; out[i * 4 + 2] = L.c[i * 3 + 2]; out[i * 4 + 3] = 255; }
    return out;
  }
  function half(A) {
    const w = A.w >> 1, h = A.h >> 1, c = new Float32Array(w * h * 3), m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s0 = 0, s1 = 0, s2 = 0, n = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const q = (y * 2 + j) * A.w + x * 2 + i; if (!A.m[q]) { s0 += A.c[q * 3]; s1 += A.c[q * 3 + 1]; s2 += A.c[q * 3 + 2]; n++; } } const p = y * w + x; if (n) { c[p * 3] = s0 / n; c[p * 3 + 1] = s1 / n; c[p * 3 + 2] = s2 / n; } m[p] = n < 3 ? 1 : 0; }
    return { w, h, c, m };
  }
  /** 穴にかかるパッチ（埋める側）と、穴を含まないパッチ（探す側） */
  function setup(L, r) {
    const { w, h, m } = L, I = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += m[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
    const ok = new Uint8Array(w * h), tg = [], src = [], W = w + 1;
    for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) { const n = I[(y + r + 1) * W + x + r + 1] - I[(y - r) * W + x + r + 1] - I[(y + r + 1) * W + x - r] + I[(y - r) * W + x - r]; if (n === 0) { ok[y * w + x] = 1; src.push(y * w + x); } else tg.push(y * w + x); }
    // 穴の縁からの距離：縁に近いほど信頼する
    const dt = new Float32Array(w * h).fill(0); let q = []; for (let i = 0; i < w * h; i++) if (m[i]) dt[i] = 1e6;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (m[i]) dt[i] = Math.min(dt[i], (x ? dt[i - 1] : 0) + 1, (y ? dt[i - w] : 0) + 1); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (m[i]) dt[i] = Math.min(dt[i], (x < w - 1 ? dt[i + 1] : 0) + 1, (y < h - 1 ? dt[i + w] : 0) + 1); }
    return { r, ok, tg: Int32Array.from(tg), src: Int32Array.from(src), dt };
  }
  function onion(L) {
    const { w, h, c } = L, m = Uint8Array.from(L.m); let left = 1;
    for (let k = 0; k < 400 && left; k++) { left = 0; const set = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!m[i]) continue; let s0 = 0, s1 = 0, s2 = 0, n = 0; for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) { const X = x + q, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const z = Y * w + X; if (!m[z]) { s0 += c[z * 3]; s1 += c[z * 3 + 1]; s2 += c[z * 3 + 2]; n++; } } if (n) { c[i * 3] = s0 / n; c[i * 3 + 1] = s1 / n; c[i * 3 + 2] = s2 / n; set.push(i); } else left++; } for (const i of set) m[i] = 0; if (!set.length) break; }
  }
  const randomNN = (L, S) => { const n = new Int32Array(L.w * L.h).fill(-1); for (const t of S.tg) n[t] = S.src[(Math.random() * S.src.length) | 0]; return n; };
  function upNN(A, nn, L, S) {
    const n = new Int32Array(L.w * L.h).fill(-1);
    for (const t of S.tg) { const x = t % L.w, y = (t / L.w) | 0, a = Math.min(A.h - 1, y >> 1) * A.w + Math.min(A.w - 1, x >> 1); let s = nn[a], v = -1; if (s >= 0) { const X = (s % A.w) * 2 + (x & 1), Y = ((s / A.w) | 0) * 2 + (y & 1); if (X < L.w && Y < L.h && S.ok[Y * L.w + X]) v = Y * L.w + X; } n[t] = v >= 0 ? v : S.src[(Math.random() * S.src.length) | 0]; }
    return n;
  }
  function dist(L, r, a, b, lim) { const { w, c } = L; let s = 0; for (let y = -r; y <= r; y++) { let i = (a + y * w - r) * 3, j = (b + y * w - r) * 3; for (let x = (2 * r + 1) * 3; x > 0; x--) { const d = c[i++] - c[j++]; s += d * d; } if (s > lim) return s; } return s; }
  const dists = (L, S, nn) => { const d = new Float32Array(L.w * L.h); for (const t of S.tg) d[t] = dist(L, S.r, t, nn[t], 1e12); return d; };
  function brute(L, S, nn, d) { for (const t of S.tg) { let b = nn[t], bd = d[t]; for (const s of S.src) { const v = dist(L, S.r, t, s, bd); if (v < bd) { bd = v; b = s; } } nn[t] = b; d[t] = bd; } }
  function search(L, S, nn, d, iters, range) {
    const { w, h } = L, { r, ok, tg } = S, R0 = Math.max(w, h) * range;
    for (let it = 0; it < iters; it++) {
      const rev = it & 1, st = rev ? -1 : 1;
      for (let k = rev ? tg.length - 1 : 0; k >= 0 && k < tg.length; k += st) {
        const t = tg[k]; let b = nn[t], bd = d[t];
        for (const o of [-st, -st * w]) { const q = nn[t + o]; if (q === undefined || q < 0) continue; const s = q - o; if (s >= 0 && s < w * h && ok[s] && s !== b) { const v = dist(L, r, t, s, bd); if (v < bd) { bd = v; b = s; } } }
        for (let R = R0; R > 1.5; R *= 0.5) { const bx = b % w, by = (b / w) | 0, x = (bx + (Math.random() * 2 - 1) * R) | 0, y = (by + (Math.random() * 2 - 1) * R) | 0; if (x < r || y < r || x >= w - r || y >= h - r) continue; const s = y * w + x; if (!ok[s]) continue; const v = dist(L, r, t, s, bd); if (v < bd) { bd = v; b = s; } }
        nn[t] = b; d[t] = bd;
      }
    }
  }
  function vote(L, S, nn, d, sharp) {
    const { w, h, c, m } = L, { r, tg, dt } = S, n = (2 * r + 1) ** 2 * 3;
    const smp = []; for (let i = 0; i < tg.length; i += Math.max(1, (tg.length / 800) | 0)) smp.push(d[tg[i]]); smp.sort((a, b) => a - b);
    const sg = Math.max(30 * n * 0.02, (smp[(smp.length * 0.7) | 0] || 1)) * (sharp ? 0.22 : 1), A = new Float32Array(w * h * 3), W = new Float32Array(w * h);
    for (const t of tg) { const s = nn[t], k = Math.exp(-d[t] / (2 * sg)) * Math.pow(1.3, -dt[t]) + 1e-9; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const p = t + y * w + x; if (!m[p]) continue; const q = s + y * w + x, z = sharp ? k * (1 / (1 + (x * x + y * y) * 1.5)) : k; A[p * 3] += c[q * 3] * z; A[p * 3 + 1] += c[q * 3 + 1] * z; A[p * 3 + 2] += c[q * 3 + 2] * z; W[p] += z; } }
    for (let i = 0; i < w * h; i++) if (m[i] && W[i] > 0) { c[i * 3] = A[i * 3] / W[i]; c[i * 3 + 1] = A[i * 3 + 1] / W[i]; c[i * 3 + 2] = A[i * 3 + 2] / W[i]; }
  }
}
let wk, seq = 0; const wait = new Map();
/** 画像の一部を埋める。px は RGBA、mask は 1 が消す場所 */
export function inpaint(px, w, h, mask) {
  if (!wk) { wk = new Worker(URL.createObjectURL(new Blob([`(${worker})()`], { type: 'text/javascript' }))); wk.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.px); }; }
  const id = ++seq;
  return new Promise((ok, ng) => { wait.set(id, [ok, ng]); wk.postMessage({ id, px, w, h, mask }); });
}
/** src の mask（白い所）を自然に埋めた新しいキャンバスを返す */
export async function eraseObject(src, mask) {
  const W = src.width, H = src.height, mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const mw = mask.width, mh = mask.height, md = mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, mw, mh).data;
  let x0 = mw, y0 = mh, x1 = 0, y1 = 0; for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) if (md[(y * mw + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < x0) return null;
  const kx = W / mw, ky = H / mh, bw = (x1 - x0 + 1) * kx, bh = (y1 - y0 + 1) * ky, pad = Math.max(48, Math.max(bw, bh) * 0.95);
  const X0 = Math.max(0, Math.floor(x0 * kx - pad)), Y0 = Math.max(0, Math.floor(y0 * ky - pad)), X1 = Math.min(W, Math.ceil((x1 + 1) * kx + pad)), Y1 = Math.min(H, Math.ceil((y1 + 1) * ky + pad)), cw = X1 - X0, ch = Y1 - Y0, k = Math.min(1, 1100 / Math.max(cw, ch)), w = Math.round(cw * k), h = Math.round(ch * k);
  const A = mk(w, h), a = A.getContext('2d', { willReadFrequently: true }); a.imageSmoothingQuality = 'high'; a.drawImage(src, X0, Y0, cw, ch, 0, 0, w, h);
  const B = mk(w, h), b = B.getContext('2d', { willReadFrequently: true }); b.drawImage(mask, X0 / kx, Y0 / ky, cw / kx, ch / ky, 0, 0, w, h);
  const im = a.getImageData(0, 0, w, h), bd = b.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h), g = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (bd[(y * w + x) * 4 + 3] > 24) for (let j = -g; j <= g; j++) for (let i = -g; i <= g; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h) m[Y * w + X] = 1; }
  const out = await inpaint(im.data, w, h, m);
  // 境目を数ピクセルだけなじませる
  const soft = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h) { s += m[Y * w + X]; n++; } } soft[y * w + x] = s / n; }
  const P = new ImageData(new Uint8ClampedArray(out), w, h); for (let i = 0; i < w * h; i++) P.data[i * 4 + 3] = m[i] ? 255 * Math.min(1, soft[i] * 1.6) : 0; a.clearRect(0, 0, w, h); a.putImageData(P, 0, 0);
  const R = mk(W, H), r = R.getContext('2d'); r.drawImage(src, 0, 0); r.imageSmoothingQuality = 'high'; r.drawImage(A, 0, 0, w, h, X0, Y0, cw, ch);
  return R;
}
