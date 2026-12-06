// Orchestration: inputs (files from a folder or export .zip parts) -> dated media -> output zip.
import { readZipDirectory, entryBlob, writeZip } from './zip.js';
import { collect, suffixIndex, MEDIA_EXT } from './meta.js';
import { jpegWithExif, localOffset, exifDate } from './exif.js';
import { mp4WithDate } from './mp4.js';
import { readSidecar, matchGoogle } from './google.js';

/** inputs: [{path, blob}] -> [{path, size, get(): Promise<Blob>}] with zip parts expanded */
export async function expandInputs(inputs) {
  const out = [];
  for (const f of inputs) {
    if (/\.zip$/i.test(f.path)) {
      for (const e of await readZipDirectory(f.blob)) out.push({ path: e.name, size: e.size, get: () => entryBlob(f.blob, e) });
    } else out.push({ path: f.path, size: f.blob.size, get: async () => f.blob });
  }
  return out;
}

export function outputName(rec, path, offsetMin) {
  const base = path.split('/').pop();
  if (!rec) return 'undated/' + path;
  const s = rec.local || exifDate(rec.unix, offsetMin).s;
  const [d, t] = s.split(' ');
  return `${d.slice(0, 4)}/${d.replace(/:/g, '-')}_${t.replace(/:/g, '-')}_${base}`;
}

/**
 * opts: {captions: true, offsetFor(unix) -> minutes, onProgress(phase, done, total)}
 * returns {zip: Blob, report}
 */
export async function fixExport(inputs, opts = {}) {
  const offsetFor = opts.offsetFor || localOffset;
  const progress = opts.onProgress || (() => {});
  const files = await expandInputs(inputs);
  const map = new Map();
  const jsons = files.filter((f) => /\.json$/i.test(f.path) && f.size < 200 * 1024 * 1024);
  let badJson = 0;
  const sidecars = [];
  for (let i = 0; i < jsons.length; i++) {
    progress('json', i, jsons.length);
    try {
      const v = JSON.parse(await (await jsons[i].get()).text());
      const g = readSidecar(v);
      if (g) sidecars.push({ path: jsons[i].path, rec: g }); else collect(v, map);
    } catch { badJson++; }
  }
  const media = files.filter((f) => MEDIA_EXT.test(f.path));
  const idx = suffixIndex(media.map((f) => f.path));
  const byPath = new Map();
  for (const rec of map.values()) {
    const p = idx.get(rec.uri) || idx.get(rec.uri.split('/').slice(-2).join('/'));
    if (p && !byPath.has(p)) byPath.set(p, rec);
  }
  if (sidecars.length) {
    const g = matchGoogle(sidecars, media.map((f) => f.path).filter((p) => !byPath.has(p)));
    for (const [p, rec] of g) byPath.set(p, rec);
  }
  const report = { google: sidecars.length, html: files.filter((f) => /\.html?$/i.test(f.path)).length, json: jsons.length, badJson, media: media.length, camera: 0, exif: 0, video: 0, fileDateOnly: 0, kept: 0, undated: 0, gps: 0, failed: [] };
  const out = [];
  const used = new Set();
  for (let i = 0; i < media.length; i++) {
    const f = media[i];
    progress('media', i, media.length);
    const rec = byPath.get(f.path);
    const off = rec ? offsetFor(rec.unix) : 0;
    let name = outputName(rec, f.path, off);
    for (let n = 2; used.has(name); n++) name = name.replace(/(\.[^.]+)$/, `_${n}$1`);
    used.add(name);
    let blob = await f.get();
    if (!rec) { report.undated++; out.push({ name, blob }); continue; }
    // camera time is local wall-clock time: build the zip date from its fields; UTC for videos via the chosen zone
    let date = new Date(rec.unix * 1000), unix = rec.unix;
    if (rec.local) {
      const [y, mo, d, h, mi, se] = rec.local.split(/[: ]/).map(Number);
      date = new Date(y, mo - 1, d, h, mi, se);
      const asUtc = Date.UTC(y, mo - 1, d, h, mi, se) / 1000;
      unix = asUtc - offsetFor(asUtc) * 60;
    }
    try {
      if (/\.jpe?g$/i.test(f.path)) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const fixed = jpegWithExif(bytes, { unix: rec.unix, local: rec.local, offsetMin: off, lat: rec.lat, lon: rec.lon,
          description: opts.captions === false ? '' : rec.caption.slice(0, 2000) });
        if (fixed) { blob = new Blob([fixed], { type: 'image/jpeg' }); report.exif++; if (rec.local) report.camera++; if (rec.lat !== undefined) report.gps++; }
        else report.kept++;
      } else if (/\.(mp4|mov|m4v|3gp)$/i.test(f.path)) {
        const fixed = await mp4WithDate(blob, unix);
        if (fixed) { blob = fixed; report.video++; } else report.fileDateOnly++;
      } else report.fileDateOnly++;
    } catch (e) { report.failed.push(`${f.path}: ${e.message}`); }
    out.push({ name, blob, date });
  }
  progress('zip', 0, 1);
  const zip = await writeZip(out, (d, t) => progress('zip', d, t));
  return { zip, report, files: out.map((o) => o.name) };
}
