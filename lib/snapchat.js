// Snapchat "My Data" download (accounts.snapchat.com → My Data, with "Export your Memories" ticked).
// Layout (checked on public exports and open-source tools, 2024-2026):
//  - json/memories_history.json: {"Saved Media": [{"Date": "2025-11-11 02:09:05 UTC", "Media Type": "Image"|"Video",
//    "Location": "Latitude, Longitude: 45.46975, -73.47025", "Download Link": "https://…?uid=…&sid=…&mid=…", "Media Download Url": …}]}
//    html/memories_history.html: the same rows as a <table> (download link in an onclick).
//  - memories/2025-11-11_<uuid>-main.jpg|mp4 (+ <uuid>-overlay.png for captions/stickers), older: 2019-06-01_<uuid>.jpg.
//    The media files carry no EXIF date and no GPS.
//  - chat_media/2025-10-04_b~<id>.mp4, …_media~<uuid>.mp4, …_overlay~<uuid>.webp: only the day is known.
// Linking a file to its JSON row (open-source tools disagree on which works, so all three are tried, in this order):
//  1. the file's uuid equals the link's mid (or sid);
//  2. the zip entry's extended timestamp (or the unzipped file's modified time) equals the row's Date, to the second;
//  3. the date in the file name: one file and one row of the same type left on that day → that row; else the day only.
// Dates are UTC; "0.0, 0.0" means no place. Download links are never fetched (they need the user's session).

const sane = (t) => Number.isFinite(t) && t > 946684800 && t < 4102444800;
const IMAGE = /\.(jpe?g|png|webp|heic|heif|gif)$/i;

/** "2025-11-11 02:09:05 UTC" -> unix seconds, or NaN */
export function snapTime(s) {
  const m = typeof s === 'string' && s.trim().match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\s*UTC|Z)?$/);
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 : NaN;
}

