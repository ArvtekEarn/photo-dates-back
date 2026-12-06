# Photo dates, back

Fix the dates in an Instagram / Facebook / Messenger / Threads data download, or a Google Photos Takeout, in the browser.
Nothing is uploaded.

Meta's "Download your information" export strips the capture date from photos and videos and keeps it in JSON files,
so photo apps put everything on the download day. Drop the zip part(s) or the unzipped folder on the page; you get one
zip where each file has its real date back:

- JPEG: EXIF capture date (the camera's own time when Instagram kept it, else the post time in your time zone, with the
  offset), GPS when Meta kept it, the caption as description. Orientation is kept; photos that already have a capture
  date are left untouched.
- MP4/MOV: creation time in the movie header (moov only is patched; nothing re-encoded).
- Other formats: the file time inside the zip.
- Files are named `YYYY/YYYY-MM-DD_HH-MM-SS_original-name`; media with no date in the JSON go to `undated/`.

**Google Photos Takeout** works the same way: the dates sit in `.json` sidecars (`IMG_1234.jpg.json`,
`IMG_1234.jpg.supplemental-metadata.json` and its shortened forms). Each photo is matched to its sidecar, including numbered
copies (`IMG_1234(1).jpg` ↔ `IMG_1234.jpg.supplemental-metadata(1).json` / `IMG_1234.jpg(1).json`), edited copies
(`-edited`, `-modifié`, `-bearbeitet`…), names Google shortened, Live Photo / Motion Photo videos, and sidecars that
landed in another zip part. `geoData` 0/0 is treated as no place.

Get the Meta export in **JSON** format (Accounts Center → Your information and permissions → Download your information).

## Develop
- `./build.sh` copies `lib/` into `web/lib/`; `web/` is the whole static site.
- `node --test tests/` (Node ≥ 20; fixtures built by `tests/make_fixtures.py`, needs Pillow). Set `EXIFTOOL=/path/to/exiftool` to check the output with ExifTool too.
- `python3 tests/e2e.py` runs the page in headless Chromium (Playwright).

MIT licence. Not affiliated with Meta, Instagram, Facebook or Google.
