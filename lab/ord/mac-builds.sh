#!/bin/bash
# mac-builds.sh ROOT FRESHLIST: each list in place of the committed file, product code and flags untouched
set -euo pipefail
L=$(cd "$(dirname "$0")" && pwd); R=$1; F=$2; P=config/scripts/desktop-build/orca-runtime-aot.order; O=~/out/lists
mkdir -p $O; cp $L/main.order $O/main.order; git -C $R show HEAD:$P > $O/pr.order; cp $F $O/fresh.order
git -C $R rev-parse HEAD
for v in main pr fresh; do
  cp $O/$v.order $R/$P; bash $L/build.sh $R /tmp/b/$v --smoke | tee /tmp/$v.log; grep -q aotOrder=on /tmp/$v.log
  cmp $O/$v.order $R/$P; git -C $R checkout -q -- $P
done
test -z "$(git -C $R status --short)"
cp -R /tmp/b/main /tmp/b/copy1; cp -R /tmp/b/main /tmp/b/copy2
ls -l /tmp/b/*; shasum -a 256 $O/* /tmp/b/*/orca-runtime*
sums=$(shasum -a 256 /tmp/b/{main,copy1,copy2,pr,fresh}/orca-runtime | cut -d' ' -f1)
test "$(echo "$sums" | sort -u | wc -l | tr -d ' ')" = 3
test "$(echo "$sums" | head -3 | sort -u | wc -l | tr -d ' ')" = 1
