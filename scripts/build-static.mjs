// Statinė versija be serverio: sugeneruoja testinį turinį (testsrc + sine), perkoduoja jį tais pačiais
// ffmpeg argumentais kaip serveris ir įrašo tuos pačius dvejetainius paketus į failus site/media/.
// Grotuvas (public/app.js) nukopijuojamas nepakeistas; index.html gauna <body data-source="static">.
//
// Naudojimas: node scripts/build-static.mjs           – tik grotuvo failai (media lieka nepakeista)
//             node scripts/build-static.mjs --media   – papildomai iš naujo sugeneruoja media (reikia ffmpeg)
// Media keičiama tik kai reikia: kiekvienas perkodavimas į viešą Git istoriją prideda ~4 MB.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureTestMedia } from '../lib/test-media.js';
import { ffmpegArgs, packet, KIND_VIDEO_CONFIG, KIND_VIDEO, KIND_AUDIO } from '../lib/transcode.js';
import { FlvDemuxer } from '../lib/flv.js';
import { COPIED_FILES, renderStaticIndex } from '../lib/static-site.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const SITE = path.join(ROOT, 'site');
const MEDIA = path.join(SITE, 'media');
const SECONDS = 30;
const CHANNELS = 1; // testinis sinusas mono – perpus mažesnis PCM failas
const SAMPLE_RATE = 22050; // FLV PCM leidžia 44100/22050/11025; 1760 Hz pyptelėjimui pakanka
const VIDEO_BITRATE = '800k'; // telefono ryšiui

const regenerateMedia = process.argv.includes('--media') || !fs.existsSync(path.join(MEDIA, 'manifest.json'));
if (regenerateMedia) await buildMedia();
fs.mkdirSync(SITE, { recursive: true });
for (const f of COPIED_FILES) fs.copyFileSync(path.join(PUBLIC, f), path.join(SITE, f));
fs.writeFileSync(path.join(SITE, 'index.html'), renderStaticIndex(fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')));
fs.writeFileSync(path.join(SITE, '.nojekyll'), '');
// Nebenaudojami grotuvo failai iš ankstesnių versijų.
for (const f of fs.readdirSync(SITE)) {
  if (f.endsWith('.js') && !COPIED_FILES.includes(f)) fs.rmSync(path.join(SITE, f));
}
const kb = (f) => (fs.statSync(path.join(MEDIA, f)).size / 1024).toFixed(0);
console.log(`site/ paruoštas (${regenerateMedia ? 'media sugeneruota iš naujo' : 'media nepakeista'}): ` +
  `video.bin ${kb('video.bin')} KB, audio.bin ${kb('audio.bin')} KB; grotuvas: ${COPIED_FILES.join(', ')}`);

async function buildMedia() {
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cvd-static-'));
const src = path.join(tmp, 'test.mp4');
await ensureTestMedia(src, { seconds: SECONDS });

const record = (buf) => {
  const len = Buffer.allocUnsafe(4);
  len.writeUInt32BE(buf.length);
  return Buffer.concat([len, buf]);
};
const video = [];
const audio = [];
let info = null;
let audioCfg = null;
let lastPts = 0;

await new Promise((resolve, reject) => {
  const demux = new FlvDemuxer({
    onHeader: (h) => { info = h; },
    onVideoConfig: (avcC) => video.push(record(packet(KIND_VIDEO_CONFIG, 0, 0, avcC))),
    onVideo: (p) => { lastPts = Math.max(lastPts, p.pts); video.push(record(packet(KIND_VIDEO, p.key ? 1 : 0, p.pts, p.data))); },
    onAudio: (p) => {
      audioCfg ??= { format: 's16le', sampleRate: SAMPLE_RATE, channels: p.channels };
      lastPts = Math.max(lastPts, p.pts);
      audio.push(record(packet(KIND_AUDIO, 0, p.pts, p.data)));
    },
    onError: reject,
  });
  const ff = spawn('ffmpeg', ffmpegArgs(src, { channels: CHANNELS, sampleRate: SAMPLE_RATE, videoBitrate: VIDEO_BITRATE }), { stdio: ['ignore', 'pipe', 'inherit'] });
  ff.stdout.on('data', (c) => demux.push(c));
  ff.on('error', reject);
  ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg baigė su kodu ${code}`))));
});
fs.rmSync(tmp, { recursive: true, force: true });

fs.rmSync(MEDIA, { recursive: true, force: true });
fs.mkdirSync(MEDIA, { recursive: true });
fs.writeFileSync(path.join(MEDIA, 'video.bin'), Buffer.concat(video));
fs.writeFileSync(path.join(MEDIA, 'audio.bin'), Buffer.concat(audio));
const manifest = {
  format: 'canvas-video-demo packets v1',
  src: `testsrc + sine, ${SECONDS} s (statiniai failai)`,
  hasVideo: info.hasVideo,
  hasAudio: info.hasAudio,
  startPts: 0,
  durationMs: lastPts,
  audio: audioCfg,
  files: ['video.bin', 'audio.bin'],
};
fs.writeFileSync(path.join(MEDIA, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}
