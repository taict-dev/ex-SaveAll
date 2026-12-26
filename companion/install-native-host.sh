#!/usr/bin/env bash
set -euo pipefail

DEFAULT_EXTENSION_ID="pdgjpakapfkglkbmcagigepcdjhpoifi"
EXTENSION_ID="${1:-$DEFAULT_EXTENSION_ID}"
if [[ ! "$EXTENSION_ID" =~ ^[a-p]{32}$ ]]; then
  echo "Usage: $0 [chrome-extension-id]" >&2
  echo "Defaults to the fixed SaveAll (Full) Extension ID: $DEFAULT_EXTENSION_ID" >&2
  exit 1
fi

export PATH="$HOME/.local/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST_SCRIPT="$SCRIPT_DIR/saveall-ytdlp-host.mjs"
WRAPPER_PATH="$SCRIPT_DIR/saveall-ytdlp-host-wrapper.sh"

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "Error: Node.js is required. Install Node.js 18+ and run this script again." >&2
  exit 1
fi

install_ytdlp() {
  local os
  os="$(uname -s)"
  if command -v brew >/dev/null 2>&1; then
    brew install yt-dlp
    return 0
  fi
  if command -v pipx >/dev/null 2>&1; then
    pipx install yt-dlp
    return 0
  fi
  mkdir -p "$HOME/.local/bin"
  local asset="yt-dlp"
  if [[ "$os" == "Linux" ]]; then
    local arch
    arch="$(uname -m)"
    if [[ "$arch" == "aarch64" || "$arch" == "arm64" ]]; then
      asset="yt-dlp_linux_aarch64"
    else
      asset="yt-dlp_linux"
    fi
  elif [[ "$os" == "Darwin" ]]; then
    asset="yt-dlp_macos"
  fi
  curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$asset" -o "$HOME/.local/bin/yt-dlp"
  chmod +x "$HOME/.local/bin/yt-dlp"
}

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Installing yt-dlp..."
  install_ytdlp || echo "Warning: Could not auto-install yt-dlp. Install it manually (e.g. pipx install yt-dlp)." >&2
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Warning: ffmpeg not found in PATH. Install ffmpeg so HD/4K/8K video+audio merge works cleanly." >&2
fi

cat > "$WRAPPER_PATH" <<EOF
#!/usr/bin/env bash
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:\$PATH"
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
  "$HOME/.config/microsoft-edge/NativeMessagingHosts" \
  "$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts" \
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts" \
  "$HOME/Library/Application Support/Chromium/NativeMessagingHosts" \
  "$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts" \
  "$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts"; do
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

if command -v yt-dlp >/dev/null 2>&1; then
  echo "yt-dlp ready: $(yt-dlp --version)"
fi
echo "Done. Reload 'SaveAll (Full)' in chrome://extensions/ and refresh YouTube."
