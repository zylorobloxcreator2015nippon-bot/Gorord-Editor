// プロジェクトの時刻 t の1コマを組み立てる。プレビューも書き出しも同じ道を通る
import { S, clamp, emit, hex2rgb } from './util.js';
import { Engine, quad } from './gl.js';
import { asset, duration, end, get, kfVal, mains, seqP, shows, transitionAt, srcTime, rateAt, isMedia, track } from './project.js';
import './flow.js';
import { VideoPool } from './media.js';
import { lookLut, curveTexData, curveActive } from './color.js';
import { textImage, shapeImage, animState, flowX, tracePath } from './text.js';
import { cutMask } from './cut.js';
import { hueActive, hueTex } from './grade2.js';

export class Renderer {
  constructor(canvas) { this.cv = canvas; this.eng = new Engine(canvas); this.boxes = new Map(); }

  /** 素材の置かれる位置と大きさ（px） */
  box(P, c, t, W, H, w, h, st) {
    if (c.stab?.on) { const q = this.stab?.(c, srcTime(c, t - c.start)); if (q) st = { ...st, sx_: q }; }
    const u = t - c.start, still = P.kind === 'image', v = (k) => (still ? c[k] : kfVal(c, k, u, c[k]));
    const cr = cropAt(c, u, still), k = cr ? [1 - cr.l - cr.r, 1 - cr.t - cr.b] : [1, 1];
    let bw, bh;
    if (c.type === 'text' || c.type === 'shape') { bw = w; bh = h; } else if (c.type === 'gen' || c.type === 'gfx') { bw = W * k[0]; bh = H * k[1]; } else {
      const a = (w * k[0]) / (h * k[1]), f = c.fit === 'cover' ? Math.max(W / a, H) : Math.min(W / a, H);
      bh = f; bw = f * a;
    }
    const s = v('scale') * (st?.s ?? 1), m = Math.min(W, H), w2 = bw * s * (v('sx') ?? 1), h2 = bh * s * (v('sy') ?? 1), rot = v('rot') + (st?.r || 0); let cx = W / 2 + v('x') * W + (st?.dx || 0) * m, cy = H / 2 + v('y') * H + (st?.dy || 0) * m;
    const q = st?.sx_; if (q) { const r = (rot * Math.PI) / 180, dx = q.dx * w2, dy = q.dy * h2; return { cx: cx + dx * Math.cos(r) - dy * Math.sin(r), cy: cy + dx * Math.sin(r) + dy * Math.cos(r), w: w2 * q.s, h: h2 * q.s, rot: rot + q.r, op: v('op') * (st?.op ?? 1) }; } // 手ぶれ補正
    const ax = v('ax') || 0, ay = v('ay') || 0; if (ax || ay) { const r = (rot * Math.PI) / 180, dx = -ax * w2, dy = -ay * h2; cx += ax * bw + dx * Math.cos(r) - dy * Math.sin(r); cy += ay * bh + dx * Math.sin(r) + dy * Math.cos(r); } // アンカーポイントを軸に回す・拡大する
    return { cx, cy, w: w2, h: h2, rot, op: v('op') * (st?.op ?? 1) };
  }

