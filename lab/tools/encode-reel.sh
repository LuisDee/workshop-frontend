#!/usr/bin/env bash
set -euo pipefail
SRC=${1:?source}; OUT=${2:?outdir}; XF=0.5
ONLY=${ONLY:-hero floor low}
mkdir -p "$OUT"
loop() {
  case " $ONLY " in *" $1 "*) ;; *) return 0 ;; esac
  local n=$1 s=$2 L=$3 ch=$4 ca=$5 pt=${6:-1.5}
  local body=$(awk "BEGIN{print $L-$XF}") bs=$(awk "BEGIN{print $s+$XF}") ts=$(awk "BEGIN{print $s+$L}")
  local fc="[0:v]trim=start=$bs:duration=$body,setpts=PTS-STARTPTS[b];\
[0:v]trim=start=$ts:duration=$XF,setpts=PTS-STARTPTS[t];\
[0:v]trim=start=$s:duration=$XF,setpts=PTS-STARTPTS[h];\
[t][h]xfade=transition=fade:duration=$XF:offset=0[x];\
[b][x]concat=n=2:v=1:a=0,fps=24000/1001,format=yuv420p[v]"
  ffmpeg -v error -y -i "$SRC" -filter_complex "$fc" -map '[v]' -an -c:v libx264 -preset veryslow -crf "$ch" \
    -profile:v high -level 4.0 -movflags +faststart -g 48 "$OUT/$n.h264.mp4"
  ffmpeg -v error -y -i "$SRC" -filter_complex "$fc" -map '[v]' -an -c:v libsvtav1 -preset 4 -crf "$ca" \
    -g 48 -movflags +faststart "$OUT/$n.av1.mp4"
  ffmpeg -v error -y -ss $pt -i "$OUT/$n.h264.mp4" -frames:v 1 -q:v 4 "$OUT/$n.poster.jpg"
}
loop hero  10.65 4.0 ${H_CRF:-27} ${A_CRF:-36} 3.3
loop floor ${FLOOR_START:-53.0} 5.5 ${H_CRF:-27} ${A_CRF:-36}
loop low   36.0 5.5 ${H_CRF:-27} ${A_CRF:-36}
ls -l "$OUT"
