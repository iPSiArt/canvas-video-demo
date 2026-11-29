// Sugeneruoja testinį failą: testsrc vaizdas (laikmatis šimtosiomis sekundės dalimis)
// + balta juosta viršuje kiekvienos sekundės pradžioje, ir 440 Hz sinusas su
// trumpu 1760 Hz pyptelėjimu (beep_factor=4) kiekvienos sekundės pradžioje.
// Juosta ir pyptelėjimas turi sutapti – taip akimi ir ausimi tikrinama A/V sinchronizacija.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function testMediaArgs(outFile, seconds = 60) {
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-f', 'lavfi', '-i',
    "testsrc=size=1280x720:rate=30:decimals=2," +
      "drawbox=x=0:y=0:w=iw:h=48:color=white:t=fill:enable='lt(mod(t\\,1)\\,0.1)'",
    '-f', 'lavfi', '-i', 'sine=frequency=440:beep_factor=4:sample_rate=48000',
    '-t', String(seconds),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart',
    outFile,
  ];
}

export async function ensureTestMedia(file, { ffmpeg = 'ffmpeg', seconds = 60 } = {}) {
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.mp4`;
  await new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, testMediaArgs(tmp, seconds), { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg baigė su kodu ${code}`))));
  });
  fs.renameSync(tmp, file);
  return true;
}
