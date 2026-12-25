// 映像を調べて直す：場面の切れ目、手ぶれ、追いかけるマスク、比率に合わせた自動の構図
import { S, clamp, dialog, emit, h, mkCanvas, on, round, sleep, toast, uid } from './util.js';
import { RATIOS, asset, clipAt, duration, edit, end, frame, get, getProp, hold, isMedia, isVisual, mains, select, selected, setRatio, split, srcTime, track } from './project.js';
import { blobOf, loadMB, mkVideo, seekVideo, urlOf } from './media.js';
import { segment } from './cut.js';
import { setMode } from './stage.js';

/** 長い計算の進みぐあい。「やめる」を押すと止まる */
export function job(title) { let stop = false; const i = h('i'), t = h('b', {}, title), b = h('div', { class: 'jobbar', role: 'status' }, h('div', { class: 'row' }, t, h('button', { class: 'btn sm', onclick: () => { stop = true; b.remove(); } }, 'やめる')), h('div', { class: 'prog' }, i)); document.querySelectorAll('.jobbar').forEach((x) => x.remove()); document.body.append(b); return { step(p, m) { i.style.width = clamp(p, 0, 1) * 100 + '%'; if (m) t.textContent = m; if (stop) throw Object.assign(new Error('stop'), { stop: true }); }, end() { b.remove(); }, get stopped() { return stop; } }; }
const guard = (fn) => async (...a) => { let j; try { return await fn((t) => (j = job(t)), ...a); } catch (e) { if (!e.stop) { console.error(e); toast(e.message?.length < 60 ? e.message : '途中で止まりました'); } } finally { j?.end(); } };

/** 素材のコマを、小さくして順に渡す。ts は昇順の時刻 */
export async function frames(a, ts, w, fn) {
  const hh = Math.max(2, Math.round((w * a.h) / a.w / 2) * 2), cv = mkCanvas(w, hh), g = cv.getContext('2d', { willReadFrequently: true }); let M = null, input, sink;
  if (a.kind === 'image') { g.drawImage(a.cv, 0, 0, w, hh); await fn(g.getImageData(0, 0, w, hh), ts[0], 0, cv); return; }
  if (window.VideoDecoder) try { M = await loadMB(); input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(await blobOf(a)) }); const tr = await input.getPrimaryVideoTrack(); if (!tr || !(await tr.canDecode())) throw 0; const t0 = await tr.getFirstTimestamp(); sink = new M.CanvasSink(tr, { width: w, height: hh, fit: 'fill', poolSize: 2 }); let i = 0; for await (const r of sink.canvasesAtTimestamps(ts.map((t) => Math.max(t0, t + t0)))) { if (r) { g.drawImage(r.canvas, 0, 0); await fn(g.getImageData(0, 0, w, hh), ts[i], i, cv); } i++; } input.dispose?.(); return; } catch (e) { input?.dispose?.(); if (e?.stop || e?.stack?.includes('frames')) throw e; }
  const v = mkVideo(urlOf(a)); await new Promise((ok) => { v.onloadeddata = ok; v.onerror = ok; setTimeout(ok, 9000); }); try { for (let i = 0; i < ts.length; i++) { await seekVideo(v, ts[i]); g.drawImage(v, 0, 0, w, hh); await fn(g.getImageData(0, 0, w, hh), ts[i], i, cv); } } finally { v.removeAttribute('src'); v.load(); }
}
const range = (a, b, fps) => { const n = Math.max(2, Math.floor((b - a) * fps)); return Array.from({ length: n }, (_, i) => a + i / fps); };
const gray = (d) => { const o = new Float32Array(d.width * d.height), p = d.data; for (let i = 0, j = 0; i < o.length; i++, j += 4) o[i] = p[j] * 0.3 + p[j + 1] * 0.59 + p[j + 2] * 0.11; return o; };

