#!/bin/sh
# Every model Nova starts comes through here (lib/photoWall.js sets CLAUDE_BIN
# to this file). macOS refuses it, and anything it starts, any read or write
# of his progress photos. Coach's eye is the one lane that calls the real CLI.
if [ -n "$NOVA_WALLED" ] || [ -z "$NOVA_PHOTO_WALL" ]; then
  exec "$NOVA_REAL_CLAUDE" "$@"
fi
NOVA_WALLED=1
export NOVA_WALLED
exec /usr/bin/sandbox-exec -D "PHOTOS=$NOVA_PHOTO_WALL" -p '(version 1)(allow default)(deny file-read* file-write* (subpath (param "PHOTOS")))' "$NOVA_REAL_CLAUDE" "$@"
