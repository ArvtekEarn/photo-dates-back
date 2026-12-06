// Write capture date (+ time-zone offset) and GPS into a JPEG's EXIF.
// A JPEG that already has an EXIF capture date is left alone.

const ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, BYTE = 1;
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };

const pad = (n, w = 2) => String(n).padStart(w, '0');

/** "YYYY:MM:DD HH:MM:SS" and "+HH:MM" for a unix time, in the given offset (minutes east of UTC). */
export function exifDate(unixSeconds, offsetMin) {
  const d = new Date((unixSeconds + offsetMin * 60) * 1000);
  const s = `${d.getUTCFullYear()}:${pad(d.getUTCMonth() + 1)}:${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const a = Math.abs(offsetMin);
  const off = `${offsetMin < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
  return { s, off };
}

/** Local offset (minutes east of UTC) of this machine's time zone at that instant. */
export const localOffset = (unixSeconds) => -new Date(unixSeconds * 1000).getTimezoneOffset();

function asciiVal(str) { const b = new TextEncoder().encode(str); const o = new Uint8Array(b.length + 1); o.set(b); return o; }

function dms(deg) {
  const a = Math.abs(deg);
  const d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60 * 10000);
  return [[d, 1], [m, 1], [s, 10000]];
}

// entries: [{tag, type, count, value: Uint8Array (raw little-endian bytes) }]
function ifdBytes(entries, base, nextExtra = 0) {
  entries.sort((a, b) => a.tag - b.tag);
  const head = 2 + entries.length * 12 + 4;
  let dataLen = 0;
  for (const e of entries) if (e.value.length > 4) dataLen += e.value.length + (e.value.length & 1);
  const out = new Uint8Array(head + dataLen);
  const v = new DataView(out.buffer);
  v.setUint16(0, entries.length, true);
  let data = head;
  entries.forEach((e, i) => {
    const p = 2 + i * 12;
    v.setUint16(p, e.tag, true); v.setUint16(p + 2, e.type, true); v.setUint32(p + 4, e.count, true);
    if (e.value.length <= 4) out.set(e.value, p + 8);
    else { v.setUint32(p + 8, base + data, true); out.set(e.value, data); data += e.value.length + (e.value.length & 1); }
  });
  v.setUint32(2 + entries.length * 12, nextExtra, true);
  return out;
}

const ascii = (tag, s) => { const value = asciiVal(s); return { tag, type: ASCII, count: value.length, value }; };
const long = (tag, n) => { const value = new Uint8Array(4); new DataView(value.buffer).setUint32(0, n, true); return { tag, type: LONG, count: 1, value }; };
const short = (tag, n) => { const value = new Uint8Array(4); new DataView(value.buffer).setUint16(0, n, true); return { tag, type: SHORT, count: 1, value }; };
const rationals = (tag, list) => {
  const value = new Uint8Array(list.length * 8); const v = new DataView(value.buffer);
  list.forEach(([n, d], i) => { v.setUint32(i * 8, n, true); v.setUint32(i * 8 + 4, d, true); });
  return { tag, type: RATIONAL, count: list.length, value };
};