// ---- 場面の切れ目 ----
const hist = (d) => { const o = new Float32Array(96), p = d.data; for (let j = 0; j < p.length; j += 4) { o[p[j] >> 3]++; o[32 + (p[j + 1] >> 3)]++; o[64 + (p[j + 2] >> 3)]++; } const n = p.length / 4; for (let i = 0; i < 96; i++) o[i] /= n; return o; };
const gapOf = (a, b) => { let hd = 0; for (let i = 0; i < 96; i++) hd += Math.abs(a.h[i] - b.h[i]); let d = 0; for (let i = 0; i < a.g.length; i++) d += Math.abs(a.g[i] - b.g[i]); return hd / 6 + d / a.g.length / 90; };
/** 素材の a〜b にある切れ目の時刻（素材の時間） */
export async function findCuts(a, from, to, sens = 0.5, onp = () => {}) {
  const ts = range(from, to, 10), D = []; let prev = null; await frames(a, ts, 80, (d, t, i) => { const c = { h: hist(d), g: gray(d) }; D.push(prev ? gapOf(prev, c) : 0); prev = c; if (i % 6 === 0) onp((i / ts.length) * 0.75); });
  const th = 0.62 - sens * 0.42, hits = []; for (let i = 1; i < D.length; i++) { const near = D.slice(Math.max(0, i - 8), i + 9).filter((_, k, l) => l[k] !== D[i]).sort((x, y) => x - y), med = near[near.length >> 1] || 0; if (D[i] > th && D[i] > med * 2.6 + 0.08 && D[i] >= (D[i - 1] || 0) && D[i] >= (D[i + 1] || 0)) hits.push(i); }
  const out = []; for (let k = 0; k < hits.length; k++) { const i = hits[k], fine = range(ts[i - 1], ts[i] + 0.02, 60); let p2 = null, best = 0, bt = ts[i]; await frames(a, fine, 80, (d, t) => { const c = { h: hist(d), g: gray(d) }; if (p2) { const v = gapOf(p2, c); if (v > best) { best = v; bt = t; } } p2 = c; }); if (!out.length || bt - out[out.length - 1] > 0.2) out.push(bt); onp(0.75 + ((k + 1) / hits.length) * 0.25); }
  return out;
}
const vids = (ids) => ids.map((i) => get(i)).filter((c) => c?.type === 'video' && asset(c)?.kind === 'video' && !c.curve);
/** 切れ目を見つけて、切る（cut）か、マーカーを付ける（mark）。見つけた数を返す */
export const cutScenes = guard(async (begin, ids, how = 'cut', sens = 0.5) => {
  const cs = vids(ids), j = begin('場面の切れ目を探しています'), all = []; for (let k = 0; k < cs.length; k++) { const c = cs[k], l = await findCuts(asset(c), c.in, c.in + c.len, sens, (p) => j.step((k + p) / cs.length)); for (const t of l) { const T = frame(c.rev ? end(c) - (t - c.in) / (c.speed || 1) : c.start + (t - c.in) / (c.speed || 1)); if (T > c.start + 0.05 && T < end(c) - 0.05) all.push([c.id, T]); } }
  if (all.length) edit('場面の切れ目', (P) => { hold(); if (how === 'mark') { P.marks ||= []; for (const [, T] of all) P.marks.push({ t: round(T, 3), c: 'yellow' }); P.marks.sort((a, b) => a.t - b.t); } else for (const [id, T] of all.sort((a, b) => b[1] - a[1])) split(id, T); }); return all.length;
});
const sceneDetect = async () => {
  const cs = vids(S.sel.length ? S.sel : mains().map((c) => c.id)); if (!cs.length) return toast('動画のクリップを選んでください');
  let how = 'cut', sens = 0.5; const r = (v, t) => h('label', { class: 'ck' }, h('input', { type: 'radio', name: 'sd', checked: v === how, onchange: () => { how = v; } }), t); if (!(await dialog({ title: '場面の切れ目を見つける', ok: '始める', body: h('div', { class: 'form' }, r('cut', 'その場で切る'), r('mark', 'マーカーを付ける'), h('label', {}, '細かさ', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 0.5, oninput: (e) => { sens = +e.target.value; } }))) }))) return;
  const n = await cutScenes(cs.map((c) => c.id), how, sens); if (n !== undefined) toast(n ? `${n}か所の切れ目を見つけました` : '切れ目は見つかりませんでした');
};

