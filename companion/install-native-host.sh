#!/usr/bin/env bash
set -euo pipefail

EXTENSION_ID="${1:-}"
if [[ ! "$EXTENSION_ID" =~ ^[a-p]{32}$ ]]; then
  echo "Usage: $0 <chrome-extension-id>" >&2
  echo "Find the 32-character Extension ID for 'SaveAll (Full)' at chrome://extensions/" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_SCRIPT="$SCRIPT_DIR/saveall-ytdlp-host.mjs"
WRAPPER_PATH="$SCRIPT_DIR/saveall-ytdlp-host-wrapper.sh"
NODE_BIN="$(command -v node)"

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Warning: yt-dlp not found in PATH. Install it first (e.g. pipx install yt-dlp or apt/brew install yt-dlp)." >&2
fi

cat > "$WRAPPER_PATH" <<EOF
#!/usr/bin/env bash
exec "$NODE_BIN" "$HOST_SCRIPT"
EOF
chmod +x "$WRAPPER_PATH" "$HOST_SCRIPT"

MANIFEST_NAME="com.saveall.ytdlp.json"
MANIFEST_BODY="$(cat <<EOF
{
  "name": "com.saveall.ytdlp",
  "description": "SaveAll (Full) local yt-dlp companion host",
  "path": "$WRAPPER_PATH",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXTENSION_ID/"
  ]
}
EOF
)"

INSTALLED=0
for DIR in \
  "$HOME/.config/google-chrome/NativeMessagingHosts" \
  "$HOME/.config/chromium/NativeMessagingHosts" \
  "$HOME/.config/microsoft-edge/NativeMessagingHosts"; do
  PARENT="$(dirname "$DIR")"
  if [[ -d "$PARENT" ]]; then
    mkdir -p "$DIR"
    printf '%s\n' "$MANIFEST_BODY" > "$DIR/$MANIFEST_NAME"
    echo "Installed: $DIR/$MANIFEST_NAME"
    INSTALLED=1
  fi
done

if [[ "$INSTALLED" -eq 0 ]]; then
  echo "No supported browser config directory found." >&2
  exit 1
fi

echo "Done. Reload 'SaveAll (Full)' in chrome://extensions/ and test on YouTube."
