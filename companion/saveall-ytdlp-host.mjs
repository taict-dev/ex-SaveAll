#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ALLOWED_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const FORMAT_BY_QUALITY = {
  best: ['-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b', '--merge-output-format', 'mp4'],
  '1080': ['-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b', '--merge-output-format', 'mp4'],
  '720': ['-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b', '--merge-output-format', 'mp4'],
  audio: ['-f', 'ba[ext=m4a]/ba'],
};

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
    const res = await runCommand('yt-dlp', ['--version']);
    return res.code === 0
      ? { ok: true, available: true, version: res.stdout.trim() }
      : { ok: true, available: false, error: 'yt-dlp is not installed or not in PATH.' };
  }
  if (message.action === 'download') {
    if (!isAllowedUrl(message.url)) {
      return { ok: false, error: 'Unsupported URL for local yt-dlp host.' };
    }
    const quality = Object.hasOwn(FORMAT_BY_QUALITY, message.quality) ? message.quality : 'best';
    const outputDir = join(homedir(), 'Downloads', 'SaveAll');
    mkdirSync(outputDir, { recursive: true });
    const args = [
      '--no-playlist',
      '--restrict-filenames',
      ...FORMAT_BY_QUALITY[quality],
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
