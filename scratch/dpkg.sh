set -u; export DEBIAN_FRONTEND=noninteractive H=/home/runner/.cache/bunaot-appimage/h/jd
apt-get update -qq >/dev/null; apt-get install -y -qq python3 procps xvfb libgtk-3-0t64 >/dev/null 2>&1
echo "## dpkg -i 1.4.321"; dpkg -i /in/321.deb >/tmp/d1 2>&1; echo "first rc $?"; apt-get install -f -y -qq >/tmp/d2 2>&1; echo "deps rc $?"; dpkg -s orca-ide | grep -E "^(Status|Version)"
id -un 1000 >/dev/null 2>&1 && userdel $(id -un 1000); useradd -u 1000 -M -d $H -s /bin/bash u; mkdir -p $H/.config $H/orca/projects/Home /run/user/1000; cp -r /in/base $H/.config/orca; chown -R 1000:1000 $H /run/user/1000 /home/runner
mkfifo /tmp/req /tmp/ans; chmod 666 /tmp/req /tmp/ans
as() { setsid runuser -u u -- env -i HOME=$H USER=u PATH=/usr/bin:/bin LANG=C.UTF-8 SHELL=/bin/bash XDG_RUNTIME_DIR=/run/user/1000 ORCA_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 ORCA_BACKGROUND_LAUNCH=1 DISPLAY=:9 ORCA_DAEMON_JIT_RUNTIME_URL=http://127.0.0.1:8099/orca-daemon-runtime-linux-$(uname -m | sed "s/aarch64/arm64/;s/x86_64/x64/").zst "$@"; }
Xvfb :9 >/dev/null 2>&1 & (cd /in/rel; python3 -m http.server 8099 --bind 127.0.0.1 >/tmp/http 2>&1 &)
echo '{"revision":999,"helpers":{"linux-daemon-v2":{"rolloutPercent":0}}}' > $H/.config/orca/bun-aot-staged-helpers-policy-stable.json
C=$H/.config/orca; F=$C/runtime/bun-aot/1.4.323/orca-daemon-runtime
dpid() { python3 -c "
import json,glob;f=sorted(glob.glob('$C/daemon/daemon-v*.pid'));r=json.load(open(f[-1]));print(r['pid'],r.get('appVersion'))" 2>/dev/null; }
show() { set -- $(dpid); echo "$1 daemon $2 exe $(runuser -u u readlink /proc/$1/exe)" | sed "s#$H#~#"; }
up() { as /opt/Orca/orca-ide --ozone-platform=x11 --disable-gpu --no-sandbox >>/tmp/app.log 2>&1 & for i in $(seq 60); do sleep 1; T=$(as /opt/Orca/resources/bin/orca-ide terminal list --json 2>/dev/null | python3 -c "
import json,sys
print(next((t['handle'] for t in json.load(sys.stdin)['result']['terminals'] if t['connected'] and t['writable']),''))" 2>/dev/null); [ -n "$T" ] && break; done; sleep 3; echo "app up after ${i}s, terminal: ${T:+yes}"; show; }
down() { for p in $(pgrep -u u -f -- '--disable-gpu'); do case "$(tr '\0' ' ' </proc/$p/cmdline)" in *--type=*) ;; *orca-ide*) kill $p;; esac; done; sleep 4; }
say() { as /opt/Orca/resources/bin/orca-ide terminal send --terminal "$T" --text "$1" --enter --json >/dev/null; sleep 1; as /opt/Orca/resources/bin/orca-ide terminal read --terminal "$T" --json | grep -oE 'M-42-[0-9]+-[a-z]*' | tail -1; }
echo "## 1.4.321 running"; up; say 'export KEEP=survivor' >/dev/null; say 'echo M-$((6*7))-$$-$KEEP'; down
echo "## dpkg -i 1.4.323 over it, terminal open"; dpkg -i /in/323.deb >/tmp/d3 2>&1; echo "rc $?"; dpkg -s orca-ide | grep ^Version; stat -c '%U %a %n' /opt/Orca /opt/Orca/orca-ide /opt/Orca/resources; as sh -c 'touch /opt/Orca/x' 2>&1 | tail -1
up; say 'echo M-$((6*7))-$$-$KEEP'; for i in $(seq 90); do [ -e $F.checked ] && break; sleep 1; done; stat -c '%U %a %s %n' $F $F.checked | sed "s#$H#~#"
echo "## next daemon"; set -- $(dpid); down; kill $1; sleep 3; up; say 'export KEEP=second' >/dev/null; say 'echo M-$((6*7))-$$-$KEEP'; down
echo "## dpkg -i 1.4.321 back, JIT daemon and terminal live"; dpkg -i /in/321.deb >/tmp/d4 2>&1; echo "rc $?"; show; up; say 'echo M-$((6*7))-$$-$KEEP'; down
echo "## dpkg -r"; dpkg -r orca-ide >/tmp/d5 2>&1; echo "rc $?"; ls -d /opt/Orca 2>&1; grep -a "daemon-jit\|\[daemon\]" /tmp/app.log | cut -c1-200; echo DK-DONE
