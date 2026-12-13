"""Build synthetic Instagram + Facebook "Download your information" exports for the tests.
Layout and JSON keys follow Meta's 2024-2026 exports as read by existing open-source fixers
(addshore/facebook-data-image-exif, brandonbunce/InstagramDownloadMetadataFixer). Needs Pillow.
Usage: python tests/make_fixtures.py OUTDIR"""
import io, json, os, struct, sys, zipfile
from PIL import Image

out = sys.argv[1]
os.makedirs(out, exist_ok=True)

def jpeg(color, exif=None):
    b = io.BytesIO()
    im = Image.new('RGB', (64, 48), color)
    if exif is not None:
        im.save(b, 'JPEG', exif=exif)
    else:
        im.save(b, 'JPEG')
    return b.getvalue()

def box(t, payload):
    return struct.pack('>I', 8 + len(payload)) + t + payload

def mp4(version=0):
    # minimal ISO BMFF: ftyp, moov(mvhd, trak(tkhd, mdia(mdhd))), mdat; times = 0 like Meta re-encodes
    if version == 0:
        mvhd = bytes([0, 0, 0, 0]) + struct.pack('>IIII', 0, 0, 1000, 5000) + bytes(80)
        tkhd = bytes([0, 0, 0, 3]) + struct.pack('>IIIII', 0, 0, 1, 0, 5000) + bytes(60)
        mdhd = bytes([0, 0, 0, 0]) + struct.pack('>IIII', 0, 0, 1000, 5000) + bytes(4)
    else:
        mvhd = bytes([1, 0, 0, 0]) + struct.pack('>QQIQ', 0, 0, 1000, 5000) + bytes(80)
        tkhd = bytes([1, 0, 0, 3]) + struct.pack('>QQIIQ', 0, 0, 1, 0, 5000) + bytes(60)
        mdhd = bytes([1, 0, 0, 0]) + struct.pack('>QQIQ', 0, 0, 1000, 5000) + bytes(4)
    moov = box(b'moov', box(b'mvhd', mvhd) + box(b'trak', box(b'tkhd', tkhd) + box(b'mdia', box(b'mdhd', mdhd))))
    return box(b'ftyp', b'isom\x00\x00\x02\x00isomiso2mp41') + box(b'mdat', bytes(1000)) + moov

def moji(s):  # how Meta escapes UTF-8 in its JSON
    return s.encode('utf-8').decode('latin-1')

files = {}
# --- Instagram
T1, T2, T3, T4 = 1672575000, 1675350000, 1690000000, 1700000000  # 2023-01-01 12:10 UTC, 2023-02-02, 2023-07-22, 2023-11-14
files['instagram-someone-2026-12-06/media/posts/202301/17890001.jpg'] = jpeg('red')
files['instagram-someone-2026-12-06/media/posts/202301/17890002.jpg'] = jpeg('green', exif=Image.Exif() if False else None)
o = Image.Exif(); o[0x0112] = 6
files['instagram-someone-2026-12-06/media/posts/202307/17890003.jpg'] = jpeg('blue', exif=o.tobytes())
d = Image.Exif(); d.get_ifd(0x8769)[0x9003] = '2019:05:05 05:05:05'
files['instagram-someone-2026-12-06/media/posts/202307/17890004.jpg'] = jpeg('white', exif=d.tobytes())
files['instagram-someone-2026-12-06/media/stories/202302/story1.mp4'] = mp4(0)
files['instagram-someone-2026-12-06/media/reels/202311/reel1.mp4'] = mp4(1)
files['instagram-someone-2026-12-06/media/posts/202311/17890005.webp'] = b'RIFF\x00\x00\x00\x00WEBPVP8 '
files['instagram-someone-2026-12-06/media/other/orphan.jpg'] = jpeg('black')
files['instagram-someone-2026-12-06/your_instagram_activity/media/posts_1.json'] = json.dumps([
    {"media": [
        {"uri": "media/posts/202301/17890001.jpg", "creation_timestamp": T1,
         "media_metadata": {"photo_metadata": {"exif_data": [{"latitude": 50.8466, "longitude": 4.3528}]}},
         "title": "", "cross_post_source": {"source_app": "FB"}},
        {"uri": "media/posts/202301/17890002.jpg", "creation_timestamp": T1 + 1, "title": "",
         "media_metadata": {"photo_metadata": {"exif_data": [{"iso": 32, "lens_make": "Apple", "date_time_digitized": "2022:12:24 18:30:05",
                                                               "date_time_original": "2022:12:24 18:30:05", "source_type": "library"}]}}}],
     "title": moji("Café in Brussels ☕"), "creation_timestamp": T1},
    {"media": [{"uri": "media/posts/202307/17890003.jpg", "creation_timestamp": T3, "title": moji("Été")},
               {"uri": "media/posts/202307/17890004.jpg", "creation_timestamp": T3, "title": ""}]},
    {"media": [{"uri": "media/posts/202311/17890005.webp", "creation_timestamp": T4, "title": ""}]},
])
files['instagram-someone-2026-12-06/your_instagram_activity/media/stories.json'] = json.dumps(
    {"ig_stories": [{"uri": "media/stories/202302/story1.mp4", "creation_timestamp": T2, "title": ""}]})
