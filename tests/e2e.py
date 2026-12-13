"""End-to-end in headless Chromium: open the page, give it the two Instagram zip parts, download the result,
check names + dates; then the French UI and the HTML-export warning.
Run: ./build.sh && PLAYWRIGHT_BROWSERS_PATH=... python3 tests/e2e.py [FIXTURES_DIR]"""
import asyncio, functools, http.server, io, os, pathlib, sys, tempfile, threading, zipfile
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
FX = sys.argv[1] if len(sys.argv) > 1 else '/tmp/edf-fx'

def serve(d):
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    Q.extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=d))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s

async def main():
    url = os.environ.get('E2E_URL')
    if not url:
        srv = serve(str(ROOT / 'web')); url = f'http://127.0.0.1:{srv.server_port}/'
    parts = sorted(str(p) for p in pathlib.Path(FX).glob('*.zip'))
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('E2E_BROWSER', 'chromium')).launch()
        ctx = await b.new_context(accept_downloads=True, timezone_id='Europe/Brussels', locale='en-GB')
        pg = await ctx.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        await pg.goto(url)
        await pg.wait_for_function("document.querySelectorAll('#tz option').length > 0")  # module loaded (slower live)
        assert await pg.input_value('#tz') == 'Europe/Brussels'
        await pg.set_input_files('#zipInput', parts)
        await pg.wait_for_selector('#result', state='visible', timeout=20000)
        summary = await pg.inner_text('#summary')
        assert '7 of 8 files dated' in summary, summary
        async with pg.expect_download() as dl:
            await pg.click('#save')
        path = await (await dl.value).path()
        z = zipfile.ZipFile(path); assert z.testzip() is None
        names = z.namelist()
        # summer photo: Brussels is UTC+2 in July (the page uses the zone's real offset, not a fixed one)
        assert '2023/2023-07-22_06-26-40_17890003.jpg' in names, names
        assert '2023/2023-01-01_13-10-00_17890001.jpg' in names, names
        assert '2022/2022-12-24_18-30-05_17890002.jpg' in names, names
        assert z.getinfo('2022/2022-12-24_18-30-05_17890002.jpg').date_time == (2022, 12, 24, 18, 30, 4)  # DOS time: 2 s steps
        info = z.getinfo('2023/2023-01-01_13-10-00_17890001.jpg')
        assert info.date_time[:5] == (2023, 1, 1, 13, 10), info.date_time
        jpg = z.read('2023/2023-07-22_06-26-40_17890003.jpg')
        assert b'2023:07:22 06:26:40' in jpg and b'+02:00' in jpg
        assert 'Café'.encode() in z.read('2023/2023-01-01_13-10-00_17890001.jpg')  # captions follow the checkbox: on by default
        open('/tmp/edf-e2e.zip', 'wb').write(open(path, 'rb').read())
        # French UI
        await pg.select_option('#lang', 'fr')
        assert 'Télécharger les photos corrigées' in await pg.inner_text('#save')
        assert 'fichiers sur 8 datés' in await pg.inner_text('#summary')
        # HTML-format export -> clear message
        hz = os.path.join(tempfile.mkdtemp(), 'html-export.zip')
        with zipfile.ZipFile(hz, 'w') as h:
            h.writestr('your_instagram_activity/media/posts_1.html', '<html></html>'); h.writestr('media/posts/202301/1.jpg', b'\xff\xd8\xff\xd9')
        await pg.set_input_files('#zipInput', [hz])
        await pg.wait_for_function("document.getElementById('status').textContent.includes('JSON')", timeout=10000)
        # Google Photos Takeout: sidecar in part 2, photo in part 1, numbered copy + edited copy
        td = tempfile.mkdtemp(); A = 'Takeout/Google Photos/Photos from 2019/'
        jpg = open(os.path.join(FX, 'folder/instagram-someone-2026-12-06/media/posts/202301/17890001.jpg'), 'rb').read()
        sc = lambda title, ts: '{"title": "%s", "photoTakenTime": {"timestamp": "%d"}, "geoData": {"latitude": 45.77, "longitude": 3.08}}' % (title, ts)
        with zipfile.ZipFile(os.path.join(td, 'takeout-001.zip'), 'w') as z1:
            z1.writestr(A + 'IMG_5.jpg', jpg); z1.writestr(A + 'IMG_5(1).jpg', jpg); z1.writestr(A + 'IMG_5-modifié.jpg', jpg)
        with zipfile.ZipFile(os.path.join(td, 'takeout-002.zip'), 'w') as z2:
            z2.writestr(A + 'IMG_5.jpg.supplemental-metadata.json', sc('IMG_5.jpg', 1562235300))
            z2.writestr(A + 'IMG_5.jpg.supplemental-metadata(1).json', sc('IMG_5.jpg', 1562321700))
        pg2 = await ctx.new_page(); pg2.on('pageerror', lambda e: errors.append(str(e)))
        await pg2.goto(url)
        await pg2.wait_for_function("document.querySelectorAll('#tz option').length > 0")
        await pg2.select_option('#lang', 'en')
        assert 'Google Photos Takeout' in await pg2.inner_text('body')
        await pg2.set_input_files('#zipInput', [os.path.join(td, 'takeout-001.zip'), os.path.join(td, 'takeout-002.zip')])
        await pg2.wait_for_selector('#result', state='visible', timeout=20000)
        assert '3 of 3 files dated' in await pg2.inner_text('#summary'), await pg2.inner_text('#summary')
        async with pg2.expect_download() as dl:
            await pg2.click('#save')
        z = zipfile.ZipFile(await (await dl.value).path()); names = z.namelist()
        assert sorted(names) == ['2019/2019-07-04_12-15-00_IMG_5-modifié.jpg', '2019/2019-07-04_12-15-00_IMG_5.jpg', '2019/2019-07-05_12-15-00_IMG_5(1).jpg'], names
        assert b'2019:07:04 12:15:00' in z.read('2019/2019-07-04_12-15-00_IMG_5.jpg')
        # Snapchat My Data: two zip parts (JSON + one photo in part 1, overlay + the rest in part 2)
        pg3 = await ctx.new_page(); pg3.on('pageerror', lambda e: errors.append(str(e)))
        await pg3.goto(url)
        await pg3.wait_for_function("document.querySelectorAll('#tz option').length > 0")
        await pg3.select_option('#lang', 'en')
        assert 'Snapchat Memories too' in await pg3.inner_text('body')
        snap = sorted(str(p) for p in pathlib.Path(FX, 'snap').glob('*.zip'))
        await pg3.set_input_files('#zipInput', snap)
        await pg3.wait_for_selector('#result', state='visible', timeout=20000)
        sm = await pg3.inner_text('#summary')
        for s_ in ('7 of 7 files dated', 'Snapchat: 3 memories at their exact time', '3 Snapchat files dated to the day only',
                   '1 caption/sticker overlays kept apart', '1 memories listed by Snapchat are not in the files'):
            assert s_ in sm, sm
        async with pg3.expect_download() as dl:
            await pg3.click('#save')
        z = zipfile.ZipFile(await (await dl.value).path()); names = z.namelist()
        A = '3eba0000-d5c0-43b1-8cf6-146173b5b5f6'
        main = f'2025/2025-07-11_21-23-03_2025-07-11_{A}-main.jpg'
        assert main in names and f'2025/2025-07-11_21-23-03_2025-07-11_{A}-overlay.png' in names, names
        assert '2025/2025-01-01_00-30-00_2024-12-31_3eba0002-d5c0-43b1-8cf6-146173b5b5f6-main.mp4' in names, names
        assert b'2025:07:11 21:23:03' in z.read(main) and b'+02:00' in z.read(main)
        await pg3.select_option('#lang', 'de')
        assert 'Erinnerungen mit genauer Uhrzeit' in await pg3.inner_text('#summary')
        await pg3.select_option('#lang', 'fr')
        assert 'souvenirs à leur heure exacte' in await pg3.inner_text('#summary')
        # links-only download -> says to request the Memories export
        await pg3.set_input_files('#zipInput', [str(pathlib.Path(FX, 'snap-links', 'mydata~1700000000000.zip'))])
        await pg3.wait_for_function("document.getElementById('status').textContent.includes('Souvenirs')", timeout=10000)
        await pg3.select_option('#lang', 'en')
        # guide page: reachable from the page, canonical, FAQ data
        await pg3.goto(url.rstrip('/') + '/snapchat-memories-dates/')
        assert 'keep the real dates before the 5 GB limit' in await pg3.inner_text('h1')
        assert await pg3.get_attribute('link[rel=canonical]', 'href') == 'https://arvtekearn.github.io/photo-dates-back/snapchat-memories-dates/'
        assert 'FAQPage' in await pg3.inner_html('head')
        await pg3.click('a.btn')
        await pg3.wait_for_selector('#drop', timeout=10000)
        assert not errors, errors
        await b.close()
    print('e2e ok')

asyncio.run(main())