  /** 見た目の設定をエンジンの形に直す */
  look(P, c, u, t, opt) {
    const e = this.eng, o = { blend: c.blend, t: u, beat: opt.beat || 0, flipH: c.flipH, flipV: c.flipV, crop: opt.cropping === c.id ? null : cropAt(c, u, P.kind === 'image'), radius: c.radius, border: c.border, borderColor: c.borderColor, shadow: c.shadow };
    if (opt.bypass === c.id || opt.raw) return o;
    let g = c.grade;
    if (c.kf && P.kind !== 'image') for (const k in c.kf) if (k.startsWith('g.')) { if (g === c.grade) g = { ...g }; g[k.slice(2)] = kfVal(c, k, u, g[k.slice(2)] || 0); }
    if (g && Object.keys(g).length) o.grade = g;
    if (g?.skin) o.skin = g.skin;
    if (g?.blur) o.blur = g.blur;
    if (c.wheels) o.wheels = wheelRgb(c.wheels);
    if (c.hsl) { const f = new Float32Array(24); for (const i in c.hsl) c.hsl[i].forEach((v, k) => { f[i * 3 + k] = v; }); if (f.some(Boolean)) o.hsl = f; }
    if (curveActive(c.curves)) { const key = JSON.stringify(c.curves); if (!e.luts.has(key)) { if (e.luts.size > 90) e.luts.clear(); e.luts.set(key, e.tex(256, 1, curveTexData(c.curves))); } o.curve = e.luts.get(key); }
    if (hueActive(c.hc)) { const key = 'h' + JSON.stringify(c.hc); if (!e.luts.has(key)) { if (e.luts.size > 90) e.luts.clear(); e.luts.set(key, e.tex(256, 5, hueTex(c.hc))); } o.huec = e.luts.get(key); }
    if (c.hsls?.on) o.sec = c.hsls; if (g?.vig) o.vig = [g.vig, c.vig?.m ?? 0.5, c.vig?.r ?? 0, c.vig?.f ?? 0.5];
    if (c.look?.id && c.look.a > 0) { const l = lookLut(c.look.id); if (l) o.look = { tex: e.lut3d('look.' + c.look.id, l.n, l.data), a: c.look.a }; }
    if (c.lut) { const a = S.assets.get(c.lut); if (a?.lut) o.lut = { tex: e.lut3d('lut.' + a.id, a.lut.n, a.lut.data), a: c.lutA ?? 1 }; }
    if (c.key?.on) o.key = c.key;
    if (c.fx?.length) o.fx = c.fx.filter((f) => !f.off).map((f) => { if (P.kind === 'image' || !f.k || !c.kf) return f; let q = f; for (const key in c.kf) if (key.startsWith('f.' + f.k + '.')) { const n = key.slice(f.k.length + 3), v = kfVal(c, key, u, null); if (q === f) q = { ...f }; if (n.startsWith('m_')) q.mask = { ...q.mask, [n.slice(2)]: v }; else q[n] = v; } return q; });
    const paths = [c.mask, ...(c.masks || [])].filter((m) => m?.type); if (paths.length > 1 || paths[0]?.type === 'path') o.vm = paths.map((m) => { if (m !== c.mask || P.kind === 'image' || !c.kf) return m; const q = { ...m }; for (const k of ['x', 'y', 'w', 'h', 'rot', 'feather', 'pts']) if (c.kf['m.' + k]) q[k] = kfVal(c, 'm.' + k, u, q[k]); return q; }); else if (c.mask?.type) { const m = (o.mask = { ...c.mask }); if (P.kind !== 'image') for (const k of ['x', 'y', 'w', 'h', 'rot', 'feather']) if (c.kf?.['m.' + k]) m[k] = kfVal(c, 'm.' + k, u, m[k]); }
    if (c.maskImg && opt.nomask !== c.id) { const a = S.assets.get(c.maskImg); if (a?.cv) o.pmask = { ...e.upload('mask.' + a.id, a.cv, a.w, a.h, a.ver), inv: c.maskInv }; }
    return o;
  }

