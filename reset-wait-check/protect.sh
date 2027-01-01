# The test group may only reach this machine itself.
set -euo pipefail
d=$RUNNER_TEMP/check out=$RUNNER_TEMP/results; N=$(dirname "$(node -p 'fs.realpathSync(process.execPath)')")
AG="acli agy aider amp ante antigravity auggie autohand cbc claude cline cn codebuddy codebuff codex command-code copilot crush cursor cursor-agent devin droid dsh dsh-tui dst freebuff gemini gh glab goose grok hermes jcode kilo kimi kimi-code kiro-cli mcode mimo minimax-code mistral-vibe muse omp openclaude openclaw opencode opencode2 openhands orca pi prime-agent qoder qodercli qodercn qoderclicn qwen reasonix rovodev traecli vibe vibe-acp zcode zcode-cli"
echo "$AG" > "$d/agents"
# Nothing but stand-ins may answer to an agent's name on this throwaway machine.
for x in $AG; do for p in /opt/homebrew/bin /usr/local/bin /usr/bin "$N"; do if [ -e $p/$x ]; then sudo mv $p/$x "$RUNNER_TEMP/$x.away" && echo "set aside $x" >> "$out/firewall"; fi; done; done
vars=(PATH="$PATH" HOME="$HOME" USER="$USER" LOGNAME="$USER" LANG=en_US.UTF-8 RUNNER_TEMP="$RUNNER_TEMP" OUT_DIR="$out" CHECKOUT_NEW="$GITHUB_WORKSPACE" CHECKOUT_OLD="$RUNNER_TEMP/old" STARTED="$STARTED")
probe=$(python3 -c 'import socket;print(socket.gethostbyname("github.com"))')
if [ "$(uname)" = Darwin ]; then
 group=everyone; gid=$(sudo -u "$USER" -g "$group" /usr/bin/id -g); test "$gid" != "$(id -g)"
 limited(){ sudo -u "$USER" -g "$group" /usr/bin/env -i "${vars[@]}" SHELL=/bin/zsh "$@"; }
 limited /usr/bin/nc -zw 4 "$probe" 443
 trap 'sudo pfctl -F rules >/dev/null 2>&1' EXIT
 printf 'pass quick on lo0 all\nblock return out quick proto { tcp udp } from any to any group %s\n' "$gid" | sudo pfctl -f - 2>/dev/null
 sudo pfctl -E 2>/dev/null
 sudo pfctl -sr 2>/dev/null >> "$out/firewall"; grep -q block "$out/firewall"
 k=$d/fixture.keychain-db; security create-keychain -p fixture "$k"; security unlock-keychain -p fixture "$k"; security list-keychains -s "$k"; security default-keychain -s "$k"
 echo "keychain in use: $(security default-keychain | sed 's#.*/##' | tr -d '"')" >> "$out/firewall"
else
 python3 -c "import socket;socket.create_connection(('$probe',443),4)"
 U=$(id -u) G=$(id -g)
 limited(){ sudo unshare --net --ipc sh -c 'ip link set lo up; exec setpriv --reuid '$U' --regid '$G' --clear-groups --no-new-privs env -i "$@"' sh "${vars[@]}" SHELL=/bin/bash "$@"; }
fi
if limited python3 -c "import socket;socket.create_connection(('$probe',443),4)" 2>/dev/null; then echo 'External probe was not blocked'; exit 1; fi
python3 -c "import socket;socket.create_connection(('$probe',443),4)"
echo 'External TCP allowed before, blocked for test group, available for runner' >> "$out/firewall"
limited /bin/bash "$d/all.sh" "$1"
[ "$(uname)" = Darwin ] && echo "real keychain default after: $(security default-keychain | sed 's#.*/##' | tr -d '"')" >> "$out/firewall" || true
