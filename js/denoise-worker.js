// 声の掃除：背景のノイズと部屋の響きを、周波数ごとに弱める（別スレッドで計算）
function fft(re, im, inv) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const a = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1; for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const p = i + k, q = p + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
onmessage = ({ data: { id, chans, nr, dr, sr } }) => {
  const N = 2048, H = N / 4, B = N / 2 + 1, win = Float32Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))), len = chans[0].length, frames = Math.max(1, Math.ceil((len + N) / H)), out = chans.map(() => new Float32Array(len));
  // 静かな所から、周波数ごとのノイズの大きさを見積もる
  const mono = chans.length > 1 ? Float32Array.from(chans[0], (v, i) => (v + chans[1][i]) / 2) : chans[0], step = Math.max(1, Math.floor(frames / 500)), pw = [], re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f += step) { const o = f * H - N / 2; let e = 0; for (let i = 0; i < N; i++) { re[i] = (mono[o + i] || 0) * win[i]; im[i] = 0; e += re[i] * re[i]; } if (e < 1e-9) continue; fft(re, im); const p = new Float32Array(B); for (let k = 0; k < B; k++) p[k] = re[k] * re[k] + im[k] * im[k]; pw.push([e, p]); }
  pw.sort((a, b) => a[0] - b[0]); const q = pw.slice(0, Math.max(3, Math.floor(pw.length * 0.14))), noise = new Float32Array(B); for (const [, p] of q) for (let k = 0; k < B; k++) noise[k] += p[k] / q.length; for (let k = 1; k < B - 1; k++) noise[k] = (noise[k - 1] + noise[k] * 2 + noise[k + 1]) / 4;
  const over = 1.4 + nr * 2.6, floor = Math.pow(10, -(8 + nr * 26) / 20), gain = new Float32Array(B).fill(1), late = new Float32Array(B), hist = [], delay = Math.max(1, Math.round((0.045 * sr) / H)), decay = Math.pow(10, (-3 * H) / sr / (0.35 + dr * 0.5));
  const R = chans.map(() => [new Float64Array(N), new Float64Array(N)]), G = new Float32Array(B);
  for (let f = 0; f < frames; f++) {
    const o = f * H - N / 2, P = new Float32Array(B);
    chans.forEach((x, c) => { const [r, m] = R[c]; for (let i = 0; i < N; i++) { r[i] = (x[o + i] || 0) * win[i]; m[i] = 0; } fft(r, m); for (let k = 0; k < B; k++) P[k] += (r[k] * r[k] + m[k] * m[k]) / chans.length; });
    if (dr > 0) { hist.push(P); if (hist.length > delay) { const z = hist.shift(); for (let k = 0; k < B; k++) late[k] = Math.max(late[k] * decay, z[k] * decay ** delay); } }
    for (let k = 0; k < B; k++) { let g = 1; const p = P[k] + 1e-12; if (nr > 0) g = Math.max(floor, Math.sqrt(Math.max(0, 1 - (over * noise[k]) / p))); if (dr > 0) g *= Math.max(1 - dr * 0.88, Math.sqrt(Math.max(0, 1 - (dr * 0.95 * late[k]) / p))); G[k] = g; }
    for (let k = 0; k < B; k++) { const s = (G[Math.max(0, k - 1)] + G[k] * 2 + G[Math.min(B - 1, k + 1)]) / 4; gain[k] = s > gain[k] ? gain[k] + (s - gain[k]) * 0.75 : gain[k] + (s - gain[k]) * 0.32; }
    chans.forEach((x, c) => { const [r, m] = R[c]; for (let k = 0; k < B; k++) { r[k] *= gain[k]; m[k] *= gain[k]; if (k && k < N / 2) { r[N - k] = r[k]; m[N - k] = -m[k]; } } fft(r, m, true); const y = out[c]; for (let i = 0; i < N; i++) { const j = o + i; if (j >= 0 && j < len) y[j] += (r[i] / N) * win[i] * 0.5; } });
    if (f % 200 === 0) postMessage({ id, p: f / frames });
  }
  postMessage({ id, out }, out.map((x) => x.buffer));
};
