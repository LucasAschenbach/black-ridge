#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
mkdir "$stage/recording" "$stage/multiplayer" "$stage/tools"
cp multiplayer/Dockerfile package.json package-lock.json bots.js match.js movement.js navigation.js standings.js loadouts.js combat.js attachments.js "$stage"
cp multiplayer/server.ts multiplayer/player.js multiplayer/simulation.js multiplayer/rules.js "$stage/multiplayer"
cp recording/server.js recording/schema.js recording/codec.js "$stage/recording"
cp tools/sector07.json "$stage/tools"
printf '%s\n' "$stage"
