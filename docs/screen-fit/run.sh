#!/bin/sh
# Whole audit in six side-by-side browsers (about a minute). run.sh <build dir> <out dir>
set -e
rm -f "$2"/[0-9].json "$2"/[0-9].log
mkdir -p "$2"
i=0
for places in '^library$' '^(lab-library|welcome|setup|auth)$' '^(settings|admin-page|memory-guide)$' '^(notebooks|lab-notebooks)$' '^(lab-richnotes|admin-tab|lab-setup.|lab-paper|models)$' '^(chat|read|lab-reader|lab-richchat|lab-tables|lab-widgets)$'; do
  i=$((i+1)); TABS=${TABS:-3} BUDGET=${BUDGET:-50} timeout 75 node docs/screen-fit/audit.mjs "$1" "$2/$i.json" "$places" > "$2/$i.log" 2>&1 &
  sleep 0.7
done
wait
for n in $(seq $i); do [ -s "$2/$n.json" ] || echo "SHARD $n LEFT NO RESULTS — rerun, do not read this as clean"; done
cat "$2"/*.log