  /** ペンの形や複数のマスクを1枚にまとめる */
  vmask(c, list, w, h) {
    const e = this.eng, k = Math.min(1, 720 / Math.max(w, h)), W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k)); let acc = null;
    list.forEach((m, i) => {
      const id = `vm.${c.id}.${i}`, key = JSON.stringify([m.type, m.pts, m.x, m.y, m.w, m.h, m.rot, m.round, W, H]), cc = (this.vmc ||= new Map()); let q = cc.get(id); if (!q) { q = { cv: document.createElement('canvas'), ver: 0 }; cc.set(id, q); if (cc.size > 40) cc.delete(cc.keys().next().value); }
      if (q.key !== key) { q.cv.width = W; q.cv.height = H; const g = q.cv.getContext('2d'); g.fillStyle = '#fff'; g.translate(W / 2 + (m.x || 0) * W, H / 2 + (m.y || 0) * H); g.rotate(((m.rot || 0) * Math.PI) / 180); g.beginPath(); const mw = (m.w ?? 0.6) * W, mh = (m.h ?? 0.6) * H; if (m.type === 'path') { const sx = m.w ?? 1, sy = m.h ?? 1; tracePath(g, m.pts, true, (x) => (x - 0.5) * W * sx, (y) => (y - 0.5) * H * sy); } else if (m.type === 'circle') g.ellipse(0, 0, mw / 2, mh / 2, 0, 0, 7); else if (m.type === 'linear') g.rect(-9999, -9999, 19998, 9999); else if (m.type === 'mirror') g.rect(-9999, -mh / 2, 19998, mh); else g.roundRect(-mw / 2, -mh / 2, mw, mh, (m.round || 0) * Math.min(mw, mh) * 0.5); g.fill(); q.key = key; q.ver++; }
      let r = e.rt(W, H); e.copy(e.upload(id, q.cv, W, H, q.ver), r); const f = (m.feather || 0) * Math.min(W, H) * 0.35; if (f > 0.6) { const b = e.blur(r, W, H, f); e.copy(b, r); e.free(b); } if (m.inv) r = e.invA(r); if (!acc) acc = r; else { const z = e.combine(acc, r, m.mode); e.free(acc, r); acc = z; }
    }); return acc;
  }

  clip(dst, P, c, t, src, opt, W, H) {
    const e = this.eng, u = t - c.start;
    if (c.hidden) return;
    if (c.type === 'fx' || c.type === 'adjust') return this.overlayFx(dst, P, c, u, t, opt, W, H);
    let s, st = null, rt = null;
    if (c.type === 'text' || c.type === 'shape') {
      const im = (c.type === 'text' ? textImage : shapeImage)(c, W, H, u, P.kind === 'image' || opt.still);
      st = im.st; s = { ...e.upload('t.' + c.id, im.cv, im.cv.width, im.cv.height, im.ver), dw: im.w, dh: im.h, bw: im.bw, bh: im.bh };
    } else {
      if (c.type === 'gfx') { rt = this.group(P, c, u, src, opt, W, H); s = rt; } else if (c.type === 'gen') { const k = Math.min(1, 1280 / Math.max(W, H)); rt = e.gen(c.gen, Math.round(W * k), Math.round(H * k), (c.t0 || 0) + u * (c.speed || 1), c.gp); s = rt; } else if (asset(c)?.kind === 'seq') {
        // 入れ子：中のシーケンスを1枚に描いてから、ふつうの映像と同じに扱う
        const Q = seqP(asset(c)); if (!Q || (opt.depth || 0) > 5) return; const k = Math.min(1, Math.max(W / Q.w, H / Q.h)); rt = this.frame(Q, clamp(srcTime(c, u), 0, Math.max(0, duration(Q) - 1e-3)), src.sub?.(c) || src, Math.max(8, Math.round(Q.w * k)), Math.max(8, Math.round(Q.h * k)), { beat: opt.beat, still: opt.still, depth: (opt.depth || 0) + 1 }); s = rt;
      } else {
        const f = src.frame(c, u, e);
        if (!f) return; if (f.once) rt = f;
        s = f.tex ? f : { ...e.upload(f.key, f.src, f.w, f.h, f.ver, f.mip), w: f.w, h: f.h };
      }
      if (c.anim) st = animState(c, u);
    }
    const w0 = s.dw || s.w, h0 = s.dh || s.h, b = this.box(P, c, t, W, H, w0, h0, st);
    if (b.w < 0.5 || b.h < 0.5) { e.free(rt); return; }
    if (c.text?.anc) { const d = ((c.text.anc === 'l' ? 1 : -1) * b.w * s.bw) / s.dw / 2, r = (b.rot * Math.PI) / 180; b.cx += d * Math.cos(r); b.cy += d * Math.sin(r); } // 端をそろえた文字
    const g = quad(W, H, b.cx, b.cy, b.w, b.h, b.rot, c.pin), o = this.look(P, c, u, t, opt);
    o.op = clamp(b.op, 0, 1); if (o.vm && dst) o.vmask = this.vmask(c, o.vm, b.w, b.h);
    if (st?.blur) o.blur = (o.blur || 0) + st.blur;
    if (c.cut?.on && isMedia(c) && opt.bypass !== c.id) { const m = cutMask(c, s, e, src, u); if (m) o.cut = { ...c.cut, tex: m.tex, w: m.w, h: m.h, mode: { remove: 0, blur: 1, color: 2, bw: 3, dim: 4, invert: 5 }[c.cut.mode] || 0 }; }
    if (dst) e.layer(dst, s, g, o); e.free(o.vmask);
    if (opt.boxes) { const f = c.type === 'gfx' && this.gbox, k = f ? quad(W, H, b.cx + ((f[0] + f[2]) / 2 - W / 2) * (b.w / W), b.cy + ((f[1] + f[3]) / 2 - H / 2) * (b.h / H), ((f[2] - f[0]) * b.w) / W, ((f[3] - f[1]) * b.h) / H, b.rot) : s.bw ? quad(W, H, b.cx, b.cy, (b.w * s.bw) / s.dw, (b.h * s.bh) / s.dh, b.rot) : g; this.boxes.set(c.id, { pts: k.pts, cx: f ? (k.pts[0][0] + k.pts[2][0]) / 2 : b.cx, cy: f ? (k.pts[0][1] + k.pts[2][1]) / 2 : b.cy, w: k.w, h: k.h, rot: b.rot, sw: s.w, sh: s.h }); }
    e.free(rt);
  }

  /** グラフィック：中の文字と図形を、1枚の透明な絵にまとめて描く。長さを変えても、始まりと終わりの動きは保つ */
  group(P, c, u, src, opt, W, H) {
    const e = this.eng, rt = e.rt(W, H), T = (c.t0 || 0) + c.dur + (c.t1 || 0), lu = u + (c.t0 || 0), keep = this.boxes; e.clear(rt, [0, 0, 0, 0]); this.boxes = new Map();
    (c.items || []).forEach((it, i) => { if (it.hidden) return; const st = it.start || 0, q = { ...it, id: c.id + '.' + i, start: st, dur: it.len || Math.max(0.1, T - st), track: c.track }; if (it.fit && it.kf) { const k = q.dur / it.fit; q.kf = Object.fromEntries(Object.entries(it.kf).map(([n, l]) => [n, l.map((z) => ({ ...z, t: z.t * k }))])); } if (lu < st - 1e-4 || lu >= st + q.dur) return; if (it.flow) q.kf = { ...q.kf, x: flowX(q, W, H, q.dur) }; this.clip(rt, P, q, lu, src, { ...opt, bypass: null, raw: false, boxes: true }, W, H); });
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [k, b] of this.boxes) { if (c.items[+k.split('.').pop()]?.wide) continue; for (const [x, y] of b.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } } this.boxes = keep; this.gbox = x1 > x0 ? [Math.max(0, x0), Math.max(0, y0), Math.min(W, x1), Math.min(H, y1)] : null; return rt;
  }

  overlayFx(dst, P, c, u, t, opt, W, H) {
    const e = this.eng, env = P.kind === 'image' ? 1 : Math.min(c.fi ? clamp(u / c.fi, 0, 1) : 1, c.fo ? clamp((c.dur - u) / c.fo, 0, 1) : 1) * kfVal(c, 'op', u, c.op);
    let mask = null;
    const o = this.look(P, c, u, t, opt);
    if (o.mask) mask = e.shapeMask(Math.round(W / 2), Math.round(H / 2), o.mask);
    else if (o.vm) mask = this.vmask(c, o.vm, W, H); else if (o.pmask) { mask = e.rt(Math.round(W / 2), Math.round(H / 2)); e.copy(o.pmask, mask); }
    if (c.type === 'adjust') { o.op = env; if (opt.bypass !== c.id) e.adjust(dst, o, mask); } else {
      let L = e.rt(W, H); e.copy(dst, L);
      for (const f of o.fx || []) L = e.fx(L, { ...f, a: (f.a ?? 1) * env }, u, opt.beat || 0);
      if (mask) { const r = e.mixMask(dst, L, mask, 1); e.free(L); L = r; }
      e.copy(L, dst); e.free(L);
    }
    e.free(mask);
  }

  /** ほかのクリップの形や明るさで切り抜いて重ねる（トラックマット） */
  matted(dst, P, c, mt, tt, t, src, opt, W, H) {
    const e = this.eng, A = e.rt(W, H), B = e.rt(W, H); e.clear(A, [0, 0, 0, 0]); e.clear(B, [0, 0, 0, 0]); this.clip(A, P, { ...c, blend: 'normal' }, tt, src, opt, W, H); if (shows(mt, t)) this.clip(B, P, { ...mt, blend: 'normal' }, Math.max(t, mt.start), src, { ...opt, boxes: false }, W, H);
    const r = e.matte(A, B, c.matte.mode === 'l', c.matte.inv); e.layer(dst, r, { m: [2, 0, 0, 0, 2, 0, -1, -1, 1], w: W, h: H }, { blend: c.blend }); e.free(A, B, r);
  }

  /** メインの1本。余白のぼかし背景もここで敷く */
  mainInto(dst, P, c, t, src, opt, W, H) {
    if (P.bg === 'blur' && isMedia(c) && c.type !== 'gen') {
      const bgc = { ...c, id: c.id + '~', x: 0, y: 0, scale: 1.08, rot: 0, op: 1, fit: 'cover', blend: 'normal', kf: {}, fx: [], anim: null, mask: null, maskImg: null, cut: null, key: null, radius: 0, border: 0, shadow: null, pin: null, grade: { ...c.grade, blur: 0.62, bright: -0.12 } };
      this.clip(dst, P, bgc, t, { frame: () => src.frame(c, t - c.start, this.eng) }, { ...opt, boxes: false }, W, H);
    }
    this.clip(dst, P, c, t, src, opt, W, H);
  }

  /** 1コマ描いて RT を返す（呼び出し側で present / free） */
  frame(P, t, src, W, H, opt = {}) {
    const e = this.eng;
    if (opt.boxes) this.boxes.clear();
    const acc = e.rt(W, H), bg = opt.depth ? [0, 0, 0, 0] : P.bg && P.bg[0] === '#' ? [...hex2rgb(P.bg).map((x) => x / 255), 1] : P.bg === 'none' ? [0, 0, 0, 0] : [0, 0, 0, 1];
    e.clear(acc, bg);
    if (P.kind === 'image') { for (const c of P.clips) this.clip(acc, P, c, t, src, opt, W, H); return acc; }
    const solo = P.tracks.some((x) => x.kind !== 'audio' && x.solo), mattes = new Set(P.clips.filter((c) => c.matte && !c.off).map((c) => c.matte.id));
    for (const tr of P.tracks) {
      if (tr.kind === 'audio' || tr.hidden || (solo && !tr.solo)) continue; const main = tr.kind === 'main', put = (dst, c, tt, o) => { const mt = c.matte && !o.raw && get(c.matte.id, P); if (mt && mt !== c) return this.matted(dst, P, c, mt, tt, t, src, o, W, H); return main ? this.mainInto(dst, P, c, tt, src, o, W, H) : this.clip(dst, P, c, tt, src, o, W, H); };
      const x = opt.still ? null : transitionAt(t, P, tr.id);
      if (x) { // 切り替え中：下の絵の上に前後をそれぞれ描いて、つなぐ
        const A = e.rt(W, H), B = e.rt(W, H), lim = (c) => clamp(t, c.start, end(c) - 1e-3), hold = (c) => (c.type === 'video' || c.type === 'gen' ? t : lim(c)); e.copy(acc, A); e.copy(acc, B);
        if (x.a) put(A, x.a, hold(x.a), { ...opt, boxes: opt.boxes && x.p < 0.5 }); if (x.b) put(B, x.b, hold(x.b), { ...opt, boxes: opt.boxes && x.p >= 0.5 }); e.trans(A, B, x.id, x.p, acc); e.free(A, B); continue;
      }
      if (main) { const m = mains(P); let c = m.findLast((k) => shows(k, t)); const l = m[m.length - 1]; if (!c && l && !l.off && t >= end(l) && t <= end(l) + 0.05) c = l; if (c) put(acc, c, clamp(t, c.start, end(c) - 0.001), opt); continue; }
      for (const c of P.clips) if (c.track === tr.id && shows(c, t) && !mattes.has(c.id)) put(acc, c, Math.max(t, c.start), opt);
    }
    return acc;
  }
  present(rt) { this.eng.present(rt); this.eng.free(rt); this.eng.sweep(); }
}

