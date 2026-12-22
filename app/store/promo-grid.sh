#!/bin/sh
# The Wave Pass's promotional image (App Store Connect, the in-app purchase's App Store Promotion: 1024 x 1024, no text):
# the four waves it opens, 2 x 2. Pipe from a recorded ride's closed tube (raw/keyart-tube.png, as capture.mjs keyart), the
# others from autopilot rides filmed first with
#   node app/store/preview.mjs film wide haleiwa=auto:haleiwa:3 tunas=auto:tunas:3 hazards=auto:hazards:3
# Each tile: a frame, cropped square around the surfer.   sh app/store/promo-grid.sh -> screenshots/iap-wave_pass-promo.png
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
tile() { ffmpeg -hide_banner -loglevel error -y -i "$1" -vf "$2scale=509:509:flags=lanczos" -frames:v 1 "$T/$3.png"; }
tile raw/keyart-tube.png "crop=804:804:0:330," pipe
tile clips/wide-haleiwa.mp4 "select='eq(n\,60)',crop=860:860:770:110," haleiwa
tile clips/wide-tunas.mp4 "select='eq(n\,195)',crop=860:860:860:40," tunas
tile clips/wide-hazards.mp4 "select='eq(n\,60)',crop=860:860:500:60," hazards
# (6 px white lines between the tiles: 509 + 6 + 509 = 1024)
ffmpeg -hide_banner -loglevel error -y -i "$T/pipe.png" -i "$T/haleiwa.png" -i "$T/tunas.png" -i "$T/hazards.png" -filter_complex \
  "color=white:s=1024x1024[bg];[bg][0]overlay=0:0[a];[a][1]overlay=515:0[b];[b][2]overlay=0:515[c];[c][3]overlay=515:515,format=rgb24" \
  -frames:v 1 screenshots/iap-wave_pass-promo.png
rm -r "$T"
echo screenshots/iap-wave_pass-promo.png
