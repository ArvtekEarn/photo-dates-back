// Read the JSON files of an Instagram / Facebook / Messenger / Threads "Download your information" export
// and collect, per media file, the best capture time, GPS and caption.
// Format-agnostic on purpose: any object with a "uri" to a media file counts, whatever file it sits in.

export const MEDIA_EXT = /\.(jpe?g|png|webp|heic|heif|gif|mp4|mov|m4v|3gp)$/i;

/** Meta writes UTF-8 bytes as \u00XX escapes ("CafÃ©"); turn them back into text. */
export function fixText(s) {
  if (typeof s !== 'string' || !/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  try {
    const b = Uint8Array.from(s, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch { return s; }
}

const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN);
const sane = (t) => Number.isFinite(t) && t > 946684800 && t < 4102444800; // 2000..2100

function exifEntries(o) {
  const out = [];
  const md = o.media_metadata;
  if (md && typeof md === 'object') {
    for (const k of Object.keys(md)) {
      const ex = md[k] && md[k].exif_data;
      if (Array.isArray(ex)) out.push(...ex.filter((e) => e && typeof e === 'object'));
    }
  }
  return out;
}

/**
 * Walk one parsed JSON value; add records to `map` (uri -> record).
 * record: {uri, unix, source: 'camera'|'taken'|'created'|'parent', local?: camera's 'YYYY:MM:DD HH:MM:SS' (no zone), lat, lon, caption}
 */
export function collect(value, map, ctx = {}) {
  if (Array.isArray(value)) { for (const v of value) collect(v, map, ctx); return; }
  if (!value || typeof value !== 'object') return;
  const here = { ...ctx };
  const ct = num(value.creation_timestamp);
  if (sane(ct)) here.parentTime = ct;
  const ms = num(value.timestamp_ms);
  if (sane(ms / 1000)) here.parentTime = Math.floor(ms / 1000);
  const ts = num(value.timestamp);
  if (!sane(ct) && sane(ts)) here.parentTime = ts;
  for (const key of ['title', 'content', 'text']) {
    if (typeof value[key] === 'string' && value[key].trim() && !value.uri) { here.caption = fixText(value[key]); break; }
  }
  if (Array.isArray(value.data)) for (const d of value.data) if (d && typeof d.post === 'string' && d.post.trim()) here.caption = fixText(d.post);

  if (typeof value.uri === 'string' && MEDIA_EXT.test(value.uri) && !/^https?:/i.test(value.uri)) {
    let unix = NaN, source = '', lat, lon, local;
    for (const e of exifEntries(value)) {
      const dto = typeof e.date_time_original === 'string' && e.date_time_original.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/);
      if (!local && dto && sane(Date.UTC(+dto[1], dto[2] - 1, +dto[3], +dto[4], +dto[5], +dto[6]) / 1000)) local = dto[0];
      const tk = num(e.taken_timestamp);
      if (!sane(unix) && sane(tk)) { unix = tk; source = 'taken'; }
      const la = num(e.latitude), lo = num(e.longitude);
      if (lat === undefined && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0)) { lat = la; lon = lo; }
    }
    if (!sane(unix) && sane(ct)) { unix = ct; source = 'created'; }
    if (!sane(unix) && sane(ctx.parentTime)) { unix = ctx.parentTime; source = 'parent'; }
    if (sane(unix)) {
      const caption = (typeof value.title === 'string' && value.title.trim() ? fixText(value.title) : '') ||
        (typeof value.description === 'string' && value.description.trim() ? fixText(value.description) : '') || ctx.caption || '';
      const rec = { uri: value.uri.replace(/^\/+/, ''), unix, source, lat, lon, caption };
      if (local) { rec.local = local; rec.source = 'camera'; }
      const old = map.get(rec.uri);
      const rank = { camera: 0, taken: 1, created: 2, parent: 3 };
      if (!old || rank[rec.source] < rank[old.source] || (rec.source === old.source && rec.unix < old.unix)) {
        if (old && old.lat !== undefined && rec.lat === undefined) { rec.lat = old.lat; rec.lon = old.lon; }
        if (old && old.caption && !rec.caption) rec.caption = old.caption;
        map.set(rec.uri, rec);
      } else if (old.lat === undefined && rec.lat !== undefined) { old.lat = rec.lat; old.lon = rec.lon; }
    }
  }
  for (const k of Object.keys(value)) {
    const v = value[k];
    if (v && typeof v === 'object' && k !== 'media_metadata') collect(v, map, here);
  }
}

/** Index files by every path suffix so a uri like "media/posts/202301/x.jpg" finds "export-1/media/posts/202301/x.jpg". */
export function suffixIndex(paths) {
  const idx = new Map();
  for (const p of paths) {
    const parts = p.replace(/\\/g, '/').split('/');
    for (let i = 0; i < parts.length; i++) {
      const s = parts.slice(i).join('/');
      if (!idx.has(s)) idx.set(s, p);
    }
  }
  return idx;
}
