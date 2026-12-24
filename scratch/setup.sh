# setup.sh : lays the downloaded build out the way the scenario scripts expect
set -euxo pipefail
W=$HOME/.cache/bunaot-appimage; A=$(node -p process.arch); D=$(dpkg --print-architecture); mkdir -p "$W"/{bin,dl,h,v,pkg,ddrt,tmp,gen}
cp scratch/*.mjs "$W/bin/"; cp scratch/cli.sh "$W/"; chmod +x "$W/cli.sh"; P=${PKG:-pkg}
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
sudo apt-get update -qq; sudo apt-get install -y -qq xvfb zstd fuse3 libfuse2t64 libgtk-3-0t64 libnss3 libasound2t64 libgbm1 xclip xdotool python3-gi gir1.2-atspi-2.0 at-spi2-core >/dev/null
sudo mkdir -p /run/user/$UID; sudo chown $UID /run/user/$UID
for v in 323 324; do R=$W/ddrt/rel-1.4.$v; mkdir -p $R $W/pkg/1.4.$v $W/v/$v; cp $P/rel-1.4.$v/* $R/; zstd -dq $R/orca-daemon-runtime-linux-$A.zst -o $R/orca-daemon-runtime; chmod +x $R/orca-daemon-runtime
 dpkg-deb -x $P/orca-ide_1.4.${v}_$D.deb $W/v/$v; cat $W/v/$v/opt/Orca/resources/package-type; echo; done
S=$([ $A = arm64 ] && echo -arm64 || true)
for v in 323 324; do cp $P/1.4.$v.AppImage $W/pkg/1.4.$v/orca-linux.AppImage; done
mkdir -p $W/v/320; dpkg-deb -x $P/orca-ide_1.4.320_$D.deb $W/v/320
B=https://github.com/stablyai/orca/releases/download/v1.4.321
curl -sSLf -o $W/dl/orca-linux.AppImage $B/orca-linux$S.AppImage; curl -sSLf -o $W/dl/321.deb $B/orca-ide_1.4.321_$D.deb; chmod +x $W/dl/*.AppImage $W/pkg/*/*.AppImage
mkdir -p $W/v/321; dpkg-deb -x $W/dl/321.deb $W/v/321
file $W/ddrt/rel-1.4.323/orca-daemon-runtime $W/v/323/opt/Orca/orca-ide
(Xvfb :187 -screen 0 1400x900x24 >/dev/null 2>&1 &); sleep 1
cd "$W"; timeout 400 node bin/jd.mjs 323 base optin </dev/null; ls h/base | head -3
