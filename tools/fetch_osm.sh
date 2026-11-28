#!/bin/bash
# One-off download of OpenStreetMap data (ODbL) for race3d/ via the Overpass API. Run at build time only:
# the page never calls Overpass. Raw files go to assets/_incoming/osm/ (git-ignored); tools/build_osm.py
# turns them into race3d/data/cambridge.json.
set -e
cd "$(dirname "$0")/.."
OUT=assets/_incoming/osm; mkdir -p $OUT
B='52.1975,0.1080,52.2140,0.1420'   # Mill Pond / Silver Street to Midsummer Common
fetch() { # name query
  for try in 1 2 3 4; do
    code=$(curl -s --max-time 200 -A "race3d-build-script/1.0" --data-urlencode "data=[out:json][timeout:180];($2);out geom;" \
      https://overpass-api.de/api/interpreter -o $OUT/$1.json -w "%{http_code}")
    if [ "$code" = 200 ] && head -c 1 $OUT/$1.json | grep -q '{'; then echo "$1: ok $(wc -c < $OUT/$1.json) bytes"; return; fi
    echo "$1: http $code, retry $try"; sleep $((try * 15))
  done
  echo "$1: FAILED"; return 1
}
[ -s $OUT/water.json ] || fetch water "way[\"waterway\"=\"river\"]($B);way[\"natural\"=\"water\"]($B);relation[\"natural\"=\"water\"]($B);"
fetch buildings "way[\"building\"]($B);relation[\"building\"]($B);"
fetch ground "way[\"leisure\"~\"park|garden|pitch|common|nature_reserve\"]($B);relation[\"leisure\"~\"park|garden|common\"]($B);way[\"landuse\"~\"grass|meadow|recreation_ground|village_green|forest\"]($B);way[\"natural\"~\"wood|scrub|grassland|tree_row\"]($B);node[\"natural\"=\"tree\"]($B);"
fetch roads "way[\"highway\"]($B);way[\"bridge\"]($B);way[\"man_made\"=\"bridge\"]($B);"