function place(s) {
  const m = typeof s === 'string' && s.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return {};
  const lat = +m[1], lon = +m[2];
  if ((lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return {};
  return { lat, lon };
}

function ids(...links) {
  const out = [];
  for (const l of links) {
    if (typeof l !== 'string') continue;
    for (const m of l.replace(/&amp;/g, '&').matchAll(/[?&](?:mid|sid)=([^&'"\s]+)/g)) out.push(decodeURIComponent(m[1]).toLowerCase());
  }
  return [...new Set(out)];
}

const kind = (t) => (/video/i.test(t || '') ? 'video' : /image|photo/i.test(t || '') ? 'image' : '');

function row(date, type, loc, links) {
  const unix = snapTime(date);
  if (!sane(unix)) return null;
  return { unix, type: kind(type), ...place(loc), ids: ids(...links), link: links.some((l) => typeof l === 'string' && /https?:\/\//i.test(l)) };
}

/** Parsed memories_history.json -> rows, or null when it is not one */
export function readMemoriesJson(v) {
  const list = v && typeof v === 'object' && !Array.isArray(v) && v['Saved Media'];
  if (!Array.isArray(list)) return null;
  return list.filter((e) => e && typeof e === 'object')
    .map((e) => row(e.Date, e['Media Type'], e.Location, [e['Download Link'], e['Media Download Url']])).filter(Boolean);
}

/** memories_history.html text -> rows (empty when there is no memories table) */
export function readMemoriesHtml(text) {
  const out = [];
  for (const tr of String(text).split(/<tr[\s>]/i).slice(1)) {
    const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    const date = cells.find((c) => /^\s*\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC\s*$/.test(c));
    if (!date) continue;
    const r = row(date.trim(), cells.find((c) => /^\s*(image|video|photo)\s*$/i.test(c)),
      cells.find((c) => /latitude/i.test(c)) || '', [tr]);
    if (r) out.push(r);
  }
  return out;
}

/** A Snapchat media file name? -> {day, id, part: 'main'|'overlay'|'', chat, key} or null */
export function snapFile(path) {
  const parts = path.replace(/\\/g, '/').split('/');
  const m = parts[parts.length - 1].match(/^(\d{4}-\d\d-\d\d)_(.+?)(?:-(main|overlay))?\.[a-z0-9]+$/i);
  if (!m) return null;
  const folder = (parts[parts.length - 2] || '').toLowerCase();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m[2]);
  if (folder !== 'memories' && folder !== 'chat_media' && !(uuid && m[3])) return null; // elsewhere: only <uuid>-main/-overlay
  return { day: m[1], id: m[2].toLowerCase(), part: (m[3] || '').toLowerCase(), chat: folder === 'chat_media', key: `${m[1]}_${m[2]}`.toLowerCase() };
}

const dayOf = (unix) => new Date(unix * 1000).toISOString().slice(0, 10);
const fileType = (p) => (IMAGE.test(p) ? 'image' : 'video');
const sameType = (r, p) => !r.type || r.type === fileType(p);

function rec(r, source) {
  return { uri: '', unix: r.unix, source, lat: r.lat, lon: r.lon, caption: '' };
}
function dayRec(day) {
  const [y, mo, d] = day.split('-').map(Number);
  return { uri: '', unix: Date.UTC(y, mo - 1, d, 12) / 1000, local: `${day.replace(/-/g, ':')} 12:00:00`, source: 'snap-day', caption: '' };
}

/**
 * rows: from readMemories*; files: [{path, mtime?}] not dated otherwise.
 * -> {map: path -> record, stats: {id, time, day, dayOnly, overlays, missing}}
 */
export function matchSnap(rows, files) {
  const map = new Map();
  const stats = { id: 0, time: 0, day: 0, dayOnly: 0, overlays: 0, missing: 0 };
  const used = new Set();
  const byId = new Map();
  rows.forEach((r, i) => { for (const id of r.ids) { if (!byId.has(id)) byId.set(id, []); byId.get(id).push(i); } });
  const byTime = new Map();
  rows.forEach((r, i) => { if (!byTime.has(r.unix)) byTime.set(r.unix, []); byTime.get(r.unix).push(i); });

  // one memory = its main file + optional overlay, paired on day + id (a re-saved snap has another day)
  const groups = new Map();
  for (const f of files) {
    const s = snapFile(f.path);
    if (!s) continue;
    if (!groups.has(s.key)) groups.set(s.key, { s, main: null, overlays: [] });
    const g = groups.get(s.key);
    if (s.part === 'overlay' || (s.chat && /^overlay~/.test(s.id))) g.overlays.push(f); else if (!g.main) g.main = f; else g.overlays.push(f);
  }
  const take = (cands, g) => {
    const free = cands.filter((i) => !used.has(i) && sameType(rows[i], g.main.path));
    const same = free.filter((i) => dayOf(rows[i].unix) === g.s.day);
    const pick = (same.length ? same : free).sort((a, b) => rows[a].unix - rows[b].unix)[0];
    if (pick !== undefined) used.add(pick);
    return pick;
  };
  const left = [];
  for (const g of groups.values()) {
    if (!g.main) { g.main = g.overlays.shift(); g.orphan = true; }
    if (g.s.chat) { g.rec = dayRec(g.s.day); stats.dayOnly++; continue; }
    let i = take(byId.get(g.s.id) || [], g);
    if (i !== undefined) { g.rec = rec(rows[i], 'snap-id'); stats.id++; continue; }
    const t = Number.isFinite(g.main.mtime) ? g.main.mtime : NaN;
    for (const dt of [0, -1, 1, -2, 2]) {
      if (i !== undefined || !byTime.has(t + dt)) continue;
      i = take(byTime.get(t + dt), g);
    }
    if (i !== undefined) { g.rec = rec(rows[i], 'snap-time'); stats.time++; continue; }
    left.push(g);
  }
  // by day: a lone file and a lone row of the same type on that day belong together; otherwise the day only
  const key = (day, type) => `${day}|${type}`;
  const filesBy = new Map(), rowsBy = new Map();
  for (const g of left) { const k = key(g.s.day, fileType(g.main.path)); if (!filesBy.has(k)) filesBy.set(k, []); filesBy.get(k).push(g); }
  rows.forEach((r, i) => { if (used.has(i)) return; for (const ty of r.type ? [r.type] : ['image', 'video']) { const k = key(dayOf(r.unix), ty); if (!rowsBy.has(k)) rowsBy.set(k, []); rowsBy.get(k).push(i); } });
  for (const [k, gs] of filesBy) {
    const free = (rowsBy.get(k) || []).filter((i) => !used.has(i));
    if (gs.length === 1 && free.length === 1) { used.add(free[0]); gs[0].rec = rec(rows[free[0]], 'snap-day-row'); stats.day++; }
    else for (const g of gs) { g.rec = dayRec(g.s.day); stats.dayOnly++; }
  }
  for (const g of groups.values()) {
    if (!g.rec) continue;
    map.set(g.main.path, g.rec);
    for (const o of g.overlays) { map.set(o.path, { ...g.rec, overlay: true }); stats.overlays++; }
  }
  const mains = [...groups.values()].filter((g) => !g.s.chat).length;
  stats.missing = Math.max(0, rows.length - used.size - (mains - stats.id - stats.time - stats.day));
  return { map, stats };
}