// ---- 動きの見積もり ----
const half = (g, w, hh) => { const W = w >> 1, H = hh >> 1, o = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * 2 * w + x * 2; o[y * W + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4; } return o; };
/** 点のまわりの小さな四角が、次のコマのどこへ動いたか。粗い絵から順に探す */
function matchPt(A, B, x, y, r = 5, R = 3) {
  let dx = 0, dy = 0, best = 0; for (let l = A.length - 1; l >= 0; l--) { const { g: a, w, h: hh } = A[l], b = B[l].g, k = 2 ** l, cx = Math.round(x / k), cy = Math.round(y / k); dx *= 2; dy *= 2; if (l === A.length - 1) dx = dy = 0; let bs = 1e18, bx = dx, by = dy; const s = l === A.length - 1 ? R + 1 : 2; for (let v = dy - s; v <= dy + s; v++) for (let u = dx - s; u <= dx + s; u++) { let e = 0, n = 0; for (let j = -r; j <= r; j++) { const y0 = cy + j, y1 = y0 + v; if (y0 < 0 || y1 < 0 || y0 >= hh || y1 >= hh) continue; for (let i = -r; i <= r; i++) { const x0 = cx + i, x1 = x0 + u; if (x0 < 0 || x1 < 0 || x0 >= w || x1 >= w) continue; const q = a[y0 * w + x0] - b[y1 * w + x1]; e += q * q; n++; } } if (n < 20) continue; e /= n; e += (Math.abs(u) + Math.abs(v)) * 0.02; if (e < bs) { bs = e; bx = u; by = v; } } dx = bx; dy = by; best = bs; }
  // 1画素より細かく
  const { g: a, w, h: hh } = A[0], b = B[0].g, E = (u, v) => { let e = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const x0 = clamp(Math.round(x) + i, 0, w - 1), y0 = clamp(Math.round(y) + j, 0, hh - 1), x1 = clamp(x0 + u, 0, w - 1), y1 = clamp(y0 + v, 0, hh - 1), q = a[y0 * w + x0] - b[y1 * w + x1]; e += q * q; } return e; }, e0 = E(dx, dy), sub = (m, p) => { const d = m + p - 2 * e0; return d > 1 ? clamp((m - p) / (2 * d), -0.5, 0.5) : 0; };
  return { dx: dx + sub(E(dx - 1, dy), E(dx + 1, dy)), dy: dy + sub(E(dx, dy - 1), E(dx, dy + 1)), e: best };
}
const pyr = (d) => { const l = [{ g: gray(d), w: d.width, h: d.height }]; for (let i = 0; i < 3; i++) { const p = l[i]; if (Math.min(p.w, p.h) < 40) break; l.push({ g: half(p.g, p.w, p.h), w: p.w >> 1, h: p.h >> 1 }); } return l; };
/** 目印になりやすい、角のある点を選ぶ */
function corners(P, inside, max = 90, step = 14) { const { g, w, h: hh } = P[0], c = []; for (let y = 8; y < hh - 8; y += step) for (let x = 8; x < w - 8; x += step) { let bx = 0, by = 0, bs = 0; for (let v = 0; v < step; v += 3) for (let u = 0; u < step; u += 3) { const X = x + u, Y = y + v; if (X > w - 8 || Y > hh - 8 || (inside && !inside(X, Y))) continue; let xx = 0, yy = 0, xy = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = (Y + j) * w + X + i, gx = g[k + 1] - g[k - 1], gy = g[k + w] - g[k - w]; xx += gx * gx; yy += gy * gy; xy += gx * gy; } const tr = xx + yy, s = tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - (xx * yy - xy * xy))); if (s > bs) { bs = s; bx = X; by = Y; } } if (bs > 60) c.push([bx, by, bs]); } return c.sort((a, b) => b[2] - a[2]).slice(0, max); }
/** 点の動きから、全体の移動・拡大・回転をまとめて求める（外れた点は除く） */
function fit(ps) {
  if (ps.length < 3) return null; let use = ps, r = null; for (let k = 0; k < 6; k++) { let mx = 0, my = 0, nx = 0, ny = 0; for (const p of use) { mx += p[0]; my += p[1]; nx += p[2]; ny += p[3]; } const n = use.length; mx /= n; my /= n; nx /= n; ny /= n; let a = 0, b = 0, d = 0; for (const p of use) { const x = p[0] - mx, y = p[1] - my, u = p[2] - nx, v = p[3] - ny; a += x * u + y * v; b += x * v - y * u; d += x * x + y * y; } const A = d > 1 ? a / d : 1, B = d > 1 ? b / d : 0; r = { A, B, tx: nx - (A * mx - B * my), ty: ny - (B * mx + A * my) }; const er = ps.map((p) => [Math.hypot(r.A * p[0] - r.B * p[1] + r.tx - p[2], r.B * p[0] + r.A * p[1] + r.ty - p[3]), p]).sort((x, y) => x[0] - y[0]), med = er[er.length >> 1][0], nu = er.filter((x) => x[0] <= Math.max(0.7, med * 2.2)).map((x) => x[1]); if (nu.length < 3) break; use = nu; } r.n = use.length; return r;
}
const motion = (A, B, inside) => { const c = corners(A, inside, inside ? 60 : 80, inside ? 8 : 16), ps = []; for (const [x, y] of c) { const m = matchPt(A, B, x, y, inside ? 6 : 5, 3); if (m.e < 900) ps.push([x, y, x + m.dx, y + m.dy]); } return fit(ps); };

// ---- 手ぶれ補正 ----
/** 素材全体のカメラの動き（画面幅を1とした移動、回転、拡大の積み重ね） */
async function cameraPath(a, j) {
  if (a.path) return a.path; const fps = Math.min(30, a.fps || 30), ts = range(0, a.dur - 0.02, fps), W = 320, d = [[0, 0, 0, 0]]; let prev = null, x = 0, y = 0, r = 0, s = 0; const H = (W * a.h) / a.w;
  await frames(a, ts, W, async (im, t, i) => { const P = pyr(im); if (prev) { const f = motion(prev, P), q = f && f.n > 5 ? f : { A: 1, B: 0, tx: 0, ty: 0 }; const cx = W / 2, cy = H / 2, dx = q.A * cx - q.B * cy + q.tx - cx, dy = q.B * cx + q.A * cy + q.ty - cy, big = Math.hypot(dx, dy) > W * 0.22; if (!big) { x += dx / W; y += dy / H; r += Math.atan2(q.B, q.A); s += Math.log(Math.hypot(q.A, q.B) || 1); } d.push([x, y, r, s]); } prev = P; if (i % 4 === 0) { j.step(i / ts.length); await sleep(0); } });
  a.path = { fps, d: d.map((q) => q.map((v) => round(v, 5))) }; emit('path', a); return a.path;
}
const smoothCache = new Map();
/** t の時刻で足すべき補正 { dx, dy, r（度）, s }。描くときに呼ぶ */
export function stabAt(c, t) {
  const a = asset(c), p = a?.path, st = c.stab; if (!p || !st?.on) return null; const key = a.id + '|' + st.amt + '|' + (st.mode || ''); let q = smoothCache.get(key);
  if (!q) { const n = p.d.length, sg = st.mode === 'lock' ? 1e9 : p.fps * (0.15 + st.amt * 1.6), R = Math.min(n, Math.ceil(sg * 2.5)), o = new Float32Array(n * 4); if (st.mode === 'lock') { const m = p.d[Math.floor(clamp(c.in * p.fps, 0, n - 1))]; for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) o[i * 4 + k] = m[k] - p.d[i][k]; } else for (let i = 0; i < n; i++) { let w = 0; const s = [0, 0, 0, 0]; for (let j = -R; j <= R; j += Math.max(1, Math.floor(R / 40))) { const z = p.d[clamp(i + j, 0, n - 1)], g = Math.exp(-(j * j) / (2 * sg * sg)); w += g; for (let k = 0; k < 4; k++) s[k] += z[k] * g; } for (let k = 0; k < 4; k++) o[i * 4 + k] = s[k] / w - p.d[i][k]; } q = { o, n }; let zm = 0; for (let i = 0; i < n; i++) zm = Math.max(zm, Math.abs(o[i * 4]) * 2 + Math.abs(o[i * 4 + 2]) * 1.1, Math.abs(o[i * 4 + 1]) * 2 + Math.abs(o[i * 4 + 2]) * 1.1); q.zoom = 1 + Math.min(0.45, zm * 1.03); smoothCache.set(key, q); if (smoothCache.size > 24) smoothCache.delete(smoothCache.keys().next().value); }
  const f = clamp(t * p.fps, 0, q.n - 1), i = Math.floor(f), k = f - i, j = Math.min(q.n - 1, i + 1), v = (m) => q.o[i * 4 + m] * (1 - k) + q.o[j * 4 + m] * k, z = st.crop === false ? 1 : q.zoom; return { dx: v(0), dy: v(1), r: (v(2) * 180) / Math.PI, s: Math.exp(clamp(v(3), -0.2, 0.2)) * z };
}
export const stabilize = guard(async (begin, id) => {
  const c = id ? get(id) : selected()?.type === 'video' ? selected() : clipAt(S.t); if (c?.type !== 'video' || asset(c)?.kind !== 'video') return toast('動画のクリップを選んでください'); if (c.stab) { edit('手ぶれ補正', () => { hold(); const q = get(c.id); q.stab.on = !q.stab.on; }); toast(get(c.id).stab.on ? '手ぶれ補正をかけました' : '手ぶれ補正を外しました'); emit('repanel'); return; }
  const j = begin('映像の揺れを調べています'); await cameraPath(asset(c), j); edit('手ぶれ補正', () => { hold(); get(c.id).stab = { on: true, amt: 0.5 }; }); select(c.id); emit('repanel'); toast('手ぶれを補正しました'); return true;
});
/** 開いたときに、補正の元になる動きがなければ計算し直す */
export const needPath = guard(async (begin, a) => { const j = begin('映像の揺れを調べ直しています'); await cameraPath(a, j); emit('frame'); });

