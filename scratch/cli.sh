#!/bin/bash
# cli.sh HOME args...
H=$1; shift
exec env -i HOME=$H PATH=/usr/bin:/bin LANG=en_US.UTF-8 SHELL=/bin/bash USER=$USER XDG_RUNTIME_DIR=/run/user/$UID ORCA_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 ${APPDIR_T:-~/.cache/bunaot-appimage/deb/opt/Orca}/resources/bin/orca-ide "$@"
