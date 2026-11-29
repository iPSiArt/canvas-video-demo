// Canvas video klientas.
//
// Transportas: WebSocket iš Node/ffmpeg serverio arba statiniai paketų failai (<body data-source="static">,
// žr. static-source.js). Abu duoda tuos pačius dvejetainius paketus su laiko žymėmis ->
//   vaizdas: EncodedVideoChunk -> WebCodecs VideoDecoder -> VideoFrame -> canvas 2D drawImage
//   garsas:  PCM s16le -> AudioBuffer -> AudioBufferSourceNode, suplanuotas AudioContext laiko ašyje
//
// Pagrindinis laikrodis – AudioContext. Medijos laikas T groja konteksto laiku `base + T`.
// Garso paketai planuojami į tą ašį, o vaizdo kadras piešiamas, kai jo PTS <= girdimas laikas.
// Pauzė = audioCtx.suspend(): sustoja ir garsas, ir laikrodis, todėl sustoja ir vaizdas.

import { StaticSource } from './static-source.js';

const SOURCE = document.body.dataset.source === 'static' ? 'static' : 'ws';
const KIND_VIDEO_CONFIG = 1;
const KIND_VIDEO = 2;
const KIND_AUDIO = 3;

const START_DELAY_S = 0.1;      // kiek po paleidimo prasideda grojimas
const PREBUFFER_MS = 300;       // kiek garso sukaupti prieš startą
const REBUFFER_LOW_S = 0.03;    // garso rezervas, kuriam nukritus – perbuferizavimas
const REBUFFER_HIGH_S = 0.3;    // rezervas, kurį pasiekus tęsiama
const AUDIO_RESYNC_S = 0.04;    // laiko žymės ir nuoseklaus planavimo neatitikimas, nuo kurio persiderinama
const MAX_DECODE_QUEUE = 3;     // kiek paketų laikyti dekoderio eilėje
const MAX_FRAME_QUEUE = 8;      // kiek dekoduotų VideoFrame laikyti (aparatinis dekoderis turi ribotą kadrų fondą)

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const g2d = canvas.getContext('2d', { alpha: false });
const btnPlay = $('play');
const btnRestart = $('restart');
const overlay = $('overlay');
const errorBox = $('error');
const meterBar = $('meter-bar');
const volume = $('volume');

// Viešai matomi skaitikliai – juos skaito ir scripts/verify.mjs.
const stats = (window.__demo = {
  state: 'idle',
  src: '',
  codec: '',
  resolution: '',
  clockMs: null,
  clockSource: '',
  audioAheadMs: 0,
  decoded: 0,
  drawn: 0,
  dropped: 0,
  dropLog: [],
  skippedBeforeKey: 0,
  skippedCatchUp: 0,
  decoderResets: 0,
  wakeLock: false,
  decodeQueue: 0,
  frameQueue: 0,
  encodedQueue: 0,
  avDriftMs: null,
  avDriftAvgMs: null,
  audioPackets: 0,
  audioDropped: 0,
  audioResyncs: 0,
  audioRms: 0,
  rebuffers: 0,
  bytes: 0,
  kbps: 0,
  lastPts: null,
  error: '',
});

let audioCtx = null;
let gainNode = null;
let analyser = null;
let S = null; // dabartinė sesija

function showError(msg) {
  stats.error = msg;
  stats.state = 'klaida';
  errorBox.textContent = msg;
  errorBox.hidden = false;
  overlay.textContent = 'Klaida';
  overlay.hidden = false;
  console.error('[demo]', msg);
}

const SUPPORTED_BROWSERS = 'Veikia: Chrome ir Edge 94+, Safari 16.4+ (ir iPhone / iPad su iOS 16.4+), ' +
  'Firefox 130+ kompiuteryje. Firefox Android WebCodecs kol kas nepalaiko – telefone naudokite Chrome arba Safari.';

