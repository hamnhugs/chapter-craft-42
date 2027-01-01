#!/usr/bin/env bash
# Cuts Bookworm's film moments (public/clips/<id>.mp4 + .jpg) from old public
# domain films. See CLIPS.md for what each film is and where it comes from.
#
#   docs/living-bubbles/clips.sh [films-folder] [id ...]
#
# Films are fetched into films-folder (default: a cache folder) when missing.
# Name ids to re-cut only those. Needs ffmpeg, curl, awk.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="$here/../../public/clips"
src="${1:-${XDG_CACHE_HOME:-$HOME/.cache}/bookworm-clips}"; shift || true
mkdir -p "$out" "$src"

A=https://archive.org/download
declare -A URL=(
  [swallow.mp4]="$A/the-big-swallow-1901-directed-by-james-williamson/The%20Big%20Swallow%20%281901%29%20Directed%20by%20James%20Williamson.mp4"
  [faces.mp4]="$A/HumorousPhasesOfFunnyFaces/Humorous_Phases_Of_Funny_Faces__J._Stuart_Blackton_1906_public_domain_512kb.mp4"
  [pig.mp4]="$A/TheDancingPig1907/The%20Dancing%20Pig%20%281907%29.mp4"
  [car.mp4]="$A/explosion-of-a-motor-car-1900-directed-by-cecil-m.-hepworth/Explosion%20of%20a%20Motor%20Car%20%281900%29%20Directed%20by%20Cecil%20M.%20Hepworth.mp4"
  [rubber.mp4]="$A/the-man-with-the-rubber-head-1901-directed-by-georges-melies/The%20Man%20with%20the%20Rubber%20Head%20%281901%29%20Directed%20by%20Georges%20M%C3%A9li%C3%A8s.mp4"
  [heads.mp4]="$A/un-homme-de-tetes-or-the-four-troublesome-heads-by-georges-melies-189/Un%20homme%20de%20t%C3%AAtes%20%28or%20The%20Four%20Troublesome%20Heads%29%20by%20Georges%20Melies%2C%20189.mp4"
  [draw_pd.mpg]="$A/TheEnchantedDrawing1900/the-enchanted-drawing.mpg"
  [moon_pd.mp4]="$A/a-trip-to-the-moon-le-voyage-dans-la-lune-1902/A%20Trip%20to%20the%20moon%20%28Le%20voyage%20dans%20la%20lune%29%20%281902%29.mp4"
  [sneeze.mp4]="$A/loc-film-00694192-edison-kinetoscopic-record-of-a-sneeze-january-7-1894/02013695.mp4"
  [kiss.mp4]="$A/the-kiss-1896/The_Kiss_%281896%29.mp4"
  [serp2.mp4]="$A/serpentine-dance-1895-yt/Annabelle_Serpentine_Dance_%281895%29.mp4"
  [train.mp4]="$A/TheGreatTrainRobbery1903_201307/The%20Great%20Train%20Robbery%20%281903%29.mp4"
)

