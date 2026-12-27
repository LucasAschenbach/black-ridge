#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
mkdir -p "$stage/recording" "$stage/multiplayer" "$stage/tools" "$stage/src/game"
cp multiplayer/Dockerfile package.json package-lock.json LICENSE.txt "$stage"
cp src/game/*.js "$stage/src/game"
cp multiplayer/server.ts multiplayer/player.js multiplayer/simulation.js multiplayer/rules.js "$stage/multiplayer"
cp recording/server.js recording/schema.js recording/codec.js "$stage/recording"
cp tools/sector07.json "$stage/tools"
printf '%s\n' "$stage"