// Aiškus pranešimas vietoje grotuvo, kai naršyklė negali dekoduoti vaizdo.
function showUnsupported(reason) {
  stats.state = 'nepalaikoma';
  stats.error = reason;
  btnPlay.disabled = true;
  btnRestart.disabled = true;
  overlay.textContent = 'Ši naršyklė negali rodyti šio demo';
  overlay.hidden = false;
  const box = $('unsupported');
  $('unsupported-reason').textContent = reason;
  $('unsupported-browsers').textContent = SUPPORTED_BROWSERS;
  box.hidden = false;
  console.warn('[demo] nepalaikoma:', reason);
}

function checkSupport() {
  if (!window.isSecureContext) {
    showUnsupported('Puslapis atidarytas ne saugiu adresu (reikia https:// arba localhost), todėl WebCodecs neprieinamas.');
    return false;
  }
  if (!('VideoDecoder' in window) || !('EncodedVideoChunk' in window)) {
    showUnsupported('Jūsų naršyklė nepalaiko WebCodecs (VideoDecoder), todėl negali dekoduoti vaizdo be <video> elemento.');
    return false;
  }
  return true;
}

// Papildomai: ar dekoderis priima būtent mūsų H.264 profilį.
async function checkCodec() {
  if (!checkSupport()) return;
  try {
    const r = await VideoDecoder.isConfigSupported({ codec: 'avc1.42c01f' });
    if (!r.supported) showUnsupported('Jūsų naršyklės WebCodecs nepalaiko H.264 (avc1.42c01f) dekodavimo.');
  } catch (e) {
    showUnsupported(`WebCodecs patikra nepavyko: ${e.message}`);
  }
}

function ensureAudio() {
  if (audioCtx) return;
  try {
    audioCtx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
  } catch {
    audioCtx = new AudioContext({ latencyHint: 'interactive' });
  }
  // Safari / iOS 16.4+: „playback“ kategorija, kad garsas grotų kaip media (tylusis jungiklis gali
  // kitaip nutildyti Web Audio). Kitos naršyklės šios API neturi.
  if (navigator.audioSession) {
    try { navigator.audioSession.type = 'playback'; } catch {}
  }
  // Sistema gali pati sustabdyti kontekstą (iOS – programėlės perjungimas, ekrano užrakinimas) ir vėliau
  // pati jį paleisti. UI seka abi kryptis: sustabdžius rodoma pauzė (kitas paspaudimas tęsia), sistemai
  // paleidus – vėl „groja“. Mūsų pačių suspend() (pauzė, perbuferizavimas) čia ignoruojamas.
  audioCtx.addEventListener('statechange', () => {
    if (!S || S.base === null || S.buffering || S.ended) return;
    if (audioCtx.state !== 'running' && !S.userPaused) {
      S.userPaused = true;
      S.systemPaused = true;
      stats.state = 'pauzė';
      updatePlayButton();
    } else if (audioCtx.state === 'running' && S.systemPaused) {
      S.userPaused = false;
      S.systemPaused = false;
      stats.state = 'groja';
      updatePlayButton();
    }
  });
  gainNode = audioCtx.createGain();
  gainNode.gain.value = Number(volume.value);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  gainNode.connect(analyser);
  analyser.connect(audioCtx.destination);
}

// Kontekstų laikas, kuris šią akimirką girdimas (atsižvelgiant į išvesties vėlavimą).
let lastAudible = 0;
function audibleCtxTime() {
  let t;
  const o = audioCtx.getOutputTimestamp?.();
  if (o && o.contextTime > 0 && o.performanceTime > 0) {
    t = o.contextTime;
    if (audioCtx.state === 'running') t += Math.max(0, (performance.now() - o.performanceTime) / 1000);
    t = Math.min(t, audioCtx.currentTime);
    stats.clockSource = 'getOutputTimestamp';
  } else {
    t = audioCtx.currentTime - (audioCtx.outputLatency || 0) - (audioCtx.baseLatency || 0);
    stats.clockSource = 'currentTime - latency';
  }
  // Laikrodis neturi eiti atgal dėl matavimo triukšmo.
  if (t < lastAudible) t = lastAudible;
  lastAudible = t;
  return t;
}

function mediaNowMs() {
  if (!S || S.base === null) return null;
  return (audibleCtxTime() - S.base) * 1000;
}

