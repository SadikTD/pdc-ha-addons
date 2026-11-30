#!/bin/sh
set -e
# Home Assistant writes the add-on options here; Newt reads its settings from env vars.
opt() { jq -r --arg k "$1" '.[$k] // ""' /data/options.json; }
export PANGOLIN_ENDPOINT="$(opt endpoint)" NEWT_ID="$(opt id)" NEWT_SECRET="$(opt secret)"
if [ -z "$NEWT_ID" ] || [ -z "$NEWT_SECRET" ]; then
  echo "Set id and secret from Pangolin (Sites > your site) in the add-on Configuration tab." >&2
  exit 1
fi
exec newt
