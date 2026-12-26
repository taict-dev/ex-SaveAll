#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ALLOWED_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
function formatArgsForQuality(quality) {
  if (quality === 'audio') return ['-f', 'ba[ext=m4a]/ba'];
  if (typeof quality === 'string' && /^\d{3,4}$/.test(quality)) {
    const height = Number(quality);
    if (height >= 144 && height <= 8640) {
      return ['-f', `bv*[height<=${height}][ext=mp4]+ba[ext=m4a]/bv*[height<=${height}]+ba/b[height<=${height}][ext=mp4]/b`, '--merge-output-format', 'mp4'];
    }
  }
  return ['-f', 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b[ext=mp4]/b', '--merge-output-format', 'mp4'];
}

function writeMessage(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

function isAllowedUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && ALLOWED_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function runCommand(command, args) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      if (stdout.length < 4000) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 4000) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      resolve({ code: -1, stdout, stderr: error.message });
    });
    child.on('close', (code) => {
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

async function handleMessage(message) {
  if (!message || typeof message !== 'object') {
    return { ok: false, error: 'Invalid request payload.' };
  }
  if (message.action === 'ping') {
    const [ytdlp, ffmpeg] = await Promise.all([
      runCommand('yt-dlp', ['--version']),
      runCommand('ffmpeg', ['-version']),
    ]);
    return ytdlp.code === 0
      ? { ok: true, available: true, version: ytdlp.stdout.trim(), ffmpegAvailable: ffmpeg.code === 0 }
      : { ok: true, available: false, ffmpegAvailable: ffmpeg.code === 0, error: 'yt-dlp is not installed or not in PATH.' };
  }
  if (message.action === 'download') {
    if (!isAllowedUrl(message.url)) {
      return { ok: false, error: 'Unsupported URL for local yt-dlp host.' };
    }
    const quality = typeof message.quality === 'string' ? message.quality : 'best';
    const outputDir = join(homedir(), 'Downloads', 'SaveAll');
    mkdirSync(outputDir, { recursive: true });
    const args = [
      '--no-playlist',
      '--restrict-filenames',
      ...formatArgsForQuality(quality),
      '-o', join(outputDir, '%(title).80s_%(id)s.%(ext)s'),
      message.url,
    ];
    const res = await runCommand('yt-dlp', args);
    if (res.code !== 0) {
      const detail = res.stderr.trim().split('\n').slice(-2).join(' ') || 'yt-dlp exited with error.';
      return { ok: false, error: detail };
    }
    return { ok: true, outputDir, message: `Saved to ${outputDir}` };
  }
  return { ok: false, error: 'Unknown action.' };
}

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (length === 0 || length > 1024 * 1024) {
      writeMessage({ ok: false, error: 'Invalid message length.' });
      process.exit(1);
    }
    if (buffer.length < 4 + length) return;
    const raw = buffer.subarray(4, 4 + length).toString('utf8');
    buffer = buffer.subarray(4 + length);
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      writeMessage({ ok: false, error: 'Invalid JSON message.' });
      continue;
    }
    void handleMessage(parsed).then(writeMessage, (error) => {
      writeMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
    });
  }
});