// ---- 追いかける ----
/** 明るさと色味の3枚に分けた絵を、段々に小さくしたもの */
const pyr3 = (d) => { const n = d.width * d.height, p = d.data, Y = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 4) { const y = p[j] * 0.3 + p[j + 1] * 0.59 + p[j + 2] * 0.11; Y[i] = y; U[i] = (p[j + 2] - y) * 0.7; V[i] = (p[j] - y) * 0.7; } const l = [{ c: [Y, U, V], w: d.width, h: d.height }]; for (let i = 0; i < 3; i++) { const q = l[i]; if (Math.min(q.w, q.h) < 40) break; l.push({ c: q.c.map((g) => half(g, q.w, q.h)), w: q.w >> 1, h: q.h >> 1 }); } l.g = l.map((q) => ({ g: q.c[0], w: q.w, h: q.h })); return l; };
const samp = (g, w, hh, x, y) => { x = clamp(x, 0, w - 1.001); y = clamp(y, 0, hh - 1.001); const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * w + i; return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + w] * (1 - a) + g[k + w + 1] * a) * b; };
/** 楕円の中の点。まんなかほど重く見る */
const disc = (rx, ry, n = 300) => { const o = [], s = Math.max(1, Math.sqrt((Math.PI * rx * ry) / n)); for (let y = -ry; y <= ry; y += s) for (let x = -rx; x <= rx; x += s) { const d = (x / rx) ** 2 + (y / ry) ** 2; if (d <= 1) o.push([x, y, Math.exp(-1.6 * d)]); } return o; };
/** まとまりごと、次のコマのどこへ動いたか */
function moveOf(A, B, x, y, D, vx, vy, reach) {
  let u = vx, v = vy; for (let l = A.length - 1; l >= 0; l--) { const a = A[l], b = B[l], k = 2 ** l, ref = D.map(([i, j]) => a.c.map((g) => samp(g, a.w, a.h, (x + i) / k, (y + j) / k))), cost = (p, q) => { let e = 0, n = 0; for (let m = 0; m < D.length; m++) { const w = D[m][2], X = (x + D[m][0] + p) / k, Y = (y + D[m][1] + q) / k, r = ref[m]; for (let z = 0; z < 3; z++) { const t = r[z] - samp(b.c[z], b.w, b.h, X, Y); e += w * t * t; } n += w; } return e / n; }; const R = l === A.length - 1 ? Math.ceil(reach / k) : 2; let bs = 1e18, bu = u, bv = v; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const c = cost(u + i * k, v + j * k) + (i * i + j * j) * 0.01; if (c < bs) { bs = c; bu = u + i * k; bv = v + j * k; } } u = bu; v = bv; }
  return [u, v];
}
/** 最初の見た目と見比べて、位置・大きさ・傾きを細かく合わせる。ずれが積み重ならない */
function settleOn(ref, D, B, x, y, sc, rot) {
  const b = B[0], cost = (X, Y, s, r) => { const c = Math.cos(r) * s, q = Math.sin(r) * s; let e = 0, n = 0; for (let m = 0; m < D.length; m++) { const [i, j, w] = D[m], px = X + i * c - j * q, py = Y + i * q + j * c, f = ref[m]; for (let z = 0; z < 3; z++) { const t = f[z] - samp(b.c[z], b.w, b.h, px, py); e += w * Math.min(t * t, 2500); } n += w; } return e / n; };
  let P = [x, y, sc, rot], best = cost(...P); for (const st of [[2, 2, 0.02, 0.03], [1, 1, 0.01, 0.015], [0.5, 0.5, 0.005, 0.008], [0.25, 0.25, 0.0025, 0.004]]) for (let k = 0; k < 6; k++) { let ok = false; for (let i = 0; i < 4; i++) for (const g of [-1, 1]) { const Q = [...P]; Q[i] += st[i] * g; const c = cost(...Q); if (c < (i > 1 ? best * 0.985 - 0.2 : best - 0.05)) { best = c; P = Q; ok = true; } } if (!ok) break; } return { p: P, e: best };
}
/** 動画の中の (x,y) を、times の順に追いかける。w,h は大きさ（0〜1）。[[時刻, x, y, 倍率, 傾き(度)], …] を返す */
export async function follow(a, times, x, y, w, hh, step = () => {}) {
  const W = 360, H = Math.round((W * a.h) / a.w / 2) * 2, rx = Math.max(9, (w * W) / 2), ry = Math.max(9, (hh * H) / 2), D = disc(rx * 0.92, ry * 0.92), out = []; let X = x * W, Y = y * H, sc = 1, rot = 0, vx = 0, vy = 0, prev = null, ref = null, bad = 0, e0 = 0; const take = (B) => { const c = Math.cos(rot) * sc, s = Math.sin(rot) * sc; ref = D.map(([i, j]) => B[0].c.map((g) => samp(g, B[0].w, B[0].h, X + i * c - j * s, Y + i * s + j * c))); };
  await frames(a, times, W, async (im, t, i) => {
    const B = pyr3(im); if (!ref) take(B); else {
      const Q = D.map(([p, q, z]) => [p * sc, q * sc, z]), [u, v] = moveOf(prev, B, X, Y, Q, vx, vy, Math.max(14, W * 0.06)), px = X, py = Y; X += u; Y += v;
      const f = settleOn(ref, D, B, X, Y, sc, rot), lim = 160 + e0 * 2.2;
      if (f.e < lim) { X = f.p[0]; Y = f.p[1]; sc = clamp(f.p[2], 0.15, 6); rot = f.p[3]; bad = 0; e0 = e0 ? e0 * 0.9 + f.e * 0.1 : f.e; } else bad++;
      vx = X - px; vy = Y - py; if (f.e > lim * 0.5 && f.e < lim) { take(B); e0 = 0; }
      if (bad > 5 || X < -rx || Y < -ry || X > W + rx || Y > H + ry) throw Object.assign(new Error('途中で見えなくなりました。見えていた所までを使います'), { keep: true });
    }
    prev = B; out.push([times[i], X / W, Y / H, sc, (rot * 180) / Math.PI]); if (i % 3 === 0) { step(i / times.length); await sleep(0); }
  }).catch((e) => { if (!e.keep || out.length < 3) throw e; toast(e.message); }); return out;
}
/** マスクや位置を、映っている物の動きに合わせてキーフレームにする */
const trackIt = guard(async (begin, { id, pre = 'm.', follow: host_ }) => {
  const c = get(id), host = host_ ? get(host_) : c, a = asset(host); if (!a || a.kind !== 'video') return toast('動画のクリップで使えます'); const fps = Math.min(30, a.fps || 30), t0 = Math.max(host.start, c.start, S.t), t1 = Math.min(end(host), end(c)); if (t1 - t0 < 0.2) return toast('クリップの始まりのほうへ再生位置を移してください');
  const T = range(t0, t1, fps), ts = T.map((t) => srcTime(host, t - host.start)); if (ts[1] < ts[0]) return toast('逆再生のクリップでは使えません'); let x, y, w, hh;
  if (host_) { const b = boxIn(host, T[0]); x = ((getProp(c, 'x', T[0]) + 0.5) * S.P.w - b.x) / b.w; y = ((getProp(c, 'y', T[0]) + 0.5) * S.P.h - b.y) / b.h; w = 0.14; hh = (0.14 * a.w) / a.h; } else { x = getProp(c, pre + 'x', T[0]) + 0.5; y = getProp(c, pre + 'y', T[0]) + 0.5; w = getProp(c, pre + 'w', T[0]) || 0.4; hh = getProp(c, pre + 'h', T[0]) || 0.4; }
  if (x < 0 || y < 0 || x > 1 || y > 1) return toast('追いかけたい物の上に置いてください'); const j = begin('動きを追いかけています'), raw = await follow(a, ts, x, y, w, hh, (p) => j.step(p)), out = raw.map((o, i) => [T[i], ...o.slice(1)]);
  const wide_ = Math.max(...out.map((o) => Math.abs(o[3] - 1))) > 0.05, turn = Math.max(...out.map((o) => Math.abs(o[4]))) > 3;
  edit('動きを追いかける', () => { hold(); const q = get(id); q.kf ||= {}; const put = (k, f, tol) => { const l = thin(out.map((o) => [o[0] - q.start, f(o)]), tol); q.kf[k] = l.map(([t, v]) => ({ t: round(t, 4), v: round(v, 5), e: 'lin' })); };
    if (host_) { const s0 = getProp(q, 'scale', T[0]), r0 = getProp(q, 'rot', T[0]), bs = (o) => boxIn(host, o[0]); put('x', (o) => { const b = bs(o); return (b.x + o[1] * b.w) / S.P.w - 0.5; }, 0.0008); put('y', (o) => { const b = bs(o); return (b.y + o[2] * b.h) / S.P.h - 0.5; }, 0.0008); if (wide_) put('scale', (o) => s0 * o[3], 0.004); if (turn) put('rot', (o) => r0 + o[4], 0.3); }
    else { const r0 = getProp(q, pre + 'rot', T[0]) || 0; put(pre + 'x', (o) => o[1] - 0.5, 0.0008); put(pre + 'y', (o) => o[2] - 0.5, 0.0008); if (wide_) { put(pre + 'w', (o) => w * o[3], 0.002); put(pre + 'h', (o) => hh * o[3], 0.002); } if (turn) put(pre + 'rot', (o) => r0 + o[4], 0.3); } }); emit('repanel'); toast('動きに合わせました');
});
/** まっすぐ結んでも変わらないキーフレームを省く */
function thin(l, tol) { if (l.length < 3) return l; const keep = [0], go = (a, b) => { let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const v = l[a][1] + ((l[b][1] - l[a][1]) * (l[i][0] - l[a][0])) / (l[b][0] - l[a][0]), d = Math.abs(v - l[i][1]); if (d > m) { m = d; k = i; } } if (m > tol && k > 0) { go(a, k); go(k, b); } else keep.push(b); }; go(0, l.length - 1); return keep.map((i) => l[i]); }
/** 画面上でのクリップの枠（px）。クロップと回転は考えない */
function boxIn(c, t) { const P = S.P, a = asset(c), r = (a?.w || P.w) / (a?.h || P.h), f = c.fit === 'cover' ? Math.max(P.w / r, P.h) : Math.min(P.w / r, P.h), s = getProp(c, 'scale', t), w = f * r * s * (c.sx || 1), hh = f * s * (c.sy || 1); return { w, h: hh, x: (getProp(c, 'x', t) + 0.5) * P.w - w / 2, y: (getProp(c, 'y', t) + 0.5) * P.h - hh / 2 }; }