function newSession() {
  return {
    transport: null,
    info: null,
    audioCfg: null,
    eos: false,
    ended: false,
    decoder: null,
    configuring: false,
    flushed: false,
    gotKey: false,
    decoderConfig: null,
    recoveries: 0,
    gop: [],
    inflight: 0, // išsiųsta į dekoderį, bet kadras dar negautas
    lastOutTs: -Infinity,
    encoded: [],
    frames: [],
    current: null,
    pendingAudio: [],
    sources: new Set(),
    base: null,
    audioNextTime: null,
    lastVideoTs: null,
    userPaused: false,
    buffering: false,
    driftSamples: [],
    clockTimer: null,
  };
}

function start() {
  if (!checkSupport()) return;
  ensureAudio();
  audioCtx.resume(); // vartotojo paspaudimas leidžia paleisti AudioContext (autoplay politika)
  lastAudible = 0;
  S = newSession();
  const sess = S;
  Object.assign(stats, {
    state: 'jungiamasi', decoded: 0, drawn: 0, dropped: 0, dropLog: [], skippedBeforeKey: 0, audioPackets: 0,
    audioDropped: 0, audioResyncs: 0, rebuffers: 0, bytes: 0, kbps: 0, avDriftMs: null, avDriftAvgMs: null,
    clockMs: null, lastPts: null, error: '', skippedCatchUp: 0, decoderResets: 0,
  });
  errorBox.hidden = true;
  overlay.textContent = 'Jungiamasi…';
  overlay.hidden = false;

  sess.transport = SOURCE === 'static' ? openStatic(sess) : openWebSocket(sess);
  // Grojimo laikrodį siunčiam šaltiniui – jis pagal tai riboja, kiek duomenų siųsti į priekį.
  sess.clockTimer = setInterval(() => sess.transport.send({ type: 'clock', t: mediaNowMs() }), 200);

  btnRestart.disabled = false;
  updatePlayButton();
}