/** クロップ（キーフレーム込み） */
const cropAt = (c, u, still) => { if (still || !c.kf || !(c.kf['cr.l'] || c.kf['cr.r'] || c.kf['cr.t'] || c.kf['cr.b'])) return c.crop; const q = { l: 0, t: 0, r: 0, b: 0, ...c.crop }; for (const k of ['l', 't', 'r', 'b']) q[k] = clamp(kfVal(c, 'cr.' + k, u, q[k]), 0, 0.98); if (q.l + q.r > 0.98) q.r = 0.98 - q.l; if (q.t + q.b > 0.98) q.b = 0.98 - q.t; return q; };
const wheelRgb = (w) => { const f = (a) => { if (!a) return [0, 0, 0, 0]; const [x, y, l] = a, h = Math.atan2(y, x), r = Math.min(1, Math.hypot(x, y)); const c = [0, 2.0944, 4.18879].map((o) => Math.cos(h - o) * r); return [...c, l || 0]; }; return { l: f(w.l), m: f(w.m), h: f(w.h) }; };

/** 同じ動画を切っただけの続きなら、同じプレイヤーを使い回す */
export function chains(P) {
  const map = new Map();
  for (const tr of P.tracks) { if (tr.kind === 'audio') continue; const m = P.clips.filter((c) => c.track === tr.id && c.type === 'video').sort((x, y) => x.start - y.start);
    m.forEach((c, i) => { const p = m[i - 1], cont = p && Math.abs(end(p) - c.start) < 0.02 && p.asset === c.asset && !p.trans && !p.rev && !c.rev && !p.curve && !c.curve && Math.abs((p.speed || 1) - (c.speed || 1)) < 0.001 && Math.abs(p.in + p.len - c.in) < 0.04; map.set(c.id, cont ? map.get(p.id) : c.id); }); }
  return map;
}