// ---- 比率に合わせた自動の構図 ----
/** 主役（人がいれば人、いなければ目立つ物）の中心を、0.4秒おきに求める */
async function subjectPath(c, j, p0, p1) {
  const a = asset(c), dur = c.type === 'image' ? 0 : c.dur, n = c.type === 'image' ? 1 : Math.max(2, Math.ceil(dur / 0.4)), T = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : (i / (n - 1)) * Math.max(0, dur - 0.05))), out = []; let person = c.type !== 'image', miss = 0;
  await frames(a, T.map((t) => (c.type === 'image' ? 0 : srcTime(c, t))).sort((x, y) => x - y), 320, async (im, t, i, cv) => { let q = null; for (const m of person ? ['person', 'subject'] : ['subject']) { const s = await segment(cv, m); if (m === 'person' && !sure(s.data, s.w, 2)) { if (++miss > 2) person = false; continue; } let sx = 0, sy = 0, sw = 0; for (let y = 0; y < s.h; y += 2) for (let x = 0; x < s.w; x += 2) { const v = s.data[y * s.w + x]; if (v > 110) { const g = v * (m === 'person' ? 1.35 - y / s.h : 1); sx += x * g; sy += y * g; sw += g; } } const area = sw / 255 / ((s.w * s.h) / 4); if (area > 0.012) { q = [sx / sw / s.w, sy / sw / s.h]; break; } if (m === 'person' && ++miss > 2) person = false; } out.push([T[c.rev ? n - 1 - i : i], ...(q || [0.5, 0.5]), !!q]); j.step(p0 + ((i + 1) / n) * (p1 - p0)); await sleep(0); }); return out.sort((x, y) => x[0] - y[0]);
}
const reframe = guard(async (begin, ratio) => {
  const P = S.P, seqWide = !ratio, sel = seqWide ? [selected() || clipAt(S.t)].filter(Boolean) : P.clips; if (ratio) edit(`比率 ${ratio}`, () => { hold(); setRatio(ratio); }); emit('resize'); const cs = sel.filter((c) => isMedia(c) && c.type !== 'gen' && asset(c)?.w && asset(c).kind !== 'seq'); if (!cs.length) return toast('動画か写真のクリップがありません');
  const j = begin('主役の位置を調べています'), res = []; for (let k = 0; k < cs.length; k++) res.push([cs[k].id, await subjectPath(cs[k], j, k / cs.length, (k + 1) / cs.length)]);
  edit('自動リフレーム', () => { hold(); for (const [id, path] of res) { const c = get(id), a = asset(c), W = S.P.w, H = S.P.h, r = a.w / a.h, f = Math.max(W / r, H), bw = f * r, bh = f, mx = Math.max(0, (bw / W - 1) / 2), my = Math.max(0, (bh / H - 1) / 2); c.fit = 'cover'; c.scale = 1; c.rot = 0; for (const k of ['x', 'y', 'scale']) if (c.kf) delete c.kf[k]; let xs = path.map((p) => clamp(((0.5 - p[1]) * bw) / W, -mx, mx)), ys = path.map((p) => clamp(((0.42 - p[2]) * bh) / H, -my, my)); const sm = (l) => { for (let n = 0; n < 3; n++) l = l.map((v, i) => (l[Math.max(0, i - 1)] + v * 2 + l[Math.min(l.length - 1, i + 1)]) / 4); return l; }; xs = sm(xs); ys = sm(ys); const put = (k, l) => { const lo = Math.min(...l), hi = Math.max(...l); if (l.length < 2 || hi - lo < 0.035) { c[k] = round(l.reduce((x, y) => x + y, 0) / l.length, 4); return; } c[k] = round(l[0], 4); (c.kf ||= {})[k] = path.map((p, i) => ({ t: round(p[0], 3), v: round(l[i], 4), e: 'io' })); }; put('x', xs); put('y', ys); } }); emit('resize'); toast('主役が収まるように構図を合わせました'); return cs.length;
});
const askReframe = async () => { let r = S.P.w > S.P.h ? '9:16' : '16:9'; const s = h('select', { onchange: () => { r = s.value; } }, Object.entries(RATIOS).map(([k, v]) => h('option', { value: k, selected: k === r }, `${k}　${v[2]}`))); if (await dialog({ title: '自動リフレーム', body: h('div', { class: 'form' }, h('p', { class: 'note' }, '画面の比率を変えて、映っている主役が真ん中に来るように全部のクリップを動かします。'), h('label', {}, '新しい比率', s)), ok: '始める' })) reframe(r); };

