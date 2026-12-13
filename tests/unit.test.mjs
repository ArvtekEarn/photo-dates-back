// node --test tests/  (Node >= 20). Fixtures: python tests/make_fixtures.py /tmp/edf-fx (needs Pillow).
// Set EXIFTOOL=<path> to also check the output with ExifTool (independent reader).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixExport } from '../lib/fixer.js';
import { fixText, collect } from '../lib/meta.js';
import { readZipDirectory, entryBlob, writeZip, crc32Blob } from '../lib/zip.js';
import { jpegWithExif, readExif, exifDate } from '../lib/exif.js';
import { mp4CreationTime } from '../lib/mp4.js';

const FX = process.env.FX || '/tmp/edf-fx';
if (!existsSync(join(FX, 'snap-links'))) execFileSync('python3', [new URL('./make_fixtures.py', import.meta.url).pathname, FX]);

const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const asInputs = (paths, root) => paths.map((p) => ({ path: relative(root, p), blob: new Blob([readFileSync(p)]) }));
const brussels = () => 60; // fixed offset for repeatable output

async function unzip(zip) {
  const dir = await readZipDirectory(zip);
  const m = new Map();
  for (const e of dir) m.set(e.name, new Uint8Array(await (await entryBlob(zip, e)).arrayBuffer()));
  return { dir, m };
}

test('fixText undoes Meta mojibake, leaves normal text', () => {
  assert.equal(fixText('CafÃ© â\u0098\u0095'), 'Café ☕');
  assert.equal(fixText('Café ☕'), 'Café ☕');
  assert.equal(fixText('plain'), 'plain');
  assert.equal(fixText('Ã'), 'Ã'); // not valid UTF-8 bytes: unchanged
});

test('collect prefers taken_timestamp, keeps GPS, falls back to message time', () => {
  const m = new Map();
  collect({ photos: [{ uri: 'a.jpg', creation_timestamp: 1531000000,
    media_metadata: { photo_metadata: { exif_data: [{ taken_timestamp: 1530000000, latitude: 1.5, longitude: 2.5 }] } } }] }, m);
  collect({ messages: [{ timestamp_ms: 1600000000000, photos: [{ uri: 'b.jpg' }] }] }, m);
  collect({ uri: 'https://x/y.jpg', creation_timestamp: 1600000000 }, m);
  assert.deepEqual([m.get('a.jpg').unix, m.get('a.jpg').source, m.get('a.jpg').lat], [1530000000, 'taken', 1.5]);
  assert.deepEqual([m.get('b.jpg').unix, m.get('b.jpg').source], [1600000000, 'parent']);
  assert.equal(m.size, 2);
});

test('exifDate formats local time and offset', () => {
  assert.deepEqual(exifDate(1672575000, 60), { s: '2023:01:01 13:10:00', off: '+01:00' });
  assert.deepEqual(exifDate(1672575000, -330), { s: '2023:01:01 06:40:00', off: '-05:30' });
});