function openWebSocket(sess) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/stream`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = (ev) => {
    if (sess !== S) return;
    if (typeof ev.data === 'string') onControl(JSON.parse(ev.data));
    else onPacket(ev.data);
  };
  ws.onclose = () => {
    if (sess === S && !sess.eos && stats.state !== 'klaida') showError('WebSocket ryšys nutrūko.');
  };
  return {
    send: (msg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg)),
    close: () => ws.close(),
  };
}

function openStatic(sess) {
  return new StaticSource(new URL('media/', document.baseURI).href, {
    onControl: (msg) => sess === S && onControl(msg),
    onPacket: (buf) => sess === S && onPacket(buf),
    onError: (msg) => sess === S && showError(msg),
  });
}

function stopSession() {
  if (!S) return;
  const sess = S;
  S = null;
  clearInterval(sess.clockTimer);
  try { sess.transport?.close(); } catch {}
  for (const src of sess.sources) {
    try { src.stop(); } catch {}
  }
  sess.frames.forEach((f) => f.close());
  sess.current?.close();
  if (sess.decoder && sess.decoder.state !== 'closed') sess.decoder.close();
}

function onControl(msg) {
  switch (msg.type) {
    case 'hello':
      stats.src = msg.src;
      break;
    case 'info':
      S.info = msg;
      if (!msg.hasVideo) overlay.textContent = 'Šaltinyje nėra vaizdo – groja tik garsas';
      break;
    case 'audio-config':
      S.audioCfg = msg;
      break;
    case 'eos':
      S.eos = true;
      pump();
      break;
    case 'error':
      showError(msg.message);
      break;
  }
}

function onPacket(buf) {
  stats.bytes += buf.byteLength;
  const dv = new DataView(buf);
  const kind = dv.getUint8(0);
  const flags = dv.getUint8(1);
  const pts = dv.getFloat64(2);
  const payload = new Uint8Array(buf, 10);

  if (kind === KIND_VIDEO_CONFIG) {
    configureVideo(payload.slice());
  } else if (kind === KIND_VIDEO) {
    S.encoded.push({ key: (flags & 1) === 1, ts: pts, data: payload });
    if (S.lastVideoTs === null || pts > S.lastVideoTs) S.lastVideoTs = pts;
    stats.lastPts = pts;
    pump();
  } else if (kind === KIND_AUDIO) {
    onAudio(pts, payload);
  }
}

// --- Vaizdas ---------------------------------------------------------------

async function configureVideo(avcC) {
  const sess = S;
  // avc1.PPCCLL iš AVCDecoderConfigurationRecord: profile, compatibility, level.
  const codec = 'avc1.' + [1, 2, 3].map((i) => avcC[i].toString(16).padStart(2, '0')).join('');
  const config = { codec, description: avcC, optimizeForLatency: true };
  stats.codec = codec;
  sess.configuring = true;
  try {
    const support = await VideoDecoder.isConfigSupported(config);
    if (!support.supported) throw new Error(`Naršyklė nepalaiko ${codec} dekodavimo per WebCodecs`);
    if (sess !== S) return;
    sess.decoderConfig = config;
    if (!sess.decoder || sess.decoder.state === 'closed') createDecoder(sess);
    else sess.decoder.configure(config);
  } catch (e) {
    showError(e.message);
  } finally {
    sess.configuring = false;
  }
  pump();
}

function createDecoder(sess) {
  const dec = new VideoDecoder({
    output: (frame) => onFrame(sess, frame),
    error: (e) => {
      if (sess !== S) return;
      // Naršyklė gali atlaisvinti neaktyvų ar paslėptos kortelės dekoderį (WebCodecs „codec reclamation“,
      // QuotaExceededError). Tada sukuriam naują ir paduodam GOP nuo paskutinio raktinio kadro.
      if (sess.recoveries < 5) recoverDecoder(sess, e);
      else showError(`VideoDecoder: ${e.message}`);
    },
  });
  dec.addEventListener('dequeue', () => sess === S && pump());
  dec.configure(sess.decoderConfig);
  sess.decoder = dec;
  sess.inflight = 0;
}

function recoverDecoder(sess, e) {
  sess.recoveries++;
  stats.decoderResets++;
  console.warn('[demo] VideoDecoder atkuriamas:', e.name, e.message);
  sess.encoded = sess.gop.concat(sess.encoded);
  sess.gop = [];
  sess.gotKey = false;
  sess.flushed = false;
  createDecoder(sess);
  pump();
}

function pump() {
  const sess = S;
  const dec = sess?.decoder;
  if (!dec || dec.state !== 'configured') return;
  // Pasivijimas: jei koduotoje eilėje yra raktinis kadras, kurio laikas jau atėjo (pvz. grįžus į
  // paslėptą kortelę, kur rAF nebuvo kviečiamas), visa, kas prieš jį, praleidžiama.
  const nowMs = mediaNowMs();
  if (nowMs !== null) {
    for (let i = sess.encoded.length - 1; i > 0; i--) {
      if (sess.encoded[i].key && sess.encoded[i].ts <= nowMs) {
        stats.skippedCatchUp += i;
        sess.encoded.splice(0, i);
        break;
      }
    }
  }
  // Ribojame ir dar neišvestus kadrus: kai kurios naršyklės (WebKit) decodeQueueSize nuleidžia iki 0
  // anksčiau, nei kadras ateina į output, ir be šio skaitiklio kadrų eilė išauga virš ribos.
  while (sess.encoded.length && dec.decodeQueueSize < MAX_DECODE_QUEUE && sess.frames.length + sess.inflight < MAX_FRAME_QUEUE) {
    const c = sess.encoded.shift();
    if (!sess.gotKey) {
      if (!c.key) { stats.skippedBeforeKey++; continue; }
      sess.gotKey = true;
    }
    // GOP buferis: paketai nuo paskutinio raktinio kadro, kad atkūrus dekoderį būtų galima tęsti be tarpo.
    if (c.key) sess.gop = [c];
    else sess.gop.push(c);
    sess.inflight++;
    dec.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: Math.round(c.ts * 1000), data: c.data }));
  }
  if (sess.eos && !sess.encoded.length && !sess.flushed) {
    sess.flushed = true;
    dec.flush().then(() => { sess.inflight = 0; }, () => {});
  }
}

function onFrame(sess, frame) {
  if (sess !== S) { frame.close(); return; }
  sess.inflight = Math.max(0, sess.inflight - 1);
  // Po dekoderio atkūrimo GOP perdekoduojamas – jau turėtus kadrus išmetam.
  if (frame.timestamp <= sess.lastOutTs) { frame.close(); return; }
  sess.lastOutTs = frame.timestamp;
  stats.decoded++;
  if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
    canvas.width = frame.displayWidth;
    canvas.height = frame.displayHeight;
  }
  stats.resolution = `${frame.displayWidth}×${frame.displayHeight}`;
  sess.frames.push(frame);
  if (!sess.poster && sess.base === null) {
    sess.poster = true; // pirmas kadras kaip viršelis, kol kaupiamas buferis
    g2d.drawImage(frame, 0, 0, canvas.width, canvas.height);
  }
}

// --- Garsas ----------------------------------------------------------------

function onAudio(pts, payload) {
  const cfg = S.audioCfg || { channels: 2, sampleRate: 44100 };
  // payload prasideda nuo 10 baito (lyginis poslinkis), todėl Int16Array vaizdas leistinas.
  const pcm = new Int16Array(payload.buffer, payload.byteOffset, payload.byteLength >> 1);
  const frames = Math.floor(pcm.length / cfg.channels);
  if (!frames) return;
  const ab = audioCtx.createBuffer(cfg.channels, frames, cfg.sampleRate);
  for (let ch = 0; ch < cfg.channels; ch++) {
    const out = ab.getChannelData(ch);
    for (let i = 0, j = ch; i < frames; i++, j += cfg.channels) out[i] = pcm[j] / 32768;
  }
  stats.audioPackets++;
  stats.lastPts = pts;
  if (S.base === null) S.pendingAudio.push({ pts, ab });
  else scheduleAudio(pts, ab);
}

// Garsas planuojamas nuosekliai (pagal mėginių skaičių), o laiko žymė naudojama tik
// pradžios inkarui ir nutrūkimams aptikti: FLV laikas milisekundinis, todėl planuojant
// kiekvieną paketą pagal jo žymę atsirastų spragos ir spragsėjimas.
function scheduleAudio(pts, ab) {
  const expected = S.base + pts / 1000;
  let when = S.audioNextTime;
  if (when === null || Math.abs(expected - when) > AUDIO_RESYNC_S) {
    if (when !== null) stats.audioResyncs++;
    when = expected;
  }
  const end = when + ab.duration;
  S.audioNextTime = end;
  const now = audioCtx.currentTime;
  if (end <= now + 0.005) { stats.audioDropped++; return; } // per vėlu – išmetam, kad neišsiderintų su vaizdu
  const offset = when < now ? now - when : 0;
  const src = audioCtx.createBufferSource();
  src.buffer = ab;
  src.connect(gainNode);
  src.start(when + offset, offset);
  const sess = S;
  sess.sources.add(src);
  src.onended = () => sess.sources.delete(src);
}

// --- Grojimo ciklas --------------------------------------------------------

function maybeStart() {
  if (!S || S.base !== null || !S.info || S.userPaused) return;
  const hasAudio = S.info.hasAudio;
  const hasVideo = S.info.hasVideo;
  const audioMs = S.pendingAudio.reduce((a, p) => a + p.ab.duration * 1000, 0);
  const videoReady = !hasVideo || S.frames.length > 0;
  const audioReady = !hasAudio || audioMs >= PREBUFFER_MS || S.eos;
  if (!videoReady || !audioReady) return;

  const starts = [];
  if (S.frames.length) starts.push(S.frames[0].timestamp / 1000);
  if (S.pendingAudio.length) starts.push(S.pendingAudio[0].pts);
  const t0 = starts.length ? Math.min(...starts) : 0;
  S.base = audioCtx.currentTime + START_DELAY_S - t0 / 1000;
  for (const p of S.pendingAudio) scheduleAudio(p.pts, p.ab);
  S.pendingAudio = [];
  stats.state = 'groja';
  overlay.hidden = hasVideo;
}

function checkBuffering(nowMs) {
  if (S.userPaused || S.eos) {
    if (S.buffering && S.eos) setBuffering(false);
    return;
  }
  // Rezervas – mažesnis iš garso ir vaizdo (jei šaltiniai badauja atskirai, pvz. statiniai failai).
  const reserves = [];
  if (S.info?.hasAudio) reserves.push((S.audioNextTime ?? 0) - audioCtx.currentTime);
  if (S.info?.hasVideo) reserves.push(((S.lastVideoTs ?? 0) - nowMs) / 1000);
  const aheadS = reserves.length ? Math.min(...reserves) : 1;
  if (!S.buffering && aheadS < REBUFFER_LOW_S) setBuffering(true);
  else if (S.buffering && aheadS > REBUFFER_HIGH_S) setBuffering(false);
}

function setBuffering(on) {
  S.buffering = on;
  if (on) {
    stats.rebuffers++;
    stats.state = 'buferizuojama';
    audioCtx.suspend();
  } else {
    stats.state = 'groja';
    audioCtx.resume();
  }
}

function checkEnded() {
  if (!S.eos || S.ended) return;
  const dec = S.decoder;
  const videoDone = !S.info?.hasVideo || (!S.encoded.length && !S.frames.length && (!dec || dec.decodeQueueSize === 0));
  const audioDone = !S.info?.hasAudio || audioCtx.currentTime >= (S.audioNextTime ?? 0);
  if (videoDone && audioDone) {
    S.ended = true;
    stats.state = 'baigta';
    overlay.textContent = 'Pabaiga';
    overlay.hidden = false;
    updatePlayButton();
  }
}

function render(nowMs) {
  let next = null;
  while (S.frames.length && S.frames[0].timestamp / 1000 <= nowMs) {
    if (next) {
      if (stats.dropLog.length < 20) stats.dropLog.push({ frameMs: next.timestamp / 1000, clockMs: Math.round(nowMs) });
      next.close();
      stats.dropped++;
    }
    next = S.frames.shift();
  }
  if (!next) return;
  g2d.drawImage(next, 0, 0, canvas.width, canvas.height);
  S.current?.close();
  S.current = next;
  stats.drawn++;
  // Kiek nupieštas kadras atsilieka nuo girdimo garso laiko (normaliai 0..-1 kadras).
  const drift = next.timestamp / 1000 - nowMs;
  stats.avDriftMs = drift;
  S.driftSamples.push(drift);
  if (S.driftSamples.length > 60) S.driftSamples.shift();
  stats.avDriftAvgMs = S.driftSamples.reduce((a, b) => a + b, 0) / S.driftSamples.length;
}

const rmsBuf = new Float32Array(1024);
let renderFrozenUntil = 0; // tik testams: imituoja paslėptą kortelę, kur rAF nekviečiamas
function tick() {
  requestAnimationFrame(tick);
  if (performance.now() < renderFrozenUntil) return;
  if (S) {
    maybeStart();
    pump();
    const nowMs = mediaNowMs();
    if (nowMs !== null) {
      stats.clockMs = nowMs;
      render(nowMs);
      checkBuffering(nowMs);
      checkEnded();
      stats.audioAheadMs = S.audioNextTime !== null ? (S.audioNextTime - audioCtx.currentTime) * 1000 : 0;
    }
    stats.decodeQueue = S.decoder?.decodeQueueSize ?? 0;
    stats.frameQueue = S.frames.length;
    stats.encodedQueue = S.encoded.length;
  }
  if (analyser) {
    analyser.getFloatTimeDomainData(rmsBuf);
    let sum = 0;
    for (let i = 0; i < rmsBuf.length; i++) sum += rmsBuf[i] * rmsBuf[i];
    stats.audioRms = Math.sqrt(sum / rmsBuf.length);
    meterBar.style.width = `${Math.min(100, stats.audioRms * 250)}%`;
  }
}
requestAnimationFrame(tick);

// --- UI --------------------------------------------------------------------

function updatePlayButton() {
  if (!S || S.ended) btnPlay.textContent = '▶ Groti';
  else btnPlay.textContent = S.userPaused ? '▶ Tęsti' : '❚❚ Pauzė';
}

btnPlay.addEventListener('click', () => {
  if (!S || S.ended || stats.state === 'klaida') {
    stopSession();
    start();
    return;
  }
  S.userPaused = !S.userPaused;
  S.systemPaused = false;
  if (S.userPaused) {
    audioCtx.suspend();
    stats.state = 'pauzė';
  } else {
    S.buffering = false;
    audioCtx.resume();
    stats.state = S.base === null ? 'buferizuojama' : 'groja';
  }
  updatePlayButton();
});

btnRestart.addEventListener('click', () => {
  stopSession();
  start();
});

volume.addEventListener('input', () => {
  if (gainNode) gainNode.gain.value = Number(volume.value);
});

// Ekrano budrumas: <video> naršyklės laiko ekraną įjungtą pačios, canvas puslapiui reikia Wake Lock API.
let wakeLock = null;
let wakeLockBusy = false;
async function syncWakeLock() {
  if (!('wakeLock' in navigator) || wakeLockBusy) return;
  const want = !!S && S.base !== null && !S.userPaused && !S.ended && document.visibilityState === 'visible';
  if (want === !!wakeLock) return;
  wakeLockBusy = true;
  try {
    if (want) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; stats.wakeLock = false; });
    } else {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    // Pvz. puslapis nematomas, naršyklė be ekrano ar vartotojas uždraudė – grojimui tai netrukdo.
  } finally {
    wakeLockBusy = false;
    stats.wakeLock = !!wakeLock;
  }
}

let lastBytes = 0;
const fmt = (v, d = 0) => (v === null || v === undefined ? '–' : Number(v).toFixed(d));
setInterval(() => {
  stats.kbps = ((stats.bytes - lastBytes) * 8) / 1000;
  lastBytes = stats.bytes;
}, 1000);

setInterval(() => {
  syncWakeLock();
  const rows = [
    ['Būsena', stats.state],
    ['Šaltinis', stats.src || '–'],
    ['Kodekas / raiška', `${stats.codec || '–'} · ${stats.resolution || '–'}`],
    ['Laikrodis (AudioContext)', `${fmt(stats.clockMs !== null ? stats.clockMs / 1000 : null, 2)} s`],
    ['Kadrai: dekoduota / nupiešta / išmesta', `${stats.decoded} / ${stats.drawn} / ${stats.dropped}`],
    ['Eilės: koduota / dekoderis / kadrai', `${stats.encodedQueue} / ${stats.decodeQueue} / ${stats.frameQueue}`],
    ['Vaizdo nuokrypis nuo garso', `${fmt(stats.avDriftMs, 1)} ms (vid. ${fmt(stats.avDriftAvgMs, 1)})`],
    ['Garso rezervas', `${fmt(stats.audioAheadMs)} ms`],
    ['Garso paketai / išmesta / persiderinta', `${stats.audioPackets} / ${stats.audioDropped} / ${stats.audioResyncs}`],
    ['Srautas', `${fmt(stats.kbps)} kbit/s`],
    ['Laikrodžio šaltinis', stats.clockSource || '–'],
    ['Perbuferizavimai', String(stats.rebuffers)],
    ['Pasivijimas: praleista paketų / dekoderio atkūrimai', `${stats.skippedCatchUp} / ${stats.decoderResets}`],
    ['Ekrano budrumas (Wake Lock)', stats.wakeLock ? 'taip' : 'ne'],
  ];
  $('stats').replaceChildren(...rows.map(([k, v]) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    div.append(dt, dd);
    return div;
  }));
}, 250);

// Testų kabliukas (scripts/verify.mjs): imituoja naršyklės atlaisvintą dekoderį.
window.__demoTest = {
  simulateReclaim() {
    if (!S?.decoder) return false;
    S.decoder.close();
    recoverDecoder(S, new DOMException('Imituotas atlaisvinimas', 'QuotaExceededError'));
    return true;
  },
  freezeRender(ms) {
    renderFrozenUntil = performance.now() + ms;
  },
  // Imituoja sistemos sustabdytą / vėl paleistą garso kontekstą (be mūsų vėliavų).
  systemSuspend: () => audioCtx?.suspend(),
  systemResume: () => audioCtx?.resume(),
  playLabel: () => btnPlay.textContent,
};

checkCodec();