// ---- 顔をかくす ----
/** 人がはっきり写っているか。many は人数の見当 */
function sure(data, w, many = 1) { let n = 0, hi = 0, dim = 0; for (const v of data) { if (v >= 128) { n++; if (v > 235) hi++; } if (v > 40 && v < 215) dim++; } return n > 0 && hi / n >= 0.6 && dim / Math.sqrt(n) <= 58 * Math.sqrt(clamp(many, 1, 3)) * (w / 256); }
/** 人の切り抜きの形から、頭の場所の見当をつける。ar は映像の縦横比。[中心x, 上の端, 幅, 高さ]（0〜1）の並び */
export function headsOf({ data, w, h: hh }, ar = 1) {
  const lab = new Int32Array(w * hh), st = [], size = [0], out = []; for (let i = 0; i < lab.length; i++) { if (lab[i] || data[i] < 128) continue; const n = size.length; let k = 0; lab[i] = n; st.push(i); while (st.length) { const p = st.pop(), x = p % w; k++; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < lab.length && !lab[q] && data[q] >= 128) { lab[q] = n; st.push(q); } } size.push(k); }
  const big = Math.max(...size), u = (ar * hh) / w; // u：横1画素が、縦の何画素ぶんか
  // 人がいない映像では、切り抜きがぼんやりする。輪郭のはっきりしない物は人とみなさない
  if (!sure(data, w, size.filter((v) => v >= w * hh * 0.006 && v >= big * 0.16).length)) return out;
  for (let n = 1; n < size.length; n++) {
    if (size[n] < w * hh * 0.006 || size[n] < big * 0.16) continue; const R = []; for (let y = 0; y < hh; y++) { let a = -1, b = -1, k = 0; for (let x = 0; x < w; x++) if (lab[y * w + x] === n) { if (a < 0) a = x; b = x; k++; } R.push(k ? { a, b, k } : null); }
    const t = R.findIndex((r) => r && r.k >= 2); if (t < 0) continue; let e = t; while (e < hh && R[e]) e++; const W = (y) => R[y]?.k || 0, mid = (y0, y1, f = 0.5) => { const l = []; for (let y = Math.floor(y0); y <= y1; y++) l.push(W(y)); l.sort((p, q) => p - q); return l[Math.min(l.length - 1, Math.floor(l.length * f))] || 1; }; if (e - t < 5) continue;
    // 上から見ていき、肩で急に広がる所を探す。首は、その手前でいちばん細い所
    let sh = -1; for (let y = t + 5; y < e; y++) { const m = mid(t + (y - t) * 0.2, t + (y - t) * 0.72); if (y - t > m * u * 0.95 && W(y) > m * 1.5) { sh = y; break; } }
    let y1; if (sh > 0) { y1 = sh; for (let y = t + Math.floor((sh - t) * 0.55); y <= sh; y++) if (W(y) < W(y1)) y1 = y; } else y1 = t + mid(t, t + (e - t) * 0.4, 0.8) * u * 1.4;
    const wide = mid(t + (y1 - t) * 0.15, t + (y1 - t) * 0.8, 0.85), H = clamp(y1 - t, wide * u * 1.2, wide * u * 1.75); let x0 = 1e9, x1 = -1; for (let y = t; y <= Math.min(e - 1, t + H * 0.8); y++) if (R[y] && R[y].b - R[y].a < wide * 1.3) { x0 = Math.min(x0, R[y].a); x1 = Math.max(x1, R[y].b); } if (x1 < 0) continue;
    out.push([(x0 + x1 + 1) / 2 / w, t / hh, (x1 - x0 + 1) / w, Math.min(H, hh - t) / hh]);
  }
  return out;
}
/** 映っている人の顔に、モザイク（か、ほかの効果）を付ける。動画では動きに合わせて動かす。かくした人数を返す */
export const hideFace = guard(async (begin, id, fx = 'mosaic') => {
  const c = id ? get(id) : isMedia(selected() || {}) ? selected() : clipAt(S.t), a = c && asset(c); if (!a || !['video', 'image'].includes(a.kind)) return toast('人が映っている動画か写真を選んでください');
  const j = begin('顔の場所を探しています'), still = c.type !== 'video', n = still ? 1 : Math.max(2, Math.min(420, Math.ceil(c.dur / 0.14))), order_ = Array.from({ length: n }, (_, i) => (n === 1 ? 0 : (i / (n - 1)) * Math.max(0, c.dur - 0.04))).map((t) => [still ? 0 : srcTime(c, t), t]).sort((x, y) => x[0] - y[0]), seen = [], who = [];
  await frames(a, order_.map((q) => q[0]), 320, async (im, t, i, cv) => { seen.push([order_[i][1], headsOf(await segment(cv, 'person'), a.w / a.h)]); j.step((i + 1) / n); await sleep(0); });
  // 同じ人の並びにまとめる
  for (const [t, l] of seen.sort((x, y) => x[0] - y[0])) for (const q of l) { let b = null, d = 0.2; for (const p of who) { const z = p[p.length - 1]; if (z[0] === t) continue; const e = Math.hypot(z[1] - q[0], z[2] - q[1]); if (e < d) { d = e; b = p; } } if (b) b.push([t, ...q]); else who.push([[t, ...q]]); }
  const ps = who.filter((p) => p.length >= Math.max(1, Math.min(n * 0.22, 9))).sort((x, y) => y.length - x.length).slice(0, 4); if (!ps.length) return toast('人の顔を見つけられませんでした。効果の「モザイク」に円の範囲を付けて、置いてください');
  edit('顔をかくす', () => { hold(); const q = get(c.id); q.fx = [...(q.fx || [])]; for (const P of ps) {
    const near = (i, m, f) => { const l = P.filter((o) => Math.abs(o[0] - P[i][0]) < 1.1).map((o) => o[m]).sort((x, y) => x - y); return l[Math.min(l.length - 1, Math.floor(l.length * f))]; }, sm = (m) => P.map((_, i) => { let s = 0, w = 0; for (let z = -1; z <= 1; z++) { const g = z ? 1 : 2; s += P[clamp(i + z, 0, P.length - 1)][m] * g; w += g; } return s / w; }), X = sm(1), Y = sm(2);
    const box = P.map((o, i) => { const w = near(i, 3, 0.7), h_ = near(i, 4, 0.7); return [X[i] - 0.5, Y[i] + h_ * 0.5 - 0.5, Math.min(1.3, w * 1.34), Math.min(1.3, h_ * 1.2)]; }), k = uid('e'), m0 = box[0].map((v) => round(v, 4)), rough = clamp((110 - 7 / near(P.length >> 1, 4, 0.5)) / 101, 0.15, 1) ** 2; // 顔の高さを、およそ7つのます目にする
    q.fx.push({ id: fx, a: fx === 'mosaic' ? round(rough, 3) : 0.7, k, mask: { type: 'circle', x: m0[0], y: m0[1], w: m0[2], h: m0[3], rot: 0, feather: 0.05, round: 0 } }); if (P.length > 1) { q.kf ||= {}; ['x', 'y', 'w', 'h'].forEach((z, m) => { q.kf[`f.${k}.m_${z}`] = thin(P.map((o, i) => [o[0], box[i][m]]), m < 2 ? 0.0015 : 0.006).map(([t, v]) => ({ t: round(t, 3), v: round(v, 4), e: 'lin' })); }); }
  } }); select(c.id); emit('repanel'); toast(`${ps.length > 1 ? `${ps.length}人の` : ''}顔をかくしました。書き出す前に、全部のコマで確かめてください`); return ps.length;
});

