# build.sh <old sha> <new sha>: both source builds, each in its own checkout with its own dependencies, side by side.
set -euo pipefail
d=$RUNNER_TEMP/check out=$RUNNER_TEMP/results linux=; [ "$(uname)" = Linux ] && linux=1
quiet(){ local l="$RUNNER_TEMP/$1.log"; shift; "$@" > "$l" 2>&1 || { echo "FAILED $*"; tail -30 "$l" | sed -E 's#/(Users|home)/[^/]+#<home>#g'; exit 1; }; }
git fetch --quiet --depth=1 https://github.com/stablyai/orca.git "$1"
git worktree add -q --detach "$RUNNER_TEMP/old" "$1"
if [ $linux ]; then ( sudo apt-get update -qq; sudo apt-get install -y -qq --no-install-recommends xvfb dbus iproute2 gnome-keyring dunst fonts-dejavu-core ) > "$RUNNER_TEMP/apt.log" 2>&1 & apt=$!; fi
# Official packages, pinned, never signed in.
( mkdir -p "$RUNNER_TEMP/real" && cd "$RUNNER_TEMP/real" && echo '{"private":true}' > package.json && quiet real npm install --no-audit --no-fund @openai/codex@0.177.3 @anthropic-ai/claude-code@2.1.354 ) & real=$!
make(){ # name dir sha
 cd "$2"; test "$(git rev-parse HEAD)" = "$3"
 if [ "$1" = old ]; then quiet i-old pnpm install --frozen-lockfile; quiet p-old pnpm run build:packages; quiet e-old pnpm run ensure:electron-runtime; fi
 quiet "b-$1" pnpm run build:electron-vite --mode e2e
 echo "$1 $(git rev-parse HEAD) electron $(node -p 'require("electron/package.json").version')" | tee -a "$out/builds"
 cat > "$d/p-$1.cjs" <<'J'
require('module').createRequire(process.cwd()+'/x.js')('esbuild').buildSync({stdin:{resolveDir:process.cwd(),contents:"export {getE2ECompletedOnboardingProfile as p} from './tests/e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile'"},bundle:true,platform:'node',outfile:process.argv[2]+'.lib.cjs',logLevel:'error'})
const x=require(process.argv[2]+'.lib.cjs').p();x.settings.telemetry.optedIn=false
Object.assign(x.settings,{sidebarSectionsIntro:'dismissed',unifiedSidebarIntro:'dismissed'})
require('fs').writeFileSync(process.argv[2],JSON.stringify(x))
J
 node "$d/p-$1.cjs" "$d/profile-$1.json"
}
( make new "$GITHUB_WORKSPACE" "$2" ) & a=$!
( make old "$RUNNER_TEMP/old" "$1" ) & b=$!
wait $a; wait $b; wait $real; [ -z "$linux" ] || wait $apt
( cd "$RUNNER_TEMP/real"; HOME=$(mktemp -d) node_modules/.bin/codex --version; HOME=$(mktemp -d) node_modules/.bin/claude --version ) | tee -a "$out/builds"
echo "$(uname -sm) $(sw_vers -productVersion 2>/dev/null || . /etc/os-release 2>/dev/null; echo ${VERSION_ID:-})" | tee -a "$out/builds"
