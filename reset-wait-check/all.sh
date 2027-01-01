# all.sh <part>: isolation first, then the part's cases, main and the PR side by side.
set -uo pipefail
d=$RUNNER_TEMP/check; cd "$d"; N=$(node -p 'fs.realpathSync(process.execPath)'); mac=; [ "$(uname)" = Darwin ] && mac=1
one(){ "$N" run.mjs "$1" "$2" "$3" > "$OUT_DIR/$1-$2.log" 2>&1; local r=$?; echo "$1 $2 exit $r at $(( $(date +%s) - STARTED ))s"; grep -h '"RESULT"\|driverError' "$OUT_DIR/$1-$2.log" | cut -c1-400
 if [ $r != 0 ]; then mkdir -p "$OUT_DIR/db-$1-$2"; find "r/$1-$2/data" \( -name '*.db' -o -name '*.db-wal' \) -size -20M -exec cp {} "$OUT_DIR/db-$1-$2/" \; ; fi; }
run(){ if [ $(( $(date +%s) - STARTED )) -gt 5200 ]; then echo "SKIPPED $1: out of time" | tee -a "$OUT_DIR/skipped"; return; fi; one new "$1" "$2"; }
pair(){ one old "$1" "$2" & local a=$!; one new "$1" $(($2+1)) & wait $a; wait $!; }
lane(){ local s=$1 c; shift; for c in "$@"; do run $c $s; done; }
for b in old new; do "$N" run.mjs $b iso 0 | tee -a "$OUT_DIR/iso.log"; [ "${PIPESTATUS[0]}" = 0 ] || { echo "Isolation not proven, stopping"; exit 1; }; done
names(){ local p=$1 c l; shift; for c in "$@"; do l=system; case $c in switch*) l=saved;; esac; echo "$p-$l-$c"; done; }
duo(){ local s=$1 c; shift; for c in "$@"; do if [ $(( $(date +%s) - STARTED )) -gt 5000 ]; then echo "SKIPPED $c: out of time" | tee -a "$OUT_DIR/skipped"; else pair $c $s; fi; done; }
# At most two apps at once on a Mac, four on Linux.
if [ $mac ]; then case $1 in 1) C="home give slotevent";; 2) C="pair basic";; 3) C="restart off";; 4) C="failafter switchbothhome switchbothown";; 5) C=rewind;; 6) C="clearwait rewindfirst";; esac
 duo 0 $(names codex $C) $(names claude $C)
else case $1 in 1) C="home give slotevent pair basic";; 2) C="restart off failafter switchbothhome switchbothown";; 3) C="rewind clearwait rewindfirst";; esac
 duo 0 $(names codex $C) & l=$!; duo 2 $(names claude $C); wait $l; fi
echo finished
