#!/bin/sh
# Copy the library next to the page; web/ is then the whole static site.
set -e
cd "$(dirname "$0")"
rm -rf web/lib && mkdir -p web/lib && cp lib/*.js web/lib/
echo built web/
