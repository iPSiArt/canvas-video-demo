// Canvas video demo serveris.
//
// HTTP: statiniai failai iš public/ ir /healthz.
// WebSocket /stream: kiekvienam prisijungimui paleidžiamas atskiras ffmpeg,
// kuris transkoduoja šaltinį į H.264 (baseline, be B kadrų) + PCM s16le FLV konteineryje.
// Serveris FLV išskaido į paketus su laiko žymėmis ir siunčia juos klientui dvejetainiais
// WebSocket pranešimais. Srautas ribojamas pagal kliento grojimo laikrodį: serveris laikosi
// ne daugiau kaip MAX_LEAD_MS priekyje, todėl pauzė kliente natūraliai sustabdo ir ffmpeg.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { FlvDemuxer } from './lib/flv.js';
import { ensureTestMedia } from './lib/test-media.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');

const PORT = Number(process.env.PORT || 8090);
const HOST = process.env.HOST || '127.0.0.1';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const DEFAULT_SRC = path.join(ROOT, 'media', 'test.mp4');
const SRC = process.argv[2] || process.env.SRC || DEFAULT_SRC;
const LOOP = process.env.LOOP === '1';
const FPS = Number(process.env.FPS || 30);
const MAX_WIDTH = Number(process.env.MAX_WIDTH || 1280);
const VIDEO_BITRATE = process.env.VIDEO_BITRATE || '2500k';
const MAX_LEAD_MS = Number(process.env.MAX_LEAD_MS || 1500);
const MAX_WS_BUFFER = 4 * 1024 * 1024;
// URL šaltiniams leidžiami tik tinklo protokolai (be file:, concat:, data: ir pan.).
const URL_PROTOCOLS = process.env.FFMPEG_PROTOCOLS || 'http,https,tcp,tls,crypto,rtmp,rtmps,rtsp,rtp,udp';

const KIND_VIDEO_CONFIG = 1;
const KIND_VIDEO = 2;
const KIND_AUDIO = 3;

const isUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);
const srcLabel = isUrl(SRC) ? SRC.replace(/\?.*$/, '') : path.basename(SRC);