# id | film | in | out | crop w:h:x:y | speed | look | poster (film seconds)
# speed below 1 slows a film that was scanned too fast.
# look: gray, even = gray with exposure flicker smoothed, tint = the hand colour kept.
CUTS='
what          |swallow.mp4|35.50|36.58|430:269:20:62 |0.60|gray|36.50
ha            |swallow.mp4|57.60|58.57|352:220:70:45 |0.55|gray|58.55
delight       |faces.mp4  |52.90|55.10|294:184:14:36 |1.00|gray|55.00
embarrassed   |pig.mp4    |52.70|55.50|700:437:90:170|1.00|gray|55.30
happy-dance   |pig.mp4    |80.30|83.30|848:530:70:100|1.00|gray|81.50
yum           |pig.mp4    |127.70|130.10|800:500:118:70|1.00|gray|129.35
mischief      |pig.mp4    |131.60|134.95|800:500:118:90|1.15|gray|134.90
all-ears      |pig.mp4    |135.30|136.80|848:530:66:42|0.85|gray|136.72
that-broke    |car.mp4    |22.80|25.60|800:500:240:200|1.10|gray|25.50
big-idea      |rubber.mp4 |76.30|81.55|240:150:198:82|1.75|gray|81.50
mind-blown    |rubber.mp4 |127.90|129.75|400:250:124:28|0.90|gray|129.50
astonished    |rubber.mp4 |82.50|83.62|192:120:226:95|0.60|gray|83.55
losing-my-head|heads.mp4  |8.70|11.35|512:320:7:20  |0.95|even|11.34
ta-da         |heads.mp4  |57.85|59.25|480:300:90:10 |0.70|even|59.20
fed-up        |heads.mp4  |51.90|53.30|480:300:7:45  |0.75|even|52.55
thank-you     |heads.mp4  |59.60|60.85|400:250:110:10|0.65|even|60.55
goodbye       |heads.mp4  |61.30|63.00|448:280:90:10 |0.75|even|61.85
who-knows     |heads.mp4  |14.75|15.60|400:250:110:30|0.55|even|15.57
cheer-up      |draw_pd.mpg|51.90|54.60|176:110:38:66 |1.00|gray|54.50
bullseye      |moon_pd.mp4|364.00|369.00|448:280:8:25|1.65|gray|368.60
achoo         |sneeze.mp4 |17.35|18.32|1200:750:130:50|0.55|gray|17.78
kiss          |kiss.mp4   |10.18|11.08|460:287:130:0 |0.48|gray|10.95
celebrate     |serp2.mp4  |16.95|18.94|440:275:20:10 |0.75|tint|18.92
say-that-again|train.mp4  |674.50|677.20|208:130:56:22|1.00|gray|677.00
'

fetch() { [ -s "$src/$1" ] || { echo "fetching $1"; curl -fL --retry 3 -o "$src/$1.part" "${URL[$1]}" && mv "$src/$1.part" "$src/$1"; }; }
size() { stat -c %s "$1"; }

while IFS='|' read -r id film in to crop speed look poster; do
  read -r id <<<"$id"; [ -n "$id" ] || continue
  read -r film <<<"$film"; read -r crop <<<"$crop"
  [ $# -eq 0 ] || [[ " $* " == *" $id "* ]] || continue
  fetch "$film"
  # Settle grain (it costs bytes), lift flat scans a little, keep edges.
  pic=""; [ "$film" = heads.mp4 ] && pic="bwdif=mode=send_frame:deint=all,"  # interlaced scan
  pic="${pic}crop=$crop,hqdn3d=3:2:5:4,scale=320:200:flags=lanczos,setsar=1"
  [ "$look" = tint ] || pic="$pic,hue=s=0"
  [ "$look" = even ] && pic="$pic,deflicker=size=7:mode=am"
  [ "$look" = tint ] || pic="$pic,normalize=blackpt=0x080808:whitept=0xf4f4f4:smoothing=60:independence=0:strength=0.65"
  pic="$pic,unsharp=5:5:0.4"
  long=$(awk "BEGIN{print $to-$in}")
  for crf in 25 26 28 30 32 34 36 38; do
    ffmpeg -nostdin -v error -y -ss "$in" -t "$long" -i "$src/$film" -map_metadata -1 -an \
      -vf "$pic,setpts=(PTS-STARTPTS)/$speed,fps=24,scale=out_range=tv,format=yuv420p" -color_range tv \
      -c:v libx264 -preset veryslow -tune film -profile:v main -crf $crf -movflags +faststart "$out/$id.mp4"
    [ "$(size "$out/$id.mp4")" -gt 54000 ] || break
  done
  for q in 4 5 6 8 10 13; do
    at=$(awk "BEGIN{a=($poster-$in)/$speed; z=$long/$speed-0.06; print (a>z?z:a)}")
    ffmpeg -nostdin -v error -y -ss "$at" -i "$out/$id.mp4" -map_metadata -1 -vf scale=out_range=pc,format=yuvj420p -frames:v 1 -q:v $q "$out/$id.jpg"
    [ "$(size "$out/$id.jpg")" -gt 9000 ] || break
  done
  printf '%-15s %5s ms %6s B  poster %5s B\n' "$id" \
    "$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$out/$id.mp4" | awk '{print int($1*1000)}')" "$(size "$out/$id.mp4")" "$(size "$out/$id.jpg")"
done <<<"$CUTS"
