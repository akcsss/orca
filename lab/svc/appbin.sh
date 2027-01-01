#!/bin/sh
# The app in the user's service group, as a desktop session starts it, so one limit holds Orca and its daemon.
exec systemd-run --user --scope --quiet --collect -- /opt/Orca/orca-ide "$@"
