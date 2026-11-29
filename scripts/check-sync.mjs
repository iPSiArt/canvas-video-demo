// Srauto lygio A/V sinchronizacijos matavimas su testiniu failu.
// Naudojimas: node scripts/check-sync.mjs [ws URL]   (numatytasis wss://canvas-video-demo.test/stream)
//
// Prisijungia kaip klientas, surenka ~8 s to, ką serveris realiai siunčia, ir išmatuoja:
//   - vaizdas: H.264 paketai -> Annex B failas -> ffmpeg signalstats viršutinėje juostoje -> kadrai su
//     balta juosta (jos pradžia = sekundės pradžia), kadro laikas imamas iš paketo PTS;
//   - garsas: PCM paketai -> Goertzel 1760 Hz (pyptelėjimas) 5 ms langais -> pyptelėjimo pradžia,
//     laikas = pirmo garso paketo PTS + mėginių skaičius.
// Kiekvienai sekundei skaičiuojamas skirtumas garsas - vaizdas. Klientas groja abu pagal tas pačias
// PTS (garsas planuojamas į base + PTS, kadras rodomas, kai girdimas laikas >= PTS), todėl šis skirtumas
// yra ir tai, ką išgirstų/pamatytų žiūrovas, neskaitant išvesties įrenginio vėlavimo įvertinimo paklaidos.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import WebSocket from 'ws';

const URL_ = process.argv[2] || 'wss://canvas-video-demo.test/stream';
const COLLECT_MS = 8000;
const SR = 44100;

const video = []; // { pts, data }
const audio = []; // { pts, data }
let avcC = null;

await new Promise((resolve, reject) => {
  const ws = new WebSocket(URL_);
  ws.on('open', () => ws.send(JSON.stringify({ type: 'clock', t: 1e12 }))); // neriboti srauto
  ws.on('error', reject);
  ws.on('message', (d, isBin) => {
    if (!isBin) return;
    const kind = d[0];
    const pts = d.readDoubleBE(2);
    const data = Buffer.from(d.subarray(10));
    if (kind === 1) avcC = data;
    else if (kind === 2) video.push({ pts, data });
    else if (kind === 3) audio.push({ pts, data });
    const last = Math.min(video.at(-1)?.pts ?? 0, audio.at(-1)?.pts ?? 0);
    if (last >= COLLECT_MS) { ws.close(); resolve(); }
  });
  ws.on('close', resolve);
});
if (!avcC || !video.length || !audio.length) throw new Error('Negauta vaizdo ar garso duomenų');

// --- Vaizdas: AVCC -> Annex B ----------------------------------------------
const SC = Buffer.from([0, 0, 0, 1]);
const parts = [];
let o = 5;
const nSps = avcC[o++] & 0x1f;
for (let i = 0; i < nSps; i++) { const l = avcC.readUInt16BE(o); parts.push(SC, avcC.subarray(o + 2, o + 2 + l)); o += 2 + l; }
const nPps = avcC[o++];
for (let i = 0; i < nPps; i++) { const l = avcC.readUInt16BE(o); parts.push(SC, avcC.subarray(o + 2, o + 2 + l)); o += 2 + l; }
for (const f of video) {
  for (let p = 0; p < f.data.length;) { const l = f.data.readUInt32BE(p); parts.push(SC, f.data.subarray(p + 4, p + 4 + l)); p += 4 + l; }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cvd-sync-'));
const h264 = path.join(tmp, 'v.h264');
fs.writeFileSync(h264, Buffer.concat(parts));
const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'h264', '-i', h264,
  '-vf', 'crop=iw:40:0:4,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8' });
fs.rmSync(tmp, { recursive: true, force: true });
const yavg = [...r.stdout.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
if (yavg.length !== video.length) console.warn(`Įspėjimas: ffmpeg grąžino ${yavg.length} kadrų, paketų ${video.length}`);
const videoOnsets = [];
for (let i = 1; i < Math.min(yavg.length, video.length); i++) {
  if (yavg[i] > 200 && yavg[i - 1] <= 200) videoOnsets.push(video[i].pts);
}
if (yavg[0] > 200) videoOnsets.unshift(video[0].pts);

// --- Garsas: Goertzel 1760 Hz ----------------------------------------------
const pcm = Buffer.concat(audio.map((a) => a.data));
const n = pcm.length / 4; // s16 stereo
const left = new Float32Array(n);
for (let i = 0; i < n; i++) left[i] = pcm.readInt16LE(i * 4) / 32768;
const WIN = Math.round(SR * 0.005);
const coeff = 2 * Math.cos((2 * Math.PI * 1760) / SR);
const power = [];
for (let s = 0; s + WIN <= n; s += WIN) {
  let s1 = 0, s2 = 0;
  for (let i = s; i < s + WIN; i++) { const s0 = left[i] + coeff * s1 - s2; s2 = s1; s1 = s0; }
  power.push(s1 * s1 + s2 * s2 - coeff * s1 * s2);
}
const peak = Math.max(...power);
const audioOnsets = [];
for (let w = 0; w < power.length; w++) {
  const on = power[w] > peak * 0.1;
  const prevOn = w > 0 && power[w - 1] > peak * 0.1;
  if (on && !prevOn) audioOnsets.push(audio[0].pts + (w * WIN * 1000) / SR);
}

// --- Palyginimas ------------------------------------------------------------
console.log(`Surinkta: ${video.length} kadrų (${video[0].pts}–${video.at(-1).pts} ms), ${(n / SR).toFixed(2)} s garso nuo ${audio[0].pts} ms`);
console.log(`Baltos juostos pradžios (ms): ${videoOnsets.map((v) => v.toFixed(0)).join(', ')}`);
console.log(`Pyptelėjimų pradžios (ms):    ${audioOnsets.map((v) => v.toFixed(1)).join(', ')}`);
const pairs = videoOnsets.map((v) => {
  const a = audioOnsets.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), Infinity);
  return { v, a, diff: a - v };
}).filter((p) => Math.abs(p.diff) < 500);
for (const p of pairs) console.log(`  sekundė ${(p.v / 1000).toFixed(0)}: garsas - vaizdas = ${p.diff.toFixed(1)} ms`);
const worst = Math.max(...pairs.map((p) => Math.abs(p.diff)));
const ok = pairs.length >= 5 && worst <= 20;
console.log(`${ok ? 'OK  ' : 'FAIL'} ${pairs.length} porų, didžiausias |skirtumas| ${worst.toFixed(1)} ms (riba 20 ms; 1 kadras = 33 ms)`);
process.exit(ok ? 0 : 1);