/** Build the APP1 payload ("Exif\0\0" + TIFF). info: {unix, offsetMin, lat?, lon?, description?, orientation?} */
export function buildExif(info) {
  const { s: s0, off: off0 } = exifDate(info.unix, info.offsetMin);
  const s = info.local || s0, off = info.local ? '' : off0; // camera time has no known zone
  const ifd0 = [ascii(0x0132, s), long(0x8769, 0)];
  if (info.description) ifd0.push(ascii(0x010e, info.description));
  if (info.orientation) ifd0.push(short(0x0112, info.orientation));
  const hasGps = Number.isFinite(info.lat) && Number.isFinite(info.lon) && !(info.lat === 0 && info.lon === 0);
  if (hasGps) ifd0.push(long(0x8825, 0));
  const exif = [ascii(0x9003, s), ascii(0x9004, s)];
  if (off) exif.push(ascii(0x9010, off), ascii(0x9011, off), ascii(0x9012, off));
  const gps = hasGps ? [
    { tag: 0, type: BYTE, count: 4, value: new Uint8Array([2, 3, 0, 0]) },
    ascii(1, info.lat >= 0 ? 'N' : 'S'), rationals(2, dms(info.lat)),
    ascii(3, info.lon >= 0 ? 'E' : 'W'), rationals(4, dms(info.lon)),
  ] : null;
  // layout: header(8) | ifd0 | exif ifd | gps ifd  (offsets from TIFF start)
  const sizeOf = (entries) => 2 + entries.length * 12 + 4 + entries.reduce((t, e) => t + (e.value.length > 4 ? e.value.length + (e.value.length & 1) : 0), 0);
  const o0 = 8, oE = o0 + sizeOf(ifd0), oG = oE + sizeOf(exif);
  ifd0.find((e) => e.tag === 0x8769).value = long(0, oE).value;
  if (hasGps) ifd0.find((e) => e.tag === 0x8825).value = long(0, oG).value;
  const blocks = [ifdBytes(ifd0, o0), ifdBytes(exif, oE)];
  if (gps) blocks.push(ifdBytes(gps, oG));
  const tiffLen = 8 + blocks.reduce((t, b) => t + b.length, 0);
  const out = new Uint8Array(6 + tiffLen);
  out.set([0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]);
  let p = 14;
  for (const b of blocks) { out.set(b, p); p += b.length; }
  return out;
}

/** Read the tags we care about from an existing EXIF payload: {hasDate, orientation}. */
export function readExif(payload) {
  const t = payload.subarray(6);
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const le = v.getUint16(0) === 0x4949;
  const g16 = (o) => v.getUint16(o, le), g32 = (o) => v.getUint32(o, le);
  const res = { hasDate: false, orientation: 0 };
  const walk = (off, fn) => {
    if (off + 2 > t.length) return;
    const n = g16(off);
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12;
      if (p + 12 > t.length) return;
      fn(g16(p), g16(p + 2), p + 8);
    }
  };
  let exifOff = 0;
  walk(g32(4), (tag, type, vp) => {
    if (tag === 0x0112) res.orientation = g16(vp);
    if (tag === 0x8769) exifOff = g32(vp);
  });
  if (exifOff) walk(exifOff, (tag) => { if (tag === 0x9003) res.hasDate = true; });
  return res;
}

/**
 * Return a new JPEG (Uint8Array) with our EXIF, or null when the file already has a capture date
 * or is not a JPEG we can safely edit.
 */
export function jpegWithExif(bytes, info) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let p = 2, insertAt = 2, oldStart = -1, oldEnd = -1, orientation = 0;
  while (p + 4 <= bytes.length && bytes[p] === 0xff) {
    const marker = bytes[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    const segEnd = p + 2 + len;
    if (marker === 0xe0 && insertAt === p) insertAt = segEnd; // keep JFIF first
    if (marker === 0xe1 && bytes[p + 4] === 0x45 && bytes[p + 5] === 0x78 && bytes[p + 6] === 0x69 && bytes[p + 7] === 0x66) {
      const old = readExif(bytes.subarray(p + 4, segEnd));
      if (old.hasDate) return null;
      orientation = old.orientation; oldStart = p; oldEnd = segEnd;
    }
    p = segEnd;
  }
  const payload = buildExif({ ...info, orientation: orientation || info.orientation });
  if (payload.length + 2 > 0xffff) return null;
  const seg = new Uint8Array(4 + payload.length);
  seg.set([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]); seg.set(payload, 4);
  let src = bytes;
  if (oldStart >= 0) {
    src = new Uint8Array(bytes.length - (oldEnd - oldStart));
    src.set(bytes.subarray(0, oldStart)); src.set(bytes.subarray(oldEnd), oldStart);
    if (insertAt > oldStart) insertAt -= oldEnd - oldStart;
  }
  const out = new Uint8Array(src.length + seg.length);
  out.set(src.subarray(0, insertAt)); out.set(seg, insertAt); out.set(src.subarray(insertAt), insertAt + seg.length);
  return out;
}

/** Offset (minutes east of UTC) of an IANA time zone at that instant. */
export function zoneOffset(zone, unixSeconds) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const p = Object.fromEntries(f.formatToParts(new Date(unixSeconds * 1000)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc / 1000 - unixSeconds) / 60);
}