test('writeZip round-trips through our reader and Python zipfile, with times', async () => {
  const files = [{ name: 'a/ü.txt', blob: new Blob(['hello']), date: new Date(1672575000 * 1000) }, { name: 'b.bin', blob: new Blob([new Uint8Array(70000).fill(7)]) }];
  const zip = await writeZip(files);
  const { m } = await unzip(zip);
  assert.equal(new TextDecoder().decode(m.get('a/ü.txt')), 'hello');
  assert.equal(m.get('b.bin').length, 70000);
  const p = '/tmp/edf-roundtrip.zip';
  writeFileSync(p, new Uint8Array(await zip.arrayBuffer()));
  const py = execFileSync('python3', ['-I', '-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(z.namelist())`, p]).toString();
  assert.match(py, /a\/ü\.txt/);
  assert.equal(await crc32Blob(new Blob(['123456789'])), 0xcbf43926);
});

test('JPEG: date/offset/GPS written, orientation kept, existing date untouched', () => {
  const fx = (p) => new Uint8Array(readFileSync(join(FX, 'folder/instagram-someone-2026-12-06/media/posts', p)));
  const a = jpegWithExif(fx('202301/17890001.jpg'), { unix: 1672575000, offsetMin: 60, lat: 50.8466, lon: 4.3528, description: 'Café' });
  const seg = a.indexOf(0x45, 2); // 'E' of Exif
  assert.ok(seg > 0 && seg < 40);
  const b = jpegWithExif(fx('202307/17890003.jpg'), { unix: 1690000000, offsetMin: 120 });
  const pos = Buffer.from(b).indexOf('Exif\0\0');
  assert.deepEqual(readExif(b.subarray(pos, pos + 400)), { hasDate: true, orientation: 6 });
  assert.equal(jpegWithExif(fx('202307/17890004.jpg'), { unix: 1690000000, offsetMin: 120 }), null);
  assert.equal(jpegWithExif(new Uint8Array([1, 2, 3]), { unix: 1, offsetMin: 0 }), null);
});


test('folder export: everything dated, report adds up', async () => {
  const root = join(FX, 'folder');
  const { zip, report, files } = await fixExport(asInputs(walk(root), root), { offsetFor: brussels });
  assert.equal(report.media, 10);
  assert.equal(report.badJson, 1);
  assert.equal(report.exif, 5);       // 17890001-3 + 2 Facebook
  assert.equal(report.kept, 1);       // 17890004 already had a date
  assert.equal(report.video, 2);
  assert.equal(report.fileDateOnly, 1); // webp
  assert.equal(report.undated, 1);    // orphan
  assert.equal(report.gps, 2);
  assert.deepEqual(report.failed, []);
  assert.ok(files.includes('2023/2023-01-01_13-10-00_17890001.jpg'), files.join('\n'));
  assert.ok(files.includes('2018/2018-06-26_09-00-00_10001.jpg'));
  assert.ok(files.includes('2022/2022-12-24_18-30-05_17890002.jpg'));   // camera's date_time_original beats the post date
  assert.equal(report.camera, 1);      // taken_timestamp, not upload time
  assert.ok(files.includes('2020/2020-09-13_13-26-40_20001.jpg'));      // Messenger: message time
  assert.ok(files.includes('undated/instagram-someone-2026-12-06/media/other/orphan.jpg'));
  const { m } = await unzip(zip);
  assert.equal(await mp4CreationTime(new Blob([m.get('2023/2023-02-02_16-00-00_story1.mp4')])), 1675350000);
  assert.equal(await mp4CreationTime(new Blob([m.get('2023/2023-11-14_23-13-20_reel1.mp4')])), 1700000000);
  const out = '/tmp/edf-out-folder.zip';
  writeFileSync(out, new Uint8Array(await zip.arrayBuffer()));
  if (process.env.EXIFTOOL) {
    const dir = '/tmp/edf-out-folder'; mkdirSync(dir, { recursive: true });
    execFileSync('python3', ['-I', '-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', out, dir]);
    const j = JSON.parse(execFileSync(process.env.EXIFTOOL, ['-j', '-n', '-r', '-api', 'QuickTimeUTC',
      '-DateTimeOriginal', '-OffsetTimeOriginal', '-GPSLatitude', '-GPSLongitude', '-ImageDescription', '-Orientation', '-CreateDate', '-Warning', dir]).toString());
    const by = Object.fromEntries(j.map((r) => [r.SourceFile.slice(dir.length + 1), r]));
    const a = by['2023/2023-01-01_13-10-00_17890001.jpg'];
    assert.equal(a.DateTimeOriginal, '2023:01:01 13:10:00');
    assert.equal(a.OffsetTimeOriginal, '+01:00');
    assert.ok(Math.abs(a.GPSLatitude - 50.8466) < 1e-4 && Math.abs(a.GPSLongitude - 4.3528) < 1e-4);
    assert.equal(a.ImageDescription, 'Café in Brussels ☕');
    assert.equal(a.Warning, undefined);
    const c = by['2022/2022-12-24_18-30-05_17890002.jpg'];
    assert.equal(c.DateTimeOriginal, '2022:12:24 18:30:05');
    assert.equal(c.OffsetTimeOriginal, undefined); // camera time: zone unknown, none written
    const s = by['2018/2018-06-26_09-00-00_10001.jpg'];
    assert.ok(s.GPSLatitude < -33.85 && s.GPSLongitude > 151.2);
    assert.equal(by['2023/2023-07-22_05-26-40_17890003.jpg'].Orientation, 6);
    assert.equal(by['2023/2023-07-22_05-26-40_17890003.jpg'].ImageDescription, 'Été');
    assert.equal(by['2023/2023-07-22_05-26-40_17890004.jpg'].DateTimeOriginal, '2019:05:05 05:05:05');
    assert.match(String(by['2023/2023-02-02_16-00-00_story1.mp4'].CreateDate), /^2023:02:02 16:00:00/);
    for (const r of j.filter((r) => !r.SourceFile.endsWith(".webp"))) assert.equal(r.Warning, undefined, r.SourceFile + ' ' + r.Warning);
  }
});

test('two deflated zip parts: JSON in part 1 finds media in part 2', async () => {
  const parts = readdirSync(FX).filter((n) => n.endsWith('.zip')).map((n) => join(FX, n));
  const { report, files } = await fixExport(asInputs(parts, FX), { offsetFor: brussels, captions: false });
  assert.equal(report.media, 8);
  assert.equal(report.exif, 3);
  assert.equal(report.video, 2);
  assert.equal(report.undated, 1);
  assert.ok(files.includes('2023/2023-11-14_23-13-20_reel1.mp4'));
});

test('zoneOffset follows daylight saving', async () => {
  const { zoneOffset } = await import('../lib/exif.js');
  assert.equal(zoneOffset('Europe/Brussels', 1672575000), 60);
  assert.equal(zoneOffset('Europe/Brussels', 1690000000), 120);
  assert.equal(zoneOffset('America/New_York', 1690000000), -240);
  assert.equal(zoneOffset('Asia/Kolkata', 1690000000), 330);
});

// ---- Google Photos Takeout ----
import { sidecarName, mediaKey, matchGoogle, readSidecar } from '../lib/google.js';

test('Takeout sidecar names: plain, supplemental, cut, numbered', () => {
  assert.deepEqual(sidecarName('IMG_1234.jpg.json'), { name: 'IMG_1234.jpg', n: 0 });
  assert.deepEqual(sidecarName('IMG_1234.jpg.supplemental-metadata.json'), { name: 'IMG_1234.jpg', n: 0 });
  assert.deepEqual(sidecarName('PXL_20240817_202602411.mp4.supplemental-metada.json'), { name: 'PXL_20240817_202602411.mp4', n: 0 });
  assert.deepEqual(sidecarName('PXL_20240817_202602411.mp4.suppl.json'), { name: 'PXL_20240817_202602411.mp4', n: 0 });
  assert.deepEqual(sidecarName('IMG_2367.HEIC.supplemental-metadata(1).json'), { name: 'IMG_2367.HEIC', n: 1 });
  assert.deepEqual(sidecarName('DSC00041.JPG(2).json'), { name: 'DSC00041.JPG', n: 2 });
  assert.equal(sidecarName('IMG.jpg'), null);
  assert.deepEqual(mediaKey('DSC00041(2).JPG'), { name: 'DSC00041.JPG', stem: 'DSC00041', ext: '.JPG', n: 2, edited: false });
  assert.equal(mediaKey('IMG_1-modifié.jpg').name, 'IMG_1.jpg');
  assert.equal(mediaKey('IMG_1-edited.jpg').edited, true);
});

test('readSidecar: string seconds, 0/0 is no place, needs photoTakenTime', () => {
  const r = readSidecar({ title: 'a.jpg', description: 'Plage', photoTakenTime: { timestamp: '1617895432' }, geoData: { latitude: 0, longitude: 0 },
    geoDataExif: { latitude: 0.0, longitude: 0.0 } });
  assert.deepEqual([r.unix, r.lat, r.caption], [1617895432, undefined, 'Plage']);
  assert.equal(readSidecar({ title: 'Album', description: '' }), null); // album metadata.json
  assert.equal(readSidecar({ photos: [] }), null);
  assert.equal(readSidecar({ photoTakenTime: { timestamp: '0' } }), null);
});

test('Takeout matching: duplicates, edited, cut names, live pairs, other albums', () => {
  const sc = (path, unix, title) => ({ path, rec: { unix, title: title || '', caption: '' } });
  const A = 'Takeout/Google Photos/Photos from 2021/';
  const long = 'Screenshot_20210408-163212_Some Long App Name Here.jpg'; // 53 chars
  const sidecars = [
    sc(A + 'IMG_1.jpg.supplemental-metadata.json', 1000000001, 'IMG_1.jpg'),
    sc(A + 'IMG_1.jpg.supplemental-metadata(1).json', 1000000002, 'IMG_1.jpg'),
    sc(A + 'DSC00041.JPG(2).json', 1000000003, 'DSC00041.JPG'),
    sc(A + 'Screenshot_20210408-163212_Some Long App Na.json', 1000000004, long),
    sc(A + 'IMG_1976.HEIC.supplemental-metadata.json', 1000000005, 'IMG_1976.HEIC'),
    sc('Takeout/Google Photos/Trip/IMG_1.jpg.json', 1000000006, 'IMG_1.jpg'),
  ];
  const media = [A + 'IMG_1.jpg', A + 'IMG_1(1).jpg', A + 'IMG_1-edited.jpg', A + 'DSC00041(2).JPG', A + 'DSC00041.JPG',
    A + 'Screenshot_20210408-163212_Some Long App Na.jpg', A + 'IMG_1976.HEIC', A + 'IMG_1976.MP4',
    'Takeout/Google Photos/Trip/IMG_1.jpg', A + 'IMG_9.jpg'];
  const m = matchGoogle(sidecars, media);
  const t = (p) => m.get(p) && m.get(p).unix;
  assert.equal(t(A + 'IMG_1.jpg'), 1000000001);
  assert.equal(t(A + 'IMG_1(1).jpg'), 1000000002);
  assert.equal(t(A + 'IMG_1-edited.jpg'), 1000000001);
  assert.equal(t(A + 'DSC00041(2).JPG'), 1000000003);
  assert.equal(t(A + 'DSC00041.JPG'), undefined); // its own sidecar is missing: no guess from the (2) one
  assert.equal(t(A + 'Screenshot_20210408-163212_Some Long App Na.jpg'), 1000000004);
  assert.equal(t(A + 'IMG_1976.HEIC'), 1000000005);
  assert.equal(t(A + 'IMG_1976.MP4'), 1000000005);
  assert.equal(t('Takeout/Google Photos/Trip/IMG_1.jpg'), 1000000006);
  assert.equal(t(A + 'IMG_9.jpg'), undefined);
});

test('Takeout export in two zip parts: JPEG dated + GPS, video dated, sidecar in the other part', async () => {
  const jpg = new Blob([readFileSync(join(FX, 'folder/instagram-someone-2026-12-06/media/posts/202301/17890001.jpg'))]);
  const mp4 = new Blob([readFileSync(join(FX, 'folder/instagram-someone-2026-12-06/media/stories/202302/story1.mp4'))]);
  const A = 'Takeout/Google Photos/Photos from 2019/';
  const j = (o) => new Blob([JSON.stringify(o)]);
  const part1 = await writeZip([
    { name: A + 'PXL_20190704_101500.jpg', blob: jpg },
    { name: A + 'VID_20190705.mp4.supplemental-metadata.json', blob: j({ title: 'VID_20190705.mp4', photoTakenTime: { timestamp: '1562320800', formatted: 'x' } }) },
    { name: 'Takeout/Google Photos/Photos from 2019/metadata.json', blob: j({ title: 'Photos from 2019' }) },
  ]);
  const part2 = await writeZip([
    { name: A + 'PXL_20190704_101500.jpg.supplemental-metadata.json', blob: j({ title: 'PXL_20190704_101500.jpg', description: 'Lac',
      photoTakenTime: { timestamp: '1562235300' }, geoData: { latitude: 45.77, longitude: 3.08, altitude: 0 } }) },
    { name: A + 'VID_20190705.mp4', blob: mp4 },
    { name: A + 'no-sidecar.jpg', blob: jpg },
  ]);
  const { zip, report, files } = await fixExport([{ path: 'takeout-001.zip', blob: part1 }, { path: 'takeout-002.zip', blob: part2 }],
    { offsetFor: () => 120 });
  assert.equal(report.google, 2);
  assert.equal(report.exif, 1);
  assert.equal(report.gps, 1);
  assert.equal(report.video, 1);
  assert.equal(report.undated, 1);
  assert.ok(files.includes('2019/2019-07-04_12-15-00_PXL_20190704_101500.jpg'), files.join('\n'));
  assert.ok(files.includes('2019/2019-07-05_12-00-00_VID_20190705.mp4'), files.join('\n'));
  const { m } = await unzip(zip);
  assert.equal(await mp4CreationTime(new Blob([m.get('2019/2019-07-05_12-00-00_VID_20190705.mp4')])), 1562320800);
  if (process.env.EXIFTOOL) {
    const p = '/tmp/edf-takeout.jpg';
    writeFileSync(p, m.get('2019/2019-07-04_12-15-00_PXL_20190704_101500.jpg'));
    const r = JSON.parse(execFileSync(process.env.EXIFTOOL, ['-j', '-n', '-DateTimeOriginal', '-OffsetTimeOriginal', '-GPSLatitude', '-ImageDescription', p]).toString())[0];
    assert.deepEqual([r.DateTimeOriginal, r.OffsetTimeOriginal, r.ImageDescription], ['2019:07:04 12:15:00', '+02:00', 'Lac']);
    assert.ok(Math.abs(r.GPSLatitude - 45.77) < 1e-4);
  }
});

// ---- Snapchat My Data (memories) ----
import { readMemoriesJson, readMemoriesHtml, snapFile, snapTime, matchSnap } from '../lib/snapchat.js';
import { zoneOffset } from '../lib/exif.js';
const SNAP = join(FX, 'snap');
const A = '3eba0000-d5c0-43b1-8cf6-146173b5b5f6';
const snapParts = () => readdirSync(SNAP).sort().map((n) => ({ path: n, blob: new Blob([readFileSync(join(SNAP, n))]) }));

test('Snapchat rows: JSON and HTML give the same dates, places, media ids', () => {
  const zipJson = execFileSync('python3', ['-I', '-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); sys.stdout.write(z.read('mydata~1764751197640/json/memories_history.json').decode()+'\\x00'+z.read('mydata~1764751197640/html/memories_history.html').decode())`,
  join(SNAP, 'mydata~1764751197640.zip')]).toString().split('\0');
  const j = readMemoriesJson(JSON.parse(zipJson[0]));
  const h = readMemoriesHtml(zipJson[1]);
  assert.equal(j.length, 6);
  assert.deepEqual(h, j);
  assert.deepEqual([j[0].unix, j[0].type, j[0].lat, j[0].lon, j[0].ids, j[0].link], [snapTime('2025-07-11 19:23:03 UTC'), 'image', 50.8466, 4.3528, [A], true]);
  assert.equal(j[1].lat, undefined); // "0.0, 0.0" is no place
  assert.equal(j[3].lat, undefined); // empty location
  assert.equal(readMemoriesJson({ photos: [] }), null);
  assert.equal(readMemoriesJson({ 'Saved Media': [] }).length, 0);
  assert.equal(readMemoriesHtml('<table><tr><td>hello</td></tr></table>').length, 0);
});

test('Snapchat file names: memories main/overlay, chat media, nothing else', () => {
  assert.deepEqual(snapFile(`memories/2025-07-11_${A}-main.jpg`), { day: '2025-07-11', id: A, part: 'main', chat: false, key: `2025-07-11_${A}` });
  assert.equal(snapFile(`x/memories/2019-06-01_${A}.jpg`).part, '');
  assert.equal(snapFile(`Downloads/2025-07-11_${A.toUpperCase()}-overlay.png`).part, 'overlay');
  assert.equal(snapFile('chat_media/2025-10-04_b~EiAS.mp4').chat, true);
  assert.equal(snapFile('2023/2023-01-01_13-10-00_17890001.jpg'), null); // our own output names are not re-read as Snapchat
  assert.equal(snapFile('photos/2023-01-01_holiday.jpg'), null);
});

test('Snapchat matching: id first, then exact time, then a lone file on its day, else the day only', () => {
  const r = (d, type, id) => ({ unix: snapTime(d), type, ids: id ? [id] : [], link: true });
  const rows = [r('2025-07-11 19:23:03', 'image', 'aaa'), r('2024-12-31 23:30:00', 'video', 'bbb'), r('2023-05-20 08:00:00', 'image'),
    r('2022-08-01 15:00:00', 'image'), r('2022-08-01 10:00:00', 'image'), r('2022-08-01 11:00:00', 'video')];
  const { map, stats } = matchSnap(rows, [
    { path: 'memories/2025-07-11_aaa-main.jpg' }, { path: 'memories/2025-07-11_aaa-overlay.png' },
    { path: 'memories/2024-12-31_ccc-main.mp4', mtime: snapTime('2024-12-31 23:30:01') },
    { path: 'memories/2023-05-20_ddd-main.jpg', mtime: 1765620000 }, // unzip time: no match, falls to the day
    { path: 'memories/2022-08-01_eee-main.jpg' }, { path: 'memories/2022-08-01_fff-main.jpg' },
  ]);
  const at = (p) => map.get(p) && [map.get(p).unix, map.get(p).source];
  assert.deepEqual(at('memories/2025-07-11_aaa-main.jpg'), [rows[0].unix, 'snap-id']);
  assert.deepEqual(at('memories/2025-07-11_aaa-overlay.png'), [rows[0].unix, 'snap-id']);
  assert.deepEqual(at('memories/2024-12-31_ccc-main.mp4'), [rows[1].unix, 'snap-time']);
  assert.deepEqual(at('memories/2023-05-20_ddd-main.jpg'), [rows[2].unix, 'snap-day-row']);
  assert.equal(map.get('memories/2022-08-01_eee-main.jpg').local, '2022:08:01 12:00:00');
  assert.deepEqual(stats, { id: 1, time: 1, day: 1, dayOnly: 2, overlays: 1, missing: 1 }); // the video row of 1 Aug has no file
});

test('Snapchat download in two zip parts: real dates, GPS, overlay kept beside its photo, chat media by day', async () => {
  const { zip, report, files } = await fixExport(snapParts(), { offsetFor: (u) => zoneOffset('Europe/Brussels', u) });
  assert.equal(report.snap, 6);
  assert.equal(report.media, 7);
  assert.deepEqual(report.snapStats, { id: 1, time: 1, day: 1, dayOnly: 3, overlays: 1, missing: 1 });
  assert.equal(report.undated, 0);
  assert.equal(report.exif, 4);
  assert.equal(report.gps, 2);
  assert.equal(report.video, 2);
  assert.equal(report.fileDateOnly, 1); // the overlay PNG
  assert.equal(report.snapLinksOnly, false);
  const main = `2025/2025-07-11_21-23-03_2025-07-11_${A}-main.jpg`;
  for (const f of [main, `2025/2025-07-11_21-23-03_2025-07-11_${A}-overlay.png`,
    '2025/2025-01-01_00-30-00_2024-12-31_3eba0002-d5c0-43b1-8cf6-146173b5b5f6-main.mp4', // UTC 31 Dec 23:30 is New Year in Brussels
    '2023/2023-05-20_10-00-00_2023-05-20_3eba0003-d5c0-43b1-8cf6-146173b5b5f6-main.jpg',
    '2022/2022-08-01_12-00-00_2022-08-01_3eba0004-d5c0-43b1-8cf6-146173b5b5f6-main.jpg',
    '2025/2025-10-04_12-00-00_2025-10-04_b~EiASFXhqdEdsZ3FQWUE2NVVPRWJLY1ozRTIBW0gCUARgAQ.mp4']) assert.ok(files.includes(f), f + '\n' + files.join('\n'));
  const { m } = await unzip(zip);
  assert.equal(await mp4CreationTime(new Blob([m.get('2025/2025-01-01_00-30-00_2024-12-31_3eba0002-d5c0-43b1-8cf6-146173b5b5f6-main.mp4')])), snapTime('2024-12-31 23:30:00'));
  const jpg = Buffer.from(m.get(main));
  assert.ok(jpg.includes('2025:07:11 21:23:03') && jpg.includes('+02:00'));
  const dayOnly = Buffer.from(m.get('2022/2022-08-01_12-00-00_2022-08-01_3eba0004-d5c0-43b1-8cf6-146173b5b5f6-main.jpg'));
  assert.ok(dayOnly.includes('2022:08:01 12:00:00') && !dayOnly.includes('+02:00')); // day only: no zone claimed
  if (process.env.EXIFTOOL) {
    const p = '/tmp/edf-snap.jpg'; writeFileSync(p, m.get(main));
    const r = JSON.parse(execFileSync(process.env.EXIFTOOL, ['-j', '-n', '-DateTimeOriginal', '-OffsetTimeOriginal', '-GPSLatitude', '-GPSLongitude', '-Warning', p]).toString())[0];
    assert.deepEqual([r.DateTimeOriginal, r.OffsetTimeOriginal, r.Warning], ['2025:07:11 21:23:03', '+02:00', undefined]);
    assert.ok(Math.abs(r.GPSLatitude - 50.8466) < 1e-4 && Math.abs(r.GPSLongitude - 4.3528) < 1e-4);
  }
});

test('Snapchat: HTML-only download matches the same way; links-only download is flagged', async () => {
  const parts = snapParts();
  const dir = await readZipDirectory(parts[1].blob); // mydata~….zip (sorted after the -2 part)
  const noJson = await writeZip(await Promise.all(dir.filter((e) => !e.name.endsWith('.json'))
    .map(async (e) => ({ name: e.name, blob: await entryBlob(parts[1].blob, e) }))));
  const { report } = await fixExport([parts[0], { path: 'html.zip', blob: noJson }], { offsetFor: () => 60 });
  assert.equal(report.snap, 6);
  assert.equal(report.json, 0);
  assert.equal(report.snapStats.id, 1);
  assert.equal(report.snapStats.day, 1);
  const L = join(FX, 'snap-links', 'mydata~1700000000000.zip');
  const r2 = (await fixExport([{ path: 'mydata.zip', blob: new Blob([readFileSync(L)]) }], { offsetFor: () => 60 })).report;
  assert.equal(r2.snapLinksOnly, true);
  assert.equal(r2.media, 1); // the chat video, by day
  assert.equal(r2.snapStats.dayOnly, 1);
});