/** プレビュー用：<video> と画像から今のコマを渡す */
export class PreviewSource {
  constructor(limit) { this.pool = new VideoPool(6); this.limit = limit; this.ch = new Map(); }
  refresh(P) { this.ch = chains(P); const go = (Q, d) => { for (const c of Q.clips) { const q = seqP(asset(c)); if (q && d < 6) { for (const [k, v] of chains(q)) this.ch.set(k, v); go(q, d + 1); } } }; go(P, 0); }
  key(c) { return 'v.' + (this.ch.get(c.id) || c.id); }
  /** 使う動画と、もうすぐ使う動画の頭出し */
  prime(P, t, playing) { const act = new Set(); this.reach(P, t, playing, act, 0); this.pool.pauseAll(act); }
  reach(P, t, playing, act, depth) {
    for (const c of P.clips) {
      if (c.type !== 'video') continue;
      const a = asset(c); if (!a || c.off) continue;
      if (a.kind === 'seq') { const Q = seqP(a); if (Q && depth < 6 && t >= c.start - 0.5 && t < end(c)) this.reach(Q, srcTime(c, t - c.start), playing && t >= c.start && !c.rev && (c.speed || 1) === 1, act, depth + 1); continue; }
      const pad = c.trans ? c.trans.dur / 2 : 0, pv = P.clips.find((x) => x.trans && x.track === c.track && Math.abs(end(x) - c.start) < 0.02), tr = pv ? pv.trans.dur / 2 : 0;
      const near = t >= c.start - tr - 1e-4 && t < end(c) + pad, soon = !near && t < c.start && c.start - t < 1.6;
      if (!near && !soon) continue;
      const key = this.key(c); if (act.has(key)) continue;
      const it = this.pool.item(key, a);
      if (near) { act.add(key); this.pool.sync(it, srcTime(c, t - c.start), rateAt(c, t - c.start), playing && !c.rev); } else if (it.v.paused && !it.v.seeking) this.pool.sync(it, srcTime(c, 0), 1, false);
    }
  }
  frame(c) {
    const a = asset(c); if (!a) return null;
    if (a.kind === 'image') return a.cv ? { key: 'i.' + a.id, src: a.cv, w: a.w, h: a.h, ver: a.ver, mip: true } : null;
    const key = this.key(c), it = this.pool.map.get(key);
    if (it && it.ok && it.v.readyState >= 2) return { key, ...this.pool.source(key, it, this.limit) };
    if (it && this.pool.map.get(key)?.had) return null;
    // まだ読み込めていない間はサムネイルで代用
    const th = a.thumbs;
    if (th?.done) { const i = clamp(Math.floor(srcTime(c, clamp(S.t - c.start, 0, c.dur)) / th.step), 0, th.done - 1); th.tmp ||= document.createElement('canvas'); if (th.ti !== i) { th.tmp.width = th.tw; th.tmp.height = th.th; th.tmp.getContext('2d').drawImage(th.cv, (i % th.cols) * th.tw, Math.floor(i / th.cols) * th.th, th.tw, th.th, 0, 0, th.tw, th.th); th.ti = i; th.tv = (th.tv || 0) + 1; } return { key: 'th.' + a.id, src: th.tmp, w: th.tw, h: th.th, ver: th.tv }; }
    return null;
  }
}
export { emit };
