// Google Photos "Google Takeout" sidecars: IMG_1234.jpg.json, IMG_1234.jpg.supplemental-metadata.json and their
// truncated / numbered forms. Each sidecar holds photoTakenTime (UTC seconds as a string), geoData and description.
// Matching rules (from GooglePhotosTakeoutHelper / its Neo fork issues, 2024-2026 exports):
//  - suffix: ".json", ".supplemental-metadata.json", or any cut of it (".supplemental-metada.json", ".suppl.json"…)
//  - duplicates: media "DSC(2).JPG" <-> "DSC.JPG(2).json" or "DSC.JPG.supplemental-metadata(2).json"
//  - edited copies "-edited", "-modifié", "-bearbeitet"… share the original's sidecar
//  - long names are cut (media ~47 chars, json ~51): match on the longest prefix, or on the sidecar's "title"
//  - Live/Motion photo pairs share one sidecar: same stem, other extension
//  - geoData 0/0 means "no location"
import { fixText } from './meta.js';

const SUPP = 'supplemental-metadata';
const EDITED = ['-edited', '-bearbeitet', '-modifié', '-modificato', '-bewerkt', '-edytowane', '-editado', '-editada',
  '-ha editado', '-editat', '-編集済み', '-编辑', '-effects', '-smile', '-mix', '-collage', '-animation', '-motion'];

const sane = (t) => Number.isFinite(t) && t > 315532800 && t < 4102444800; // 1980..2100 (scans of old prints exist)
const dirKey = (p) => { const a = p.replace(/\\/g, '/').split('/'); return (a.length > 1 ? a[a.length - 2] : '').normalize('NFC').toLowerCase(); };
const base = (p) => p.replace(/\\/g, '/').split('/').pop().normalize('NFC');

/** Is this parsed JSON a Google Photos sidecar? -> {unix, lat, lon, caption, title} or null */
export function readSidecar(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const t = Number(v.photoTakenTime && v.photoTakenTime.timestamp);
  if (!sane(t)) return null;
  let lat, lon;
  for (const g of [v.geoDataExif, v.geoData]) {
    if (g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude) && !(g.latitude === 0 && g.longitude === 0)) {
      lat = g.latitude; lon = g.longitude; break;
    }
  }
  const caption = typeof v.description === 'string' ? fixText(v.description.trim()) : '';
  return { unix: t, lat, lon, caption, title: typeof v.title === 'string' ? v.title.normalize('NFC') : '' };
}

/** "IMG.jpg.supplemental-metad(2).json" -> {name: 'IMG.jpg', n: 2}; null if not a sidecar name */
export function sidecarName(fileName) {
  let s = fileName.normalize('NFC');
  if (!/\.json$/i.test(s)) return null;
  s = s.slice(0, -5);
  let n = 0;
  const dup = s.match(/^(.*)\((\d{1,3})\)$/);
  if (dup) { s = dup[1]; n = +dup[2]; }
  const dot = s.lastIndexOf('.');
  if (dot > 0) {
    const tail = s.slice(dot + 1).toLowerCase();
    if (tail[0] === 's' && SUPP.startsWith(tail)) s = s.slice(0, dot);
  }
  return s ? { name: s, n } : null;
}

/** media base name -> {name (without "(n)" and edited suffix), n, edited} */
export function mediaKey(fileName) {
  let s = fileName.normalize('NFC');
  let n = 0;
  const m = s.match(/^(.*)\((\d{1,3})\)(\.[^.]+)$/);
  if (m) { s = m[1] + m[3]; n = +m[2]; }
  const dot = s.lastIndexOf('.');
  let stem = dot > 0 ? s.slice(0, dot) : s;
  const ext = dot > 0 ? s.slice(dot) : '';
  let edited = false;
  const low = stem.toLowerCase();
  for (const e of EDITED) if (low.endsWith(e)) { stem = stem.slice(0, -e.length); edited = true; break; }
  return { name: stem + ext, stem, ext, n, edited };
}

const stemOf = (name) => { const d = name.lastIndexOf('.'); return d > 0 ? name.slice(0, d) : name; };

/**
 * sidecars: [{path, rec}] (rec from readSidecar); mediaPaths: [path]
 * returns Map(mediaPath -> rec with source 'google')
 */
export function matchGoogle(sidecars, mediaPaths) {
  // index by dir + lowercased name + dup number; the title is a second key (full name when the file name was cut)
  const exact = new Map(), byDir = new Map();
  const put = (k, sc) => { if (!exact.has(k)) exact.set(k, sc); };
  for (const sc of sidecars) {
    const sn = sidecarName(base(sc.path));
    if (!sn) continue;
    const d = dirKey(sc.path);
    const item = { ...sc, name: sn.name, n: sn.n, dir: d };
    put(`${d}\u0000${sn.name.toLowerCase()}\u0000${sn.n}`, item);
    if (sc.rec.title) put(`${d}\u0000${sc.rec.title.toLowerCase()}\u0000${sn.n}`, item);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(item);
  }
  const out = new Map();
  for (const p of mediaPaths) {
    const d = dirKey(p);
    const mk = mediaKey(base(p));
    const nameL = mk.name.toLowerCase();
    let hit = exact.get(`${d}\u0000${nameL}\u0000${mk.n}`);
    const list = byDir.get(d) || [];
    if (!hit) {
      // cut names (Google cuts only long ones): the sidecar's name is a prefix of the media name, or the media
      // stem is a prefix of the sidecar's title; same dup number; keep the longest shared prefix
      let best = 0;
      const st = stemOf(nameL);
      for (const it of list) {
        if (it.n !== mk.n) continue;
        const a = it.name.toLowerCase(), t = (it.rec.title || '').toLowerCase();
        const shared = Math.max(a.length >= 30 && nameL.startsWith(a) ? a.length : 0,
          nameL.length >= 40 && t.startsWith(st) ? st.length : 0,
          nameL.length >= 40 && a.startsWith(st) ? st.length : 0);
        if (shared > best) { best = shared; hit = it; }
      }
    }
    if (!hit) {
      // Live / Motion photo pair: same stem, other extension ("IMG_1976.MP4" <- "IMG_1976.HEIC.json", "PXL.MP" <- "PXL.MP.jpg.json")
      const st = mk.stem.toLowerCase();
      hit = list.find((it) => it.n === mk.n && (stemOf(it.name).toLowerCase() === st || it.name.toLowerCase() === nameL + '.jpg'));
    }
    if (hit) out.set(p, { uri: p, unix: hit.rec.unix, source: 'google', lat: hit.rec.lat, lon: hit.rec.lon, caption: hit.rec.caption || '' });
  }
  return out;
}
