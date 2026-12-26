param(
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId = 'pdgjpakapfkglkbmcagigepcdjhpoifi'
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HostScript = Join-Path $ScriptDir 'saveall-ytdlp-host.mjs'
$WrapperPath = Join-Path $ScriptDir 'saveall-ytdlp-host-wrapper.cmd'
$ManifestPath = Join-Path $ScriptDir 'com.saveall.ytdlp.json'

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
  throw 'Node.js 18+ is required. Install Node.js and run this script again.'
}

if (-not (Get-Command yt-dlp -ErrorAction SilentlyContinue)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host 'Installing yt-dlp via winget...'
    winget install --id yt-dlp.yt-dlp -e --accept-source-agreements --accept-package-agreements
  } else {
    Write-Warning 'yt-dlp not found. Install it from https://github.com/yt-dlp/yt-dlp/releases'
  }
}

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host 'Installing ffmpeg via winget...'
    winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
  } else {
    Write-Warning 'ffmpeg not found. Install ffmpeg so HD/4K/8K merging works.'
  }
}

$WrapperBody = "@echo off`r`n`"$($NodeCmd.Source)`" `"$HostScript`"`r`n"
Set-Content -Path $WrapperPath -Value $WrapperBody -Encoding ASCII

$Manifest = @{
  name = 'com.saveall.ytdlp'
  description = 'SaveAll (Full) local yt-dlp companion host'
  path = $WrapperPath
  type = 'stdio'
  allowed_origins = @("chrome-extension://$ExtensionId/")
} | ConvertTo-Json -Depth 4
Set-Content -Path $ManifestPath -Value $Manifest -Encoding UTF8

$RegPaths = @(
  'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.saveall.ytdlp',
  'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.saveall.ytdlp',
  'HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.saveall.ytdlp',
  'HKCU:\Software\Chromium\NativeMessagingHosts\com.saveall.ytdlp'
)

foreach ($RegPath in $RegPaths) {
  New-Item -Path $RegPath -Force | Out-Null
  Set-ItemProperty -Path $RegPath -Name '(Default)' -Value $ManifestPath
  Write-Host "Registered: $RegPath"
}

Write-Host "Done. Reload 'SaveAll (Full)' in chrome://extensions/ and refresh YouTube."
