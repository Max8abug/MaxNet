#!/bin/bash
# Double-click to start MaxNet on a Mac.
bash "$(dirname "$0")/start.sh" "$@" || read -r -p "  Press Return to close this window."
