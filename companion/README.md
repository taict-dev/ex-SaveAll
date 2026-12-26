# SaveAll Local Companion

Optional local helper for **SaveAll (Full)** so YouTube HD / 2K / 4K / 8K / Audio M4A downloads run directly on your machine with zero server cost.

Facebook, Instagram, TikTok, X, Pinterest, and YouTube thumbnails / direct 360p MP4 work **without** installing this helper.

## Requirements
- Node.js 18+
- `yt-dlp` (auto-installed by the setup script when possible)
- `ffmpeg` (recommended for merging high-resolution video + audio into MP4)

## Install (one-time)

1. Open `chrome://extensions/`, find **SaveAll (Full)**, and copy its 32-character **Extension ID**.
2. Run the script for your OS:

**Linux / macOS:**
```bash
chmod +x companion/install-native-host.sh
./companion/install-native-host.sh <EXTENSION_ID>
```

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\companion\install-native-host.ps1 -ExtensionId <EXTENSION_ID>
```

3. Reload **SaveAll (Full)** in `chrome://extensions/` and refresh YouTube.
