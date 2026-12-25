// 無圧縮ZIPの読み書き（プロジェクトの持ち出し用）
const T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc = (u) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export async function zip(files) {
  const parts = [], dir = []; let off = 0;
  for (const { name, data } of files) {
    const u = new Uint8Array(typeof data === 'string' ? new TextEncoder().encode(data) : await data.arrayBuffer()), n = new TextEncoder().encode(name), c = crc(u), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, u.length, true); h.setUint32(22, u.length, true); h.setUint16(26, n.length, true);
    const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 33, true); d.setUint32(16, c, true); d.setUint32(20, u.length, true); d.setUint32(24, u.length, true); d.setUint16(28, n.length, true); d.setUint32(42, off, true);
    parts.push(h.buffer, n, u); dir.push(d.buffer, n); off += 30 + n.length + u.length;
  }
  const size = dir.reduce((a, b) => a + (b.byteLength ?? b.length), 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, e.buffer], { type: 'application/zip' });
}
export async function unzip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer()); let p = tail.byteLength - 22; while (p >= 0 && tail.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw new Error('ZIPではありません');
  const n = tail.getUint16(p + 10, true), size = tail.getUint32(p + 12, true), at = tail.getUint32(p + 16, true), d = new DataView(await blob.slice(at, at + size).arrayBuffer()), out = {}; let o = 0;
  for (let i = 0; i < n; i++) { const m = d.getUint16(o + 10, true), len = d.getUint32(o + 24, true), nl = d.getUint16(o + 28, true), x = d.getUint16(o + 30, true), c = d.getUint16(o + 32, true), off = d.getUint32(o + 42, true), name = new TextDecoder().decode(new Uint8Array(d.buffer, d.byteOffset + o + 46, nl)); if (m !== 0) throw new Error('このZIPは開けません'); const lh = new DataView(await blob.slice(off, off + 30).arrayBuffer()), st = off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true); out[name] = blob.slice(st, st + len); o += 46 + nl + x + c; }
  return out;
}