on('trackmask', (o) => trackIt(o)); on('needpath', (a) => needPath(a));
on('commands', (C) => {
  C('clip.scene', '場面の切れ目を見つける…', '', () => sceneDetect()); C('clip.stab', '手ぶれを補正する', '', () => stabilize()); C('clip.face', '顔をモザイクでかくす', '', () => hideFace()); C('clip.reframe', '主役を真ん中にそろえる', '', () => reframe()); C('seq.reframe', '自動リフレーム（比率を変える）…', '', askReframe);
  C('clip.track', '映っている物を追いかける', '', () => { const c = selected(); if (!c || !isVisual(c)) return toast('クリップか文字を選んでください'); if (c.type === 'video') { if (!c.mask?.type) { edit('マスク', () => { hold(); get(c.id).mask = { type: 'circle', x: 0, y: 0, w: 0.4, h: 0.3, rot: 0, feather: 0.1, round: 0 }; }); setMode('mask', { c: get(c.id) }); emit('panel', 'mask'); return toast('追いかけたい物にマスクを合わせて、もう一度選んでください'); } return trackIt({ id: c.id }); } const host = [...S.P.clips].reverse().find((x) => x.type === 'video' && asset(x)?.kind === 'video' && x !== c && S.t >= x.start && S.t < end(x) && S.P.tracks.indexOf(track(x.track)) < S.P.tracks.indexOf(track(c.track))); if (!host) return toast('下に動画がある所で使えます'); trackIt({ id: c.id, follow: host.id }); });
});
export { duration, trackIt, reframe };
