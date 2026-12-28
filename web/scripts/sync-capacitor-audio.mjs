import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');

const AUDIO_FILES = [
  { src: 'adzan-short.wav', dest: 'adzan_short.wav', label: 'Adzan Biasa (11s)' },
  { src: 'adzan-subuh.wav', dest: 'adzan_subuh.wav', label: 'Adzan Subuh (16s)' },
];

function findDataChunkSize(buf) {
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') return size;
    offset += 8 + size + (size % 2);
  }
  return 0;
}

function assertValidShortWav(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File audio tidak ditemukan: ${filePath} (${label})`);
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Header WAV tidak valid: ${filePath}`);
  }
  const byteRate = buf.readUInt32LE(28);
  const dataSize = findDataChunkSize(buf);
  const durationSec = byteRate > 0 ? dataSize / byteRate : 0;
  if (durationSec <= 0 || durationSec > 30) {
    throw new Error(`Durasi audio ${label} (${durationSec.toFixed(1)}s) tidak valid atau melebihi 30 detik!`);
  }
  return { sizeKB: Math.round(buf.length / 1024), durationSec: Number(durationSec.toFixed(1)) };
}

function copyInto(targetDir, srcPath, destName) {
  fs.mkdirSync(targetDir, { recursive: true });
  const target = path.join(targetDir, destName);
  fs.copyFileSync(srcPath, target);
  return target;
}

const targets = [
  { dir: path.join(webRoot, 'native-assets', 'android', 'res', 'raw'), label: 'native-assets Android' },
  { dir: path.join(webRoot, 'native-assets', 'ios', 'sounds'), label: 'native-assets iOS' },
];

const androidMainDir = path.join(webRoot, 'android', 'app', 'src', 'main');
if (fs.existsSync(androidMainDir)) {
  targets.push({ dir: path.join(androidMainDir, 'res', 'raw'), label: 'Capacitor Android res/raw' });
}

const iosAppDir = path.join(webRoot, 'ios', 'App', 'App');
if (fs.existsSync(iosAppDir)) {
  targets.push({ dir: iosAppDir, label: 'Capacitor iOS App bundle' });
}

for (const item of AUDIO_FILES) {
  const srcPath = path.join(webRoot, 'public', 'audio', item.src);
  const info = assertValidShortWav(srcPath, item.label);
  for (const t of targets) {
    copyInto(t.dir, srcPath, item.dest);
  }
  console.log(`✓ ${item.label}: ${item.dest} (${info.durationSec}s, ${info.sizeKB} KB) -> ${targets.length} target`);
}
console.log('Selesai menyinkronkan audio adzan native untuk Capacitor.');
