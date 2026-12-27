// The hand detector wants its two networks in one uncompressed zip. Some hosts refuse to serve zips and
// .tflite files, so the networks are stored as base64 text and the zip is put together here.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type Field = [at: number, width: 2 | 4, value: number];
function header(signature: number, size: number, fields: Field[]): Uint8Array {
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  for (const [at, width, value] of fields) if (width === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
  return bytes;
}

/** A zip with every file stored as it is. */
export function bundle(files: Record<string, Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = [], index: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const label = new TextEncoder().encode(name), crc = crc32(data), size = data.length;
    // Networks are read in place, so each starts on a 64-byte boundary.
    const pad = (64 - (offset + 30 + label.length) % 64) % 64;
    parts.push(header(0x04034b50, 30, [[4, 2, 20], [14, 4, crc], [18, 4, size], [22, 4, size], [26, 2, label.length], [28, 2, pad]]), label, new Uint8Array(pad), data);
    index.push(header(0x02014b50, 46, [[4, 2, 20], [6, 2, 20], [16, 4, crc], [20, 4, size], [24, 4, size], [28, 2, label.length], [42, 4, offset]]), label);
    offset += 30 + label.length + pad + size;
  }
  const count = index.length / 2, size = index.reduce((sum, b) => sum + b.length, 0);
  const end = header(0x06054b50, 22, [[8, 2, count], [10, 2, count], [12, 4, size], [16, 4, offset]]);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const p of [...parts, ...index, end]) { out.set(p, at); at += p.length; }
  return out;
}
