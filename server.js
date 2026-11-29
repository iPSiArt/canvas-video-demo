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
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { FlvDemuxer } from './lib/flv.js';
import { ensureTestMedia } from './lib/test-media.js';
import { ffmpegArgs, isUrl, packet, KIND_VIDEO_CONFIG, KIND_VIDEO, KIND_AUDIO } from './lib/transcode.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const SITE = path.join(ROOT, 'site'); // statinė versija (scripts/build-static.mjs), pasiekiama per /static/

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

const srcLabel = isUrl(SRC) ? SRC.replace(/\?.*$/, '') : path.basename(SRC);
// Trukmė persukimui: ffprobe failui ar URL; tiesioginiam srautui ar LOOP – persukimo nėra.
let DURATION_MS = null;
let SEEKABLE = false;
function probeDuration() {
  const args = ['-v', 'error', ...(isUrl(SRC) ? ['-protocol_whitelist', URL_PROTOCOLS] : []),
    '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', SRC];
  const r = spawnSync(process.env.FFPROBE || 'ffprobe', args, { encoding: 'utf8', timeout: 15000 });
  const sec = parseFloat(r.stdout);
  DURATION_MS = Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : null;
  SEEKABLE = DURATION_MS !== null && !LOOP;
}
const transcodeOpts = { fps: FPS, maxWidth: MAX_WIDTH, videoBitrate: VIDEO_BITRATE, loop: LOOP, protocols: URL_PROTOCOLS };

