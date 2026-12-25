// 最初に開く見本のプロジェクト
import { S } from './util.js';
import { frame, mk, newProject, reflow, syncDur } from './project.js';
import { textClip, kenBurns } from './actions.js';
import { bgmAsset } from './audio.js';
import { addAsset } from './media.js';

export const DEMO = [
  { id: 'demo_sea', kind: 'video', name: '夕日の海', src: 'demo/sea.mp4', demo: true },
  { id: 'demo_city', kind: 'video', name: '夜の街', src: 'demo/city.mp4', demo: true },
  { id: 'demo_snow', kind: 'video', name: '雪山の朝', src: 'demo/snow.mp4', demo: true },
];
export async function demoVideo() {
  const P = newProject('video', 1080, 1920); P.name = '冬のひとり旅'; P.demo = true; P.bg = '#000000';
  S.P = P; S.docs.video = P;
  const vs = []; for (const d of DEMO) { try { vs.push(S.assets.get(d.id) || (await addAsset({ ...d }))); } catch (e) { console.warn('demo', e); } }
  let t = 0; const put = (c) => { c.track = 'main'; c.start = t; t += c.dur; P.clips.push(c); return c; };
  const vid = (i, a, len, gen, o = {}) => { const m = vs[i]; let c; if (m) { c = mk('video', { asset: m.id, name: m.name, in: a, len: Math.min(len, m.dur - a), fit: 'cover', ...o }); syncDur(c); } else c = mk('gen', { gen, dur: len, name: '見本', ...o }); return put(c); };
  const bar = frame((60 / 76) * 4);
  const A = vid(0, 0, bar, 'sea'); A.trans = { id: 'fade', dur: 0.8 };
  const B = vid(1, 0.2, bar, 'city'); B.trans = { id: 'leakt', dur: 0.8 };
  const C = vid(2, 0, bar, 'mount'); kenBurns(C, 1, 0.08);
  const add = (c, tr) => { c.track = tr; P.clips.push(c); return c; };
  const T = textClip('冬の\nひとり旅', 'title', { start: 0.35, dur: 2.6, y: -0.13 }); T.text.size = 0.17; T.text.lh = 1.22; add(T, 'v3');
  const cap = (s, st, d) => { const c = textClip(s, 'caption', { start: st, dur: d, y: 0.27, role: 'caption', box: 0.88 }); add(c, 'v3'); };
  cap('始発で、海まで。', B.start + 0.3, 2.3); cap('*空気*が、いちばんきれいな朝', C.start + 0.35, 2.4);
  add(mk('fx', { start: C.start, dur: C.dur, fx: [{ id: 'snow', a: 0.75 }], fi: 0.5, auto: 1 }), 'v2');
  reflow(P);
  return { P, bgm: async () => { const a = await bgmAsset('lofi', t, 12, 'demo_bgm'); return { a, len: t }; } };
}