function ffmpegArgs(src) {
  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin'];
  if (isUrl(src)) args.push('-protocol_whitelist', URL_PROTOCOLS);
  else if (LOOP) args.push('-stream_loop', '-1');
  args.push('-i', src);
  args.push(
    '-map', '0:v:0?', '-map', '0:a:0?',
    // Vaizdas: kvadratiniai pikseliai, ne platesnis nei MAX_WIDTH, pastovus FPS.
    '-vf', `scale=w='trunc(min(${MAX_WIDTH}\\,iw)/2)*2':h=-2,setsar=1,fps=${FPS},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-profile:v', 'baseline', '-bf', '0', '-g', String(FPS * 2), '-sc_threshold', '0',
    '-b:v', VIDEO_BITRATE, '-maxrate', VIDEO_BITRATE, '-bufsize', String(parseInt(VIDEO_BITRATE, 10) * 2) + 'k',
    // Garsas: PCM s16le 44,1 kHz stereo (FLV PCM leidžia tik 44,1/22,05/11,025 kHz).
    // aresample=async=1 užpildo tarpus ir laiko garsą prie laiko žymių.
    '-af', 'aresample=async=1', '-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2',
    '-f', 'flv', '-flvflags', 'no_duration_filesize', 'pipe:1',
  );
  return args;
}

function packet(kind, flags, pts, payload) {
  const head = Buffer.allocUnsafe(10);
  head[0] = kind;
  head[1] = flags;
  head.writeDoubleBE(pts, 2);
  return Buffer.concat([head, payload]);
}

const sessions = new Set();
let nextId = 1;

class Session {
  constructor(ws) {
    this.id = nextId++;
    this.ws = ws;
    this.clientClock = null; // ms; null kol klientas dar negroja
    this.firstPts = null;
    this.lastPts = null;
    this.throttled = false;
    this.closed = false;
    this.bytesOut = 0;
    this.log('prisijungė');
  }

  log(msg) {
    console.log(`[#${this.id}] ${msg}`);
  }

  sendJson(obj) {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(obj));
  }

  sendBin(buf) {
    if (this.ws.readyState !== this.ws.OPEN) return;
    this.bytesOut += buf.length;
    this.ws.send(buf);
  }

  notePts(pts) {
    if (this.firstPts === null) this.firstPts = pts;
    if (this.lastPts === null || pts > this.lastPts) this.lastPts = pts;
  }

  start() {
    const args = ffmpegArgs(SRC);
    this.ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.log(`ffmpeg pid ${this.ff.pid}: ${srcLabel}`);
    this.sendJson({ type: 'hello', src: srcLabel, maxLeadMs: MAX_LEAD_MS });

    const demux = new FlvDemuxer({
      onHeader: (info) => this.sendJson({ type: 'info', ...info }),
      onVideoConfig: (avcC) => this.sendBin(packet(KIND_VIDEO_CONFIG, 0, 0, avcC)),
      onVideo: (p) => {
        this.notePts(p.pts);
        this.sendBin(packet(KIND_VIDEO, p.key ? 1 : 0, p.pts, p.data));
      },
      onAudio: (p) => {
        if (!this.audioConfigSent) {
          this.audioConfigSent = true;
          this.sendJson({ type: 'audio-config', format: 's16le', sampleRate: 44100, channels: p.channels });
        }
        this.notePts(p.pts);
        this.sendBin(packet(KIND_AUDIO, 0, p.pts, p.data));
      },
      onError: (err) => {
        this.log(`FLV klaida: ${err.message}`);
        this.sendJson({ type: 'error', message: err.message });
        this.close();
      },
    });

    this.ff.stdout.on('data', (chunk) => {
      demux.push(chunk);
      this.throttle();
    });
    this.ff.stdout.on('end', () => {
      if (!this.closed) {
        this.log('šaltinis baigėsi (EOS)');
        this.sendJson({ type: 'eos' });
      }
    });

    let stderrTail = '';
    this.ff.stderr.on('data', (d) => {
      if (this.closed) return; // po uždarymo ffmpeg tik praneša apie nutrauktą pipe
      stderrTail = (stderrTail + d.toString()).slice(-2000);
      for (const line of d.toString().split('\n')) if (line.trim()) this.log(`ffmpeg: ${line.trim()}`);
    });
    this.ff.on('error', (err) => {
      this.log(`ffmpeg nepasileido: ${err.message}`);
      this.sendJson({ type: 'error', message: `ffmpeg nepasileido: ${err.message}` });
    });
    this.ff.on('exit', (code, signal) => {
      this.log(`ffmpeg baigė: code=${code} signal=${signal}`);
      if (!this.closed && code !== 0) {
        this.sendJson({ type: 'error', message: `ffmpeg klaida (code ${code}): ${stderrTail.trim().split('\n').pop() || ''}` });
      }
      this.ff = null;
    });

    // Periodinis patikrinimas: atleisti stabdį, kai klientas pasivijo ar WS buferis ištuštėjo.
    this.timer = setInterval(() => this.throttle(), 100);
  }

  lead() {
    if (this.lastPts === null) return 0;
    const ref = this.clientClock ?? this.firstPts;
    return this.lastPts - ref;
  }

  throttle() {
    if (!this.ff || this.closed) return;
    const over = this.lead() > MAX_LEAD_MS || this.ws.bufferedAmount > MAX_WS_BUFFER;
    if (over && !this.throttled) {
      this.ff.stdout.pause(); // pipe užsipildo -> ffmpeg užsiblokuoja rašydamas
      this.throttled = true;
    } else if (!over && this.throttled) {
      this.ff.stdout.resume();
      this.throttled = false;
    }
  }

  onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type === 'clock') {
      this.clientClock = typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : null;
      this.throttle();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    sessions.delete(this);
    const ff = this.ff;
    if (ff) {
      // Uždarius pipe ffmpeg gauna EPIPE net jei buvo užsiblokavęs; SIGKILL – atsarginis.
      ff.stdout.destroy();
      ff.kill('SIGTERM');
      const t = setTimeout(() => ff.exitCode === null && ff.kill('SIGKILL'), 2000);
      ff.once('exit', () => clearTimeout(t));
    }
    if (this.ws.readyState === this.ws.OPEN) this.ws.close();
    this.log(`uždaryta, išsiųsta ${(this.bytesOut / 1e6).toFixed(1)} MB`);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({
      ok: true,
      src: srcLabel,
      sessions: [...sessions].map((s) => ({ id: s.id, ffmpegPid: s.ff?.pid ?? null, throttled: s.throttled, leadMs: s.lead() })),
    }));
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Nerasta');
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/stream', maxPayload: 64 * 1024, perMessageDeflate: false });
wss.on('connection', (ws) => {
  const s = new Session(ws);
  sessions.add(s);
  ws.on('message', (m) => s.onMessage(m));
  ws.on('close', () => s.close());
  ws.on('error', () => s.close());
  s.start();
});

function shutdown() {
  console.log('Stabdoma...');
  for (const s of sessions) s.close();
  server.close();
  setTimeout(() => process.exit(0), 300).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (SRC === DEFAULT_SRC) {
  if (await ensureTestMedia(DEFAULT_SRC, { ffmpeg: FFMPEG })) console.log(`Sugeneruotas testinis failas ${DEFAULT_SRC}`);
} else if (!isUrl(SRC) && !fs.existsSync(SRC)) {
  console.error(`Šaltinis nerastas: ${SRC}`);
  process.exit(1);
}

server.listen(PORT, HOST, () => {
  console.log(`canvas-video-demo klauso http://${HOST}:${PORT} (šaltinis: ${srcLabel})`);
});