const sessions = new Set();
const ffmpegChildren = new Set(); // visi gyvi ffmpeg procesai (ir nutraukti, bet dar neišėję)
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
    this.sendJson({ type: 'hello', src: srcLabel, maxLeadMs: MAX_LEAD_MS, durationMs: DURATION_MS, seekable: SEEKABLE });
    this.spawnFfmpeg(0);
    // Periodinis patikrinimas: atleisti stabdį, kai klientas pasivijo ar WS buferis ištuštėjo.
    this.timer = setInterval(() => this.throttle(), 100);
  }

  // Vienas ffmpeg procesas = viena „karta“. Persukus paleidžiamas naujas su -ss, o seno proceso
  // išvestis (jau pipe'e esantys duomenys, EOS, klaidos) atmetama pagal kartos numerį.
  spawnFfmpeg(seekMs) {
    const gen = (this.gen = (this.gen ?? 0) + 1);
    const ptsOffset = seekMs; // ffmpeg su -ss išvestį pradeda nuo 0, klientui grąžinam šaltinio laiką
    const ff = spawn(FFMPEG, ffmpegArgs(SRC, { ...transcodeOpts, seekMs }), { stdio: ['ignore', 'pipe', 'pipe'] });
    this.ff = ff;
    ffmpegChildren.add(ff);
    ff.once('exit', () => ffmpegChildren.delete(ff));
    ff.once('error', () => ffmpegChildren.delete(ff));
    this.throttled = false;
    this.log(`ffmpeg pid ${ff.pid}: ${srcLabel}${seekMs ? ` nuo ${(seekMs / 1000).toFixed(2)} s` : ''}`);
    const live = () => gen === this.gen && !this.closed;

    const demux = new FlvDemuxer({
      onHeader: (info) => live() && this.sendJson({ type: 'info', ...info }),
      onVideoConfig: (avcC) => live() && this.sendBin(packet(KIND_VIDEO_CONFIG, 0, 0, avcC)),
      onVideo: (p) => {
        if (!live()) return;
        const pts = p.pts + ptsOffset;
        this.notePts(pts);
        this.sendBin(packet(KIND_VIDEO, p.key ? 1 : 0, pts, p.data));
      },
      onAudio: (p) => {
        if (!live()) return;
        if (!this.audioConfigSent) {
          this.audioConfigSent = true;
          this.sendJson({ type: 'audio-config', format: 's16le', sampleRate: 44100, channels: p.channels });
        }
        const pts = p.pts + ptsOffset;
        this.notePts(pts);
        this.sendBin(packet(KIND_AUDIO, 0, pts, p.data));
      },
      onError: (err) => {
        if (!live()) return;
        this.log(`FLV klaida: ${err.message}`);
        this.sendJson({ type: 'error', message: err.message });
        this.close();
      },
    });

    ff.stdout.on('data', (chunk) => {
      if (!live()) return;
      demux.push(chunk);
      this.throttle();
    });
    ff.stdout.on('end', () => {
      if (live()) {
        this.log('šaltinis baigėsi (EOS)');
        this.sendJson({ type: 'eos' });
      }
    });

    let stderrTail = '';
    ff.stderr.on('data', (d) => {
      if (!live()) return; // nutrauktas procesas tik praneša apie nutrauktą pipe
      stderrTail = (stderrTail + d.toString()).slice(-2000);
      for (const line of d.toString().split('\n')) if (line.trim()) this.log(`ffmpeg: ${line.trim()}`);
    });
    ff.on('error', (err) => {
      this.log(`ffmpeg nepasileido: ${err.message}`);
      if (live()) this.sendJson({ type: 'error', message: `ffmpeg nepasileido: ${err.message}` });
    });
    ff.on('exit', (code, signal) => {
      this.log(`ffmpeg baigė: code=${code} signal=${signal}`);
      if (live() && code !== 0) {
        this.sendJson({ type: 'error', message: `ffmpeg klaida (code ${code}): ${stderrTail.trim().split('\n').pop() || ''}` });
      }
      if (this.ff === ff) this.ff = null;
    });
  }

  killFfmpeg() {
    const ff = this.ff;
    this.ff = null;
    if (!ff) return;
    // Uždarius pipe ffmpeg gauna EPIPE net jei buvo užsiblokavęs; SIGKILL – atsarginis.
    ff.stdout.destroy();
    ff.kill('SIGTERM');
    const t = setTimeout(() => ff.exitCode === null && ff.kill('SIGKILL'), 2000);
    ff.once('exit', () => clearTimeout(t));
  }

  seek(t, seq) {
    if (!SEEKABLE || !Number.isFinite(t)) return;
    // Tikslas pritraukiamas prie išvesties kadrų tinklelio (1000/FPS ms): kitaip fps filtras šaltinio
    // kadrus perdėlioja ir vaizdo PTS nuo turinio atsilieka iki pusės kadro.
    const frameMs = 1000 / FPS;
    const target = Math.round(Math.round(Math.max(0, Math.min(t, DURATION_MS - 250)) / frameMs) * frameMs);
    this.gen++; // seno proceso išvestis nuo šiol ignoruojama
    this.killFfmpeg();
    this.clientClock = null;
    this.firstPts = null;
    this.lastPts = null;
    this.sendJson({ type: 'seeked', seq, t: target }); // klientas iki šios žinutės seno srauto paketus išmeta
    this.spawnFfmpeg(target);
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
    } else if (msg.type === 'seek') {
      this.seek(Number(msg.t), msg.seq);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    sessions.delete(this);
    this.killFfmpeg();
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
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({
      ok: true,
      src: srcLabel,
      ffmpegProcesses: ffmpegChildren.size,
      sessions: [...sessions].map((s) => ({ id: s.id, ffmpegPid: s.ff?.pid ?? null, throttled: s.throttled, leadMs: s.lead() })),
    }));
    return;
  }
  if (url.pathname === '/static') {
    res.writeHead(301, { location: '/static/' }).end();
    return;
  }
  const isStatic = url.pathname.startsWith('/static/');
  const root = isStatic ? SITE : PUBLIC;
  let rel = decodeURIComponent(isStatic ? url.pathname.slice('/static/'.length) : url.pathname).replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) {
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

probeDuration();
server.listen(PORT, HOST, () => {
  console.log(`canvas-video-demo klauso http://${HOST}:${PORT} (šaltinis: ${srcLabel}, ` +
    `trukmė: ${DURATION_MS !== null ? `${(DURATION_MS / 1000).toFixed(1)} s` : 'nežinoma'}, persukimas: ${SEEKABLE ? 'taip' : 'ne'})`);
});
