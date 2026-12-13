#!/usr/bin/env bash
# Whole face and clip matrix. Needs the dev server on 5199. Usage: faces-all.sh <outDir>
set -u
OUT=${1:?out dir}
cd "$(dirname "$0")"
P="iPhone 17,iPhone 13,iPhone 13@600,iPhone SE (3rd gen),iPhone 17 Pro Max"
for v in d b; do
  arr=-; [ $v = d ] && arr=4
  for sc in hero scene; do
    a=-; [ $sc = hero ] && a=$arr
    echo "== $v $sc, safe area 0"; node faces.mjs "$OUT/s0" $v $sc $a "$P,desktop" 0
    echo "== $v $sc, safe area 34"; node faces.mjs "$OUT/s34" $v $sc $a "iPhone 17,iPhone 13,iPhone 13@600" 34
    echo "== $v $sc, safe area 100"; node faces.mjs "$OUT/s100" $v $sc $a "iPhone 17,iPhone 17 Pro Max,iPhone 13" 100
  done
done
echo "== JavaScript off and reduced motion"; node clip.mjs