files['instagram-someone-2026-12-06/your_instagram_activity/media/reels.json'] = json.dumps(
    {"ig_reels_media": [{"media": [{"uri": "media/reels/202311/reel1.mp4", "creation_timestamp": T4, "title": "reel"}]}]})
files['instagram-someone-2026-12-06/your_instagram_activity/broken.json'] = '{not json'

# --- Facebook (album with taken_timestamp + GPS, messenger photo with only message time)
TF_TAKEN, TF_UP, TM = 1530000000, 1531000000, 1600000000
files['facebook-someone/your_facebook_activity/posts/media/Holidays_abc/10001.jpg'] = jpeg('yellow')
files['facebook-someone/your_facebook_activity/messages/inbox/bob_123/photos/20001.jpg'] = jpeg('purple')
files['facebook-someone/your_facebook_activity/posts/album/0.json'] = json.dumps({"name": "Holidays", "photos": [
    {"uri": "your_facebook_activity/posts/media/Holidays_abc/10001.jpg", "creation_timestamp": TF_UP,
     "media_metadata": {"photo_metadata": {"exif_data": [{"taken_timestamp": TF_TAKEN, "latitude": -33.8568, "longitude": 151.2153}]}},
     "title": "Holidays"}]})
files['facebook-someone/your_facebook_activity/messages/inbox/bob_123/message_1.json'] = json.dumps({"messages": [
    {"sender_name": "Bob", "timestamp_ms": TM * 1000, "photos": [{"uri": "your_facebook_activity/messages/inbox/bob_123/photos/20001.jpg"}]}]})

# folder form
for p, b in files.items():
    fp = os.path.join(out, 'folder', p)
    os.makedirs(os.path.dirname(fp), exist_ok=True)
    open(fp, 'wb').write(b.encode() if isinstance(b, str) else b)
