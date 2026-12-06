// Set creation/modification time in an MP4/MOV (mvhd, tkhd, mdhd) without rewriting the file:
// only the moov box is read and patched; the rest stays a slice of the original Blob.

const EPOCH_1904 = 2082844800;
const CONTAINERS = new Set(['moov', 'trak', 'mdia']);

async function bytes(blob, a, b) { return new Uint8Array(await blob.slice(a, b).arrayBuffer()); }

/** Find top-level boxes: [{type, start, size, header}] */
export async function topBoxes(blob) {
  const out = [];
  let p = 0;
  while (p + 8 <= blob.size) {
    const h = await bytes(blob, p, Math.min(p + 16, blob.size));
    const v = new DataView(h.buffer);
    let size = v.getUint32(0);
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    let header = 8;
    if (size === 1) { if (h.length < 16) break; size = Number(v.getBigUint64(8)); header = 16; }
    else if (size === 0) size = blob.size - p;
    if (size < header || p + size > blob.size) break;
    out.push({ type, start: p, size, header });
    p += size;
  }
  return out;
}

function patchTimes(moov, mp4Time) {
  const v = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  let count = 0;
  const walk = (start, end) => {
    let p = start;
    while (p + 8 <= end) {
      let size = v.getUint32(p); let header = 8;
      const type = String.fromCharCode(moov[p + 4], moov[p + 5], moov[p + 6], moov[p + 7]);
      if (size === 1) { size = Number(v.getBigUint64(p + 8)); header = 16; }
      else if (size === 0) size = end - p;
      if (size < header || p + size > end) return;
      if (CONTAINERS.has(type)) walk(p + header, p + size);
      else if (type === 'mvhd' || type === 'tkhd' || type === 'mdhd') {
        const b = p + header; const version = moov[b];
        if (version === 1) { v.setBigUint64(b + 4, BigInt(mp4Time)); v.setBigUint64(b + 12, BigInt(mp4Time)); }
        else { v.setUint32(b + 4, mp4Time); v.setUint32(b + 8, mp4Time); }
        count++;
      }
      p += size;
    }
  };
  const h = v.getUint32(0) === 1 ? 16 : 8;
  walk(h, moov.length);
  return count;
}

/** Return a new Blob with times set, or null when no moov box/time field was found. */
export async function mp4WithDate(blob, unixSeconds) {
  const boxes = await topBoxes(blob);
  const moov = boxes.find((b) => b.type === 'moov');
  if (!moov || moov.size > 256 * 1024 * 1024) return null;
  if (!boxes.some((b) => b.type === 'ftyp' || b.type === 'mdat' || b.type === 'wide')) return null;
  const data = await bytes(blob, moov.start, moov.start + moov.size);
  const n = patchTimes(data, Math.max(0, unixSeconds + EPOCH_1904));
  if (!n) return null;
  return new Blob([blob.slice(0, moov.start), data, blob.slice(moov.start + moov.size)], { type: blob.type || 'video/mp4' });
}

/** Read mvhd creation time as unix seconds (for tests / reports). */
export async function mp4CreationTime(blob) {
  const moov = (await topBoxes(blob)).find((b) => b.type === 'moov');
  if (!moov) return null;
  const data = await bytes(blob, moov.start, moov.start + moov.size);
  const v = new DataView(data.buffer);
  for (let p = moov.header; p + 8 <= data.length;) {
    const size = v.getUint32(p);
    const type = String.fromCharCode(data[p + 4], data[p + 5], data[p + 6], data[p + 7]);
    if (type === 'mvhd') {
      const b = p + 8;
      return (data[b] === 1 ? Number(v.getBigUint64(b + 4)) : v.getUint32(b + 4)) - EPOCH_1904;
    }
    if (size < 8) break;
    p += size;
  }
  return null;
}