# zip form: Instagram split in two parts like Meta does (JSON in part 1, some media in part 2), deflate
ig = sorted(p for p in files if p.startswith('instagram'))
part1 = [p for p in ig if p.endswith('.json') or '202301' in p]
part2 = [p for p in ig if p not in part1]
for name, plist in (('part1', part1), ('part2', part2)):
    with zipfile.ZipFile(os.path.join(out, f'instagram-someone-2026-12-06-{name}.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        for p in plist:
            z.writestr(p.split('/', 1)[1], files[p])

# --- Snapchat "My Data" with "Export your Memories" (layout of 2024-2026 downloads; uuids and links made up)
from datetime import datetime, timezone
def utc(s): return int(datetime.strptime(s, '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc).timestamp())
A, B, C, D, E, F, G = ('3eba%04d-d5c0-43b1-8cf6-146173b5b5f6' % i for i in range(7))
def link(mid): return f'https://us-east1-aws.api.snapchat.com/dmd/mm?uid=0e50fc29-c0b9-4650-a6ab-000000000000&sid={mid.upper()}&mid={mid.upper()}&ts=1764751202162&sig=00ff'
rows = [  # newest first, like Snapchat
    ('2025-07-11 19:23:03', 'Image', '50.8466, 4.3528', A),      # file named with the same uuid -> id match, has overlay
    ('2024-12-31 23:30:00', 'Video', '0.0, 0.0', B),             # file has another uuid; zip timestamp = Date -> time match
    ('2023-05-20 08:00:00', 'Image', '48.8584, 2.2945', G),      # another uuid, no timestamp, alone on its day -> day match
    ('2022-08-01 15:00:00', 'Image', '', None),                  # two images that day, no way to tell -> day only
    ('2022-08-01 10:00:00', 'Image', '', None),
    ('2021-01-01 12:00:00', 'Video', '1.0, 2.0', F),             # no file in the download
]
saved = []
for d, t, loc, mid in rows:
    e = {"Date": d + " UTC", "Media Type": t, "Location": ("Latitude, Longitude: " + loc) if loc else ""}
    e["Download Link"] = link(mid or '00000000-0000-0000-0000-00000000000%d' % len(saved))
    e["Media Download Url"] = e["Download Link"].replace('/mm?', '/mm2?')
    saved.append(e)
snap = {}
R = 'mydata~1764751197640/'
snap[R + 'json/memories_history.json'] = (json.dumps({"Saved Media": saved}), None)
html_rows = ''.join(f'<tr><td>{e["Date"]}</td><td>{e["Media Type"]}</td><td>{e["Location"]}</td><td><span class="require-js-enabled">'
                    f'<a href="#" onclick="downloadMemories(\'{e["Download Link"]}\', this, true); return false;">Download</a></span></td></tr>' for e in saved)
snap[R + 'html/memories_history.html'] = ('<html><body><table><tbody><tr><th><b>Date</b></th><th><b>Media Type</b></th><th><b>Location</b></th><th></th></tr>'
                                          + html_rows + '</tbody></table></body></html>', None)
snap[R + 'json/account.json'] = (json.dumps({"Basic Information": {"Username": "someone"}}), None)
png = io.BytesIO(); Image.new('RGBA', (64, 48), (255, 255, 255, 0)).save(png, 'PNG')
snap['memories/2025-07-11_%s-main.jpg' % A] = (jpeg('red'), None)
snap['memories/2025-07-11_%s-overlay.png' % A] = (png.getvalue(), None)
snap['memories/2024-12-31_%s-main.mp4' % C] = (mp4(0), utc('2024-12-31 23:30:00'))
snap['memories/2023-05-20_%s-main.jpg' % D] = (jpeg('green'), None)
snap['memories/2022-08-01_%s-main.jpg' % E] = (jpeg('blue'), None)
snap['memories/2022-08-01_%s-main.jpg' % B.replace('3eba', '4eba')] = (jpeg('white'), None)
snap['chat_media/2025-10-04_b~EiASFXhqdEdsZ3FQWUE2NVVPRWJLY1ozRTIBW0gCUARgAQ.mp4'] = (mp4(1), None)
os.makedirs(os.path.join(out, 'snap'), exist_ok=True)
def zput(z, name, data, ts):
    zi = zipfile.ZipInfo(name, (2026, 12, 13, 10, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED
    if ts is not None: zi.extra = struct.pack('<HHBi', 0x5455, 5, 1, ts)  # extended timestamp, like Snapchat's zips
    z.writestr(zi, data)
p1 = [n for n in snap if not n.startswith('memories/') or n.endswith('-main.jpg') and '2025-07-11' in n]
for name, plist in (('mydata~1764751197640.zip', p1), ('mydata~1764751197640-2.zip', [n for n in snap if n not in p1])):
    with zipfile.ZipFile(os.path.join(out, 'snap', name), 'w') as z:
        for n in plist: zput(z, n, *snap[n])
# links only: a download asked for without "Export your Memories"
os.makedirs(os.path.join(out, 'snap-links'), exist_ok=True)
with zipfile.ZipFile(os.path.join(out, 'snap-links', 'mydata~1700000000000.zip'), 'w') as z:
    zput(z, R + 'json/memories_history.json', *snap[R + 'json/memories_history.json'])
    zput(z, 'chat_media/2025-10-04_b~EiASFXhqdEdsZ3FQWUE2NVVPRWJLY1ozRTIBW0gCUARgAQ.mp4', mp4(1), None)
print('ok', len(files), len(snap))
